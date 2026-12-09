import './style.css';
import { ROLES, type Role } from '../../shared/song';
import { Clicker } from './click';
import { Band, store } from './net';
import { StageView } from './stage';

const roleSelect = document.getElementById('role') as HTMLSelectElement;
const savedRole = store.get('band.role');
let role: Role | null = savedRole && (ROLES as readonly string[]).includes(savedRole) ? (savedRole as Role) : null;
roleSelect.value = role ?? '';

const band = new Band(() => ({ type: 'hello', role, conductor: false }));
new StageView(document.getElementById('stage')!, band);
const clicker = new Clicker(band);

roleSelect.onchange = () => {
  role = (roleSelect.value || null) as Role | null;
  store.set('band.role', role ?? '');
  band.sayHello();
};

const clickBtn = document.getElementById('click')!;
clickBtn.onclick = () => {
  clicker.toggle();
  clickBtn.classList.toggle('on', clicker.enabled);
};

const statusEl = document.getElementById('status')!;
const titleEl = document.getElementById('title')!;
band.onChange(() => {
  statusEl.classList.toggle('ok', band.connected);
  titleEl.textContent = band.connected ? band.song?.title ?? 'No song selected' : 'Reconnecting…';
});

band.connect();
