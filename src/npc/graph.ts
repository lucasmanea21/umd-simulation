// Navigation graphs for NPCs, built at load from world data (no server, deterministic).
//   Pedestrian graph: footway/path/pedestrian/steps/cycleway polylines, snapped at shared and near-coincident vertices,
//   T-junction endpoints split into the segment they touch, segments inside building footprints dropped, small components dropped.
//   Vehicle graph: vehicular roads -> chains between intersections -> directed right-hand lanes offset from the centreline,
//   trimmed back at intersections and joined by turn connectors built on demand.
import type { World, Road } from '../world';
import type { CollisionGrid } from '../buildings';

export const PED_HW = new Set(['footway', 'path', 'pedestrian', 'steps', 'cycleway']);
export const VEH_HW = ['primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'service'];
const VEH_RANK: Record<string, number> = { primary: 5, secondary: 4, tertiary: 3, unclassified: 2, residential: 2, service: 1 };
const VEH_COST: Record<string, number> = { primary: 0.75, secondary: 0.8, tertiary: 0.85, unclassified: 1, residential: 1.15, service: 1.7 };
export const VEH_SPEED: Record<string, number> = { primary: 13, secondary: 12, tertiary: 11, unclassified: 9, residential: 8.5, service: 5.5 };

// ---------------------------------------------------------------- spatial hash of points / segments
class Hash<T> {
  private m = new Map<number, T[]>();
  constructor(private cell: number) {}
  private k(i: number, j: number) { return (i + 4096) * 8192 + (j + 4096); }
  add(x: number, z: number, v: T) { const k = this.k(Math.floor(x / this.cell), Math.floor(z / this.cell)); (this.m.get(k) ?? this.m.set(k, []).get(k)!).push(v); }
  addBox(x0: number, z0: number, x1: number, z1: number, v: T) {
    for (let i = Math.floor(x0 / this.cell); i <= Math.floor(x1 / this.cell); i++) for (let j = Math.floor(z0 / this.cell); j <= Math.floor(z1 / this.cell); j++) {
      const k = this.k(i, j); (this.m.get(k) ?? this.m.set(k, []).get(k)!).push(v);
    }
  }
  near(x: number, z: number, r: number, f: (v: T) => void) {
    for (let i = Math.floor((x - r) / this.cell); i <= Math.floor((x + r) / this.cell); i++) for (let j = Math.floor((z - r) / this.cell); j <= Math.floor((z + r) / this.cell); j++) {
      const a = this.m.get(this.k(i, j)); if (a) for (const v of a) f(v);
    }
  }
}
function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1e-9, t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
  return { d: Math.hypot(px - ax - t * dx, pz - az - t * dz), t };
}

// ---------------------------------------------------------------- generic network from polylines
interface Line { pts: number[]; bridge: boolean; tag: number }
interface Net { x: number[]; z: number[]; segA: number[]; segB: number[]; segTag: number[]; bridgeY: Map<number, number> }

