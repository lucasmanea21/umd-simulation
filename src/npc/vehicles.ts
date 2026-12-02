// Cars and buses on the directed lane graph.
//   Routing: reverse Dijkstra trees towards sink lanes (parking lots, map-edge exits), cached.
//   Following: intelligent-driver model against the nearest vehicle ahead on the same lanes/turn, hard-clamped so a
//   following car never closes below 2 m. Intersections: one platoon (same entry + exit lane) holds a node at a time;
//   minor-road approaches stop first (stop sign), major ones only yield. Mapped crosswalks: stop while a walker is on them.
import type { VehGraph, Lane } from './graph';
import { hash32, rng } from './rng';

export interface Turn { a: number; b: number; node: number; pts: Float32Array; ys: Float32Array; acc: Float32Array; len: number; straight: boolean }
export interface Piece { lane: number; turn: Turn | null; from: number; to: number }
export interface Car {
  id: number; kind: 0 | 1 | 2; pieces: Piece[]; pi: number; s: number; seg: number; v: number; len: number; vmax: number;
  fade: number; fadeDir: number; wait: number; stuck: number; claim: number; brake: number;
  color: [number, number, number]; x: number; y: number; z: number; yaw: number; pitch: number; lastD: number;
  bus: { route: number; wp: number; dwell: number; retire: boolean } | null;
  /** hub/sink the car is heading for (debug) */
  sink: number;
}
interface Claim { a: number; b: number; cars: Set<Car>; since: number }

const COLORS = [0x9b3632, 0x38587a, 0xbfc4c6, 0x4c5051, 0xdcd6c7, 0x6f7776, 0x69795d, 0x856b51, 0x1c1c1e, 0xe8e8e6, 0x2c4f7c, 0x8a1c1c];
const toRgb = (h: number): [number, number, number] => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
export const CAR_LEN = [4.42, 4.73, 12];
const BUS_LIVERY: [number, number, number][] = [[0.75, 0.13, 0.12], [0.2, 0.22, 0.26]];

export interface BusRoute { name: string; wps: { lane: number; s: number }[] }

export class VehicleSystem {
  cars: Car[] = [];
  private serial = 0;
  private trees = new Map<number, ReturnType<VehGraph['tree']>>();
  private turns = new Map<number, Turn>();
  private claims = new Map<number, Claim>();
  private laneOcc = new Map<number, Car[]>();
  private turnOcc = new Map<Turn, Car[]>();
  private now = 0;
  busy: Uint8Array;
  routes: BusRoute[] = [];
  private srcNear: VehGraph['sources'] = [];
  private sinkNear: VehGraph['sinks'] = [];

  constructor(private g: VehGraph, private heightAt: (x: number, z: number) => number, crossings: number, private seed: number) {
    this.busy = new Uint8Array(crossings);
  }

  setCentre(cx: number, cz: number, r: number) {
    const d = (l: number, s: number) => { const p = this.pointAt(this.g.lanes[l], s); return Math.hypot(p[0] - cx, p[1] - cz); };
    this.srcNear = this.g.sources.filter((q) => d(q.lane, q.s) < r);
    this.sinkNear = this.g.sinks.filter((q) => d(q.lane, q.s) < r * 2.2);
  }

  tree(target: number) {
    let t = this.trees.get(target);
    if (!t) { t = this.g.tree(target); this.trees.set(target, t); if (this.trees.size > 96) this.trees.delete(this.trees.keys().next().value!); }
    return t;
  }

  pointAt(l: Lane | Turn, s: number, seg = 0): [number, number, number, number, number] {
    const acc = l.acc, p = l.pts; let i = Math.min(seg, acc.length - 2);
    if (acc[i] > s) i = 0;
    while (i < acc.length - 2 && acc[i + 1] < s) i++;
    const t = Math.max(0, Math.min(1, (s - acc[i]) / (acc[i + 1] - acc[i] || 1)));
    const dx = p[i * 2 + 2] - p[i * 2], dz = p[i * 2 + 3] - p[i * 2 + 1];
    return [p[i * 2] + dx * t, p[i * 2 + 1] + dz * t, i, dx, dz];
  }

