import * as THREE from 'three';
import type { Heightfield } from '../heightfield';
import { TriSoup } from '../geo';
import { distanceToChunkSquared, withinDistance, type Quality } from './quality';

interface TerrainLevels {
  bounds: THREE.Box3;
  size: number;
  strides: Map<THREE.BufferGeometry, number>;
}

const terrainLevels = new WeakMap<THREE.Mesh, TerrainLevels>();

export function stabilizeTerrain(
  ground: { meshes: THREE.Mesh[]; update: (camera: THREE.PerspectiveCamera) => void },
  quality: Quality,
) {
  const tiles = ground.meshes.flatMap(mesh => {
    const levels = terrainLevels.get(mesh);
    return levels ? [{ mesh, levels, previous: undefined as THREE.BufferGeometry | undefined }] : [];
  });
  const viewProjection = new THREE.Matrix4(), lastViewProjection = new THREE.Matrix4();
  return (camera: THREE.PerspectiveCamera) => {
    viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (viewProjection.equals(lastViewProjection)) return;
    lastViewProjection.copy(viewProjection);
    ground.update(camera);
    for (const tile of tiles) {
      const { mesh, levels, previous } = tile;
      if (!mesh.visible) continue;
      if (previous && mesh.geometry !== previous) {
        const oldStride = levels.strides.get(previous)!;
        const newStride = levels.strides.get(mesh.geometry)!;
        // Hold the finer mesh at the outward boundary. Upgrades stay immediate
        // so an overlay never appears over a coarse surface.
        const threshold = oldStride === 1 ? Math.max(quality.fine, quality.overlays) : quality.fine + levels.size;
        if (newStride > oldStride && withinDistance(distanceToChunkSquared(levels.bounds, camera.position), threshold, true)) {
          mesh.geometry = previous;
        }
      }
      tile.previous = mesh.geometry;
    }
  };
}

