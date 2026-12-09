// Song model shared by server and clients.

export const ROLES = ['drums', 'guitar', 'bass', 'keys', 'vocals'] as const;
export type Role = (typeof ROLES)[number];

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
    });
  }
  return errors;
}

function isTimeSig(t: unknown): t is [number, number] {
  return Array.isArray(t) && t.length === 2 && t.every((n) => Number.isInteger(n) && n > 0);
}
