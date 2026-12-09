import { describe, expect, it } from 'vitest';
import type { Song } from './song';
import { beatEvents, buildTimeline, countInAt, positionAt, type TransportState } from './timeline';

const song: Song = {
  id: 't',
  title: 'Test',
  bpm: 120, // 0.5 s per beat, 2 s per 4/4 bar
  timeSignature: [4, 4],
  sections: [
    { name: 'Intro', bars: 2 },
    { name: 'Chorus', bars: 1, repeat: 2 },
    { name: 'Bridge', bars: 1, bpm: 60, timeSignature: [3, 4] }, // 1 s per beat, 3 s bar
  ],
};
const tl = buildTimeline(song);

const playing = (over: Partial<TransportState> = {}): TransportState => ({
  songId: 't',
  playing: true,
  startServerTime: 10_000,
  startSongTime: 0,
  countInBeats: 4,
  countInBeatDur: 0.5,
  rate: 1,
  transpose: 0,
  locked: false,
  ...over,
});

describe('buildTimeline', () => {
  it('expands repeats and applies tempo / time-signature changes', () => {
    expect(tl.passes.map((p) => `${p.name}${p.pass}/${p.passes}`)).toEqual(['Intro1/1', 'Chorus1/2', 'Chorus2/2', 'Bridge1/1']);
    expect(tl.bars.map((b) => b.start)).toEqual([0, 2, 4, 6, 8]);
    expect(tl.bars[4]).toMatchObject({ beats: 3, beatDur: 1 });
    expect(tl.duration).toBe(11);
  });
});

describe('positionAt', () => {
  it('is stopped / waiting / counting in / playing / ended', () => {
    expect(positionAt(tl, { ...playing(), playing: false }, 0).phase).toBe('stopped');
    expect(positionAt(tl, playing(), 9_999).phase).toBe('waiting');
    expect(positionAt(tl, playing(), 11_250)).toMatchObject({ phase: 'countin', beat: 2 });
    // count-in is 2 s, so server 12_000 = song time 0
    expect(positionAt(tl, playing(), 12_000)).toMatchObject({ phase: 'playing', songTime: 0, beat: 0 });
    const p = positionAt(tl, playing(), 12_000 + 9_500); // song 9.5 s: bridge, beat 2 (1 s beats)
    expect(p).toMatchObject({ phase: 'playing', beat: 1 });
    if (p.phase === 'playing') expect(p.bar.index).toBe(4);
    expect(positionAt(tl, playing(), 12_000 + 11_000).phase).toBe('ended');
  });

  it('starts from a chosen section and honours the practice rate', () => {
    const st = playing({ startSongTime: tl.passes[2].start, countInBeats: 0, rate: 0.5 });
    const p = positionAt(tl, st, 10_000 + 2_000); // 2 s real at half speed = 1 s of song
    expect(p).toMatchObject({ phase: 'playing', songTime: 7, beat: 2 });
  });
});

describe('beatEvents', () => {
  it('lists every beat exactly once across consecutive windows', () => {
    const st = playing();
    const all = [];
    for (let t = 9_000; t < 30_000; t += 37) all.push(...beatEvents(tl, st, t, t + 37));
    const countIn = all.filter((e) => e.kind === 'countin');
    const beats = all.filter((e) => e.kind === 'beat');
    expect(countIn.map((e) => e.serverTime)).toEqual([10_000, 10_500, 11_000, 11_500]);
    expect(beats.length).toBe(4 * 4 + 3);
    expect(beats[0]).toMatchObject({ serverTime: 12_000, downbeat: true, bar: 0 });
    expect(beats.at(-1)).toMatchObject({ serverTime: 12_000 + 10_000, bar: 4, beat: 2 });
    expect(new Set(all.map((e) => e.serverTime)).size).toBe(all.length);
  });

  it('starts mid-song without clicks from earlier bars', () => {
    const st = playing({ startSongTime: 8, countInBeats: 0 });
    const evs = beatEvents(tl, st, 0, 100_000);
    expect(evs.map((e) => e.serverTime)).toEqual([10_000, 11_000, 12_000]);
  });
});

describe('countInAt', () => {
  it('uses the bar length and tempo where playback starts', () => {
    expect(countInAt(tl, 0, 1)).toEqual({ beats: 4, beatDur: 0.5 });
    expect(countInAt(tl, 8, 2)).toEqual({ beats: 6, beatDur: 1 });
  });
});
