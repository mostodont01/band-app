// The stage screen shared by player and conductor pages:
//   info bar (section, bar, "next: X in N", big beat number) · the person's part in the middle
//   (chords / lyrics / section blocks, 3 rows, line turns) · song map strip at the bottom ·
//   the screen edge flashes on every beat.
// Drawn every animation frame, but only touches the DOM when something changed (keeps old
// school notebooks smooth).

import { fullBar, transposeBars, tuningFor } from '../../shared/notation';
import { lineupChanges, partName, partsOf, rowAt, rowsFor, transposeChord, type Line, type Row } from '../../shared/parts';
import type { Song } from '../../shared/song';
import { positionAt, type Position, type Timeline } from '../../shared/timeline';
import type { Band } from './net';
import { drawRow, fontsReady, type DrawnRow } from './notation-view';

export type LineMode = 'top' | 'middle' | 'smooth';

export interface StageOptions {
  /** Called when a section in the map is clicked (play from there). Omit to make the map read-only. */
  onPassClick?: (passIndex: number) => void;
  /** Whose part to show (null = everything: chords + lyrics). */
  person: () => string | null;
  lineMode: () => LineMode;
}

export class StageView {
  private el = {
    edge: div('edge'),
    info: div('info'),
    section: div('section-name'),
    bar: div('bar-count'),
    next: div('next'),
    beat: div('beat-number'),
    part: div('part'),
    rows: div('rows'),
    banner: div('banner'),
    map: div('map'),
  };
  private built = '';
  private rows: Row[] = [];
  private rowEls: HTMLElement[] = [];
  private drawn = new Map<number, DrawnRow>();
  private lit: SVGElement[] = [];
  private drawWidth = 0;
  private shown: Record<string, string> = {};
  private activeRow = -2;
  private activePass = -2;

