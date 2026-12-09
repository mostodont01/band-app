import { describe, expect, it } from 'vitest';
import type { Song } from '../shared/song';
import { STOPPED } from '../shared/timeline';
import { applyCommand, START_LEAD_MS } from './transport';

const mk = (id: string): Song => ({ id, title: id, bpm: 120, timeSignature: [4, 4], sections: [{ name: 'A', bars: 4 }] });
const songs = [mk('one'), mk('two')];
const ok = (r: ReturnType<typeof applyCommand>) => {
  if ('error' in r) throw new Error(r.error);
  return r.state;
};

describe('applyCommand', () => {
  it('next loads the following song and starts its count-in', () => {
    const s = ok(applyCommand({ ...STOPPED, songId: 'one' }, { kind: 'next' }, songs, 1000, false));
    expect(s).toMatchObject({ songId: 'two', playing: true, startServerTime: 1000 + START_LEAD_MS, countInBeats: 4 });
    expect(applyCommand(s, { kind: 'next' }, songs, 2000, false)).toEqual({ error: 'That was the last song' });
  });
  it('the concert lock lets only the conductor control', () => {
    const locked = ok(applyCommand({ ...STOPPED, songId: 'one' }, { kind: 'lock', locked: true }, songs, 0, true));
    expect('error' in applyCommand(locked, { kind: 'play' }, songs, 0, false)).toBe(true);
    expect(ok(applyCommand(locked, { kind: 'play' }, songs, 0, true)).playing).toBe(true);
    expect('error' in applyCommand(STOPPED, { kind: 'lock', locked: true }, songs, 0, false)).toBe(true);
  });
  it('a tempo change mid-song keeps the position', () => {
    const playing = ok(applyCommand({ ...STOPPED, songId: 'one' }, { kind: 'play' }, songs, 0, true));
    // count-in 4 beats × 0.5 s = 2 s, then 1 s into the song
    const now = START_LEAD_MS + 3000;
    const s = ok(applyCommand(playing, { kind: 'rate', rate: 0.5 }, songs, now, true));
    expect(s).toMatchObject({ rate: 0.5, startServerTime: now, countInBeats: 0 });
    expect(s.startSongTime).toBeCloseTo(1);
  });
  it('transpose is kept within an octave', () => {
    expect(ok(applyCommand(STOPPED, { kind: 'transpose', semitones: -2 }, songs, 0, false)).transpose).toBe(-2);
    expect('error' in applyCommand(STOPPED, { kind: 'transpose', semitones: 12 }, songs, 0, false)).toBe(true);
  });
});
