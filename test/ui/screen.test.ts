// SPDX-License-Identifier: AGPL-3.0-or-later

// The screen in Chromium, against the built server and a real Postgres. Run with
// `pnpm test:ui`; UI_SHOTS=<folder> also keeps a picture of every state.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { spin, type Postgres } from '../integration/fixtures/postgres.ts';
import { startServer, type TestServer } from '../integration/fixtures/server.ts';
import { CONFIG, operatorCookie, SIGN_IN_ENV } from '../integration/fixtures/sign-in.ts';
import { seed, seedOutputs } from './seed.ts';

const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const SHOTS = process.env.UI_SHOTS;
const PHONE = { width: 360, height: 780 };
const DESKTOP = { width: 1280, height: 860 };

let pg: Postgres;
let server: TestServer;
let browser: Browser;
let session: string;

/** What the page keeps in IndexedDB for the next visit, through idb-keyval's default store. */
const storedCopy = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<string>((resolve, reject) => {
        const open = indexedDB.open('keyval-store');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const read = open.result
            .transaction('keyval')
            .objectStore('keyval')
            .get('punctual-queries');
          read.onerror = () => reject(read.error);
          read.onsuccess = () => {
            open.result.close();
            resolve(String(read.result ?? ''));
          };
        };
      })
  );

beforeAll(async () => {
  pg = await spin();
  server = await startServer(pg.url, {
    ...SIGN_IN_ENV,
    PUNCTUAL_PUSH_URL: 'http://127.0.0.1:9',
    PUNCTUAL_PUSH_TOKEN: 'test'
  });
  browser = await chromium.launch();
});
afterAll(async () => {
  await browser?.close();
  await server?.stop();
  await pg?.pool.end();
});
beforeEach(async () => {
  await pg.pool.query('TRUNCATE jobs, auth_session, auth_login_state CASCADE');
  await seed(pg.pool);
  await seedOutputs(pg.pool);
  session = await operatorCookie(pg.pool);
});

interface Options {
  size?: typeof PHONE;
  dark?: boolean;
  signedIn?: boolean;
  timezoneId?: string;
}
async function open(path = '/', o: Options = {}): Promise<{ page: Page; context: BrowserContext }> {
  const context = await browser.newContext({
    viewport: o.size ?? DESKTOP,
    colorScheme: o.dark ? 'dark' : 'light',
    timezoneId: o.timezoneId ?? 'Europe/London',
    reducedMotion: 'reduce',
    permissions: ['clipboard-read', 'clipboard-write']
  });
  // The server believes it is at its public address; so does the browser.
  await context.route(`${CONFIG.publicUrl}/**`, async (route) => {
    const { pathname, search } = new URL(route.request().url());
    const response = await route.fetch({ url: server.url + pathname + search, maxRedirects: 0 });
    await route.fulfill({ response });
  });
  if (o.signedIn !== false) {
    const [name, value] = session.split(/=(.*)/s);
    await context.addCookies([
      { name, value, domain: 'app.example', path: '/', secure: true, httpOnly: true }
    ]);
  }
  const page = await context.newPage();
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (m) => {
    if (m.text().includes('Content Security Policy')) problems.push(m.text());
  });
  await page.goto(CONFIG.publicUrl + path);
  return { page, context };
}
const problems: string[] = [];
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });
};

/** No accessibility fault, no page error, nothing wider than the screen. */
async function sound(page: Page) {
  await page.evaluate(AXE);
  const faults = await page.evaluate(async () => {
    const { axe } = window as unknown as {
      axe: { run(): Promise<{ violations: { id: string; nodes: { html: string }[] }[] }> };
    };
    const { violations } = await axe.run();
    return violations.map((v) => `${v.id}: ${v.nodes[0].html.slice(0, 160)}`);
  });
  const extra = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect({ faults, extra, problems }).toEqual({ faults: [], extra: 0, problems: [] });
}
const row = (page: Page, name: string) =>
  page.getByRole('button', { name: new RegExp(`${name}`) }).first();

describe.each([
  ['phone', PHONE, false],
  ['phone-dark', PHONE, true],
  ['desktop', DESKTOP, false],
  ['desktop-dark', DESKTOP, true]
])('%s', (label, size, dark) => {
  it('shows every job, worst first, in every range', async () => {
    const { page, context } = await open('/', { size, dark });
    await page.getByRole('heading', { level: 1 }).waitFor();
    const names = await page.locator('.row strong').allTextContents();
    expect(names).toHaveLength(10);
    expect(names.slice(0, 3).sort()).toEqual(
      [
        'Invoice export with a long name that has to wrap on a phone',
        'Photo backup',
        'Search index refresh'
      ].sort()
    );
    for (const range of ['Day', 'Week', '90 days']) {
      await page.getByRole('link', { name: range, exact: true }).click();
      await page.locator(`nav a[aria-current]:text-is("${range}")`).waitFor();
      await shot(page, `${label}-${range.replace(' ', '-').toLowerCase()}`);
      await sound(page);
    }
    await context.close();
  });

  it('opens a job, and its forms', async () => {
    const { page, context } = await open('/', { size, dark });
    await row(page, 'Photo backup').click();
    await page.getByRole('heading', { name: 'Runs', exact: true }).waitFor();
    await page.locator('.bars').waitFor();
    await shot(page, `${label}-open`);
    await sound(page);
    await page.getByRole('button', { name: 'Edit' }).click();
    await page.getByRole('dialog').waitFor();
    await shot(page, `${label}-edit`);
    await sound(page);
    await context.close();
  });

  it('opens a failed job at what it printed', async () => {
    const { page, context } = await open('/', { size, dark });
    await row(page, 'Invoice export').click();
    const output = page.locator('pre');
    await output.waitFor();
    expect(await output.textContent()).toContain('no space left on device');
    await shot(page, `${label}-output`);
    await sound(page);
    await context.close();
  });
});

