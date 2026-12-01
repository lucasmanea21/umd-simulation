// Global terrain + draping audit on the world data (no browser needed). Used by pipeline/validate.mjs, scripts/terrain-test.mjs and smoke.
// Limits (a failure of any of them fails the pipeline / smoke):
//   - slope between neighbouring 5 m samples <= 1.0 (45 degrees), except the listed embankment/retaining-wall cells (EXCEPTIONS, currently none)
//   - |cell - median of its 8 neighbours| <= 3 m (spike)
//   - draped grade of road/path segments over their 2.5 m resampled steps: at most 1 % of segments above 15 %, and none above 45 %
//     except the listed ROAD_EXCEPTIONS; highway=steps and bridges are exempt (counted separately)
import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';

export const LIMITS = { slope: 1.0 + 1e-3, spike: 3, grade: 0.15, hardGrade: 0.45, softFraction: 0.01 };
// Ways whose short sections are really steeper than 45 % next to buildings (unmapped steps / ramps beside retaining walls), checked by eye against the lidar relief.
export const ROAD_EXCEPTIONS = new Map([[698420422, 'footway beside Union Lane Garage: ramp/steps not tagged'], [23222954, 'footway: short unmapped stair run']]);
export const EXCEPTIONS = []; // [x, z, radius] spots where a steeper step is real (none needed after the DEM fix)

export function loadWorld(file) { return JSON.parse(gunzipSync(readFileSync(file)).toString()); }

export function heightfield(world) {
  const t = world.terrain, H = new Float32Array(t.nx * t.nz); let a = 0;
  for (let i = 0; i < H.length; i++) { a += t.h[i]; H[i] = a / 10; }
  const at = (i, j) => H[Math.max(0, Math.min(t.nz - 1, j)) * t.nx + Math.max(0, Math.min(t.nx - 1, i))];
  const heightAt = (x, z) => { // same triangulation as src/heightfield.ts
    const u = (x - t.x0) / t.res, v = (z - t.z0) / t.res, i = Math.max(0, Math.min(t.nx - 2, Math.floor(u))), j = Math.max(0, Math.min(t.nz - 2, Math.floor(v)));
    const fu = Math.max(0, Math.min(1, u - i)), fv = Math.max(0, Math.min(1, v - j)), A = at(i, j), B = at(i + 1, j), C = at(i, j + 1), D = at(i + 1, j + 1);
    return fu + fv <= 1 ? A + (B - A) * fu + (C - A) * fv : D + (C - D) * (1 - fu) + (B - D) * (1 - fv);
  };
  return { t, H, at, heightAt };
}

