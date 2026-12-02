import * as THREE from 'three';
import type { Heightfield } from '../heightfield';
import type { TreeRec } from '../trees';
import type { World } from '../world';

export interface ContactShadow { x: number; z: number; radius: number }

export function bakeGroundShadows(
  world: World, hf: Heightfield, heights: ReadonlyMap<number, { baseY: number; topY: number }>,
  trees: TreeRec[], contacts: ContactShadow[], sun: THREE.Vector3, realtime: boolean, lamps: readonly { x: number; z: number }[],
) {
  const started = performance.now();
  const [x0, z0, x1, z1] = world.rect;
  const texel = 1.25;
  const width = Math.ceil((x1 - x0) / texel), height = Math.ceil((z1 - z0) / texel);
  const mask = new Uint8Array(width * height);
  const pools = new Uint8Array(mask.length);
  type Point = [number, number];
  const pixel = (x: number, z: number): Point => [(x - x0) / texel - 0.5, (z - z0) / texel - 0.5];
  const edges: number[] = [];
  function raster(rings: Point[][]) {
    let lo = Infinity, hi = -Infinity;
    for (const ring of rings) for (const [, y] of ring) { lo = Math.min(lo, y); hi = Math.max(hi, y); }
    for (let y = Math.max(0, Math.ceil(lo)); y <= Math.min(height - 1, Math.floor(hi)); y++) {
      edges.length = 0;
      for (const ring of rings) {
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i++) {
          const [ax, ay] = ring[j], [bx, by] = ring[i];
          if ((ay > y) !== (by > y)) edges.push(ax + (bx - ax) * (y - ay) / (by - ay));
        }
      }
      edges.sort((a, b) => a - b);
      for (let i = 0; i + 1 < edges.length; i += 2) {
        const first = Math.max(0, Math.ceil(edges[i])), last = Math.min(width - 1, Math.floor(edges[i + 1]));
        if (last >= first) mask.fill(255, y * width + first, y * width + last + 1);
      }
    }
  }
  function blob(target: Uint8Array, x: number, z: number, radiusX: number, radiusZ: number, opacity: number) {
    const [cx, cy] = pixel(x, z), rx = radiusX / texel, ry = radiusZ / texel;
    const minX = Math.max(0, Math.ceil(cx - rx)), maxX = Math.min(width - 1, Math.floor(cx + rx));
    for (let y = Math.max(0, Math.ceil(cy - ry)); y <= Math.min(height - 1, Math.floor(cy + ry)); y++) {
      const dz = ((y - cy) / ry) ** 2, row = y * width;
      for (let px = minX; px <= maxX; px++) {
        const r2 = dz + ((px - cx) / rx) ** 2;
        if (r2 >= 1) continue;
        const t = 1 - r2;
        const alpha = opacity * t * t * (3 - 2 * t);
        const j = row + px;
        if (alpha > target[j]) target[j] = alpha;
      }
    }
  }
  const directional = !realtime && sun.y >= Math.sin(8 * Math.PI / 180);
  const divisor = directional ? sun.y : 1;
  const slopeX = -sun.x / divisor, slopeZ = -sun.z / divisor;
  // Intersect the light ray with the DEM instead of projecting onto one horizontal plane.
  const project = (x: number, y: number, z: number): [number, number] => {
    let rise = Math.max(0, y - hf.heightAt(x, z));
    for (let i = 0; i < 3; i++) rise = Math.max(0, y - hf.heightAt(x + rise * slopeX, z + rise * slopeZ));
    return [x + rise * slopeX, z + rise * slopeZ];
  };
  if (directional) {
    for (const building of world.buildings) {
      if (building.hidden) continue;
      const heightsAtBuilding = heights.get(building.idx);
      if (!heightsAtBuilding) continue;
      const { topY, baseY } = heightsAtBuilding;
      for (const poly of building.polys) {
        const rings = [poly.outer, ...poly.holes];
        const ground = rings.map(ring => {
          const pts: Point[] = [];
          for (let i = 0; i < ring.length; i += 2) pts.push(pixel(...project(ring[i], baseY + (building.minHeight ?? 0), ring[i + 1])));
          return pts;
        });
        const roof = rings.map(ring => {
          const pts: Point[] = [];
          for (let i = 0; i < ring.length; i += 2) pts.push(pixel(...project(ring[i], topY, ring[i + 1])));
          return pts;
        });
        raster(roof);
        for (let r = 0; r < rings.length; r++) {
          for (let i = 0; i < ground[r].length; i++) {
            const j = (i + 1) % ground[r].length;
            raster([[ground[r][i], ground[r][j], roof[r][j], roof[r][i]]]);
          }
        }
      }
    }
  }
  for (const t of trees) {
    if (directional) {
      const [x, z] = project(t.x, hf.heightAt(t.x, t.z) + t.h * 0.68, t.z);
      const radius = t.h * (t.sp === 4 ? 0.25 : 0.35);
      blob(mask, x, z, radius, radius * 0.88, 192);
    }
    const contact = 1.25 + t.h * 0.055;
    blob(mask, t.x, t.z, contact, contact, 162);
  }
  for (const { x, z, radius } of contacts) {
    const r = Math.max(1.05, radius);
    blob(mask, x, z, r, r, 174);
  }

  // Keep the daytime shadow lookup single-channel and upload the lamp mask when its shader needs it.
  for (const { x, z } of lamps) blob(pools, x, z, 7.5, 7.5, 255);
  const textureFor = (data: Uint8Array) => {
    const texture = new THREE.DataTexture(data, width, height, THREE.RedFormat);
    texture.magFilter = texture.minFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return texture;
  };
  return {
    texture: textureFor(mask), lampTexture: textureFor(pools), directional,
    rect: new THREE.Vector4(x0, z0, 1 / (width * texel), 1 / (height * texel)),
    ms: Math.round(performance.now() - started), bytes: mask.length + pools.length,
  };
}
