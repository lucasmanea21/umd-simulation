// Trees with provenance. 'osm' = surveyed OSM natural=tree nodes; 'inferred' = placed along an OSM natural=tree_row way; 'procedural' = generated here
// (woods/forest/scrub at forest density with clearings, light sprinkling on lawns/parks/golf, roadside street trees). Procedural trees are NOT surveyed.
// Rendering: one InstancedMesh per species and LOD (6 x 2 = 12 draw calls at most); the instance buffers are refilled from per-tile lists only when the
// camera has moved/turned enough, with distance LOD (full crown near, 20-triangle crown beyond) and per-tile distance culling.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { World } from './world';
import { Heightfield } from './heightfield';
import { CollisionGrid } from './buildings';
import { mulberry32, pip } from './geo';
import { roadMask, waterMask } from './masks';
import { NearestLine } from './detail/layout';
import { distanceToChunkSquared, withinDistance, type Quality } from './perf/quality';

// Species. Each is one merged geometry (trunk + blobs), unit height 1 and crown radius ≈0.5, scaled per instance.
export const SPECIES = ['white oak', 'red maple', 'willow oak', 'southern magnolia', 'loblolly pine', 'weeping willow'] as const;
const CROWN = [0x4b7b37, 0x5f9a3c, 0x78a448, 0x2d5a36, 0x2b5a3b, 0x88aa54];
const FAR = { crown: [0.4, 0.4, 0.3, 0.36, 0.3, 0.4], tall: [0.9, 1.0, 1.35, 0.9, 1.5, 0.8] };

/** Deterministic vertex wobble so low-poly blobs read as foliage clumps (same offset for duplicated vertices). */
function wobble(g: THREE.BufferGeometry, amt: number, seed: number) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = Math.sin(x * 91.7 + y * 47.3 + z * 63.1 + seed) * 43758.5453, r = k - Math.floor(k);
    const f = 1 + (r - 0.5) * amt; p.setXYZ(i, x * f, y * (1 + (r - 0.5) * amt * 0.5), z * f);
  }
  return g;
}
function paint(g: THREE.BufferGeometry, hex: number, shade: [number, number], y0: number, y1: number) {
  const ng = g.index ? g.toNonIndexed() : g; const c = new THREE.Color(hex), p = ng.attributes.position, n = p.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const t = Math.max(0, Math.min(1, (p.getY(i) - y0) / (y1 - y0))), k = shade[0] + (shade[1] - shade[0]) * t; a[i * 3] = c.r * k; a[i * 3 + 1] = c.g * k; a[i * 3 + 2] = c.b * k; }
  ng.setAttribute('color', new THREE.BufferAttribute(a, 3)); ng.deleteAttribute('uv'); return ng;
}
function blob(r: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, hex: number, seed: number, detail = 0) {
  const g = wobble(new THREE.IcosahedronGeometry(r, detail), 0.35, seed).scale(sx, sy, sz).translate(x, y, z);
  return paint(g, hex, [0.62, 1.12], y - r * sy, y + r * sy);
}
function trunk(h: number, r0: number, r1: number, hex = 0x5b4632, sides = 5, y = 0) {
  return paint(new THREE.CylinderGeometry(r1, r0, h, sides, 1, true).translate(0, y + h / 2, 0), hex, [0.8, 1.0], y, y + h);
}
function variant(kind: number): THREE.BufferGeometry {
  const c = CROWN[kind];
  const parts: THREE.BufferGeometry[] = [];
  if (kind === 0) parts.push(trunk(0.42, 0.05, 0.035, 0x514232, 6), blob(0.36, 0, 0.62, 0, 1.15, 0.8, 1.15, c, 1), blob(0.24, -0.24, 0.55, 0.1, 1, 0.9, 1, c, 2), blob(0.25, 0.23, 0.58, -0.1, 1, 0.9, 1, c, 3), blob(0.22, 0, 0.84, 0.02, 1, 0.8, 1, c, 4));
  else if (kind === 1) parts.push(trunk(0.4, 0.04, 0.03, 0x6a5440), blob(0.36, 0, 0.62, 0, 1, 1, 1, c, 5), blob(0.24, 0, 0.84, 0, 1, 0.9, 1, c, 6), blob(0.2, 0.2, 0.5, 0.12, 1, 0.9, 1, c, 7));
  else if (kind === 2) parts.push(trunk(0.45, 0.04, 0.025, 0x5d4c3a), blob(0.3, 0, 0.55, 0, 0.85, 1.25, 0.85, c, 8), blob(0.2, 0, 0.84, 0, 0.9, 1.1, 0.9, c, 9));
  else if (kind === 3) parts.push(trunk(0.25, 0.05, 0.04, 0x4a3b2d), blob(0.4, 0, 0.4, 0, 1.05, 0.95, 1.05, c, 10), blob(0.28, 0, 0.68, 0, 1, 1, 1, c, 11));
  else if (kind === 4) {
    parts.push(trunk(0.5, 0.035, 0.025, 0x5a4636, 5));
    for (const [y, r, h] of [[0.22, 0.4, 0.5], [0.46, 0.32, 0.46], [0.7, 0.22, 0.4]]) parts.push(paint(wobble(new THREE.ConeGeometry(r, h, 7), 0.25, y * 10).translate(0, y + h / 2 - 0.02, 0), c, [0.6, 1.1], y, y + h));
  } else parts.push(trunk(0.42, 0.045, 0.03, 0x5f5240, 5), paint(wobble(new THREE.SphereGeometry(0.42, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), 0.2, 13).scale(1, 0.7, 1).translate(0, 0.7, 0), c, [0.8, 1.15], 0.7, 1.0),
    paint(new THREE.CylinderGeometry(0.43, 0.5, 0.5, 9, 1, true).translate(0, 0.45, 0), c, [0.55, 0.85], 0.2, 0.7));
  return mergeGeometries(parts)!;
}
function farVariant(kind: number): THREE.BufferGeometry {
  const crown = paint(new THREE.OctahedronGeometry(FAR.crown[kind]).scale(1, FAR.tall[kind], 1).translate(0, 0.64, 0), CROWN[kind], [0.9, 1.1], 0.2, 1.1);
  // An open trunk reaches below grade to keep distant trees rooted on the coarser terrain.
  const trunkG = paint(new THREE.CylinderGeometry(0.03, 0.055, 0.65, 3, 1, true).translate(0, 0.075, 0), 0x6b4f35, [1, 1], 0, 1);
  return mergeGeometries([trunkG, crown])!;
}


