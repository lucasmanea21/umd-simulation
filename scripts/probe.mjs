// Developer probe: load the production build headless, print console messages, renderer stats and a coarse colour grid.
//   node scripts/probe.mjs [query] [x,z,yaw]      (expects dist/ from `npm run build`)
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = [process.env.CHROME, '/usr/bin/google-chrome', '/usr/local/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && existsSync(p));
const server = await preview({ root: ROOT, configFile: join(ROOT, 'vite.config.ts'), preview: { port: 5297, strictPort: false }, logLevel: 'warn' });
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log('[' + m.type() + ']', m.text().slice(0, 4000)));
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
const q = process.argv[2] ?? 'autostart=1';
await page.goto(`${server.resolvedUrls.local[0]}?${q}`);
await page.waitForFunction(() => window.__umd?.ready === true || window.__umd?.error, null, { timeout: 120000 });
if (process.argv[3]) { const pose = process.argv[3].split(',').map(Number); await page.evaluate((p) => window.__umdDebug.player.spawn(...p), pose); }
await page.waitForTimeout(1500);
const fps = await page.evaluate(() => window.__umd.sampleFps(3000));
console.log('fps', fps.toFixed(1));
const out = await page.evaluate(() => { const d = window.__umdDebug; const g = d.sampleGrid(24, 8); return { stats: window.__umd.stats(), extra: window.__umd.extra(), grid: g }; });
console.log(JSON.stringify(out.stats));
if (process.env.EXTRA) console.log(JSON.stringify(out.extra, null, 1));
const avg = out.grid.flat().reduce((a, c) => [a[0] + c[0], a[1] + c[1], a[2] + c[2]], [0, 0, 0]).map((v) => Math.round(v / out.grid.flat().length));
console.log('avg rgb', avg);
for (const row of out.grid) console.log(row.map((c) => c.map((v) => v.toString(16).padStart(2, '0')).join('')).join(' '));
await browser.close(); await server.close();
