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
    env: { ...process.env, PORT: String(PORT) },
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
    const drummer = await open('/?person=Drummer');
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