  constructor(root: HTMLElement, private band: Band, private opts: StageOptions) {
    const left = div('info-text');
    left.append(this.el.section, this.el.bar);
    this.el.info.append(left, this.el.next, this.el.beat);
    this.el.part.append(this.el.rows, this.el.banner);
    root.append(this.el.edge, this.el.info, this.el.part, this.el.map);
    // Notes are laid out for the screen width: redraw when it changes (rotate, resize).
    new ResizeObserver(() => {
      const w = this.el.part.clientWidth;
      if (Math.abs(w - this.drawWidth) > 20) this.refresh();
    }).observe(this.el.part);
    const loop = () => {
      this.frame();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  /** Forces a rebuild (person or settings changed). */
  refresh(): void {
    this.built = '';
  }

  private frame() {
    const band = this.band;
    const song = band.song;
    const tl = band.timeline(song);
    const person = this.opts.person();
    const key = `${band.version}|${person}|${this.opts.lineMode()}`;
    if (key !== this.built) this.build(song, tl, person, key);
    if (!song || !tl) {
      this.set('section', band.songs.length === 0 ? 'No songs loaded' : 'No song selected');
      this.set('bar', '');
      this.set('next', '');
      this.set('beat', '');
      this.flash(1, false);
      return;
    }
    const pos: Position = positionAt(tl, band.state, band.serverNow());
    let bar = -1;
    let barProgress = 0;
    switch (pos.phase) {
      case 'stopped':
      case 'waiting':
        this.set('section', pos.phase === 'waiting' ? 'Get ready…' : song.title);
        this.set('bar', pos.phase === 'waiting' ? '' : summary(song, band.state.transpose, band.state.rate));
        this.set('next', '');
        this.set('beat', '');
        this.flash(1, false);
        bar = band.state.playing ? startBar(tl, band.state.startSongTime) : -1;
        break;
      case 'countin': {
        const perBar = tl.bars[startBar(tl, band.state.startSongTime)]?.beats ?? 4;
        const first = tl.passes.find((p) => p.start >= band.state.startSongTime - 1e-9);
        this.set('section', first ? passLabel(first) : '');
        this.set('bar', 'count-in');
        this.set('next', '');
        this.set('beat', String((pos.beat % perBar) + 1));
        this.flash(pos.beatPhase, pos.beat % perBar === 0);
        bar = startBar(tl, band.state.startSongTime);
        break;
      }
      case 'playing': {
        const pass = tl.passes[pos.bar.passIndex];
        const nextPass = tl.passes[pos.bar.passIndex + 1];
        const barsLeft = pass.bars - pos.bar.barInPass; // including the current bar
        this.set('section', passLabel(pass));
        this.set('bar', `bar ${pos.bar.barInPass + 1} / ${pass.bars}`);
        if (!nextPass) this.set('next', barsLeft === 1 ? 'LAST BAR' : `end in ${barsLeft}`);
        else if (barsLeft === 1) this.set('next', `▶ ${passLabel(nextPass)}`);
        else this.set('next', `next: ${passLabel(nextPass)} in ${barsLeft}`);
        this.el.next.classList.toggle('soon', barsLeft === 1);
        this.set('beat', String(pos.beat + 1));
        this.flash(pos.beatPhase, pos.beat === 0);
        bar = pos.bar.index;
        barProgress = (pos.beat + pos.beatPhase) / pos.bar.beats;
        break;
      }
      case 'ended':
        this.set('section', 'End');
        this.set('bar', song.title);
        this.set('next', '');
        this.set('beat', '');
        this.flash(1, false);
        break;
    }
    this.el.banner.hidden = band.state.playing;
    this.setActiveRow(bar < 0 ? -1 : rowAt(this.rows, bar), bar, barProgress);
    this.setActivePass(bar < 0 ? -1 : (tl.bars[bar]?.passIndex ?? -1));
  }

  // ---- building -----------------------------------------------------------------------------

  private build(song: Song | undefined, tl: Timeline | undefined, person: string | null, key: string) {
    this.built = key;
    this.activeRow = -2;
    this.activePass = -2;
    this.el.part.dataset.mode = this.opts.lineMode();
    this.rows = song && tl ? rowsFor(song, tl, person) : [];
    const tr = this.band.state.transpose;
    this.rowEls = this.rows.map((r) => renderRow(r, tr, tl!));
    this.el.rows.replaceChildren(...this.rowEls);
    this.drawn.clear();
    this.lit = [];
    this.drawWidth = this.el.part.clientWidth;
    if (song && tl && this.rows.some((r) => r.notes)) void fontsReady.then(() => this.drawNotes(song, tl, key));
    this.el.rows.style.transform = '';
    this.buildBanner(song, person);
    this.buildMap(tl);
  }

  /** Draws the notation of all notes rows (after the music font has loaded). */
  private drawNotes(song: Song, tl: Timeline, key: string) {
    if (key !== this.built) return; // rebuilt meanwhile
    const tr = this.band.state.transpose;
    this.rows.forEach((row, i) => {
      const n = row.notes;
      const host = this.rowEls[i]?.querySelector<HTMLElement>('.notation');
      if (!n || !host || n.error) return;
      const tuning = tuningFor(n.partId, n.partName).slice(0, n.strings);
      const staves = n.staves.map((st) => ({ ...st, bars: transposeBars(st.bars, tr, tuning) }));
      const width = Math.max(320, host.clientWidth);
      this.drawn.set(i, drawRow(host, staves, { width, sig: tl.passes[row.passIndex].timeSignature, bars: row.bars, strings: n.strings, barNumber: row.firstBar - tl.passes[row.passIndex].firstBar + 1 }));
    });
    this.lit = [];
    this.activeRow = -2; // re-apply the highlight and scroll with the new heights
  }

  private buildBanner(song: Song | undefined, person: string | null) {
    this.el.banner.replaceChildren();
    if (!song?.lineup) return;
    const songs = this.band.songs;
    const prev = songs[songs.findIndex((s) => s.id === song.id) - 1];
    if (person) {
      const mine = partsOf(song, person).map((p) => partName(song, p));
      this.el.banner.append(
        Object.assign(div('you'), {
          textContent: mine.length ? `You: ${mine.join(' + ')}` : 'You are not playing in this song',
        }),
      );
    }
    const changes = lineupChanges(prev, song).filter((c) => prev && c.from.length);
    if (changes.length) {
      const ul = el('ul', 'switches');
      for (const c of changes) {
        const li = el('li');
        li.textContent = `${c.person}: ${c.from.join(' + ')} → ${c.to.join(' + ') || 'not playing'}`;
        if (person && c.person.toLowerCase() === person.toLowerCase()) li.className = 'me';
        ul.append(li);
      }
      this.el.banner.append(Object.assign(div('switch-title'), { textContent: 'Switch instruments' }), ul);
    }
  }

  private buildMap(tl: Timeline | undefined) {
    this.el.map.replaceChildren(
      ...(tl?.passes ?? []).map((p, i) => {
        const b = div('map-pass');
        b.style.flexGrow = String(p.bars);
        b.textContent = passLabel(p);
        b.title = `${passLabel(p)} · ${p.bars} bars${this.opts.onPassClick ? ' · click to play from here' : ''}`;
        if (this.opts.onPassClick) {
          b.classList.add('clickable');
          b.onclick = () => this.opts.onPassClick!(i);
        }
        return b;
      }),
    );
  }

  // ---- per frame ----------------------------------------------------------------------------

  private setActiveRow(index: number, bar: number, barProgress: number) {
    const mode = this.opts.lineMode();
    if (index !== this.activeRow) {
      this.activeRow = index;
      this.rowEls.forEach((r, i) => {
        r.classList.toggle('active', i === index);
        r.classList.toggle('done', index >= 0 && i < index);
      });
      if (mode !== 'smooth') this.scrollTo(mode === 'middle' ? index - 1 : index, 0);
    }
    const row = this.rows[index];
    const rowEl = this.rowEls[index];
    if (!row || !rowEl) {
      if (mode === 'smooth' && index < 0) this.scrollTo(-1, 0);
      return;
    }
    // Bar boxes of section blocks (the drummer's map rows).
    const cells = rowEl.querySelector('.cells');
    if (cells) {
      const k = String(bar - row.firstBar);
      if (cells.getAttribute('data-on') !== k) {
        cells.setAttribute('data-on', k);
        [...cells.children].forEach((c, i) => {
          c.classList.toggle('on', i === bar - row.firstBar);
          c.classList.toggle('past', i < bar - row.firstBar);
        });
      }
    }
    const progress = Math.min(1, (bar - row.firstBar + barProgress) / Math.max(1, row.bars));
    this.highlightNote(index, bar - row.firstBar, barProgress);
    const fill = rowEl.querySelector<HTMLElement>('.progress');
    if (fill) fill.style.transform = `scaleX(${progress.toFixed(3)})`;
    if (mode === 'smooth') this.scrollTo(index - 1, progress);
  }

  /** Colours the note(s) being played in a notes row. */
  private highlightNote(rowIndex: number, barInRow: number, barProgress: number) {
    const drawn = this.drawn.get(rowIndex);
    const tl = this.band.timeline();
    const row = this.rows[rowIndex];
    let els: SVGElement[] = [];
    if (drawn && tl && row) {
      const q = barProgress * fullBar(tl.passes[row.passIndex].timeSignature);
      els = drawn.events
        .filter((e) => e.bar === barInRow && e.start <= q + 1e-6 && q < e.start + e.length - 1e-6 && e.el)
        .map((e) => e.el!);
    }
    if (els.length === this.lit.length && els.every((e, i) => e === this.lit[i])) return;
    this.lit.forEach((e) => e.classList.remove('hl'));
    els.forEach((e) => e.classList.add('hl'));
    this.lit = els;
  }

  /** Puts row `index` at the top of the part area (plus a fraction towards the next row). */
  private scrollTo(index: number, frac: number) {
    const top = (i: number) => (i <= 0 ? 0 : (this.rowEls[i]?.offsetTop ?? 0));
    const y = index < 0 ? 0 : top(index) + (top(index + 1) - top(index)) * frac;
    const t = `translateY(${-Math.round(y)}px)`;
    if (this.shown.scroll !== t) {
      this.shown.scroll = t;
      this.el.rows.style.transform = t;
    }
  }

  private setActivePass(passIndex: number) {
    if (passIndex === this.activePass) return;
    this.activePass = passIndex;
    [...this.el.map.children].forEach((b, i) => {
      b.classList.toggle('active', i === passIndex);
      b.classList.toggle('done', passIndex >= 0 && i < passIndex);
    });
  }

  private set(key: 'section' | 'bar' | 'next' | 'beat', text: string) {
    if (this.shown[key] === text) return;
    this.shown[key] = text;
    this.el[key].textContent = text;
    if (key === 'next' && !text) this.el.next.classList.remove('soon');
  }

  private flash(beatPhase: number, downbeat: boolean) {
    // Flash at the start of each beat and fade out over the first ~third of it.
    const v = Math.max(0, 1 - beatPhase * 3);
    const key = `${v.toFixed(2)}|${downbeat}`;
    if (this.shown.flash === key) return;
    this.shown.flash = key;
    this.el.edge.style.opacity = (v * (downbeat ? 1 : 0.6)).toFixed(2);
    this.el.edge.classList.toggle('downbeat', downbeat);
    this.el.beat.classList.toggle('downbeat', downbeat && v > 0);
  }
}

// ---- row rendering -------------------------------------------------------------------------

function renderRow(row: Row, transpose: number, tl: Timeline): HTMLElement {
  const r = div('row');
  if (row.heading) {
    const h = div('row-heading');
    h.append(Object.assign(el('span'), { textContent: row.heading }));
    if (row.cue) h.append(Object.assign(el('span', 'cue'), { textContent: row.cue }));
    r.append(h);
  }
  const tr = (c: string) => transposeChord(c, transpose);
  const chords = row.layers.includes('chords') || row.layers.includes('notes');
  const lyrics = row.layers.includes('lyrics');
  const line = row.line;
  if (row.notes) {
    r.classList.add('notes-row');
    const label = div('notes-part');
    label.textContent = row.notes.partName;
    if (row.notes.error) {
      r.append(label, Object.assign(div('notes-error'), { textContent: `Notes can't be read: ${row.notes.error}` }));
    } else {
      r.append(label, div('notation'));
    }
    if (row.under?.length) {
      const u = div('under');
      for (const l of row.under) u.append(renderLine(l, row.layers.includes('chords'), row.layers.includes('lyrics'), tr));
      r.append(u);
    }
  } else if (!line) {
    // Section block: the drummer's map, or a section without chords/lyrics.
    const block = div('block');
    const cells = div('cells');
    for (let i = 0; i < row.bars; i++) cells.append(div('cell'));
    const bpm = tl.passes[row.passIndex].bpm;
    const prevBpm = tl.passes[row.passIndex - 1]?.bpm;
    block.append(cells);
    if (prevBpm !== undefined && bpm !== prevBpm) block.append(Object.assign(div('tempo'), { textContent: `${bpm} BPM` }));
    r.append(block);
    r.classList.add('section-row');
  } else if (line.barChords) {
    const chart = div('chart');
    for (const bar of line.barChords) chart.append(Object.assign(div('chart-bar'), { textContent: bar.map(tr).join(' ') || '%' }));
    r.append(chart);
  } else if (lyrics && chords && line.chords.length) {
    const l = div('lyric with-chords');
    // Text before the first chord (if any) gets an empty chord slot.
    const starts = line.chords[0]?.at === 0 ? line.chords : [{ chord: '', at: 0 }, ...line.chords];
    starts.forEach((c, i) => {
      const end = starts[i + 1]?.at ?? line.text.length;
      const seg = el('span', 'seg');
      seg.append(
        Object.assign(el('span', 'ch'), { textContent: c.chord ? tr(c.chord) : '' }),
        Object.assign(el('span', 'ly'), { textContent: line.text.slice(c.at, end) || ' ' }),
      );
      l.append(seg);
    });
    r.append(l);
  } else if (lyrics) {
    r.append(Object.assign(div('lyric'), { textContent: line.text }));
  } else {
    r.append(Object.assign(div('chord-line'), { textContent: line.chords.map((c) => tr(c.chord)).join('   ') }));
  }
  if (row.layers.includes('notes') && !row.notes && line) r.append(Object.assign(div('notes-soon'), { textContent: '♪ no notes written for this part yet: chords for now' }));
  r.append(div('progress'));
  return r;
}

function summary(song: Song, transpose: number, rate: number): string {
  const bits = [`${song.bpm} BPM`];
  if (song.artist) bits.unshift(song.artist);
  if (transpose) bits.push(`transposed ${transpose > 0 ? '+' : ''}${transpose}`);
  if (rate !== 1) bits.push(`tempo ${Math.round(rate * 100)} %`);
  return bits.join(' · ');
}

function passLabel(p: { name: string; pass: number; passes: number }): string {
  return p.passes > 1 ? `${p.name} (${p.pass}/${p.passes})` : p.name;
}

function startBar(tl: Timeline, songTime: number): number {
  const i = tl.bars.findIndex((b) => b.start >= songTime - 1e-9);
  return i < 0 ? 0 : i;
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  return e;
}
export const div = (cls?: string) => el('div', cls);

/** One lyric line with chords above (used under notes rows). */
function renderLine(line: Line, chords: boolean, lyrics: boolean, tr: (c: string) => string): HTMLElement {
  if (!lyrics) return Object.assign(div('chord-line'), { textContent: line.chords.map((c) => tr(c.chord)).join('   ') });
  if (!chords || !line.chords.length) return Object.assign(div('lyric'), { textContent: line.text });
  const l = div('lyric with-chords');
  const starts = line.chords[0]?.at === 0 ? line.chords : [{ chord: '', at: 0 }, ...line.chords];
  starts.forEach((c, i) => {
    const seg = el('span', 'seg');
    seg.append(
      Object.assign(el('span', 'ch'), { textContent: c.chord ? tr(c.chord) : '' }),
      Object.assign(el('span', 'ly'), { textContent: line.text.slice(c.at, starts[i + 1]?.at ?? line.text.length) || '\u00a0' }),
    );
    l.append(seg);
  });
  return l;
}
