// Pitched roofs for generic buildings, built over the footprint's rectangular wings (src/landmarks/facades.ts splitWings).
// Every wing gets a hip (or gable) roof with the same pitch, so where wings meet, the overlapping roofs read as real
// valleys and ridges. Wing sides on the outer wall are snapped to the wall and get an eave overhang, a fascia and a
// soffit; interior sides are extended into the neighbouring wing so the ridge runs into its roof instead of ending in
// a hip that floats over the junction. Dormers and chimneys are optional. All of it is an estimate (not surveyed).
import { pip, triangulate } from '../geo';
import type { Poly } from '../world';
import { splitWings } from '../landmarks/facades';
import type { BSoup, V3 } from './soup';
import { offsetVertices, type RingEdge } from './trim';

export const ROOF_STYLE = 6, PLAIN_BRICK = 8, PLAIN = 9, TRIM = 14;

/** Photo-estimated ridge spans, in world metres. Bearing runs along the ridge from +x toward +z. */
export interface RoofWing {
  center: [number, number];
  length: number;
  width: number;
  bearing?: number;
  type?: 'hip' | 'gable';
  dormers?: boolean;
}

export interface RoofSpec {
  type: 'hip' | 'gable';
  /** Rise per metre of run (tan of the pitch). */
  pitch: number;
  wallTop: number;
  /** Wall base y (for brick UVs on gable ends). */
  bottom: number;
  overhang: number;
  roofRgb: V3; trimRgb: V3; wallRgb: V3;
  gableRgb?: V3;
  bid: number; seed: number;
  dormers: number; chimneys: number;
  addDetail: (add: () => void) => void;
  /** Dormer spacing along the slope (metres). */
  dormerSpacing: number;
  maxRise: number;
  wings?: RoofWing[];
  section?: 'shed' | 'gambrel';
}

export interface RoofResult { ok: boolean; ridge: number; wings: number; dormers: number; chimneys: number; tris: number; crown?: { x: number; y: number; z: number; ax: number; az: number } }

type Rect = { cx: number; cz: number; ax: number; az: number; bx: number; bz: number; u0: number; u1: number; v0: number; v1: number; plan?: RoofWing };

function minRectAngle(r: number[]) {
  let best = { a: 0, area: Infinity };
  for (let i = 0; i < r.length; i += 2) {
    const j = (i + 2) % r.length, a = Math.atan2(r[j + 1] - r[i + 1], r[j] - r[i]), c = Math.cos(a), s = Math.sin(a);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (let k = 0; k < r.length; k += 2) { const u = r[k] * c + r[k + 1] * s, v = -r[k] * s + r[k + 1] * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const area = (u1 - u0) * (v1 - v0); if (area < best.area) best = { a, area };
  }
  return best.a;
}
const ringArea = (r: number[]) => { let a = 0; for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length; a += r[i] * r[j + 1] - r[j] * r[i + 1]; } return Math.abs(a) / 2; };

/** Clip a planar roof face to one triangle of the mapped footprint, interpolating the roof height. */
function clipFace(face: V3[], a: number[], b: number[], c: number[]) {
  const winding = Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  if (!winding) return [];
  let result = face;
  for (const [from, to] of [[a, b], [b, c], [c, a]]) {
    const side = (p: V3) => ((to[0] - from[0]) * (p[2] - from[1]) - (to[1] - from[1]) * (p[0] - from[0])) * winding;
    const input = result;
    result = [];
    for (let i = 0; i < input.length; i++) {
      const p = input[i], q = input[(i + 1) % input.length];
      const dp = side(p), dq = side(q);
      if (dp >= -1e-6) result.push(p);
      if (dp * dq < 0 && Math.abs(dp) > 1e-6 && Math.abs(dq) > 1e-6) {
        const t = dp / (dp - dq);
        result.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t]);
      }
    }
    if (result.length < 3) return [];
  }
  return result;
}

function wingRun(r: Rect, x: number, z: number, gable: boolean) {
  const u = (x - r.cx) * r.ax + (z - r.cz) * r.az, v = (x - r.cx) * r.bx + (z - r.cz) * r.bz;
  const along = Math.min(u - r.u0, r.u1 - u), across = Math.min(v - r.v0, r.v1 - v);
  return gable && along >= 0 ? across : Math.min(along, across);
}

