// Photo-matched attachments that the facade shader cannot draw: monumental porticos on otherwise generic buildings.
import * as THREE from 'three';
import { balustrade, columnedFront, cupola, kitMaterials, masonryVolume, type CupolaOptions } from '../kit';
import { batchFacade, type FacadeShaderOptions } from '../kit/batches';
import type { Building } from '../world';
import type { BandsExtra, BarrelExtra, GlazedDrum, GlazedEntry, MassExtra, PhotoExtra, StairExtra, UpperBlock } from './photo';
import { arenaRoof, box, curtainWall, piece } from '../kit/bespoke';

export type Extra = PhotoExtra | BandsExtra | GlazedEntry | BarrelExtra | UpperBlock | GlazedDrum | MassExtra | StairExtra | { type: 'cupola'; options: CupolaOptions };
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


const hex = (c: string | undefined, d: number) => c ? parseInt(c.slice(1), 16) : d;
const MASS_COLOR = { brick: 0x9a5a45, stone: 0xcdc3ae, glass: 0x4a6577, white: 0xe6e4dc, panel: 0xc9c5ba, dark: 0x2f3236, metal: 0x8c959a } as const;

/** Volume read from a photo (see MassExtra). Local frame: +z is the front (outward), x along the wall, y up from the base. */
function massVolume(group: THREE.Group, x: MassExtra, m: ReturnType<typeof kitMaterials>) {
  const { width: w, depth: d, height: h } = x;
  const color = hex(x.color, MASS_COLOR[x.material]);
  const trim = 0xe2ddd0, opening = 0x23282d, glassC = 0x3f5a6b;
  if (x.material === 'brick') {
    const ring = [new THREE.Vector2(-w / 2, -d / 2), new THREE.Vector2(w / 2, -d / 2), new THREE.Vector2(w / 2, d / 2), new THREE.Vector2(-w / 2, d / 2)];
    const body = new THREE.Mesh(masonryVolume(ring, h), kitMaterials({ brickColor: x.color ?? '#9a5a45' }).brick);
    group.add(body);
  } else if (x.material === 'glass') {
    box(group, 0x6f7f86, w - .1, h, d - .1, 0, h / 2, 0);
    const floors = Math.max(1, Math.round(h / 4));
    for (const [face, len, rot] of [[d / 2, w, 0], [-d / 2, w, Math.PI], [w / 2, d, Math.PI / 2], [-w / 2, d, -Math.PI / 2]] as const) {
      const g = new THREE.Group(); g.rotation.y = rot;
      if (rot === 0 || rot === Math.PI) g.position.z = face; else g.position.x = face;
      g.position.z += rot === 0 ? -.06 : rot === Math.PI ? .06 : 0; g.position.x += rot === Math.PI / 2 ? -.06 : rot === -Math.PI / 2 ? .06 : 0;
      curtainWall(g, len, h, floors, 'far');
      for (let k = 1; k < Math.round(len / 1.6); k++) box(g, 0x55636a, .07, h, .08, -len / 2 + k * len / Math.round(len / 1.6), h / 2, .16);
      group.add(g);
    }
  } else {
    box(group, color, w, h, d, 0, h / 2, 0);
    if (x.material === 'stone' || x.material === 'panel') {
      const courses = Math.floor(h / .6);
      for (let k = 1; k < courses; k++) box(group, color - 0x0a0a0a, w + .02, .025, d + .02, 0, k * .6, 0);
    }
    if (x.material === 'metal') for (let k = 1; k < h / .5; k++) box(group, 0x6d767c, w + .06, .05, d + .06, 0, k * .5, 0);
  }
  if (x.glassFront) {
    const g = new THREE.Group(); g.position.z = d / 2 + .02;
    curtainWall(g, w * .86, h * .9, Math.max(1, Math.round(h / 4)), 'far'); group.add(g);
  }
  if (x.windows) {
    const [rows, cols] = x.windows, fh = (h - (x.doors ? 3.6 : 0)) / rows, y0 = x.doors ? 3.6 : 0;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const cx = (c + .5) * w / cols - w / 2, cy = y0 + (r + .5) * fh;
      const ww = Math.min(1.5, w / cols * .5), wh = fh * .58;
      box(group, glassC, ww, wh, .06, cx, cy, d / 2 + .02);
      box(group, trim, ww + .3, .14, .2, cx, cy - wh / 2 - .07, d / 2 + .08);
      if (x.arched) piece(group, new THREE.CylinderGeometry(ww / 2, ww / 2, .06, 10, 1, false, 0, Math.PI).rotateX(Math.PI / 2).rotateZ(Math.PI / 2), glassC, cx, cy + wh / 2, d / 2 + .02);
    }
  }
  if (x.doors) {
    for (let i = 0; i < x.doors; i++) {
      const cx = x.doors === 1 ? 0 : (i / (x.doors - 1) - .5) * w * .6;
      box(group, trim, 2.6, 3.3, .14, cx, 1.65, d / 2 + .04);
      box(group, opening, 1.9, 2.75, .08, cx, 1.38, d / 2 + .1);
      if (x.arched) piece(group, new THREE.CylinderGeometry(.95, .95, .08, 12, 1, false, 0, Math.PI).rotateX(Math.PI / 2).rotateZ(Math.PI / 2), opening, cx, 2.75, d / 2 + .1);
      box(group, trim, 3.1, .3, .5, cx, 3.45, d / 2 + .2);
    }
  }
  if (x.band) box(group, trim, w * .7, .55, .08, 0, h - 1.25, d / 2 + .05);
  if (x.cornice) {
    box(group, x.material === 'brick' ? trim : color + 0x080808 > 0xffffff ? color : color + 0x080808, w + .5, .42, d + .5, 0, h + .21, 0);
  }
  if (x.clock) {
    for (const [px, pz, ry] of [[0, d / 2, 0], [0, -d / 2, Math.PI], [w / 2, 0, Math.PI / 2], [-w / 2, 0, -Math.PI / 2]] as const) {
      const r = Math.min(w, d) * .3;
      const face = piece(group, new THREE.CircleGeometry(r, 20), 0xf1eee4, px + Math.sin(ry) * .06, h * .84, pz + Math.cos(ry) * .06); face.rotation.y = ry;
      const ring = piece(group, new THREE.RingGeometry(r, r * 1.12, 20), 0x2d3033, px + Math.sin(ry) * .07, h * .84, pz + Math.cos(ry) * .07); ring.rotation.y = ry;
    }
  }
  const top = h + (x.cornice ? .42 : 0), rise = x.roofRise ?? Math.min(w, d) * .35, rc = hex(x.roofColor, 0x4f555c);
  if (x.roof === 'pyramid' || x.roof === 'hip') {
    const g = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1).rotateY(Math.PI / 4);
    if (x.roof === 'pyramid') { g.scale(w + .4, rise, d + .4); piece(group, g, rc, 0, top + rise / 2, 0); }
    else {
      const long = Math.max(w, d), short = Math.min(w, d), along = w >= d;
      const shape = new THREE.Shape([new THREE.Vector2(-long / 2 - .3, 0), new THREE.Vector2(long / 2 + .3, 0), new THREE.Vector2(long / 2 - short / 2, rise), new THREE.Vector2(-long / 2 + short / 2, rise)]);
      const ridge = new THREE.ExtrudeGeometry(shape, { depth: short + .6, bevelEnabled: false }).translate(0, 0, -(short + .6) / 2);
      // squash the ends into hips by moving the top vertices inward
      const p = ridge.getAttribute('position');
      for (let i = 0; i < p.count; i++) if (p.getY(i) > rise * .5) p.setZ(i, 0);
      ridge.computeVertexNormals();
      const mesh = piece(group, ridge, rc, 0, top, 0); if (!along) mesh.rotation.y = Math.PI / 2;
    }
  } else if (x.roof === 'gable') {
    const shape = new THREE.Shape([new THREE.Vector2(-w / 2 - .3, 0), new THREE.Vector2(w / 2 + .3, 0), new THREE.Vector2(0, rise)]);
    piece(group, new THREE.ExtrudeGeometry(shape, { depth: d + .5, bevelEnabled: false }).translate(0, 0, -(d + .5) / 2), rc, 0, top, 0);
  } else if (x.roof === 'shed') {
    // a canopy slab tilting up toward the front (SPH entrance roof)
    const slab = box(group, rc, w + 1, .45, d + 2.5, 0, top + rise / 2, 1.25); slab.rotation.x = -Math.atan2(rise, d + 2.5);
    box(group, 0x7a4f32, w + .8, .08, d + 2.3, 0, top + rise / 2 - .26, 1.25).rotation.x = -Math.atan2(rise, d + 2.5);
  }
  void m;
}

