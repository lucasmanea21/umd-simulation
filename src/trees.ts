// Trees: OSM tree nodes + tree rows + deterministic scatter in woods/parks, rendered as chunked InstancedMeshes.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { World } from './world';
import { Heightfield } from './heightfield';
import { CollisionGrid } from './buildings';
import { chunkKey, mulberry32, triangulate } from './geo';
import { distanceToChunkSquared, withinDistance, type Quality } from './perf/quality';

function colorize(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g; const c = new THREE.Color(hex), n = ng.attributes.position.count;
  const a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  ng.setAttribute('color', new THREE.BufferAttribute(a, 3)); ng.deleteAttribute('uv'); return ng;
}
function farVariant(kind: number): THREE.BufferGeometry {
  const crown = colorize(new THREE.OctahedronGeometry(kind === 0 ? 0.4 : 0.3)
    .scale(1, kind === 0 ? 0.9 : 1.5, 1).translate(0, 0.64, 0), [0x4d8a3c, 0x5a9440, 0x2f6a3a][kind]);
  // An open trunk reaches below grade to keep distant trees rooted on the coarser terrain.
  const trunk = colorize(new THREE.CylinderGeometry(0.03, 0.055, 0.65, 3, 1, true).translate(0, 0.075, 0), 0x6b4f35);
  return mergeGeometries([trunk, crown])!;
}

function variant(kind: number): THREE.BufferGeometry {
  const trunk = colorize(new THREE.CylinderGeometry(0.025, 0.04, 0.4, 5).translate(0, 0.2, 0), 0x6b4f35);
  let crown: THREE.BufferGeometry;
  if (kind === 0) crown = colorize(new THREE.IcosahedronGeometry(0.4, 0).scale(1, 0.85, 1).translate(0, 0.62, 0), 0x4d8a3c);
  else if (kind === 1) crown = colorize(new THREE.IcosahedronGeometry(0.3, 0).scale(1, 1.35, 1).translate(0, 0.65, 0), 0x5a9440);
  else crown = colorize(new THREE.ConeGeometry(0.3, 0.9, 7).translate(0, 0.55, 0), 0x2f6a3a);
  return mergeGeometries([trunk, crown])!;
}

const polyArea = (r: number[]) => { let a = 0; for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length; a += r[i] * r[j + 1] - r[j] * r[i + 1]; } return Math.abs(a) / 2; };

/** 2 m occupancy grid of road/path surfaces so scattered trees stay off them. */
function roadMask(world: World) {
  const cells = new Set<number>(); const C = 2, key = (x: number, z: number) => (Math.floor(x / C) + 5000) * 10000 + (Math.floor(z / C) + 5000);
  for (const r of world.roads) {
    const rad = r.w / 2 + 0.8;
    for (let i = 0; i + 3 < r.pts.length; i += 2) {
      const ax = r.pts[i], az = r.pts[i + 1], bx = r.pts[i + 2], bz = r.pts[i + 3], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 1.5));
      for (let k = 0; k <= n; k++) { const x = ax + ((bx - ax) * k) / n, z = az + ((bz - az) * k) / n; for (let dx = -rad; dx <= rad; dx += C) for (let dz = -rad; dz <= rad; dz += C) if (dx * dx + dz * dz <= rad * rad + 2) cells.add(key(x + dx, z + dz)); }
    }
  }
  return (x: number, z: number) => cells.has(key(x, z));
}

export function buildTrees(world: World, hf: Heightfield, coll: CollisionGrid, material: THREE.Material, quality: Quality, maxScatter = 24000) {
  const per = new Map<string, number[][]>(); // chunk -> variants -> [x,z,h,variant,tint]
  const push = (x: number, z: number, h: number, kind: number, rnd: () => number) => {
    const k = chunkKey(x, z) + '|' + kind; (per.get(k) ?? per.set(k, []).get(k)!).push([x, z, h, rnd()]);
  };
  const [rx0, rz0, rx1, rz1] = world.rect;
  let osmCount = 0, scattered = 0;
  const r0 = mulberry32(12345);
  const onRoad = roadMask(world);
  for (const t of world.trees) {
    if (coll.hit(t.x, t.z, 0.3)) continue;
    const kind = t.conifer ? 2 : r0() < 0.35 ? 1 : 0;
    push(t.x, t.z, t.h > 2 ? t.h : 7 + r0() * 9, kind, r0); osmCount++;
  }
  for (const row of world.treeRows) {
    for (let i = 0; i + 3 < row.length; i += 2) {
      const ax = row[i], az = row[i + 1], bx = row[i + 2], bz = row[i + 3], d = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.floor(d / 7));
      for (let k = 0; k < n; k++) { const x = ax + ((bx - ax) * (k + 0.5)) / n, z = az + ((bz - az) * (k + 0.5)) / n; if (!coll.hit(x, z, 0.3)) { push(x, z, 8 + r0() * 6, 0, r0); osmCount++; } }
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
        const kind = rnd() < (a.kind === 'wood' ? 0.25 : 0.1) ? 2 : rnd() < 0.3 ? 1 : 0;
        push(x, z, 8 + rnd() * 10, kind, rnd); scattered++;
      }
    }
  }
  const geoms = [variant(0), variant(1), variant(2)];
  const farGeoms = [farVariant(0), farVariant(1), farVariant(2)];
  const chunks: { mesh: THREE.InstancedMesh; bounds: THREE.Box3; kind: number; near?: boolean; within?: boolean }[] = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();
  const e = new THREE.Euler();
  let instances = 0;
  for (const [key, list] of per) {
    const kind = Number(key.split('|')[1]);
    const im = new THREE.InstancedMesh(geoms[kind], material, list.length);
    list.forEach(([x, z, h, r], i) => {
      const w = h * (kind === 2 ? 0.45 : 0.6) * (0.85 + r * 0.3);
      e.set(0, r * 6.28, 0); q.setFromEuler(e);
      pos.set(x, hf.heightAt(x, z) - 0.1, z); sc.set(w, h, w);
      m4.compose(pos, q, sc); im.setMatrixAt(i, m4);
      const t = 0.8 + r * 0.35; col.setRGB(t, t * (0.95 + r * 0.1), t * 0.9); im.setColorAt(i, col);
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
  return { meshes: chunks.map(({ mesh }) => mesh), update, count: instances, osmCount, scattered };
}