/** Oriented rectangle around an absolute ring, with u along the longer side. */
function rectOf(ring: number[]): Rect {
  const a = minRectAngle(ring), ax0 = Math.cos(a), az0 = Math.sin(a);
  let cx = 0, cz = 0; const n = ring.length / 2; for (let i = 0; i < ring.length; i += 2) { cx += ring[i] / n; cz += ring[i + 1] / n; }
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (let i = 0; i < ring.length; i += 2) { const dx = ring[i] - cx, dz = ring[i + 1] - cz, u = dx * ax0 + dz * az0, v = -dx * az0 + dz * ax0; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
  if (u1 - u0 >= v1 - v0) return { cx, cz, ax: ax0, az: az0, bx: -az0, bz: ax0, u0, u1, v0, v1 };
  return { cx, cz, ax: -az0, az: ax0, bx: -ax0, bz: -az0, u0: v0, u1: v1, v0: -u1, v1: -u0 }; // u' = v, v' = -u
}

type Point = [number, number];

/** A hip on a convex footprint is the lower envelope of the planes that rise from its edges. */
function polygonHip(s: BSoup, poly: Poly, spec: RoofSpec): RoofResult | null {
  const ring = poly.outer;
  if (poly.holes.length || ring.length < 6 || ring.length > 96) return null;
  const t0 = s.tris;
  let area = 0;
  const boundary: Point[] = [];
  for (let i = 0; i < ring.length; i += 2) {
    const j = (i + 2) % ring.length;
    area += ring[i] * ring[j + 1] - ring[j] * ring[i + 1];
    if (Math.hypot(ring[j] - ring[i], ring[j + 1] - ring[i + 1]) > 0.001) boundary.push([ring[i], ring[i + 1]]);
  }
  if (boundary.length < 3 || Math.abs(area) < 1) return null;
  const winding = Math.sign(area);
  const edges: RingEdge[] = boundary.map(([px, pz], i) => {
    const [qx, qz] = boundary[(i + 1) % boundary.length];
    const len = Math.hypot(qx - px, qz - pz);
    return { px, pz, qx, qz, len, nx: (qz - pz) * winding / len, nz: (px - qx) * winding / len };
  });
  if (edges.some(e => boundary.some(p => (p[0] - e.px) * e.nx + (p[1] - e.pz) * e.nz > 0.025))) return null;
  const eaves = offsetVertices(edges, spec.overhang);
  const planes = edges.map(e => (p: Point) => spec.overhang - (p[0] - e.px) * e.nx - (p[1] - e.pz) * e.nz);
  const faces = planes.map((from, i) => {
    const edge = edges[i];
    // Some OSM ways split a straight wall at an entrance. Emit its roof plane once.
    if (edges.slice(0, i).some(e => e.nx * edge.nx + e.nz * edge.nz > 0.9999999
      && Math.abs((e.px - edge.px) * edge.nx + (e.pz - edge.pz) * edge.nz) < 0.0001)) return [];
    let points = eaves;
    planes.forEach((to, j) => {
      if (i === j) return;
      const input = points;
      points = [];
      for (let k = 0; k < input.length; k++) {
        const a = input[k], b = input[(k + 1) % input.length];
        const da = from(a) - to(a), db = from(b) - to(b);
        if (da <= 0.00001) points.push(a);
        if ((da < -0.00001 && db > 0.00001) || (da > 0.00001 && db < -0.00001)) {
          const f = da / (da - db);
          points.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
        }
      }
    });
    return points;
  });
  let highest = 0, summit = eaves[0];
  faces.forEach((face, i) => face.forEach(p => {
    const run = planes[i](p) - spec.overhang;
    if (run > highest) { highest = run; summit = p; }
  }));
  if (highest < 0.6) return null;
  const pitch = Math.min(spec.pitch, spec.maxRise / highest), yEave = spec.wallTop - spec.overhang * pitch;
  const roof = [1, 3, 3, ROOF_STYLE, -1, spec.seed, 0], trim = [1, 3, 3, TRIM, -1, spec.seed, 0];
  faces.forEach((face, i) => {
    const e = edges[i], tx = (e.qx - e.px) / e.len, tz = (e.qz - e.pz) / e.len;
    const uv = (p: Point) => [(p[0] - e.px) * tx + (p[1] - e.pz) * tz, planes[i](p) * Math.hypot(1, pitch)];
    const at = (p: Point): V3 => [p[0], yEave + Math.max(0, planes[i](p)) * pitch, p[1]];
    for (let k = 1; k + 1 < face.length; k++) {
      const a = face[0], b = face[k], c = face[k + 1];
      s.triF(at(a), at(b), at(c), spec.roofRgb, spec.bid, roof, [0, 1, 0], [...uv(a), ...uv(b), ...uv(c)]);
    }
    const a = eaves[i], b = eaves[(i + 1) % edges.length], base = yEave - 0.19;
    s.quadF([a[0], yEave, a[1]], [b[0], yEave, b[1]], [b[0], base, b[1]], [a[0], base, a[1]],
      spec.trimRgb, spec.bid, trim, [e.nx, 0, e.nz]);
    s.quadF([a[0], base, a[1]], [b[0], base, b[1]], [e.qx, base, e.qz], [e.px, base, e.pz],
      spec.trimRgb, spec.bid, trim, [0, -1, 0]);
  });
  const ridge = spec.wallTop + highest * pitch;
  const main = rectOf(ring);
  return { ok: true, ridge, wings: 1, dormers: 0, chimneys: 0, tris: s.tris - t0,
    crown: { x: summit[0], z: summit[1], y: ridge, ax: main.ax, az: main.az } };
}

/** Profile a small mapped shed or barn, clipping each slope to the mapped walls. */
function sectionRoof(s: BSoup, poly: Poly, spec: RoofSpec): RoofResult {
  const t0 = s.tris, r = rectOf(poly.outer);
  const rise = Math.min(spec.maxRise, (r.v1 - r.v0) * spec.pitch * .5);
  const profile = spec.section === 'shed' ? [[0, 0], [1, 1]]
    : [[0, 0], [.21, .71], [.5, 1], [.79, .71], [1, 0]];
  const width = r.v1 - r.v0, along = (x: number, z: number) => (x - r.cx) * r.ax + (z - r.cz) * r.az;
  const across = (x: number, z: number) => ((x - r.cx) * r.bx + (z - r.cz) * r.bz - r.v0) / width;
  const point = (u: number, v: number, y: number): V3 => [r.cx + u * r.ax + v * r.bx, y, r.cz + u * r.az + v * r.bz];
  const h = (t: number) => {
    for (let i = 1; i < profile.length; i++) {
      const [b, hb] = profile[i], [a, ha] = profile[i - 1];
      if (t <= b + 1e-6) return spec.wallTop + rise * (ha + (hb - ha) * Math.max(0, (t - a) / (b - a)));
    }
    return spec.wallTop + rise * profile.at(-1)![1];
  };
  const roof = [1, 3, 3, ROOF_STYLE, -1, spec.seed, 0], wall = [1, 3, 3, PLAIN_BRICK, -1, spec.seed, 0];
  const endWall = spec.section === 'shed' ? ROOF_STYLE : PLAIN_BRICK;
  const { verts, idx } = triangulate(poly.outer, poly.holes);
  for (let i = 1; i < profile.length; i++) {
    const a = profile[i - 1][0], b = profile[i][0], av = r.v0 + a * width, bv = r.v0 + b * width;
    const plane = [point(r.u0, av, h(a)), point(r.u1, av, h(a)), point(r.u1, bv, h(b)), point(r.u0, bv, h(b))];
    for (let j = 0; j < idx.length; j += 3) {
      const clipped = clipFace(plane, verts[idx[j]], verts[idx[j + 1]], verts[idx[j + 2]]);
      for (let k = 1; k < clipped.length - 1; k++) {
        const face = [clipped[0], clipped[k], clipped[k + 1]];
        const uv = face.flatMap(([x, y, z]) => [along(x, z), across(x, z) * width + (y - spec.wallTop) * .25]);
        s.triF(face[0], face[1], face[2], spec.roofRgb, spec.bid, roof, [0, 1, 0], uv);
      }
    }
  }
  for (const ring of [poly.outer, ...poly.holes]) for (let i = 0; i < ring.length; i += 2) {
    const j = (i + 2) % ring.length, x = ring[i], z = ring[i + 1];
    const dx = ring[j] - x, dz = ring[j + 1] - z, len = Math.hypot(dx, dz);
    if (len < .01) continue;
    const a = across(x, z), b = across(x + dx, z + dz);
    const cuts = [0, 1, ...profile.slice(1, -1).map(([v]) => (v - a) / (b - a)).filter(t => t > 0 && t < 1)].sort((u, v) => u - v);
    const nx = dz / len, nz = -dx / len;
    const inside = pip(x + dx / 2 + nx * .15, z + dz / 2 + nz * .15, poly.outer)
      && !poly.holes.some(hole => pip(x + dx / 2 + nx * .15, z + dz / 2 + nz * .15, hole));
    const facing = inside ? [-nx, 0, -nz] : [nx, 0, nz];
    const at = (t: number, y: number) => [x + t * dx, y, z + t * dz];
    for (let k = 1; k < cuts.length; k++) {
      const u = cuts[k - 1], v = cuts[k], y0 = h(a + (b - a) * u), y1 = h(a + (b - a) * v);
      const base = spec.wallTop, m = base - spec.bottom;
      s.quadF(at(u, base), at(v, base), at(v, y1), at(u, y0),
        endWall === ROOF_STYLE ? spec.roofRgb : spec.wallRgb, spec.bid, endWall === ROOF_STYLE ? roof : wall, facing,
        [u * len, m, v * len, m, v * len, y1 - spec.bottom, u * len, y0 - spec.bottom]);
    }
  }
  const [x, y, z] = point((r.u0 + r.u1) / 2, spec.section === 'shed' ? r.v1 : (r.v0 + r.v1) / 2, spec.wallTop + rise);
  return { ok: true, ridge: y, wings: 1, dormers: 0, chimneys: 0, tris: s.tris - t0, crown: { x, y, z, ax: r.ax, az: r.az } };
}

export function pitchedRoof(s: BSoup, poly: Poly, spec: RoofSpec): RoofResult {
  if (spec.section) return sectionRoof(s, poly, spec);
  const t0 = s.tris;
  const inside = (x: number, z: number) => pip(x, z, poly.outer) && !poly.holes.some((h) => pip(x, z, h));
  const footArea = ringArea(poly.outer) - poly.holes.reduce((a, h) => a + ringArea(h), 0);
  let wings = spec.wings?.map((plan): Rect => {
    const [cx, cz] = plan.center, angle = (plan.bearing ?? 0) * Math.PI / 180;
    const ax = Math.cos(angle), az = Math.sin(angle);
    return { cx, cz, ax, az, bx: -az, bz: ax, u0: -plan.length / 2, u1: plan.length / 2,
      v0: -plan.width / 2, v1: plan.width / 2, plan };
  }) ?? splitWings(poly).map(w => rectOf(w.ring.map((v, i) => v + (i % 2 ? w.cz : w.cx))));
  wings = wings.filter((r) => (r.u1 - r.u0) >= 2.4 && (r.v1 - r.v0) >= 2.4);
  // convex single wing given as the raw ring: require a near-rectangular plan
  const covered = wings.reduce((a, r) => a + (r.u1 - r.u0) * (r.v1 - r.v0), 0);
  if (!wings.length || (!spec.wings && wings.length === 1 && covered > footArea * 1.06)) {
    const fallback = polygonHip(s, poly, spec);
    if (fallback) return fallback;
    if (!wings.length || covered > footArea * 1.18) {
      return { ok: false, ridge: spec.wallTop, wings: 0, dormers: 0, chimneys: 0, tris: 0 };
    }
  }
  const P = (r: Rect, u: number, v: number) => [r.cx + r.ax * u + r.bx * v, r.cz + r.az * u + r.bz * v] as const;
  let ridgeTop = spec.wallTop, dormers = 0, chimneys = 0, crown: RoofResult['crown'];
  const fac = [1, 3, 3, ROOF_STYLE, -1, spec.seed, 0], trimFac = [1, 3, 3, TRIM, -1, spec.seed, 0], brickFac = [1, 3, 3, PLAIN_BRICK, -1, spec.seed, 0], plainFac = [1, 3, 3, PLAIN, -1, spec.seed, 0];
  const p = spec.pitch;
  const footprint = spec.wings ? triangulate(poly.outer, poly.holes) : undefined;
  const addFace = (vertices: V3[], color: V3, uv: number[], clip: boolean, endColor?: V3) => {
    if (clip && footprint) {
      const { verts, idx } = footprint;
      for (let i = 0; i < idx.length; i += 3) {
        const cut = clipFace(vertices, verts[idx[i]], verts[idx[i + 1]], verts[idx[i + 2]]);
        for (let j = 1; j + 1 < cut.length; j++)
          s.triF(cut[0], cut[j], cut[j + 1], color, spec.bid, fac, [0, 1, 0]);
      }
    } else if (vertices.length === 4) {
      s.quadF(vertices[0], vertices[1], vertices[2], vertices[3], color, spec.bid, fac, [0, 1, 0], uv, undefined, endColor);
    } else s.triF(vertices[0], vertices[1], vertices[2], color, spec.bid, fac, [0, 1, 0], uv);
  };
  const fitted = Boolean(spec.wings);

  wings.forEach((r, wi) => {
    // 1. snap each side to the wall (boundary sides) or extend it into the neighbouring wing (interior sides)
    const sides: { key: 'u0' | 'u1' | 'v0' | 'v1'; boundary: boolean }[] = [];
    for (const key of ['u0', 'u1', 'v0', 'v1'] as const) {
      const alongU = key[0] === 'v', sign = key[1] === '1' ? 1 : -1;
      const lo = alongU ? r.u0 : r.v0, hi = alongU ? r.u1 : r.v1, at = r[key];
      const samples = [0.15, 0.5, 0.85].map((f) => lo + (hi - lo) * f);
      const pt = (t: number, d: number) => alongU ? P(r, t, at + sign * d) : P(r, at + sign * d, t);
      const outside = samples.every(t => !inside(...pt(t, r.plan ? 2.6 : 0.8)));
      if (r.plan) {
        sides.push({ key, boundary: outside });
      } else if (outside) {
        // push the side out to the wall (wing rectangles are cut from a 1 m grid, so they sit up to ~1 m inside it)
        let dmin = 2;
        for (const t of samples) { let d = 0; while (d < 2 && inside(...pt(t, d + 0.05))) d += 0.05; dmin = Math.min(dmin, d); }
        r[key] = at + sign * dmin;
        sides.push({ key, boundary: true });
      } else {
        const half = Math.min(r.v1 - r.v0, r.u1 - r.u0) / 2;
        let ext = 0;
        for (const e of [half, half * 0.5]) if (samples.every((t) => inside(...pt(t, e)))) { ext = e; break; }
        r[key] = at + sign * ext;
        sides.push({ key, boundary: false });
      }
    }
    const isB = (k: string) => sides.find((x) => x.key === k)!.boundary;
    // 2. heights
    const W = (r.v1 - r.v0) / 2, L = (r.u1 - r.u0) / 2;
    const rise = Math.min(W * p, spec.maxRise), pp = rise / W; // a capped rise flattens the pitch for very deep wings
    const H = spec.wallTop + rise, ov = fitted ? 0 : spec.overhang, ye = spec.wallTop - pp * ov;
    ridgeTop = Math.max(ridgeTop, H);
    if (wi === 0) { const [x, z] = P(r, (r.u0 + r.u1) / 2, (r.v0 + r.v1) / 2); crown = { x, y: H, z, ax: r.ax, az: r.az }; }
    const vc = (r.v0 + r.v1) / 2;
    const gable = r.plan ? (r.plan.type ?? spec.type) === 'gable' : spec.type === 'gable' && wings.length === 1;
    const rl = gable ? L + ov : Math.max(0, L - W); // half ridge length
    const uc = (r.u0 + r.u1) / 2;
    // Give each roof a precise section at the wall. Inner wing overlaps are covered by the neighbouring slope.
    const eu0 = r.u0 - ov, eu1 = r.u1 + ov, ev0 = r.v0 - ov, ev1 = r.v1 + ov;
    const Y = (x: readonly [number, number], y: number): V3 => [x[0], y, x[1]];
    const R0 = Y(P(r, uc - rl, vc), H), R1 = Y(P(r, uc + rl, vc), H);
    const E = [Y(P(r, eu0, ev0), ye), Y(P(r, eu1, ev0), ye), Y(P(r, eu1, ev1), ye), Y(P(r, eu0, ev1), ye)];
    const up: V3 = [0, 1, 0];
    const rgb = spec.roofRgb, rgbHi = rgb.map((c) => c * 0.94);
    const slopeLen = (W + ov) * Math.sqrt(1 + pp * pp);
    const longLen = (eu1 - eu0);
    // long slopes (uv: u along the eave, v up the slope)
    const ruA = gable ? 0 : (uc - rl) - eu0, ruB = gable ? longLen : (uc + rl) - eu0;
    addFace([E[0], E[1], R1, R0], rgb, [0, 0, longLen, 0, ruB, slopeLen, ruA, slopeLen], fitted, rgbHi);
    addFace([E[2], E[3], R0, R1], rgb, [0, 0, longLen, 0, longLen - ruA, slopeLen, longLen - ruB, slopeLen], fitted, rgbHi);
    const shortLen = ev1 - ev0;
    if (!gable) {
      // hip ends
      const hipLen = (W + ov) * Math.sqrt(1 + pp * pp);
      addFace([E[3], E[0], R0], rgb, [0, 0, shortLen, 0, shortLen / 2, hipLen], fitted);
      addFace([E[1], E[2], R1], rgb, [0, 0, shortLen, 0, shortLen / 2, hipLen], fitted);
    } else if (!fitted) {
      // brick gable walls at the wall line (only on outer walls) and rake boards along the verge
      for (const [u, key, sgn] of [[r.u0, 'u0', -1], [r.u1, 'u1', 1]] as const) {
        const A = Y(P(r, u, r.v0), spec.wallTop), B = Y(P(r, u, r.v1), spec.wallTop), C = Y(P(r, u, vc), H);
        if (isB(key)) s.triF(A, B, C, spec.gableRgb ?? spec.wallRgb, spec.bid, spec.gableRgb ? trimFac : brickFac,
          [r.ax * sgn, 0, r.az * sgn], [0, spec.wallTop - spec.bottom, 2 * W, spec.wallTop - spec.bottom, W, H - spec.bottom]);
        const eu = sgn < 0 ? eu0 : eu1;
        const ea = Y(P(r, eu, ev0), ye), eb = Y(P(r, eu, ev1), ye), ec = Y(P(r, eu, vc), H);
        for (const [a2, b2] of [[ea, ec], [ec, eb]] as const) s.quadF(a2, b2, [b2[0], b2[1] - 0.24, b2[2]], [a2[0], a2[1] - 0.24, a2[2]], spec.trimRgb, spec.bid, trimFac, [r.ax * sgn, 0, r.az * sgn]);
      }
    }
    if (rl > 0.55 && !fitted) {
      // Folded ridge flashing uses the same roof map and sits just above the meeting of the slopes.
      const y = H + 0.035, d = 0.15, end = gable ? rl : Math.max(0, rl - d);
      const ridge = spec.roofRgb.map(c => c * 1.30);
      for (const side of [-1, 1]) {
        s.quadF(Y(P(r, uc - end, vc), y), Y(P(r, uc + end, vc), y),
          Y(P(r, uc + end, vc + d * side), y - d * pp), Y(P(r, uc - end, vc + d * side), y - d * pp),
          ridge, spec.bid, fac, up, [0, 0, end * 2, 0, end * 2, d, 0, d]);
      }
    }
    // fascia (white trim band under the eave edge) and soffit on the outer sides
    const fasciaH = 0.19;
    const edgesE: [number, number, 'u0' | 'u1' | 'v0' | 'v1', V3][] = [[0, 1, 'v0', [-r.bx, 0, -r.bz]], [1, 2, 'u1', [r.ax, 0, r.az]], [2, 3, 'v1', [r.bx, 0, r.bz]], [3, 0, 'u0', [-r.ax, 0, -r.az]]];
    for (const [i, j, key, n] of edgesE) {
      if (fitted) break;
      if (gable && (key === 'u0' || key === 'u1')) continue;
      if (!isB(key) && wings.length > 1) continue;
      const a = E[i], b = E[j];
      s.quadF(a, b, [b[0], b[1] - fasciaH, b[2]], [a[0], a[1] - fasciaH, a[2]], spec.trimRgb, spec.bid, trimFac, n);
      // soffit: from the eave edge back to the wall line, just under the fascia
      const inA = [a[0] - n[0] * ov, a[1] - fasciaH, a[2] - n[2] * ov], inB = [b[0] - n[0] * ov, b[1] - fasciaH, b[2] - n[2] * ov];
      s.quadF([a[0], a[1] - fasciaH, a[2]], [b[0], b[1] - fasciaH, b[2]], inB, inA, spec.trimRgb.map((c) => c * 0.72), spec.bid, trimFac, [0, -1, 0]);
    }
    // 3. dormers along both long slopes (outer sides only), clear of the hips
    if (spec.dormers && r.plan?.dormers !== false && rise >= 2.4 && W >= 4.1) {
      const margin = (gable ? 1.6 : W + 1.0), span = (r.u1 - r.u0) - 2 * margin;
      const n = span < 0 ? 0 : Math.min(spec.dormers, 1 + Math.floor(span / spec.dormerSpacing));
      for (const side of [-1, 1] as const) {
        const key = side < 0 ? 'v0' : 'v1';
        if (!fitted && !isB(key)) continue;
        spec.addDetail(() => {
          for (let k = 0; k < n; k++) {
            const u = n === 1 ? uc : r.u0 + margin + span * k / (n - 1);
            if (fitted) {
              const edge = side < 0 ? r.v0 : r.v1;
              if (inside(...P(r, u, edge + side * 2.6))) continue;
              const v = edge - side * .8;
              if (!inside(...P(r, u - .75, v)) || !inside(...P(r, u + .75, v))) continue;
            }
            dormer(s, r, u, side, spec, pp, fac, trimFac, plainFac);
            dormers++;
          }
        });
      }
    }
    // 4. chimneys on the ridge of the largest wing
    if (wi === 0 && spec.chimneys > 0 && rl > 1.5) {
      const count = Math.min(spec.chimneys, rl > 8 ? 2 : 1);
      spec.addDetail(() => {
        for (let k = 0; k < count; k++) {
          const u = count === 1 ? uc + rl * 0.55 : uc + (k ? 1 : -1) * rl * 0.8;
          chimney(s, r, u, vc + W * 0.25, H, spec, brickFac);
          chimneys++;
        }
      });
    }
  });
  if (fitted) {
    // Close the gable cuts and angled bays where roof planes cross the actual wall line.
    const profiles = wings.map(r => ({
      r, gable: (r.plan?.type ?? spec.type) === 'gable',
      pitch: Math.min(p, spec.maxRise / ((r.v1 - r.v0) / 2)),
    }));
    const sectionAt = (x: number, z: number) => {
      let rise = 0, roof = profiles[0];
      for (const profile of profiles) {
        const h = wingRun(profile.r, x, z, profile.gable) * profile.pitch;
        if (h > rise) { rise = h; roof = profile; }
      }
      return { rise, roof };
    };
    for (const ring of [poly.outer, ...poly.holes]) for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length, x = ring[i], z = ring[i + 1];
      const dx = ring[j] - x, dz = ring[j + 1] - z, len = Math.hypot(dx, dz);
      if (len < .01) continue;
      const nx = dz / len, nz = -dx / len;
      const sign = inside(x + dx / 2 + nx * .2, z + dz / 2 + nz * .2) ? -1 : 1;
      const count = Math.ceil(len / 1.4);
      for (let k = 0; k < count; k++) {
        const t0 = k / count, t1 = (k + 1) / count;
        const x0 = x + dx * t0, z0 = z + dz * t0, x1 = x + dx * t1, z1 = z + dz * t1;
        const h0 = sectionAt(x0, z0).rise, h1 = sectionAt(x1, z1).rise, y = spec.wallTop;
        if (Math.max(h0, h1) < .02) continue;
        const u0 = t0 * len, u1 = t1 * len, v = y - spec.bottom;
        const { gable, r } = sectionAt((x0 + x1) / 2, (z0 + z1) / 2).roof;
        const brick = gable && Math.abs(r.ax * nx + r.az * nz) > .95;
        s.quadF([x0, y, z0], [x1, y, z1], [x1, y + h1, z1], [x0, y + h0, z0],
          brick ? spec.gableRgb ?? spec.wallRgb : spec.roofRgb, spec.bid,
          brick ? (spec.gableRgb ? trimFac : brickFac) : fac, [nx * sign, 0, nz * sign],
          [u0, v, u1, v, u1, v + h1, u0, v + h0]);
      }
    }
  }
  return { ok: true, ridge: ridgeTop, wings: wings.length, dormers, chimneys, tris: s.tris - t0, crown };
}