  turn(a: number, b: number): Turn {
    const key = a * 65536 + b; let t = this.turns.get(key);
    if (t) return t;
    const A = this.g.lanes[a], B = this.g.lanes[b], n = A.pts.length;
    const p0 = [A.pts[n - 2], A.pts[n - 1]], p2 = [B.pts[0], B.pts[1]];
    const d1 = nrm(A.pts[n - 2] - A.pts[n - 4], A.pts[n - 1] - A.pts[n - 3]), d2 = nrm(B.pts[2] - B.pts[0], B.pts[3] - B.pts[1]);
    const gap = Math.hypot(p2[0] - p0[0], p2[1] - p0[1]);
    let c = [(p0[0] + p2[0]) / 2, (p0[1] + p2[1]) / 2];
    const den = d1[0] * d2[1] - d1[1] * d2[0];
    if (Math.abs(den) > 0.15) {
      const u = ((p2[0] - p0[0]) * d2[1] - (p2[1] - p0[1]) * d2[0]) / den;
      if (u > 0 && u < gap * 1.5) c = [p0[0] + d1[0] * u, p0[1] + d1[1] * u];
    } else if (d1[0] * d2[0] + d1[1] * d2[1] < 0) {
      c = [c[0] + d1[0] * 5, c[1] + d1[1] * 5]; // U-turn at a dead end
    }
    const N = Math.max(2, Math.min(10, Math.ceil(gap / 2) + 2)), pts = new Float32Array((N + 1) * 2), ys = new Float32Array(N + 1), acc = new Float32Array(N + 1);
    const ya = A.y[A.y.length - 1], yb = B.y[0];
    for (let i = 0; i <= N; i++) {
      const t = i / N, u = 1 - t;
      pts[i * 2] = u * u * p0[0] + 2 * u * t * c[0] + t * t * p2[0];
      pts[i * 2 + 1] = u * u * p0[1] + 2 * u * t * c[1] + t * t * p2[1];
      ys[i] = Number.isNaN(ya) || Number.isNaN(yb) ? NaN : ya + (yb - ya) * t;
      if (i) acc[i] = acc[i - 1] + Math.hypot(pts[i * 2] - pts[i * 2 - 2], pts[i * 2 + 1] - pts[i * 2 - 1]);
    }
    t = { a, b, node: A.to, pts, ys, acc, len: Math.max(0.1, acc[N]), straight: d1[0] * d2[0] + d1[1] * d2[1] > 0.85 };
    this.turns.set(key, t);
    return t;
  }

  route(l0: number, s0: number, l1: number, s1: number): Piece[] | null {
    const lanes = this.g.lanes;
    if (l0 === l1 && s1 > s0 + 3) return [{ lane: l0, turn: null, from: s0, to: s1 }];
    const tr = this.tree(l1), seq = [l0];
    let cur = l0;
    if (l0 === l1) { // loop around: leave by the best exit
      let best = -1, bd = Infinity; for (const o of lanes[l0].out) if (tr.dist[o] < bd) { bd = tr.dist[o]; best = o; }
      if (best < 0) return null; cur = best; seq.push(cur);
    }
    for (let guard = 0; cur !== l1; guard++) { const n = tr.next[cur]; if (n < 0 || guard > 400) return null; cur = n; seq.push(cur); }
    const pieces: Piece[] = [{ lane: l0, turn: null, from: s0, to: lanes[l0].len }];
    for (let i = 1; i < seq.length; i++) {
      const t = this.turn(seq[i - 1], seq[i]);
      pieces.push({ lane: -1, turn: t, from: 0, to: t.len });
      pieces.push({ lane: seq[i], turn: null, from: 0, to: i === seq.length - 1 ? s1 : lanes[seq[i]].len });
    }
    return pieces;
  }

  private newCar(R: () => number, kind: 0 | 1 | 2, pieces: Piece[], sink: number): Car {
    const c: Car = {
      id: this.serial++, kind, pieces, pi: 0, s: pieces[0].from, seg: 0, v: 0, len: CAR_LEN[kind], vmax: kind === 2 ? 0.85 : 0.88 + R() * 0.24,
      fade: 0, fadeDir: 1, wait: 0, stuck: 0, claim: -1, brake: 0,
      color: kind === 2 ? BUS_LIVERY[Math.floor(R() * 2)] : toRgb(COLORS[Math.floor(R() * COLORS.length)]),
      x: 0, y: 0, z: 0, yaw: 0, pitch: 0, lastD: 0, bus: null, sink,
    };
    return c;
  }

