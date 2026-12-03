// Headless evaluation (no screenshots). Builds the production bundle, serves it with `vite preview`,
// opens it in headless Chrome (system Chrome via playwright-core, SwiftShader WebGL) and checks:
//   - world loads (window.__umd.ready within timeout)
//   - zero console errors / page errors
//   - draw calls, triangles, geometries, textures (renderer.info)
//   - FPS sample (software rendering: treat as a relative number, not a real-GPU number)
// Writes docs/eval.json and prints a summary. Exits non-zero if a hard check fails.
//   npm run eval                 full run
//   UMD_URL=http://... npm run eval   evaluate an already-running server
//   UMD_EVAL_BASELINE=/path/to/baseline.json   save a prior run alongside the current measurements
//   UMD_SAMPLE_MS=8000          FPS sample duration, default 3000 ms
//   UMD_SETTLE_MS=5000          wait before a sample, default 1500 ms
//   UMD_EVAL_SPAWN_ONLY=1       measure only medium spawn, using the same renderer setup
//   CHROME=/path/to/chrome       override browser binary
import { chromium } from 'playwright-core';
import { build, preview } from 'vite';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = [process.env.CHROME, '/usr/bin/google-chrome', '/usr/local/bin/google-chrome', '/usr/bin/chromium'].find(
  (p) => p && existsSync(p),
);
const ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--no-sandbox'];
const QUERY = process.env.UMD_QUERY ?? 'autostart=1';
const LOAD_TIMEOUT = Number(process.env.UMD_LOAD_TIMEOUT ?? 30000);
const spawnOnly = process.env.UMD_EVAL_SPAWN_ONLY === '1';

function duration(name, fallback, minimum) {
  const ms = Number(process.env[name] ?? fallback);
  if (!Number.isSafeInteger(ms) || ms < minimum || ms > 2_147_483_647) {
    throw new Error(`${name} must be a whole number of milliseconds ≥ ${minimum}`);
  }
  return ms;
}

const log = (...a) => console.log('[eval]', ...a);

async function startServer() {
  if (process.env.UMD_URL) return { url: process.env.UMD_URL, close: async () => {} };
  const configFile = join(ROOT, 'vite.config.ts');
  await build({ root: ROOT, configFile, logLevel: 'warn' });
  const server = await preview({ root: ROOT, configFile, preview: { port: 5299, strictPort: false }, logLevel: 'warn' });
  return { url: server.resolvedUrls.local[0], close: () => new Promise((r) => server.httpServer.close(r)) };
}

const output = process.env.UMD_EVAL_OUT ? resolve(process.env.UMD_EVAL_OUT) : join(ROOT, 'docs/eval.json');
const readReport = (path) => JSON.parse(readFileSync(path, 'utf8'));
const baselinePath = process.env.UMD_EVAL_BASELINE;
const baseline = baselinePath ? readReport(baselinePath) : existsSync(output) ? readReport(output).baseline : undefined;

const viewport = { width: 1280, height: 720 };
const settleMs = duration('UMD_SETTLE_MS', 1500, 0), sampleMs = duration('UMD_SAMPLE_MS', 3000, 1);
const result = {
  date: new Date().toISOString(),
  environment: { renderer: 'Chrome headless / SwiftShader', viewport, deviceScaleFactor: 1, settleMs, sampleMs },
  baseline, checks: {}, metrics: {}, errors: [], pass: false,
};
const server = await startServer();
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ARGS });
// Local metres and yaw radians. Spawn uses the application's normal spawn pose.
const viewpoints = spawnOnly ? { spawn: null } : {
  spawn: null,
  stamp: [-150, -240, Math.PI / 2],
  stadium: [-350, -450, Math.PI / 3],
  iribe: [575, -337, .46],
};

