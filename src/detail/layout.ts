// Pure layout helpers: oriented bounding boxes, sport line markings, parking stall stripes, Mall lamp scatter.
// Everything produced here is INFERRED from an OSM outline + a tag; none of it is surveyed.
import { pip, mulberry32 } from '../geo';

export interface OBB { cx: number; cz: number; ux: number; uz: number; vx: number; vz: number; hl: number; hw: number }

/** Minimum-area oriented box of a flat [x,z,...] ring; u = long axis. */
export function obb(r: number[]): OBB {
  let best: OBB | null = null, bestA = Infinity;
  for (let i = 0; i < r.length; i += 2) {
    const j = (i + 2) % r.length, dx = r[j] - r[i], dz = r[j + 1] - r[i + 1], l = Math.hypot(dx, dz); if (l < 1e-6) continue;
    const ux = dx / l, uz = dz / l, vx = -uz, vz = ux;
    let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (let k = 0; k < r.length; k += 2) { const u = r[k] * ux + r[k + 1] * uz, v = r[k] * vx + r[k + 1] * vz; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const a = (u1 - u0) * (v1 - v0);
    if (a < bestA) {
      bestA = a; const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
      best = { cx: cu * ux + cv * vx, cz: cu * uz + cv * vz, ux, uz, vx, vz, hl: (u1 - u0) / 2, hw: (v1 - v0) / 2 };
    }
  }
  const b = best ?? { cx: r[0], cz: r[1], ux: 1, uz: 0, vx: 0, vz: 1, hl: 1, hw: 1 };
  if (b.hw > b.hl) return { cx: b.cx, cz: b.cz, ux: b.vx, uz: b.vz, vx: -b.ux, vz: -b.uz, hl: b.hw, hw: b.hl };
  return b;
}
const W = (b: OBB, u: number, v: number): [number, number] => [b.cx + u * b.ux + v * b.vx, b.cz + u * b.uz + v * b.vz];
const line = (b: OBB, ...uv: number[]) => { const o: number[] = []; for (let i = 0; i < uv.length; i += 2) o.push(...W(b, uv[i], uv[i + 1])); return o; };
const rect = (b: OBB, u0: number, v0: number, u1: number, v1: number) => line(b, u0, v0, u1, v0, u1, v1, u0, v1, u0, v0);
const circle = (b: OBB, u: number, v: number, r: number) => { const o: number[] = []; for (let i = 0; i <= 20; i++) { const a = (i / 20) * Math.PI * 2; o.push(...W(b, u + Math.cos(a) * r, v + Math.sin(a) * r)); } return o; };

/** Polylines (flat x,z) for a sport's court/pitch markings fitted to the outline's oriented box. Null if the sport has no layout. */
export function sportMarkings(sportTag: string | undefined, b: OBB): number[][] | null {
  const sport = (sportTag ?? '').split(';')[0], L = b.hl, Wd = b.hw, i = 0.3;
  const out: number[][] = [];
  if (['soccer', 'football', 'field_hockey', 'lacrosse', 'rugby', 'american_football'].includes(sport)) {
    out.push(rect(b, -L + i, -Wd + i, L - i, Wd - i), line(b, 0, -Wd + i, 0, Wd - i));
    if (sport === 'american_football') for (let k = 1; k < 12; k++) { if (k === 6) continue; const u = -L + (2 * L * k) / 12; out.push(line(b, u, -Wd + i, u, Wd - i)); }
    else {
      out.push(circle(b, 0, 0, Math.min(9.15, Wd * 0.3)));
      if (sport === 'soccer' || sport === 'football') for (const s of [-1, 1]) out.push(rect(b, s * (L - i), -Wd * 0.59, s * (L - i - L * 0.157), Wd * 0.59));
    }
    return out;
  }
  if (sport === 'basketball') {
    out.push(rect(b, -L + i, -Wd + i, L - i, Wd - i), line(b, 0, -Wd + i, 0, Wd - i), circle(b, 0, 0, Math.min(1.8, Wd * 0.12)));
    for (const s of [-1, 1]) out.push(rect(b, s * (L - i), -Wd * 0.33, s * (L - i - L * 0.21), Wd * 0.33));
    return out;
  }
  if (sport === 'tennis') {
    out.push(rect(b, -L + i, -Wd + i, L - i, Wd - i), line(b, 0, -Wd + i, 0, Wd - i), line(b, -L * 0.54, -Wd + i, -L * 0.54, Wd - i), line(b, L * 0.54, -Wd + i, L * 0.54, Wd - i), line(b, -L * 0.54, 0, L * 0.54, 0));
    return out;
  }
  if (['volleyball', 'beachvolleyball', 'pickleball', 'padel'].includes(sport)) return [rect(b, -L + i, -Wd + i, L - i, Wd - i), line(b, 0, -Wd + i, 0, Wd - i)];
  return null;
}

/** Running-track lane lines: the OSM ring plus two concentric rings scaled towards the centroid (~1.2 m lane spacing). */
export function trackLines(ring: number[], b: OBB): number[][] {
  const out: number[][] = [], close = (r: number[]) => [...r, r[0], r[1]];
  out.push(close(ring));
  for (const k of [1, 2]) { const s = 1 - (1.22 * k) / b.hw; if (s <= 0.3) break; const o: number[] = []; for (let i = 0; i < ring.length; i += 2) o.push(b.cx + (ring[i] - b.cx) * s, b.cz + (ring[i + 1] - b.cz) * s); out.push(close(o)); }
  return out;
}

export const NO_STALLS = new Set(['multi-storey', 'underground', 'street_side', 'rooftop', 'lane', 'carports', 'garage_boxes', 'layby']);
/** Stall stripes [x0,z0,x1,z1] for a surface lot: 2.6 m bay pitch, 5.2 m stalls, 6.2 m aisles, clipped to the outline. */
export function stallStripes(outer: number[], holes: number[][], b: OBB, blocked: (x: number, z: number) => boolean, stall?: (x: number, z: number, yaw: number) => void): number[][] {
  const inside = (x: number, z: number) => pip(x, z, outer) && !holes.some((h) => pip(x, z, h)) && !blocked(x, z);
  const out: number[][] = [];
  let v = -b.hw + 0.4, row = 0;
  while (v + 5.2 <= b.hw - 0.2 && out.length < 500) {
    let previous = -Infinity;
    for (let u = -b.hl + 1; u <= b.hl - 1; u += 2.6) {
      const a = W(b, u, v), c = W(b, u, v + 5.2), m = W(b, u, v + 2.6);
      if (!inside(a[0], a[1]) || !inside(c[0], c[1]) || !inside(m[0], m[1])) continue;
      out.push([a[0], a[1], c[0], c[1]]);
      if (u - previous < 2.7 && stall) {
        const [x, z] = W(b, (u + previous) / 2, v + 2.6);
        if (inside(x, z)) stall(x, z, Math.atan2(b.vx, b.vz) + (row % 2 === 0 ? 0 : Math.PI));
      }
      previous = u;
    }
    v += 5.2 + (row++ % 2 === 0 ? 0 : 6.2); // double-loaded: a pair of stall rows shares a back line, then an aisle
  }
  return out;
}

export interface Seg { ax: number; az: number; bx: number; bz: number }
/** Nearest line segment lookup on a 16 m hash grid. */
export class NearestLine {
  private cell = 16; private map = new Map<number, Seg[]>();
  private k = (gx: number, gz: number) => (gx + 4000) * 10000 + (gz + 4000);
  add(ax: number, az: number, bx: number, bz: number) {
    const s = { ax, az, bx, bz }, n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 8));
    const seen = new Set<number>();
    for (let i = 0; i <= n; i++) { const x = ax + ((bx - ax) * i) / n, z = az + ((bz - az) * i) / n; const k = this.k(Math.floor(x / this.cell), Math.floor(z / this.cell)); if (!seen.has(k)) { seen.add(k); (this.map.get(k) ?? this.map.set(k, []).get(k)!).push(s); } }
  }
  /** nearest point on any segment within maxD, plus the unit tangent there */
  query(x: number, z: number, maxD: number) {
    let best: { d: number; px: number; pz: number; tx: number; tz: number; ax: number; az: number } | null = null;
    const gx = Math.floor(x / this.cell), gz = Math.floor(z / this.cell), g = Math.ceil(maxD / this.cell);
    for (let i = -g; i <= g; i++) for (let j = -g; j <= g; j++) for (const s of this.map.get(this.k(gx + i, gz + j)) ?? []) {
      const dx = s.bx - s.ax, dz = s.bz - s.az, l2 = dx * dx + dz * dz || 1e-9, t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / l2));
      const px = s.ax + t * dx, pz = s.az + t * dz, d = Math.hypot(x - px, z - pz);
      if (d <= maxD && (!best || d < best.d)) { const l = Math.sqrt(l2); best = { d, px, pz, tx: dx / l, tz: dz / l, ax: s.ax, az: s.az }; }
    }
    return best;
  }
}

export { mulberry32 };
