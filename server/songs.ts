import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { validateSong, type Song } from '../shared/song';

/** Loads every songs/*.yaml file. Broken files are reported and skipped, never crash the server. */
export function loadSongs(dir: string): Song[] {
  if (!fs.existsSync(dir)) return [];
  const songs: Song[] = [];
  for (const file of fs.readdirSync(dir).sort()) {
    if (!/\.ya?ml$/i.test(file)) continue;
    const id = file.replace(/\.ya?ml$/i, '');
    try {
      const data = YAML.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
      const errors = validateSong(data);
      if (errors.length) {
        console.warn(`[songs] skipping ${file}: ${errors.join('; ')}`);
        continue;
      }
      songs.push({ ...data, id });
    } catch (e) {
      console.warn(`[songs] skipping ${file}: ${(e as Error).message}`);
    }
  }
  return songs;
}

/** Calls onChange (debounced) whenever a file in the songs folder changes. */
export function watchSongs(dir: string, onChange: () => void): void {
  if (!fs.existsSync(dir)) return;
  let timer: NodeJS.Timeout | undefined;
  fs.watch(dir, () => {
    clearTimeout(timer);
    timer = setTimeout(onChange, 200);
  });
}
