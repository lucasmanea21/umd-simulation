// Bespoke stylised massing for SECU Stadium (tiered bowl) and Xfinity Center (chamfered roof). Both are estimates:
// they follow the OSM footprint only; rim/roof heights are modelling choices, not surveyed values.
import * as THREE from 'three';
import type { Heightfield } from '../heightfield';
import type { World } from '../world';
import { TriSoup, pip } from '../geo';
import type { LandmarkMatch } from './match';

const C = (hex: number, k = 1) => { const c = new THREE.Color(hex); return [c.r * k, c.g * k, c.b * k] as const; };
export interface VenueInfo { idx: number; kind: 'stadium-bowl' | 'arena-roof'; note: string; topY: number }

function centroid(r: number[]) { let x = 0, z = 0; const n = r.length / 2; for (let i = 0; i < r.length; i += 2) { x += r[i] / n; z += r[i + 1] / n; } return [x, z]; }
function walls(s: TriSoup, r: number[], bottom: number, top: number, col: readonly number[], bid: number) {
  let run = 0;
  for (let i = 0; i < r.length; i += 2) {
    const j = (i + 2) % r.length, px = r[i], pz = r[i + 1], qx = r[j], qz = r[j + 1], len = Math.hypot(qx - px, qz - pz); if (len < 0.05) continue;
    const u0 = run / 3, u1 = (run + len) / 3; run += len; const v1 = (top - bottom) / 3.5;
    const A = [px, bottom, pz], B = [qx, bottom, qz], Cc = [qx, top, qz], D = [px, top, pz];
    s.tri(A, D, Cc, col[0], col[1], col[2], bid, [u0, 0, u0, v1, u1, v1]); s.tri(A, Cc, B, col[0], col[1], col[2], bid, [u0, 0, u1, v1, u1, 0]);
  }
}

export function buildVenues(world: World, hf: Heightfield, matches: LandmarkMatch[], material: THREE.Material) {
  const meshes: THREE.Mesh[] = [], infos: VenueInfo[] = [], skip = new Set<number>(), geomTop = new Map<number, number>();
  for (const m of matches) {
    const b = m.building, id = m.landmark.id;
    if (!b || !m.primary || b.hidden || b.polys.length !== 1) continue;
    const poly = b.polys[0], o = poly.outer, [cx, cz] = centroid(o);
    const inside = (x: number, z: number) => pip(x, z, o);
    const ground = hf.minUnder(o, inside), s = new TriSoup();
    if (id === 'secu-stadium' && b.type === 'stadium') {
      // Tiered bowl: concrete outer wall to the rim, red seating rake from the pitch edge up to the rim. Rim height is an estimate.
      const rim = Math.min(b.height, 24), inner = 0.56;
      walls(s, o, ground, ground + rim, C(0xb9b5ac), b.idx);
      const seat = C(0x8e2f2f), seat2 = C(0xa63a3a);
      for (let i = 0; i < o.length; i += 2) {
        const j = (i + 2) % o.length, P = [o[i], o[i + 1]], Q = [o[j], o[j + 1]];
        const P2 = [cx + (P[0] - cx) * inner, cz + (P[1] - cz) * inner], Q2 = [cx + (Q[0] - cx) * inner, cz + (Q[1] - cz) * inner];
        const y0 = (p: number[]) => hf.heightAt(p[0], p[1]) + 1.2;
        const k = (i / 2) % 2 ? seat : seat2;
        s.tri([P2[0], y0(P2), P2[1]], [P[0], ground + rim, P[1]], [Q[0], ground + rim, Q[1]], k[0], k[1], k[2], b.idx, undefined, true);
        s.tri([P2[0], y0(P2), P2[1]], [Q[0], ground + rim, Q[1]], [Q2[0], y0(Q2), Q2[1]], k[0], k[1], k[2], b.idx, undefined, true);
      }
      geomTop.set(b.idx, ground + rim);
      infos.push({ idx: b.idx, kind: 'stadium-bowl', note: 'Stylised bowl massing on the OSM footprint; rim height (24 m) is an estimate, the pitch opening is a scaled copy of the outline.', topY: ground + rim });
    } else if (id === 'xfinity-center') {
      // Walls to ~65 % of the (inferred) height, then a chamfered flat roof.
      const top = ground + b.height, eave = ground + b.height * 0.65, k = 0.6;
      walls(s, o, ground, eave, C(0xa9a49a), b.idx);
      const roofCol = C(0x6d7076), ring = o.map((v, i) => (i % 2 ? cz + (v - cz) * k : cx + (v - cx) * k));
      for (let i = 0; i < o.length; i += 2) {
        const j = (i + 2) % o.length;
        s.tri([o[i], eave, o[i + 1]], [ring[i], top, ring[i + 1]], [ring[j], top, ring[j + 1]], roofCol[0], roofCol[1], roofCol[2], b.idx, undefined, true);
        s.tri([o[i], eave, o[i + 1]], [ring[j], top, ring[j + 1]], [o[j], eave, o[j + 1]], roofCol[0], roofCol[1], roofCol[2], b.idx, undefined, true);
        s.tri([cx, top, cz], [ring[i], top, ring[i + 1]], [ring[j], top, ring[j + 1]], roofCol[0], roofCol[1], roofCol[2], b.idx, undefined, true);
      }
      geomTop.set(b.idx, top);
      infos.push({ idx: b.idx, kind: 'arena-roof', note: 'Stylised massing on the OSM footprint (walls + chamfered roof); the roof profile is not surveyed and the height is inferred.', topY: top });
    } else continue;
    const g = s.build(true); if (!g) continue;
    const mesh = new THREE.Mesh(g, material); mesh.matrixAutoUpdate = false; mesh.userData.isBuilding = true; mesh.userData.venue = true;
    meshes.push(mesh); skip.add(b.idx);
  }
  return { meshes, infos, skip, geomTop };
}
