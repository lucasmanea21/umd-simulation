// Horizontal mouldings swept along a footprint ring: plinth / water table at the base, cornice under the roof line.
// Each band is an outward offset of the ring (mitred corners) with a front face, a top face and an optional soffit.
// The profiles are procedural estimates of typical Georgian / campus details, not surveyed.
import type { BSoup, V3 } from './soup';

export interface RingEdge { px: number; pz: number; qx: number; qz: number; nx: number; nz: number; len: number }

/** Mitred outward offset of the ring's vertices; `edges[i]` runs from vertex i to i+1 with outward normal (nx, nz). */
export function offsetVertices(edges: RingEdge[], d: number) {
  const n = edges.length, out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const e0 = edges[(i - 1 + n) % n], e1 = edges[i];
    let mx = e0.nx + e1.nx, mz = e0.nz + e1.nz; const ml = Math.hypot(mx, mz);
    if (ml < 1e-6) { mx = e1.nx; mz = e1.nz; } else { mx /= ml; mz /= ml; }
    const cos = Math.max(0.35, mx * e1.nx + mz * e1.nz);
    out.push([e1.px + mx * d / cos, e1.pz + mz * d / cos]);
  }
  return out;
}

export interface Band { y0: number; y1: number; depth: number; rgb: V3; fac: readonly number[]; soffit?: boolean; top?: boolean; bottomRef: number; ground?: (x: number, z: number) => number;
  /** Per edge index: [u0, u1] intervals (metres along the original edge) left open, e.g. door openings. */
  gaps?: Map<number, [number, number][]> }

/** Sweep one band around the ring. UVs: u = metres along the edge, v = metres above `bottomRef` (brick bond for style 8). */
export function sweepBand(s: BSoup, edges: RingEdge[], b: Band, bid: number) {
  const n = edges.length; if (n < 3) return;
  const off = offsetVertices(edges, b.depth);
  const v0 = b.y0 - b.bottomRef, v1 = b.y1 - b.bottomRef;
  const lit = b.rgb.map((c) => c * 1.05), dark = b.rgb.map((c) => c * 0.6);
  for (let i = 0; i < n; i++) {
    const e = edges[i], j = (i + 1) % n;
    const [ox0, oz0] = off[i], [ox1, oz1] = off[j];
    const full = Math.hypot(ox1 - ox0, oz1 - oz0); if (full < 0.02) continue;
    // solid spans along the edge (fractions 0..1), minus the gaps
    let spans: [number, number][] = [[0, 1]];
    for (const [g0, g1] of b.gaps?.get(i) ?? []) {
      const f0 = g0 / e.len, f1 = g1 / e.len;
      spans = spans.flatMap(([a, c]): [number, number][] => (f1 <= a || f0 >= c) ? [[a, c]] : [[a, Math.max(a, f0)], [Math.min(c, f1), c]].filter(([x, y]) => y - x > 1e-3) as [number, number][]);
    }
    for (const [fa, fb] of spans) {
      const ax = ox0 + (ox1 - ox0) * fa, az = oz0 + (oz1 - oz0) * fa, bx = ox0 + (ox1 - ox0) * fb, bz = oz0 + (oz1 - oz0) * fb;
      const wax = e.px + (e.qx - e.px) * fa, waz = e.pz + (e.qz - e.pz) * fa, wbx = e.px + (e.qx - e.px) * fb, wbz = e.pz + (e.qz - e.pz) * fb;
      const ua = full * fa, ub = full * fb;
      const ga = b.ground ? b.ground(ax, az) : undefined, gb = b.ground ? b.ground(bx, bz) : undefined;
      s.quadF([ax, b.y0, az], [bx, b.y0, bz], [bx, b.y1, bz], [ax, b.y1, az], b.rgb, bid, b.fac, [e.nx, 0, e.nz], [ua, v0, ub, v0, ub, v1, ua, v1], ga === undefined ? undefined : [ga, gb!, gb!, ga]);
      if (b.top !== false) s.quadF([ax, b.y1, az], [bx, b.y1, bz], [wbx, b.y1, wbz], [wax, b.y1, waz], lit, bid, b.fac, [0, 1, 0]);
      if (b.soffit) s.quadF([ax, b.y0, az], [bx, b.y0, bz], [wbx, b.y0, wbz], [wax, b.y0, waz], dark, bid, b.fac, [0, -1, 0]);
      // end caps where a gap opens
      for (const [f, cx, cz, wx, wz] of [[fa, ax, az, wax, waz], [fb, bx, bz, wbx, wbz]] as const) {
        if (f <= 1e-6 || f >= 1 - 1e-6) continue;
        const sg = f === fa ? -1 : 1, ux = (e.qx - e.px) / e.len * sg, uz = (e.qz - e.pz) / e.len * sg;
        s.quadF([wx, b.y0, wz], [cx, b.y0, cz], [cx, b.y1, cz], [wx, b.y1, wz], b.rgb.map((c) => c * 0.8), bid, b.fac, [ux, 0, uz]);
      }
    }
  }
}
