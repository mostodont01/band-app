import './style.css';
import { members } from '../../shared/parts';
import { Clicker } from './click';
import { Controls, settings } from './controls';
import { Band, store } from './net';
import { el, StageView } from './stage';

let person: string | null = store.get('band.conductorPerson') || null;
const band = new Band(() => ({ type: 'hello', person, conductor: true }));
const clicker = new Clicker(band);
const $ = (id: string) => document.getElementById(id)!;

const stage = new StageView($('stage'), band, {
  person: () => person,
  lineMode: () => settings.lineMode,
  onPassClick: (i) => controls.play(i),
});
const controls = new Controls(band, clicker, () => stage.refresh(), true);
controls.bindKeys($('click'));
const updatePanel = controls.buildPanel($('settings'));

const updateClickBtn = () => $('click').classList.toggle('on', clicker.enabled);
$('click').onclick = () => {
  clicker.toggle();
  updateClickBtn();
};
$('play').onclick = () => {
  controls.play();
  updateClickBtn();
};
$('stop').onclick = () => controls.stop();
$('next').onclick = () => {
  controls.next();
  updateClickBtn();
};
$('lock').onclick = () => band.command({ kind: 'lock', locked: !band.state.locked });
window.addEventListener('keydown', () => setTimeout(updateClickBtn));

const personSelect = $('person') as HTMLSelectElement;
personSelect.onchange = () => {
  person = personSelect.value || null;
  store.set('band.conductorPerson', person ?? '');
  band.sayHello();
  stage.refresh();
};

let shownMembers = '';
band.onChange(() => {
  $('status').classList.toggle('ok', band.connected);
  $('title').textContent = band.connected ? (band.song?.title ?? 'No song selected') : 'Server not reachable…';
  $('play').textContent = band.state.playing ? '↻ Restart' : '▶ Play';
  $('lock').classList.toggle('on', band.state.locked);
  document.body.classList.toggle('playing', band.state.playing);

  const names = members(band.songs);
  const key = names.join('|');
  if (key !== shownMembers) {
    shownMembers = key;
    personSelect.replaceChildren(
      new Option('Show: everything', ''),
      ...names.map((n) => new Option(`Show: ${n}`, n, false, n === person)),
    );
  }

  $('songs').replaceChildren(
    ...band.songs.map((s) => {
      const li = el('li', s.id === band.state.songId ? 'active' : '');
      li.textContent = s.title;
      if (s.artist) li.append(Object.assign(el('small'), { textContent: ` – ${s.artist}` }));
      li.onclick = () => band.command({ kind: 'select', songId: s.id });
      return li;
    }),
  );

  const players = band.clients.filter((c) => !c.conductor);
  $('devices').replaceChildren(
    ...(players.length
      ? players.map((c) => {
          const li = el('li');
          li.textContent = `${c.person ?? 'nobody picked yet'} `;
          li.append(Object.assign(el('small'), { textContent: c.address }));
          return li;
        })
      : [Object.assign(el('li', 'muted'), { textContent: 'No other devices connected' })]),
  );
  updatePanel();
});

// For the desktop app's global keys (a foot pedal works whichever view is open).
(window as unknown as { bandApp: object }).bandApp = {
  next: () => {
    controls.next();
    updateClickBtn();
  },
  togglePlay: () => controls.togglePlay(),
  stop: () => controls.stop(),
};

band.connect();