export type TreeProv = 'osm' | 'inferred' | 'procedural';
export const PROV_NAME: Record<number, TreeProv> = { 0: 'osm', 1: 'inferred', 2: 'procedural' };
const CONTEXT = ['OSM natural=tree node', 'OSM natural=tree_row way', 'wood/forest/scrub area', 'lawn/park/golf area', 'street verge', 'path-side lawn'];
const HEIGHT_K = [1, 0.95, 1.15, 0.7, 1.05, 0.9], WIDTH_K = [0.72, 0.62, 0.42, 0.62, 0.38, 0.7];
const TILE = 128;

const ringOf = (poly: { outer: number[]; holes: number[][] }) => [poly.outer, ...poly.holes];
const inPoly = (x: number, z: number, poly: { outer: number[]; holes: number[][] }) => pip(x, z, poly.outer) && !poly.holes.some((h) => pip(x, z, h));
const bboxOf = (r: number[]) => { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (let i = 0; i < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); z0 = Math.min(z0, r[i + 1]); z1 = Math.max(z1, r[i + 1]); } return [x0, z0, x1, z1]; };
function vnoise(x: number, z: number, s: number) {
  const h = (a: number, b: number) => { const k = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return k - Math.floor(k); };
  const xi = Math.floor(x / s), zi = Math.floor(z / s), fx = x / s - xi, fz = z / s - zi, sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  return (h(xi, zi) * (1 - sx) + h(xi + 1, zi) * sx) * (1 - sz) + (h(xi, zi + 1) * (1 - sx) + h(xi + 1, zi + 1) * sx) * sz;
}

export interface TreeRec { x: number; z: number; h: number; sp: number; prov: 0 | 1 | 2; ctx: number; r: number }