describe('use', () => {
  it('opens and closes a run, copies its output, and finds runs by it', async () => {
    const { page, context } = await open();
    await row(page, 'Invoice export').click();
    const output = page.locator('pre');
    await output.waitFor();
    const newest = page.locator('button.line').first();
    expect(await newest.getAttribute('aria-expanded')).toBe('true');
    await page.locator('button.line + .more').getByRole('button', { name: 'Copy' }).click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toBe(await output.textContent());
    await newest.click();
    await output.waitFor({ state: 'detached' });

    const find = page.getByRole('searchbox', { name: 'Search in outputs' });
    await find.fill('FINISHED');
    await expect.poll(() => page.getByText('Failed, exit code 2').count()).toBe(0);
    await page.locator('button.line').first().waitFor();
    await find.fill('nothing like this');
    await page.getByText('No output contains this').waitFor();
    await sound(page);
    await context.close();
  });

  it('adds, pauses and deletes a job', async () => {
    const { page, context } = await open();
    await page.getByRole('button', { name: 'Add job' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Add job' }).click();
    await dialog.getByRole('alert').waitFor();
    await dialog.getByLabel('Name').fill('Night sync');
    await dialog.locator('select').first().selectOption('cron');
    await dialog.locator('.mono').fill('61 * * * *');
    await dialog.getByRole('button', { name: 'Add job' }).click();
    await dialog.getByRole('alert').waitFor();
    await shot(page, 'add-wrong-cron');
    await dialog.locator('.mono').fill('20 1 * * *');
    await dialog.getByRole('button', { name: 'Add job' }).click();
    await dialog.waitFor({ state: 'detached' });
    await page.locator('code').first().waitFor();
    expect(await row(page, 'Night sync').getAttribute('aria-expanded')).toBe('true');
    await shot(page, 'added');
    await sound(page);
    await page.getByRole('button', { name: 'Copy' }).first().click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toMatch(/^curl -fsS -m 10 --retry 5 https:\/\/app\.example\/in\//);
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await page.getByRole('button', { name: 'Resume' }).waitFor();
    await page.getByRole('button', { name: 'Delete' }).click();
    await shot(page, 'delete');
    await sound(page);
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await dialog.waitFor({ state: 'detached' });
    await expect.poll(() => page.locator('.row').count()).toBe(10);
    expect(new URL(page.url()).search).toBe('');
    await context.close();
  });

  it('reads the charts by keyboard', async () => {
    const { page, context } = await open();
    await row(page, 'Photo backup').focus();
    await page.keyboard.press('Enter');
    const cells = page.locator('.grid [role="img"]');
    await cells.last().waitFor();
    expect(await cells.count()).toBe(90);
    await cells.last().focus();
    await page.keyboard.press('ArrowLeft');
    const now = page.locator('.grid [role="img"]:focus');
    expect(await now.getAttribute('aria-label')).toBe(
      await cells.nth(82).getAttribute('aria-label')
    );
    await page.keyboard.press('Home');
    expect(await page.locator('.grid [tabindex="0"]').count()).toBe(1);
    await context.close();
  });

  it('keeps the jobs on the screen without a connection, and forgets them on sign-out', async () => {
    const { page, context } = await open();
    await row(page, 'Photo backup').waitFor();
    await expect.poll(() => storedCopy(page), { timeout: 10_000 }).toContain('Photo backup');
    await context.route(`${CONFIG.publicUrl}/api/**`, (route) => route.abort());
    await page.reload();
    await page.locator('.stale').waitFor({ timeout: 30_000 });
    expect(await page.locator('.row').count()).toBe(10);
    await shot(page, 'offline');
    await context.unroute(`${CONFIG.publicUrl}/api/**`);
    const left = page.waitForResponse(`${CONFIG.publicUrl}/auth/logout`);
    await page.getByRole('button', { name: 'Sign out' }).click();
    expect((await left).status()).toBe(303);
    // Playwright does not follow a redirect it answered itself, so a second tab
    // of the same browser looks at what is left.
    const next = await context.newPage();
    await next.goto(CONFIG.publicUrl);
    await next.getByRole('link', { name: /Sign in/ }).waitFor();
    await shot(next, 'signed-out');
    await sound(next);
    expect(await next.content()).not.toContain('Photo backup');
    await context.close();
  });

  it('has a first screen without jobs', async () => {
    await pg.pool.query('TRUNCATE jobs CASCADE');
    const { page, context } = await open('/', { size: PHONE });
    await page.getByRole('button', { name: 'Add' }).waitFor();
    await shot(page, 'empty');
    await sound(page);
    await context.close();
  });

  it('answers an unknown address with a way back', async () => {
    const { page, context } = await open('/nothing');
    await page.getByRole('link', { name: 'all jobs' }).waitFor();
    await sound(page);
    await context.close();
  });
});
