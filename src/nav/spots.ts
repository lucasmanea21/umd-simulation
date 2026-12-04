// Teleport spots for the Places list: every named building group in the world, plus
// non-building landmarks (the Mall, Testudo statues, the fountain, Chapel Field).
// Standing points sit outside the footprint, preferring a mapped main entrance, then
// the nearest walkable point beside a path or road. They are a computed convenience,
// not surveyed.
import type { Landmarks } from '../landmarks';
import { LANDMARKS, project } from '../landmarks/match';
import { frontEdge } from '../landmarks/extras';
import type { World, Ring } from '../world';
import { RADIUS as PLAYER_RADIUS } from '../player';
import type { CollisionGrid } from '../buildings';
import { NearestLine } from '../detail/layout';
import {
  applyLandmarkNames, collectNamedBuildingGroups, groupOrder, inferGroup,
  aliasesFor, type PlaceGroupName,
} from './places';

export interface Spot {
  id: string; name: string; kind: string;
  aliases: string[];
  group: PlaceGroupName;
  /** Centre of the landmark / building footprint (local metres). */
  cx: number; cz: number; radius: number;
  /** Standing point + yaw (player.yaw convention: forward = (-sin yaw, -cos yaw)). */
  x: number; z: number; yaw: number;
  /** 'osm-footprint' = centre from matched OSM geometry; 'approx-latlon' = landmark dataset coordinate (no OSM match). */
  basis: 'osm-footprint' | 'approx-latlon';
  /** Distance from the standing point to the end of a wider entrance sightline. */
  entranceClearance?: number;
  /** OSM building ids covered by this place (empty for non-building landmarks). */
  osmIds: number[];
}

export const yawToward = (fx: number, fz: number, tx: number, tz: number) => Math.atan2(-(tx - fx), -(tz - fz));

function bboxOf(rings: Ring[]) {
  let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
  for (const r of rings) for (let i = 0; i < r.length; i += 2) {
    x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]);
    z0 = Math.min(z0, r[i + 1]); z1 = Math.max(z1, r[i + 1]);
  }
  return { x0, z0, x1, z1, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, radius: Math.max(2, Math.hypot(x1 - x0, z1 - z0) / 2) };
}

function inBounds(world: World, x: number, z: number) {
  const [a, b, c, d] = world.rect;
  return x >= a + 5 && x <= c - 5 && z >= b + 5 && z <= d - 5;
}

/** True if (x,z) is inside any of the rings (point in polygon, even-odd on a single ring). */
function inRings(x: number, z: number, rings: Ring[]): boolean {
  for (const r of rings) {
    let inside = false;
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const xi = r[i], zi = r[i + 1], xj = r[j], zj = r[j + 1];
      if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / ((zj - zi) || 1e-12) + xi)) inside = !inside;
    }
    if (inside) return true;
  }
  return false;
}

function walkable(world: World, grid: CollisionGrid, rings: Ring[], x: number, z: number): boolean {
  if (!inBounds(world, x, z)) return false;
  if (grid.hit(x, z, Math.max(1.5, PLAYER_RADIUS))) return false;
  if (inRings(x, z, rings)) return false;
  return true;
}

/** Prefer main, then generic, exit, service, emergency. Skip staircases. */
const ENTRANCE_RANK = [1, 0, 4, 2, 3]; // lower index = better; missing kinds are skipped