/** Snap endpoints to nearby vertices (< snap m) or split the touched segment (T-junction), then dedupe vertices on a 0.1 m key. */
function buildNet(lines: Line[], snap: number, heightAt: (x: number, z: number) => number): Net {
  const segs = new Hash<[number, number]>(16);
  const verts = new Hash<[number, number]>(8);
  lines.forEach((l, li) => {
    for (let i = 0; i < l.pts.length; i += 2) verts.add(l.pts[i], l.pts[i + 1], [li, i]);
    for (let i = 0; i + 3 < l.pts.length; i += 2) segs.addBox(Math.min(l.pts[i], l.pts[i + 2]), Math.min(l.pts[i + 1], l.pts[i + 3]), Math.max(l.pts[i], l.pts[i + 2]), Math.max(l.pts[i + 1], l.pts[i + 3]), [li, i]);
  });
  const splits = new Map<number, { i: number; t: number; x: number; z: number }[]>();
  lines.forEach((l, li) => {
    for (const end of [0, l.pts.length - 2]) {
      const x = l.pts[end], z = l.pts[end + 1];
      // already shares an exact vertex with another line -> fine
      let best = Infinity, bx = 0, bz = 0, shared = false;
      verts.near(x, z, snap, ([lj, j]) => {
        if (lj === li) return;
        const L = lines[lj].pts, d = Math.hypot(L[j] - x, L[j + 1] - z);
        if (d < 0.05) shared = true;
        else if (d < best) { best = d; bx = L[j]; bz = L[j + 1]; }
      });
      if (shared) continue;
      if (best < snap) { l.pts[end] = bx; l.pts[end + 1] = bz; continue; }
      let sb = Infinity, hit: { lj: number; i: number; t: number } | null = null;
      segs.near(x, z, snap, ([lj, i]) => {
        if (lj === li) return;
        const L = lines[lj].pts, r = segDist(x, z, L[i], L[i + 1], L[i + 2], L[i + 3]);
        if (r.d < snap && r.d < sb && r.t > 0.001 && r.t < 0.999) { sb = r.d; hit = { lj, i, t: r.t }; }
      });
      if (hit) {
        const { lj, i, t } = hit as { lj: number; i: number; t: number }, L = lines[lj].pts;
        const px = L[i] + (L[i + 2] - L[i]) * t, pz = L[i + 1] + (L[i + 3] - L[i + 1]) * t;
        (splits.get(lj) ?? splits.set(lj, []).get(lj)!).push({ i, t, x: px, z: pz });
        l.pts[end] = px; l.pts[end + 1] = pz;
      }
    }
  });
  for (const [lj, sp] of splits) {
    const L = lines[lj].pts, out: number[] = [];
    sp.sort((a, b) => a.i - b.i || a.t - b.t);
    let k = 0;
    for (let i = 0; i < L.length; i += 2) {
      out.push(L[i], L[i + 1]);
      while (k < sp.length && sp[k].i === i) { out.push(sp[k].x, sp[k].z); k++; }
    }
    lines[lj].pts = out;
  }
  const id = new Map<number, number>(), x: number[] = [], z: number[] = [];
  const node = (px: number, pz: number) => {
    const key = Math.round(px * 10) * 1e6 + Math.round(pz * 10);
    let n = id.get(key); if (n === undefined) { n = x.length; id.set(key, n); x.push(px); z.push(pz); }
    return n;
  };
  const segA: number[] = [], segB: number[] = [], segTag: number[] = [], bridgeY = new Map<number, number>();
  lines.forEach((l, li) => {
    const n = l.pts.length / 2; if (n < 2) return;
    let total = 0; const acc = [0];
    for (let i = 1; i < n; i++) { total += Math.hypot(l.pts[i * 2] - l.pts[i * 2 - 2], l.pts[i * 2 + 1] - l.pts[i * 2 - 1]); acc.push(total); }
    const y0 = heightAt(l.pts[0], l.pts[1]), y1 = heightAt(l.pts[n * 2 - 2], l.pts[n * 2 - 1]);
    let prev = node(l.pts[0], l.pts[1]);
    for (let i = 1; i < n; i++) {
      const cur = node(l.pts[i * 2], l.pts[i * 2 + 1]);
      if (l.bridge && i < n - 1) bridgeY.set(cur, y0 + (y1 - y0) * (acc[i] / (total || 1)));
      if (cur !== prev) { segA.push(prev); segB.push(cur); segTag.push(li); }
      prev = cur;
    }
    void li;
  });
  return { x, z, segA, segB, segTag, bridgeY };
}

/** True if a straight segment passes through a building collider (sampled every `step` m, ends shrunk by `trim`). */
function blocked(grid: CollisionGrid, ax: number, az: number, bx: number, bz: number, r: number, step = 1.5, trim = 0) {
  const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(len / step));
  for (let k = 0; k <= n; k++) {
    let t = k / n;
    if (trim > 0 && len > 0) t = Math.min(1 - trim / len, Math.max(trim / len, t));
    if (grid.hit(ax + (bx - ax) * t, az + (bz - az) * t, r)) return true;
  }
  return false;
}

function components(n: number, a: number[], b: number[]) {
  const p = new Int32Array(n).map((_, i) => i);
  const find = (i: number): number => { while (p[i] !== i) { p[i] = p[p[i]]; i = p[i]; } return i; };
  for (let k = 0; k < a.length; k++) { const ra = find(a[k]), rb = find(b[k]); if (ra !== rb) p[ra] = rb; }
  const comp = new Int32Array(n), size = new Map<number, number>();
  for (let i = 0; i < n; i++) { comp[i] = find(i); size.set(comp[i], (size.get(comp[i]) ?? 0) + 1); }
  return { comp, size };
}

