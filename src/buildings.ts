// Extruded building footprints, merged per chunk with a per-vertex building index (`bid`) for picking.
import * as THREE from 'three';
import type { Building, Poly, World } from './world';
import { Heightfield } from './heightfield';
import { TriSoup, chunkKey, mulberry32, pip, triangulate } from './geo';

const BRICKS = [0x8e3b2f, 0x9b4637, 0x80352a, 0xa1503b, 0x8a4033];
const NAMED: Record<string, number> = { red: 0xa0453a, white: 0xeeeeee, grey: 0x9a9a9a, gray: 0x9a9a9a, black: 0x333333, brown: 0x7a5a42, beige: 0xd8c9a8, yellow: 0xd9c46a, tan: 0xc8ad85, cream: 0xefe6cc, blue: 0x6f8fb0, green: 0x6f9a70, orange: 0xc77b42, silver: 0xc0c4c8, maroon: 0x7a2a2a, brick: 0x9b4637, stone: 0xb9b2a2 };
function parseColour(s?: string): number | null {
  if (!s) return null; const v = s.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(v)) return parseInt(v.slice(1), 16);
  if (/^#[0-9a-f]{3}$/.test(v)) return parseInt(v.slice(1).replace(/./g, (c) => c + c), 16);
  return NAMED[v] ?? null;
}
const MATERIAL_COL: Record<string, number> = { brick: 0x944437, concrete: 0xb5b2aa, glass: 0x8fb0c4, stone: 0xb9b2a2, wood: 0x9a7b55, metal: 0xaab0b6, plaster: 0xd9d0c0, sandstone: 0xc9b48a };
const LIGHT_TYPES: Record<string, number> = {
  parking: 0xb7b4ac, garage: 0xa9a59c, garages: 0xa9a59c, carport: 0xa9a59c, shed: 0xa89a82, stadium: 0xc9c5bc, sports_hall: 0xc2beb4, sports_centre: 0xc2beb4, grandstand: 0xbdb9b0,
  commercial: 0xd9d0c0, retail: 0xd9d0c0, supermarket: 0xd9d0c0, industrial: 0xb8b6b0, warehouse: 0xb8b6b0, house: 0xd6c9b0, detached: 0xd6c9b0, semidetached_house: 0xd6c9b0, terrace: 0xc9b99a,
  greenhouse: 0xb5d1cc, roof: 0xb0aaa0, hut: 0xa89a82, service: 0xb0aaa0, kiosk: 0xc4b89f,
};
export function buildingColour(b: Building, rnd: () => number): { wall: number; roof: number } {
  const own = parseColour(b.colour) ?? (b.material ? MATERIAL_COL[b.material] : undefined) ?? null;
  const wall = own ?? LIGHT_TYPES[b.type] ?? BRICKS[Math.floor(rnd() * BRICKS.length)];
  const rc = parseColour(b.roof?.colour) ?? (b.roof?.material ? ({ metal: 0x8d9298, tile: 0x8a4b3a, roof_tiles: 0x8a4b3a, slate: 0x4f5359, concrete: 0xa7a59f, tar_paper: 0x4b4b4e, asphalt: 0x55565a } as Record<string, number>)[b.roof.material] : undefined) ?? null;
  return { wall, roof: rc ?? 0x66666a };
}

/** Min-area oriented bounding rectangle of a ring (brute force over edge directions). */
function obb(r: number[]) {
  let best: { a: number; area: number; minU: number; maxU: number; minV: number; maxV: number } | null = null;
  for (let i = 0; i < r.length; i += 2) {
    const j = (i + 2) % r.length, a = Math.atan2(r[j + 1] - r[i + 1], r[j] - r[i]), c = Math.cos(a), s = Math.sin(a);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (let k = 0; k < r.length; k += 2) { const u = r[k] * c + r[k + 1] * s, v = -r[k] * s + r[k + 1] * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const area = (u1 - u0) * (v1 - v0);
    if (!best || area < best.area) best = { a, area, minU: u0, maxU: u1, minV: v0, maxV: v1 };
  }
  return best!;
}
const ringArea = (r: number[]) => { let a = 0; for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length; a += r[i] * r[j + 1] - r[j] * r[i + 1]; } return Math.abs(a) / 2; };

export interface BuildingIndex { list: Building[]; byIdx: Building[] }
export interface Collider { b: Building; poly: Poly; x0: number; x1: number; z0: number; z1: number; baseY: number; topY: number }

