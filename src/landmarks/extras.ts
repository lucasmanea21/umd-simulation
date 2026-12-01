// Photo-matched attachments that the facade shader cannot draw: monumental porticos on otherwise generic buildings.
import * as THREE from 'three';
import { balustrade, columnedFront, cupola, kitMaterials, type CupolaOptions } from '../kit';
import { batchFacade } from '../kit/batches';
import type { Building } from '../world';
import type { PhotoExtra } from './photo';

export type Extra = PhotoExtra | { type: 'cupola'; options: CupolaOptions };
export interface ExtrasInput { id: string; building: Building; baseY: number; extras: Extra[]; crown?: { x: number; y: number; z: number; ax: number; az: number } }

/** Longest outer edge whose outward normal points at (tx, tz); returns midpoint + normal. */
export function frontEdge(b: Building, tx: number, tz: number) {
  const r = b.polys[0].outer; let best: { mx: number; mz: number; nx: number; nz: number; len: number } | null = null, score = -Infinity;
  let area = 0; for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length; area += r[i] * r[j + 1] - r[j] * r[i + 1]; }
  const sign = area > 0 ? 1 : -1;
  for (let i = 0; i < r.length; i += 2) {
    const j = (i + 2) % r.length, dx = r[j] - r[i], dz = r[j + 1] - r[i + 1], len = Math.hypot(dx, dz); if (len < 8) continue;
    const nx = (dz / len) * sign, nz = (-dx / len) * sign, mx = (r[i] + r[j]) / 2, mz = (r[i + 1] + r[j + 1]) / 2;
    const toward = Math.max(0, nx * (tx - mx) + nz * (tz - mz)) / (Math.hypot(tx - mx, tz - mz) || 1);
    const s = len * toward ** 3; if (s > score) { score = s; best = { mx, mz, nx, nz, len }; }
  }
  return best;
}

export function buildExtras(entries: ExtrasInput[], ground?: (x: number, z: number) => number) {
  const root = new THREE.Group(); root.name = 'photo-extras';
  const pickables: THREE.Object3D[] = [];
  const m = kitMaterials();
  for (const { id, building, baseY, extras, crown } of entries) {
    for (const x of extras) {
      const group = new THREE.Group();
      if (x.type === 'cupola') {
        if (!crown) continue;
        // on the ridge of the main roof wing, its base sunk a little into the slopes (position and size are estimates)
        const tower = cupola(x.options, m);
        group.add(tower);
        group.position.set(crown.x, crown.y - 0.9, crown.z);
        group.rotation.y = Math.atan2(crown.ax, crown.az);
      } else {
        const e = frontEdge(building, 0, 0); if (!e) continue;
        const width = Math.min(x.width, e.len * 0.8);
        const portico = columnedFront({ columns: x.columns, order: x.order, width, height: x.height, depth: x.depth, pediment: x.pediment, stepRise: x.stepRise }, m);
        group.add(portico);
        if (x.balustrade) { const rail = balustrade(width + 0.6, 0.95, m); rail.position.set(0, (x.stepRise ?? 0.5) + x.height + 0.14, x.depth / 2); group.add(rail); }
        // stand on the terrain in front of the wall (the building base is its lowest ground point)
        const gy = ground ? Math.max(...[0.5, 0.5 + x.depth].map((d) => ground(e.mx + e.nx * d, e.mz + e.nz * d))) : baseY;
        group.position.set(e.mx, Math.max(baseY, Math.min(gy, baseY + 2.5)), e.mz);
        group.rotation.y = Math.atan2(e.nx, e.nz);
      }
      const batch = batchFacade(group, true);
      batch.userData.bid = building.idx; batch.name = 'extra:' + id + (x.type === 'cupola' ? ':cupola' : '');
      root.add(batch); pickables.push(batch);
    }
  }
  return { root, pickables };
}
