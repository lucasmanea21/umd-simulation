// Students (and cyclists) on the pedestrian graph. Each walker is a path parametric: a baked polyline from a door / lot / lawn
// to a hub along a cached Dijkstra tree, plus distance s(t). Only walkers near the camera are evaluated per frame.
import type { PedGraph, PedPlace } from './graph';
import { hash32, rng } from './rng';

export interface Walker {
  id: number; bike: boolean;
  pts: Float32Array; ys: Float32Array; acc: Float32Array; len: number;
  s: number; speed: number; seg: number; fade: number; fadeDir: number;
  phase: number; yaw: number; x: number; z: number; y: number; scale: number;
  shirt: [number, number, number]; pants: [number, number, number, number];
  /** index into pts where the off-graph door link ends / starts (for tests) */
  linkA: number; linkB: number;
  /** distance to the camera at the last evaluation */
  lastD: number;
}

const SHIRTS = [0xc8102e, 0xffd200, 0xf2f2f2, 0x1f2a44, 0x2f6f4f, 0x6a3d9a, 0x9aa5b1, 0x111111, 0xe07a2f, 0x3a7bd5, 0xb03060, 0x7a8b5a, 0xd9c7a7, 0x4a4a4a, 0x87ceeb, 0xa0522d];
const PANTS = [0x22324a, 0x2b3a55, 0x1a1a1a, 0x5b5b5b, 0xb59f7b, 0x3b4a6b, 0x6b5a4a, 0x2a2a2a];
const toRgb = (h: number): [number, number, number] => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];

export class WalkerSystem {
  walkers: Walker[] = [];
  private serial = 0;
  private hubs: { place: PedPlace; tree: { dist: Float32Array; prev: Int32Array } }[] = [];
  private hubCentre: [number, number] = [NaN, NaN];
  private origins: { places: PedPlace[]; cum: number[] } = { places: [], cum: [] };
  private bikeOrigins: { places: PedPlace[]; cum: number[] } = { places: [], cum: [] };
  private pendingHubs: PedPlace[] = [];
  treesBuilt = 0;

  constructor(private g: PedGraph, private opts: { hubs: number; spawnR: number; keepR: number; hubR: number; seed: number; inside: (x: number, z: number) => boolean }) {}

  /** Choose hubs around (cx, cz): a weighted deterministic sample of places (Efraimidis–Spirakis keys from place ids). */
  setCentre(cx: number, cz: number, immediate: boolean) {
    this.hubCentre = [cx, cz];
    const near = (list: PedPlace[], r: number) => list.filter((p) => Math.hypot(p.x - cx, p.z - cz) < r);
    const cand = near(this.g.places, this.opts.hubR);
    const keyed = cand.map((p) => ({ p, k: -Math.log((hash32(p.ref, p.node, this.opts.seed) + 1) / 4294967297) / p.weight })).sort((a, b) => a.k - b.k);
    const want = keyed.slice(0, this.opts.hubs).map((e) => e.p);
    const keep = this.hubs.filter((h) => want.includes(h.place));
    this.pendingHubs = want.filter((p) => !keep.some((h) => h.place === p));
    // keep old hubs until new ones exist (so walkers already en route stay valid); drop the farthest extras later
    if (immediate) { this.hubs = keep; while (this.pendingHubs.length) this.buildHub(); }
    // spawn more often close to the player so the visible crowd is denser than the far one
    const cum = (ps: PedPlace[]) => { let a = 0; return ps.map((p) => (a += p.weight * Math.max(0.25, 1 - (0.75 * Math.hypot(p.x - cx, p.z - cz)) / this.opts.spawnR))); };
    const o = near(this.g.places, this.opts.spawnR); this.origins = { places: o, cum: cum(o) };
    const b = [...near(this.g.racks, this.opts.spawnR), ...o.filter((p) => p.kind !== 'entrance')]; this.bikeOrigins = { places: b, cum: cum(b) };
  }
  private buildHub() {
    const p = this.pendingHubs.shift(); if (!p) return;
    this.hubs.push({ place: p, tree: this.g.tree(p.node, this.opts.hubR * 2) }); this.treesBuilt++;
    if (this.hubs.length > this.opts.hubs * 1.5) {
      const [cx, cz] = this.hubCentre;
      this.hubs.sort((a, b) => Math.hypot(a.place.x - cx, a.place.z - cz) - Math.hypot(b.place.x - cx, b.place.z - cz));
      this.hubs.length = Math.ceil(this.opts.hubs * 1.5);
    }
  }
  /** Incremental hub maintenance: re-centre when the player has moved far, build at most one tree per call. */
  maintain(px: number, pz: number) {
    if (!(Math.hypot(px - this.hubCentre[0], pz - this.hubCentre[1]) < 150)) this.setCentre(px, pz, false);
    this.buildHub();
  }

