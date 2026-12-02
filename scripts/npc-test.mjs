// NPC behaviour + perf test in headless Chrome (SwiftShader, no screenshots).
//   npm run npc:test              builds dist/ first
//   NPC_NO_BUILD=1 npm run npc:test   reuse an existing dist/
// Checks: zero console errors, graph sizes/build time, time-of-day density ordering, students on footpaths, cars in lanes,
// nobody inside building footprints, same-lane car gaps > 2 m, deterministic initial positions, fps vs ?npc=off.
import { chromium } from 'playwright-core';
import { build, preview } from 'vite';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = [process.env.CHROME, '/usr/bin/google-chrome', '/usr/local/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && existsSync(p));
const configFile = join(ROOT, 'vite.config.ts');
if (process.env.NPC_NO_BUILD !== '1' || !existsSync(join(ROOT, 'dist/index.html'))) await build({ root: ROOT, configFile, logLevel: 'warn' });
const server = await preview({ root: ROOT, configFile, preview: { port: 5297, strictPort: false }, logLevel: 'warn' });
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--no-sandbox'] });
let ok = true;
const check = (name, cond, info = '') => { console.log(cond ? 'PASS' : 'FAIL', name, info); if (!cond) ok = false; };
const errors = [];

async function open(query, viewport = { width: 800, height: 450 }) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  page.on('console', (m) => m.type() === 'error' && errors.push(`${query}: ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`${query}: ${e.message}`));
  await page.goto(`${base}?mp=off&${query}`);
  await page.waitForFunction(() => window.__umd?.ready === true || window.__umd?.error, null, { timeout: 120000 });
  return page;
}

const only = process.env.NPC_ONLY; // 'perf' to run just the fps comparison
try {
  if (only !== 'perf') {
  // ---------------------------------------------------------------- graphs + counts
  const counts = {};
  const cases = { noon: 't=12:00&day=wed', rush: 't=17:15&day=wed', night: 't=23:00&day=wed', change: 't=09:55&day=mon', midclass: 't=10:20&day=mon', saturday: 't=12:00&day=sat' };
  let noonPage;
  for (const [name, q] of Object.entries(cases)) {
    const page = await open(q);
    await page.waitForTimeout(1200);
    counts[name] = await page.evaluate(() => window.__umd.extra().npc);
    console.log(`  ${name.padEnd(9)} ${q.padEnd(18)}`, JSON.stringify({ students: counts[name].students, cars: counts[name].cars, bikes: counts[name].bikes, buses: counts[name].buses, drawn: counts[name].drawn }));
    if (name === 'noon') noonPage = page; else await page.close();
  }
  const graphs = await noonPage.evaluate(() => { const d = window.__umdDebug.npc; return { ped: d.ped, veh: d.veh, buildMs: d.buildMs, routes: d.routes() }; });
  console.log('  graphs', JSON.stringify(graphs));
  check('pedestrian graph built', graphs.ped.nodes > 4000 && graphs.ped.edges > 4000 && graphs.ped.entrances > 300, `${graphs.ped.nodes} nodes / ${graphs.ped.edges} edges / ${graphs.ped.entrances} entrances`);
  check('vehicle graph built', graphs.veh.drivable > 800 && graphs.veh.sources > 30 && graphs.veh.sinks > 30, `${graphs.veh.drivable}/${graphs.veh.lanes} lanes, ${graphs.veh.sources} sources, ${graphs.veh.sinks} sinks`);
  check('graph build time reported and < 1500 ms', graphs.buildMs > 0 && graphs.buildMs < 1500, `${graphs.buildMs} ms (ped ${graphs.ped.ms}, veh ${graphs.veh.ms})`);
  check('bus routes resolved', graphs.routes.length >= 1, graphs.routes.join(' | '));
  const c = counts;
  check('night students < noon students', c.night.students < c.noon.students, `${c.night.students} < ${c.noon.students}`);
  check('class change > mid-class students (Mon 09:55 vs 10:20)', c.change.students > c.midclass.students, `${c.change.students} > ${c.midclass.students}`);
  check('weekday rush cars > night cars', c.rush.cars > c.night.cars, `${c.rush.cars} > ${c.night.cars}`);
  check('weekday rush cars > Saturday noon cars', c.rush.cars > c.saturday.cars, `${c.rush.cars} > ${c.saturday.cars}`);
  check('weekend students < weekday noon students', c.saturday.students < c.noon.students, `${c.saturday.students} < ${c.noon.students}`);
  check('buses run at weekday noon (alive on routes)', c.noon.alive.buses >= 2 && c.night.alive.buses <= c.noon.alive.buses, `${c.noon.alive.buses} noon, ${c.night.alive.buses} at 23:00`);
  check('vehicle lights on at night, off at noon (sun altitude)', c.night.night > 0.9 && c.noon.night < 0.05, `23:00 ${c.night.night}, noon ${c.noon.night}, 17:15 ${c.rush.night} (17:15 is after sunset in winter)`);
  const tp = await noonPage.evaluate(() => ({ mode: window.__umdDebug.player.cameraMode, cam: window.__umdDebug.camera.position.distanceTo(window.__umdDebug.player.pos), drawn: window.__umd.extra().npc.drawn }));
  check('NPCs render under the default third-person camera', tp.mode === 'tp' && tp.drawn.near + tp.drawn.far > 20, JSON.stringify(tp));
  check('NPC draw calls <= 6', Object.values(counts).every((k) => k.drawCalls <= 6), Object.values(counts).map((k) => k.drawCalls).join(','));

  // ---------------------------------------------------------------- placement
  const place = await noonPage.evaluate(() => {
    const { npc, grid } = window.__umdDebug;
    const sample = npc.sample(), ped = npc.pedGraph, veh = npc.vehGraph;
    const segD = (px, pz, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1e-9, t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)); return Math.hypot(px - ax - t * dx, pz - az - t * dz); };
    const lineD = (x, z, lines) => { let m = Infinity; for (const p of lines) for (let i = 0; i + 3 < p.length; i += 2) { if (Math.abs(p[i] - x) > 60 && Math.abs(p[i + 2] - x) > 60) continue; m = Math.min(m, segD(x, z, p[i], p[i + 1], p[i + 2], p[i + 3])); } return m; };
    let offPath = 0, worst = 0, inside = 0, link = 0;
    for (const s of sample.students) {
      if (grid.hit(s.x, s.z, 0)) inside++;
      if (s.link) { link++; continue; }
      const d = lineD(s.x, s.z, ped.lines); worst = Math.max(worst, d); if (d >= 3) offPath++;
    }
    const roads = window.__umdDebug.world.roads.filter((r) => ['primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'service'].includes(r.hw)).map((r) => r.pts);
    let carsInside = 0, offLane = 0, onCentre = 0, worstLane = 0, n = 0;
    for (const c of sample.cars) {
      if (grid.hit(c.x, c.z, 0)) carsInside++;
      if (c.lane < 0) continue; n++;
      const lane = veh.lanes[c.lane], d = lineD(c.x, c.z, roads), err = d - lane.offset;
      worstLane = Math.max(worstLane, err);
      if (err > 1.0) offLane++;
      if (lane.offset > 1 && d < 0.3 && lane.reverse >= 0) onCentre++;
    }
    return { students: sample.students.length, link, offPath, worst, inside, cars: sample.cars.length, laneCars: n, carsInside, offLane, onCentre, worstLane };
  });
  console.log('  placement', JSON.stringify(place));
  check('students stay on pedestrian edges (< 3 m from a footpath)', place.students > 50 && place.offPath === 0, `${place.offPath} off of ${place.students - place.link} (worst ${place.worst.toFixed(2)} m; ${place.link} on door links)`);
  check('no student inside a building footprint', place.inside === 0, String(place.inside));
  check('cars stay in lanes (distance to centreline <= lane offset + 1 m)', place.laneCars > 10 && place.offLane === 0, `${place.offLane} of ${place.laneCars} (worst excess ${place.worstLane.toFixed(2)} m)`);
  check('two-way traffic keeps right of the centreline', place.onCentre === 0, String(place.onCentre));
  check('no car inside a building footprint', place.carsInside === 0, String(place.carsInside));

  // ---------------------------------------------------------------- following / stopping (rush hour, densest traffic)
  const rushPage = await open(cases.rush);
  const run = await rushPage.evaluate(() => window.__umdDebug.npc.advance(20, 0.1));
  const runFast = await rushPage.evaluate(() => window.__umdDebug.npc.advance(10, 0.25));
  check('same-lane cars never overlap (gap > 2 m over a 30 s run)', run.min > 2 && runFast.min > 2 && run.pairs > 50, `min gap ${run.min.toFixed(2)} m / ${runFast.min.toFixed(2)} m over ${run.pairs + runFast.pairs} pair-samples`);
  const flow = await rushPage.evaluate(() => { const v = window.__umdDebug.npc.vehicles; return { moving: v.cars.filter((c) => c.v > 1).length, stopped: v.cars.filter((c) => c.v < 0.2).length, total: v.cars.length }; });
  check('traffic flows (most cars moving, some stopped)', flow.moving > flow.total * 0.3 && flow.stopped > 0, JSON.stringify(flow));
  await rushPage.close();

  // ---------------------------------------------------------------- determinism
  const snap = async () => { const p = await open(cases.noon); await p.waitForFunction(() => window.__umdDebug.npc.initial().students.length > 0, null, { timeout: 60000 }); const s = await p.evaluate(() => window.__umdDebug.npc.initial()); await p.close(); return JSON.stringify(s); };
  const s1 = await snap(), s2 = await snap();
  check('same URL -> same initial NPC positions', s1 === s2 && s1.length > 100, `${s1.length} / ${s2.length} chars`);
  await noonPage.close();
  }

  // ---------------------------------------------------------------- perf: medium spawn, eval viewport, NPCs vs ?npc=off
  const perf = {};
  for (const round of [0, 1, 2]) for (const [name, q] of round % 2 ? [['on', 'q=med&t=12:00&day=wed'], ['off', 'q=med&npc=off&t=12:00&day=wed']] : [['off', 'q=med&npc=off&t=12:00&day=wed'], ['on', 'q=med&t=12:00&day=wed']]) {
    const page = await open(q, { width: 1280, height: 720 });
    await page.waitForTimeout(1500);
    const fps = await page.evaluate((ms) => window.__umd.sampleFps(ms), Number(process.env.UMD_SAMPLE_MS ?? 8000)); // 8 s: ~5 fps SwiftShader needs >30 frames for a stable rate
    const st = await page.evaluate(() => ({ ...window.__umd.stats(), npc: window.__umd.extra().npc }));
    (perf[name] ??= []).push({ fps, drawCalls: st.drawCalls, triangles: st.triangles, npc: st.npc });
    console.log(`  perf ${name} #${round}`, fps.toFixed(2), 'fps', st.drawCalls, 'calls', st.triangles, 'tris', st.npc.drawn ? `npc cpu ${st.npc.cpuMs} ms ${JSON.stringify(st.npc.drawn)}` : '');
    await page.close();
  }
  const med = (a) => { const v = a.map((p) => p.fps).sort((x, y) => x - y); return v[v.length >> 1]; };
  const ratio = med(perf.on) / med(perf.off);
  check('medium spawn fps with NPCs within ~10% of ?npc=off (median of 3)', ratio >= 0.9, `${med(perf.on).toFixed(2)} vs ${med(perf.off).toFixed(2)} fps (${(ratio * 100).toFixed(0)}%)`);
  const extraCalls = perf.on[0].drawCalls - perf.off[0].drawCalls;
  check('NPCs add <= 6 draw calls at medium spawn', extraCalls <= 6, `+${extraCalls} calls, +${perf.on[0].triangles - perf.off[0].triangles} tris`);
} catch (e) {
  check('test run', false, String(e?.stack ?? e));
} finally {
  check('zero console errors', errors.length === 0, errors.slice(0, 5).join(' | '));
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}
console.log(ok ? 'NPC TEST PASS' : 'NPC TEST FAIL');
process.exit(ok ? 0 : 1);