/** `skip`: building indices drawn elsewhere (landmark facades). They keep their collider, ground/top heights and picking id. */
export function buildBuildings(world: World, hf: Heightfield, material: THREE.Material, skip: ReadonlySet<number> = new Set()) {
  const soups = new Map<string, TriSoup>();
  const soup = (x: number, z: number) => { const k = chunkKey(x, z); return soups.get(k) ?? soups.set(k, new TriSoup()).get(k)!; };
  const colliders: Collider[] = [];
  const geom = new Map<number, { baseY: number; topY: number }>();
  const C = (hex: number, k = 1) => { const c = new THREE.Color(hex); return [c.r * k, c.g * k, c.b * k]; };
  let rendered = 0, inferred = 0;

  for (const b of world.buildings) {
    if (b.hidden) continue;
    rendered++; if (b.heightSource === 'inferred:default') inferred++;
    const rnd = mulberry32(b.id >>> 0);
    const { wall, roof } = buildingColour(b, rnd);
    const jitter = 0.92 + rnd() * 0.16;
    const [wr, wg, wb] = C(wall, jitter), [rr, rg, rb] = C(roof, 0.95 + rnd() * 0.1);
    for (const poly of b.polys) {
      const inside = (x: number, z: number) => pip(x, z, poly.outer) && !poly.holes.some((h) => pip(x, z, h));
      const ground = hf.minUnder(poly.outer, inside);
      const bottom = ground + (b.minHeight ?? 0);
      let top = ground + Math.max(b.height, (b.minHeight ?? 0) + 0.5);
      const s = soup(poly.outer[0], poly.outer[1]);
      const bid = b.idx;
      if (skip.has(b.idx)) {
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (let i = 0; i < poly.outer.length; i += 2) { x0 = Math.min(x0, poly.outer[i]); x1 = Math.max(x1, poly.outer[i]); z0 = Math.min(z0, poly.outer[i + 1]); z1 = Math.max(z1, poly.outer[i + 1]); }
        if (!geom.has(b.idx)) geom.set(b.idx, { baseY: ground, topY: top });
        colliders.push({ b, poly, x0, x1, z0, z1, baseY: ground, topY: top });
        continue;
      }
      // roof shape
      const shape = b.roof?.shape;
      let sloped: null | { o: ReturnType<typeof obb>; rh: number } = null;
      if ((shape === 'gabled' || shape === 'hipped' || shape === 'pyramidal') && poly.holes.length === 0) {
        const o = obb(poly.outer);
        if (ringArea(poly.outer) / o.area >= 0.82) {
          const half = Math.min(o.maxU - o.minU, o.maxV - o.minV) / 2;
          const rh = Math.min(b.roof?.height ?? half * 0.55, 6, (top - bottom) * 0.6);
          if (rh > 0.5) sloped = { o, rh };
        }
      }
      const wallTop = sloped ? top - sloped.rh : top;
      // walls
      const rings = [poly.outer, ...poly.holes];
      for (const r of rings) {
        let run = 0;
        for (let i = 0; i < r.length; i += 2) {
          const j = (i + 2) % r.length, px = r[i], pz = r[i + 1], qx = r[j], qz = r[j + 1];
          const len = Math.hypot(qx - px, qz - pz); if (len < 0.05) continue;
          const u0 = run / 3, u1 = (run + len) / 3; run += len;
          const v0 = 0, v1 = (wallTop - bottom) / 3.5;
          const A = [px, bottom, pz], B = [qx, bottom, qz], Cc = [qx, wallTop, qz], D = [px, wallTop, pz];
          s.tri(A, D, Cc, wr, wg, wb, bid, [u0, v0, u0, v1, u1, v1]);
          s.tri(A, Cc, B, wr, wg, wb, bid, [u0, v0, u1, v1, u1, v0]);
        }
      }
      // roof
      if (sloped) {
        const { o, rh } = sloped, c = Math.cos(o.a), sn = Math.sin(o.a);
        const W = (u: number, v: number, y: number) => [u * c - v * sn, y, u * sn + v * c];
        const longU = o.maxU - o.minU >= o.maxV - o.minV;
        const cu = (o.minU + o.maxU) / 2, cv = (o.minV + o.maxV) / 2;
        const lu = (o.maxU - o.minU) / 2, lv = (o.maxV - o.minV) / 2;
        const half = Math.min(lu, lv);
        const inset = shape === 'gabled' ? 0 : shape === 'pyramidal' ? 1e9 : half;
        const along = longU ? lu : lv;
        const rl = Math.max(0, along - Math.min(inset, along)); // half ridge length
        const corners = [[o.minU, o.minV], [o.maxU, o.minV], [o.maxU, o.maxV], [o.minU, o.maxV]].map(([u, v]) => W(u, v, wallTop));
        const r0 = longU ? W(cu - rl, cv, top) : W(cu, cv - rl, top), r1 = longU ? W(cu + rl, cv, top) : W(cu, cv + rl, top);
        // roof triangles; normals are computed from the geometry, so orientation is forced upward
        const T = (a: number[], b2: number[], c2: number[]) => s.tri(a, b2, c2, rr, rg, rb, bid, undefined, true);
        if (longU) {
          // corners: 0=(minU,minV) 1=(maxU,minV) 2=(maxU,maxV) 3=(minU,maxV); ridge r0 at -U end, r1 at +U end
          T(corners[0], corners[1], r1); T(corners[0], r1, r0); T(corners[3], r0, r1); T(corners[3], r1, corners[2]);
          T(corners[0], r0, corners[3]); T(corners[1], corners[2], r1);
        } else {
          T(corners[0], corners[3], r1); T(corners[0], r1, r0); T(corners[1], r0, r1); T(corners[1], r1, corners[2]);
          T(corners[0], corners[1], r0); T(corners[3], r1, corners[2]);
        }
        void rh;
        // gable ends for gabled are covered by the 4 triangles above (end triangles use r0/r1 degenerate-free)
      } else {
        const { verts, idx } = triangulate(poly.outer, poly.holes);
        for (let t = 0; t < idx.length; t += 3) {
          const v = (k: number) => [verts[idx[t + k]][0], top, verts[idx[t + k]][1]];
          s.tri(v(0), v(1), v(2), rr, rg, rb, bid, undefined, true);
        }
      }
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let i = 0; i < poly.outer.length; i += 2) { x0 = Math.min(x0, poly.outer[i]); x1 = Math.max(x1, poly.outer[i]); z0 = Math.min(z0, poly.outer[i + 1]); z1 = Math.max(z1, poly.outer[i + 1]); }
      geom.set(b.idx, { baseY: ground, topY: top });
      const walkUnder = (b.minHeight ?? 0) >= 2.5 || b.type === 'roof' || b.type === 'carport';
      if (!walkUnder) colliders.push({ b, poly, x0, x1, z0, z1, baseY: ground, topY: top });
    }
  }

  const meshes: THREE.Mesh[] = [];
  let tris = 0;
  for (const [, s] of soups) {
    const g = s.build(true); if (!g) continue;
    tris += s.tris;
    const m = new THREE.Mesh(g, material); m.matrixAutoUpdate = false; m.userData.isBuilding = true;
    meshes.push(m);
  }
  // Chunks entirely beyond the fog end are fully fogged, so skipping them is visually lossless and saves draw calls.
  const boxes = meshes.map((m) => { m.geometry.computeBoundingBox(); return m.geometry.boundingBox!; });
  function update(camera: THREE.Camera, fogFar: number) {
    const p = camera.position, r2 = (fogFar + 2) ** 2;
    meshes.forEach((m, i) => { const b = boxes[i], dx = Math.max(b.min.x - p.x, p.x - b.max.x, 0), dz = Math.max(b.min.z - p.z, p.z - b.max.z, 0); m.visible = dx * dx + dz * dz <= r2; });
  }
  return { meshes, colliders, geom, rendered, inferred, tris, update };
}

