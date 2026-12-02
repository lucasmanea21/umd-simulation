// Terrain mesh + draped overlays (roads, paths, parking, grass/pitch/park areas, water), chunked and merged.
import * as THREE from 'three';
import type { World, Road, Poly } from './world';
import { Heightfield } from './heightfield';
import { TriSoup, triangulate, pip } from './geo';
import { distanceToChunkSquared, type Quality } from './perf/quality';
import { terrainBackdrop, terrainTile } from './perf/terrain';
import { clipEdge, makeTiles } from './perf/tiles';
import { GROUND_FLAG, GROUND_KIND as K, isRibbonKind } from './materials/ground';

const C = (hex: number) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const AREA_KIND: Record<string, number> = { grass: K.grass, park: K.grass, wood: K.forest, scrub: K.forest, wetland: K.forest, farm: K.bare, bare: K.bare, golf: K.grass, pitch: K.pitch, track: K.track, court: K.concrete, playground: K.bare, parking: K.parking, plaza: K.concrete, water: K.water, pool: K.water };
const AREA_STYLE: Record<string, { col: number; lift: number }> = {
  grass: { col: 0x69914c, lift: 0.04 }, park: { col: 0x6b934f, lift: 0.045 }, wood: { col: 0x506f40, lift: 0.05 }, scrub: { col: 0x647e4a, lift: 0.05 },
  wetland: { col: 0x6f9a70, lift: 0.055 }, farm: { col: 0xb2b36a, lift: 0.04 }, bare: { col: 0xb9a888, lift: 0.04 }, golf: { col: 0x6c964e, lift: 0.045 },
  pitch: { col: 0x5fae4e, lift: 0.08 }, track: { col: 0xb5603f, lift: 0.085 }, court: { col: 0x4f7f9a, lift: 0.09 }, playground: { col: 0xc2a77a, lift: 0.085 },
  parking: { col: 0x56585c, lift: 0.1 }, plaza: { col: 0xc5c0b4, lift: 0.12 }, water: { col: 0x3f7fb5, lift: 0.07 }, pool: { col: 0x58b4d8, lift: 0.09 },
};
const ROAD_STYLE: Record<string, { col: number; lift: number }> = {
  motorway: { col: 0x4b4d51, lift: 0.14 }, trunk: { col: 0x4b4d51, lift: 0.14 }, primary: { col: 0x4b4d51, lift: 0.14 }, secondary: { col: 0x494c50, lift: 0.14 },
  tertiary: { col: 0x4b4d51, lift: 0.14 }, unclassified: { col: 0x4d4f53, lift: 0.14 }, residential: { col: 0x4f5155, lift: 0.14 }, living_street: { col: 0x4d4f53, lift: 0.14 },
  service: { col: 0x505258, lift: 0.14 }, road: { col: 0x4f5155, lift: 0.14 }, pedestrian: { col: 0xbbb09c, lift: 0.17 }, footway: { col: 0xc4bdaf, lift: 0.18 },
  path: { col: 0xa89a7c, lift: 0.18 }, steps: { col: 0xd0cbc0, lift: 0.2 }, cycleway: { col: 0x8f6a5c, lift: 0.18 }, track: { col: 0x9a8a68, lift: 0.17 }, bridleway: { col: 0x9a8a68, lift: 0.17 },
};
export const PATH_CLASSES = new Set(['pedestrian', 'footway', 'path', 'steps', 'cycleway', 'track', 'bridleway']);

interface RoadSegment {
  road: Road;
  ax: number;
  az: number;
  dx: number;
  dz: number;
  length: number;
}

function indexRoadSurfaces(roads: Road[]) {
  const size = 16, buckets = new Map<number, RoadSegment[]>();
  const key = (x: number, z: number) => x + z * 4096;
  for (const road of roads) {
    if (PATH_CLASSES.has(road.hw) || road.bridge) continue;
    const pad = road.w / 2 + 1;
    for (let i = 0; i + 3 < road.pts.length; i += 2) {
      const [ax, az, bx, bz] = road.pts.slice(i, i + 4);
      const dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz);
      if (length < 0.01) continue;
      const segment = { road, ax, az, dx: dx / length, dz: dz / length, length };
      for (let z = Math.floor((Math.min(az, bz) - pad) / size); z <= Math.floor((Math.max(az, bz) + pad) / size); z++) {
        for (let x = Math.floor((Math.min(ax, bx) - pad) / size); x <= Math.floor((Math.max(ax, bx) + pad) / size); x++) {
          const k = key(x, z);
          (buckets.get(k) ?? buckets.set(k, []).get(k)!).push(segment);
        }
      }
    }
  }
  return (x: number, z: number, dx: number, dz: number, except?: Road, pad = 0, perpendicular = true) =>
    buckets.get(key(Math.floor(x / size), Math.floor(z / size)))?.some(s => {
      if (s.road === except || (perpendicular && Math.abs(dx * s.dx + dz * s.dz) > 0.88)) return false;
      const rx = x - s.ax, rz = z - s.az, along = rx * s.dx + rz * s.dz;
      return along >= -pad && along <= s.length + pad && Math.abs(rx * s.dz - rz * s.dx) < s.road.w / 2 + pad;
    }) ?? false;
}

