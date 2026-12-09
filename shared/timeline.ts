// Timeline math: turns a song's structure into bars with absolute times, and answers
// "where are we right now?" from the shared transport state. Pure functions, no DOM —
// used by the server, every player screen and the click scheduler.

import type { Song } from './song';

export interface Bar {
  index: number;
  /** Index into timeline.passes (a section pass = one play-through of a section, repeats expanded). */
  passIndex: number;
  /** 0-based bar number inside the pass. */
  barInPass: number;
  /** Start time in song seconds. */
  start: number;
  beats: number;
  beatDur: number;
}

export interface SectionPass {
  sectionIndex: number;
  name: string;
  /** 1-based pass number when the section repeats, e.g. "Chorus (2/2)". */
  pass: number;
  passes: number;
  firstBar: number;
  bars: number;
  start: number;
  end: number;
  bpm: number;
  timeSignature: [number, number];
}

export interface Timeline {
  bars: Bar[];
  passes: SectionPass[];
  duration: number;
}

export function buildTimeline(song: Song): Timeline {
  const bars: Bar[] = [];
  const passes: SectionPass[] = [];
  let t = 0;
  let bpm = song.bpm;
  let sig = song.timeSignature;
  song.sections.forEach((sec, sectionIndex) => {
    if (sec.bpm) bpm = sec.bpm;
    if (sec.timeSignature) sig = sec.timeSignature;
    const beatDur = 60 / bpm;
    const reps = sec.repeat ?? 1;
    for (let p = 1; p <= reps; p++) {
      const pass: SectionPass = {
        sectionIndex,
        name: sec.name,
        pass: p,
        passes: reps,
        firstBar: bars.length,
        bars: sec.bars,
        start: t,
        end: t,
        bpm,
        timeSignature: sig,
      };
      for (let b = 0; b < sec.bars; b++) {
        bars.push({ index: bars.length, passIndex: passes.length, barInPass: b, start: t, beats: sig[0], beatDur });
        t += sig[0] * beatDur;
      }
      pass.end = t;
      passes.push(pass);
    }
  });
  return { bars, passes, duration: t };
}

/** The shared playback state. The server owns it; everyone derives their position from it. */
export interface TransportState {
  songId: string | null;
  playing: boolean;
  /** Server clock (ms) when the count-in starts (playback start if there is no count-in). */
  startServerTime: number;
  /** Song time (s) where playback begins after the count-in, e.g. the start of a chosen section. */
  startSongTime: number;
  countInBeats: number;
  /** Count-in beat length in seconds at rate 1. */
  countInBeatDur: number;
  /** Playback speed, 1 = normal, 0.8 = practice at 80 %. */
  rate: number;
  /** Semitones the chords are moved up (+) or down (-) for everyone. */
  transpose: number;
  /** Concert lock: only the conductor (laptop) may control playback. */
  locked: boolean;
}

export const STOPPED: TransportState = {
  songId: null,
  playing: false,
  startServerTime: 0,
  startSongTime: 0,
  countInBeats: 0,
  countInBeatDur: 0.5,
  rate: 1,
  transpose: 0,
  locked: false,
};

export type Position =
  | { phase: 'stopped' }
  | { phase: 'waiting' }
  | { phase: 'countin'; beat: number; beats: number; beatPhase: number }
  | { phase: 'playing'; songTime: number; bar: Bar; beat: number; beatPhase: number }
  | { phase: 'ended' };

/** Index of the bar that contains songTime (binary search). */
export function barIndexAt(tl: Timeline, songTime: number): number {
  let lo = 0;
  let hi = tl.bars.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (tl.bars[mid].start <= songTime + 1e-9) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function positionAt(tl: Timeline, st: TransportState, serverNow: number): Position {
  if (!st.playing) return { phase: 'stopped' };
  const elapsed = ((serverNow - st.startServerTime) / 1000) * st.rate;
  if (elapsed < 0) return { phase: 'waiting' };
  const countInDur = st.countInBeats * st.countInBeatDur;
  if (elapsed < countInDur) {
    const x = elapsed / st.countInBeatDur;
    const beat = Math.floor(x);
    return { phase: 'countin', beat, beats: st.countInBeats, beatPhase: x - beat };
  }
  const songTime = st.startSongTime + elapsed - countInDur;
  if (songTime >= tl.duration) return { phase: 'ended' };
  const bar = tl.bars[barIndexAt(tl, songTime)];
  const x = (songTime - bar.start) / bar.beatDur;
  const beat = Math.min(Math.floor(x), bar.beats - 1);
  return { phase: 'playing', songTime, bar, beat, beatPhase: x - beat };
}

export interface BeatEvent {
  serverTime: number;
  kind: 'countin' | 'beat';
  /** First beat of a bar (or of the count-in bar). */
  downbeat: boolean;
  /** Bar index for 'beat' events. */
  bar: number;
  beat: number;
}

/** All beats that fall in [fromServer, toServer). Contiguous windows never duplicate or skip a beat. */
export function beatEvents(tl: Timeline, st: TransportState, fromServer: number, toServer: number): BeatEvent[] {
  if (!st.playing || toServer <= fromServer) return [];
  const toElapsed = (ms: number) => ((ms - st.startServerTime) / 1000) * st.rate;
  const toServerTime = (elapsed: number) => st.startServerTime + (elapsed / st.rate) * 1000;
  const ea = toElapsed(fromServer);
  const eb = toElapsed(toServer);
  const out: BeatEvent[] = [];
  const countInDur = st.countInBeats * st.countInBeatDur;
  // A small epsilon keeps a beat that lands exactly on a window edge in exactly one window.
  const inWindow = (e: number) => e >= ea - 1e-9 && e < eb - 1e-9;

  const beatsPerBar = beatsPerCountInBar(tl, st);
  for (let k = Math.max(0, Math.ceil(ea / st.countInBeatDur - 1e-9)); k < st.countInBeats; k++) {
    const e = k * st.countInBeatDur;
    if (e >= eb - 1e-9) break;
    if (inWindow(e)) out.push({ serverTime: toServerTime(e), kind: 'countin', downbeat: k % beatsPerBar === 0, bar: -1, beat: k });
  }

  const sa = st.startSongTime + Math.max(ea, countInDur) - countInDur;
  const sb = st.startSongTime + eb - countInDur;
  if (sb > st.startSongTime && sa < tl.duration) {
    for (let i = barIndexAt(tl, sa); i < tl.bars.length && tl.bars[i].start < sb; i++) {
      const bar = tl.bars[i];
      for (let j = 0; j < bar.beats; j++) {
        const t = bar.start + j * bar.beatDur;
        if (t < st.startSongTime - 1e-9) continue;
        const e = t - st.startSongTime + countInDur;
        if (inWindow(e)) out.push({ serverTime: toServerTime(e), kind: 'beat', downbeat: j === 0, bar: i, beat: j });
      }
    }
  }
  return out;
}

function beatsPerCountInBar(tl: Timeline, st: TransportState): number {
  if (tl.bars.length === 0) return 4;
  return tl.bars[barIndexAt(tl, st.startSongTime)].beats;
}

/** Count-in (beats, beat length) for starting playback at songTime. */
export function countInAt(tl: Timeline, songTime: number, countInBars: number): { beats: number; beatDur: number } {
  const bar = tl.bars[barIndexAt(tl, songTime)];
  return { beats: bar.beats * countInBars, beatDur: bar.beatDur };
}