/** 2D collision grid over building footprints. */
export class CollisionGrid {
  private cell = 32; private map = new Map<string, Collider[]>();
  constructor(cols: Collider[]) {
    for (const c of cols) for (let gx = Math.floor(c.x0 / this.cell); gx <= Math.floor(c.x1 / this.cell); gx++) for (let gz = Math.floor(c.z0 / this.cell); gz <= Math.floor(c.z1 / this.cell); gz++) {
      const k = gx + ',' + gz; (this.map.get(k) ?? this.map.set(k, []).get(k)!).push(c);
    }
  }
  /** Building collider containing the point (or within r of its walls); null if free. */
  hit(x: number, z: number, r: number): Collider | null {
    const gx = Math.floor(x / this.cell), gz = Math.floor(z / this.cell);
    for (const c of this.map.get(gx + ',' + gz) ?? []) {
      if (x < c.x0 - r || x > c.x1 + r || z < c.z0 - r || z > c.z1 + r) continue;
      const o = c.poly.outer;
      if (pip(x, z, o) && !c.poly.holes.some((h) => pip(x, z, h))) return c;
      for (const ring of [o, ...c.poly.holes]) for (let i = 0; i < ring.length; i += 2) {
        const j = (i + 2) % ring.length, ax = ring[i], az = ring[i + 1], bx = ring[j], bz = ring[j + 1];
        const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
        if (Math.hypot(x - (ax + t * dx), z - (az + t * dz)) < r) return c;
      }
    }
    return null;
  }
}