function standAtEntrance(
  world: World, grid: CollisionGrid, roads: NearestLine, rings: Ring[],
  cx: number, cz: number, radius: number,
  entrances: { x: number; z: number; angle: number; kind: number }[],
): { x: number; z: number; score: number } | null {
  const ranked = entrances
    .filter((e) => e.kind !== 5)
    .sort((a, b) => (ENTRANCE_RANK.indexOf(a.kind) === -1 ? 9 : ENTRANCE_RANK.indexOf(a.kind))
      - (ENTRANCE_RANK.indexOf(b.kind) === -1 ? 9 : ENTRANCE_RANK.indexOf(b.kind)));
  let best: { x: number; z: number; score: number } | null = null;
  const minDist = radius * 0.5;
  for (const e of ranked) {
    const a = (e.angle * Math.PI) / 180, nx = Math.cos(a), nz = Math.sin(a);
    for (const extra of [6, 8, 10, 12, 16, 20, 28, 36, 48]) {
      const x = e.x + nx * extra, z = e.z + nz * extra;
      if (!walkable(world, grid, rings, x, z)) continue;
      const dist = Math.hypot(x - cx, z - cz);
      if (dist < minDist) continue;
      const n = roads.query(x, z, 30);
      // Prefer main doors, then closeness to a path, then a modest offset.
      const rank = ENTRANCE_RANK.indexOf(e.kind);
      const score = (rank < 0 ? 9 : rank) * 40 + (n ? n.d : 40) + extra * 0.25;
      if (!best || score < best.score) best = { x, z, score };
      if (best && rank <= 0 && best.score < 30) return best;
    }
    if (best && ENTRANCE_RANK.indexOf(e.kind) <= 1) break;
  }
  return best;
}

function standAround(
  world: World, grid: CollisionGrid, roads: NearestLine, rings: Ring[],
  cx: number, cz: number, radius: number,
): { x: number; z: number } {
  const minDist = radius * 0.5;
  let best: { x: number; z: number; score: number } | null = null;
  for (const extra of [7, 12, 20, 32, 50, 70]) {
    const d = radius + extra;
    for (let k = 0; k < 32; k++) {
      const a = (k / 32) * Math.PI * 2, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      if (!walkable(world, grid, rings, x, z)) continue;
      if (Math.hypot(x - cx, z - cz) < minDist) continue;
      const n = roads.query(x, z, 30), score = (n ? n.d : 40) + extra * 0.4;
      if (!best || score < best.score) best = { x, z, score };
    }
    if (best && best.score < 25) break;
  }
  if (best) return best;
  // Last resort: walk outward from the AABB until a clear cell is found.
  for (const extra of [8, 16, 24, 36, 48, 64, 80]) {
    for (let k = 0; k < 32; k++) {
      const a = (k / 32) * Math.PI * 2, x = cx + Math.cos(a) * (radius + extra), z = cz + Math.sin(a) * (radius + extra);
      if (walkable(world, grid, rings, x, z)) return { x, z };
    }
  }
  return { x: cx + radius + 15, z: cz };
}

function stampSpot(world: World, lm: Landmarks, grid: CollisionGrid, rings: Ring[], basis: Spot['basis']): Spot | null {
  const stamp = lm.match.matches.find((m) => m.landmark.id === 'stamp-student-union' && m.primary)?.building;
  const stampFront = stamp && frontEdge(stamp, {});
  if (!stampFront) return null;
  const { mx, mz, nx, nz, len } = stampFront;
  const distance = 42;
  const x = mx + distance * nx, z = mz + distance * nz;
  if (grid.hit(x, z, 1.5) || !inBounds(world, x, z)) return null;
  const l = LANDMARKS.find((e) => e.id === 'stamp-student-union')!;
  return {
    id: l.id, name: l.name, kind: l.kind,
    aliases: aliasesFor(l.id, [l.name, ...l.aliases]),
    group: inferGroup(l.name, undefined, undefined, l.kind),
    cx: mx, cz: mz, radius: len / 2, x, z, yaw: yawToward(x, z, mx, mz), basis,
    entranceClearance: distance,
    osmIds: [...new Set((lm.match.matches.filter((m) => m.landmark.id === l.id && m.building).map((m) => m.building!.id)))],
  };
}