  private pick(list: { places: PedPlace[]; cum: number[] }, r: number) {
    const { places, cum } = list; if (!places.length) return null;
    const t = r * cum[cum.length - 1]; let lo = 0, hi = cum.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < t) lo = m + 1; else hi = m; }
    return places[lo];
  }

  /** Spawn one walker. `mid` places it part-way along its trip (initial population) instead of at its door. */
  spawn(slot: number, bike: boolean, mid: boolean): Walker | null {
    const id = this.serial++, R = rng(hash32(id, slot, this.opts.seed, bike ? 7 : 3));
    const g = this.g;
    for (let attempt = 0; attempt < 8; attempt++) {
      const o = this.pick(bike ? this.bikeOrigins : this.origins, R()); if (!o || !this.hubs.length) return null;
      const h = this.hubs[Math.floor(R() * this.hubs.length)];
      const d = h.tree.dist[o.node];
      if (!(d > (bike ? 120 : 40)) || !Number.isFinite(d) || h.place === o) continue;
      const nodes: number[] = []; let n = o.node, guard = 0;
      while (n >= 0 && guard++ < 5000) { nodes.push(n); if (n === h.place.node) break; n = h.tree.prev[n]; }
      if (nodes[nodes.length - 1] !== h.place.node) continue;
      const forward = R() < 0.5;
      const start = forward ? o : h.place, end = forward ? h.place : o;
      if (!forward) nodes.reverse();
      const offset = bike ? 0.6 + R() * 0.3 : (R() - 0.35) * 1.4;
      // the baked path (lateral offset included) must stay outside building footprints; else retry on the centreline
      let w = this.makeWalker(id, bike, start, end, nodes, R, offset);
      if (!this.clear(w)) { w = this.makeWalker(id, bike, start, end, nodes, R, 0); if (!this.clear(w)) continue; }
      if (mid) { w.s = R() * w.len * 0.9; w.fade = 1; w.fadeDir = 0; } else { w.fade = 0; w.fadeDir = 1; }
      this.walkers.push(w);
      return w;
    }
    return null;
  }

  private clear(w: Walker) {
    const p = w.pts;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const l = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]), n = Math.max(1, Math.ceil(l / 0.5));
      for (let k = 0; k <= n; k++) if (this.opts.inside(p[i] + ((p[i + 2] - p[i]) * k) / n, p[i + 1] + ((p[i + 3] - p[i + 1]) * k) / n)) return false;
    }
    return true;
  }

  private makeWalker(id: number, bike: boolean, a: PedPlace, b: PedPlace, nodes: number[], R: () => number, off: number): Walker {
    const g = this.g;
    const P: number[] = [], Y: number[] = [];
    const add = (x: number, z: number, y: number) => {
      const n = P.length; if (n && Math.hypot(P[n - 2] - x, P[n - 1] - z) < 0.05) return;
      P.push(x, z); Y.push(y);
    };
    add(a.x, a.z, NaN);
    const linkA = P.length / 2;
    // lateral lane offset (keep right-ish, varies per walker), applied at path vertices
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i], p = nodes[Math.max(0, i - 1)], q = nodes[Math.min(nodes.length - 1, i + 1)];
      let dx = g.x[q] - g.x[p], dz = g.z[q] - g.z[p]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      const o = i === 0 || i === nodes.length - 1 ? 0 : off;
      add(g.x[n] - dz * o, g.z[n] + dx * o, g.y[n]);
    }
    const linkB = P.length / 2 - 1;
    add(b.x, b.z, NaN);
    const pts = Float32Array.from(P), ys = Float32Array.from(Y), acc = new Float32Array(P.length / 2);
    for (let i = 1; i < acc.length; i++) acc[i] = acc[i - 1] + Math.hypot(pts[i * 2] - pts[i * 2 - 2], pts[i * 2 + 1] - pts[i * 2 - 1]);
    const tone = R();
    return {
      id, bike, pts, ys, acc, len: acc[acc.length - 1], s: 0, seg: 0, fade: 0, fadeDir: 1,
      speed: bike ? 3.6 + R() * 2 : 1.15 + R() * 0.45, phase: R() * 6.28, yaw: 0, x: pts[0], z: pts[1], y: 0,
      scale: bike ? 1 : 0.9 + R() * 0.18,
      shirt: toRgb(SHIRTS[Math.floor(R() * SHIRTS.length)]),
      pants: [...toRgb(PANTS[Math.floor(R() * PANTS.length)]), tone * tone] as [number, number, number, number],
      linkA, linkB, lastD: 0,
    };
  }

  /** Advance one walker by dt and evaluate its position. Returns false when it reached its destination. */
  step(w: Walker, dt: number, evaluate: boolean, heightAt: (x: number, z: number) => number) {
    w.s += w.speed * dt;
    if (w.fadeDir) { w.fade = Math.max(0, Math.min(1, w.fade + w.fadeDir * dt * 0.8)); if (w.fadeDir > 0 && w.fade >= 1) w.fadeDir = 0; }
    if (w.s >= w.len - 2.2 && w.fadeDir >= 0) w.fadeDir = -1.6;           // fade out while stepping through the door
    if (w.s >= w.len) { w.s = w.len; return false; }
    if (w.fadeDir < 0 && w.fade <= 0) return false;
    if (!evaluate) return true;
    const acc = w.acc; let i = w.seg;
    while (i < acc.length - 2 && acc[i + 1] < w.s) i++;
    w.seg = i;
    const t = (w.s - acc[i]) / (acc[i + 1] - acc[i] || 1), p = w.pts;
    const dx = p[i * 2 + 2] - p[i * 2], dz = p[i * 2 + 3] - p[i * 2 + 1];
    w.x = p[i * 2] + dx * t; w.z = p[i * 2 + 1] + dz * t;
    const y0 = w.ys[i], y1 = w.ys[i + 1];
    w.y = Number.isNaN(y0) || Number.isNaN(y1) ? heightAt(w.x, w.z) : y0 + (y1 - y0) * t;
    const target = Math.atan2(dx, dz);
    let d = target - w.yaw; d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
    w.yaw += d * (dt === 0 ? 1 : Math.min(1, dt * 7));
    w.phase += (w.speed / (w.bike ? 2.2 : 1.45)) * Math.PI * 2 * dt;
    return true;
  }
  /** Position at the walker's current s without advancing (initial snapshot / tests). */
  peek(w: Walker, heightAt: (x: number, z: number) => number) { const sp = w.speed; w.speed = 0; this.step(w, 0, true, heightAt); w.speed = sp; }
}
