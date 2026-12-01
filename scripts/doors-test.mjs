// Geometric door check (headless Chrome, no screenshots). Runs over every door the app draws:
// shader doors (`bld.doors`) and any door-marker panels (`detail.doorMarkers`).
//   npm run build && node scripts/doors-test.mjs        standalone
//   smoke.mjs imports checkDoors(page) and runs it against its own page.
// A door record: { src, bi (building idx), x, z (centre of the door foot on the wall), nx, nz (outward normal), w, h,
//                  y0 (absolute y of the door bottom), bayW? (shader doors: width of the window bay it sits in), wallTop? }
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export async function checkDoors(page) {
  return page.evaluate(() => {
    const d = window.__umdDebug, { world, hf } = d;
    const doors = [...(d.bld.doors ?? []), ...(d.detail.doorMarkers ?? [])];
    const pip = (x, z, r) => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) { if ((r[i + 1] > z) !== (r[j + 1] > z) && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; } return c; };
    const inBuilding = (b, x, z) => b.polys.some((p) => pip(x, z, p.outer) && !p.holes.some((h) => pip(x, z, h)));
    const fails = { ground: 0, edge: 0, outward: 0, overlap: 0, size: 0, window: 0, roof: 0, protrusion: 0, portico: 0 };
    // world-space boxes of porticos / kit facades / photo-matched attachments: no door may sit inside (or among the columns of) one
    const boxes = [];
    d.lm.root.traverse((o) => { if (!o.geometry || !(o.userData.bid != null || /^extra:/.test(o.name) || o.parent?.userData?.bid != null)) return; o.updateWorldMatrix(true, false); o.geometry.computeBoundingBox(); const g = o.geometry.boundingBox, e = o.matrixWorld.elements; let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9, y0 = 1e9, y1 = -1e9; for (const x of [g.min.x, g.max.x]) for (const y of [g.min.y, g.max.y]) for (const z of [g.min.z, g.max.z]) { const wx = e[0] * x + e[4] * y + e[8] * z + e[12], wy = e[1] * x + e[5] * y + e[9] * z + e[13], wz = e[2] * x + e[6] * y + e[10] * z + e[14]; x0 = Math.min(x0, wx); x1 = Math.max(x1, wx); z0 = Math.min(z0, wz); z1 = Math.max(z1, wz); y0 = Math.min(y0, wy); y1 = Math.max(y1, wy); } boxes.push({ x0, x1, y0, y1, z0, z1, bid: o.userData.bid ?? o.parent?.userData?.bid, extra: /^extra:/.test(o.name) }); });
    const bySrc = {}; const detail = [];
    const bad = new Set();
    const failBySrc = {};
    const fail = (i, k) => { fails[k]++; const f = (failBySrc[doors[i].src] ??= {}); f[k] = (f[k] ?? 0) + 1; bad.add(i); if (detail.length < 12) detail.push(`${doors[i].src}#${i} b${doors[i].bi} ${k} @${doors[i].x.toFixed(1)},${doors[i].z.toFixed(1)}`); };
    const edgeOf = [];
    doors.forEach((dr, i) => {
      bySrc[dr.src] = (bySrc[dr.src] ?? 0) + 1;
      const b = world.buildings[dr.bi];
      // size
      if (!(dr.w >= 1.0 - 1e-6 && dr.w <= 2.4 + 1e-6 && dr.h >= 2.2 - 1e-6 && dr.h <= 3.0 + 1e-6)) fail(i, 'size');
      // ground: the door foot sits on the terrain at the wall
      if (Math.abs(dr.y0 - hf.heightAt(dr.x, dr.z)) > 0.15) fail(i, 'ground');
      // nearest footprint edge
      let best = null;
      for (const p of b.polys) for (const r of [p.outer, ...p.holes]) for (let k = 0; k < r.length; k += 2) {
        const j = (k + 2) % r.length, ax = r[k], az = r[k + 1], bx = r[j], bz = r[j + 1], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz; if (l2 < 1e-6) continue;
        const t = Math.max(0, Math.min(1, ((dr.x - ax) * dx + (dr.z - az) * dz) / l2)), dist = Math.hypot(dr.x - (ax + t * dx), dr.z - (az + t * dz));
        if (!best || dist < best.dist) best = { dist, ax, az, dx, dz, l: Math.sqrt(l2), t, key: `${dr.bi}|${ax.toFixed(2)},${az.toFixed(2)}` };
      }
      edgeOf[i] = best;
      let onEdge = !!best && best.dist <= 0.06;
      if (onEdge) { const u = best.t * best.l; onEdge = u - dr.w / 2 >= -0.06 && u + dr.w / 2 <= best.l + 0.06; }   // whole door width lies on one edge
      if (!onEdge) fail(i, 'edge');
      // outward: normal is perpendicular to the edge, a point just outside is outside the footprint, just inside is inside it
      if (best) {
        const nlen = best.l, enx = best.dz / nlen, enz = -best.dx / nlen, dot = dr.nx * enx + dr.nz * enz;
        if (Math.abs(Math.abs(dot) - 1) > 0.02 || inBuilding(b, dr.x + dr.nx * 0.3, dr.z + dr.nz * 0.3) || !inBuilding(b, dr.x - dr.nx * 0.3, dr.z - dr.nz * 0.3)) fail(i, 'outward');
      }
      if ((dr.protrusion ?? 0) > 0.05 + 1e-6) fail(i, 'protrusion');
      // door volume (width x height x 0.4 m in front of the wall) against portico / kit volumes
      { const tx = -dr.nz, tz = dr.nx, ex = Math.abs(tx) * dr.w / 2 + Math.abs(dr.nx) * 0.4, ez = Math.abs(tz) * dr.w / 2 + Math.abs(dr.nz) * 0.4;
        const hit = boxes.some((q) => q.bid !== dr.bi ? false : (dr.x + ex > q.x0 && dr.x - ex < q.x1 && dr.z + ez > q.z0 && dr.z - ez < q.z1 && dr.y0 + dr.h > q.y0 && dr.y0 < q.y1));
        if (hit) fail(i, 'portico'); }
      if (dr.bayW != null && dr.w > dr.bayW - 0.35) fail(i, 'window');     // keeps clear of the neighbouring window bays
      if (dr.wallTop != null && dr.y0 + dr.h > dr.wallTop - 0.3) fail(i, 'roof');
    });
    // overlap: any two doors whose foot rectangles intersect (same wall, different system or same system)
    const cell = new Map();
    doors.forEach((dr, i) => { const k = `${Math.floor(dr.x / 6)},${Math.floor(dr.z / 6)}`; (cell.get(k) ?? cell.set(k, []).get(k)).push(i); });
    const overl = new Set();
    for (const [k, ids] of cell) { const [cx, cz] = k.split(',').map(Number);
      for (const a of ids) for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) for (const b of cell.get(`${cx + ox},${cz + oz}`) ?? []) {
        if (b <= a) continue; const A = doors[a], B = doors[b]; const tx = -A.nz, tz = A.nx;
        const du = Math.abs((B.x - A.x) * tx + (B.z - A.z) * tz), dv = Math.abs((B.x - A.x) * A.nx + (B.z - A.z) * A.nz);
        if (A.bi === B.bi && dv < 0.4 && du < (A.w + B.w) / 2 && Math.abs(A.nx * B.nx + A.nz * B.nz) > 0.9 && Math.abs(A.y0 - B.y0) < A.h) { overl.add(a * 1e6 + b); } } }
    for (const key of overl) { fails.overlap++; const a = Math.floor(key / 1e6), b = key % 1e6; bad.add(a); bad.add(b); for (const q of [a, b]) { const f = (failBySrc[doors[q].src] ??= {}); f.overlap = (f.overlap ?? 0) + 1; } if (detail.length < 12) detail.push(`overlap ${doors[a].src}#${a} / ${doors[b].src}#${b} b${doors[a].bi}`); }
    const perWall = new Map(); doors.forEach((dr, i) => { if (dr.src === 'shader' && edgeOf[i]) perWall.set(edgeOf[i].key, (perWall.get(edgeOf[i].key) ?? 0) + 1); });
    return { total: doors.length, bySrc, passed: doors.length - bad.size, failedDoors: bad.size, fails, failBySrc, detail, wallsWithMultipleShaderDoors: [...perWall.values()].filter((n) => n > 1).length };
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const CHROME = [process.env.CHROME, '/usr/bin/google-chrome', '/usr/local/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && existsSync(p));
  const server = await preview({ root: ROOT, configFile: join(ROOT, 'vite.config.ts'), preview: { port: 5297, strictPort: false }, logLevel: 'warn' });
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
    await page.goto(`${server.resolvedUrls.local[0]}?mp=off`);
    await page.waitForFunction(() => window.__umd?.ready === true, null, { timeout: 120000 });
    const r = await checkDoors(page);
    console.log(JSON.stringify(r, null, 1));
    process.exitCode = r.failedDoors === 0 && r.total > 100 ? 0 : 1;
  } finally { await browser.close(); await new Promise((r) => server.httpServer.close(r)); }
}
