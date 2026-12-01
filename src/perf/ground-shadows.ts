import * as THREE from 'three';
import type { Heightfield } from '../heightfield';
import type { TreeRec } from '../trees';
import type { World } from '../world';

export interface ContactShadow { x: number; z: number; radius: number }

export function bakeGroundShadows(
  world: World, hf: Heightfield, heights: ReadonlyMap<number, { baseY: number; topY: number }>,
  trees: TreeRec[], contacts: ContactShadow[], sun: THREE.Vector3, realtime: boolean,
) {
  const started = performance.now();
  const [x0, z0, x1, z1] = world.rect;
  const canvas = document.createElement('canvas'), texel = 1.25;
  const width = canvas.width = Math.ceil((x1 - x0) / texel);
  const height = canvas.height = Math.ceil((z1 - z0) / texel);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.setTransform(1 / texel, 0, 0, 1 / texel, -x0 / texel, -z0 / texel);
  const slopeX = -sun.x / sun.y, slopeZ = -sun.z / sun.y;
  // Intersect the light ray with the DEM instead of projecting onto one horizontal plane.
  const project = (x: number, y: number, z: number): [number, number] => {
    let rise = Math.max(0, y - hf.heightAt(x, z));
    for (let i = 0; i < 3; i++) rise = Math.max(0, y - hf.heightAt(x + rise * slopeX, z + rise * slopeZ));
    return [x + rise * slopeX, z + rise * slopeZ];
  };
  if (!realtime) {
    ctx.fillStyle = '#fff';
    for (const building of world.buildings) {
      if (building.hidden) continue;
      const top = heights.get(building.idx)?.topY;
      if (top === undefined) continue;
      for (const poly of building.polys) {
        ctx.beginPath();
        const rings = [poly.outer, ...poly.holes];
        const projected = rings.map(ring => {
          const points: [number, number][] = [];
          for (let i = 0; i < ring.length; i += 2) {
            const p = project(ring[i], top, ring[i + 1]);
            if (i === 0) ctx.moveTo(...p); else ctx.lineTo(...p);
            points.push(p);
          }
          ctx.closePath();
          return points;
        });
        ctx.fill('evenodd');
        for (let r = 0; r < rings.length; r++) {
          const ring = rings[r], points = projected[r];
          for (let i = 0; i < points.length; i++) {
            const j = (i + 1) % points.length;
            ctx.beginPath();
            ctx.moveTo(ring[2 * i], ring[2 * i + 1]);
            ctx.lineTo(ring[2 * j], ring[2 * j + 1]);
            ctx.lineTo(...points[j]); ctx.lineTo(...points[i]);
            ctx.closePath();
            ctx.fill();
          }
        }
      }
    }
  }

  const stamp = document.createElement('canvas');
  stamp.width = stamp.height = 32;
  const brush = stamp.getContext('2d')!;
  const gradient = brush.createRadialGradient(16, 16, 3, 16, 16, 16);
  gradient.addColorStop(0, '#fff');
  gradient.addColorStop(0.55, 'rgba(255,255,255,0.65)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  brush.fillStyle = gradient;
  brush.fillRect(0, 0, 32, 32);
  for (const t of trees) {
    if (!realtime) {
      const [x, z] = project(t.x, hf.heightAt(t.x, t.z) + t.h * 0.63, t.z);
      const radius = t.h * (t.sp === 4 ? 0.25 : 0.35);
      ctx.globalAlpha = 0.72;
      ctx.drawImage(stamp, x - radius, z - radius * 0.84, radius * 2, radius * 1.68);
    }
    const contact = 1.25 + t.h * 0.055;
    ctx.globalAlpha = 0.62;
    ctx.drawImage(stamp, t.x - contact, t.z - contact, contact * 2, contact * 2);
  }
  ctx.globalAlpha = 0.68;
  for (const { x, z, radius } of contacts) {
    const r = Math.max(1.05, radius);
    ctx.drawImage(stamp, x - r, z - r, r * 2, r * 2);
  }

  const rgba = ctx.getImageData(0, 0, width, height).data;
  const mask = new Uint8Array(width * height);
  for (let i = 0, j = 3; i < mask.length; i++, j += 4) mask[i] = rgba[j];
  const texture = new THREE.DataTexture(mask, width, height, THREE.RedFormat);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return { texture, rect: new THREE.Vector4(x0, z0, 1 / (width * texel), 1 / (height * texel)), ms: Math.round(performance.now() - started), bytes: mask.length };
}
