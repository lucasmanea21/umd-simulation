// Campus-wide terrain / draping audit (headless Chrome, no screenshots).
//   npm run build && node scripts/terrain-test.mjs        standalone; smoke.mjs imports checkTerrain(page)
// Reports: max terrain slope, slope spikes (cell-to-cell steps over 45 degrees, nodes more than 3 m off their neighbours' mean),
// road/path/area overlay points (vertices, edge midpoints, centroids) floating > 0.3 m above or buried > 0.3 m below the terrain
// heightfield (bridges excluded), and seam gaps between adjacent terrain tile meshes.
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const LIMITS = { maxSlope: 1.0 + 1e-3, spikes: 0, floating: 0, buried: 0, seamGaps: 0 };

export async function checkTerrain(page) {
  return page.evaluate(() => {
    const d = window.__umdDebug, { hf, world, scene } = d;
    const { nx, nz, res, h } = hf;
    // --- heightfield: slopes and spikes
    let maxSlope = 0, steep45 = 0, steep35 = 0, spikes = 0, where = null, bad = 0;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const v = h[j * nx + i]; if (!Number.isFinite(v)) bad++;
      for (const [di, dj] of [[1, 0], [0, 1]]) {
        if (i + di >= nx || j + dj >= nz) continue;
        const s = Math.abs(h[(j + dj) * nx + i + di] - v) / res;
        if (s > maxSlope) { maxSlope = s; where = [hf.x0 + i * res, hf.z0 + j * res]; }
        if (s > 1.0 + 1e-3) steep45++; else if (s > 0.7) steep35++;
      }
      if (i > 0 && j > 0 && i < nx - 1 && j < nz - 1) {
        const m = (h[j * nx + i - 1] + h[j * nx + i + 1] + h[(j - 1) * nx + i] + h[(j + 1) * nx + i]) / 4;
        if (Math.abs(v - m) > 3) spikes++;
      }
    }
    // --- overlay draping against the same heightfield the terrain mesh uses
    const bridges = world.roads.filter((r) => r.bridge);
    const nearBridge = (x, z) => bridges.some((r) => { for (let i = 0; i + 1 < r.pts.length; i += 2) if (Math.abs(r.pts[i] - x) < 14 && Math.abs(r.pts[i + 1] - z) < 14) return true; return false; });
    let pts = 0, floating = 0, buried = 0, worstUp = 0, worstDown = 0, skipped = 0;
    const test = (x, y, z) => { const dv = y - hf.heightAt(x, z); pts++; if (dv > 0.3) { if (nearBridge(x, z)) { skipped++; return; } floating++; worstUp = Math.max(worstUp, dv); } else if (dv < -0.3) { if (nearBridge(x, z)) { skipped++; return; } buried++; worstDown = Math.min(worstDown, dv); } };
    scene.traverse((o) => {
      if (o.name !== 'ground overlay' || !o.geometry) return;
      const p = o.geometry.attributes.position;
      for (let t = 0; t + 2 < p.count; t += 3) {
        const X = [0, 1, 2].map((k) => p.getX(t + k)), Y = [0, 1, 2].map((k) => p.getY(t + k)), Z = [0, 1, 2].map((k) => p.getZ(t + k));
        for (let k = 0; k < 3; k++) { test(X[k], Y[k], Z[k]); const k2 = (k + 1) % 3; test((X[k] + X[k2]) / 2, (Y[k] + Y[k2]) / 2, (Z[k] + Z[k2]) / 2); }
        test((X[0] + X[1] + X[2]) / 3, (Y[0] + Y[1] + Y[2]) / 3, (Z[0] + Z[1] + Z[2]) / 3);
      }
    });
    // --- terrain tile meshes: vertices vs heightfield (skirts excluded) and gaps along shared borders
    const tiles = scene.children.filter((m) => m.name === 'terrain' && m.visible);
    let tileVerts = 0, tileOff = 0;
    const borders = [];
    for (const m of tiles) {
      const p = m.geometry.attributes.position; m.geometry.computeBoundingBox(); const bb = m.geometry.boundingBox;
      const edge = { minx: [], maxx: [], minz: [], maxz: [] };
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i), g = hf.heightAt(x, z);
        if (y < g - 0.3) continue; // skirt
        tileVerts++; if (Math.abs(y - g) > 0.05) tileOff++;
        if (Math.abs(x - bb.min.x) < 0.01) edge.minx.push([z, y]); if (Math.abs(x - bb.max.x) < 0.01) edge.maxx.push([z, y]);
        if (Math.abs(z - bb.min.z) < 0.01) edge.minz.push([x, y]); if (Math.abs(z - bb.max.z) < 0.01) edge.maxz.push([x, y]);
      }
      const stride = Math.round((p.getX(1) - p.getX(0)) / res), skirts = (() => { for (let i = 0; i < p.count; i++) if (p.getY(i) < hf.heightAt(p.getX(i), p.getZ(i)) - 0.3) return true; return false; })();
      borders.push({ bb, edge, stride, skirts });
    }
    const lerp = (list, t) => { const s = [...list].sort((a, b) => a[0] - b[0]); if (!s.length || t < s[0][0] - 1e-6 || t > s[s.length - 1][0] + 1e-6) return null; for (let i = 0; i + 1 < s.length; i++) if (t >= s[i][0] - 1e-6 && t <= s[i + 1][0] + 1e-6) { const k = (t - s[i][0]) / Math.max(1e-9, s[i + 1][0] - s[i][0]); return s[i][1] + (s[i + 1][1] - s[i][1]) * k; } return null; };
    let seamPairs = 0, seamGaps = 0, seamWorst = 0, lodGapsUnderSkirt = 0;
    const noSkirt = borders.filter((b) => !b.skirts).length;
    for (const a of borders) for (const b of borders) {
      if (a === b) continue;
      for (const [ka, kb, axis] of [['maxx', 'minx', 'x'], ['maxz', 'minz', 'z']]) {
        const pa = axis === 'x' ? a.bb.max.x : a.bb.max.z, pb = axis === 'x' ? b.bb.min.x : b.bb.min.z; if (Math.abs(pa - pb) > 0.01) continue;
        const overlap = axis === 'x' ? !(a.bb.max.z <= b.bb.min.z || b.bb.max.z <= a.bb.min.z) : !(a.bb.max.x <= b.bb.min.x || b.bb.max.x <= a.bb.min.x);
        if (!overlap) continue; seamPairs++;
        for (const [t, y] of a.edge[ka]) { const yb = lerp(b.edge[kb], t); if (yb == null) continue; const gap = Math.abs(yb - y); seamWorst = Math.max(seamWorst, gap); if (gap > 0.3) { if (a.stride === b.stride || !a.skirts || !b.skirts) seamGaps++; else lodGapsUnderSkirt++; } }
      }
    }
    return { maxSlope: +maxSlope.toFixed(3), maxSlopeAt: where, slopeEdgesOver45deg: steep45, slopeEdges35to45deg: steep35, spikes, nonFinite: bad,
      overlayPoints: pts, floating, buried, worstFloatM: +worstUp.toFixed(2), worstBuriedM: +worstDown.toFixed(2), skippedNearBridges: skipped,
      terrainTilesChecked: tiles.length, tileVerts, tileVertsOffHeightfield: tileOff, seamPairs, seamGaps: seamGaps + noSkirt, lodGapsClosedBySkirts: lodGapsUnderSkirt, seamWorstM: +seamWorst.toFixed(2) };
  });
}

