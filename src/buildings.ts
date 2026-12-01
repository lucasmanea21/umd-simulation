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

/** Facade style ids understood by src/materials/facade.ts. */
const S = { trad: 0, modern: 1, precast: 2, glass: 3, garage: 4, flat: 5, shingle: 6, equip: 7, brick: 8, plain: 9, hedge: 10, copperGlass: 11, creamBrick: 12 } as const;
const BRICK_PALETTE: [number, number][] = [[0x8e3b2f, 4], [0x9b4637, 3], [0x80352a, 2], [0xa1503b, 3], [0x8a4033, 2], [0xa85a45, 1.5], [0x6d3a30, 1.2], [0xb87a55, 1], [0xc2a27a, 0.7], [0x7b4a3a, 1]];
function pickBrick(rnd: () => number) { let t = rnd() * BRICK_PALETTE.reduce((a, [, w]) => a + w, 0); for (const [c, w] of BRICK_PALETTE) { if ((t -= w) <= 0) return c; } return BRICK_PALETTE[0][0]; }
const SMALL = /^(shed|hut|service|kiosk|roof|carport|greenhouse|garage|garages|barn|cabin|toilets|transformer_tower)$/;
const HOUSE = /^(house|detached|semidetached_house|terrace|bungalow|residential)$/;

/** Generic façade style for a building without a landmark/kit model. The choice is a seeded estimate, not surveyed. */
export function genericStyle(b: Building, area: number, rnd: () => number): number {
  if (b.type === 'parking' || b.type === 'garage' || b.type === 'garages' || /parking|garage/i.test(b.name ?? '')) return /garage|parking/.test(b.type) || /parking|garage/i.test(b.name ?? '') ? (area > 400 ? S.garage : S.plain) : S.plain;
  if (SMALL.test(b.type) || area < 45 || b.height < 2.8) return S.plain;
  if (b.material === 'glass') return S.glass;
  if (b.material === 'concrete' || b.material === 'stone' || b.material === 'plaster') return S.precast;
  if (HOUSE.test(b.type)) return S.trad;
  const r = rnd();
  if (area > 1500 && b.height >= 12 && r < 0.22) return S.glass;
  if (r < 0.42) return S.trad;
  if (r < 0.78) return S.modern;
  return S.precast;
}

/** Add an oriented box to the soup. `style` selects the shader branch; side faces get metre UVs for brick. */
function addBox(s: TriSoup, cx: number, y0: number, cz: number, sx: number, sy: number, sz: number, ang: number, rgb: number[], bid: number, style: number, seed = 0) {
  const c = Math.cos(ang), n = Math.sin(ang);
  const P = (lx: number, ly: number, lz: number) => [cx + lx * c - lz * n, y0 + ly, cz + lx * n + lz * c];
  const hx = sx / 2, hz = sz / 2;
  const fac = [1, 3, sy, style, -1, seed, 0];
  const quad = (a: number[], b: number[], c2: number[], d: number[], w: number) => {
    s.tri(a, b, c2, rgb[0], rgb[1], rgb[2], bid, [0, 0, w, 0, w, sy], false, fac); s.tri(a, c2, d, rgb[0], rgb[1], rgb[2], bid, [0, 0, w, sy, 0, sy], false, fac);
  };
  quad(P(-hx, 0, hz), P(hx, 0, hz), P(hx, sy, hz), P(-hx, sy, hz), sx);
  quad(P(hx, 0, -hz), P(-hx, 0, -hz), P(-hx, sy, -hz), P(hx, sy, -hz), sx);
  quad(P(hx, 0, hz), P(hx, 0, -hz), P(hx, sy, -hz), P(hx, sy, hz), sz);
  quad(P(-hx, 0, -hz), P(-hx, 0, hz), P(-hx, sy, hz), P(-hx, sy, -hz), sz);
  const t = [P(-hx, sy, hz), P(hx, sy, hz), P(hx, sy, -hz), P(-hx, sy, -hz)];
  s.tri(t[0], t[1], t[2], rgb[0], rgb[1], rgb[2], bid, undefined, true, fac); s.tri(t[0], t[2], t[3], rgb[0], rgb[1], rgb[2], bid, undefined, true, fac);
}