  /** Spawn a car: initial population (mid-route, faded in) or at a source (fade in). */
  spawnCar(slot: number, mid: boolean, keep: (x: number, z: number) => boolean): Car | null {
    const id = this.serial, R = rng(hash32(id, slot, this.seed, 11));
    for (let attempt = 0; attempt < 8; attempt++) {
      const src = mid ? this.g.sources[Math.floor(R() * this.g.sources.length)] : this.srcNear[Math.floor(R() * this.srcNear.length)];
      const sinks = mid ? this.g.sinks : this.sinkNear;
      if (!src || !sinks.length) return null;
      const sink = sinks[Math.floor(R() * sinks.length)];
      if (sink.lane === src.lane && sink.s <= src.s + 20) continue;
      const pieces = this.route(src.lane, src.s, sink.lane, sink.s); if (!pieces) continue;
      const c = this.newCar(R, R() < 0.55 ? 0 : 1, pieces, this.g.sinks.indexOf(sink));
      if (mid) {
        // place part-way along the route, on a lane piece near the player and clear of other cars
        const total = pieces.reduce((a, p) => a + p.to - p.from, 0);
        let placed = false;
        for (let k = 0; k < 6 && !placed; k++) {
          let s = R() * total * 0.85;
          for (let i = 0; i < pieces.length; i++) {
            const L = pieces[i].to - pieces[i].from;
            if (s < L) {
              if (pieces[i].turn) break;
              c.pi = i; c.s = pieces[i].from + s; this.place(c);
              placed = keep(c.x, c.z) && this.clear(c, 10);
              break;
            }
            s -= L;
          }
        }
        if (!placed) continue;
        c.fade = 1; c.fadeDir = 0; c.v = this.g.lanes[c.pieces[c.pi].lane].speed * c.vmax * 0.6;
      } else {
        c.pi = 0; c.s = pieces[0].from; this.place(c);
        if (!this.clear(c, 12)) continue;
      }
      this.serial = id + 1;
      this.cars.push(c);
      return c;
    }
    this.serial = id + 1;
    return null;
  }

  spawnBus(route: number, wp: number, mid: boolean): Car | null {
    const r = this.routes[route], from = r.wps[wp], to = r.wps[(wp + 1) % r.wps.length];
    const pieces = this.route(from.lane, from.s, to.lane, to.s); if (!pieces) return null;
    const R = rng(hash32(this.serial, route, wp, this.seed));
    const c = this.newCar(R, 2, pieces, -1);
    c.bus = { route, wp: (wp + 1) % r.wps.length, dwell: 0, retire: false };
    this.place(c);
    if (!this.clear(c, 16)) { this.serial--; return null; }
    if (mid) { c.fade = 1; c.fadeDir = 0; }
    this.cars.push(c);
    return c;
  }

  private clear(c: Car, r: number) {
    for (const o of this.cars) if (o !== c && Math.hypot(o.x - c.x, o.z - c.z) < r + (o.len + c.len) / 2 - 4.5) return false;
    return true;
  }

  /** Evaluate world position/heading of a car. */
  place(c: Car) {
    const p = c.pieces[c.pi], geo: Lane | Turn = p.turn ?? this.g.lanes[p.lane];
    const [x, z, seg, dx, dz] = this.pointAt(geo, c.s, c.seg);
    c.seg = seg; c.x = x; c.z = z;
    const ys = p.turn ? p.turn.ys : this.g.lanes[p.lane].y, y0 = ys[seg], y1 = ys[seg + 1];
    const l = Math.hypot(dx, dz) || 1, fx = dx / l, fz = dz / l, h = c.len * 0.38;
    if (Number.isNaN(y0) || Number.isNaN(y1)) {
      const yf = this.heightAt(x + fx * h, z + fz * h), yb = this.heightAt(x - fx * h, z - fz * h);
      c.y = (yf + yb) / 2; c.pitch = Math.atan2(yf - yb, 2 * h);
    } else {
      const t = Math.max(0, Math.min(1, (c.s - geo.acc[seg]) / (geo.acc[seg + 1] - geo.acc[seg] || 1)));
      c.y = y0 + (y1 - y0) * t + 0.3; c.pitch = 0;
    }
    c.yaw = Math.atan2(fx, fz);
  }

