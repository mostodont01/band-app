// WebSocket messages between the server and the pages.

import type { Role, Song } from './song';
import type { TransportState } from './timeline';

export type Command =
  | { kind: 'select'; songId: string }
  /** Start (or restart) the selected song. fromPass = index into timeline.passes to start from. */
  | { kind: 'play'; fromPass?: number }
  | { kind: 'stop' };

export type ClientMsg =
  | { type: 'ping'; t0: number }
  | { type: 'hello'; role: Role | null; conductor: boolean; name?: string }
  | { type: 'cmd'; cmd: Command };

export interface ClientInfo {
  id: number;
  role: Role | null;
  conductor: boolean;
  name?: string;
  address: string;
}

export type ServerMsg =
  | { type: 'pong'; t0: number; ts: number }
  | { type: 'songs'; songs: Song[] }
  | { type: 'state'; state: TransportState }
  | { type: 'clients'; clients: ClientInfo[] }
  | { type: 'error'; message: string };