// Exercise the real inspect path on a photo-matched building and a no-photo
// building from just outside a mapped wall.
async function inspectCampusFacade(page) {
  return page.evaluate(() => {
    const { world, grid, player, inspect } = window.__umdDebug;
    // Keep the existing wall-normal pick using the eye-height ray after measuring all views.
    if (player.cameraMode === 'tp') player.toggleCamera();
    const targets = [
      [23502752, 'photo-matched'], // Woods Hall
      [23502762, 'procedural (generic estimate)'], // Terrapin Trail Parking Garage
    ];
    return targets.every(([id, provenance]) => {
      const target = world.buildings.find(b => b.id === id && b.osm === 'way');
      if (!target) return false;
      const ring = target.polys[0].outer;
      for (let i = 0; i < ring.length; i += 2) {
        const j = (i + 2) % ring.length;
        const dx = ring[j] - ring[i], dz = ring[j + 1] - ring[i];
        const length = Math.hypot(dx, dz);
        if (length < 4) continue;
        const x = (ring[i] + ring[j]) / 2, z = (ring[i + 1] + ring[j + 1]) / 2;
        for (const sign of [-1, 1]) {
          const nx = sign * dz / length, nz = -sign * dx / length;
          if (grid.hit(x + 2 * nx, z + 2 * nz, .5)) continue;
          const collider = grid.hit(x - nx, z - nz, 0);
          if (collider?.b !== target) continue;
          player.spawn(x + 2 * nx, z + 2 * nz, Math.atan2(nx, nz));
          if (inspect() !== target.idx) continue;
          const panel = document.querySelector('[data-inspect-panel]');
          const link = panel?.querySelector(`a[href="https://www.openstreetmap.org/${target.osm}/${target.id}"]`);
          if (link && panel.textContent.includes(provenance)) return true;
        }
      }
      return false;
    });
  });
}

