// End-to-end: real server + headless Chromium, several screens at once (the whole band on one machine).
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '..');
const PORT = 8200 + Math.floor(Math.random() * 500);
const URL = `http://localhost:${PORT}`;
// The server works on a copy of the songs, so tests never touch the real ones.
const SONGS = fs.mkdtempSync(path.join(os.tmpdir(), 'band-ui-'));
for (const f of fs.readdirSync(path.join(ROOT, 'songs'))) if (f.endsWith('.yaml')) fs.copyFileSync(path.join(ROOT, 'songs', f), path.join(SONGS, f));
let server: ChildProcess;
let browser: Browser;

/** Playwright's own browser, or any Chromium already in its cache (offline laptops). */
function chromiumPath(): string | undefined {
  if (fs.existsSync(chromium.executablePath())) return undefined;
  const cache = path.join(os.homedir(), '.cache/ms-playwright');
  const dir = fs.existsSync(cache) ? fs.readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort().pop() : undefined;
  return dir ? path.join(cache, dir, 'chrome-linux64/chrome') : undefined;
}

beforeAll(async () => {
  server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), BAND_SONGS: SONGS },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise<void>((resolve, reject) => {
    server.stdout!.on('data', (d: Buffer) => d.toString().includes('Band app running') && resolve());
    server.on('exit', (c) => reject(new Error(`server exited ${c}`)));
  });
  browser = await chromium.launch({ executablePath: chromiumPath() });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  server?.kill();
  fs.rmSync(SONGS, { recursive: true, force: true });
});

async function open(p: string): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 1024, height: 700 } });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL + p);
  (page as Page & { errors: string[] }).errors = errors;
  return page;
}

describe('stage screens', () => {
  it('shows each person their part, plays in sync, switches songs and locks', async () => {
    const cond = await open('/conductor.html');
    const vojta = await open('/?person=Vojta');
    const drummer = await open('/?person=Oto');
    await expect.poll(() => vojta.locator('.banner .you').textContent()).toBe('You: Bass');
    await expect.poll(() => drummer.locator('.section-row').count()).toBeGreaterThan(5); // map rows
    expect(await vojta.locator('.lyric').count()).toBe(0); // bass: chords only

    // Click "Verse" in the map on Vojta's screen: anyone may control at practice.
    await vojta.locator('.map-pass', { hasText: 'Verse' }).first().click();
    await expect.poll(() => drummer.locator('.section-name').textContent(), { timeout: 5000 }).toBe('Verse');
    await expect.poll(() => vojta.locator('.row.active .row-heading').textContent()).toContain('Verse');

    // Next song (the foot-pedal key): instruments switch.
    await cond.keyboard.press('ArrowRight');
    await cond.keyboard.press('Escape');
    await expect.poll(() => vojta.locator('.banner .you').textContent()).toBe('You: Electric guitar');
    await expect.poll(() => vojta.locator('.switches .me').textContent()).toContain('Bass → Electric guitar');

    // Transpose +2: D → E for everyone.
    await cond.locator('[data-t="1"]').click();
    await cond.locator('[data-t="1"]').click();
    await expect.poll(() => vojta.locator('.chart-bar').first().textContent()).toBe('E');

    // Concert lock: players lose the transport buttons and the server refuses their commands.
    await cond.locator('#lock').click();
    await expect.poll(() => vojta.locator('#transport').isHidden()).toBe(true);
    await vojta.keyboard.press('Space');
    await vojta.waitForTimeout(300);
    expect(await vojta.locator('.section-name').textContent()).toBe('Demo Waltz');
    await cond.locator('#lock').click();

    for (const p of [cond, vojta, drummer]) expect((p as Page & { errors: string[] }).errors).toEqual([]);
  }, 60_000);
});

describe('song editor', () => {
  const songFile = (id: string) => fs.readFileSync(path.join(SONGS, `${id}.yaml`), 'utf8');

  it('types tab and piano notes with the keyboard and saves them', async () => {
    const ed = await open('/editor.html?song=demo-waltz');
    await ed.locator('.sec-name', { hasText: 'Verse' }).click();
    await ed.locator('.ne-row').first().waitFor();
    await ed.locator('.ne-row').first().click({ position: { x: 90, y: 60 } });
    await ed.keyboard.press('3');
    await ed.keyboard.press('ArrowRight');
    await ed.keyboard.press('1');
    await ed.keyboard.press('2'); // quick second digit: fret 12
    await ed.keyboard.press('ArrowUp'); // next string up
    await ed.keyboard.press('5'); // chord
    await expect.poll(() => songFile('demo-waltz'), { timeout: 5000 }).toMatch(/electric: q \d+\/\d 12\/\d \(5\/\d 12\/\d\)|electric: q \S+ \(\S+ \S+\)/);

    // Piano: letters with the nearest octave, Shift adds to the chord, ↑ makes it sharp.
    await ed.goto(URL + '/editor.html?song=demo-rock');
    await ed.locator('.sec-name', { hasText: 'Intro' }).click();
    await ed.locator('.part-tabs button', { hasText: 'Piano' }).click();
    await ed.locator('.ne-row').first().click({ position: { x: 90, y: 60 } });
    for (const k of ['c', 'e', 'g', 'Shift+C', 'ArrowUp', 'r']) await ed.keyboard.press(k);
    await expect.poll(() => songFile('demo-rock'), { timeout: 5000 }).toContain('rh: q C4 E4 (G4 C#5) r');

    // Undo goes back one step and saves again.
    await ed.keyboard.press('Control+z');
    await expect.poll(() => songFile('demo-rock'), { timeout: 5000 }).toMatch(/rh: q C4 E4 \(G4 C#5\)( }|\n)/);
    expect((ed as Page & { errors: string[] }).errors).toEqual([]);
  }, 60_000);

  it('creates a song with parts and a line-up, and it shows on the screens', async () => {
    const ed = await open('/editor.html?song=demo-rock');
    ed.on('dialog', (d) => void d.accept('Test Song'));
    await ed.locator('#new').click();
    await expect.poll(() => fs.existsSync(path.join(SONGS, 'test-song.yaml'))).toBe(true);
    await expect.poll(() => ed.locator('#song').inputValue()).toBe('test-song');
    await ed.locator('input[placeholder="e.g. Electric guitar"]').fill('Bass');
    await ed.locator('button', { hasText: '＋ Part' }).click();
    await ed.locator('input[placeholder="Name"]').fill('Vojta');
    await ed.locator('button', { hasText: '＋ Person' }).click();
    await expect.poll(() => songFile('test-song'), { timeout: 5000 }).toContain('Vojta: [ bass ]');
    const vojta = await open('/?person=Vojta');
    await ed.locator('#stage').click();
    await expect.poll(() => vojta.locator('.banner .you').textContent()).toBe('You: Bass');
  }, 60_000);
});
