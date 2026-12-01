// Terrain mesh + draped overlays (roads, paths, parking, grass/pitch/park areas, water), chunked and merged.
import * as THREE from 'three';
import type { World, Road } from './world';
import { Heightfield } from './heightfield';
import { CHUNK, TriSoup, chunkKey, mulberry32, triangulate } from './geo';

const C = (hex: number) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const AREA_STYLE: Record<string, { col: number; lift: number }> = {
  grass: { col: 0x86ad5e, lift: 0.04 }, park: { col: 0x7fa957, lift: 0.045 }, wood: { col: 0x5f8a45, lift: 0.05 }, scrub: { col: 0x7d9a55, lift: 0.05 },
  wetland: { col: 0x6f9a70, lift: 0.055 }, farm: { col: 0xb2b36a, lift: 0.04 }, bare: { col: 0xb9a888, lift: 0.04 }, golf: { col: 0x78b052, lift: 0.045 },
  pitch: { col: 0x5fae4e, lift: 0.08 }, track: { col: 0xb5603f, lift: 0.085 }, court: { col: 0x4f7f9a, lift: 0.09 }, playground: { col: 0xc2a77a, lift: 0.085 },
  parking: { col: 0x56585c, lift: 0.1 }, water: { col: 0x3f7fb5, lift: 0.07 }, pool: { col: 0x58b4d8, lift: 0.09 },
};
const ROAD_STYLE: Record<string, { col: number; lift: number }> = {
  motorway: { col: 0x3b3d41, lift: 0.14 }, trunk: { col: 0x3b3d41, lift: 0.14 }, primary: { col: 0x3b3d41, lift: 0.14 }, secondary: { col: 0x3f4145, lift: 0.14 },
  tertiary: { col: 0x414347, lift: 0.14 }, unclassified: { col: 0x45474b, lift: 0.14 }, residential: { col: 0x47494d, lift: 0.14 }, living_street: { col: 0x4d4f53, lift: 0.14 },
  service: { col: 0x505257, lift: 0.14 }, road: { col: 0x47494d, lift: 0.14 }, pedestrian: { col: 0xbbb09c, lift: 0.17 }, footway: { col: 0xc4b9a3, lift: 0.18 },
  path: { col: 0xa89a7c, lift: 0.18 }, steps: { col: 0xd0cbc0, lift: 0.2 }, cycleway: { col: 0x8f6a5c, lift: 0.18 }, track: { col: 0x9a8a68, lift: 0.17 }, bridleway: { col: 0x9a8a68, lift: 0.17 },
};
export const PATH_CLASSES = new Set(['pedestrian', 'footway', 'path', 'steps', 'cycleway', 'track', 'bridleway']);

export interface GroundResult { chunks: Map<string, THREE.Object3D[]>; terrainTris: number; overlayTris: number; roadsKm: number; pathsKm: number }

/** Subdivide triangle until all edges <= maxEdge, calling emit for leaves. */
function subdivide(a: number[], b: number[], c: number[], maxEdge: number, emit: (a: number[], b: number[], c: number[]) => void, depth = 0) {
  const d = (p: number[], q: number[]) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const ab = d(a, b), bc = d(b, c), ca = d(c, a);
  const m = Math.max(ab, bc, ca);
  if (m <= maxEdge || depth > 7) return emit(a, b, c);
  const mid = (p: number[], q: number[]) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  if (m === ab) { const k = mid(a, b); subdivide(a, k, c, maxEdge, emit, depth + 1); subdivide(k, b, c, maxEdge, emit, depth + 1); }
  else if (m === bc) { const k = mid(b, c); subdivide(a, b, k, maxEdge, emit, depth + 1); subdivide(a, k, c, maxEdge, emit, depth + 1); }
  else { const k = mid(c, a); subdivide(a, b, k, maxEdge, emit, depth + 1); subdivide(k, b, c, maxEdge, emit, depth + 1); }
}

