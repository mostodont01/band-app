// The note editor ("lightweight MuseScore"): tab for guitars and bass, staff for piano.
// Keyboard first, like MuseScore's note input; the mouse places the cursor.
//
// Tab:   ↑ ↓ string · 0–9 fret (two quick digits = 12) · Shift+2…7 length · Del clears the string
// Staff: A–G note (nearest octave) · Shift+A–G add to chord · ↑ ↓ semitone (Ctrl: octave) · 2…7 length
// Both:  ← → move · . dot · R rest · + tie · Backspace / Delete remove · Ctrl+C / Ctrl+V bar

import * as E from '../../shared/edit';
import {
  barLength,
  fullBar,
  isTab,
  midiOf,
  parseBars,
  tuningFor,
  writeBars,
  type Bar,
  type DurValue,
  type Pitch,
  type StaffKind,
  type StaffNotes,
} from '../../shared/notation';
import { partName } from '../../shared/parts';
import type { Section, Song } from '../../shared/song';
import { drawRow, fontsReady, type DrawnRow } from './notation-view';
import { div, el } from './stage';

const ROW_BARS = 4;
const DUR_KEYS: Record<string, DurValue> = { Digit2: 32, Digit3: 16, Digit4: 8, Digit5: 4, Digit6: 2, Digit7: 1 };
const DUR_BUTTONS: [DurValue, string, string][] = [
  [1, '𝅝', 'Whole (7)'],
  [2, '𝅗𝅥', 'Half (6)'],
  [4, '♩', 'Quarter (5)'],
  [8, '♪', 'Eighth (4)'],
  [16, '𝅘𝅥𝅯', '16th (3)'],
  [32, '𝅘𝅥𝅰', '32nd (2)'],
];

export interface NoteTarget {
  song: Song;
  section: Section;
  partId: string;
  kind: StaffKind;
  strings: number;
  sig: [number, number];
}

/** Two staves for piano-like parts (or when notes are already stored as rh/lh). */
export function staffCount(t: Pick<NoteTarget, 'song' | 'section' | 'partId' | 'kind'>): number {
  if (t.kind === 'tab') return 1;
  const stored = t.section.notes?.[t.partId];
  if (stored !== undefined) return typeof stored === 'string' ? 1 : 2;
  return /piano|keys|klav|organ|synth/i.test(`${t.partId} ${partName(t.song, t.partId)}`) ? 2 : 1;
}

export class NoteEditor {
  readonly el = div('note-editor');
  private toolbar = div('ne-toolbar');
  private rowsEl = div('ne-rows');
  private help = div('ne-help');
  private t?: NoteTarget;
  private staff = 0;
  private cursor: E.Cursor = { bar: 0, index: 0 };
  private input: E.Input = { dur: 4, dots: 0 };
  private string = 1;
  private drawn: DrawnRow[] = [];
  private lastDigit = { at: 0, value: -1, key: '' };
  private clipboard: Bar | null = null;
  private audio: AudioContext | null = null;

  constructor(
    /** Called with the section's new notes for the part (undefined = none). */
    private save: (partId: string, notes: string | { rh?: string; lh?: string } | undefined) => void,
  ) {
    this.el.tabIndex = 0;
    this.el.append(this.toolbar, this.rowsEl, this.help);
    this.el.addEventListener('keydown', (e) => this.key(e));
    new ResizeObserver(() => this.draw()).observe(this.rowsEl);
    void this.setupMidi();
  }

  /** keepCursor: same part + section as before (re-render after an edit / undo). */
  show(t: NoteTarget, keepCursor = false): void {
    const changed = !this.t || this.t.partId !== t.partId || !keepCursor;
    this.t = t;
    if (changed) {
      this.cursor = { bar: 0, index: 0 };
      this.staff = 0;
      this.string = t.kind === 'tab' ? Math.min(3, t.strings) : 1;
    }
    this.buildToolbar();
    this.help.textContent =
      t.kind === 'tab'
        ? 'Click a string or use ↑ ↓ · type the fret (0–9, two quick digits = 12) · → next note · Shift+2…7 length (7 whole … 2 32nd) · . dot · R rest · + tie · Del clears the string · Backspace removes the note · Ctrl+C / Ctrl+V copy a bar'
        : 'Type A–G for a note (Shift+A–G adds to the chord) · ↑ ↓ semitone, Ctrl+↑ ↓ octave · 2…7 length (5 quarter, 4 eighth…) · . dot · R rest · + tie · Backspace removes · ← → move · Ctrl+C / Ctrl+V copy a bar · a MIDI keyboard works too (Chrome)';
    void fontsReady.then(() => this.draw());
  }