// ---------------------------------------------------------------- binary heap (min) on typed arrays
class Heap {
  private k: Int32Array; private v: Float64Array; n = 0;
  constructor(cap: number) { this.k = new Int32Array(cap); this.v = new Float64Array(cap); }
  push(key: number, val: number) {
    if (this.n === this.k.length) { const k = new Int32Array(this.n * 2); k.set(this.k); this.k = k; const v = new Float64Array(this.n * 2); v.set(this.v); this.v = v; }
    let i = this.n++;
    while (i > 0) { const p = (i - 1) >> 1; if (this.v[p] <= val) break; this.k[i] = this.k[p]; this.v[i] = this.v[p]; i = p; }
    this.k[i] = key; this.v[i] = val;
  }
  pop(): number {
    const top = this.k[0], key = this.k[--this.n], val = this.v[this.n];
    let i = 0;
    for (;;) {
      let c = 2 * i + 1; if (c >= this.n) break;
      if (c + 1 < this.n && this.v[c + 1] < this.v[c]) c++;
      if (this.v[c] >= val) break;
      this.k[i] = this.k[c]; this.v[i] = this.v[c]; i = c;
    }
    this.k[i] = key; this.v[i] = val;
    return top;
  }
  topVal() { return this.v[0]; }
}

// ================================================================ pedestrian graph
export interface PedPlace { kind: 'entrance' | 'parking' | 'area' | 'rack'; x: number; z: number; node: number; weight: number; ref: number; name?: string }
export interface PedGraph {
  n: number; x: Float32Array; z: Float32Array; y: Float32Array; comp: Int32Array;
  adj: Int32Array; adjStart: Int32Array; adjLen: Float32Array; adjBike: Uint8Array;
  edges: number; edgeA: Int32Array; edgeB: Int32Array;
  places: PedPlace[]; racks: PedPlace[];
  /** Footpath polylines actually used (for tests). */
  lines: number[][];
  tree(root: number, maxDist: number): { dist: Float32Array; prev: Int32Array };
}