export function buildGround(world: World, hf: Heightfield, material: { terrain: THREE.Material; overlay: THREE.Material }): GroundResult {
  const chunks = new Map<string, THREE.Object3D[]>();
  const add = (key: string, o: THREE.Object3D) => { (chunks.get(key) ?? chunks.set(key, []).get(key)!).push(o); };
  let terrainTris = 0, overlayTris = 0;

  // ---- terrain: one indexed grid mesh per chunk ----
  const T = world.terrain, res = T.res;
  const cellsPer = Math.round(CHUNK / res); // chunk edges align with grid when 256 % res == 0 (5 doesn't divide: align on x0)
  const step = Math.max(1, cellsPer);
  const rand = mulberry32(7);
  const noise = (x: number, z: number) => { // cheap smooth value noise for grass tint
    const f = (a: number, b: number) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
    const xi = Math.floor(x / 18), zi = Math.floor(z / 18), fx = x / 18 - xi, fz = z / 18 - zi;
    const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
    return (f(xi, zi) * (1 - sx) + f(xi + 1, zi) * sx) * (1 - sz) + (f(xi, zi + 1) * (1 - sx) + f(xi + 1, zi + 1) * sx) * sz;
  };
  void rand;
  const base = new THREE.Color(0x7aa456), dry = new THREE.Color(0x9ab063);
  const tmp = new THREE.Color();
  for (let j0 = 0; j0 < T.nz - 1; j0 += step) {
    for (let i0 = 0; i0 < T.nx - 1; i0 += step) {
      const i1 = Math.min(T.nx - 1, i0 + step), j1 = Math.min(T.nz - 1, j0 + step);
      const w = i1 - i0 + 1, hgt = j1 - j0 + 1;
      const pos = new Float32Array(w * hgt * 3), nor = new Float32Array(w * hgt * 3), col = new Float32Array(w * hgt * 3);
      for (let j = 0; j < hgt; j++) for (let i = 0; i < w; i++) {
        const gi = i0 + i, gj = j0 + j, x = T.x0 + gi * res, z = T.z0 + gj * res, y = hf.at(gi, gj), k = (j * w + i) * 3;
        pos[k] = x; pos[k + 1] = y; pos[k + 2] = z;
        const nx = hf.at(gi - 1, gj) - hf.at(gi + 1, gj), nz = hf.at(gi, gj - 1) - hf.at(gi, gj + 1), l = Math.hypot(nx, 2 * res, nz);
        nor[k] = nx / l; nor[k + 1] = (2 * res) / l; nor[k + 2] = nz / l;
        tmp.copy(base).lerp(dry, noise(x, z) * 0.9);
        const s = 0.93 + noise(x * 3.1 + 50, z * 3.1) * 0.14;
        col[k] = tmp.r * s; col[k + 1] = tmp.g * s; col[k + 2] = tmp.b * s;
      }
      const idx: number[] = [];
      for (let j = 0; j < hgt - 1; j++) for (let i = 0; i < w - 1; i++) {
        const a = j * w + i, b = a + 1, c = a + w, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.setIndex(idx); g.computeBoundingSphere(); g.computeBoundingBox();
      terrainTris += idx.length / 3;
      const m = new THREE.Mesh(g, material.terrain); m.matrixAutoUpdate = false;
      add(chunkKey(T.x0 + i0 * res + 1, T.z0 + j0 * res + 1) + '#t' + i0 + ',' + j0, m);
    }
  }

  // ---- overlays: soups per chunk ----
  const soups = new Map<string, TriSoup>();
  const soup = (x: number, z: number) => { const k = chunkKey(x, z); return soups.get(k) ?? soups.set(k, new TriSoup()).get(k)!; };

  for (const a of world.areas) {
    const st = AREA_STYLE[a.kind]; if (!st) continue;
    const [r, g, b] = C(st.col);
    const { verts, idx } = triangulate(a.poly.outer, a.poly.holes);
    for (let t = 0; t < idx.length; t += 3) {
      subdivide(verts[idx[t]], verts[idx[t + 1]], verts[idx[t + 2]], 12, (p, q, s) => {
        const cx = (p[0] + q[0] + s[0]) / 3, cz = (p[1] + q[1] + s[1]) / 3;
        const v = (u: number[]) => [u[0], hf.heightAt(u[0], u[1]) + st.lift, u[1]];
        soup(cx, cz).tri(v(p), v(q), v(s), r, g, b, -1, undefined, true);
      });
    }
  }

  const ribbon = (pts: number[], width: number, col: number, lift: number, bridge: boolean) => {
    // resample to <= 6 m steps
    const P: number[][] = [[pts[0], pts[1]]];
    for (let i = 2; i < pts.length; i += 2) {
      const ax = P[P.length - 1][0], az = P[P.length - 1][1], bx = pts[i], bz = pts[i + 1], d = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(d / 6));
      for (let k = 1; k <= n; k++) P.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
    }
    if (P.length < 2) return 0;
    const Y = P.map((p) => hf.heightAt(p[0], p[1]));
    if (bridge) { const y0 = Y[0], y1 = Y[Y.length - 1]; for (let i = 0; i < Y.length; i++) Y[i] = y0 + ((y1 - y0) * i) / (Y.length - 1); }
    const L: number[][] = [], R: number[][] = [];
    for (let i = 0; i < P.length; i++) {
      const p0 = P[Math.max(0, i - 1)], p1 = P[Math.min(P.length - 1, i + 1)];
      let dx = p1[0] - p0[0], dz = p1[1] - p0[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      const h = width / 2, y = Y[i] + lift + (bridge ? 0.3 : 0);
      L.push([P[i][0] + dz * h, y, P[i][1] - dx * h]); R.push([P[i][0] - dz * h, y, P[i][1] + dx * h]);
    }
    const [r, g, b] = C(col);
    let len = 0;
    for (let i = 0; i + 1 < P.length; i++) {
      const s = soup(P[i][0], P[i][1]);
      s.tri(L[i], R[i], L[i + 1], r, g, b, -1, undefined, true); s.tri(R[i], R[i + 1], L[i + 1], r, g, b, -1, undefined, true);
      len += Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]);
    }
    return len;
  };

  let roadsM = 0, pathsM = 0;
  const order = (r: Road) => (PATH_CLASSES.has(r.hw) ? 1 : 0);
  for (const r of [...world.roads].sort((a, b) => order(a) - order(b))) {
    const st = ROAD_STYLE[r.hw]; if (!st) continue;
    const l = ribbon(r.pts, r.w, st.col, st.lift, !!r.bridge);
    if (PATH_CLASSES.has(r.hw)) pathsM += l; else roadsM += l;
  }
  for (const w of world.waterways) ribbon(w.pts, w.w, 0x3f7fb5, 0.09, false);
  for (const rl of world.rails) ribbon(rl.pts, 2.2, 0x6b625a, 0.16, false);

  for (const [k, s] of soups) {
    const g = s.build(); if (!g) continue;
    overlayTris += s.tris;
    const m = new THREE.Mesh(g, material.overlay); m.matrixAutoUpdate = false;
    add(k + '#o', m);
  }
  return { chunks, terrainTris, overlayTris, roadsKm: roadsM / 1000, pathsKm: pathsM / 1000 };
}