function dormer(s: BSoup, r: Rect, u: number, side: -1 | 1, spec: RoofSpec, p: number, fac: readonly number[], trimFac: readonly number[], plainFac: readonly number[]) {
  const P = (uu: number, v: number, y: number): V3 => [r.cx + r.ax * uu + r.bx * v, y, r.cz + r.az * uu + r.bz * v];
  const wall = side < 0 ? r.v0 : r.v1, inward = -side;   // v direction from the wall towards the ridge
  const setback = 0.78, hw = 0.74, wallH = 1.36, rise = 0.43, ov = 0.14;
  const vf = wall + inward * setback, yf = spec.wallTop + p * setback; // dormer front sits on the slope
  const yTop = yf + wallH, yRidge = yTop + rise;
  const vBackEave = wall + inward * ((yTop - spec.wallTop) / p), vBackRidge = wall + inward * ((yRidge - spec.wallTop) / p);
  const out: V3 = [r.bx * side, 0, r.bz * side];
  const white = spec.trimRgb.map(c => c * 0.90), glass: V3 = [0.065, 0.092, 0.12];
  const sill = yf + 0.18, head = yTop - 0.14, half = 0.46, vPane = vf + inward * 0.11;
  const front = (a: number, b: number, y0: number, y1: number, rgb: V3, v = vf) =>
    s.quadF(P(u + a, v, y0), P(u + b, v, y0), P(u + b, v, y1), P(u + a, v, y1), rgb, spec.bid, plainFac, out);
  front(-hw, hw, yf - 0.08, sill, white);
  front(-hw, hw, head, yTop, white);
  front(-hw, -half, sill, head, white);
  front(half, hw, sill, head, white);
  front(-half, half, sill, head, glass, vPane);
  front(-0.023, 0.023, sill, head, white, vPane - inward * 0.012);
  front(-half, half, (sill + head) / 2 - 0.025, (sill + head) / 2 + 0.025, white, vPane - inward * 0.016);
  for (const side of [-1, 1]) {
    const x = u + side * half;
    s.quadF(P(x, vf, sill), P(x, vPane, sill), P(x, vPane, head), P(x, vf, head),
      white.map(c => c * 0.76), spec.bid, trimFac, [-side * r.ax, 0, -side * r.az]);
  }
  s.quadF(P(u - half, vf - inward * 0.08, sill), P(u + half, vf - inward * 0.08, sill),
    P(u + half, vPane, sill), P(u - half, vPane, sill), white, spec.bid, trimFac, [0, 1, 0]);
  s.quadF(P(u - half, vf, head), P(u + half, vf, head), P(u + half, vPane, head),
    P(u - half, vPane, head), white, spec.bid, trimFac, [0, -1, 0]);
  // front gable (pediment) and cheeks
  s.triF(P(u - hw - ov, vf, yTop), P(u + hw + ov, vf, yTop), P(u, vf, yRidge), white, spec.bid, trimFac, out);
  for (const sg of [-1, 1]) s.triF(P(u + sg * hw, vf, yf - 0.08), P(u + sg * hw, vf, yTop), P(u + sg * hw, vBackEave, yTop), white.map((c) => c * 0.9), spec.bid, plainFac, [r.ax * sg, 0, r.az * sg]);
  // small gable roof running back into the main slope
  const vfo = vf - inward * ov;
  for (const sg of [-1, 1]) {
    const eave = u + sg * (hw + ov);
    s.quadF(P(eave, vfo, yTop - 0.06), P(eave, vBackEave, yTop - 0.06), P(u, vBackRidge, yRidge), P(u, vfo, yRidge), spec.roofRgb, spec.bid, fac, [0, 1, 0], [0, 0, 2, 0, 2, 1, 0, 1]);
  }
}