/** All tree positions (pure data): surveyed, row-inferred and procedural, kept off roads, paths, buildings, water, pitches, tracks, courts and parking. */
export function generateTrees(world: World, coll: CollisionGrid, maxProcedural = 60000) {
  const [rx0, rz0, rx1, rz1] = world.rect;
  const onRoad = roadMask(world), nearWater = waterMask(world);
  // 2 m raster of surfaces trees never stand on (non-road ground uses: pitches, courts, tracks, playgrounds, parking, water bodies, streams)
  const C = 2, key = (x: number, z: number) => (Math.floor(x / C) + 5000) * 10000 + (Math.floor(z / C) + 5000);
  const blocked = new Set<number>();
  for (const a of world.areas) {
    if (!/^(pitch|track|court|playground|parking|water|pool|bare)$/.test(a.kind)) continue;
    const [x0, z0, x1, z1] = bboxOf(a.poly.outer);
    for (let x = Math.floor(x0 / C) * C; x <= x1; x += C) for (let z = Math.floor(z0 / C) * C; z <= z1; z += C) if (inPoly(x + 1, z + 1, a.poly)) blocked.add(key(x, z));
  }
  for (const w of world.waterways) for (let i = 0; i + 3 < w.pts.length; i += 2) {
    const ax = w.pts[i], az = w.pts[i + 1], bx = w.pts[i + 2], bz = w.pts[i + 3], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 1.5)), rad = w.w / 2 + 2;
    for (let k = 0; k <= n; k++) for (let dx = -rad; dx <= rad; dx += C) for (let dz = -rad; dz <= rad; dz += C) blocked.add(key(ax + ((bx - ax) * k) / n + dx, az + ((bz - az) * k) / n + dz));
  }
  const free = (x: number, z: number) => {
    if (x < rx0 + 3 || x > rx1 - 3 || z < rz0 + 3 || z > rz1 - 3) return false;
    for (const [dx, dz] of [[0, 0], [2.5, 0], [-2.5, 0], [0, 2.5], [0, -2.5]]) if (onRoad(x + dx, z + dz) || blocked.has(key(x + dx, z + dz))) return false; // crown clearance
    return !coll.hit(x, z, 2.5);
  };
  const out: TreeRec[] = [];
  const hash = new Map<number, number[]>(); // spatial hash for minimum spacing
  const H = 6, hk = (x: number, z: number) => (Math.floor(x / H) + 2000) * 10000 + (Math.floor(z / H) + 2000);
  const near = (x: number, z: number, d: number) => { const gx = Math.floor(x / H), gz = Math.floor(z / H), g = Math.ceil(d / H); for (let i = -g; i <= g; i++) for (let j = -g; j <= g; j++) for (const k of hash.get((gx + i + 2000) * 10000 + gz + j + 2000) ?? []) if (Math.hypot(out[k].x - x, out[k].z - z) < d) return true; return false; };
  const add = (t: TreeRec) => { out.push(t); const k = hk(t.x, t.z); (hash.get(k) ?? hash.set(k, []).get(k)!).push(out.length - 1); };
  const pick = (x: number, z: number, ctx: number, u: number): number => {
    if (nearWater(x, z) && u < 0.3) return 5;                                   // weeping willow near water
    if (ctx === 2) return u < 0.4 ? 0 : u < 0.7 ? 1 : 4;                        // woods: white oak, red maple, loblolly pine
    if (ctx === 4) return u < 0.6 ? 2 : 1;                                      // streets: willow oak, red maple
    return u < 0.33 ? 0 : u < 0.58 ? 1 : u < 0.84 ? 2 : u < 0.93 ? 3 : 4;      // lawns and parks
  };
  // 1. surveyed OSM trees (kept unless inside a building)
  const r0 = mulberry32(12345);
  for (const t of world.trees) {
    if (coll.hit(t.x, t.z, 0.3)) continue;
    add({ x: t.x, z: t.z, h: t.h > 2 ? t.h : 7 + r0() * 9, sp: t.conifer ? 4 : pick(t.x, t.z, 3, r0()), prov: 0, ctx: 0, r: r0() });
  }
  // 2. natural=tree_row ways: one tree every 6-10 m along the line, 'inferred' (the way is surveyed, the individual positions are not)
  for (const row of world.treeRows) {
    const rr = mulberry32(row.length * 2654435761 >>> 0);
    for (let i = 0; i + 3 < row.length; i += 2) {
      const ax = row[i], az = row[i + 1], bx = row[i + 2], bz = row[i + 3], d = Math.hypot(bx - ax, bz - az);
      for (let s = 3 + rr() * 3; s < d; s += 6 + rr() * 4) { const x = ax + ((bx - ax) * s) / d, z = az + ((bz - az) * s) / d; if (!coll.hit(x, z, 0.5)) add({ x, z, h: 9 + rr() * 6, sp: pick(x, z, 4, rr()), prov: 1, ctx: 1, r: rr() }); }
    }
  }
  // 3. procedural: jittered grid per area (spacing s, minimum separation 0.6 s), woods with noise-driven clearings
  const AREA: Record<string, { s: number; ctx: number; keep: number; clear?: boolean; big?: number }> = {
    wood: { s: 6.3, ctx: 2, keep: 1, clear: true }, scrub: { s: 8, ctx: 2, keep: 0.6, clear: true }, wetland: { s: 12, ctx: 2, keep: 0.5, clear: true },
    park: { s: 14, ctx: 3, keep: 0.5 }, grass: { s: 17, ctx: 3, keep: 0.45, big: 120000 }, golf: { s: 30, ctx: 3, keep: 0.4 },
  };
  let proc = 0;
  for (const a of world.areas) {
    const cfg = AREA[a.kind]; if (!cfg) continue;
    const rnd = mulberry32((a.id >>> 0) ^ 0x9e3779b9), [x0, z0, x1, z1] = bboxOf(a.poly.outer), s = cfg.s;
    const seed = (a.id % 997) * 3.1;
    for (let gx = x0; gx < x1 && proc < maxProcedural; gx += s) for (let gz = z0; gz < z1 && proc < maxProcedural; gz += s) {
      const x = gx + (0.1 + 0.8 * rnd()) * s, z = gz + (0.1 + 0.8 * rnd()) * s, u = rnd(), keep = rnd(), u2 = rnd(), hv = rnd(), rv = rnd();
      if (keep > cfg.keep || !inPoly(x, z, a.poly)) continue;
      if (cfg.clear && vnoise(x + seed, z - seed, 38) < 0.2) continue;                          // clearings (about a quarter of the wood area)
      // lawns/parks: stay away from paths, i.e. keep trees off the 5 m band beside any road/path (mask already holds the surface itself)
      if (cfg.ctx === 3 && (onRoad(x + 4.5, z) || onRoad(x - 4.5, z) || onRoad(x, z + 4.5) || onRoad(x, z - 4.5))) continue;
      if (!free(x, z) || near(x, z, s * 0.6)) continue;
      add({ x, z, h: cfg.ctx === 2 ? 12 + hv * 10 : 9 + hv * 8, sp: pick(x, z, cfg.ctx, u2 * 0.999 + 0 * u), prov: 2, ctx: cfg.ctx, r: rv }); proc++;
    }
  }
  // 4. procedural street trees: roadside verge on both sides of named streets, ~18 m apart (probability 0.55), willow oak / red maple
  const STREET = /^(primary|secondary|tertiary|unclassified|residential|living_street)$/;
  for (const r of world.roads) {
    if (!STREET.test(r.hw) || r.bridge) continue;
    const rnd = mulberry32((r.id >>> 0) ^ 0x51ed270b), off = r.w / 2 + 3.4;
    for (let i = 0; i + 3 < r.pts.length && proc < maxProcedural; i += 2) {
      const ax = r.pts[i], az = r.pts[i + 1], bx = r.pts[i + 2], bz = r.pts[i + 3], d = Math.hypot(bx - ax, bz - az); if (d < 1) continue;
      const nx = -(bz - az) / d, nz = (bx - ax) / d;
      for (const side of [-1, 1]) for (let q = 4 + rnd() * 10; q < d - 2; q += 12 + rnd() * 8) {
        const x = ax + ((bx - ax) * q) / d + nx * off * side + (rnd() - 0.5) * 1.2, z = az + ((bz - az) * q) / d + nz * off * side + (rnd() - 0.5) * 1.2, keep = rnd(), u = rnd(), hv = rnd(), rv = rnd();
        if (keep > 0.7 || !free(x, z) || near(x, z, 8)) continue;
        add({ x, z, h: 10 + hv * 7, sp: pick(x, z, 4, u), prov: 2, ctx: 4, r: rv }); proc++;
      }
    }
  }
  // 5. procedural path-side trees: where a footway/path runs through a lawn or park, a tree every ~24 m on the lawn side (probability 0.5), 3.6 m off the path edge
  const lawn = new Set<number>(), L = 4, lk = (x: number, z: number) => (Math.floor(x / L) + 2500) * 10000 + (Math.floor(z / L) + 2500);
  for (const a of world.areas) {
    if (!/^(park|grass|golf)$/.test(a.kind)) continue;
    const [x0, z0, x1, z1] = bboxOf(a.poly.outer);
    for (let x = Math.floor(x0 / L) * L; x <= x1; x += L) for (let z = Math.floor(z0 / L) * L; z <= z1; z += L) if (inPoly(x + L / 2, z + L / 2, a.poly)) lawn.add(lk(x, z));
  }
  const PATHS = /^(footway|pedestrian|path|cycleway)$/;
  for (const r of world.roads) {
    if (!PATHS.test(r.hw) || r.bridge) continue;
    const rnd = mulberry32((r.id >>> 0) ^ 0x2545f491), off = r.w / 2 + 3.6;
    for (let i = 0; i + 3 < r.pts.length && proc < maxProcedural; i += 2) {
      const ax = r.pts[i], az = r.pts[i + 1], bx = r.pts[i + 2], bz = r.pts[i + 3], d = Math.hypot(bx - ax, bz - az); if (d < 1) continue;
      const nx = -(bz - az) / d, nz = (bx - ax) / d;
      for (const side of [-1, 1]) for (let q = 3 + rnd() * 12; q < d - 2; q += 11 + rnd() * 12) {
        const x = ax + ((bx - ax) * q) / d + nx * off * side, z = az + ((bz - az) * q) / d + nz * off * side, keep = rnd(), u = rnd(), hv = rnd(), rv = rnd();
        if (keep > 0.75 || !lawn.has(lk(x, z)) || !free(x, z) || near(x, z, 8)) continue;
        add({ x, z, h: 9 + hv * 8, sp: pick(x, z, 3, u), prov: 2, ctx: 5, r: rv }); proc++;
      }
    }
  }
  return out;
}