/** Steps from the floor level at the wall down to the grade in front (see StairExtra). Local +z points away from the wall. */
function stairFlight(group: THREE.Group, x: StairExtra, rise: number) {
  const color = hex(x.color, 0xd9d5cb), cheek = hex(x.cheekColor, 0xcfc8b8);
  const landing = x.landing ?? 1.6, steps = Math.max(2, Math.round(rise / .16)), run = x.run ?? steps * .34;
  const tread = run / steps;
  box(group, color, x.width, rise, landing, 0, rise / 2, landing / 2);
  for (let i = 0; i < steps; i++) {
    const hgt = rise * (steps - i) / steps;
    box(group, i % 2 ? color : color - 0x060606, x.width, hgt, tread + .02, 0, hgt / 2, landing + (i + .5) * tread);
  }
  if (x.cheeks !== false) for (const s of [-1, 1]) {
    const len = landing + run, wall = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(len + .3, 0), new THREE.Vector2(len + .3, .9), new THREE.Vector2(landing, rise + .9), new THREE.Vector2(0, rise + .9)]);
    const g = new THREE.ExtrudeGeometry(wall, { depth: .45, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(s * (x.width / 2 + .22) + .225, 0, 0);
    piece(group, g, cheek);
  }
  for (let r = 0; r < (x.rails ?? 0); r++) {
    const rx = x.rails === 1 ? 0 : (r / ((x.rails ?? 2) - 1) - .5) * (x.width - .6);
    const rail = box(group, 0x3a3d40, .06, .06, Math.hypot(run, rise), rx, rise / 2 + .95, landing + run / 2);
    rail.rotation.x = Math.atan2(rise, run);
    for (const t of [0, .5, 1]) box(group, 0x3a3d40, .05, .95, .05, rx, rise * (1 - t) + .47, landing + run * t);
  }
}

