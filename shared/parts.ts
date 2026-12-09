// Parts, line-ups and what each person sees. Pure functions, shared by server, screens and tests.
//
// A song has parts (acoustic guitar, bass, piano, vocals, drums...). Its line-up says which person
// plays which part(s) in this song. For every section, each part has a view: a mix of layers
// (map = structure only, chords, lyrics, notes). A person sees the union of their parts' layers.

import { stavesOf, type StaffKind, type StaffNotes } from './notation';
import type { Section, Song } from './song';
import type { Timeline } from './timeline';

export const LAYERS = ['map', 'chords', 'lyrics', 'notes'] as const;
export type Layer = (typeof LAYERS)[number];

export interface PartDef {
  /** Shown to the player, e.g. "Bass", "Acoustic guitar". */
  name: string;
  /** How notes are written for this part: tab (guitars, bass), staff (piano) or none. */
  notation?: 'tab' | 'staff' | 'none';
  /** Number of strings for tab (default: 4 for bass, 6 otherwise). */
  strings?: number;
  /** Default layers for the whole song; sections can override. */
  view?: Layer[];
}

/** Default view when a part doesn't say: drums the map, vocals the lyrics, the rest chords. */
export function defaultView(partId: string, part?: PartDef): Layer[] {
  const s = `${partId} ${part?.name ?? ''}`.toLowerCase();
  if (/drum|bic/.test(s)) return ['map'];
  if (/voc|sing|zpev|zpěv/.test(s)) return ['lyrics'];
  return ['chords'];
}

/** How a part's notes are written when the song doesn't say: piano/keys staff, drums/vocals none, rest tab. */
export function notationOf(song: Song, partId: string): StaffKind | 'none' {
  const part = song.parts?.[partId];
  if (part?.notation) return part.notation;
  const s = `${partId} ${part?.name ?? ''}`.toLowerCase();
  if (/drum|bic|voc|sing|zpev|zpěv/.test(s)) return 'none';
  if (/piano|keys|klav|synth|organ/.test(s)) return 'staff';
  return 'tab';
}

export function stringsOf(song: Song, partId: string): number {
  const part = song.parts?.[partId];
  return part?.strings ?? (/bass|basa/i.test(`${partId} ${part?.name ?? ''}`) ? 4 : 6);
}

/** Layers one part shows in one section. */
export function partView(song: Song, partId: string, section: Section): Layer[] {
  const part = song.parts?.[partId];
  return section.view?.[partId] ?? part?.view ?? defaultView(partId, part);
}

/** Parts a person plays in this song ([] = not playing). Names compare case-insensitively. */
export function partsOf(song: Song, person: string): string[] {
  const key = Object.keys(song.lineup ?? {}).find((k) => k.toLowerCase() === person.toLowerCase());
  return key ? song.lineup![key] : [];
}

/** Layers a person sees in a section. Songs without a line-up show everyone chords + lyrics. */
export function personView(song: Song, person: string | null, section: Section): Layer[] {
  if (!song.lineup || !person) return ['chords', 'lyrics'];
  const parts = partsOf(song, person);
  if (parts.length === 0) return ['map'];
  const set = new Set<Layer>();
  for (const p of parts) for (const l of partView(song, p, section)) set.add(l);
  return LAYERS.filter((l) => set.has(l));
}

/** Everyone named in any song's line-up, in order of first appearance. */
export function members(songs: Song[]): string[] {
  const out: string[] = [];
  for (const s of songs)
    for (const name of Object.keys(s.lineup ?? {}))
      if (!out.some((n) => n.toLowerCase() === name.toLowerCase())) out.push(name);
  return out;
}

export const partName = (song: Song, id: string) => song.parts?.[id]?.name ?? id;

export interface LineupChange {
  person: string;
  from: string[];
  to: string[];
}

/** Who has to switch instruments going from `prev` to `next` (part names, not ids). */
export function lineupChanges(prev: Song | undefined, next: Song): LineupChange[] {
  const out: LineupChange[] = [];
  for (const person of Object.keys(next.lineup ?? {})) {
    const to = partsOf(next, person).map((p) => partName(next, p));
    const from = prev ? partsOf(prev, person).map((p) => partName(prev, p)) : [];
    if (!prev || to.join('+').toLowerCase() !== from.join('+').toLowerCase()) out.push({ person, from, to });
  }
  return out;
}

