// Song editor: song settings, parts, line-up, sections (bars, repeats, tempo, cues, views),
// chords + lyrics, and notes (NoteEditor). Changes save by themselves after a moment and every
// screen in the band updates live. Undo / redo cover everything.

import './style.css';
import { LAYERS, members, notationOf, partView, stringsOf, type Layer, type PartDef } from '../../shared/parts';
import type { Section, Song } from '../../shared/song';
import { Band } from './net';
import { NoteEditor } from './note-editor';
import { div, el } from './stage';

const band = new Band(() => ({ type: 'hello', person: null, conductor: true }));
const $ = (id: string) => document.getElementById(id)!;
const side = $('side');
const main = $('main');
const noteEditor = new NoteEditor((partId, notes) => {
  const sec = selectedSection();
  if (!sec) return;
  change(() => {
    sec.notes ??= {};
    if (notes === undefined) delete sec.notes[partId];
    else sec.notes[partId] = notes;
    if (!Object.keys(sec.notes).length) delete sec.notes;
  }, false);
});

let songId: string | null = null;
let song: Song | null = null;
let selected: number = -1; // -1 = song settings, else section index
let notePart: string | null = null;
/** Song + section the note editor showed last (to keep its cursor across re-renders). */
let shownNotes = '';
let dirty = false;
let saveTimer: number | undefined;
let saveError = '';
const undoStack: string[] = [];
const redoStack: string[] = [];
let lastTextChange = { key: '', at: 0 };

// ---- loading / saving ------------------------------------------------------------------------

function load(id: string | null) {
  flush();
  songId = id;
  const s = band.songs.find((x) => x.id === id);
  song = s ? structuredClone(s) : null;
  undoStack.length = 0;
  redoStack.length = 0;
  dirty = false;
  saveError = '';
  if (selected >= (song?.sections.length ?? 0)) selected = -1;
  history.replaceState(null, '', id ? `?song=${encodeURIComponent(id)}` : location.pathname);
  render();
}

/**
 * Every edit goes through here: remembers the old state for undo, applies the change, saves soon.
 * Text fields pass `rerender = false` so typing isn't interrupted; quick typing is one undo step.
 */
function change(fn: () => void, rerender = true, textKey = '') {
  if (!song) return;
  const now = performance.now();
  const merge = textKey && textKey === lastTextChange.key && now - lastTextChange.at < 1500;
  if (!merge) undoStack.push(JSON.stringify(song));
  if (undoStack.length > 300) undoStack.shift();
  redoStack.length = 0;
  lastTextChange = { key: textKey, at: now };
  fn();
  dirty = true;
  scheduleSave();
  if (rerender) render();
  else renderSide();
  updateTop();
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => void save(), 900);
}

function flush() {
  if (dirty) {
    clearTimeout(saveTimer);
    void save();
  }
}

