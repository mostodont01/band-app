import express from 'express';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import type { ClientInfo, ClientMsg, Command, ServerMsg } from '../shared/protocol';
import type { Song } from '../shared/song';
import { STOPPED, type TransportState } from '../shared/timeline';
import { loadSongs, watchSongs } from './songs';
import { createSong, deleteSong, saveSong, StoreError } from './store';
import { applyCommand } from './transport';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SONGS_DIR = process.env.BAND_SONGS ? path.resolve(process.env.BAND_SONGS) : path.join(ROOT, 'songs');
const PORT = Number(process.env.PORT ?? 8080);
const PROD = process.env.NODE_ENV === 'production';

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
  clients.set(ws, { id: nextClientId++, person: null, conductor: false, address });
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
        info.person = typeof msg.person === 'string' && msg.person ? msg.person.slice(0, 40) : null;
        info.conductor = !!msg.conductor;
        broadcastClients();
        break;
      }
      case 'cmd': {
        const err = handleCommand(msg.cmd, clients.get(ws)!.conductor);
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

function handleCommand(cmd: Command, fromConductor: boolean): string | null {
  const res = applyCommand(state, cmd, songs, Date.now(), fromConductor);
  if ('error' in res) return res.error;
  state = res.state;
  broadcast({ type: 'state', state });
  return null;
}

watchSongs(SONGS_DIR, () => {
  songs = loadSongs(SONGS_DIR);
  console.log(`[songs] reloaded, ${songs.length} song(s)`);
  if (state.songId && !songs.some((s) => s.id === state.songId)) {
    state = { ...STOPPED, songId: songs[0]?.id ?? null, locked: state.locked };
    broadcast({ type: 'state', state });
  }
  broadcast({ type: 'songs', songs });
});

// ---- Song editing API ------------------------------------------------------------------------
// The file watcher picks up every change and sends the new songs to all screens.
app.use('/api', express.json({ limit: '2mb' }));
const apiError = (res: express.Response, e: unknown) =>
  res.status(e instanceof StoreError ? 400 : 500).json({ error: (e as Error).message });

/** For the desktop app: is this the band server, and where do players connect? */
app.get('/api/info', (_req, res) => res.json({ app: 'band-app', songs: songs.length, players: playerUrls() }));

function playerUrls(): string[] {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => `http://${i!.address}:${PORT}/`);
}

app.put('/api/songs/:id', (req, res) => {
  try {
    saveSong(SONGS_DIR, req.params.id, req.body);
    res.json({ ok: true });
  } catch (e) {
    apiError(res, e);
  }
});
app.post('/api/songs', (req, res) => {
  try {
    const title = String(req.body?.title ?? '').trim() || 'New song';
    const template = req.body?.copyOf ? songs.find((s) => s.id === req.body.copyOf) : undefined;
    res.json({ id: createSong(SONGS_DIR, title, template) });
  } catch (e) {
    apiError(res, e);
  }
});
app.delete('/api/songs/:id', (req, res) => {
  try {
    deleteSong(SONGS_DIR, req.params.id);
    res.json({ ok: true });
  } catch (e) {
    apiError(res, e);
  }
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
  console.log(`\nBand app running (${songs.length} song(s) loaded)`);
  console.log(`  Conductor (this laptop): http://localhost:${PORT}/conductor.html`);
  console.log(`  Whole band test view:   http://localhost:${PORT}/band.html`);
  for (const url of playerUrls()) console.log(`  Players (other devices): ${url}`);
  console.log('');
});