function chimney(s: BSoup, r: Rect, u: number, v: number, H: number, spec: RoofSpec, brickFac: readonly number[]) {
  const P = (uu: number, vv: number, y: number): V3 => [r.cx + r.ax * uu + r.bx * vv, y, r.cz + r.az * uu + r.bz * vv];
  const hu = 0.55, hv = 0.35, y0 = H - 1.6, y1 = H + 1.5, rgb = spec.wallRgb.map((c) => c * 0.88);
  const sides: [number, number, number, number, V3][] = [[-hu, -hv, hu, -hv, [-r.bx, 0, -r.bz]], [hu, -hv, hu, hv, [r.ax, 0, r.az]], [hu, hv, -hu, hv, [r.bx, 0, r.bz]], [-hu, hv, -hu, -hv, [-r.ax, 0, -r.az]]];
  for (const [a, b, c, d, n] of sides) s.quadF(P(u + a, v + b, y0), P(u + c, v + d, y0), P(u + c, v + d, y1), P(u + a, v + b, y1), rgb, spec.bid, brickFac, n, [0, y0 - spec.bottom, 2 * hu, y0 - spec.bottom, 2 * hu, y1 - spec.bottom, 0, y1 - spec.bottom]);
  const cap: V3 = [0.62, 0.6, 0.57], e = 0.08, yc = y1 + 0.12;
  s.quadF(P(u - hu - e, v - hv - e, yc), P(u + hu + e, v - hv - e, yc), P(u + hu + e, v + hv + e, yc), P(u - hu - e, v + hv + e, yc), cap, spec.bid, [1, 3, 3, PLAIN, -1, 0, 0], [0, 1, 0]);
  for (const [a, b, c, d, n] of sides) s.quadF(P(u + a * 1.15, v + b * 1.2, y1), P(u + c * 1.15, v + d * 1.2, y1), P(u + c * 1.15, v + d * 1.2, yc), P(u + a * 1.15, v + b * 1.2, yc), cap, spec.bid, [1, 3, 3, PLAIN, -1, 0, 0], n);
}
