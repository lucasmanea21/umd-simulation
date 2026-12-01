// Headless evaluation (no screenshots). Builds the production bundle, serves it with `vite preview`,
// opens it in headless Chrome (system Chrome via playwright-core, SwiftShader WebGL) and checks:
//   - world loads (window.__umd.ready within timeout)
//   - zero console errors / page errors
//   - draw calls, triangles, geometries, textures (renderer.info)
//   - FPS sample (software rendering: treat as a relative number, not a real-GPU number)
// Writes docs/eval.json and prints a summary. Exits non-zero if a hard check fails.
//   npm run eval                 full run
//   UMD_URL=http://... npm run eval   evaluate an already-running server
//   CHROME=/path/to/chrome       override browser binary
import { chromium } from 'playwright-core';
import { build, preview } from 'vite';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = [process.env.CHROME, '/usr/bin/google-chrome', '/usr/local/bin/google-chrome', '/usr/bin/chromium'].find(
  (p) => p && existsSync(p),
);
const ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--no-sandbox'];
const QUERY = process.env.UMD_QUERY ?? 'autostart=1';
const LOAD_TIMEOUT = Number(process.env.UMD_LOAD_TIMEOUT ?? 120000);

const log = (...a) => console.log('[eval]', ...a);

async function startServer() {
  if (process.env.UMD_URL) return { url: process.env.UMD_URL, close: async () => {} };
  const configFile = join(ROOT, 'vite.config.ts');
  await build({ root: ROOT, configFile, logLevel: 'warn' });
  const server = await preview({ root: ROOT, configFile, preview: { port: 5299, strictPort: false }, logLevel: 'warn' });
  return { url: server.resolvedUrls.local[0], close: () => new Promise((r) => server.httpServer.close(r)) };
}

const result = { date: new Date().toISOString(), checks: {}, metrics: {}, errors: [], pass: false };
const server = await startServer();
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ARGS });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('console', (m) => m.type() === 'error' && result.errors.push(m.text()));
  page.on('pageerror', (e) => result.errors.push(e.message));
  const t0 = Date.now();
  await page.goto(`${server.url}?${QUERY}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__umd?.ready === true, null, { timeout: LOAD_TIMEOUT });
  result.metrics.loadMs = Date.now() - t0;
  await page.waitForTimeout(1500);
  result.metrics.fps = Math.round((await page.evaluate(() => window.__umd.sampleFps(3000))) * 10) / 10;
  Object.assign(result.metrics, await page.evaluate(() => window.__umd.stats()));
  if (await page.evaluate(() => typeof window.__umd.extra === 'function')) {
    result.metrics.extra = await page.evaluate(() => window.__umd.extra());
  }
  result.checks.loaded = true;
  result.checks.zeroConsoleErrors = result.errors.length === 0;
  result.checks.rendersSomething = result.metrics.drawCalls > 0 && result.metrics.triangles > 0;
} catch (e) {
  result.checks.loaded = false;
  result.errors.push(String(e?.message ?? e));
} finally {
  await browser.close();
  await server.close();
}
result.pass = Object.values(result.checks).every(Boolean) && result.checks.loaded === true;
mkdirSync(join(ROOT, 'docs'), { recursive: true });
writeFileSync(join(ROOT, 'docs/eval.json'), JSON.stringify(result, null, 2) + '\n');
log(JSON.stringify(result.metrics));
log('checks', JSON.stringify(result.checks));
if (result.errors.length) log('errors', result.errors.slice(0, 20));
log(result.pass ? 'PASS' : 'FAIL');
process.exit(result.pass ? 0 : 1);