export function auditTerrain(world) {
  const { t, H, heightAt } = heightfield(world), { nx, nz, res } = t;
  const exempt = (x, z) => EXCEPTIONS.some(([ex, ez, r]) => Math.hypot(x - ex, z - ez) <= r);
  let maxSlope = 0, at = null, over = 0, steep35 = 0, maxStep = 0, nonFinite = 0, maxSpike = 0, spikes = 0, minH = Infinity, maxH = -Infinity;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const v = H[j * nx + i]; if (!Number.isFinite(v)) { nonFinite++; continue; }
    minH = Math.min(minH, v); maxH = Math.max(maxH, v);
    const x = t.x0 + i * res, z = t.z0 + j * res;
    for (const [di, dj] of [[1, 0], [0, 1]]) {
      if (i + di >= nx || j + dj >= nz) continue;
      const d = Math.abs(H[(j + dj) * nx + i + di] - v), s = d / res;
      if (s > maxSlope) { maxSlope = s; at = [x, z]; } maxStep = Math.max(maxStep, d);
      if (s > LIMITS.slope && !exempt(x, z)) over++; else if (s > 0.7) steep35++;
    }
    if (i > 0 && j > 0 && i < nx - 1 && j < nz - 1) {
      const nb = []; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) if (di || dj) nb.push(H[(j + dj) * nx + i + di]);
      nb.sort((a, b) => a - b); const dv = Math.abs(v - (nb[3] + nb[4]) / 2); maxSpike = Math.max(maxSpike, dv); if (dv > LIMITS.spike && !exempt(x, z)) spikes++;
    }
  }
  // draped grade of every road / path segment (2.5 m steps, heights from the same heightfield the mesh uses)
  let segs = 0, overGrade = 0, hard = 0, hardExempt = 0, stepsExempt = 0, bridgesExempt = 0, maxGrade = 0; const worst = [];
  for (const r of world.roads) {
    const exemptKind = r.hw === 'steps' ? 'steps' : r.bridge ? 'bridge' : null;
    let ax = 0, az = 0; const P = [];
    for (let i = 0; i + 1 < r.pts.length; i += 2) { ax += r.pts[i]; az += r.pts[i + 1]; P.push([ax / 10, az / 10]); }
    for (let i = 0; i + 1 < P.length; i++) {
      const [x0, z0] = P[i], [x1, z1] = P[i + 1], len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(len / 2.5));
      for (let k = 0; k < n; k++) {
        const xa = x0 + (x1 - x0) * k / n, za = z0 + (z1 - z0) * k / n, xb = x0 + (x1 - x0) * (k + 1) / n, zb = z0 + (z1 - z0) * (k + 1) / n, l = len / n;
        if (l < 0.5) continue; segs++;
        const g = Math.abs(heightAt(xb, zb) - heightAt(xa, za)) / l;
        if (exemptKind) { if (g > LIMITS.grade) exemptKind === 'steps' ? stepsExempt++ : bridgesExempt++; continue; }
        maxGrade = Math.max(maxGrade, g);
        if (g > LIMITS.hardGrade) { if (ROAD_EXCEPTIONS.has(r.id)) hardExempt++; else { hard++; if (worst.length < 8) worst.push({ id: r.id, hw: r.hw, x: Math.round(xa), z: Math.round(za), grade: +g.toFixed(2) }); } }
        if (g > LIMITS.grade) { overGrade++; if (worst.length < 8) worst.push({ id: r.id, hw: r.hw, x: Math.round(xa), z: Math.round(za), grade: +g.toFixed(2) }); }
      }
    }
  }
  return {
    cells: nx * nz, minElevRel: +minH.toFixed(1), maxElevRel: +maxH.toFixed(1), maxSlope: +maxSlope.toFixed(3), maxSlopeAt: at, maxStepM: +maxStep.toFixed(1),
    cellsOverSlopeLimit: over, edges35to45deg: steep35, maxNeighbourMedianDeltaM: +maxSpike.toFixed(2), spikes, nonFinite,
    roadSegments: segs, segmentsOver15pct: overGrade, segmentsOver45pct: hard, segmentsOver45pctListedExceptions: hardExempt, maxPathRoadGrade: +maxGrade.toFixed(3), stepsOver15pctExempt: stepsExempt, bridgesOver15pctExempt: bridgesExempt, worstSegments: worst,
  };
}
export function auditFailures(r) {
  const f = [];
  if (r.cellsOverSlopeLimit) f.push(`${r.cellsOverSlopeLimit} terrain edges steeper than 45 deg (max ${r.maxSlope} at ${r.maxSlopeAt})`);
  if (r.spikes) f.push(`${r.spikes} terrain spikes > ${LIMITS.spike} m from the neighbour median (max ${r.maxNeighbourMedianDeltaM} m)`);
  if (r.nonFinite) f.push(`${r.nonFinite} non-finite heights`);
  if (r.segmentsOver45pct) f.push(`${r.segmentsOver45pct} road/path segments steeper than 45 % (max ${r.maxPathRoadGrade})`);
  if (r.segmentsOver15pct > LIMITS.softFraction * r.roadSegments) f.push(`${r.segmentsOver15pct} of ${r.roadSegments} road/path segments steeper than 15 % (> ${LIMITS.softFraction * 100} %)`);
  return f;
}