/** Subdivide triangle until all edges <= maxEdge, calling emit for leaves. */
function subdivide(a: number[], b: number[], c: number[], maxEdge: number, emit: (a: number[], b: number[], c: number[]) => void) {
  const d = (p: number[], q: number[]) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const ab = d(a, b), bc = d(b, c), ca = d(c, a);
  const m = Math.max(ab, bc, ca);
  if (m <= maxEdge) return emit(a, b, c);
  const mid = (p: number[], q: number[]) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  if (m === ab) { const k = mid(a, b); subdivide(a, k, c, maxEdge, emit); subdivide(k, b, c, maxEdge, emit); }
  else if (m === bc) { const k = mid(b, c); subdivide(a, b, k, maxEdge, emit); subdivide(a, k, c, maxEdge, emit); }
  else { const k = mid(c, a); subdivide(a, b, k, maxEdge, emit); subdivide(k, b, c, maxEdge, emit); }
}

export function buildGround(world: World, hf: Heightfield, material: { terrain: THREE.Material; overlay: THREE.Material; ribbon: THREE.Material; water: THREE.Material; waterCut: THREE.Material }, quality: Quality) {
  const tiles = makeTiles(hf);
  const crossesRoad = indexRoadSurfaces(world.roads);
  const curbColor = C(0x9c988e);
  // Paint mapped vegetation on the indexed terrain itself. Adjacent triangles share the
  // same grade and tint, so lawns cannot poke through the terrain as separate slabs.
  const vegetation = new Map<number, { poly: Poly; color: THREE.Color }[]>();
  const isVegetation = (k: string) => /^(grass|park|wood|scrub|wetland|golf)$/.test(k);
  for (const { kind, poly } of world.areas) {
    if (!isVegetation(kind)) continue;
    const ring = poly.outer;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < ring.length; i += 2) {
      x0 = Math.min(x0, ring[i]); x1 = Math.max(x1, ring[i]);
      z0 = Math.min(z0, ring[i + 1]); z1 = Math.max(z1, ring[i + 1]);
    }
    const color = new THREE.Color(AREA_STYLE[kind].col), cover = { poly, color };
    for (let row = tiles.rowAt(z0 - 1); row <= tiles.rowAt(z1 + 1); row++) {
      for (let col = tiles.colAt(x0 - 1); col <= tiles.colAt(x1 + 1); col++) {
        const k = tiles.key(col, row);
        (vegetation.get(k) ?? vegetation.set(k, []).get(k)!).push(cover);
      }
    }
  }
  const coverAt = (x: number, z: number) => {
    const covers = vegetation.get(tiles.key(tiles.colAt(x), tiles.rowAt(z))) ?? [];
    for (let i = covers.length - 1; i >= 0; i--) {
      const { poly, color } = covers[i];
      if (pip(x, z, poly.outer) && !poly.holes.some(hole => pip(x, z, hole))) return color;
    }
  };
  const chunks = Array.from({ length: tiles.columns * tiles.rows }, (_, key) => {
    const col = key % tiles.columns, row = Math.floor(key / tiles.columns);
    const i = (tiles.xAt(col) - hf.x0) / hf.res, j = (tiles.zAt(row) - hf.z0) / hf.res;
    const tile = terrainTile(hf, i, j, tiles.cells, material.terrain, coverAt, !!world.campus);
    tile.mesh.receiveShadow = quality.shadows;
    return tile;
  });
  const soups = new Map<number, TriSoup>();
  // Vertices are [x, y, z, across, along, halfWidth] (extras interpolate through tile clipping).
  function emit(a: number[], b: number[], c: number[], r: number, g: number, blue: number, kind = 0, flags = 0) {
    const c0 = tiles.colAt(Math.min(a[0], b[0], c[0])), c1 = tiles.colAt(Math.max(a[0], b[0], c[0]));
    const r0 = tiles.rowAt(Math.min(a[2], b[2], c[2])), r1 = tiles.rowAt(Math.max(a[2], b[2], c[2]));
    for (let row = r0; row <= r1; row++) for (let col = c0; col <= c1; col++) {
      let vertices = [a, b, c];
      if (col > c0) vertices = clipEdge(vertices, 0, tiles.xAt(col), 1);
      if (col < c1) vertices = clipEdge(vertices, 0, tiles.xAt(col + 1), -1);
      if (row > r0) vertices = clipEdge(vertices, 2, tiles.zAt(row), 1);
      if (row < r1) vertices = clipEdge(vertices, 2, tiles.zAt(row + 1), -1);
      if (vertices.length < 3) continue;
      // vertices created by tile clipping were interpolated linearly in Y; re-sample them from the heightfield so they sit on the terrain mesh like every other vertex
      for (const v of vertices) if (v.length > 6 && v[6] >= 0) v[1] = hf.heightAt(v[0], v[2]) + v[6];
      const key = tiles.key(col, row);
      const group = kind === K.waterCut ? 3 : kind === K.water || kind === K.bank ? 2 : isRibbonKind(kind) ? 1 : 0;
      const sk = key * 4 + group;
      const soup = soups.get(sk) ?? soups.set(sk, new TriSoup(true)).get(sk)!;
      for (let i = 1; i + 1 < vertices.length; i++) {
        const v0 = vertices[0];
        let v1 = vertices[i], v2 = vertices[i + 1];
        // Orient positions and their marking coordinates together, before passing them to TriSoup.
        const area = (v1[2] - v0[2]) * (v2[0] - v0[0]) - (v1[0] - v0[0]) * (v2[2] - v0[2]);
        if (kind !== K.curb && Math.abs(area) < 1e-8) continue;
        if (area < 0) [v1, v2] = [v2, v1];
        soup.tri(v0, v1, v2, r, g, blue, -1, undefined, false, [kind, v0[3], v0[4], v0[5], flags, 0, 0, kind, v1[3], v1[4], v1[5], flags, 0, 0, kind, v2[3], v2[4], v2[5], flags, 0, 0]);
      }
    }
  }

  const bankColor = C(0x736855), waterDrop = -0.40, cutLift = 0.075;
  function shoreDistance(x: number, z: number, poly: Poly) {
    let d2 = Infinity;
    for (const ring of [poly.outer, ...poly.holes]) {
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        const ax = ring[j], az = ring[j + 1], dx = ring[i] - ax, dz = ring[i + 1] - az;
        const t = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
        d2 = Math.min(d2, (x - ax - t * dx) ** 2 + (z - az - t * dz) ** 2);
      }
    }
    return Math.sqrt(d2);
  }
  const bankPoint = (x: number, z: number, grade: number, depth: number) => [x, grade, z, depth, 0, 0, -1];
  function bankStrip(a: number[], b: number[], aa: number[], bb: number[], stone: boolean) {
    const [r, g, b0] = stone ? C(0x8b8578) : bankColor;
    emit(a, aa, b, r, g, b0, K.bank);
    emit(b, aa, bb, r, g, b0, K.bank);
  }
  function pondBank(ring: number[], hole: boolean) {
    let signed = 0;
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) signed += ring[j] * ring[i + 1] - ring[j + 1] * ring[i];
    const side = Math.sign(signed) * (hole ? -1 : 1);
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const ax = ring[j], az = ring[j + 1], dx = ring[i] - ax, dz = ring[i + 1] - az, length = Math.hypot(dx, dz);
      if (length < 0.05) continue;
      const count = Math.ceil(length / 1.5);
      const ix = -dz / length * 0.64 * side, iz = dx / length * 0.64 * side;
      for (let k = 0; k < count; k++) {
        const x = ax + dx * k / count, z = az + dz * k / count;
        const xx = x + dx / count, zz = z + dz / count;
        const y = hf.heightAt(x, z), yy = hf.heightAt(xx, zz);
        bankStrip(bankPoint(x, z, y + cutLift, 1), bankPoint(xx, zz, yy + cutLift, 1),
          bankPoint(x + ix, z + iz, y + waterDrop + 0.045, 0), bankPoint(xx + ix, zz + iz, yy + waterDrop + 0.045, 0), false);
      }
    }
  }

  for (const a of world.areas) {
    // SECU's venue draws its turf and surrounds over the two mapped athletics outlines.
    if (a.id === 143300298 || (a.id === 23547175 && a.kind === 'track')) continue;
    const st = AREA_STYLE[a.kind]; if (!st || isVegetation(a.kind)) continue;
    const water = a.kind === 'water' || a.kind === 'pool';
    const [r, g, b] = C(water ? (a.kind === 'pool' ? 0x267d93 : 0x305b65) : st.col);
    const { verts, idx } = triangulate(a.poly.outer, a.poly.holes);
    for (let t = 0; t < idx.length; t += 3) {
      subdivide(verts[idx[t]], verts[idx[t + 1]], verts[idx[t + 2]], water ? 5 : 16, (p, q, s) => {
        if (water) {
          const points = [p, q, s].map(([x, z]) => {
            const y = hf.heightAt(x, z);
            return { bed: [x, y + waterDrop, z, shoreDistance(x, z, a.poly), 0, 0, -1], cut: [x, y + cutLift, z, 0, 0, 0, cutLift] };
          });
          emit(points[0].bed, points[1].bed, points[2].bed, r, g, b, K.water);
          emit(points[0].cut, points[1].cut, points[2].cut, 0, 0, 0, K.waterCut);
          return;
        }
        const v = (u: number[]) => [u[0], hf.heightAt(u[0], u[1]) + st.lift, u[1], u[0], u[1], 0, st.lift];
        emit(v(p), v(q), v(s), r, g, b, AREA_KIND[a.kind] ?? 0);
      });
    }
    if (water) { pondBank(a.poly.outer, false); a.poly.holes.forEach(ring => pondBank(ring, true)); }
  }

  const ribbon = (pts: number[], width: number, col: number, lift: number, bridge: boolean, brick = false, kind = 0, flags = 0, road?: Road, curbs = false) => {
    // resample to <= 2.5 m steps (terrain cells are 5 m; this keeps the ribbon within a few cm of the mesh between samples)
    const P: number[][] = [[pts[0], pts[1]]];
    for (let i = 2; i < pts.length; i += 2) {
      const ax = P[P.length - 1][0], az = P[P.length - 1][1], bx = pts[i], bz = pts[i + 1], d = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(d / (width > 6 ? 4 : 2.5)));
      for (let k = 1; k <= n; k++) P.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
    }
    if (P.length < 2) return 0;
    // Left/right edge heights are sampled from the same heightfield as the terrain mesh, so a ribbon on a cross-slope follows the ground
    // instead of tilting away from it (the centre-line sample used to float one edge and bury the other).
    const Y = P.map((p) => hf.heightAt(p[0], p[1]));
    if (kind === K.water) {
      // Preserve the downhill grade along the stream, and level the cross-section.
      const source = Y.slice();
      for (let i = 1; i + 1 < Y.length; i++) Y[i] = (source[i - 1] + 2 * source[i] + source[i + 1]) / 4;
    }
    if (bridge) { const y0 = Y[0], y1 = Y[Y.length - 1]; for (let i = 0; i < Y.length; i++) Y[i] = y0 + ((y1 - y0) * i) / (Y.length - 1); }
    const L: number[][] = [], R: number[][] = [];
    const curbL: number[][] = [], curbR: number[][] = [];
    const stream = kind === K.water, rail = kind === K.rail;
    const along: number[] = [0]; for (let i = 1; i < P.length; i++) along.push(along[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    for (let i = 0; i < P.length; i++) {
      const p0 = P[Math.max(0, i - 1)], p1 = P[Math.min(P.length - 1, i + 1)];
      let dx = p1[0] - p0[0], dz = p1[1] - p0[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      const h = width / 2, lx = P[i][0] + dz * h, lz = P[i][1] - dx * h, rx = P[i][0] - dz * h, rz = P[i][1] + dx * h;
      const yl = bridge ? Y[i] + lift + 0.3 : hf.heightAt(lx, lz) + lift, yr = bridge ? Y[i] + lift + 0.3 : hf.heightAt(rx, rz) + lift;
      L.push([lx, yl, lz, h, along[i], h, bridge ? -1 : lift]); R.push([rx, yr, rz, -h, along[i], h, bridge ? -1 : lift]);
      if (stream) {
        const inset = Math.min(0.68, width * 0.23);
        const point = (side: number) => {
          const x = P[i][0] + dz * (h - inset) * side, z = P[i][1] - dx * (h - inset) * side;
          return bankPoint(x, z, Y[i] + waterDrop, inset);
        };
        curbL.push(point(1)); curbR.push(point(-1));
      }
      if (curbs) {
        const x1 = lx + dz * 0.11, z1 = lz - dx * 0.11, x2 = rx - dz * 0.11, z2 = rz + dx * 0.11;
        curbL.push([x1, hf.heightAt(x1, z1) + lift + 0.15, z1, h, along[i], h, lift + 0.15]);
        curbR.push([x2, hf.heightAt(x2, z2) + lift + 0.15, z2, -h, along[i], h, lift + 0.15]);
      }
    }
    const [r, g, b] = C(col);
    let len = 0;
    if (brick) brickPaths++;
    for (let i = 0; i + 1 < P.length; i++) {
      const f = brick ? 0.94 + ((i * 7) % 5) * 0.03 : 1; // faint course-to-course tone variation for brick
      const dx = P[i + 1][0] - P[i][0], dz = P[i + 1][1] - P[i][1];
      const length = Math.hypot(dx, dz);
      if (length < 1e-6) continue;
      len += length;
      const mx = (P[i][0] + P[i + 1][0]) / 2, mz = (P[i][1] + P[i + 1][1]) / 2;
      if (road && !bridge && kind !== K.asphalt && crossesRoad(mx, mz, dx / length, dz / length)) continue;
      if (stream) {
        emit(L[i], R[i], L[i + 1], 0, 0, 0, K.waterCut);
        emit(R[i], R[i + 1], L[i + 1], 0, 0, 0, K.waterCut);
        emit(curbL[i], curbR[i], curbL[i + 1], r, g, b, K.water);
        emit(curbR[i], curbR[i + 1], curbL[i + 1], r, g, b, K.water);
        for (const [edge, bed] of [[L, curbL], [R, curbR]]) {
          const top = ([x, y, z]: number[]) => bankPoint(x, z, y, 1);
          bankStrip(top(edge[i]), top(edge[i + 1]), bankPoint(bed[i][0], bed[i][2], bed[i][1] - 0.023, 0),
            bankPoint(bed[i + 1][0], bed[i + 1][2], bed[i + 1][1] - 0.023, 0), true);
        }
        continue;
      }
      const paint = rail
        ? (crossesRoad(mx, mz, dx / length, dz / length, undefined, 0.35, false) ? GROUND_FLAG.railHeads : 0)
        : flags && crossesRoad(mx, mz, dx / length, dz / length, road, 0.8) ? 0 : flags;
      emit(L[i], R[i], L[i + 1], r * f, g * f, b * f, kind, paint);
      emit(R[i], R[i + 1], L[i + 1], r * f, g * f, b * f, kind, paint);
      if (!curbs) continue;
      for (const [edge, rim] of [[L, curbL], [R, curbR]]) {
        const x = (edge[i][0] + edge[i + 1][0]) / 2, z = (edge[i][2] + edge[i + 1][2]) / 2;
        if (crossesRoad(x, z, dx / length, dz / length, road, 0.65)) continue;
        const [cr, cg, cb] = curbColor;
        emit(edge[i], rim[i], edge[i + 1], cr, cg, cb, K.curb);
        emit(rim[i], rim[i + 1], edge[i + 1], cr, cg, cb, K.curb);
      }
    }
    return len;
  };

  // Brick paving (colour only): surface=paving_stones/bricks/sett/pavers, or a footway/pedestrian/path within 14 m of the McKeldin Mall lawn polygon.
  const mall = world.areas.find((a) => a.id === 27643847)?.poly.outer;
  const nearMall = (x: number, z: number) => {
    if (!mall) return false;
    let inside = false, d = Infinity;
    for (let i = 0, j = mall.length - 2; i < mall.length; j = i, i += 2) {
      const xi = mall[i], zi = mall[i + 1], xj = mall[j], zj = mall[j + 1];
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
      const dx = xi - xj, dz = zi - zj, t = Math.max(0, Math.min(1, ((x - xj) * dx + (z - zj) * dz) / (dx * dx + dz * dz || 1e-9)));
      d = Math.min(d, Math.hypot(x - xj - t * dx, z - zj - t * dz));
    }
    return inside || d < 14;
  };
  const BRICK = /^(paving_stones|paving_stone|bricks|brick|sett|pavers|cobblestone)$/;
  const isBrick = (r: Road) => r.hw !== 'steps' && PATH_CLASSES.has(r.hw) && (BRICK.test(r.surface ?? '') || nearMall(r.pts[Math.floor(r.pts.length / 4) * 2], r.pts[Math.floor(r.pts.length / 4) * 2 + 1]));
  let brickPaths = 0;
  let roadsM = 0, pathsM = 0;
  const order = (r: Road) => (PATH_CLASSES.has(r.hw) ? 1 : 0);
  for (const r of [...world.roads].sort((a, b) => order(a) - order(b))) {
    const st = ROAD_STYLE[r.hw]; if (!st) continue;
    const brickPath = isBrick(r), isPath = PATH_CLASSES.has(r.hw), car = !isPath;
    const kind = isPath ? (brickPath ? K.paver : K.concrete) : K.asphalt;
    const arterial = /^(motorway|trunk|primary|secondary|tertiary)$/.test(r.hw);
    const divided = r.hw === 'motorway' || r.hw === 'trunk';
    const flags = (arterial && r.w >= 5.5 ? GROUND_FLAG.edge : 0)
      | (arterial && !divided && r.w >= 5.5 ? GROUND_FLAG.center : 0)
      | (arterial && r.w >= 7 ? GROUND_FLAG.solidCenter : 0)
      | (arterial && (r.lanes ?? 0) >= 3 && r.w >= 9 ? GROUND_FLAG.lanes : 0);
    const curbs = car && !divided && !r.bridge && r.w >= 5 && (arterial || quality.name === 'high');
    const lift = st.lift + (arterial ? 0.018 : 0);
    const l = ribbon(r.pts, r.w, brickPath ? 0xa4604a : st.col, lift, !!r.bridge, brickPath, kind, flags, r, curbs);
    if (PATH_CLASSES.has(r.hw)) pathsM += l; else roadsM += l;
  }
  for (const w of world.waterways) ribbon(w.pts, w.w, 0x355f64, cutLift, false, false, K.water);
  for (const rl of world.rails) ribbon(rl.pts, 2.2, 0x655f59, 0.175, false, false, K.rail);

  let overlayTris = 0;
  const materials = [material.overlay, material.ribbon, material.water, material.waterCut];
  const overlays = chunks.map((_, key) => materials.flatMap((mat, group) => {
    const soup = soups.get(key * 4 + group);
    const geometry = soup?.build();
    if (!soup || !geometry) return [];
    overlayTris += soup.tris;
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.name = group === 3 ? 'water cutout' : group === 2 ? 'water and banks' : 'ground overlay';
    mesh.renderOrder = group === 3 ? -5 : -1; // drawn before the terrain so early depth rejects the terrain pixels under lawns, roads and paths
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = quality.shadows && group !== 3;
    return [mesh];
  }));
  const backdrop = world.campus && terrainBackdrop(hf, material.terrain, quality.far);
  const meshes = [...chunks.map(({ mesh }) => mesh), ...overlays.flat()];
  if (backdrop) meshes.push(backdrop.mesh);
  const frustum = new THREE.Frustum(), viewProjection = new THREE.Matrix4();
  function update(camera: THREE.PerspectiveCamera) {
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    backdrop?.update(camera.position, frustum);
    chunks.forEach(({ mesh, bounds, geometry, flat }, key) => {
      const d2 = distanceToChunkSquared(bounds, camera.position);
      const overlay = overlays[key];
      const showOverlay = d2 <= quality.overlays ** 2;
      for (const o of overlay) o.visible = showOverlay;
      mesh.visible = d2 <= quality.terrain ** 2 && frustum.intersectsBox(bounds);
      if (mesh.visible) {
        // Terrain under visible overlays always uses the original samples and diagonals.
        const stride = flat && overlay.length === 0 ? 8 : d2 <= quality.fine ** 2 || (overlay.length > 0 && showOverlay) ? 1
          : d2 <= (quality.fine + tiles.size) ** 2 ? 4 : 8;
        mesh.geometry = geometry(stride);
      }
    });
  }
  const terrainTris = (hf.nx - 1) * (hf.nz - 1) * 2; // Full-resolution source surface, excluding skirts.
  return { brickPaths, meshes, update, terrainTris, overlayTris, roadsKm: roadsM / 1000, pathsKm: pathsM / 1000 };
}
