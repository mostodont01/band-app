// Connection to the laptop server: keeps the clock in sync, holds songs + transport state,
// reconnects by itself (a device can drop off Wi-Fi and come back mid-song).

import { ClockSync } from '../../shared/clock';
import type { ClientInfo, ClientMsg, Command, ServerMsg } from '../../shared/protocol';
import type { Song } from '../../shared/song';
import { buildTimeline, STOPPED, type Timeline, type TransportState } from '../../shared/timeline';

const clientNow = () => performance.timeOrigin + performance.now();

export class Band {
  readonly clock = new ClockSync();
  songs: Song[] = [];
  state: TransportState = STOPPED;
  clients: ClientInfo[] = [];
  connected = false;
  /** Bumped on every state or song change, so schedulers know to re-plan. */
  version = 0;
  lastError: string | null = null;

  private ws: WebSocket | null = null;
  private pingTimer: number | undefined;
  private timelines = new Map<string, Timeline>();
  private listeners: (() => void)[] = [];

  constructor(private hello: () => Extract<ClientMsg, { type: 'hello' }>) {}

  connect(): void {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    this.ws = ws;
    ws.onopen = () => {
      this.connected = true;
      this.clock.reset();
      this.raw(this.hello());
      // Quick burst of pings for a fast first sync, then a slow steady trickle.
      let burst = 0;
      const ping = () => this.raw({ type: 'ping', t0: clientNow() });
      ping();
      this.pingTimer = window.setInterval(() => {
        ping();
        if (++burst === 10) {
          clearInterval(this.pingTimer);
          this.pingTimer = window.setInterval(ping, 2000);
        }
      }, 100);
      this.emit();
    };
    ws.onmessage = (ev) => this.onMessage(JSON.parse(ev.data) as ServerMsg);
    ws.onclose = () => {
      clearInterval(this.pingTimer);
      if (this.ws !== ws) return;
      this.connected = false;
      this.emit();
      setTimeout(() => this.connect(), 1000);
    };
  }

  private onMessage(msg: ServerMsg) {
    switch (msg.type) {
      case 'pong':
        this.clock.addSample(msg.t0, msg.ts, clientNow());
        return; // no re-render needed
      case 'songs':
        this.songs = msg.songs;
        this.timelines.clear();
        this.version++;
        break;
      case 'state':
        this.state = msg.state;
        this.version++;
        break;
      case 'clients':
        this.clients = msg.clients;
        break;
      case 'error':
        this.lastError = msg.message;
        console.warn('[server]', msg.message);
        break;
    }
    this.emit();
  }

  /** Current time on the server's clock, in ms. */
  serverNow(): number {
    return clientNow() + this.clock.offset;
  }

  get song(): Song | undefined {
    return this.songs.find((s) => s.id === this.state.songId);
  }

  timeline(song: Song | undefined = this.song): Timeline | undefined {
    if (!song) return undefined;
    let tl = this.timelines.get(song.id);
    if (!tl) this.timelines.set(song.id, (tl = buildTimeline(song)));
    return tl;
  }

  command(cmd: Command): void {
    this.raw({ type: 'cmd', cmd });
  }

  /** Re-send the hello message (e.g. after the role changed). */
  sayHello(): void {
    this.raw(this.hello());
  }

  onChange(fn: () => void): void {
    this.listeners.push(fn);
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }

  private raw(msg: ClientMsg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }
}

/** localStorage that never throws (private windows, kiosk browsers with storage off). */
export const store = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string): void {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* ignore */
    }
  },
};