function noise(x: number, z: number) {
  const hash = (a: number, b: number) => {
    const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const xi = Math.floor(x / 18), zi = Math.floor(z / 18), fx = x / 18 - xi, fz = z / 18 - zi;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  return THREE.MathUtils.lerp(
    THREE.MathUtils.lerp(hash(xi, zi), hash(xi + 1, zi), sx),
    THREE.MathUtils.lerp(hash(xi, zi + 1), hash(xi + 1, zi + 1), sx), sz);
}

const grass = new THREE.Color(0x688d4e), dry = new THREE.Color(0x80995b);

/** The cropped grid ends at y=0. Continue it with untextured-in-the-distance ground under the scene fog. */
export function terrainBackdrop(hf: Heightfield, material: THREE.Material, range: number) {
  const { x0, z0 } = hf;
  const x1 = x0 + (hf.nx - 1) * hf.res, z1 = z0 + (hf.nz - 1) * hf.res;
  const soup = new TriSoup();
  const reach = 10000;
  const bounds: THREE.Box3[] = [];
  for (const [a, b, c, d] of [
    [-reach, -reach, x0, reach], [x1, -reach, reach, reach],
    [x0, -reach, x1, z0], [x0, z1, x1, reach],
  ]) {
    soup.tri([a, 0, b], [a, 0, d], [c, 0, b], grass.r, grass.g, grass.b);
    soup.tri([c, 0, b], [a, 0, d], [c, 0, d], grass.r, grass.g, grass.b);
    bounds.push(new THREE.Box3(new THREE.Vector3(a, 0, b), new THREE.Vector3(c, 0, d)));
  }
  const mesh = new THREE.Mesh(soup.build()!, material);
  mesh.name = 'ground backdrop';
  mesh.matrixAutoUpdate = false;
  const update = (position: THREE.Vector3, frustum: THREE.Frustum) => {
    mesh.visible = bounds.some(box => distanceToChunkSquared(box, position) < range * range && frustum.intersectsBox(box));
  };
  return { mesh, update };
}

export function terrainTile(hf: Heightfield, i0: number, j0: number, cells: number, material: THREE.Material, coverAt: (x: number, z: number) => THREE.Color | undefined, blendEdge = false) {
  const i1 = Math.min(hf.nx - 1, i0 + cells), j1 = Math.min(hf.nz - 1, j0 + cells);
  i0 = Math.max(0, i0);
  j0 = Math.max(0, j0);
  const { x0, z0, res } = hf;
  let lo = Infinity, hi = -Infinity;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const height = hf.at(i, j);
    lo = Math.min(lo, height);
    hi = Math.max(hi, height);
  }
  const floor = lo - 1;
  const bounds = new THREE.Box3(
    new THREE.Vector3(x0 + i0 * res, floor, z0 + j0 * res),
    new THREE.Vector3(x0 + i1 * res, hi, z0 + j1 * res),
  );

  const levels = new Map<number, THREE.BufferGeometry>();
  const strides = new Map<THREE.BufferGeometry, number>();
  function geometry(stride: number) {
    const cached = levels.get(stride);
    if (cached) return cached;
    const w = Math.ceil((i1 - i0) / stride) + 1, h = Math.ceil((j1 - j0) / stride) + 1;
    const pos: number[] = [], nor: number[] = [], col: number[] = [], idx: number[] = [];
    const rgb = new THREE.Color();
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const gi = Math.min(i1, i0 + i * stride), gj = Math.min(j1, j0 + j * stride);
      const x = x0 + gi * res, z = z0 + gj * res;
      pos.push(x, hf.at(gi, gj), z);
      const nx = hf.at(gi - 1, gj) - hf.at(gi + 1, gj), nz = hf.at(gi, gj - 1) - hf.at(gi, gj + 1);
      const l = Math.hypot(nx, 2 * res, nz);
      nor.push(nx / l, 2 * res / l, nz / l);
      const cover = coverAt(x, z);
      rgb.copy(cover ?? grass).lerp(dry, noise(x, z) * (cover ? 0.22 : 0.58))
        .multiplyScalar(0.94 + noise(x * 3.1 + 50, z * 3.1) * 0.13);
      if (blendEdge) {
        const inset = Math.min(gi, gj, hf.nx - 1 - gi, hf.nz - 1 - gj);
        rgb.lerp(grass, Math.max(0, 1 - inset / 4));
      }
      col.push(rgb.r, rgb.g, rgb.b);
    }
    for (let j = 0; j < h - 1; j++) for (let i = 0; i < w - 1; i++) {
      const a = j * w + i, b = a + 1, c = a + w, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }

    // Outward-facing skirts on both tiles close a mixed-LOD seam whichever edge is higher.
    const edge: number[] = [];
    for (let i = 0; i < w; i++) edge.push(i);
    for (let j = 1; j < h; j++) edge.push(j * w + w - 1);
    for (let i = w - 2; i >= 0; i--) edge.push((h - 1) * w + i);
    for (let j = h - 2; j > 0; j--) edge.push(j * w);
    for (const vertex of edge) {
      const k = vertex * 3;
      pos.push(pos[k], floor, pos[k + 2]);
      nor.push(nor[k], nor[k + 1], nor[k + 2]);
      col.push(col[k], col[k + 1], col[k + 2]);
    }
    for (let i = 0; i < edge.length; i++) {
      const j = (i + 1) % edge.length;
      idx.push(edge[i], edge[j], w * h + i, edge[j], w * h + j, w * h + i);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeBoundingSphere();
    levels.set(stride, g);
    strides.set(g, stride);
    return g;
  }

  const mesh = new THREE.Mesh(geometry(8), material);
  terrainLevels.set(mesh, { bounds, size: cells * res, strides });
  mesh.name = 'terrain';
  mesh.matrixAutoUpdate = false;
  return { mesh, bounds, geometry, flat: blendEdge && lo === 0 && hi === 0 };
}