export function buildPedGraph(world: World, grid: CollisionGrid, heightAt: (x: number, z: number) => number): PedGraph {
  const roads = world.roads.filter((r) => PED_HW.has(r.hw) && r.pts.length >= 4);
  const lines: Line[] = roads.map((r, i) => ({ pts: r.pts.slice(), bridge: !!r.bridge, tag: i }));
  const net = buildNet(lines, 1.5, heightAt);
  // drop segments that cross building footprints (indoor corridors, mapped passages through buildings)
  const A: number[] = [], B: number[] = [], bike: number[] = [];
  for (let k = 0; k < net.segA.length; k++) {
    const a = net.segA[k], b = net.segB[k];
    if (blocked(grid, net.x[a], net.z[a], net.x[b], net.z[b], 0, 1.5)) continue;
    A.push(a); B.push(b);
    const r = roads[lines[net.segTag[k]].tag];
    bike.push(r.hw === 'steps' ? 0 : 1);
  }
  const N = net.x.length;
  const { comp, size } = components(N, A, B);
  let largest = 0; for (const s of size.values()) largest = Math.max(largest, s);
  const keep = (n: number) => (size.get(comp[n]) ?? 0) >= Math.max(40, largest * 0.02);
  const deg = new Int32Array(N);
  const ka: number[] = [], kb: number[] = [], kbike: number[] = [];
  for (let k = 0; k < A.length; k++) if (keep(A[k])) { ka.push(A[k]); kb.push(B[k]); kbike.push(bike[k]); deg[A[k]]++; deg[B[k]]++; }
  // compact node ids
  const remap = new Int32Array(N).fill(-1); let n = 0;
  for (let i = 0; i < N; i++) if (deg[i] > 0) remap[i] = n++;
  const x = new Float32Array(n), z = new Float32Array(n), y = new Float32Array(n).fill(NaN), cp = new Int32Array(n);
  for (let i = 0; i < N; i++) if (remap[i] >= 0) { const j = remap[i]; x[j] = net.x[i]; z[j] = net.z[i]; cp[j] = comp[i]; const by = net.bridgeY.get(i); if (by !== undefined) y[j] = by; }
  const adjStart = new Int32Array(n + 1);
  for (let k = 0; k < ka.length; k++) { adjStart[remap[ka[k]] + 1]++; adjStart[remap[kb[k]] + 1]++; }
  for (let i = 0; i < n; i++) adjStart[i + 1] += adjStart[i];
  const fill = adjStart.slice(0, n), adj = new Int32Array(adjStart[n]), adjLen = new Float32Array(adjStart[n]), adjBike = new Uint8Array(adjStart[n]);
  const edgeA = new Int32Array(ka.length), edgeB = new Int32Array(ka.length);
  for (let k = 0; k < ka.length; k++) {
    const a = remap[ka[k]], b = remap[kb[k]], l = Math.hypot(x[a] - x[b], z[a] - z[b]);
    edgeA[k] = a; edgeB[k] = b;
    adj[fill[a]] = b; adjLen[fill[a]] = l; adjBike[fill[a]++] = kbike[k];
    adj[fill[b]] = a; adjLen[fill[b]] = l; adjBike[fill[b]++] = kbike[k];
  }
  const nodes = new Hash<number>(20);
  for (let i = 0; i < n; i++) nodes.add(x[i], z[i], i);
  const nearestNodes = (px: number, pz: number, r: number) => {
    const out: { i: number; d: number }[] = [];
    nodes.near(px, pz, r, (i) => { const d = Math.hypot(x[i] - px, z[i] - pz); if (d <= r) out.push({ i, d }); });
    return out.sort((p, q) => p.d - q.d);
  };
  // ---- places: building entrances (door point just outside the wall), parking lots, named open areas, bike racks
  const places: PedPlace[] = [];
  for (const e of world.detail.entrances) {
    const a = (e.angle * Math.PI) / 180, nx = Math.cos(a), nz = Math.sin(a);
    let px = e.x + nx * 0.8, pz = e.z + nz * 0.8;
    if (grid.hit(px, pz, 0.15)) { px = e.x + nx * 1.6; pz = e.z + nz * 1.6; if (grid.hit(px, pz, 0.15)) continue; }
    const cand = nearestNodes(px, pz, 40).slice(0, 8).find(({ i }) => !blocked(grid, px, pz, x[i], z[i], 0.1, 1));
    if (!cand) continue;
    places.push({ kind: 'entrance', x: px, z: pz, node: cand.i, weight: e.kind === 1 ? 2 : e.kind === 2 ? 0.3 : e.kind >= 3 ? 0.4 : 1, ref: e.id });
  }
  const centroid = (r: number[]) => { let cx = 0, cz = 0; for (let i = 0; i < r.length; i += 2) { cx += r[i]; cz += r[i + 1]; } return [cx / (r.length / 2), cz / (r.length / 2)]; };
  for (const a of world.areas) {
    if (a.kind === 'parking') {
      const [cx, cz] = centroid(a.poly.outer), c = nearestNodes(cx, cz, 90)[0];
      if (c) places.push({ kind: 'parking', x: x[c.i], z: z[c.i], node: c.i, weight: Math.min(2.5, 0.4 + (a.cap ?? 60) / 150), ref: a.id, name: a.name });
    } else if (a.name && (a.kind === 'grass' || a.kind === 'park')) {
      const [cx, cz] = centroid(a.poly.outer);
      nearestNodes(cx, cz, 120).filter((_, k) => k % 5 === 0).slice(0, 6).forEach((c) =>
        places.push({ kind: 'area', x: x[c.i], z: z[c.i], node: c.i, weight: 1.2, ref: a.id, name: a.name }));
    }
  }
  const racks: PedPlace[] = [];
  for (const p of world.detail.bikeRacks) {
    const c = nearestNodes(p.x, p.z, 25)[0];
    if (c) racks.push({ kind: 'rack', x: x[c.i], z: z[c.i], node: c.i, weight: 1, ref: p.id });
  }
  const heap = new Heap(1024);
  return {
    n, x, z, y, comp: cp, adj, adjStart, adjLen, adjBike, edges: ka.length, edgeA, edgeB, places, racks,
    lines: roads.map((r) => r.pts),
    /** Dijkstra tree from `root`, bounded by path length: prev[] points one step closer to root. */
    tree(root: number, maxDist: number) {
      const dist = new Float32Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), done = new Uint8Array(n);
      dist[root] = 0; heap.n = 0; heap.push(root, 0);
      while (heap.n) {
        const u = heap.pop(); if (done[u]) continue; done[u] = 1;
        const du = dist[u]; if (du > maxDist) break;
        for (let k = adjStart[u]; k < adjStart[u + 1]; k++) {
          const v = adj[k], dv = du + adjLen[k];
          if (dv < dist[v]) { dist[v] = dv; prev[v] = u; heap.push(v, dv); }
        }
      }
      return { dist, prev };
    },
  };
}