  // ---- data ---------------------------------------------------------------------------------

  private staves(): StaffNotes[] {
    const t = this.t!;
    const stored = t.section.notes?.[t.partId];
    const two = staffCount(t) === 2;
    const parse = (s: string | undefined) => {
      try {
        return parseBars(s);
      } catch {
        return [];
      }
    };
    if (t.kind === 'tab') return [{ kind: 'tab', clef: 'tab', label: '', bars: parse(typeof stored === 'string' ? stored : '') }];
    if (!two) return [{ kind: 'staff', clef: 'treble', label: '', bars: parse(typeof stored === 'string' ? stored : '') }];
    const o = typeof stored === 'object' && stored ? stored : {};
    return [
      { kind: 'staff', clef: 'treble', label: 'RH', bars: parse(o.rh) },
      { kind: 'staff', clef: 'bass', label: 'LH', bars: parse(o.lh) },
    ];
  }

  private bars(): Bar[] {
    return E.ensureBars(this.staves()[this.staff]?.bars ?? [], this.t!.section.bars);
  }

  private commit(bars: Bar[], cursor = this.cursor) {
    const t = this.t!;
    const staves = this.staves();
    staves[this.staff].bars = bars;
    const text = staves.map((s) => writeBars(E.trimBars(s.bars)));
    let value: string | { rh?: string; lh?: string } | undefined;
    if (staves.length === 2) value = text.every((x) => !x) ? undefined : { ...(text[0] ? { rh: text[0] } : {}), ...(text[1] ? { lh: text[1] } : {}) };
    else value = text[0] || undefined;
    this.cursor = cursor;
    this.save(t.partId, value);
  }

  private get full() {
    return fullBar(this.t!.sig);
  }

  // ---- toolbar ------------------------------------------------------------------------------

  private buildToolbar() {
    const t = this.t!;
    const tb = this.toolbar;
    tb.replaceChildren();
    if (staffCount(t) === 2) {
      for (const [i, name] of ['Right hand', 'Left hand'].entries()) {
        const b = button(name, () => {
          this.staff = i;
          this.cursor = { bar: this.cursor.bar, index: 0 };
          this.buildToolbar();
          this.draw();
        });
        b.classList.toggle('on', this.staff === i);
        tb.append(b);
      }
      tb.append(div('sep'));
    }
    for (const [dur, glyph, title] of DUR_BUTTONS) {
      const b = button(glyph, () => this.setDur(dur, this.input.dots), title);
      b.classList.add('dur');
      b.classList.toggle('on', this.input.dur === dur);
      tb.append(b);
    }
    const dot = button('·', () => this.setDur(this.input.dur, this.input.dots ? 0 : 1), 'Dotted (.)');
    dot.classList.add('dur');
    dot.classList.toggle('on', !!this.input.dots);
    tb.append(
      dot,
      div('sep'),
      button('Rest', () => this.rest(), 'R'),
      button('Tie', () => this.apply(E.toggleTie(this.bars(), this.cursor)), '+'),
      button('Delete', () => this.del(false), 'Delete / Backspace'),
      div('sep'),
      button('Copy bar', () => this.copyBar(), 'Ctrl+C'),
      button('Paste bar', () => this.pasteBar(), 'Ctrl+V'),
    );
  }

  private setDur(dur: DurValue, dots: 0 | 1) {
    this.input = { dur, dots };
    const bars = this.bars();
    if (bars[this.cursor.bar]?.[this.cursor.index]) this.apply(E.setDuration(bars, this.cursor, this.input));
    else {
      this.buildToolbar();
      this.draw();
    }
    this.el.focus();
  }

  // ---- drawing ------------------------------------------------------------------------------

