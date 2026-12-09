// Notes for one part in one section, stored as short text in the song file so it stays readable
// and diff-able in git. Pure functions: parse, write back, transpose, check bar lengths.
//
// Text format (one string per staff, bars separated by "|"):
//   durations  w h q e s t   (whole, half, quarter, eighth, 16th, 32nd), "." after = dotted;
//              a duration stays until the next one, like in MuseScore's note input
//   tab note   fret/string           3/6  = 3rd fret on the 6th (lowest) string
//   staff note pitch with octave     C4 = middle C, F#3, Bb2
//   chord      (3/6 2/5 0/4)  or  (C4 E4 G4)
//   rest       r
//   tie        "-" after a note or chord ties it into the next one
// Example: "q 0/6 2/6 e 3/6 3/6 q 5/6 | h. (0/6 2/5 2/4) q r"

export type DurValue = 1 | 2 | 4 | 8 | 16 | 32;
export const DUR_LETTERS: Record<string, DurValue> = { w: 1, h: 2, q: 4, e: 8, s: 16, t: 32 };
const LETTER_OF: Record<DurValue, string> = { 1: 'w', 2: 'h', 4: 'q', 8: 'e', 16: 's', 32: 't' };

export interface TabNote {
  string: number; // 1 = highest string
  fret: number;
}
export interface Pitch {
  step: 'C' | 'D' | 'E' | 'F' | 'G' | 'A' | 'B';
  alter: -1 | 0 | 1;
  octave: number;
}
export type Note = TabNote | Pitch;
export const isTab = (n: Note): n is TabNote => 'fret' in n;

export interface NoteEvent {
  dur: DurValue;
  dots: 0 | 1;
  /** Empty = rest. */
  notes: Note[];
  tie?: boolean;
}

export type Bar = NoteEvent[];

export type StaffKind = 'tab' | 'staff';

// ---- parse / write -------------------------------------------------------------------------

export class NotationError extends Error {}

const PITCH = /^([A-G])(#|b)?(-?\d)$/;
const TABN = /^(\d{1,2})\/(\d)$/;

export function parseNote(tok: string): Note {
  let m = tok.match(TABN);
  if (m) return { fret: Number(m[1]), string: Number(m[2]) };
  m = tok.match(PITCH);
  if (m) return { step: m[1] as Pitch['step'], alter: m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0, octave: Number(m[3]) };
  throw new NotationError(`"${tok}" is not a note (tab: 3/6, staff: C4, F#3, Bb2)`);
}

export function parseBars(text: string | undefined): Bar[] {
  const src = (text ?? '').trim().replace(/^\|/, '').replace(/\|$/, '');
  if (!src.trim()) return [];
  let dur: DurValue = 4;
  let dots: 0 | 1 = 0;
  return src.split('|').map((barText) => {
    const bar: Bar = [];
    // Tokens: "(" … ")" groups, or single words.
    const toks = barText.match(/\([^)]*\)-?|\S+/g) ?? [];
    for (const tok of toks) {
      const d = tok.match(/^([whqest])(\.?)$/);
      if (d) {
        dur = DUR_LETTERS[d[1]];
        dots = d[2] ? 1 : 0;
        continue;
      }
      const tie = tok.endsWith('-') && tok !== '-';
      const body = tie ? tok.slice(0, -1) : tok;
      let notes: Note[];
      if (body === 'r') notes = [];
      else if (body.startsWith('(') && body.endsWith(')')) notes = body.slice(1, -1).trim().split(/\s+/).filter(Boolean).map(parseNote);
      else notes = [parseNote(body)];
      bar.push({ dur, dots, notes, ...(tie ? { tie: true } : {}) });
    }
    return bar;
  });
}

export function noteText(n: Note): string {
  return isTab(n) ? `${n.fret}/${n.string}` : `${n.step}${n.alter === 1 ? '#' : n.alter === -1 ? 'b' : ''}${n.octave}`;
}

export function writeBars(bars: Bar[]): string {
  let dur: DurValue | 0 = 0;
  let dots = -1;
  const out = bars.map((bar) => {
    const toks: string[] = [];
    for (const ev of bar) {
      if (ev.dur !== dur || ev.dots !== dots) {
        dur = ev.dur;
        dots = ev.dots;
        toks.push(LETTER_OF[ev.dur] + (ev.dots ? '.' : ''));
      }
      const body = ev.notes.length === 0 ? 'r' : ev.notes.length === 1 ? noteText(ev.notes[0]) : `(${ev.notes.map(noteText).join(' ')})`;
      toks.push(body + (ev.tie ? '-' : ''));
    }
    return toks.join(' ');
  });
  return out.join(' | ');
}

// ---- lengths -------------------------------------------------------------------------------

/** Length of an event in quarter notes. */
export function evLength(ev: Pick<NoteEvent, 'dur' | 'dots'>): number {
  return (4 / ev.dur) * (ev.dots ? 1.5 : 1);
}
export const barLength = (bar: Bar) => bar.reduce((n, ev) => n + evLength(ev), 0);
/** Length of a full bar in quarter notes for a time signature (6/8 → 3). */
export const fullBar = (sig: [number, number]) => (sig[0] * 4) / sig[1];

