// Song model shared by server and clients.

import type { PartNotes } from './notation';
import { LAYERS, type Layer, type PartDef } from './parts';

export interface Section {
  /** e.g. "Verse", "Chorus", "Bridge" — also used for voice cues. */
  name: string;
  /** Number of bars in one pass of this section. */
  bars: number;
  /** How many times the section is played in a row (default 1). */
  repeat?: number;
  /** Tempo change starting at this section (stays until changed again). */
  bpm?: number;
  /** Time-signature change starting at this section (stays until changed again). */
  timeSignature?: [number, number];
  /** Chords and lyrics: "[C]Hello [G]world" lines and/or "| C | G | Am | F |" chord charts. */
  lines?: string;
  /** Cue everyone sees for this section, e.g. "stop on 4", "everyone quiet". */
  cue?: string;
  /** Cues for single parts, e.g. { drums: "fill into chorus" }. */
  cues?: Record<string, string>;
  /** View overrides for this section per part, e.g. { bass: [notes], piano: [lyrics] }. */
  view?: Record<string, Layer[]>;
  /** Notes per part: tab/staff text (see shared/notation.ts), piano as { rh, lh }. */
  notes?: Record<string, PartNotes>;
}

export interface Song {
  /** File name without extension; set by the server. */
  id: string;
  title: string;
  artist?: string;
  /** Beats per minute; a "beat" is the time-signature denominator (quarter in 4/4, eighth in 6/8). */
  bpm: number;
  timeSignature: [number, number];
  /** Bars of click before the song starts (default 1). */
  countInBars?: number;
  sections: Section[];
  /** Parts of this song by id, e.g. { bass: { name: Bass, notation: tab } }. */
  parts?: Record<string, PartDef>;
  /** Who plays what in this song: person name → part ids, e.g. { Vojta: [bass] }. */
  lineup?: Record<string, string[]>;
}

/** Basic validation for songs loaded from disk. Returns a list of problems (empty = OK). */
export function validateSong(s: unknown): string[] {
  const errors: string[] = [];
  const song = s as Partial<Song>;
  if (!song || typeof song !== 'object') return ['not an object'];
  if (typeof song.title !== 'string' || !song.title) errors.push('missing title');
  if (typeof song.bpm !== 'number' || song.bpm <= 0) errors.push('bpm must be a positive number');
  if (!isTimeSig(song.timeSignature)) errors.push('timeSignature must look like [4, 4]');
  if (!Array.isArray(song.sections) || song.sections.length === 0) {
    errors.push('needs at least one section');
  } else {
    song.sections.forEach((sec, i) => {
      if (typeof sec?.name !== 'string') errors.push(`section ${i + 1}: missing name`);
      if (!Number.isInteger(sec?.bars) || sec.bars <= 0) errors.push(`section ${i + 1}: bars must be a positive integer`);
      if (sec?.repeat !== undefined && (!Number.isInteger(sec.repeat) || sec.repeat < 1))
        errors.push(`section ${i + 1}: repeat must be a positive integer`);
      if (sec?.bpm !== undefined && (typeof sec.bpm !== 'number' || sec.bpm <= 0))
        errors.push(`section ${i + 1}: bpm must be a positive number`);
      if (sec?.timeSignature !== undefined && !isTimeSig(sec.timeSignature))
        errors.push(`section ${i + 1}: timeSignature must look like [3, 4]`);
      for (const [part, layers] of Object.entries(sec?.view ?? {}))
        if (!isLayers(layers)) errors.push(`section ${i + 1}: view of ${part} must be a list of ${LAYERS.join('/')}`);
    });
  }
  const parts = song.parts ?? {};
  for (const [id, p] of Object.entries(parts)) {
    if (p?.view !== undefined && !isLayers(p.view)) errors.push(`part ${id}: view must be a list of ${LAYERS.join('/')}`);
  }
  for (const [person, ids] of Object.entries(song.lineup ?? {})) {
    if (!Array.isArray(ids)) errors.push(`lineup ${person}: must be a list of parts`);
    else for (const id of ids) if (song.parts && !(id in parts)) errors.push(`lineup ${person}: unknown part "${id}"`);
  }
  return errors;
}

function isTimeSig(t: unknown): t is [number, number] {
  return Array.isArray(t) && t.length === 2 && t.every((n) => Number.isInteger(n) && n > 0);
}

function isLayers(v: unknown): v is Layer[] {
  return Array.isArray(v) && v.every((l) => (LAYERS as readonly string[]).includes(l));
}