  private draw() {
    const t = this.t;
    if (!t || !this.el.isConnected) return;
    const staves = this.staves().map((s) => ({ ...s, bars: E.ensureBars(s.bars, t.section.bars) }));
    const width = Math.max(360, this.rowsEl.clientWidth - 4);
    const hosts: HTMLElement[] = [];
    this.drawn = [];
    for (let a = 0; a < t.section.bars; a += ROW_BARS) {
      const n = Math.min(ROW_BARS, t.section.bars - a);
      const host = div('ne-row');
      const svgHost = div('ne-svg');
      host.append(svgHost);
      hosts.push(host);
      this.rowsEl.append(host); // must be in the DOM for VexFlow to measure text
      const drawn = drawRow(svgHost, staves.map((s) => ({ ...s, bars: s.bars.slice(a, a + n) })), {
        width,
        sig: t.sig,
        bars: n,
        strings: t.strings,
        barNumber: a + 1,
      });
      // Bars longer than the time signature allows: mark them red.
      staves.forEach((s, si) =>
        s.bars.slice(a, a + n).forEach((bar, b) => {
          if (barLength(bar) > this.full + 1e-6) {
            const st = drawn.staves.find((d) => d.staff === si && d.bar === b);
            if (st) host.append(Object.assign(div('ne-overfull'), { title: 'This bar is too long' }, { style: `left:${st.x0}px;width:${st.x1 - st.x0}px` }));
          }
        }),
      );
      host.onmousedown = (e) => this.click(e, a, host, drawn);
      this.drawn.push(drawn);
    }
    this.rowsEl.replaceChildren(...hosts);
    this.drawCursor();
  }

  private drawCursor() {
    // Like MuseScore: the length buttons show the length of the note under the cursor.
    const ev = this.bars()[this.cursor.bar]?.[this.cursor.index];
    if (ev && (ev.dur !== this.input.dur || ev.dots !== this.input.dots)) {
      this.input = { dur: ev.dur, dots: ev.dots };
      this.buildToolbar();
    }
    this.rowsEl.querySelectorAll('.ne-caret, .ne-string').forEach((e) => e.remove());
    this.rowsEl.querySelectorAll('.sel').forEach((e) => e.classList.remove('sel'));
    const row = Math.floor(this.cursor.bar / ROW_BARS);
    const drawn = this.drawn[row];
    const host = this.rowsEl.children[row] as HTMLElement | undefined;
    if (!drawn || !host) return;
    const barInRow = this.cursor.bar - row * ROW_BARS;
    const st = drawn.staves.find((s) => s.staff === this.staff && s.bar === barInRow);
    if (!st) return;
    const evs = drawn.events.filter((e) => e.staff === this.staff && e.bar === barInRow).sort((a, b) => a.index - b.index);
    const on = evs.find((e) => e.index === this.cursor.index);
    let x: number;
    if (on) {
      x = on.x + 6;
      on.el?.classList.add('sel');
    } else {
      const last = evs[evs.length - 1];
      x = last ? Math.min(st.x1 - 8, last.x + 26) : st.stave.getNoteStartX() + 8;
    }
    const lines = this.t!.kind === 'tab' ? this.t!.strings : 5;
    const top = st.stave.getYForLine(0) - 12;
    const bottom = st.stave.getYForLine(lines - 1) + 12;
    const caret = div('ne-caret');
    caret.style.cssText = `left:${x - 9}px;top:${top}px;height:${bottom - top}px`;
    host.append(caret);
    if (this.t!.kind === 'tab') {
      const s = div('ne-string');
      s.style.cssText = `left:${x - 13}px;top:${st.stave.getYForLine(this.string - 1) - 9}px`;
      host.append(s);
    }
    caret.scrollIntoView({ block: 'nearest' });
  }