// ---- chord / lyric lines -------------------------------------------------------------------

export interface ChordAt {
  chord: string;
  /** Character position in the lyric text the chord sits over (chart lines: bar cell index). */
  at: number;
}

export interface Line {
  /** Lyric text without the [chords]; '' for chord-chart lines. */
  text: string;
  chords: ChordAt[];
  /** For chart lines ("| C | G Am |"): chords per bar. */
  barChords?: string[][];
  /** First bar of the line inside the section pass (0-based) and how many bars it lasts. */
  bar: number;
  bars: number;
}

const CHART = /^\s*\|.*\|\s*$/;
const BARS_TAG = /\s*\{(\d+)\}\s*$/;

/**
 * Parses a section's `lines` text. Two kinds of lines:
 * - lyrics with inline chords, ChordPro style: "[C]Hello [G]world"; an optional "{2}" at the end
 *   says it lasts 2 bars, otherwise the bars left over are shared out evenly;
 * - chord charts, one cell per bar: "| C | G | Am F | F |".
 */
export function parseLines(text: string | undefined, sectionBars: number): Line[] {
  const raw = (text ?? '').split('\n').map((l) => l.trimEnd()).filter((l) => l.trim() !== '');
  const lines: (Line & { fixed: boolean })[] = raw.map((l) => {
    if (CHART.test(l)) {
      const cells = l.trim().slice(1, -1).split('|').map((c) => c.trim().split(/\s+/).filter(Boolean));
      return {
        text: '',
        chords: cells.flatMap((c, i) => c.map((chord) => ({ chord, at: i }))),
        barChords: cells,
        bar: 0,
        bars: cells.length,
        fixed: true,
      };
    }
    const m = l.match(BARS_TAG);
    const body = m ? l.slice(0, m.index) : l;
    const chords: ChordAt[] = [];
    let plain = '';
    for (const part of body.split(/(\[[^\]]*\])/)) {
      if (part.startsWith('[') && part.endsWith(']')) chords.push({ chord: part.slice(1, -1), at: plain.length });
      else plain += part;
    }
    return { text: plain, chords, bar: 0, bars: m ? Number(m[1]) : 0, fixed: !!m };
  });

  const free = lines.filter((l) => !l.fixed);
  const left = Math.max(0, sectionBars - lines.reduce((n, l) => n + (l.fixed ? l.bars : 0), 0));
  free.forEach((l, i) => {
    l.bars = Math.floor(left / free.length) + (i < left % free.length ? 1 : 0);
  });
  let bar = 0;
  return lines.map(({ fixed: _f, ...l }) => {
    const line = { ...l, bar };
    bar += l.bars;
    return line;
  });
}

// ---- rows: what one person's screen scrolls through ------------------------------------------

export interface Row {
  passIndex: number;
  /** Absolute bar index in the timeline where this row starts. */
  firstBar: number;
  bars: number;
  /** Set on the first row of each section pass. */
  heading?: string;
  layers: Layer[];
  line?: Line;
  /** Short cue for this person in this section, e.g. "stop on 4". */
  cue?: string;
  /** Notes rows: a few bars of one part's notation. */
  notes?: { partId: string; partName: string; kind: StaffKind; strings: number; staves: StaffNotes[]; error?: string };
  /** Lyric / chord lines sung or played during a notes row (shown under the notes). */
  under?: Line[];
}

/** Bars per notes row. */
export const BARS_PER_ROW = 4;

