// Landmark teleport spots: one entry per landmark in data/landmarks/landmarks.json (all 32), each with a standing point
// outside the footprint facing it. Positions derive from the matched OSM footprint (or the landmark's approxLatLon when
// there is no match); the standing point itself is a computed convenience, not surveyed.
import type { Landmarks } from '../landmarks';
import { LANDMARKS, project } from '../landmarks/match';
import { frontEdge } from '../landmarks/extras';
import type { World, Ring } from '../world';
import type { CollisionGrid } from '../buildings';
import { NearestLine } from '../detail/layout';

export interface Spot {
  id: string; name: string; kind: string;
  /** Centre of the landmark footprint (local metres). */
  cx: number; cz: number; radius: number;
  /** Standing point + yaw (player.yaw convention: forward = (-sin yaw, -cos yaw)). */
  x: number; z: number; yaw: number;
  /** 'osm-footprint' = centre from matched OSM geometry; 'approx-latlon' = landmark dataset coordinate (no OSM match). */
  basis: 'osm-footprint' | 'approx-latlon';
  /** Distance from the standing point to the end of a wider entrance sightline. */
  entranceClearance?: number;
}

export const yawToward = (fx: number, fz: number, tx: number, tz: number) => Math.atan2(-(tx - fx), -(tz - fz));

export function buildSpots(world: World, lm: Landmarks, grid: CollisionGrid): Spot[] {
  const roads = new NearestLine();
  for (const r of world.roads) { if (r.hw === 'steps') continue; for (let i = 0; i + 3 < r.pts.length; i += 2) roads.add(r.pts[i], r.pts[i + 1], r.pts[i + 2], r.pts[i + 3]); }
  const byId = new Map<string, Ring[]>();
  const pts = new Map<string, { x: number; z: number }>();
  const stamp = lm.match.matches.find(m => m.landmark.id === 'stamp-student-union' && m.primary)?.building;
  const stampFront = stamp && frontEdge(stamp, 0, 0);
  for (const m of lm.match.matches) {
    const rings = byId.get(m.landmark.id) ?? byId.set(m.landmark.id, []).get(m.landmark.id)!;
    if (m.building) for (const p of m.building.polys) rings.push(p.outer);
    if (m.area) rings.push(m.area.poly.outer);
    if (m.point) pts.set(m.landmark.id, m.point);
  }
  return LANDMARKS.map((l): Spot => {
    const rings = byId.get(l.id) ?? [];
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9, basis: Spot['basis'] = 'osm-footprint';
    for (const r of rings) for (let i = 0; i < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); z0 = Math.min(z0, r[i + 1]); z1 = Math.max(z1, r[i + 1]); }
    if (x0 > x1) { // point match or no match
      const p = pts.get(l.id) ?? project(world, l.approxLatLon[0], l.approxLatLon[1]);
      if (!pts.has(l.id)) basis = 'approx-latlon';
      x0 = x1 = p.x; z0 = z1 = p.z;
    }
    if (l.id === 'stamp-student-union' && stampFront) {
      const { mx, mz, nx, nz, len } = stampFront;
      const distance = 42;
      const x = mx + distance * nx, z = mz + distance * nz;
      if (!grid.hit(x, z, 1.5)) return {
        id: l.id, name: l.name, kind: l.kind, cx: mx, cz: mz, radius: len / 2,
        x, z, yaw: yawToward(x, z, mx, mz), basis, entranceClearance: distance,
      };
    }
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, radius = Math.max(2, Math.hypot(x1 - x0, z1 - z0) / 2);
    let best: { x: number; z: number; score: number } | null = null;
    for (const extra of [7, 12, 20, 32, 50]) {
      const d = radius + extra;
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
        if (grid.hit(x, z, 1.5) || x < world.rect[0] + 5 || x > world.rect[2] - 5 || z < world.rect[1] + 5 || z > world.rect[3] - 5) continue;
        const n = roads.query(x, z, 30), score = (n ? n.d : 40) + extra * 0.4;
        if (!best || score < best.score) best = { x, z, score };
      }
      if (best && best.score < 25) break;
    }
    const sx = best?.x ?? cx + radius + 15, sz = best?.z ?? cz;
    return { id: l.id, name: l.name, kind: l.kind, cx, cz, radius, x: sx, z: sz, yaw: yawToward(sx, sz, cx, cz), basis };
  });
}