  private click(e: MouseEvent, firstBar: number, host: HTMLElement, drawn: DrawnRow) {
    const r = host.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const t = this.t!;
    const lines = t.kind === 'tab' ? t.strings : 5;
    const st = drawn.staves.find(
      (s) => x >= s.x0 && x < s.x1 && y >= s.stave.getYForLine(0) - 30 && y <= s.stave.getYForLine(lines - 1) + 30,
    );
    if (!st) return;
    this.staff = st.staff;
    const bar = firstBar + st.bar;
    const evs = drawn.events.filter((ev) => ev.staff === st.staff && ev.bar === st.bar).sort((a, b) => a.index - b.index);
    const near = evs.reduce<(typeof evs)[number] | undefined>((best, ev) => (!best || Math.abs(ev.x + 6 - x) < Math.abs(best.x + 6 - x) ? ev : best), undefined);
    const last = evs[evs.length - 1];
    const index = !near || (last && x > last.x + 22) ? (this.bars()[bar]?.length ?? 0) : near.index;
    this.cursor = { bar, index };
    if (t.kind === 'tab') {
      let best = 0;
      for (let i = 0; i < t.strings; i++) if (Math.abs(st.stave.getYForLine(i) - y) < Math.abs(st.stave.getYForLine(best) - y)) best = i;
      this.string = best + 1;
    }
    e.preventDefault();
    this.el.focus({ preventScroll: true }); // at once: keys typed right after the click must land here
    this.buildToolbar();
    this.drawCursor();
  }

  // ---- input --------------------------------------------------------------------------------

  private apply(bars: Bar[], cursor = this.cursor) {
    this.commit(bars, cursor);
    this.buildToolbar();
    this.draw();
  }

  private key(e: KeyboardEvent) {
    const t = this.t;
    if (!t) return;
    const ctrl = e.ctrlKey || e.metaKey;
    const bars = this.bars();
    const tab = t.kind === 'tab';
    if (ctrl && e.code === 'KeyC') return this.done(e, this.copyBar());
    if (ctrl && e.code === 'KeyV') return this.done(e, this.pasteBar());
    if (ctrl && !['ArrowUp', 'ArrowDown'].includes(e.code)) return; // undo etc. handled by the page
    if (e.code === 'ArrowRight' || e.code === 'ArrowLeft') {
      this.cursor = E.move(bars, this.cursor, e.code === 'ArrowRight' ? 1 : -1, this.full, t.section.bars);
      this.lastDigit.value = -1;
      return this.done(e, this.drawCursor());
    }
    if (DUR_KEYS[e.code] && (tab ? e.shiftKey : !e.shiftKey)) return this.done(e, this.setDur(DUR_KEYS[e.code], this.input.dots));
    if (e.key === '.') return this.done(e, this.setDur(this.input.dur, this.input.dots ? 0 : 1));
    if (e.code === 'KeyR') return this.done(e, this.rest());
    if (e.key === '+' || e.key === '=') return this.done(e, this.apply(E.toggleTie(bars, this.cursor)));
    if (e.code === 'Backspace' || e.code === 'Delete') return this.done(e, this.del(e.code === 'Backspace'));
    if (tab) {
      if (e.code === 'ArrowUp' || e.code === 'ArrowDown') {
        this.string = Math.max(1, Math.min(t.strings, this.string + (e.code === 'ArrowUp' ? -1 : 1)));
        return this.done(e, this.drawCursor());
      }
      if (/^Digit\d$|^Numpad\d$/.test(e.code) && !e.shiftKey) {
        const d = Number(e.code.slice(-1));
        const now = performance.now();
        const key = `${this.cursor.bar}:${this.cursor.index}:${this.string}`;
        let fret = d;
        if (now - this.lastDigit.at < 700 && this.lastDigit.key === key && this.lastDigit.value >= 1 && this.lastDigit.value * 10 + d <= 24)
          fret = this.lastDigit.value * 10 + d;
        const r = E.setFret(bars, this.cursor, this.full, this.input, this.string, fret);
        this.lastDigit = { at: now, value: fret, key: `${r.cursor.bar}:${r.cursor.index}:${this.string}` };
        this.beep(tuningFor(t.partId, partName(t.song, t.partId))[this.string - 1] + fret);
        return this.done(e, this.apply(r.bars, r.cursor));
      }
    } else {
      const letter = e.code.match(/^Key([A-G])$/)?.[1] as Pitch['step'] | undefined;
      if (letter) {
        const prev = E.previousPitch(bars, this.cursor);
        const fallback = this.staves()[this.staff].clef === 'bass' ? 3 : 4;
        const pitch = E.nearestPitch(letter, prev, fallback);
        this.beep(midiOf(pitch));
        if (e.shiftKey) return this.done(e, this.apply(E.addToChord(bars, this.cursor, pitch)));
        const r = E.enterPitch(bars, this.cursor, this.full, this.input, pitch);
        return this.done(e, this.apply(r.bars, r.cursor));
      }
      if (e.code === 'ArrowUp' || e.code === 'ArrowDown') {
        const semis = (e.code === 'ArrowUp' ? 1 : -1) * (ctrl ? 12 : 1);
        const onEvent = this.cursor.index < (bars[this.cursor.bar]?.length ?? 0);
        const next = E.shiftPitch(bars, this.cursor, semis, onEvent ? this.cursor.index : undefined);
        return this.done(e, this.apply(next));
      }
    }
  }