// ================================================================ vehicle graph
export interface Lane {
  id: number; chain: number; dir: 1 | -1; from: number; to: number;
  /** offset polyline (x,z pairs), y per point (NaN = terrain), cumulative length */
  pts: Float32Array; y: Float32Array; acc: Float32Array; len: number;
  /** centreline polyline of the same stretch and the lateral offset used (for tests) */
  offset: number; hw: string; rank: number; speed: number; cost: number; name?: string;
  out: number[]; in: number[]; ok: boolean; reverse: number;
  /** distances along the lane where mapped crossings cut it */
  crossings: { s: number; c: number }[];
}
export interface VehGraph {
  nodes: { x: number; z: number; deg: number; rank: number; trim: number }[];
  lanes: Lane[]; chains: number;
  sources: { lane: number; s: number; kind: 'boundary' | 'parking'; ref: number }[];
  sinks: { lane: number; s: number; kind: 'boundary' | 'parking'; ref: number }[];
  /** Reverse Dijkstra over lanes towards `target` (cost to reach target's start); next[] = following lane. */
  tree(target: number): { dist: Float32Array; next: Int32Array };
  turnCost(a: number, b: number): number;
  nearestLane(x: number, z: number, filter?: (l: Lane) => boolean): { lane: number; s: number; d: number } | null;
}

function laneOffset(r: Road, twoWay: boolean) {
  const lanes = r.lanes ?? (r.w >= 6.5 ? 2 : 1);
  const laneW = Math.max(2.6, Math.min(3.8, (r.w - (r.hw === 'service' ? 0 : 1)) / lanes));
  if (twoWay) return Math.max(1.05, Math.min(r.w / 4, lanes >= 4 ? laneW * 1.5 : laneW / 2 + 0.2));
  return lanes > 1 ? ((lanes - 1) / 2) * laneW : 0;
}