export function buildTrees(world: World, hf: Heightfield, coll: CollisionGrid, material: THREE.Material, quality: Quality, maxScatter = 60000) {
  const recs = generateTrees(world, coll, maxScatter);
  const counts = { osm: 0, inferred: 0, procedural: 0 };
  const speciesCount = new Array<number>(SPECIES.length).fill(0);
  for (const t of recs) { counts[PROV_NAME[t.prov]]++; speciesCount[t.sp]++; }
  // per-tile, per-species lists of tree indices
  const tiles = new Map<string, { cx: number; cz: number; box: THREE.Box3; lists: number[][] }>();
  recs.forEach((t, i) => {
    const gx = Math.floor(t.x / TILE), gz = Math.floor(t.z / TILE), k = gx + ',' + gz;
    let tile = tiles.get(k);
    if (!tile) { tile = { cx: gx, cz: gz, box: new THREE.Box3(new THREE.Vector3(gx * TILE, -50, gz * TILE), new THREE.Vector3((gx + 1) * TILE, 100, (gz + 1) * TILE)), lists: SPECIES.map(() => []) }; tiles.set(k, tile); }
    tile.lists[t.sp].push(i);
  });
  const tileList = [...tiles.values()];
  const geoms = SPECIES.map((_, k) => variant(k)), farGeoms = SPECIES.map((_, k) => farVariant(k));
  // one InstancedMesh per species and LOD
  const pool = SPECIES.flatMap((_, sp) => [0, 1].map((lod) => {
    const total = speciesCount[sp], cap = Math.max(1, total);
    const mesh = new THREE.InstancedMesh(lod === 0 ? geoms[sp] : farGeoms[sp], material, cap);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.name = 'trees'; mesh.visible = false;
    mesh.userData = { sp, lod, ids: new Int32Array(cap) };
    return mesh;
  }));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color(), e = new THREE.Euler();
  const place = (mesh: THREE.InstancedMesh, n: number, t: TreeRec, id: number, grow = 1) => {
    const r = t.r, hh = t.h * HEIGHT_K[t.sp] * (0.8 + r * 0.45), w = hh * WIDTH_K[t.sp] * (0.85 + ((r * 7.31) % 1) * 0.3) * grow;
    e.set(0, r * 6.28, 0); q.setFromEuler(e); pos.set(t.x, hf.heightAt(t.x, t.z) - 0.1, t.z); sc.set(w, hh, w);
    m4.compose(pos, q, sc); mesh.setMatrixAt(n, m4);
    const tt = 0.8 + r * 0.35, q2 = (r * 13.7) % 1;
    if (t.sp === 1 && q2 < 0.14) col.setRGB(tt * 1.7, tt * 0.72, tt * 0.45); else if (t.sp === 2 && q2 > 0.9) col.setRGB(tt * 1.1, tt * 1.1, tt * 0.7); else col.setRGB(tt, tt * (0.95 + q2 * 0.1), tt * 0.9);
    mesh.setColorAt(n, col); (mesh.userData.ids as Int32Array)[n] = id;
  };
  const last = new THREE.Vector3(1e9, 0, 1e9); let lastYaw = 1e9, instances = 0, rebuilds = 0, visibleTiles = 0;
  const dir = new THREE.Vector3();
  function update(camera: THREE.PerspectiveCamera) {
    camera.getWorldDirection(dir); const yaw = Math.atan2(dir.x, dir.z);
    const moved = camera.position.distanceTo(last);
    if (moved < 14 && Math.abs(Math.atan2(Math.sin(yaw - lastYaw), Math.cos(yaw - lastYaw))) < 10) return;   // refill only after real movement
    last.copy(camera.position); lastYaw = yaw; rebuilds++;
    const nearD = quality.nearTrees, farD = quality.trees, counts2 = new Array(pool.length).fill(0);
    // Full-crown budget (triangles stay flat in dense woods): the nearest tiles get the detailed crown until the budget is spent, the rest get the cheap one;
    // beyond 55 % of the draw distance every second tree is skipped (stable per tree) and the others are widened 25 % to keep the canopy look.
    const budget = quality.name === 'high' ? 700 : quality.name === 'med' ? 300 : 150;
    const order: { tile: typeof tileList[number]; d2: number }[] = [];
    for (const tile of tileList) { const d2 = distanceToChunkSquared(tile.box, camera.position); if (d2 <= farD * farD) order.push({ tile, d2 }); }
    order.sort((a, b2) => a.d2 - b2.d2);
    visibleTiles = order.length; let nearUsed = 0;
    const thin = (0.55 * farD) ** 2;
    for (const { tile, d2 } of order) {
      let lod = 1;
      if (d2 <= nearD * nearD) { const n = tile.lists.reduce((a, l) => a + l.length, 0); if (nearUsed + n <= budget) { lod = 0; nearUsed += n; } }
      const far2 = lod === 1 && d2 > thin;
      for (let sp = 0; sp < SPECIES.length; sp++) {
        const l = tile.lists[sp]; if (!l.length) continue; const pi = sp * 2 + lod, mesh = pool[pi];
        for (const id of l) { const t = recs[id]; if (far2 && t.r > 0.5) continue; place(mesh, counts2[pi]++, t, id, far2 ? 1.25 : 1); }
      }
    }
    instances = 0;
    pool.forEach((mesh, i) => {
      mesh.count = counts2[i]; mesh.visible = counts2[i] > 0; instances += counts2[i];
      mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.castShadow = quality.shadows && (mesh.userData.lod === 0); mesh.boundingSphere = null;
    });
  }
  /** Nearest tree under a ray: record + provenance text for the inspect panel. */
  function raycast(ray: THREE.Raycaster) {
    let best: { distance: number; id: number } | null = null;
    for (const mesh of pool) {
      if (!mesh.visible) continue;
      const hits = ray.intersectObject(mesh, false);
      for (const h of hits) if (h.instanceId != null && (!best || h.distance < best.distance)) best = { distance: h.distance, id: (mesh.userData.ids as Int32Array)[h.instanceId] };
    }
    if (!best) return null;
    const t = recs[best.id], prov = t.prov === 0 ? 'osm' : t.prov === 1 ? 'inferred:tree-row' : 'inferred:procedural';
    const notes = t.prov === 0 ? ['A surveyed OSM natural=tree node. Species and height are not tagged here; they are a generic estimate.']
      : t.prov === 1 ? ['Placed along a mapped OSM natural=tree_row way at a regular 6-10 m spacing; the position and species are inferred, not surveyed.']
      : [`Procedurally generated (${CONTEXT[t.ctx]}); not a surveyed tree. Species, size and position are placeholders chosen by context.`];
    return { distance: best.distance, item: { kind: 'tree', label: `Tree: ${SPECIES[t.sp]} (${PROV_NAME[t.prov]})`, prov, notes, tags: t.prov === 0 ? { natural: 'tree' } : undefined }, rec: t };
  }
  return {
    meshes: pool, update, raycast, count: recs.length, osmCount: counts.osm, scattered: counts.procedural, species: Object.fromEntries(SPECIES.map((n, i) => [n, speciesCount[i]])),
    provenance: counts, records: recs, stats: () => ({ rebuilds, visibleTiles, drawn: instances, drawCalls: pool.filter((m) => m.visible).length }),
  };
}
