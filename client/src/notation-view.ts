// Draws tab and staff notation with VexFlow (music font embedded: works offline at gigs).
// One call draws one row: a few bars of one part, one or two staves (piano: right + left hand).
// Returns where every event ended up, so the stage can highlight the note being played and the
// editor can map clicks to notes.

import {
  Accidental,
  Beam,
  Dot,
  Formatter,
  GhostNote,
  Renderer,
  Stave,
  StaveConnector,
  StaveNote,
  StaveTie,
  TabNote,
  TabStave,
  TabTie,
  Voice,
  type StemmableNote,
  type Tickable,
} from 'vexflow/bravura';
import { evLength, fullBar, isTab, type Bar, type NoteEvent, type Pitch, type StaffNotes } from '../../shared/notation';

const DUR: Record<number, string> = { 1: 'w', 2: 'h', 4: 'q', 8: '8', 16: '16', 32: '32' };

export const fontsReady: Promise<unknown> =
  typeof document !== 'undefined' ? document.fonts.load('30px Bravura').catch(() => undefined) : Promise.resolve();

export interface DrawnEvent {
  staff: number;
  /** Bar index inside the row. */
  bar: number;
  /** Event index inside the bar (-1 for padding). */
  index: number;
  /** Start inside the bar, in quarter notes. */
  start: number;
  length: number;
  x: number;
  el?: SVGElement;
}

export interface DrawnStave {
  staff: number;
  bar: number;
  stave: Stave;
  x0: number;
  x1: number;
}

export interface DrawnRow {
  svg: SVGSVGElement;
  events: DrawnEvent[];
  staves: DrawnStave[];
  height: number;
}

export interface DrawOptions {
  /** Width in px to lay out into. */
  width: number;
  sig: [number, number];
  /** How many bars this row has (bars not written yet are drawn empty). */
  bars: number;
  /** Strings for tab staves. */
  strings?: number;
  /** Bar number shown at the start of the row (1-based), or 0 for none. */
  barNumber?: number;
  color?: string;
  /** Editor: draw the clef on the first bar even if the row is short. */
  clef?: boolean;
}

const TAB_SPACING = 13;
const STAFF_SPACING = 10;

