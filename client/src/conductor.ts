import './style.css';
import { Clicker } from './click';
import { Band } from './net';
import { el, StageView } from './stage';

const band = new Band(() => ({ type: 'hello', role: 'drums', conductor: true, name: 'Conductor' }));
const clicker = new Clicker(band);
new StageView(document.getElementById('stage')!, band, {
  onPassClick: (fromPass) => play(fromPass),
});

function play(fromPass?: number) {
  clicker.enable(); // pressing play is a user gesture, so audio is allowed now
  updateClickBtn();
  band.command({ kind: 'play', fromPass });
}
const stop = () => band.command({ kind: 'stop' });
const togglePlay = () => (band.state.playing ? stop() : play());

function selectRelative(delta: number) {
  if (!band.songs.length) return;
  const i = band.songs.findIndex((s) => s.id === band.state.songId);
  const next = band.songs[Math.min(band.songs.length - 1, Math.max(0, i + delta))];
  band.command({ kind: 'select', songId: next.id });
}

const clickBtn = document.getElementById('click')!;
const updateClickBtn = () => clickBtn.classList.toggle('on', clicker.enabled);
clickBtn.onclick = () => {
  clicker.toggle();
  updateClickBtn();
};
document.getElementById('play')!.onclick = () => play();
document.getElementById('stop')!.onclick = stop;

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
  if (e.code === 'Space') togglePlay();
  else if (e.code === 'Escape') stop();
  else if (e.code === 'ArrowDown') selectRelative(1);
  else if (e.code === 'ArrowUp') selectRelative(-1);
  else if (e.code === 'KeyC') clickBtn.click();
  else return;
  e.preventDefault();
});

const statusEl = document.getElementById('status')!;
const titleEl = document.getElementById('title')!;
const songsEl = document.getElementById('songs')!;
const devicesEl = document.getElementById('devices')!;
const playBtn = document.getElementById('play')!;

band.onChange(() => {
  statusEl.classList.toggle('ok', band.connected);
  titleEl.textContent = band.connected ? band.song?.title ?? 'No song selected' : 'Server not reachable…';
  playBtn.textContent = band.state.playing ? '↻ Restart' : '▶ Play';

  songsEl.replaceChildren(
    ...band.songs.map((s) => {
      const li = el('li', s.id === band.state.songId ? 'active' : '');
      li.textContent = s.title;
      if (s.artist) li.append(Object.assign(el('small'), { textContent: ` – ${s.artist}` }));
      li.onclick = () => band.command({ kind: 'select', songId: s.id });
      return li;
    }),
  );

  const players = band.clients.filter((c) => !c.conductor);
  devicesEl.replaceChildren(
    ...(players.length
      ? players.map((c) => {
          const li = el('li');
          li.textContent = `${c.role ?? 'no role yet'} `;
          li.append(Object.assign(el('small'), { textContent: c.address }));
          return li;
        })
      : [Object.assign(el('li', 'muted'), { textContent: 'No other devices connected' })]),
  );
});

band.connect();
