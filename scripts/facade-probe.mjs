// Developer probe: stand 14 m from the longest wall of N generic buildings and print a luminance map (no screenshots).
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = [process.env.CHROME, '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && existsSync(p));
const server = await preview({ root: ROOT, configFile: join(ROOT, 'vite.config.ts'), preview: { port: 5296, strictPort: false }, logLevel: 'warn' });
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log('[' + m.type() + ']', m.text().slice(0, 800)));
await page.goto(`${server.resolvedUrls.local[0]}?autostart=1&${process.argv[2] ?? ''}`);
await page.waitForFunction(() => window.__umd?.ready === true, null, { timeout: 120000 });
const names = (process.argv[3] ?? '').split('|').filter(Boolean);
const targets = await page.evaluate((names) => {
  const { world, lm } = window.__umdDebug;
  const picks = names.length ? names.map((n) => world.buildings.find((b) => b.name === n)).filter(Boolean)
    : world.buildings.filter((b) => !b.hidden && b.polys.length === 1 && !lm.skip.has(b.idx) && b.height > 7 && Math.hypot(b.polys[0].outer[0], b.polys[0].outer[1]) < 500).slice(0, 4);
  return picks.map((b) => { const r = b.polys[0].outer; let best = 0, bl = 0; for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length, l = Math.hypot(r[j] - r[i], r[j + 1] - r[i + 1]); if (l > bl) { bl = l; best = i; } }
    const j = (best + 2) % r.length, mx = (r[best] + r[j]) / 2, mz = (r[best + 1] + r[j + 1]) / 2, dx = r[j] - r[best], dz = r[j + 1] - r[best + 1], l = Math.hypot(dx, dz);
    return { name: b.name ?? b.id, mx, mz, nx: dz / l, nz: -dx / l, h: b.height, len: l }; });
}, names);
const lum = (c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
for (const t of targets) for (const sgn of [1, -1]) {
  const ok = await page.evaluate(({ t, sgn }) => { const d = window.__umdDebug; const x = t.mx + sgn * t.nx * 16, z = t.mz + sgn * t.nz * 16; if (d.grid.hit(x, z, 0.5)) return false; d.player.spawn(x, z, Math.atan2(sgn * t.nx, sgn * t.nz)); d.camera.rotation.x = 0; return true; }, { t, sgn });
  if (!ok) continue;
  await page.waitForTimeout(600);
  const g = await page.evaluate(([w, h]) => window.__umdDebug.sampleGrid(w, h), [+(process.env.W ?? 80), +(process.env.H ?? 24)]);
  console.log(`--- ${t.name} h=${t.h} len=${t.len.toFixed(0)} side ${sgn}`);
  const chars = ' .:-=+*#%@';
  for (const row of g) console.log(row.map((c) => chars[Math.min(9, Math.floor(lum(c) / 25.6))]).join(''));
  break;
}
await browser.close(); await server.close();