export function buildExtras(entries: ExtrasInput[], ground: (x: number, z: number) => number, shader?: FacadeShaderOptions) {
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
      } else if (x.type === 'upper-block') {
        const w = x.width / 2, d = x.depth / 2;
        const ring = [new THREE.Vector2(-w, -d), new THREE.Vector2(w, -d), new THREE.Vector2(w, d), new THREE.Vector2(-w, d)];
        group.add(new THREE.Mesh(masonryVolume(ring, x.height), kitMaterials({ brickColor: x.color }).brick));
        box(group, 0x7d7a72, x.width + .25, .24, x.depth + .25, 0, x.height, 0);
        group.position.set(x.center[0], baseY + x.bottom, x.center[1]);
      } else if (x.type === 'mass' || x.type === 'stair') {
        let cx: number, cz: number, rot: number;
        const depth = x.type === 'mass' ? x.depth : 0;
        if (x.type === 'mass' && x.center) {
          [cx, cz] = x.center; const f = x.facing ?? [cx, cz + 1]; rot = Math.atan2(f[0] - cx, f[1] - cz);
        } else {
          const e = frontEdge(building, ...(x.from ?? [0, 0])); if (!e) continue;
          const along = x.along ?? 0, out = (x.out ?? 0) + depth / 2;
          cx = e.mx - e.nz * along + e.nx * out; cz = e.mz + e.nx * along + e.nz * out; rot = Math.atan2(e.nx, e.nz);
        }
        if (x.type === 'mass') {
          massVolume(group, x, m);
          const gy = x.onGrade ? Math.min(...[[0, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]].map(([a, b]) => ground(cx + a * x.width * .45, cz + b * x.depth * .45))) : baseY;
          group.position.set(cx, gy + (x.bottom ?? 0), cz);
          if (x.onGrade && gy + (x.bottom ?? 0) > ground(cx, cz) - .05) box(group, MASS_COLOR.stone, x.width, 3, x.depth, 0, -1.5, 0);
        } else {
          const top = baseY + (x.top ?? 0);
          const steps = Math.round(Math.max(0, top - ground(cx, cz)) / .16);
          const run = x.run ?? steps * .34;
          const foot = ground(cx + Math.sin(rot) * ((x.landing ?? 1.6) + run), cz + Math.cos(rot) * ((x.landing ?? 1.6) + run));
          const rise = Math.max(.32, top - foot);
          stairFlight(group, x, rise);
          group.position.set(cx, top - rise, cz);
          box(group, MASS_COLOR.stone, x.width + .9, 2.5, (x.landing ?? 1.6) + (x.run ?? Math.round(rise / .16) * .34), 0, -1.25, ((x.landing ?? 1.6) + (x.run ?? Math.round(rise / .16) * .34)) / 2);
        }
        group.rotation.y = rot;
      } else if (x.type === 'glazed-drum') {
        group.position.set(x.center[0], Math.max(baseY, ground(...x.center)), x.center[1]);
        const sides = 16, chord = 2 * x.radius * Math.tan(Math.PI / sides);
        for (let i = 0; i < sides; i++) {
          const angle = 2 * Math.PI * i / sides;
          const bay = new THREE.Group();
          bay.position.set(x.radius * Math.sin(angle), 0, x.radius * Math.cos(angle));
          bay.rotation.y = angle;
          curtainWall(bay, chord, x.height, x.floors, 'far');
          box(bay, 0xd0cec2, .14, x.height, .25, -chord / 2, x.height / 2, .14);
          group.add(bay);
        }
        piece(group, new THREE.CylinderGeometry(x.radius * 1.04, x.radius * 1.04, .5, sides), 0xdedbcf, 0, x.height + .23, 0);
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
        const gy = Math.max(...[0.5, 0.5 + x.depth].map((d) => ground(e.mx + e.nx * d, e.mz + e.nz * d)));
        group.position.set(e.mx, Math.max(baseY, Math.min(gy, baseY + 8)), e.mz);
        group.rotation.y = Math.atan2(e.nx, e.nz);
      }
      const batch = batchFacade(group, false, undefined, x.type === 'upper-block' || x.type === 'mass' || x.type === 'stair' ? shader : undefined);
      batch.userData.bid = building.idx; batch.name = 'extra:' + id + (x.type === 'cupola' ? ':cupola' : '');
      batch.userData.entranceDetail = x.type === 'portico' || x.type === 'glazed-entry' || x.type === 'stair' || (x.type === 'mass' && x.width * x.height < 90);
      root.add(batch); pickables.push(batch);
    }
  }
  return { root, pickables };
}
