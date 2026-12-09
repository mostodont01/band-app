import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadSongs } from './songs';
import { createSong, deleteSong, saveSong, slugify, StoreError } from './store';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'band-songs-'));

describe('song store', () => {
  it('creates, saves (with backup) and deletes songs', () => {
    const dir = tmp();
    const id = createSong(dir, 'Žlutý pes');
    expect(id).toBe('zluty-pes');
    expect(createSong(dir, 'Žlutý pes')).toBe('zluty-pes-2');

    const [song] = loadSongs(dir).filter((s) => s.id === id);
    song.parts = { bass: { name: 'Bass', notation: 'tab' } };
    song.lineup = { Vojta: ['bass'] };
    song.sections[1].lines = '[C]Hello [G]world\n| C | G |';
    song.sections[1].notes = { bass: 'q 3/3 3/3 5/3 5/3 | w 3/3' };
    saveSong(dir, id, song);

    const text = fs.readFileSync(path.join(dir, `${id}.yaml`), 'utf8');
    expect(text).toContain('timeSignature: [ 4, 4 ]');
    expect(text).toContain('Vojta: [ bass ]');
    expect(text).not.toContain('id:');
    const again = loadSongs(dir).find((s) => s.id === id)!;
    expect(again.sections[1]).toEqual(song.sections[1]);
    expect(again.lineup).toEqual(song.lineup);
    expect(fs.readdirSync(path.join(dir, '.backup')).length).toBe(1);

    deleteSong(dir, id);
    expect(loadSongs(dir).map((s) => s.id)).toEqual(['zluty-pes-2']);
  });

  it('refuses broken songs and bad ids', () => {
    const dir = tmp();
    const id = createSong(dir, 'X');
    const [song] = loadSongs(dir);
    song.sections[0].notes = { bass: 'w 3/3 3/3' };
    expect(() => saveSong(dir, id, song)).toThrow(/bar 1 is too long/);
    expect(() => saveSong(dir, '../evil', song)).toThrow(StoreError);
    expect(slugify('!!!')).toBe('song');
  });
});