export function terrainFailures(r) {
  const f = [];
  if (r.maxSlope > LIMITS.maxSlope) f.push(`max slope ${r.maxSlope}`);
  if (r.spikes > LIMITS.spikes) f.push(`${r.spikes} spikes`);
  if (r.nonFinite) f.push(`${r.nonFinite} non-finite heights`);
  if (r.floating > LIMITS.floating) f.push(`${r.floating} overlay points float > 0.3 m`);
  if (r.buried > LIMITS.buried) f.push(`${r.buried} overlay points buried > 0.3 m`);
  if (r.seamGaps > LIMITS.seamGaps) f.push(`${r.seamGaps} seam gaps`);
  return f;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const CHROME = [process.env.CHROME, '/usr/bin/google-chrome', '/usr/local/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && existsSync(p));
  const server = await preview({ root: ROOT, configFile: join(ROOT, 'vite.config.ts'), preview: { port: 5296, strictPort: false }, logLevel: 'warn' });
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
    await page.goto(`${server.resolvedUrls.local[0]}?mp=off&quality=high`);
    await page.waitForFunction(() => window.__umd?.ready === true, null, { timeout: 120000 });
    await page.waitForTimeout(1500);
    const r = await checkTerrain(page); console.log(JSON.stringify(r, null, 1));
    const f = terrainFailures(r); console.log(f.length ? 'FAIL ' + f.join('; ') : 'PASS');
    process.exitCode = f.length ? 1 : 0;
  } finally { await browser.close(); await new Promise((r) => server.httpServer.close(r)); }
}
