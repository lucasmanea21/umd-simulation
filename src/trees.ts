// Trees: OSM tree nodes + tree rows + deterministic scatter in woods/parks, rendered as chunked InstancedMeshes.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { World } from './world';
import { Heightfield } from './heightfield';
import { CollisionGrid } from './buildings';
import { chunkKey, mulberry32, triangulate } from './geo';
import { roadMask, waterMask } from './masks';
import { distanceToChunkSquared, withinDistance, type Quality } from './perf/quality';

// Species. Each is one merged geometry (trunk + blobs), unit height 1 and crown radius ≈0.5, scaled per instance.
export const SPECIES = ['white oak', 'red maple', 'willow oak', 'southern magnolia', 'loblolly pine', 'weeping willow'] as const;
const CROWN = [0x4b7b37, 0x5f9a3c, 0x78a448, 0x2d5a36, 0x2b5a3b, 0x88aa54];
const FAR = { crown: [0.4, 0.4, 0.3, 0.36, 0.3, 0.4], tall: [0.9, 1.0, 1.35, 0.9, 1.5, 0.8] };

/** Deterministic vertex wobble so low-poly blobs read as foliage clumps (same offset for duplicated vertices). */
function wobble(g: THREE.BufferGeometry, amt: number, seed: number) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = Math.sin(x * 91.7 + y * 47.3 + z * 63.1 + seed) * 43758.5453, r = k - Math.floor(k);
    const f = 1 + (r - 0.5) * amt; p.setXYZ(i, x * f, y * (1 + (r - 0.5) * amt * 0.5), z * f);
  }
  return g;
}
function paint(g: THREE.BufferGeometry, hex: number, shade: [number, number], y0: number, y1: number) {
  const ng = g.index ? g.toNonIndexed() : g; const c = new THREE.Color(hex), p = ng.attributes.position, n = p.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const t = Math.max(0, Math.min(1, (p.getY(i) - y0) / (y1 - y0))), k = shade[0] + (shade[1] - shade[0]) * t; a[i * 3] = c.r * k; a[i * 3 + 1] = c.g * k; a[i * 3 + 2] = c.b * k; }
  ng.setAttribute('color', new THREE.BufferAttribute(a, 3)); ng.deleteAttribute('uv'); return ng;
}
function blob(r: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, hex: number, seed: number, detail = 0) {
  const g = wobble(new THREE.IcosahedronGeometry(r, detail), 0.35, seed).scale(sx, sy, sz).translate(x, y, z);
  return paint(g, hex, [0.62, 1.12], y - r * sy, y + r * sy);
}
function trunk(h: number, r0: number, r1: number, hex = 0x5b4632, sides = 5, y = 0) {
  return paint(new THREE.CylinderGeometry(r1, r0, h, sides, 1, true).translate(0, y + h / 2, 0), hex, [0.8, 1.0], y, y + h);
}
function variant(kind: number): THREE.BufferGeometry {
  const c = CROWN[kind];
  const parts: THREE.BufferGeometry[] = [];
  if (kind === 0) parts.push(trunk(0.42, 0.05, 0.035, 0x514232, 6), blob(0.36, 0, 0.62, 0, 1.15, 0.8, 1.15, c, 1), blob(0.24, -0.24, 0.55, 0.1, 1, 0.9, 1, c, 2), blob(0.25, 0.23, 0.58, -0.1, 1, 0.9, 1, c, 3), blob(0.22, 0, 0.84, 0.02, 1, 0.8, 1, c, 4));
  else if (kind === 1) parts.push(trunk(0.4, 0.04, 0.03, 0x6a5440), blob(0.36, 0, 0.62, 0, 1, 1, 1, c, 5), blob(0.24, 0, 0.84, 0, 1, 0.9, 1, c, 6), blob(0.2, 0.2, 0.5, 0.12, 1, 0.9, 1, c, 7));
  else if (kind === 2) parts.push(trunk(0.45, 0.04, 0.025, 0x5d4c3a), blob(0.3, 0, 0.55, 0, 0.85, 1.25, 0.85, c, 8), blob(0.2, 0, 0.84, 0, 0.9, 1.1, 0.9, c, 9));
  else if (kind === 3) parts.push(trunk(0.25, 0.05, 0.04, 0x4a3b2d), blob(0.4, 0, 0.4, 0, 1.05, 0.95, 1.05, c, 10), blob(0.28, 0, 0.68, 0, 1, 1, 1, c, 11));
  else if (kind === 4) {
    parts.push(trunk(0.5, 0.035, 0.025, 0x5a4636, 5));
    for (const [y, r, h] of [[0.22, 0.4, 0.5], [0.46, 0.32, 0.46], [0.7, 0.22, 0.4]]) parts.push(paint(wobble(new THREE.ConeGeometry(r, h, 7), 0.25, y * 10).translate(0, y + h / 2 - 0.02, 0), c, [0.6, 1.1], y, y + h));
  } else parts.push(trunk(0.42, 0.045, 0.03, 0x5f5240, 5), paint(wobble(new THREE.SphereGeometry(0.42, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), 0.2, 13).scale(1, 0.7, 1).translate(0, 0.7, 0), c, [0.8, 1.15], 0.7, 1.0),
    paint(new THREE.CylinderGeometry(0.43, 0.5, 0.5, 9, 1, true).translate(0, 0.45, 0), c, [0.55, 0.85], 0.2, 0.7));
  return mergeGeometries(parts)!;
}
function farVariant(kind: number): THREE.BufferGeometry {
  const crown = paint(new THREE.OctahedronGeometry(FAR.crown[kind]).scale(1, FAR.tall[kind], 1).translate(0, 0.64, 0), CROWN[kind], [0.9, 1.1], 0.2, 1.1);
  // An open trunk reaches below grade to keep distant trees rooted on the coarser terrain.
  const trunkG = paint(new THREE.CylinderGeometry(0.03, 0.055, 0.65, 3, 1, true).translate(0, 0.075, 0), 0x6b4f35, [1, 1], 0, 1);
  return mergeGeometries([trunkG, crown])!;
}