export function drawRow(host: HTMLElement, staves: StaffNotes[], o: DrawOptions): DrawnRow {
  host.replaceChildren();
  const color = o.color ?? '#e6e9ee';
  const renderer = new Renderer(host as HTMLDivElement, Renderer.Backends.SVG);
  const heights = staves.map((s) => (s.kind === 'tab' ? (o.strings ?? 6) * TAB_SPACING + 70 : 4 * STAFF_SPACING + 80));
  const height = heights.reduce((a, b) => a + b, 0) + 10;
  renderer.resize(o.width, height);
  const ctx = renderer.getContext();
  ctx.setFillStyle(color);
  ctx.setStrokeStyle(color);
  ctx.setBackgroundFillStyle('transparent');

  const leftPad = staves.some((s) => s.label) ? 34 : 4;
  const firstExtra = 46; // clef / TAB glyph on the first bar
  const barW = (o.width - leftPad - firstExtra - 6) / Math.max(1, o.bars);
  const events: DrawnEvent[] = [];
  const drawn: DrawnStave[] = [];
  const full = fullBar(o.sig);

  // Build all staves first so piano RH / LH can be formatted together (aligned).
  const perBar: { stave: Stave; notes: Tickable[]; real: { ev: NoteEvent; idx: number; start: number }[]; staff: number }[][] = [];
  let y = 0;
  staves.forEach((st, si) => {
    const row: (typeof perBar)[number] = [];
    for (let b = 0; b < o.bars; b++) {
      const x = leftPad + (b === 0 ? 0 : firstExtra + b * barW);
      const w = barW + (b === 0 ? firstExtra : 0);
      const stave =
        st.kind === 'tab'
          ? new TabStave(x, y, w, { numLines: o.strings ?? 6, spacingBetweenLinesPx: TAB_SPACING })
          : new Stave(x, y, w, { spacingBetweenLinesPx: STAFF_SPACING });
      if (b === 0) {
        if (st.kind === 'tab') (stave as TabStave).addTabGlyph();
        else stave.addClef(st.clef);
        if (o.barNumber && si === 0) stave.setMeasure(o.barNumber);
      }
      stave.setContext(ctx).draw();
      drawn.push({ staff: si, bar: b, stave, x0: x, x1: x + w });
      const bar: Bar = st.bars[b] ?? [];
      const notes: Tickable[] = [];
      const real: { ev: NoteEvent; idx: number; start: number }[] = [];
      let t = 0;
      bar.forEach((ev, idx) => {
        if (t + evLength(ev) > full + 1e-6) return; // too long: the editor shows a warning
        notes.push(makeNote(ev, st));
        real.push({ ev, idx, start: t });
        t += evLength(ev);
      });
      // Pad an unfinished bar so spacing stays honest.
      if (t < full - 1e-6) notes.push(new GhostNote({ duration: padDuration(full - t) }));
      row.push({ stave, notes, real, staff: si });
    }
    perBar.push(row);
    y += heights[si];
  });

  // Format bar by bar, all staves of a bar together.
  for (let b = 0; b < o.bars; b++) {
    const voices = perBar.map((row) => {
      const v = new Voice({ numBeats: o.sig[0], beatValue: o.sig[1] }).setMode(Voice.Mode.SOFT);
      v.addTickables(row[b].notes);
      return v;
    });
    const stave0 = perBar[0][b].stave;
    const fmt = new Formatter();
    voices.forEach((v) => fmt.joinVoices([v]));
    fmt.format(voices, Math.max(20, stave0.getNoteEndX() - stave0.getNoteStartX() - 12));
    voices.forEach((v, si) => {
      const cell = perBar[si][b];
      const beams = Beam.generateBeams(
        cell.notes.filter((n): n is StemmableNote => n instanceof StaveNote || n instanceof TabNote),
        staves[si].kind === 'tab' ? { stemDirection: -1 } : {},
      );
      v.draw(ctx, cell.stave);
      beams.forEach((bm) => bm.setContext(ctx).draw());
      cell.real.forEach((r, k) => {
        const note = cell.notes[k];
        events.push({
          staff: si,
          bar: b,
          index: r.idx,
          start: r.start,
          length: evLength(r.ev),
          x: (note as StaveNote).getAbsoluteX(),
          el: (note as StaveNote).getSVGElement?.(),
        });
      });
    });
  }

  // Ties inside the row.
  perBar.forEach((row, si) => {
    const flat = row.flatMap((cell) => cell.real.map((r, k) => ({ r, note: cell.notes[k] })));
    flat.forEach((cur, i) => {
      const next = flat[i + 1];
      if (!cur.r.ev.tie || !next || !cur.r.ev.notes.length) return;
      const idx = cur.r.ev.notes.map((_, k) => k);
      const tie = staves[si].kind === 'tab' ? TabTie : StaveTie;
      new tie({ firstNote: cur.note as StaveNote, lastNote: next.note as StaveNote, firstIndexes: idx, lastIndexes: idx })
        .setContext(ctx)
        .draw();
    });
  });

  // Piano: brace + line joining RH and LH.
  if (staves.length > 1 && perBar[0][0]) {
    const top = perBar[0][0].stave;
    const bottom = perBar[perBar.length - 1][0].stave;
    new StaveConnector(top, bottom).setType('brace').setContext(ctx).draw();
    new StaveConnector(top, bottom).setType('singleLeft').setContext(ctx).draw();
  }
  // Labels (RH / LH).
  let ly = 0;
  staves.forEach((st, si) => {
    if (st.label) ctx.fillText(st.label, 0, ly + (st.kind === 'tab' ? 50 : 62));
    ly += heights[si];
  });

  const svg = host.querySelector('svg') as SVGSVGElement;
  svg.setAttribute('viewBox', `0 0 ${o.width} ${height}`);
  svg.removeAttribute('width');
  svg.removeAttribute('height');
  svg.style.width = '100%';
  svg.style.height = 'auto';
  return { svg, events, staves: drawn, height };
}

function makeNote(ev: NoteEvent, st: StaffNotes): Tickable {
  const duration = DUR[ev.dur] + (ev.notes.length ? '' : 'r');
  let note: StaveNote | TabNote;
  if (st.kind === 'tab') {
    if (!ev.notes.length) return new GhostNote({ duration: DUR[ev.dur] + (ev.dots ? 'd' : '') });
    note = new TabNote(
      { positions: ev.notes.filter(isTab).map((n) => ({ str: n.string, fret: n.fret })), duration: DUR[ev.dur] + (ev.dots ? 'd' : '') },
      true,
    );
  } else {
    const pitches = ev.notes.filter((n): n is Pitch => !isTab(n));
    const keys = pitches.length ? pitches.map(vfKey) : [st.clef === 'bass' ? 'd/3' : 'b/4'];
    note = new StaveNote({ keys, duration: duration + (ev.dots ? 'd' : ''), clef: st.clef === 'bass' ? 'bass' : 'treble', autoStem: true });
    pitches.forEach((p, i) => {
      if (p.alter) note.addModifier(new Accidental(p.alter > 0 ? '#' : 'b'), i);
    });
  }
  if (ev.dots) Dot.buildAndAttach([note], { all: true });
  return note;
}

const vfKey = (p: Pitch) => `${p.step.toLowerCase()}${p.alter > 0 ? '#' : p.alter < 0 ? 'b' : ''}/${p.octave}`;

function padDuration(quarters: number): string {
  // Ghost notes only need roughly the right length for spacing.
  const opts: [number, string][] = [[4, 'w'], [3, 'hd'], [2, 'h'], [1.5, 'qd'], [1, 'q'], [0.5, '8'], [0.25, '16'], [0.125, '32']];
  return (opts.find(([q]) => q <= quarters + 1e-6) ?? opts[opts.length - 1])[1];
}
