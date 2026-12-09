import './style.css';
import { members } from '../../shared/parts';
import { Clicker } from './click';
import { Controls, settings } from './controls';
import { Band, store } from './net';
import { StageView } from './stage';

// ?person=David (used by the whole-band test page) wins over the saved choice.
const urlPerson = new URLSearchParams(location.search).get('person');
let person: string | null = urlPerson ?? (store.get('band.person') || null);

const band = new Band(() => ({ type: 'hello', person, conductor: false }));
const clicker = new Clicker(band);
const $ = (id: string) => document.getElementById(id)!;

const stage = new StageView($('stage'), band, {
  person: () => person,
  lineMode: () => settings.lineMode,
  onPassClick: (i) => (band.state.locked ? undefined : controls.play(i)),
});
const controls = new Controls(band, clicker, () => stage.refresh());
controls.bindKeys($('click'));
const updatePanel = controls.buildPanel($('settings'));

$('play').onclick = () => controls.play();
$('stop').onclick = () => controls.stop();
$('next').onclick = () => controls.next();
$('click').onclick = () => {
  clicker.toggle();
  $('click').classList.toggle('on', clicker.enabled);
};
$('gear').onclick = () => {
  $('settings').hidden = !$('settings').hidden;
  $('gear').classList.toggle('on', !$('settings').hidden);
};

const personSelect = $('person') as HTMLSelectElement;
personSelect.onchange = () => {
  person = personSelect.value || null;
  if (!urlPerson) store.set('band.person', person ?? '');
  band.sayHello();
  stage.refresh();
};

let shownMembers = '';
band.onChange(() => {
  $('status').classList.toggle('ok', band.connected);
  $('title').textContent = band.connected ? (band.song?.title ?? 'No song selected') : 'Reconnecting…';
  $('transport').hidden = band.state.locked;
  $('locked').hidden = !band.state.locked;
  $('play').textContent = band.state.playing ? '↻' : '▶';
  document.body.classList.toggle('playing', band.state.playing);

  const names = members(band.songs);
  if (person && !names.some((n) => n.toLowerCase() === person!.toLowerCase())) names.push(person);
  const key = names.join('|');
  if (key !== shownMembers) {
    shownMembers = key;
    personSelect.replaceChildren(
      new Option('Who are you?', ''),
      ...names.map((n) => new Option(n, n, false, n.toLowerCase() === person?.toLowerCase())),
    );
  }
  updatePanel();
});

band.connect();
