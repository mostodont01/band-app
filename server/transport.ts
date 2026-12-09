// Playback commands → new transport state. Pure, so it can be tested without sockets.

import type { Command } from '../shared/protocol';
import type { Song } from '../shared/song';
import { buildTimeline, countInAt, STOPPED, type TransportState } from '../shared/timeline';

/** Delay between pressing play and the first count-in click, so every device has the message in time. */
export const START_LEAD_MS = 400;

export type Result = { state: TransportState } | { error: string };

export function applyCommand(
  state: TransportState,
  cmd: Command,
  songs: Song[],
  now: number,
  fromConductor: boolean,
): Result {
  if (state.locked && !fromConductor) return { error: 'Locked for the concert: only the laptop can control' };
  switch (cmd.kind) {
    case 'select': {
      if (!songs.some((s) => s.id === cmd.songId)) return { error: `Unknown song ${cmd.songId}` };
      return { state: selectSong(state, cmd.songId) };
    }
    case 'next': {
      if (!songs.length) return { error: 'No songs' };
      const i = songs.findIndex((s) => s.id === state.songId);
      if (i === songs.length - 1) return { error: 'That was the last song' };
      return play(selectSong(state, songs[i + 1].id), songs, 0, now);
    }
    case 'play':
      return play(state, songs, cmd.fromPass ?? 0, now);
    case 'stop':
      return { state: { ...state, playing: false } };
    case 'transpose':
      if (!Number.isInteger(cmd.semitones) || Math.abs(cmd.semitones) > 11) return { error: 'Transpose must be -11…11' };
      return { state: { ...state, transpose: cmd.semitones } };
    case 'rate': {
      if (!(cmd.rate >= 0.25 && cmd.rate <= 2)) return { error: 'Tempo must be 25–200 %' };
      if (!state.playing) return { state: { ...state, rate: cmd.rate } };
      // Keep the current position when the tempo changes mid-song: restart from "now" at the new rate.
      const elapsed = ((now - state.startServerTime) / 1000) * state.rate;
      const countInDur = state.countInBeats * state.countInBeatDur;
      if (elapsed < countInDur) return { state: { ...state, rate: cmd.rate } };
      return {
        state: {
          ...state,
          rate: cmd.rate,
          startServerTime: now,
          startSongTime: state.startSongTime + elapsed - countInDur,
          countInBeats: 0,
        },
      };
    }
    case 'lock':
      if (!fromConductor) return { error: 'Only the laptop can lock' };
      return { state: { ...state, locked: cmd.locked } };
  }
}

function selectSong(state: TransportState, songId: string): TransportState {
  return { ...STOPPED, songId, rate: state.rate, locked: state.locked };
}

function play(state: TransportState, songs: Song[], fromPass: number, now: number): Result {
  const song = songs.find((s) => s.id === state.songId);
  if (!song) return { error: 'No song selected' };
  const tl = buildTimeline(song);
  const pass = tl.passes[fromPass];
  if (!pass) return { error: 'No such section' };
  const countIn = countInAt(tl, pass.start, song.countInBars ?? 1);
  return {
    state: {
      ...state,
      songId: song.id,
      playing: true,
      startServerTime: now + START_LEAD_MS,
      startSongTime: pass.start,
      countInBeats: countIn.beats,
      countInBeatDur: countIn.beatDur,
    },
  };
}