/** Turns the song into the list of rows one person's screen shows, in playing order. */
export function rowsFor(song: Song, tl: Timeline, person: string | null): Row[] {
  const rows: Row[] = [];
  const parts = song.lineup && person ? partsOf(song, person) : [];
  tl.passes.forEach((pass, passIndex) => {
    const sec = song.sections[pass.sectionIndex];
    const layers = personView(song, person, sec);
    const cue = cueFor(sec, parts);
    const heading = pass.passes > 1 ? `${pass.name} (${pass.pass}/${pass.passes})` : pass.name;
    const allLines = parseLines(sec.lines, pass.bars);
    const noteParts = layers.includes('notes')
      ? parts.filter((p) => sec.notes?.[p] !== undefined && notationOf(song, p) !== 'none' && partView(song, p, sec).includes('notes'))
      : [];
    if (noteParts.length) {
      const sheets = noteParts.map((p) => {
        try {
          return { p, staves: stavesOf(sec.notes![p], notationOf(song, p) as StaffKind) };
        } catch (e) {
          return { p, staves: [] as StaffNotes[], error: (e as Error).message };
        }
      });
      const words = layers.includes('lyrics') || layers.includes('chords');
      for (let a = 0; a < pass.bars; a += BARS_PER_ROW) {
        const n = Math.min(BARS_PER_ROW, pass.bars - a);
        sheets.forEach((sh, k) => {
          rows.push({
            passIndex,
            firstBar: pass.firstBar + a,
            bars: n,
            heading: a === 0 && k === 0 ? heading : undefined,
            layers,
            cue: a === 0 && k === 0 ? cue : undefined,
            notes: {
              partId: sh.p,
              partName: partName(song, sh.p),
              kind: notationOf(song, sh.p) as StaffKind,
              strings: stringsOf(song, sh.p),
              staves: sh.staves.map((st) => ({ ...st, bars: st.bars.slice(a, a + n) })),
              error: sh.error,
            },
            under: words && k === sheets.length - 1 ? allLines.filter((l) => l.bar < a + n && l.bar + Math.max(1, l.bars) > a && !l.barChords) : undefined,
          });
        });
      }
      return;
    }
    const lines = allLines.filter((l) => showsLine(l, layers));
    if (lines.length === 0) {
      rows.push({ passIndex, firstBar: pass.firstBar, bars: pass.bars, heading, layers, cue });
      return;
    }
    lines.forEach((line, i) => {
      // The first row of a pass starts with the pass, even if the first shown line starts later.
      const first = i === 0 ? pass.firstBar : pass.firstBar + line.bar;
      const end = i + 1 < lines.length ? pass.firstBar + lines[i + 1].bar : pass.firstBar + pass.bars;
      rows.push({
        passIndex,
        firstBar: first,
        bars: end - first,
        heading: i === 0 ? heading : undefined,
        layers,
        line,
        cue: i === 0 ? cue : undefined,
      });
    });
  });
  return rows;
}

function showsLine(l: Line, layers: Layer[]): boolean {
  const chords = layers.includes('chords') || layers.includes('notes'); // notes fall back to chords for now
  if (l.barChords) return chords;
  return layers.includes('lyrics') ? l.text.trim() !== '' || (chords && l.chords.length > 0) : chords && l.chords.length > 0;
}

function cueFor(sec: Section, parts: string[]): string | undefined {
  const own = parts.map((p) => sec.cues?.[p]).filter(Boolean);
  return [sec.cue, ...own].filter(Boolean).join(' · ') || undefined;
}

/** Index of the row that contains the given absolute bar (-1 before the first row). */
export function rowAt(rows: Row[], bar: number): number {
  let found = -1;
  for (let i = 0; i < rows.length && rows[i].firstBar <= bar; i++) found = i;
  return found;
}

// ---- transpose -----------------------------------------------------------------------------

const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const NOTE = /^([A-G])([#b]?)/;

function noteIndex(letter: string, acc: string): number {
  const base = SHARPS.indexOf(letter);
  return (base + (acc === '#' ? 1 : acc === 'b' ? -1 : 0) + 12) % 12;
}

/** Transposes a chord name ("F#m7/C#" + 2 → "G#m7/D#"). Unknown text is returned unchanged. */
export function transposeChord(chord: string, semitones: number, preferFlats = false): string {
  const n = ((semitones % 12) + 12) % 12;
  if (n === 0) return chord;
  const shift = (note: string) => {
    const m = note.match(NOTE);
    if (!m) return note;
    const names = preferFlats || m[2] === 'b' ? FLATS : SHARPS;
    return names[(noteIndex(m[1], m[2]) + n) % 12] + note.slice(m[0].length);
  };
  const m = chord.match(/^([A-G][#b]?)([^/]*)(?:\/([A-G][#b]?))?$/);
  if (!m) return chord;
  return shift(m[1]) + m[2] + (m[3] ? '/' + shift(m[3]) : '');
}