export function buildVehGraph(world: World, grid: CollisionGrid, heightAt: (x: number, z: number) => number): VehGraph {
  const roads = world.roads.filter((r) => VEH_RANK[r.hw] && r.pts.length >= 4);
  const lines: Line[] = roads.map((r, i) => ({ pts: r.pts.slice(), bridge: !!r.bridge, tag: i }));
  const net = buildNet(lines, 1.0, heightAt);
  const N = net.x.length;
  // segments: drop those through buildings (garages, covered drives)
  type Seg = { a: number; b: number; road: Road; fwd: boolean; bwd: boolean };
  const segs: Seg[] = [];
  const nodeSegs: number[][] = Array.from({ length: N }, () => []);
  for (let k = 0; k < net.segA.length; k++) {
    const a = net.segA[k], b = net.segB[k], road = roads[lines[net.segTag[k]].tag];
    if (blocked(grid, net.x[a], net.z[a], net.x[b], net.z[b], 0, 2)) continue;
    const one = !!(road as Road & { oneway?: number }).oneway;
    nodeSegs[a].push(segs.length); nodeSegs[b].push(segs.length);
    segs.push({ a, b, road, fwd: true, bwd: !one });
  }
  const { comp, size } = components(N, segs.map((s) => s.a), segs.map((s) => s.b));
  let largest = 0; for (const s of size.values()) largest = Math.max(largest, s);
  const alive = (n: number) => (size.get(comp[n]) ?? 0) >= Math.max(20, largest * 0.03);
  const deg = (n: number) => nodeSegs[n].length;
  // ---- chains between non-degree-2 nodes
  const used = new Uint8Array(segs.length);
  const chains: { nodes: number[]; segs: number[]; fwd: boolean; bwd: boolean }[] = [];
  const walk = (start: number, s0: number) => {
    const nodes = [start], cs: number[] = [];
    let cur = start, s = s0, fwd = true, bwd = true;
    for (;;) {
      used[s] = 1; cs.push(s);
      const sg = segs[s], next = sg.a === cur ? sg.b : sg.a, along = sg.a === cur;
      fwd &&= along ? sg.fwd : sg.bwd; bwd &&= along ? sg.bwd : sg.fwd;
      nodes.push(next); cur = next;
      if (deg(cur) !== 2 || cur === start) break;
      const ns = nodeSegs[cur].find((t) => t !== s)!; if (used[ns]) break; s = ns;
    }
    chains.push({ nodes, segs: cs, fwd, bwd });
  };
  for (let n = 0; n < N; n++) if (deg(n) !== 2 && alive(n)) for (const s of nodeSegs[n]) if (!used[s]) walk(n, s);
  for (let s = 0; s < segs.length; s++) if (!used[s] && alive(segs[s].a)) walk(segs[s].a, s);
  // ---- graph nodes (chain ends)
  const gid = new Map<number, number>();
  const nodes: VehGraph['nodes'] = [];
  const gnode = (n: number) => { let g = gid.get(n); if (g === undefined) { g = nodes.length; gid.set(n, g); nodes.push({ x: net.x[n], z: net.z[n], deg: deg(n), rank: 0, trim: 0 }); } return g; };
  for (const c of chains) for (const e of [c.nodes[0], c.nodes[c.nodes.length - 1]]) {
    const g = gnode(e), r = segs[c.segs[e === c.nodes[0] ? 0 : c.segs.length - 1]].road;
    nodes[g].rank = Math.max(nodes[g].rank, VEH_RANK[r.hw]);
    if (deg(e) >= 3) nodes[g].trim = Math.max(nodes[g].trim, Math.min(10, Math.max(3.5, r.w / 2 + 2)));
  }
  // ---- lanes
  const lanes: Lane[] = [];
  const nameOf = (c: typeof chains[number]) => {
    const cnt = new Map<string, number>(); for (const s of c.segs) { const nm = segs[s].road.name; if (nm) cnt.set(nm, (cnt.get(nm) ?? 0) + 1); }
    let best: string | undefined, m = 0; for (const [k, v] of cnt) if (v > m) { m = v; best = k; } return best;
  };
  chains.forEach((c, ci) => {
    const twoWay = c.fwd && c.bwd, name = nameOf(c);
    const best = c.segs.reduce((b, s) => (VEH_RANK[segs[s].road.hw] > VEH_RANK[b.hw] ? segs[s].road : b), segs[c.segs[0]].road);
    for (const dir of [1, -1] as const) {
      if (dir === 1 ? !c.fwd : !c.bwd) continue;
      const ns = dir === 1 ? c.nodes : [...c.nodes].reverse(), ss = dir === 1 ? c.segs : [...c.segs].reverse();
      const m = ns.length;
      const offs = ss.map((s) => laneOffset(segs[s].road, twoWay));
      const P: number[] = [], Y: number[] = [];
      for (let i = 0; i < m; i++) {
        const ax = net.x[ns[Math.max(0, i - 1)]], az = net.z[ns[Math.max(0, i - 1)]], bx = net.x[ns[Math.min(m - 1, i + 1)]], bz = net.z[ns[Math.min(m - 1, i + 1)]];
        // segment normals before/after this vertex (right-hand: (-dz, dx) in this x-east/z-south frame)
        const n1 = i > 0 ? norm(net.x[ns[i]] - ax, net.z[ns[i]] - az) : null, n2 = i < m - 1 ? norm(bx - net.x[ns[i]], bz - net.z[ns[i]]) : null;
        const o = i === 0 ? offs[0] : i === m - 1 ? offs[m - 2] : (offs[i - 1] + offs[i]) / 2;
        let nx: number, nz: number;
        if (n1 && n2) { const sx = -n1[1] - n2[1], sz = n1[0] + n2[0], l = Math.hypot(sx, sz) || 1, cos = Math.max(0.5, (sx / l) * -n2[1] + (sz / l) * n2[0]); nx = sx / l / cos; nz = sz / l / cos; }
        else { const d = (n1 ?? n2)!; nx = -d[1]; nz = d[0]; }
        P.push(net.x[ns[i]] + nx * o, net.z[ns[i]] + nz * o);
        Y.push(net.bridgeY.get(ns[i]) ?? NaN);
      }
      // trim at intersections
      const from = gnode(ns[0]), to = gnode(ns[m - 1]);
      const trimmed = trimPolyline(P, Y, nodes[from].trim, nodes[to].trim);
      const acc = new Float32Array(trimmed.p.length / 2);
      for (let i = 1; i < acc.length; i++) acc[i] = acc[i - 1] + Math.hypot(trimmed.p[i * 2] - trimmed.p[i * 2 - 2], trimmed.p[i * 2 + 1] - trimmed.p[i * 2 - 1]);
      const len = acc[acc.length - 1];
      let ok = len > 0.5;
      for (let i = 0; ok && i + 3 < trimmed.p.length; i += 2) if (blocked(grid, trimmed.p[i], trimmed.p[i + 1], trimmed.p[i + 2], trimmed.p[i + 3], 0.5, 2.5)) ok = false;
      lanes.push({
        id: lanes.length, chain: ci, dir, from, to, pts: Float32Array.from(trimmed.p), y: Float32Array.from(trimmed.y), acc, len,
        offset: offs.reduce((a, b) => a + b, 0) / offs.length, hw: best.hw, rank: VEH_RANK[best.hw], speed: VEH_SPEED[best.hw], cost: VEH_COST[best.hw], name,
        out: [], in: [], ok, reverse: -1, crossings: [],
      });
    }
  });
  for (const l of lanes) if (l.dir === -1) { const f = lanes.find((o) => o.chain === l.chain && o.dir === 1); if (f) { f.reverse = l.id; l.reverse = f.id; } }
  // turns: lanes ending at node n -> lanes starting at n (no U-turns except at dead ends)
  const startsAt: number[][] = nodes.map(() => []);
  for (const l of lanes) if (l.ok) startsAt[l.from].push(l.id);
  for (const l of lanes) {
    if (!l.ok) continue;
    for (const o of startsAt[l.to]) {
      if (o === l.reverse && nodes[l.to].deg > 1) continue;
      l.out.push(o); lanes[o].in.push(l.id);
    }
  }
  // spatial index of lane segments
  const laneHash = new Hash<[number, number]>(25);
  for (const l of lanes) if (l.ok) for (let i = 0; i + 3 < l.pts.length; i += 2) laneHash.addBox(Math.min(l.pts[i], l.pts[i + 2]), Math.min(l.pts[i + 1], l.pts[i + 3]), Math.max(l.pts[i], l.pts[i + 2]), Math.max(l.pts[i + 1], l.pts[i + 3]), [l.id, i]);
  // mapped crossings that cut each lane (cars yield there when a student is on it)
  world.detail.crossings.forEach((c, ci) => {
    for (let j = 0; j + 3 < c.pts.length; j += 2) {
      const seen = new Set<string>();
      laneHash.near((c.pts[j] + c.pts[j + 2]) / 2, (c.pts[j + 1] + c.pts[j + 3]) / 2, Math.hypot(c.pts[j + 2] - c.pts[j], c.pts[j + 3] - c.pts[j + 1]) / 2 + 1, ([li, i]) => {
        const l = lanes[li], key = li + ':' + i; if (seen.has(key)) return; seen.add(key);
        const t = segX(l.pts[i], l.pts[i + 1], l.pts[i + 2], l.pts[i + 3], c.pts[j], c.pts[j + 1], c.pts[j + 2], c.pts[j + 3]);
        if (t !== null) l.crossings.push({ s: l.acc[i / 2] + t * (l.acc[i / 2 + 1] - l.acc[i / 2]), c: ci });
      });
    }
  });
  for (const l of lanes) l.crossings.sort((a, b) => a.s - b.s);
  const nearestLane = (px: number, pz: number, filter?: (l: Lane) => boolean) => {
    let best: { lane: number; s: number; d: number } | null = null;
    for (const r of [25, 60, 140]) {
      laneHash.near(px, pz, r, ([li, i]) => {
        const l = lanes[li]; if (filter && !filter(l)) return;
        const q = segDist(px, pz, l.pts[i], l.pts[i + 1], l.pts[i + 2], l.pts[i + 3]);
        if (q.d <= r && (!best || q.d < best.d)) best = { lane: li, s: l.acc[i / 2] + q.t * (l.acc[i / 2 + 1] - l.acc[i / 2]), d: q.d };
      });
      if (best) break;
    }
    return best as { lane: number; s: number; d: number } | null;
  };
  // ---- sources / sinks: dead ends near the world rectangle edge (through traffic) and parking lots
  const [rx0, rz0, rx1, rz1] = world.rect;
  const sources: VehGraph['sources'] = [], sinks: VehGraph['sinks'] = [];
  nodes.forEach((nd, g) => {
    if (nd.deg !== 1 || Math.min(nd.x - rx0, rx1 - nd.x, nd.z - rz0, rz1 - nd.z) > 120) return;
    for (const l of lanes) if (l.ok) {
      if (l.from === g && l.out.length) sources.push({ lane: l.id, s: 0, kind: 'boundary', ref: g });
      if (l.to === g && l.in.length) sinks.push({ lane: l.id, s: l.len, kind: 'boundary', ref: g });
    }
  });
  for (const a of world.areas) {
    if (a.kind !== 'parking') continue;
    const r = a.poly.outer; let cx = 0, cz = 0; for (let i = 0; i < r.length; i += 2) { cx += r[i]; cz += r[i + 1]; } cx /= r.length / 2; cz /= r.length / 2;
    const q = nearestLane(cx, cz, (l) => l.ok && l.in.length > 0 && l.out.length > 0);
    if (!q || q.d > 120) continue;
    const l = lanes[q.lane], s = Math.max(1, Math.min(l.len - 1, q.s));
    sources.push({ lane: l.id, s, kind: 'parking', ref: a.id }); sinks.push({ lane: l.id, s, kind: 'parking', ref: a.id });
    if (l.reverse >= 0 && lanes[l.reverse].ok) { const rl = lanes[l.reverse]; sources.push({ lane: rl.id, s: Math.max(1, rl.len - s), kind: 'parking', ref: a.id }); }
  }
  const turnCost = (a: number, b: number) => {
    const A = lanes[a], B = lanes[b];
    if (b === A.reverse) return 80;
    const n = A.pts.length;
    const d1 = norm(A.pts[n - 2] - A.pts[n - 4], A.pts[n - 1] - A.pts[n - 3]), d2 = norm(B.pts[2] - B.pts[0], B.pts[3] - B.pts[1]);
    const cross = d1[0] * d2[1] - d1[1] * d2[0], dot = d1[0] * d2[0] + d1[1] * d2[1];
    return dot > 0.7 ? 1 : cross > 0 ? 4 : 10; // straight, right (cross>0 in x-east/z-south), left
  };
  const heap = new Heap(512);
  return {
    nodes, lanes, chains: chains.length, sources, sinks, turnCost, nearestLane,
    tree(target: number) {
      const L = lanes.length, dist = new Float32Array(L).fill(Infinity), next = new Int32Array(L).fill(-1), done = new Uint8Array(L);
      dist[target] = 0; heap.n = 0; heap.push(target, 0);
      while (heap.n) {
        const u = heap.pop(); if (done[u]) continue; done[u] = 1;
        for (const p of lanes[u].in) {
          const d = dist[u] + lanes[p].len * lanes[p].cost + turnCost(p, u);
          if (d < dist[p]) { dist[p] = d; next[p] = u; heap.push(p, d); }
        }
      }
      return { dist, next };
    },
  };
}