/** `skip`: building indices drawn elsewhere (landmark facades). They keep their collider, ground/top heights and picking id. */
export function buildBuildings(world: World, hf: Heightfield, material: THREE.Material, skip: ReadonlySet<number> = new Set(), avoid: (x: number, z: number) => boolean = () => false, overrides: ReadonlyMap<number, { style: number; wallHex: number; floors: number | null; bayTarget: number }> = new Map()) {
  const soups = new Map<string, TriSoup>();
  const soup = (x: number, z: number) => { const k = chunkKey(x, z); return soups.get(k) ?? soups.set(k, new TriSoup(true)).get(k)!; };
  const colliders: Collider[] = [];
  const geom = new Map<number, { baseY: number; topY: number }>();
  const C = (hex: number, k = 1) => { const c = new THREE.Color(hex); return [c.r * k, c.g * k, c.b * k]; };
  let rendered = 0, inferred = 0;
  const info = new Map<number, { style: number; roof: string; parapet: boolean; hedge: boolean }>();
  const stats = { styles: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], hedges: 0, parapets: 0, rooftopUnits: 0, chimneys: 0, doors: 0, pitchedInferred: 0 };
  const entrancesByBuilding = new Map<number, { x: number; z: number }[]>();
  for (const e of world.detail?.entrances ?? []) (entrancesByBuilding.get(e.building) ?? entrancesByBuilding.set(e.building, []).get(e.building)!).push(e);

  for (const b of world.buildings) {
    if (b.hidden) continue;
    rendered++; if (b.heightSource === 'inferred:default') inferred++;
    const rnd = mulberry32(b.id >>> 0);
    const col = buildingColour(b, rnd);
    const bigArea = b.polys.reduce((a, p) => a + ringArea(p.outer), 0);
    const ov = overrides.get(b.id);
    const style = skip.has(b.idx) ? S.plain : ov ? ov.style : genericStyle(b, bigArea, rnd);
    // Brick palette applies where no explicit colour/material tag exists; concrete/glass styles use their own light/tinted base.
    const tagged = !!ov || parseColour(b.colour) != null || (b.material && MATERIAL_COL[b.material] != null) || LIGHT_TYPES[b.type] != null;
    let wallHex = ov ? ov.wallHex : col.wall;
    if (!tagged) {
      if (style === S.glass) wallHex = [0x6f8fa3, 0x7d97a0, 0x5d7c93, 0x8aa4a8][Math.floor(rnd() * 4)];
      else if (style === S.precast) wallHex = [0xb9b4a6, 0xc2baa6, 0xaaa89f, 0xcdc6b4][Math.floor(rnd() * 4)];
      else if (style === S.garage) wallHex = 0x9d9a92;
      else if (style === S.plain && (b.type === 'parking' || /garage|parking/.test(b.type))) wallHex = 0x9d9a92;
      else wallHex = pickBrick(rnd);
    }
    const jitter = 0.9 + rnd() * 0.2;
    const [wr, wg, wb] = C(wallHex, jitter), [rr, rg, rb] = C(col.roof, 0.95 + rnd() * 0.1);
    const seed = Math.floor(rnd() * 997);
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
      stats.styles[style]++;
      // roof shape: tagged, or an estimated hipped/gabled roof on traditional brick buildings with a near-rectangular plan
      let shape = b.roof?.shape;
      const polyArea = ringArea(poly.outer) - poly.holes.reduce((a, h) => a + ringArea(h), 0);
      let o: ReturnType<typeof obb> | null = null;
      if (!poly.holes.length && !b.part) o = obb(poly.outer);
      if (!shape && o && (style === S.trad) && !(b.minHeight) && top - bottom > 5 && polyArea / o.area >= 0.9 && Math.min(o.maxU - o.minU, o.maxV - o.minV) < 20 && rnd() < 0.7) {
        shape = rnd() < 0.7 ? 'hipped' : 'gabled'; stats.pitchedInferred++;
      }
      let sloped: null | { o: ReturnType<typeof obb>; rh: number } = null;
      if ((shape === 'gabled' || shape === 'hipped' || shape === 'pyramidal') && poly.holes.length === 0) {
        o = o ?? obb(poly.outer);
        if (ringArea(poly.outer) / o.area >= 0.82) {
          const half = Math.min(o.maxU - o.minU, o.maxV - o.minV) / 2;
          const rh = Math.min(b.roof?.height ?? half * 0.55, 6, (top - bottom) * 0.6);
          if (rh > 0.5) sloped = { o, rh };
        }
      }
      const wallTop = sloped ? top - sloped.rh : top;
      const wallH0 = wallTop - bottom;
      // parapet on flat roofs of real buildings
      const parapet = !sloped && style !== S.plain && polyArea >= 120 && wallH0 >= 4.5 ? (wallH0 > 14 ? 0.9 : 0.7) : 0;
      if (parapet) stats.parapets++;
      const wallH = wallH0 + parapet;
      const floorTarget = ov?.floors ? wallH0 / ov.floors : ov ? 4.3 : style === S.trad ? 3.6 : style === S.garage ? 3.0 : HOUSE.test(b.type) ? 2.8 : 4.0;
      const levelsOk = b.levels && wallH0 / b.levels >= 2.6 && wallH0 / b.levels <= 5.5;
      const floors = Math.max(1, levelsOk ? b.levels! : Math.round(wallH0 / floorTarget));
      const floorH = wallH0 / floors;
      const baySize = ov ? ov.bayTarget : style === S.glass ? 1.6 : style === S.trad ? 3.4 : style === S.modern ? 3.6 : style === S.precast ? 4.0 : style === S.garage ? 5.5 : 3.6;
      const ents = entrancesByBuilding.get(b.id) ?? [];
      const outerLen = poly.outer.length;
      let longest = -1, longestLen = 0;
      for (let i = 0; i < outerLen; i += 2) { const j = (i + 2) % outerLen, l = Math.hypot(poly.outer[j] - poly.outer[i], poly.outer[j + 1] - poly.outer[i + 1]); if (l > longestLen) { longestLen = l; longest = i; } }
      // walls
      const rings = [poly.outer, ...poly.holes];
      for (const r of rings) {
        let run = 0;
        for (let i = 0; i < r.length; i += 2) {
          const j = (i + 2) % r.length, px = r[i], pz = r[i + 1], qx = r[j], qz = r[j + 1];
          const len = Math.hypot(qx - px, qz - pz); if (len < 0.05) continue;
          void run; run += len;
          const nBays = Math.max(1, Math.round(len / baySize)), bayW = len / nBays;
          let doorBay = -1;
          if (style !== S.plain && style !== S.garage && len > 5) {
            let bestD = 2.2;
            for (const e of ents) {
              const t = ((e.x - px) * (qx - px) + (e.z - pz) * (qz - pz)) / (len * len);
              if (t < 0.05 || t > 0.95) continue;
              const d = Math.hypot(e.x - (px + t * (qx - px)), e.z - (pz + t * (qz - pz)));
              if (d < bestD) { bestD = d; doorBay = Math.min(nBays - 1, Math.floor(t * nBays)); }
            }
            if (doorBay < 0 && !ents.length && r === poly.outer && i === longest && len > 9) doorBay = Math.floor(nBays / 2);
            if (doorBay >= 0) stats.doors++;
          }
          const fac = [bayW, floorH, wallH, style, doorBay, seed, len];
          const A = [px, bottom, pz], B = [qx, bottom, qz], Cc = [qx, wallTop + parapet, qz], D = [px, wallTop + parapet, pz];
          const vTop = wallH;
          s.tri(A, D, Cc, wr, wg, wb, bid, [0, 0, 0, vTop, len, vTop], false, fac);
          s.tri(A, Cc, B, wr, wg, wb, bid, [0, 0, len, vTop, len, 0], false, fac);
          if (parapet) {
            // inner face, coping and the roof-side return, offset 0.3 m inward
            let nx = (qz - pz) / len, nz = -(qx - px) / len;
            const mx = (px + qx) / 2, mz = (pz + qz) / 2;
            if (!inside(mx + nx * 0.3, mz + nz * 0.3)) { nx = -nx; nz = -nz; }
            const t = 0.3, cap = [0.66, 0.65, 0.62];
            const Pi = [px + nx * t, wallTop + parapet, pz + nz * t], Qi = [qx + nx * t, wallTop + parapet, qz + nz * t];
            const Pb = [px + nx * t, wallTop, pz + nz * t], Qb = [qx + nx * t, wallTop, qz + nz * t];
            const cf = [1, 3, 3, S.plain, -1, 0, 0];
            const k = C(0xa8a49c);
            s.tri(D, Cc, Qi, cap[0] * 0.8, cap[1] * 0.8, cap[2] * 0.8, bid, undefined, true, cf); s.tri(D, Qi, Pi, cap[0] * 0.8, cap[1] * 0.8, cap[2] * 0.8, bid, undefined, true, cf);
            s.tri(Pi, Qb, Qi, k[0], k[1], k[2], bid, undefined, false, cf); s.tri(Pi, Pb, Qb, k[0], k[1], k[2], bid, undefined, false, cf);
          }
        }
      }
      // foundation hedge along long street-side walls of traditional/modern brick buildings (procedural estimate, not mapped)
      let hedged = false;
      if ((style === S.trad || style === S.modern) && wallH0 > 6 && polyArea > 250 && rnd() < 0.55) {
        const hedgeCol = C([0x2f5a2c, 0x35602f, 0x2a5230, 0x3b6733][Math.floor(rnd() * 4)]);
        const r = poly.outer;
        for (let i = 0; i < r.length; i += 2) {
          const j = (i + 2) % r.length, px = r[i], pz = r[i + 1], qx = r[j], qz = r[j + 1], len = Math.hypot(qx - px, qz - pz);
          if (len < 12) continue;
          const ux = (qx - px) / len, uz = (qz - pz) / len;
          let nx = uz, nz = -ux; if (inside((px + qx) / 2 + nx * 0.5, (pz + qz) / 2 + nz * 0.5)) { nx = -nx; nz = -nz; }
          const off = 1.0, hw = 0.45, hh = 0.95;
          for (let a0 = 1.8; a0 < len - 1.8; a0 += 3.2) {
            const a1 = Math.min(len - 1.8, a0 + 3.2), mx = px + ux * (a0 + a1) / 2 + nx * off, mz = pz + uz * (a0 + a1) / 2 + nz * off;
            if (avoid(mx, mz) || avoid(mx + nx * 1.2, mz + nz * 1.2)) continue;
            if (ents.some((e) => Math.hypot(e.x - mx, e.z - mz) < 3.2)) continue;
            const P0 = [px + ux * a0 + nx * off, 0, pz + uz * a0 + nz * off], P1 = [px + ux * a1 + nx * off, 0, pz + uz * a1 + nz * off];
            const y0 = Math.min(hf.heightAt(P0[0], P0[2]), hf.heightAt(P1[0], P1[2])) - 0.15, y1 = Math.max(hf.heightAt(P0[0], P0[2]), hf.heightAt(P1[0], P1[2])) + hh;
            const k = [hedgeCol[0], hedgeCol[1], hedgeCol[2]], fac = [1, 3, 1, S.hedge, -1, 0, 0];
            const V = (P: number[], s2: number, y: number) => [P[0] + nx * hw * s2, y, P[2] + nz * hw * s2];
            const mid = [(a2: number[], b2: number[], c2: number[], d: number[]) => [(a2[0] + b2[0] + c2[0] + d[0]) / 4, (a2[1] + b2[1] + c2[1] + d[1]) / 4, (a2[2] + b2[2] + c2[2] + d[2]) / 4]][0];
            // faces are emitted facing away from the hedge centre line
            const cx0 = (P0[0] + P1[0]) / 2, cz0 = (P0[2] + P1[2]) / 2, cy0 = (y0 + y1) / 2;
            const q = (a: number[], b2: number[], c2: number[], d: number[]) => {
              const m = mid(a, b2, c2, d), ox = m[0] - cx0, oy = m[1] - cy0, oz = m[2] - cz0;
              const nrm = [(b2[1] - a[1]) * (c2[2] - a[2]) - (b2[2] - a[2]) * (c2[1] - a[1]), (b2[2] - a[2]) * (c2[0] - a[0]) - (b2[0] - a[0]) * (c2[2] - a[2]), (b2[0] - a[0]) * (c2[1] - a[1]) - (b2[1] - a[1]) * (c2[0] - a[0])];
              if (nrm[0] * ox + nrm[1] * oy + nrm[2] * oz < 0) { s.tri(a, c2, b2, k[0], k[1], k[2], bid, undefined, false, fac); s.tri(a, d, c2, k[0], k[1], k[2], bid, undefined, false, fac); }
              else { s.tri(a, b2, c2, k[0], k[1], k[2], bid, undefined, false, fac); s.tri(a, c2, d, k[0], k[1], k[2], bid, undefined, false, fac); }
            };
            // outer face (away from wall), inner face, top, end caps; faces tilt in slightly toward the top
            q(V(P0, 1.15, y0), V(P1, 1.15, y0), V(P1, 0.8, y1), V(P0, 0.8, y1));
            q(V(P1, -1.15, y0), V(P0, -1.15, y0), V(P0, -0.8, y1), V(P1, -0.8, y1));
            q(V(P0, 0.8, y1), V(P1, 0.8, y1), V(P1, -0.8, y1), V(P0, -0.8, y1));
            q(V(P0, -1.15, y0), V(P0, 1.15, y0), V(P0, 0.8, y1), V(P0, -0.8, y1));
            q(V(P1, 1.15, y0), V(P1, -1.15, y0), V(P1, -0.8, y1), V(P1, 0.8, y1));
            stats.hedges++; hedged = true;
          }
        }
      }
      info.set(b.idx, { style, roof: sloped ? (shape ?? 'pitched') + (b.roof?.shape ? '' : ' (inferred)') : parapet ? 'flat + parapet' : 'flat', parapet: parapet > 0, hedge: hedged });
      // roof
      if (sloped) {
        const { o: ob, rh } = sloped, c = Math.cos(ob.a), sn = Math.sin(ob.a);
        const W = (u: number, v: number, y: number) => [u * c - v * sn, y, u * sn + v * c];
        const longU = ob.maxU - ob.minU >= ob.maxV - ob.minV;
        const cu = (ob.minU + ob.maxU) / 2, cv = (ob.minV + ob.maxV) / 2;
        const lu = (ob.maxU - ob.minU) / 2, lv = (ob.maxV - ob.minV) / 2;
        const half = Math.min(lu, lv);
        const inset = shape === 'gabled' ? 0 : shape === 'pyramidal' ? 1e9 : half;
        const along = longU ? lu : lv;
        const rl = Math.max(0, along - Math.min(inset, along)); // half ridge length
        const corners = [[ob.minU, ob.minV], [ob.maxU, ob.minV], [ob.maxU, ob.maxV], [ob.minU, ob.maxV]].map(([u, v]) => W(u, v, wallTop));
        const r0 = longU ? W(cu - rl, cv, top) : W(cu, cv - rl, top), r1 = longU ? W(cu + rl, cv, top) : W(cu, cv + rl, top);
        // roof triangles; normals are computed from the geometry, so orientation is forced upward
        const rf = [1, 3, 3, S.shingle, -1, seed, 0];
        const T = (a: number[], b2: number[], c2: number[]) => s.tri(a, b2, c2, rr, rg, rb, bid, undefined, true, rf);
        if (longU) {
          T(corners[0], corners[1], r1); T(corners[0], r1, r0); T(corners[3], r0, r1); T(corners[3], r1, corners[2]);
          T(corners[0], r0, corners[3]); T(corners[1], corners[2], r1);
        } else {
          T(corners[0], corners[3], r1); T(corners[0], r1, r0); T(corners[1], r0, r1); T(corners[1], r1, corners[2]);
          T(corners[0], corners[1], r0); T(corners[3], r1, corners[2]);
        }
        // chimneys on traditional brick roofs
        if (style === S.trad && rnd() < 0.8) {
          const n = along * 2 > 24 ? 2 : 1, ang = longU ? ob.a : ob.a + Math.PI / 2, brick = [wr * 0.85, wg * 0.85, wb * 0.85];
          for (let k = 0; k < n; k++) {
            const t = n === 1 ? 0.3 + rnd() * 0.4 : 0.22 + k * 0.56, px0 = r0[0] + (r1[0] - r0[0]) * t, pz0 = r0[2] + (r1[2] - r0[2]) * t;
            const oz = (longU ? 1 : -1) * (hf.heightAt(px0, pz0) * 0) + 0;
            void oz;
            addBox(s, px0, top - rh * 0.55, pz0, 0.9, rh * 0.55 + 1.3, 0.9, ang, brick, bid, S.brick, seed);
            addBox(s, px0, top + 1.3 - rh * 0.0, pz0, 1.1, 0.15, 1.1, ang, [0.6, 0.6, 0.58], bid, S.plain);
            stats.chimneys++;
          }
        }
      } else {
        const { verts, idx } = triangulate(poly.outer, poly.holes);
        const rf = [1, 3, 3, S.flat, -1, seed, 0];
        for (let t = 0; t < idx.length; t += 3) {
          const v = (k: number) => [verts[idx[t + k]][0], top, verts[idx[t + k]][1]];
          s.tri(v(0), v(1), v(2), rr, rg, rb, bid, undefined, true, rf);
        }
        // rooftop equipment and a stair/elevator penthouse (positions are a deterministic estimate)
        if (polyArea >= 280 && style !== S.plain && style !== S.garage && o) {
          const n = Math.min(4, 1 + Math.floor(polyArea / 600)), c = Math.cos(o.a), sn = Math.sin(o.a);
          for (let k = 0; k < n; k++) {
            const sx = 1.6 + rnd() * 2.4, sz = 1.4 + rnd() * 1.8, sy = 0.9 + rnd() * 1.3;
            const pu = o.minU + (0.15 + 0.7 * rnd()) * (o.maxU - o.minU), pv = o.minV + (0.15 + 0.7 * rnd()) * (o.maxV - o.minV);
            const x = pu * c - pv * sn, z = pu * sn + pv * c, h = Math.max(sx, sz) / 2 + 0.6;
            if (![[h, h], [-h, h], [h, -h], [-h, -h]].every(([dx, dz]) => inside(x + dx * c - dz * sn, z + dx * sn + dz * c))) continue;
            if (k === 0 && polyArea > 700 && b.height > 8) addBox(s, x, top, z, 4.2, 2.8, 3.6, o.a, [wr * 0.9, wg * 0.9, wb * 0.9], bid, S.plain, seed);
            else addBox(s, x, top, z, sx, sy, sz, o.a, [0.62, 0.64, 0.66], bid, S.equip, seed);
            stats.rooftopUnits++;
          }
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
  return { meshes, colliders, geom, rendered, inferred, tris, update, stats, info };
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