  private occupancy() {
    this.laneOcc.clear(); this.turnOcc.clear();
    for (const c of this.cars) {
      const p = c.pieces[c.pi];
      if (p.turn) (this.turnOcc.get(p.turn) ?? this.turnOcc.set(p.turn, []).get(p.turn)!).push(c);
      else (this.laneOcc.get(p.lane) ?? this.laneOcc.set(p.lane, []).get(p.lane)!).push(c);
    }
  }

  private release(c: Car) {
    if (c.claim < 0) return;
    const cl = this.claims.get(c.claim);
    if (cl) { cl.cars.delete(c); if (!cl.cars.size) this.claims.delete(c.claim); }
    c.claim = -1;
  }

  private tryClaim(c: Car, t: Turn) {
    const node = t.node, cl = this.claims.get(node);
    // room on the exit lane for this car
    let first = Infinity;
    for (const o of this.laneOcc.get(t.b) ?? []) first = Math.min(first, o.s - o.len / 2);
    for (const o of this.turnOcc.get(t) ?? []) if (o !== c) first = -Infinity;
    if (first < c.len + 2.5) return false;
    if (!cl) { this.claims.set(node, { a: t.a, b: t.b, cars: new Set([c]), since: this.now }); c.claim = node; return true; }
    if (cl.a === t.a && cl.b === t.b && cl.cars.size < 4 && this.now - cl.since < 7) { cl.cars.add(c); c.claim = node; return true; }
    return false;
  }