try {
  for (const tier of spawnOnly ? ['med'] : ['low', 'med', 'high']) {
    const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
    page.on('console', (m) => m.type() === 'error' && result.errors.push(tier + ': ' + m.text()));
    page.on('pageerror', (e) => result.errors.push(tier + ': ' + e.message));
    try {
      const url = new URL(server.url);
      url.search = QUERY;
      url.searchParams.set('q', tier);
      url.searchParams.set('mp', 'off');
      const t0 = Date.now();
      const navigate = () => page.goto(url.href, { waitUntil: 'load', timeout: 30000 });
      await navigate().catch(navigate);
      await page.waitForFunction(() => window.__umd?.ready || window.__umd?.error, null, { timeout: LOAD_TIMEOUT });
      const loadMs = Date.now() - t0;
      const extra = await page.evaluate(() => {
        if (window.__umd.error) throw new Error(window.__umd.error);
        return window.__umd.extra();
      });
      const views = {};
      result.metrics[tier] = { loadMs, extra, viewpoints: views };
      for (const [name, pose] of Object.entries(viewpoints)) {
        const position = await page.evaluate((pose) => {
          const { player } = window.__umdDebug;
          if (pose) player.spawn(...pose);
          return { x: player.pos.x, y: player.pos.y, z: player.pos.z, yaw: player.yaw };
        }, pose);
        await page.waitForTimeout(settleMs);
        const fps = Math.round((await page.evaluate((ms) => window.__umd.sampleFps(ms), sampleMs)) * 10) / 10;
        views[name] = { position, fps, renderScale: Math.round((await page.evaluate(() => window.__umdDebug.adapt.ratio)) * 100) / 100, ...await page.evaluate(() => window.__umd.stats()) };
        log(tier, name, JSON.stringify(views[name]));
      }
      if (!spawnOnly) result.metrics[tier].campusFacadeInspect = await inspectCampusFacade(page);
    } finally {
      await page.close();
    }
  }
  if (!spawnOnly) {
    const schedule = { noon: '12:00', rush: '17:15', night: '23:00' };
    const timeOfDay = result.timeOfDay = {};
    for (const [label, t] of Object.entries(schedule)) {
      const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
      page.on('console', m => m.type() === 'error' && result.errors.push(label + ': ' + m.text()));
      page.on('pageerror', e => result.errors.push(label + ': ' + e.message));
      try {
        const url = new URL(server.url);
        url.search = new URLSearchParams({ q: 'med', mp: 'off', t, day: 'wed' });
        await page.goto(url.href, { waitUntil: 'load', timeout: LOAD_TIMEOUT });
        await page.waitForFunction(() => window.__umd?.ready || window.__umd?.error, null, { timeout: LOAD_TIMEOUT });
        await page.waitForTimeout(settleMs);
        const measured = await page.evaluate(async (ms) => {
          if (window.__umd.error) throw new Error(window.__umd.error);
          const fps = Math.round(await window.__umd.sampleFps(ms) * 10) / 10;
          const { lighting, npc } = window.__umd.extra();
          const { drawCalls, triangles } = window.__umd.stats();
          return {
            fps, drawCalls, triangles, sunAltitude: lighting.sunAltitude, npc,
            renderScale: Math.round(window.__umdDebug.adapt.ratio * 100) / 100,
          };
        }, sampleMs);
        timeOfDay[label] = { t, day: 'wed', ...measured };
        log('med', label, JSON.stringify(timeOfDay[label]));
      } finally {
        await page.close();
      }
    }
    result.checks.timeOfDay = Object.values(timeOfDay).every(({ sunAltitude, fps, drawCalls, triangles }) =>
      Number.isFinite(sunAltitude) && fps > 0 && drawCalls > 0 && triangles > 0);
    if (Object.values(timeOfDay).every(entry => entry.npc)) {
      const count = ({ npc }) => npc.students + npc.cars + npc.bikes + npc.buses;
      const nightCount = count(timeOfDay.night);
      const pass = count(timeOfDay.noon) > nightCount && count(timeOfDay.rush) > nightCount;
      result.softChecks = { fewerNpcsAtNight: pass };
      if (!pass) log('WARN expected fewer NPCs at night than at noon and rush hour');
    }
  }
  const tiers = Object.entries(result.metrics);
  result.checks.loaded = true;
  result.checks.qualityTiers = tiers.every(([tier, { extra }]) => extra.quality === tier);
  result.checks.rendersSomething = tiers.every(([, { viewpoints }]) =>
    Object.values(viewpoints).every(({ drawCalls, triangles, fps }) => drawCalls > 0 && triangles > 0 && fps > 0));
  const spawnBudget = { low: 70, med: 90, high: 180 };
  result.checks.spawnDrawCalls = tiers.every(([tier, { viewpoints }]) => viewpoints.spawn.drawCalls <= spawnBudget[tier]);
  result.checks.mediumSpawnTriangles = result.metrics.med.viewpoints.spawn.triangles <= 180000;
  result.checks.campusFacadeCoverage = tiers.every(([, { extra }]) => {
    const { classified, kitStyled, presets, skipped } = extra.campusStyles;
    return presets.academic > 0 && presets.residence > 0 &&
      classified === presets.academic + presets.residence && kitStyled === classified &&
      classified + Object.values(skipped).reduce((sum, count) => sum + count, 0) === extra.buildings + (skipped['hidden outline'] ?? 0);
  });
  if (!spawnOnly) result.checks.campusFacadeInspect = tiers.every(([, measurement]) => measurement.campusFacadeInspect);
  result.checks.mediumSpawnDrawCalls = result.metrics.med.viewpoints.spawn.drawCalls <= spawnBudget.med;
  // detail pass: fidelity metrics read from window.__umd.extra()
  result.checks.treeSpecies = tiers.every(([, { extra }]) => Object.values(extra.species ?? {}).filter((n) => n > 10).length >= 6);
  result.checks.proceduralMaterials = tiers.every(([, { extra }]) => (extra.textures?.length ?? 0) >= 8);
  // Several roofs now use reference-backed pitches or open seating, which reduces parapet count.
  result.checks.genericFacadeDetail = tiers.every(([, { extra }]) => (extra.facadeStats?.parapets ?? 0) >= 90 && (extra.facadeStats?.doors ?? 0) > 300 && (extra.facadeStats?.hedges ?? 0) > 300);
  result.checks.photoMatched = tiers.every(([, { extra }]) => (extra.photoMatched?.buildings ?? 0) >= 18 && (extra.photoMatched?.photos ?? 0) >= 30);
  result.summary = Object.fromEntries(tiers.map(([tier, m]) => [tier, Object.fromEntries(Object.entries(m.viewpoints).map(([k, v]) => [k, `${v.fps} fps / ${v.drawCalls} calls / ${v.triangles} tris`]))]));
} catch (e) {
  result.checks.loaded = false;
  result.errors.push(String(e?.message ?? e));
} finally {
  await browser.close();
  await server.close();
}
result.checks.zeroConsoleErrors = result.errors.length === 0;
result.pass = Object.values(result.checks).every(Boolean) && result.checks.loaded === true;
mkdirSync(join(ROOT, 'docs'), { recursive: true });
writeFileSync(output, JSON.stringify(result, null, 2) + '\n');
log('checks', JSON.stringify(result.checks));
if (result.errors.length) log('errors', result.errors.slice(0, 20));
log(result.pass ? 'PASS' : 'FAIL');
process.exit(result.pass ? 0 : 1);
