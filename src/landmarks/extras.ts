// Photo-matched attachments that the facade shader cannot draw: monumental porticos on otherwise generic buildings.
import * as THREE from 'three';
import { balustrade, columnedFront, cupola, kitMaterials, type CupolaOptions } from '../kit';
import { batchFacade } from '../kit/batches';
import type { Building } from '../world';
import type { BandsExtra, BarrelExtra, GlazedEntry, PhotoExtra } from './photo';
import { arenaRoof, box, curtainWall, piece } from '../kit/bespoke';

export type Extra = PhotoExtra | BandsExtra | GlazedEntry | BarrelExtra | { type: 'cupola'; options: CupolaOptions };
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
      if (x.type === 'bands') {
        if (x.ways && !x.ways.includes(building.id)) continue;
        // one slab per outline edge (top, soffit, front), projecting `depth` outward; robust to spiky or self-touching outlines
        const r = building.polys[0].outer;
        let area = 0; for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length; area += r[i] * r[j + 1] - r[j] * r[i + 1]; }
        const sg = area > 0 ? 1 : -1;
        const base = baseY + (building.minHeight ?? 0), levels = building.levels ?? Math.max(1, Math.round((building.height - (building.minHeight ?? 0)) / 3.5));
        const fh = (building.height - (building.minHeight ?? 0)) / levels;
        const pos: number[] = [];
        const quad = (a: number[], b: number[], c: number[], d: number[], n: number[]) => {
          const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
          const flip = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2] < 0;
          pos.push(...(flip ? [...a, ...c, ...b, ...a, ...d, ...c] : [...a, ...b, ...c, ...a, ...c, ...d]));
        };
        for (let k = x.fromFloor; k <= levels; k++) {
          const y0 = base + k * fh - x.thickness, y1 = base + k * fh;
          for (let i = 0; i < r.length; i += 2) {
            const j = (i + 2) % r.length, dx = r[j] - r[i], dz = r[j + 1] - r[i + 1], len = Math.hypot(dx, dz); if (len < .3) continue;
            const nx = sg * dz / len * x.depth, nz = -sg * dx / len * x.depth, ex = dx / len * x.depth * .5, ez = dz / len * x.depth * .5;
            const P = [r[i] - ex, r[i + 1] - ez], Q = [r[j] + ex, r[j + 1] + ez];
            const p0 = [P[0], y1, P[1]], q0 = [Q[0], y1, Q[1]], q1 = [Q[0] + nx, y1, Q[1] + nz], p1 = [P[0] + nx, y1, P[1] + nz];
            quad(p0, q0, q1, p1, [0, 1, 0]);
            quad([p0[0], y0, p0[2]], [q0[0], y0, q0[2]], [q1[0], y0, q1[2]], [p1[0], y0, p1[2]], [0, -1, 0]);
            quad([p1[0], y0, p1[2]], [q1[0], y0, q1[2]], q1, p1, [nx, 0, nz]);
          }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.computeVertexNormals();
        piece(group, g, parseInt(x.color.slice(1), 16));
      } else if (x.type === 'cupola') {
        if (!crown) continue;
        // on the ridge of the main roof wing, its base sunk a little into the slopes (position and size are estimates)
        const tower = cupola(x.options, m);
        group.add(tower);
        group.position.set(crown.x, crown.y - 0.9, crown.z);
        group.rotation.y = Math.atan2(crown.ax, crown.az);
      } else if (x.type === 'barrel') {
        group.position.set(x.center[0], baseY + x.spring, x.center[1]);
        group.rotation.y = x.bearing * Math.PI / 180;
        arenaRoof(group, x.width, x.length, x.rise, 'far');
      } else {
        const e = frontEdge(building, ...(x.from ?? [0, 0])); if (!e) continue;
        const width = Math.min(x.width, e.len * 0.8);
        if (x.type === 'portico') {
          const trim = x.trimColor ? kitMaterials({ trimColor: x.trimColor }) : m;
          group.add(columnedFront({ columns: x.columns, order: x.order, width, height: x.height, depth: x.depth, pediment: x.pediment, oculus: x.oculus, stepRise: x.stepRise }, trim));
          if (x.balustrade) {
            const rail = balustrade(width + 0.6, 0.95, trim);
            rail.position.set(0, (x.stepRise ?? 0.5) + x.height + 0.14, x.depth / 2);
            group.add(rail);
          }
        } else {
          const color = x.color ? parseInt(x.color.slice(1), 16) : 0xb9b7ad;
          const glazed = new THREE.Group();
          glazed.position.z = x.depth;
          curtainWall(glazed, width, x.height, x.rows, 'near');
          group.add(glazed);
          for (const side of [-1, 1]) box(group, color, 0.24, x.height, x.depth + 0.1, side * width / 2, x.height / 2, x.depth / 2);
          if (x.canopy) {
            box(group, color, width + 0.6, 0.25, x.canopy + x.depth, 0, x.height, (x.canopy + x.depth) / 2);
            for (const side of [-1, 1]) box(group, color, 0.19, x.height, 0.19, side * (width / 2 - 0.38), x.height / 2, x.canopy + x.depth - 0.25);
          }
        }
        // stand on the terrain in front of the wall (the building base is its lowest ground point)
        const gy = ground ? Math.max(...[0.5, 0.5 + x.depth].map((d) => ground(e.mx + e.nx * d, e.mz + e.nz * d))) : baseY;
        group.position.set(e.mx, Math.max(baseY, Math.min(gy, baseY + 8)), e.mz);
        group.rotation.y = Math.atan2(e.nx, e.nz);
      }
      const batch = batchFacade(group, false);
      batch.userData.bid = building.idx; batch.name = 'extra:' + id + (x.type === 'cupola' ? ':cupola' : '');
      root.add(batch); pickables.push(batch);
    }
  }
  return { root, pickables };
}