  /** One simulation step for all vehicles. Returns cars that finished (removed). */
  step(dt: number) {
    this.now += dt;
    this.occupancy();
    const lanes = this.g.lanes, nodes = this.g.nodes;
    const A = 1.7, B = 3.2, T = 1.25, S0 = 2.6;
    for (const c of this.cars) {
      const p0 = c.pieces[c.pi];
      const v0 = (p0.turn ? (p0.turn.straight ? lanes[p0.turn.b].speed * 0.8 : 4.6) : lanes[p0.lane].speed) * c.vmax;
      let gapCar = Infinity, vLead = 0, gapStop = Infinity;
      let acc = 0;
      for (let k = c.pi; k < c.pieces.length && acc < 90; k++) {
        const p = c.pieces[k], base = k === c.pi ? c.s : p.from;
        const occ = p.turn ? this.turnOcc.get(p.turn) : this.laneOcc.get(p.lane);
        if (occ) for (const o of occ) {
          if (o === c) continue;
          if (o.s < base || (k === c.pi && (o.s < c.s || (o.s === c.s && o.id < c.id)))) continue;
          if (!p.turn && o.s > p.to + o.len) continue;
          const gap = acc + o.s - base - (c.len + o.len) / 2;
          if (gap < gapCar) { gapCar = gap; vLead = o.v; }
        }
        // mapped crosswalks on this lane piece with someone on them
        if (!p.turn) for (const cr of lanes[p.lane].crossings) {
          if (cr.s < base + c.len / 2 + 0.5 || cr.s > p.to) continue;
          if (this.busy[cr.c]) { gapStop = Math.min(gapStop, acc + cr.s - base - c.len / 2 - 2); break; }
        }
        acc += p.to - base;
        const nx = c.pieces[k + 1];
        if (nx?.turn && c.claim !== nx.turn.node) {
          const dStop = acc - c.len / 2 - 0.3;
          gapStop = Math.min(gapStop, dStop);
          if (k === c.pi) {
            const lane = lanes[p.lane], nd = nodes[nx.turn.node];
            const mustStop = nd.deg >= 3 && (lane.rank < nd.rank || lane.rank <= 2);
            if (dStop < 1.5 && c.v < 0.4) c.wait += dt; else if (dStop > 6) c.wait = 0;
            const near = mustStop ? dStop < 1.5 && c.wait > 0.9 : dStop < c.v * c.v / (2 * B) + 9;
            if (near && this.tryClaim(c, nx.turn)) { gapStop = Infinity; c.wait = 0; acc = Infinity; }
          }
          break;
        }
        if (!nx && c.bus) gapStop = Math.min(gapStop, acc);
      }
      // intelligent driver model
      // stop lines are virtual obstacles: aim to halt ~0.4 m short of them rather than a full jam gap
      const stopGap = gapStop + S0 - 0.4, gap = Math.min(gapCar, stopGap), vl = gapCar <= stopGap ? vLead : 0;
      const sStar = S0 + Math.max(0, c.v * T + (c.v * (c.v - vl)) / (2 * Math.sqrt(A * B)));
      let a = A * (1 - (c.v / Math.max(0.1, v0)) ** 4) - (gap < Infinity ? A * (sStar / Math.max(0.05, gap)) ** 2 : 0);
      a = Math.max(-9, Math.min(A, a));
      c.brake = a < -0.6 || c.v < 0.3 ? 1 : 0;
      c.v = Math.max(0, c.v + a * dt);
      let ds = c.v * dt;
      if (gapCar < Infinity) ds = Math.min(ds, Math.max(0, gapCar - 2.05));
      if (gapStop < Infinity) ds = Math.min(ds, Math.max(0, gapStop + 0.2));
      if (ds < c.v * dt * 0.5) c.v = ds / dt;
      c.stuck = c.v < 0.1 ? c.stuck + dt : 0;
      // bus dwell at stops
      if (c.bus && c.bus.dwell > 0) { c.bus.dwell -= dt; ds = 0; c.v = 0; }
      c.s += ds;
      if (c.bus && c.pi === c.pieces.length - 1) c.s = Math.min(c.s, c.pieces[c.pi].to);
      // advance through pieces
      while (c.s >= c.pieces[c.pi].to && c.pi < c.pieces.length - 1) {
        const over = c.s - c.pieces[c.pi].to, wasTurn = !!c.pieces[c.pi].turn;
        c.pi++; c.seg = 0; c.s = c.pieces[c.pi].from + over;
        if (wasTurn) this.release(c);
      }
    }
    // finish / fade
    const done: Car[] = [];
    for (const c of this.cars) {
      if (c.fadeDir) { c.fade = Math.max(0, Math.min(1, c.fade + c.fadeDir * dt)); if (c.fadeDir > 0 && c.fade >= 1) c.fadeDir = 0; }
      const last = c.pi === c.pieces.length - 1, remain = c.pieces[c.pi].to - c.s;
      if (c.bus) {
        if (last && remain < 0.5 && c.bus.dwell <= 0) {
          if (c.bus.retire) { c.fadeDir = -1; }
          else {
            const r = this.routes[c.bus.route], to = r.wps[(c.bus.wp + 1) % r.wps.length], here = c.pieces[c.pi];
            const pieces = this.route(here.lane, c.s, to.lane, to.s);
            if (pieces) { c.pieces = pieces; c.pi = 0; c.seg = 0; c.s = pieces[0].from; c.bus.wp = (c.bus.wp + 1) % r.wps.length; c.bus.dwell = 7; }
            else c.fadeDir = -1;
          }
        }
      } else if (last && remain < 12 && c.fadeDir >= 0) c.fadeDir = -0.9;
      if (c.stuck > 30 && c.fadeDir >= 0) c.fadeDir = -1;          // safety valve for rare gridlocks
      if (c.fadeDir < 0 && c.fade <= 0) done.push(c);
      else if (!c.bus && last && remain <= 0.05) done.push(c);
    }
    for (const c of done) this.remove(c);
    return done.length;
  }

  remove(c: Car) {
    this.release(c);
    const i = this.cars.indexOf(c); if (i >= 0) this.cars.splice(i, 1);
  }

  /** Minimum bumper gap between consecutive cars on each lane (tests). */
  laneGaps() {
    this.occupancy();
    let min = Infinity, pairs = 0;
    for (const list of this.laneOcc.values()) {
      const l = [...list].sort((a, b) => a.s - b.s);
      for (let i = 1; i < l.length; i++) { pairs++; min = Math.min(min, l[i].s - l[i - 1].s - (l[i].len + l[i - 1].len) / 2); }
    }
    return { min, pairs };
  }
}
function nrm(dx: number, dz: number): [number, number] { const l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; }