  private done(e: KeyboardEvent, _: unknown) {
    e.preventDefault();
    e.stopPropagation();
  }

  private rest() {
    const r = E.enterRest(this.bars(), this.cursor, this.full, this.input);
    this.apply(r.bars, r.cursor);
  }

  private del(before: boolean) {
    const bars = this.bars();
    const t = this.t!;
    if (t.kind === 'tab' && !before) {
      const ev = bars[this.cursor.bar]?.[this.cursor.index];
      if (ev && ev.notes.some((n) => isTab(n) && n.string === this.string) && ev.notes.length > 1)
        return this.apply(E.clearString(bars, this.cursor, this.string));
    }
    const r = E.deleteEvent(bars, this.cursor, before);
    this.apply(r.bars, r.cursor);
  }

  private copyBar() {
    this.clipboard = structuredClone(this.bars()[this.cursor.bar] ?? []);
  }

  private pasteBar() {
    if (!this.clipboard) return;
    const bars = this.bars();
    bars[this.cursor.bar] = structuredClone(this.clipboard);
    const next = Math.min(this.cursor.bar + 1, this.t!.section.bars - 1);
    this.apply(bars, { bar: next, index: 0 });
  }

  // ---- sound + MIDI -------------------------------------------------------------------------

  private beep(midi: number) {
    try {
      this.audio ??= new AudioContext();
      const ctx = this.audio;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = 440 * 2 ** ((midi - 69) / 12);
      const t = ctx.currentTime;
      gain.gain.setValueAtTime(0.25, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.5);
    } catch {
      /* no audio: fine */
    }
  }

  private async setupMidi() {
    if (!('requestMIDIAccess' in navigator)) return;
    try {
      const access = await navigator.requestMIDIAccess();
      let lastOn = 0;
      const listen = (input: MIDIInput) => {
        input.onmidimessage = (m) => {
          const [status, note, vel] = m.data ?? [];
          if ((status & 0xf0) !== 0x90 || !vel || !this.t || this.t.kind === 'tab' || !this.el.isConnected) return;
          const now = performance.now();
          const pitch = { ...E.nearestPitch('C', undefined), ...pitchFromMidi(note) };
          const bars = this.bars();
          if (now - lastOn < 60) this.apply(E.addToChord(bars, this.cursor, pitch));
          else {
            const r = E.enterPitch(bars, this.cursor, this.full, this.input, pitch);
            this.apply(r.bars, r.cursor);
          }
          lastOn = now;
        };
      };
      access.inputs.forEach(listen);
      access.onstatechange = () => access.inputs.forEach(listen);
    } catch {
      /* MIDI not allowed: the keyboard still works */
    }
  }
}

function pitchFromMidi(n: number): Pitch {
  const names: [Pitch['step'], -1 | 0 | 1][] = [['C', 0], ['C', 1], ['D', 0], ['E', -1], ['E', 0], ['F', 0], ['F', 1], ['G', 0], ['A', -1], ['A', 0], ['B', -1], ['B', 0]];
  const [step, alter] = names[n % 12];
  return { step, alter, octave: Math.floor(n / 12) - 1 };
}

function button(text: string, onclick: () => void, title?: string): HTMLButtonElement {
  const b = el('button');
  b.textContent = text;
  if (title) b.title = title;
  b.onmousedown = (e) => e.preventDefault(); // keep keyboard focus in the editor
  b.onclick = onclick;
  return b;
}
