// Tree placement + provenance check (headless Chrome, no screenshots). smoke.mjs imports checkTrees(page); standalone: node scripts/trees-test.mjs
// Independent geometry (not the masks the generator used): every tree must be outside every building footprint (1.5 m clearance), farther than
// half a road/path width from any road/path centre line, and outside pitch / track / court / playground / parking / water polygons and stream corridors.
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export async function checkTrees(page) {
  return page.evaluate(() => {
    const d = window.__umdDebug, { world } = d, recs = d.trees.records;
    const pip = (x, z, r) => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if ((r[i + 1] > z) !== (r[j + 1] > z) && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; return c; };
    const inPoly = (x, z, p) => pip(x, z, p.outer) && !p.holes.some((h) => pip(x, z, h));
    // road segment grid
    const G = 16, grid = new Map(), K = (a, b) => a * 100000 + b;
    const addSeg = (ax, az, bx, bz, hw) => { const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 8)); const seen = new Set(); for (let i = 0; i <= n; i++) { const x = ax + (bx - ax) * i / n, z = az + (bz - az) * i / n, k = K(Math.floor(x / G) + 1000, Math.floor(z / G) + 1000); if (!seen.has(k)) { seen.add(k); (grid.get(k) ?? grid.set(k, []).get(k)).push([ax, az, bx, bz, hw]); } } };
    for (const r of world.roads) for (let i = 0; i + 3 < r.pts.length; i += 2) addSeg(r.pts[i], r.pts[i + 1], r.pts[i + 2], r.pts[i + 3], r.w / 2);
    const roadDist = (x, z) => { let m = 1e9; const gx = Math.floor(x / G) + 1000, gz = Math.floor(z / G) + 1000; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [ax, az, bx, bz, hw] of grid.get(K(gx + i, gz + j)) ?? []) { const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1e-9, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)); m = Math.min(m, Math.hypot(x - ax - t * dx, z - az - t * dz) - hw); } return m; };
    const bgrid = new Map(); world.buildings.forEach((b) => { if (b.hidden) return; for (const p of b.polys) { let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (let i = 0; i < p.outer.length; i += 2) { x0 = Math.min(x0, p.outer[i]); x1 = Math.max(x1, p.outer[i]); z0 = Math.min(z0, p.outer[i + 1]); z1 = Math.max(z1, p.outer[i + 1]); } for (let gx = Math.floor((x0 - 2) / 32); gx <= Math.floor((x1 + 2) / 32); gx++) for (let gz = Math.floor((z0 - 2) / 32); gz <= Math.floor((z1 + 2) / 32); gz++) (bgrid.get(K(gx + 1000, gz + 1000)) ?? bgrid.set(K(gx + 1000, gz + 1000), []).get(K(gx + 1000, gz + 1000))).push(p); } });
    const nearBuilding = (x, z, r) => { for (const p of bgrid.get(K(Math.floor(x / 32) + 1000, Math.floor(z / 32) + 1000)) ?? []) { if (inPoly(x, z, p)) return true; for (const ring of [p.outer, ...p.holes]) for (let i = 0; i < ring.length; i += 2) { const j = (i + 2) % ring.length, dx = ring[j] - ring[i], dz = ring[j + 1] - ring[i + 1], l2 = dx * dx + dz * dz || 1e-9, t = Math.max(0, Math.min(1, ((x - ring[i]) * dx + (z - ring[i + 1]) * dz) / l2)); if (Math.hypot(x - ring[i] - t * dx, z - ring[i + 1] - t * dz) < r) return true; } } return false; };
    const bad = world.areas.filter((a) => /^(pitch|track|court|playground|parking|water|pool)$/.test(a.kind));
    const sgrid = new Map(); bad.forEach((a) => { let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (let i = 0; i < a.poly.outer.length; i += 2) { x0 = Math.min(x0, a.poly.outer[i]); x1 = Math.max(x1, a.poly.outer[i]); z0 = Math.min(z0, a.poly.outer[i + 1]); z1 = Math.max(z1, a.poly.outer[i + 1]); } for (let gx = Math.floor(x0 / 32); gx <= Math.floor(x1 / 32); gx++) for (let gz = Math.floor(z0 / 32); gz <= Math.floor(z1 / 32); gz++) (sgrid.get(K(gx + 1000, gz + 1000)) ?? sgrid.set(K(gx + 1000, gz + 1000), []).get(K(gx + 1000, gz + 1000))).push(a); });
    const inBadArea = (x, z) => (sgrid.get(K(Math.floor(x / 32) + 1000, Math.floor(z / 32) + 1000)) ?? []).find((a) => inPoly(x, z, a.poly));
    const streams = []; for (const w of world.waterways) for (let i = 0; i + 3 < w.pts.length; i += 2) streams.push([w.pts[i], w.pts[i + 1], w.pts[i + 2], w.pts[i + 3], w.w / 2]);
    const onStream = (x, z) => streams.some(([ax, az, bx, bz, hw]) => { if (Math.abs(x - ax) > 60 && Math.abs(x - bx) > 60) return false; const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1e-9, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)); return Math.hypot(x - ax - t * dx, z - az - t * dz) < hw + 0.5; });
    const fails = { road: 0, building: 0, water: 0, surface: 0, outside: 0, standingPoint: 0, stampEntrance: 0 }, prov = { osm: 0, inferred: 0, procedural: 0 }, names = ['osm', 'inferred', 'procedural'];
    const stamp = d.nav.spot('stamp-student-union');
    if (!stamp?.entranceClearance) fails.stampEntrance++;
    const [rx0, rz0, rx1, rz1] = world.rect;
    for (const t of recs) {
      prov[names[t.prov]]++;
      if (Math.hypot(t.x, t.z) < 6 || d.nav.spots.some(s => Math.hypot(s.x - t.x, s.z - t.z) < 6)) fails.standingPoint++;
      if (t.x < rx0 || t.x > rx1 || t.z < rz0 || t.z > rz1 ||
          (world.campus && !world.campus.buffered.some(p => inPoly(t.x, t.z, p)))) fails.outside++;
      if (t.prov === 0) { if (nearBuilding(t.x, t.z, 0) ) fails.building++; continue; }     // surveyed trees are only checked against building interiors
      if (stamp?.entranceClearance) {
        const x = t.x - stamp.x, z = t.z - stamp.z;
        const along = -x * Math.sin(stamp.yaw) - z * Math.cos(stamp.yaw);
        const across = Math.abs(x * Math.cos(stamp.yaw) - z * Math.sin(stamp.yaw));
        if (along >= 0 && along <= stamp.entranceClearance && across <= stamp.radius) fails.stampEntrance++;
      }
      if (roadDist(t.x, t.z) < 0.5) fails.road++;
      if (nearBuilding(t.x, t.z, 1.5)) fails.building++;
      const a = inBadArea(t.x, t.z); if (a) fails.surface++;
      if (onStream(t.x, t.z)) fails.water++;
    }
    return { total: recs.length, prov, fails, failTotal: Object.values(fails).reduce((a, b) => a + b, 0), stats: d.trees.stats() };
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const CHROME = [process.env.CHROME, '/usr/bin/google-chrome', '/usr/local/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && existsSync(p));
  const server = await preview({ root: ROOT, configFile: join(ROOT, 'vite.config.ts'), preview: { port: 5295, strictPort: false }, logLevel: 'warn' });
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
    await page.goto(`${server.resolvedUrls.local[0]}?mp=off`);
    await page.waitForFunction(() => window.__umd?.ready === true, null, { timeout: 120000 });
    const r = await checkTrees(page); console.log(JSON.stringify(r, null, 1));
    process.exitCode = r.failTotal === 0 && r.prov.osm > 0 && r.prov.procedural > 6000 ? 0 : 1;
  } finally { await browser.close(); await new Promise((r) => server.httpServer.close(r)); }
}