const polyArea = (r: number[]) => { let a = 0; for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length; a += r[i] * r[j + 1] - r[j] * r[i + 1]; } return Math.abs(a) / 2; };

export function buildTrees(world: World, hf: Heightfield, coll: CollisionGrid, material: THREE.Material, quality: Quality, maxScatter = 24000) {
  const per = new Map<string, number[][]>(); // chunk -> variants -> [x,z,h,variant,tint]
  const push = (x: number, z: number, h: number, kind: number, rnd: () => number) => {
    const k = chunkKey(x, z) + '|' + kind; (per.get(k) ?? per.set(k, []).get(k)!).push([x, z, h, rnd()]);
  };
  const [rx0, rz0, rx1, rz1] = world.rect;
  let osmCount = 0, scattered = 0;
  const r0 = mulberry32(12345);
  const onRoad = roadMask(world);
  const nearWater = waterMask(world);
  const speciesCount = new Array<number>(SPECIES.length).fill(0);
  /** Species mix by context: campus lawns favour oak/maple/willow oak, wet ground favours weeping willow, woods add pine. */
  const pick = (x: number, z: number, wood: boolean, u: number): number => {
    if (nearWater(x, z) && u < 0.35) return 5;
    if (wood) return u < 0.22 ? 4 : u < 0.55 ? 0 : u < 0.8 ? 1 : u < 0.93 ? 2 : 3;
    return u < 0.32 ? 0 : u < 0.55 ? 1 : u < 0.8 ? 2 : u < 0.9 ? 3 : u < 0.96 ? 4 : 5;
  };
  for (const t of world.trees) {
    if (coll.hit(t.x, t.z, 0.3)) continue;
    const kind = t.conifer ? 4 : pick(t.x, t.z, false, r0());
    push(t.x, t.z, t.h > 2 ? t.h : 7 + r0() * 9, kind, r0); osmCount++;
  }
  for (const row of world.treeRows) {
    for (let i = 0; i + 3 < row.length; i += 2) {
      const ax = row[i], az = row[i + 1], bx = row[i + 2], bz = row[i + 3], d = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.floor(d / 7));
      for (let k = 0; k < n; k++) { const x = ax + ((bx - ax) * (k + 0.5)) / n, z = az + ((bz - az) * (k + 0.5)) / n; if (!coll.hit(x, z, 0.3)) { push(x, z, 8 + r0() * 6, pick(x, z, false, r0() * 0.8 + 0.0), r0); osmCount++; } }
    }
  }
  const density: Record<string, number> = { wood: 1 / 110, park: 1 / 900, scrub: 1 / 300, wetland: 1 / 400, golf: 1 / 2500, grass: 1 / 1600 };
  for (const a of world.areas) {
    const dn = density[a.kind]; if (!dn) continue;
    if (a.kind === 'grass' && polyArea(a.poly.outer) > 60000) continue; // only campus-sized lawns
    const { verts, idx } = triangulate(a.poly.outer, a.poly.holes);
    const rnd = mulberry32((a.id >>> 0) ^ 0x9e3779b9);
    for (let t = 0; t < idx.length; t += 3) {
      const A = verts[idx[t]], B = verts[idx[t + 1]], Cc = verts[idx[t + 2]];
      const ar = Math.abs((B[0] - A[0]) * (Cc[1] - A[1]) - (Cc[0] - A[0]) * (B[1] - A[1])) / 2;
      let n = ar * dn; n = Math.floor(n) + (rnd() < n - Math.floor(n) ? 1 : 0);
      for (let k = 0; k < n && scattered < maxScatter; k++) {
        let u = rnd(), v = rnd(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
        const x = A[0] + u * (B[0] - A[0]) + v * (Cc[0] - A[0]), z = A[1] + u * (B[1] - A[1]) + v * (Cc[1] - A[1]);
        if (x < rx0 || x > rx1 || z < rz0 || z > rz1 || coll.hit(x, z, 1) || onRoad(x, z)) continue;
        const kind = pick(x, z, a.kind === 'wood' || a.kind === 'scrub', rnd());
        push(x, z, 8 + rnd() * 10, kind, rnd); scattered++;
      }
    }
  }
  const geoms = SPECIES.map((_, k) => variant(k));
  const farGeoms = SPECIES.map((_, k) => farVariant(k));
  const chunks: { mesh: THREE.InstancedMesh; bounds: THREE.Box3; kind: number; near?: boolean; within?: boolean }[] = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();
  const e = new THREE.Euler();
  let instances = 0;
  for (const [key, list] of per) {
    const kind = Number(key.split('|')[1]);
    const im = new THREE.InstancedMesh(geoms[kind], material, list.length);
    list.forEach(([x, z, h, r], i) => {
      const hh = h * [1, 0.95, 1.15, 0.7, 1.05, 0.9][kind] * (0.8 + r * 0.45);
      const w = hh * [0.72, 0.62, 0.42, 0.62, 0.38, 0.7][kind] * (0.85 + ((r * 7.31) % 1) * 0.3); speciesCount[kind]++;
      e.set(0, r * 6.28, 0); q.setFromEuler(e);
      pos.set(x, hf.heightAt(x, z) - 0.1, z); sc.set(w, hh, w);
      m4.compose(pos, q, sc); im.setMatrixAt(i, m4);
      const t = 0.8 + r * 0.35, q2 = (r * 13.7) % 1;
      // maples: some autumn-tinted crowns; cherry-like pale greens on a few willow oaks
      if (kind === 1 && q2 < 0.14) col.setRGB(t * 1.7, t * 0.72, t * 0.45); else if (kind === 2 && q2 > 0.9) col.setRGB(t * 1.1, t * 1.1, t * 0.7); else col.setRGB(t, t * (0.95 + q2 * 0.1), t * 0.9);
      im.setColorAt(i, col);
    });
    im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
    // The cheaper trunk extends lower than the near trunk. Use its bounds for both variants.
    im.geometry = farGeoms[kind];
    im.computeBoundingBox();
    const bounds = im.boundingBox!.clone();
    im.geometry = geoms[kind];
    im.computeBoundingBox();
    bounds.union(im.boundingBox!);
    im.boundingSphere = bounds.getBoundingSphere(new THREE.Sphere());
    im.matrixAutoUpdate = false;
    im.name = 'trees';
    chunks.push({ mesh: im, bounds, kind });
    instances += list.length;
  }
  const frustum = new THREE.Frustum(), viewProjection = new THREE.Matrix4();
  function update(camera: THREE.PerspectiveCamera) {
    const position = camera.position;
    frustum.setFromProjectionMatrix(viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const chunk of chunks) {
      const { mesh, bounds, kind } = chunk;
      const d2 = distanceToChunkSquared(bounds, position);
      const near = chunk.near = withinDistance(d2, quality.nearTrees, chunk.near);
      chunk.within = withinDistance(d2, quality.trees, chunk.within);
      // Off-camera near trees can still cast into the view on high.
      mesh.visible = chunk.within && ((quality.shadows && near) || frustum.intersectsBox(bounds));
      mesh.geometry = near ? geoms[kind] : farGeoms[kind];
      mesh.castShadow = quality.shadows && near;
    }
  }
  return { meshes: chunks.map(({ mesh }) => mesh), update, count: instances, osmCount, scattered, species: Object.fromEntries(SPECIES.map((n, i) => [n, speciesCount[i]])) };
}
