// Saving songs from the editor: one YAML file per song in songs/, a backup of the old file in
// songs/.backup before every save (last 30 per song), deleted songs go to songs/.trash.

import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { checkNotes } from '../shared/notation';
import { validateSong, type Song } from '../shared/song';

const ID = /^[a-z0-9][a-z0-9-]{0,80}$/;
const KEEP_BACKUPS = 30;

export class StoreError extends Error {}

export function slugify(title: string): string {
  const s = title
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return s || 'song';
}

/** All problems that should stop a save (structure + notes that can't be read). */
export function songProblems(song: Song): string[] {
  const errors = validateSong(song);
  if (errors.length) return errors;
  let sig = song.timeSignature;
  song.sections.forEach((sec, i) => {
    if (sec.timeSignature) sig = sec.timeSignature;
    for (const [part, notes] of Object.entries(sec.notes ?? {})) {
      const texts = typeof notes === 'string' ? [notes] : [notes?.rh, notes?.lh];
      for (const t of texts) for (const p of checkNotes(t, sig)) errors.push(`${sec.name} (section ${i + 1}), ${part}: ${p}`);
    }
  });
  return errors;
}

/** YAML that reads well: short lists and small maps on one line, lyrics as text blocks. */
export function toYaml(song: Song): string {
  const { id: _id, ...data } = song;
  const doc = new YAML.Document(data);
  YAML.visit(doc, {
    Seq(_, node) {
      if (node.items.every((i) => YAML.isScalar(i))) node.flow = true;
    },
    Map(_, node, path) {
      const scalars = node.items.every((p) => YAML.isScalar(p.value) || (YAML.isSeq(p.value) && p.value.items.every((i) => YAML.isScalar(i))));
      const short = node.items.every((p) => !YAML.isScalar(p.value) || String(p.value.value).length < 40 && !String(p.value.value).includes('\n'));
      if (path.length > 2 && scalars && short && node.items.length <= 6) node.flow = true;
    },
  });
  return YAML.stringify(doc, { lineWidth: 0 }).replace(/\n(sections|parts|lineup):/g, '\n\n$1:');
}

function fileOf(dir: string, id: string): string {
  if (!ID.test(id)) throw new StoreError(`Bad song id "${id}"`);
  return path.join(dir, `${id}.yaml`);
}

function backup(dir: string, id: string, file: string) {
  if (!fs.existsSync(file)) return;
  const bdir = path.join(dir, '.backup');
  fs.mkdirSync(bdir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  fs.copyFileSync(file, path.join(bdir, `${id}.${stamp}.yaml`));
  const old = fs.readdirSync(bdir).filter((f) => f.startsWith(`${id}.`)).sort();
  for (const f of old.slice(0, Math.max(0, old.length - KEEP_BACKUPS))) fs.rmSync(path.join(bdir, f));
}

export function saveSong(dir: string, id: string, song: Song): void {
  const problems = songProblems(song);
  if (problems.length) throw new StoreError(problems.join('\n'));
  const file = fileOf(dir, id);
  backup(dir, id, file);
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, toYaml(song));
  fs.renameSync(tmp, file); // atomic: the watcher never sees half a file
}

export function createSong(dir: string, title: string, template?: Song): string {
  let id = slugify(title);
  for (let n = 2; fs.existsSync(fileOf(dir, id)); n++) id = `${slugify(title)}-${n}`;
  const song: Song = template
    ? { ...template, id, title }
    : {
        id,
        title,
        bpm: 120,
        timeSignature: [4, 4],
        countInBars: 1,
        sections: [
          { name: 'Intro', bars: 4 },
          { name: 'Verse', bars: 8 },
          { name: 'Chorus', bars: 8 },
          { name: 'Outro', bars: 4 },
        ],
      };
  saveSong(dir, id, song);
  return id;
}

export function deleteSong(dir: string, id: string): void {
  const file = fileOf(dir, id);
  if (!fs.existsSync(file)) throw new StoreError(`No song "${id}"`);
  const tdir = path.join(dir, '.trash');
  fs.mkdirSync(tdir, { recursive: true });
  fs.renameSync(file, path.join(tdir, `${id}.${Date.now()}.yaml`));
}