async function save() {
  if (!song || !songId || !dirty) return;
  const id = songId;
  const body = JSON.stringify(song);
  try {
    const res = await fetch(`/api/songs/${encodeURIComponent(id)}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? res.statusText);
    if (songId === id && JSON.stringify(song) === body) dirty = false;
    saveError = '';
  } catch (e) {
    saveError = (e as Error).message;
  }
  updateTop();
}

function undo(redo = false) {
  if (!song) return;
  const from = redo ? redoStack : undoStack;
  const to = redo ? undoStack : redoStack;
  const prev = from.pop();
  if (!prev) return;
  to.push(JSON.stringify(song));
  song = JSON.parse(prev);
  dirty = true;
  scheduleSave();
  render();
  updateTop();
}

/** JSON with sorted keys, so key order doesn't count as a change. */
function stable(v: unknown): string {
  return JSON.stringify(v, (_, x) =>
    x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x,
  );
}

// ---- top bar ---------------------------------------------------------------------------------

const songSelect = $('song') as HTMLSelectElement;
songSelect.onchange = () => load(songSelect.value);
$('new').onclick = () => void create(false);
$('copy').onclick = () => void create(true);
$('delete').onclick = async () => {
  if (!song || !songId || !confirm(`Delete "${song.title}"? (A copy stays in songs/.trash.)`)) return;
  dirty = false;
  await fetch(`/api/songs/${encodeURIComponent(songId)}`, { method: 'DELETE' });
  pendingSelect = band.songs.find((s) => s.id !== songId)?.id ?? null;
};
$('undo').onclick = () => undo();
$('redo').onclick = () => undo(true);
$('stage').onclick = () => songId && band.command({ kind: 'select', songId });

let pendingSelect: string | null = null;
async function create(copy: boolean) {
  const title = prompt(copy ? 'Title of the copy:' : 'Song title:', copy && song ? `${song.title} (copy)` : '');
  if (!title) return;
  flush();
  const res = await fetch('/api/songs', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title, copyOf: copy ? songId : undefined }),
  });
  const data = await res.json();
  if (res.ok) pendingSelect = data.id;
  else alert(data.error);
}

function updateTop() {
  $('status').classList.toggle('ok', band.connected);
  const st = $('save-state');
  st.textContent = saveError ? `Not saved: ${saveError.split('\n')[0]}` : dirty ? 'Saving…' : 'Saved';
  st.title = saveError;
  st.className = 'save-state' + (saveError ? ' error' : dirty ? ' busy' : '');
  ($('undo') as HTMLButtonElement).disabled = !undoStack.length;
  ($('redo') as HTMLButtonElement).disabled = !redoStack.length;
}

let shownList = '';
band.onChange(() => {
  const list = band.songs.map((s) => `${s.id}=${s.title}`).join('|');
  if (list !== shownList) {
    shownList = list;
    songSelect.replaceChildren(...band.songs.map((s) => new Option(s.title, s.id)));
  }
  if (pendingSelect && band.songs.some((s) => s.id === pendingSelect)) {
    const id = pendingSelect;
    pendingSelect = null;
    load(id);
  } else if (songId === null || !band.songs.some((s) => s.id === songId)) {
    const want = new URLSearchParams(location.search).get('song');
    const first = band.songs.find((s) => s.id === want) ?? band.songs.find((s) => s.id === band.state.songId) ?? band.songs[0];
    if (first) load(first.id);
  } else if (!dirty && song) {
    // Someone (or the file itself) changed the song: take the new version if nothing is pending here.
    const fresh = band.songs.find((s) => s.id === songId)!;
    if (stable(fresh) !== stable(song)) {
      song = structuredClone(fresh);
      render();
    }
  }
  songSelect.value = songId ?? '';
  updateTop();
});

window.addEventListener('keydown', (e) => {
  const ctrl = e.ctrlKey || e.metaKey;
  const inText = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
  if (ctrl && e.code === 'KeyS') {
    e.preventDefault();
    flush();
  } else if (ctrl && !inText && (e.code === 'KeyY' || (e.code === 'KeyZ' && e.shiftKey))) {
    e.preventDefault();
    undo(true);
  } else if (ctrl && !inText && e.code === 'KeyZ') {
    e.preventDefault();
    undo();
  }
});
window.addEventListener('beforeunload', flush);

// ---- rendering -------------------------------------------------------------------------------

function selectedSection(): Section | undefined {
  return selected >= 0 ? song?.sections[selected] : undefined;
}

function render() {
  renderSide();
  main.replaceChildren();
  if (!song) {
    main.append(Object.assign(div('empty'), { textContent: 'No song. Press ＋ New to start one.' }));
    return;
  }
  if (selected < 0) renderSongSettings(song);
  else renderSection(song, selected);
}

function renderSide() {
  side.replaceChildren();
  if (!song) return;
  const s = song;
  const head = el('h2');
  head.textContent = 'Song';
  const songItem = el('li', 'sec-item' + (selected < 0 ? ' active' : ''));
  songItem.textContent = '⚙ Song, parts and line-up';
  songItem.onclick = () => select(-1);
  const list = el('ol', 'sec-list');
  list.append(songItem);
  s.sections.forEach((sec, i) => {
    const li = el('li', 'sec-item' + (i === selected ? ' active' : ''));
    const name = Object.assign(el('span', 'sec-name'), { textContent: sec.name || '(no name)' });
    const info = Object.assign(el('small'), {
      textContent: `${sec.bars} bars${sec.repeat && sec.repeat > 1 ? ` ×${sec.repeat}` : ''}${sec.notes ? ' · ♪' : ''}`,
    });
    const tools = div('sec-tools');
    tools.append(
      mini('↑', 'Move up', () => moveSection(i, -1), i === 0),
      mini('↓', 'Move down', () => moveSection(i, 1), i === s.sections.length - 1),
      mini('⧉', 'Duplicate', () => change(() => s.sections.splice(i + 1, 0, structuredClone(sec)))),
      mini('✕', 'Delete', () => {
        if (s.sections.length > 1 && confirm(`Delete section "${sec.name}"?`)) {
          change(() => s.sections.splice(i, 1));
          if (selected >= s.sections.length) selected = s.sections.length - 1;
          render();
        }
      }),
    );
    li.append(name, info, tools);
    li.onclick = (e) => {
      if (!(e.target as HTMLElement).closest('.sec-tools')) select(i);
    };
    list.append(li);
  });
  const add = el('button', 'add');
  add.textContent = '＋ Section';
  add.onclick = () => {
    change(() => s.sections.push({ name: 'Verse', bars: 8 }));
    select(s.sections.length - 1);
  };
  side.append(head, list, add);
}

function select(i: number) {
  selected = i;
  render();
}

function moveSection(i: number, d: number) {
  const s = song!;
  change(() => {
    const [sec] = s.sections.splice(i, 1);
    s.sections.splice(i + d, 0, sec);
  });
  if (selected === i) selected = i + d;
  render();
}

// ---- song settings ---------------------------------------------------------------------------

function renderSongSettings(s: Song) {
  const form = div('form');
  form.append(
    h3('Song'),
    fieldRow(
      field('Title', textInput(s.title, (v) => (s.title = v), 'title')),
      field('Artist', textInput(s.artist ?? '', (v) => (s.artist = v || undefined), 'artist')),
    ),
    fieldRow(
      field('Tempo (BPM)', numberInput(s.bpm, 20, 400, (v) => (s.bpm = v)), tapTempo((v) => change(() => (s.bpm = v)))),
      field('Time signature', sigInput(s.timeSignature, (v) => (s.timeSignature = v))),
      field('Count-in bars', numberInput(s.countInBars ?? 1, 0, 4, (v) => (s.countInBars = v))),
    ),
  );

  // Parts.
  s.parts ??= {};
  const parts = s.parts;
  const table = el('table', 'grid');
  table.innerHTML = '<thead><tr><th>Part</th><th>Notes as</th><th>Strings</th><th>Shows by default</th><th></th></tr></thead>';
  const body = el('tbody');
  for (const [id, p] of Object.entries(parts)) {
    const tr = el('tr');
    const notation = el('select');
    for (const [v, label] of [['tab', 'Tab'], ['staff', 'Staff'], ['none', 'No notes']]) notation.append(new Option(label, v));
    notation.value = notationOf(s, id);
    notation.onchange = () => change(() => (p.notation = notation.value as PartDef['notation']));
    const strings = numberInput(stringsOf(s, id), 4, 8, (v) => (p.strings = v));
    strings.style.visibility = notationOf(s, id) === 'tab' ? '' : 'hidden';
    const del = mini('✕', 'Remove part', () => {
      if (!confirm(`Remove the part "${p.name}"? Its notes go too.`)) return;
      change(() => {
        delete parts[id];
        for (const ids of Object.values(s.lineup ?? {})) ids.splice(0, ids.length, ...ids.filter((x) => x !== id));
        for (const sec of s.sections) {
          delete sec.notes?.[id];
          delete sec.view?.[id];
          delete sec.cues?.[id];
        }
      });
    });
    tr.append(
      td(textInput(p.name, (v) => (p.name = v), `part-${id}`)),
      td(notation),
      td(strings),
      td(layerChecks(p.view ?? partView({ ...s, parts: { ...parts, [id]: { ...p, view: undefined } } }, id, { name: '', bars: 1 }), (v) => (p.view = v))),
      td(del),
    );
    body.append(tr);
  }
  table.append(body);
  const newPart = textInput('', () => {}, '');
  newPart.placeholder = 'e.g. Electric guitar';
  const addPart = el('button');
  addPart.textContent = '＋ Part';
  addPart.onclick = () => {
    const name = newPart.value.trim();
    if (!name) return newPart.focus();
    let id = name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'part';
    for (let n = 2; parts[id]; n++) id = `${id.replace(/-\d+$/, '')}-${n}`;
    change(() => (parts[id] = { name }));
  };
  form.append(h3('Parts'), table, fieldRow(newPart, addPart));

  // Line-up.
  s.lineup ??= {};
  const lineup = s.lineup;
  const people = [...members(band.songs.map((x) => (x.id === songId ? s : x)))];
  for (const p of Object.keys(lineup)) if (!people.includes(p)) people.push(p);
  const lt = el('table', 'grid lineup');
  const head = el('tr');
  head.append(el('th'), ...Object.values(parts).map((p) => Object.assign(el('th'), { textContent: p.name })));
  lt.append(head);
  for (const person of people) {
    const tr = el('tr');
    tr.append(Object.assign(el('th'), { textContent: person }));
    for (const id of Object.keys(parts)) {
      const cb = el('input');
      cb.type = 'checkbox';
      cb.checked = !!lineup[person]?.includes(id);
      cb.onchange = () =>
        change(() => {
          const set = new Set(lineup[person] ?? []);
          if (cb.checked) set.add(id);
          else set.delete(id);
          if (set.size) lineup[person] = [...set];
          else delete lineup[person];
        });
      tr.append(td(cb));
    }
    lt.append(tr);
  }
  const newPerson = textInput('', () => {}, '');
  newPerson.placeholder = 'Name';
  const addPerson = el('button');
  addPerson.textContent = '＋ Person';
  addPerson.onclick = () => {
    const n = newPerson.value.trim();
    if (n && Object.keys(parts).length) change(() => (lineup[n] = [Object.keys(parts)[0]]));
  };
  form.append(
    h3('Who plays what in this song'),
    Object.keys(parts).length ? lt : Object.assign(div('muted'), { textContent: 'Add parts first.' }),
    fieldRow(newPerson, addPerson),
  );
  main.append(form);
}

// ---- sections --------------------------------------------------------------------------------

function renderSection(s: Song, i: number) {
  const sec = s.sections[i];
  const sig = sigAt(s, i);
  const form = div('form');
  form.append(
    fieldRow(
      field('Section', textInput(sec.name, (v) => (sec.name = v), `name-${i}`)),
      field('Bars', numberInput(sec.bars, 1, 256, (v) => (sec.bars = v), true)),
      field('Play it', numberInput(sec.repeat ?? 1, 1, 16, (v) => (sec.repeat = v > 1 ? v : undefined), true), Object.assign(el('span', 'muted'), { textContent: '×' })),
      field('New tempo', optionalNumber(sec.bpm, 'same', (v) => (sec.bpm = v))),
      field('New time sig.', optionalSig(sec.timeSignature, (v) => (sec.timeSignature = v))),
    ),
    fieldRow(field('Cue for everyone', textInput(sec.cue ?? '', (v) => (sec.cue = v || undefined), `cue-${i}`), 'grow')),
  );
  const play = el('button');
  play.textContent = '▶ Play the band from here';
  play.onclick = () => {
    flush();
    if (songId !== band.state.songId) band.command({ kind: 'select', songId: songId! });
    const pass = passIndexOf(s, i);
    setTimeout(() => band.command({ kind: 'play', fromPass: pass }), 150);
  };
  form.append(play);

  // Per part: what it shows here + its own cue.
  const parts = Object.entries(s.parts ?? {});
  if (parts.length) {
    const t = el('table', 'grid');
    t.innerHTML = '<thead><tr><th>Part</th><th>Shows in this section</th><th>Cue for this part</th></tr></thead>';
    for (const [id, p] of parts) {
      const tr = el('tr');
      const own = sec.view?.[id];
      const def = el('label', 'check');
      const defBox = el('input');
      defBox.type = 'checkbox';
      defBox.checked = !own;
      defBox.onchange = () =>
        change(() => {
          sec.view ??= {};
          if (defBox.checked) delete sec.view[id];
          else sec.view[id] = partView(s, id, { ...sec, view: undefined });
          if (!Object.keys(sec.view).length) delete sec.view;
        });
      def.append(defBox, ' song default');
      const checks = layerChecks(partView(s, id, sec), (v) => {
        sec.view ??= {};
        sec.view[id] = v;
      });
      if (!own) checks.classList.add('disabled');
      const cue = textInput(sec.cues?.[id] ?? '', (v) => {
        sec.cues ??= {};
        if (v) sec.cues[id] = v;
        else delete sec.cues[id];
        if (!Object.keys(sec.cues).length) delete sec.cues;
      }, `cue-${i}-${id}`);
      cue.placeholder = id.includes('drum') ? 'e.g. fill into chorus' : '';
      tr.append(td(p.name), td(def, checks), td(cue));
      t.append(tr);
    }
    form.append(h3('What each part sees here'), t);
  }

  // Chords + lyrics.
  const lines = el('textarea', 'lines');
  lines.value = sec.lines ?? '';
  lines.rows = Math.max(4, (sec.lines ?? '').split('\n').length + 1);
  lines.spellcheck = false;
  lines.placeholder = '[C]Lyrics with [G]chords in brackets\n| Am | F | C | G |   ← chord chart, one cell = one bar';
  lines.oninput = () => change(() => (sec.lines = lines.value.trim() ? lines.value : undefined), false, `lines-${i}`);
  form.append(
    h3('Chords and lyrics'),
    lines,
    Object.assign(div('muted small'), {
      textContent: 'Lyric lines share the bars evenly; end a line with {2} to make it last 2 bars. A line like | C | G Am | is a chord chart: one cell per bar.',
    }),
  );

  // Notes.
  const noteParts = parts.filter(([id]) => notationOf(s, id) !== 'none');
  if (noteParts.length) {
    if (!notePart || !noteParts.some(([id]) => id === notePart)) notePart = noteParts[0][0];
    const tabs = div('part-tabs');
    for (const [id, p] of noteParts) {
      const b = el('button');
      b.textContent = `${p.name}${sec.notes?.[id] ? ' ♪' : ''}`;
      b.classList.toggle('on', id === notePart);
      b.onclick = () => {
        notePart = id;
        render();
      };
      tabs.append(b);
    }
    const hint = partView(s, notePart, sec).includes('notes')
      ? ''
      : ' (this part shows no notes here yet: tick "notes" above so the player sees them)';
    form.append(h3('Notes' + hint), tabs, noteEditor.el);
    main.append(form);
    const same = shownNotes === `${songId}:${i}`;
    shownNotes = `${songId}:${i}`;
    noteEditor.show({ song: s, section: sec, partId: notePart, kind: notationOf(s, notePart) as 'tab' | 'staff', strings: stringsOf(s, notePart), sig }, same);
    return;
  }
  form.append(h3('Notes'), Object.assign(div('muted'), { textContent: 'Add a part with tab or staff notes in ⚙ Song to write notes.' }));
  main.append(form);
}

function sigAt(s: Song, i: number): [number, number] {
  let sig = s.timeSignature;
  for (let k = 0; k <= i; k++) if (s.sections[k].timeSignature) sig = s.sections[k].timeSignature!;
  return sig;
}

function passIndexOf(s: Song, i: number): number {
  return s.sections.slice(0, i).reduce((n, sec) => n + (sec.repeat ?? 1), 0);
}

// ---- small form helpers ----------------------------------------------------------------------

function h3(text: string) {
  return Object.assign(el('h3'), { textContent: text });
}
function td(...children: (Node | string)[]) {
  const c = el('td');
  c.append(...children);
  return c;
}
function field(label: string, ...rest: (Node | string)[]) {
  const l = el('label', 'field');
  const grow = rest[rest.length - 1] === 'grow';
  if (grow) {
    rest.pop();
    l.classList.add('grow');
  }
  l.append(Object.assign(el('span'), { textContent: label }), ...rest);
  return l;
}
function fieldRow(...children: Node[]) {
  const r = div('field-row');
  r.append(...children);
  return r;
}
function mini(text: string, title: string, onclick: () => void, disabled = false) {
  const b = el('button', 'mini');
  b.textContent = text;
  b.title = title;
  b.disabled = disabled;
  b.onclick = (e) => {
    e.stopPropagation();
    onclick();
  };
  return b;
}
function textInput(value: string, set: (v: string) => void, key: string) {
  const i = el('input');
  i.value = value;
  i.oninput = () => key && change(() => set(i.value), false, key);
  return i;
}
function numberInput(value: number, min: number, max: number, set: (v: number) => void, rerender = false) {
  const i = el('input');
  i.type = 'number';
  i.min = String(min);
  i.max = String(max);
  i.value = String(value);
  i.className = 'num';
  i.onchange = () => {
    const v = Math.round(Number(i.value));
    if (v >= min && v <= max) change(() => set(v), rerender);
    else i.value = String(value);
  };
  return i;
}
function optionalNumber(value: number | undefined, placeholder: string, set: (v: number | undefined) => void) {
  const i = el('input');
  i.type = 'number';
  i.className = 'num';
  i.placeholder = placeholder;
  i.value = value ? String(value) : '';
  i.onchange = () => change(() => set(Number(i.value) > 0 ? Number(i.value) : undefined), false);
  return i;
}
function sigInput(value: [number, number], set: (v: [number, number]) => void) {
  const i = el('input');
  i.className = 'num';
  i.value = `${value[0]}/${value[1]}`;
  i.onchange = () => {
    const m = i.value.match(/^\s*(\d+)\s*\/\s*(2|4|8|16)\s*$/);
    if (m) change(() => set([Number(m[1]), Number(m[2])]));
    else i.value = `${value[0]}/${value[1]}`;
  };
  return i;
}
function optionalSig(value: [number, number] | undefined, set: (v: [number, number] | undefined) => void) {
  const i = el('input');
  i.className = 'num';
  i.placeholder = 'same';
  i.value = value ? `${value[0]}/${value[1]}` : '';
  i.onchange = () => {
    const m = i.value.match(/^\s*(\d+)\s*\/\s*(2|4|8|16)\s*$/);
    change(() => set(m ? [Number(m[1]), Number(m[2])] : undefined));
  };
  return i;
}
function layerChecks(value: Layer[], set: (v: Layer[]) => void) {
  const box = div('layers');
  for (const l of LAYERS) {
    const lab = el('label', 'check');
    const cb = el('input');
    cb.type = 'checkbox';
    cb.checked = value.includes(l);
    cb.onchange = () => change(() => set(LAYERS.filter((x) => (x === l ? cb.checked : value.includes(x)))));
    lab.append(cb, ` ${l}`);
    box.append(lab);
  }
  return box;
}
function tapTempo(set: (bpm: number) => void) {
  const b = el('button');
  b.textContent = 'Tap';
  b.title = 'Tap the beat a few times';
  let taps: number[] = [];
  b.onclick = () => {
    const now = performance.now();
    taps = taps.filter((t) => now - t < 3000);
    taps.push(now);
    if (taps.length >= 3) {
      const gaps = taps.slice(1).map((t, k) => t - taps[k]);
      set(Math.round(60000 / (gaps.reduce((a, c) => a + c, 0) / gaps.length)));
    }
  };
  return b;
}

band.connect();