export function buildSpots(world: World, lm: Landmarks, grid: CollisionGrid): Spot[] {
  const roads = new NearestLine();
  for (const r of world.roads) {
    if (r.hw === 'steps') continue;
    for (let i = 0; i + 3 < r.pts.length; i += 2) roads.add(r.pts[i], r.pts[i + 1], r.pts[i + 2], r.pts[i + 3]);
  }

  const groups = collectNamedBuildingGroups(world);
  applyLandmarkNames(groups, lm.match.byBuilding);

  const entrancesByBuilding = new Map<number, { x: number; z: number; angle: number; kind: number }[]>();
  for (const e of world.detail.entrances) {
    (entrancesByBuilding.get(e.building) ?? entrancesByBuilding.set(e.building, []).get(e.building)!).push(e);
  }

  const spots: Spot[] = [];
  const seen = new Set<string>();

  const stamp = stampSpot(world, lm, grid, [], 'osm-footprint');

  for (const g of groups) {
    if (g.id === 'stamp-student-union' && stamp) {
      stamp.aliases = aliasesFor(stamp.id, [...stamp.aliases, ...g.aliases]);
      stamp.osmIds = [...new Set([...stamp.osmIds, ...g.osmIds])];
      spots.push(stamp);
      seen.add(g.id);
      continue;
    }
    const box = bboxOf(g.rings);
    const ents = g.osmIds.flatMap((id) => entrancesByBuilding.get(id) ?? []);
    const fromDoor = ents.length ? standAtEntrance(world, grid, roads, g.rings, box.cx, box.cz, box.radius, ents) : null;
    const stand = fromDoor ?? standAround(world, grid, roads, g.rings, box.cx, box.cz, box.radius);
    spots.push({
      id: g.id, name: g.name, kind: g.kind, aliases: g.aliases, group: g.group,
      cx: box.cx, cz: box.cz, radius: box.radius, x: stand.x, z: stand.z,
      yaw: yawToward(stand.x, stand.z, box.cx, box.cz), basis: 'osm-footprint',
      osmIds: g.osmIds,
    });
    seen.add(g.id);
  }

  // Non-building landmarks (Mall, Testudo, fountain, Chapel Field) and any unmatched building landmarks.
  const byId = new Map<string, Ring[]>();
  const pts = new Map<string, { x: number; z: number }>();
  for (const m of lm.match.matches) {
    const rings = byId.get(m.landmark.id) ?? byId.set(m.landmark.id, []).get(m.landmark.id)!;
    if (m.building) for (const p of m.building.polys) rings.push(p.outer);
    if (m.area) rings.push(m.area.poly.outer);
    if (m.point) pts.set(m.landmark.id, m.point);
  }
  for (const l of LANDMARKS) {
    if (seen.has(l.id)) continue;
    const rings = byId.get(l.id) ?? [];
    let box = rings.length ? bboxOf(rings) : { cx: 0, cz: 0, radius: 2, x0: 1, z0: 1, x1: 0, z1: 0 };
    let basis: Spot['basis'] = 'osm-footprint';
    if (!rings.length || box.x0 > box.x1) {
      const p = pts.get(l.id) ?? project(world, l.approxLatLon[0], l.approxLatLon[1]);
      if (!pts.has(l.id) && !rings.length) basis = 'approx-latlon';
      box = { cx: p.x, cz: p.z, radius: Math.max(box.radius, 2), x0: p.x, z0: p.z, x1: p.x, z1: p.z };
    }
    const stand = standAround(world, grid, roads, rings, box.cx, box.cz, box.radius);
    spots.push({
      id: l.id, name: l.name, kind: l.kind,
      aliases: aliasesFor(l.id, [l.name, ...l.aliases]),
      group: inferGroup(l.name, undefined, undefined, l.kind),
      cx: box.cx, cz: box.cz, radius: box.radius, x: stand.x, z: stand.z,
      yaw: yawToward(stand.x, stand.z, box.cx, box.cz), basis,
      osmIds: [],
    });
    seen.add(l.id);
  }

  spots.sort((a, b) => groupOrder(a.group) - groupOrder(b.group)
    || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  return spots;
}

/** Named world buildings (with a footprint) that no spot covers. Should be empty. */
export function uncoveredNamedBuildings(world: World, spots: Spot[]): { id: number; name: string }[] {
  const covered = new Set<number>();
  for (const s of spots) for (const id of s.osmIds) covered.add(id);
  const out: { id: number; name: string }[] = [];
  const seenName = new Set<string>();
  for (const b of world.buildings) {
    if (!b.name || !b.polys.length) continue;
    if (covered.has(b.id)) continue;
    const k = b.name.toLowerCase();
    if (seenName.has(k)) continue;
    seenName.add(k);
    out.push({ id: b.id, name: b.name });
  }
  return out;
}
