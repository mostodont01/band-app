// WebSocket messages between the server and the pages.

import type { Song } from './song';
import type { TransportState } from './timeline';

export type Command =
  | { kind: 'select'; songId: string }
  /** Start (or restart) the selected song. fromPass = index into timeline.passes to start from. */
  | { kind: 'play'; fromPass?: number }
  | { kind: 'stop' }
  /** Load the next song in the list and start its count-in (the one stage button). */
  | { kind: 'next' }
  /** Chords moved by this many semitones (absolute, not relative). */
  | { kind: 'transpose'; semitones: number }
  /** Practice tempo, 1 = normal. */
  | { kind: 'rate'; rate: number }
  /** Concert lock: only the conductor may control. Conductor only. */
  | { kind: 'lock'; locked: boolean };

export type ClientMsg =
  | { type: 'ping'; t0: number }
  | { type: 'hello'; person: string | null; conductor: boolean }
  | { type: 'cmd'; cmd: Command };

export interface ClientInfo {
  id: number;
  person: string | null;
  conductor: boolean;
  address: string;
}

export type ServerMsg =
  | { type: 'pong'; t0: number; ts: number }
  | { type: 'songs'; songs: Song[] }
  | { type: 'state'; state: TransportState }
  | { type: 'clients'; clients: ClientInfo[] }
  | { type: 'error'; message: string };
