import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright-core';

const url = new URL(process.argv[2] ?? 'http://127.0.0.1:4173/');
const room = `relay-probe-${randomUUID()}`;
url.search = new URLSearchParams({ mp: 'relay', room, q: 'low' });
const names = ['Relay Probe A', 'Relay Probe B'];
const browsers = [];
const pages = [];
const errors = [];

try {
  for (const [i, name] of names.entries()) {
    const browser = await chromium.launch({
      executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
      headless: true,
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'],
    });
    browsers.push(browser);
    const page = await browser.newPage({ viewport: { width: 480, height: 320 } });
    pages.push(page);
    await page.addInitScript(playerName => localStorage.setItem('umd-campus-player-name', playerName), name);
    page.on('console', message => { if (message.type() === 'error') errors.push(`${name}: ${message.text()}`); });
    page.on('pageerror', error => errors.push(`${name}: ${error.message}`));
  }
  const started = performance.now();
  await Promise.all(pages.map(page => page.goto(url.href, { waitUntil: 'domcontentloaded' })));
  const ready = Promise.all(pages.map(page => page.waitForFunction(() => window.__umd?.ready, null, {
    polling: 100, timeout: 60_000,
  }))).then(() => performance.now());
  const times = await Promise.all(pages.map(async (page, i) => {
    await page.waitForFunction(expected => {
      const mp = window.__mp;
      return mp?.transport === 'relay' && mp.count === 2 && mp.peers[0]?.via === 'relay' &&
        mp.peers[0].name === expected && mp.peers[0].avatar &&
        document.querySelector('[data-mp-count]')?.textContent === '2 online' &&
        window.__umdDebug.scene.children.some(object =>
          object.name === 'Remote player' && object.userData.playerName === expected);
    }, names[1 - i], { polling: 100, timeout: 60_000 });
    return performance.now();
  }));
  const loaded = await ready;
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({
    room,
    firstAvatarMs: Math.round(Math.min(...times) - started),
    bothAvatarsMs: Math.round(Math.max(...times) - started),
    bothAvatarsAfterReadyMs: Math.round(Math.max(...times) - loaded),
    clients: await Promise.all(pages.map(page => page.evaluate(() => window.__mp))),
    errors,
  }, null, 2));
} catch (error) {
  console.error(JSON.stringify({
    room, errors, clients: await Promise.all(pages.map(page => page.evaluate(() => window.__mp).catch(() => null))),
  }, null, 2));
  throw error;
} finally {
  await Promise.all(browsers.map(browser => browser.close()));
}