function norm(dx: number, dz: number): [number, number] { const l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; }
function segX(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number): number | null {
  const rx = bx - ax, rz = bz - az, sx = dx - cx, sz = dz - cz, den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((cx - ax) * sz - (cz - az) * sx) / den, u = ((cx - ax) * rz - (cz - az) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}
/** Cut `a` metres off the start and `b` off the end of a polyline (scaled down if the line is too short). */
function trimPolyline(p: number[], y: number[], a: number, b: number) {
  let total = 0; for (let i = 2; i < p.length; i += 2) total += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
  if (a + b > total - 2) { const k = Math.max(0, total - 2) / (a + b || 1); a *= k; b *= k; }
  const at = (s: number) => {
    let acc = 0;
    for (let i = 2; i < p.length; i += 2) {
      const l = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
      if (acc + l >= s) { const t = l ? (s - acc) / l : 0; return { i, x: p[i - 2] + (p[i] - p[i - 2]) * t, z: p[i - 1] + (p[i + 1] - p[i - 1]) * t, y: y[i / 2 - 1] + (y[i / 2] - y[i / 2 - 1]) * t }; }
      acc += l;
    }
    return { i: p.length, x: p[p.length - 2], z: p[p.length - 1], y: y[y.length - 1] };
  };
  const s = at(a), e = at(total - b);
  const outP = [s.x, s.z], outY = [s.y];
  for (let i = s.i; i < e.i; i += 2) { outP.push(p[i], p[i + 1]); outY.push(y[i / 2]); }
  outP.push(e.x, e.z); outY.push(e.y);
  return { p: outP, y: outY };
}
