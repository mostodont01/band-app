import express from 'express';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import type { ClientInfo, ClientMsg, Command, ServerMsg } from '../shared/protocol';
import { ROLES, type Song } from '../shared/song';
import { buildTimeline, countInAt, STOPPED, type TransportState } from '../shared/timeline';
import { loadSongs, watchSongs } from './songs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SONGS_DIR = path.join(ROOT, 'songs');
const PORT = Number(process.env.PORT ?? 8080);
const PROD = process.env.NODE_ENV === 'production';
/** Delay between pressing play and the first count-in click, so every device has the message in time. */
const START_LEAD_MS = 400;

let songs: Song[] = loadSongs(SONGS_DIR);
let state: TransportState = { ...STOPPED, songId: songs[0]?.id ?? null };

const app = express();
const server = http.createServer(app);

// ---- WebSocket ------------------------------------------------------------------------------
const wss = new WebSocketServer({ noServer: true });
const clients = new Map<WebSocket, ClientInfo>();
let nextClientId = 1;

server.on('upgrade', (req, socket, head) => {
  // Other upgrade requests (Vite's hot reload in dev) are handled by Vite's own listener.
  if (req.url?.startsWith('/ws')) {
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  }
});

function send(ws: WebSocket, msg: ServerMsg) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}
function broadcast(msg: ServerMsg) {
  const data = JSON.stringify(msg);
  for (const ws of clients.keys()) if (ws.readyState === WebSocket.OPEN) ws.send(data);
}
const broadcastClients = () => broadcast({ type: 'clients', clients: [...clients.values()] });

wss.on('connection', (ws, req) => {
  const address = (req.socket.remoteAddress ?? '?').replace(/^::ffff:/, '');
  clients.set(ws, { id: nextClientId++, role: null, conductor: false, address });
  send(ws, { type: 'songs', songs });
  send(ws, { type: 'state', state });
  broadcastClients();

  ws.on('message', (raw) => {
    let msg: ClientMsg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    switch (msg.type) {
      case 'ping':
        send(ws, { type: 'pong', t0: msg.t0, ts: Date.now() });
        break;
      case 'hello': {
        const info = clients.get(ws)!;
        info.role = msg.role && ROLES.includes(msg.role) ? msg.role : null;
        info.conductor = !!msg.conductor;
        info.name = typeof msg.name === 'string' ? msg.name.slice(0, 40) : undefined;
        broadcastClients();
        break;
      }
      case 'cmd': {
        const err = handleCommand(msg.cmd);
        if (err) send(ws, { type: 'error', message: err });
        break;
      }
    }
  });
  ws.on('close', () => {
    clients.delete(ws);
    broadcastClients();
  });
});

function handleCommand(cmd: Command): string | null {
  switch (cmd.kind) {
    case 'select': {
      if (!songs.some((s) => s.id === cmd.songId)) return `Unknown song ${cmd.songId}`;
      state = { ...STOPPED, songId: cmd.songId, rate: state.rate };
      break;
    }
    case 'play': {
      const song = songs.find((s) => s.id === state.songId);
      if (!song) return 'No song selected';
      const tl = buildTimeline(song);
      const pass = tl.passes[cmd.fromPass ?? 0];
      if (!pass) return 'No such section';
      const countIn = countInAt(tl, pass.start, song.countInBars ?? 1);
      state = {
        songId: song.id,
        playing: true,
        startServerTime: Date.now() + START_LEAD_MS,
        startSongTime: pass.start,
        countInBeats: countIn.beats,
        countInBeatDur: countIn.beatDur,
        rate: state.rate,
      };
      break;
    }
    case 'stop':
      state = { ...state, playing: false };
      break;
  }
  broadcast({ type: 'state', state });
  return null;
}

watchSongs(SONGS_DIR, () => {
  songs = loadSongs(SONGS_DIR);
  console.log(`[songs] reloaded, ${songs.length} song(s)`);
  if (state.songId && !songs.some((s) => s.id === state.songId)) {
    state = { ...STOPPED, songId: songs[0]?.id ?? null };
    broadcast({ type: 'state', state });
  }
  broadcast({ type: 'songs', songs });
});

// ---- Web pages ------------------------------------------------------------------------------
if (PROD) {
  app.use(express.static(path.join(ROOT, 'dist')));
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({
    configFile: path.join(ROOT, 'vite.config.ts'),
    server: { middlewareMode: true, hmr: { server } },
    appType: 'mpa',
  });
  app.use(vite.middlewares);
}

server.listen(PORT, '0.0.0.0', () => {
  const ips = Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => i!.address);
  console.log(`\nBand app running (${songs.length} song(s) loaded)`);
  console.log(`  Conductor (this laptop): http://localhost:${PORT}/conductor.html`);
  for (const ip of ips) console.log(`  Players (other devices): http://${ip}:${PORT}/`);
  console.log('');
});