/** Splits a length in quarters into the fewest plain/dotted durations (for filling a bar with rests). */
export function splitLength(quarters: number): Pick<NoteEvent, 'dur' | 'dots'>[] {
  const out: Pick<NoteEvent, 'dur' | 'dots'>[] = [];
  let left = quarters;
  const options = ([1, 2, 4, 8, 16, 32] as DurValue[]).flatMap((dur) => [
    { dur, dots: 1 as const },
    { dur, dots: 0 as const },
  ]);
  while (left > 1e-6) {
    const fit = options.find((o) => evLength(o) <= left + 1e-6);
    if (!fit) break;
    out.push(fit);
    left -= evLength(fit);
  }
  return out;
}

// ---- pitch ---------------------------------------------------------------------------------

const STEP_SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 } as const;
const STEPS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;
const SHARP_SPELL: [Pitch['step'], -1 | 0 | 1][] = [['C', 0], ['C', 1], ['D', 0], ['D', 1], ['E', 0], ['F', 0], ['F', 1], ['G', 0], ['G', 1], ['A', 0], ['A', 1], ['B', 0]];
const FLAT_SPELL: [Pitch['step'], -1 | 0 | 1][] = [['C', 0], ['D', -1], ['D', 0], ['E', -1], ['E', 0], ['F', 0], ['G', -1], ['G', 0], ['A', -1], ['A', 0], ['B', -1], ['B', 0]];

export const midiOf = (p: Pitch) => (p.octave + 1) * 12 + STEP_SEMI[p.step] + p.alter;

export function pitchOf(midi: number, preferFlats = false): Pitch {
  const [step, alter] = (preferFlats ? FLAT_SPELL : SHARP_SPELL)[((midi % 12) + 12) % 12];
  return { step, alter, octave: Math.floor(midi / 12) - 1 };
}

/** Diatonic position (C0 = 0, D0 = 1 …): which staff line or space a note sits on. */
export const diatonic = (p: Pitch) => p.octave * 7 + STEPS.indexOf(p.step);

// ---- strings -------------------------------------------------------------------------------

/** Open-string pitches, string 1 (highest) first. */
export const TUNINGS = {
  guitar: [64, 59, 55, 50, 45, 40], // E4 B3 G3 D3 A2 E2
  bass: [43, 38, 33, 28], // G2 D2 A1 E1
};
export function tuningFor(partId: string, partName = ''): number[] {
  return /bass|basa/i.test(`${partId} ${partName}`) ? TUNINGS.bass : TUNINGS.guitar;
}
export const MAX_FRET = 24;

/** Transposes a tab note; moves to another string when the fret would leave 0…24. */
export function transposeTab(n: TabNote, semitones: number, tuning: number[]): TabNote {
  const midi = tuning[n.string - 1] + n.fret + semitones;
  const fret = n.fret + semitones;
  if (fret >= 0 && fret <= MAX_FRET) return { string: n.string, fret };
  // Nearest string that can play the pitch, preferring low frets.
  let best: TabNote | null = null;
  tuning.forEach((open, i) => {
    const f = midi - open;
    if (f >= 0 && f <= MAX_FRET && (!best || f < best.fret)) best = { string: i + 1, fret: f };
  });
  return best ?? { string: n.string, fret: Math.max(0, Math.min(MAX_FRET, fret)) };
}

export function transposeBars(bars: Bar[], semitones: number, tuning: number[]): Bar[] {
  if (!semitones) return bars;
  const flats = semitones < 0;
  return bars.map((bar) =>
    bar.map((ev) => ({
      ...ev,
      notes: ev.notes.map((n) => (isTab(n) ? transposeTab(n, semitones, tuning) : pitchOf(midiOf(n) + semitones, flats))),
    })),
  );
}

// ---- song storage --------------------------------------------------------------------------

/** What a section stores for a part: one staff/tab, or right + left hand for piano. */
export type PartNotes = string | { rh?: string; lh?: string };

export interface StaffNotes {
  kind: StaffKind;
  clef: 'treble' | 'bass' | 'tab';
  /** Label shown left of the staff ("RH", "LH") or ''. */
  label: string;
  bars: Bar[];
}

/** Turns a section's stored notes for a part into staves ready to draw. Throws NotationError. */
export function stavesOf(notes: PartNotes | undefined, kind: StaffKind): StaffNotes[] {
  if (notes === undefined) return [];
  if (typeof notes === 'string') return [{ kind, clef: kind === 'tab' ? 'tab' : 'treble', label: '', bars: parseBars(notes) }];
  return [
    { kind: 'staff', clef: 'treble', label: 'RH', bars: parseBars(notes.rh) },
    { kind: 'staff', clef: 'bass', label: 'LH', bars: parseBars(notes.lh) },
  ];
}

/** Problems in a section's notes (bar too long, unknown note…), for the editor and song loading. */
export function checkNotes(text: string | undefined, sig: [number, number]): string[] {
  try {
    const bars = parseBars(text);
    const full = fullBar(sig);
    return bars.flatMap((b, i) => (barLength(b) > full + 1e-6 ? [`bar ${i + 1} is too long`] : []));
  } catch (e) {
    return [(e as Error).message];
  }
}
