// Photo-matched attachments that the facade shader cannot draw: monumental porticos on otherwise generic buildings.
import * as THREE from 'three';
import { balustrade, columnedFront, cupola, kitMaterials, masonryVolume } from '../kit';
import { batchFacade, type FacadeShaderOptions } from '../kit/batches';
import type { Building } from '../world';
import type { BandsExtra, BarrelExtra, CupolaExtra, FrontAnchor, GlazedDrum, GlazedEntry, MassExtra, PhotoExtra, StairExtra, UpperBlock } from './photo';
import { arenaRoof, box, curtainWall, piece } from '../kit/bespoke';

export type Extra = PhotoExtra | BandsExtra | GlazedEntry | BarrelExtra | UpperBlock | GlazedDrum | MassExtra | StairExtra | CupolaExtra;
export interface ExtrasInput { id: string; building: Building; baseY: number; extras: Extra[]; crown?: { x: number; y: number; z: number; ax: number; az: number }; nearby?: boolean }

function archedGlazing(group: THREE.Group, width: number, height: number, frame: number) {
  const radius = width / 2, spring = height - radius;
  const opening = (r: number, bottom: number) => {
    const shape = new THREE.Shape();
    shape.moveTo(-r, bottom);
    shape.lineTo(r, bottom);
    shape.lineTo(r, spring);
    shape.absarc(0, spring, r, 0, Math.PI, false);
    shape.closePath();
    return new THREE.ShapeGeometry(shape, 12);
  };
  piece(group, opening(radius + .16, -.08), frame, 0, 0, -.02);
  piece(group, opening(radius, 0), 0x455b67);
  for (let n = -2; n <= 2; n++) {
    const x = n * radius / 3;
    const h = spring + Math.sqrt(radius * radius - x * x) - .07;
    box(group, frame, .075, h, .065, x, h / 2, .03);
  }
  for (let y = .67; y < height - .35; y += 1.08) {
    const d = Math.max(0, y - spring);
    const w = 2 * Math.sqrt(radius * radius - d * d) - .08;
    box(group, frame, w, .075, .065, 0, y, .03);
  }
}

/** Pick the wall seen from `from`, optionally at a mapped point on that frontage. */
export function frontEdge(b: Building, { from: [tx, tz] = [0, 0], anchor }: FrontAnchor) {
  const r = b.polys[0].outer; let best: { mx: number; mz: number; nx: number; nz: number; len: number } | null = null, score = -Infinity;
  let area = 0; for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length; area += r[i] * r[j + 1] - r[j] * r[i + 1]; }
  const sign = area > 0 ? 1 : -1;
  for (let i = 0; i < r.length; i += 2) {
    const j = (i + 2) % r.length, dx = r[j] - r[i], dz = r[j + 1] - r[i + 1], len = Math.hypot(dx, dz);
    if (len < (anchor ? .6 : 8)) continue;
    const ux = dx / len, uz = dz / len;
    const t = anchor ? THREE.MathUtils.clamp((anchor[0] - r[i]) * ux + (anchor[1] - r[i + 1]) * uz, 0, len) : len / 2;
    const nx = uz * sign, nz = -ux * sign, mx = r[i] + ux * t, mz = r[i + 1] + uz * t;
    const toward = Math.max(0, nx * (tx - mx) + nz * (tz - mz)) / (Math.hypot(tx - mx, tz - mz) || 1);
    const s = anchor ? 2 * toward - Math.hypot(anchor[0] - mx, anchor[1] - mz) : len * toward ** 3;
    if (s > score) { score = s; best = { mx, mz, nx, nz, len }; }
  }
  return best;
}


const hex = (c: string | undefined, d: number) => c ? parseInt(c.slice(1), 16) : d;
const MASS_COLOR = { brick: 0x9a5a45, stone: 0xcdc3ae, glass: 0x4a6577, white: 0xe6e4dc, panel: 0xc9c5ba, dark: 0x2f3236, metal: 0x8c959a, open: 0xe2ddd1 } as const;

/** Volume read from a photo (see MassExtra). Local frame: +z is the front (outward), x along the wall, y up from the base. */
function massVolume(group: THREE.Group, x: MassExtra) {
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
  } else if (x.material !== 'open') {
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
  if (x.plinth) {
    box(group, 0xc3b9a2, w * 1.16, x.plinth, d * 1.16, 0, -x.plinth / 2, 0);
    box(group, 0xd7cfbe, w * 1.21, .22, d * 1.21, 0, -.11, 0);
  }
  if (x.columns) {
    box(group, color, w + .45, .34, d + .5, 0, h - .17, 0);
    for (const z of x.material === 'open' ? [-1, 1] : [1]) for (let i = 0; i < x.columns; i++) {
      const px = ((i / Math.max(1, x.columns - 1)) - .5) * (w - .5);
      box(group, trim, .32, h, .36, px, h / 2, z * (d / 2 - .23));
    }
  }
  const doorXs = Array.from({ length: x.doors ?? 0 }, (_, i) =>
    (x.doorOffset ?? 0) + (x.doors === 1 ? 0 : (i / (x.doors! - 1) - .5) * (x.doorSpan ?? w * .6)));
  const arch = (px: number, py: number, radius: number, depth: number, tint: number) =>
    piece(group, new THREE.CircleGeometry(radius, 12, 0, Math.PI), tint, px, py, d / 2 + depth);
  if (x.windows) {
    const [rows, cols] = x.windows, y0 = doorXs.length && !x.entrySashes ? 3.6 : 0, fh = (h - y0) / rows;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const cx = (c + .5) * w / cols - w / 2, cy = y0 + (r + .5) * fh - (x.entrySashes ? .35 : 0);
      const ww = Math.min(x.entrySashes ? 1.85 : 1.5, w / cols * .58), wh = fh * .52;
      if (x.entrySashes && doorXs.some(dx => Math.abs(cx - dx) < (ww + 2.6) / 2 + .1)) continue;
      box(group, trim, ww + .2, wh + .2, .08, cx, cy, d / 2 + .045);
      box(group, glassC, ww, wh, .06, cx, cy, d / 2 + .093);
      box(group, trim, ww + .3, .14, .2, cx, cy - wh / 2 - .07, d / 2 + .08);
      box(group, trim, ww, .05, .06, cx, cy + wh * .22, d / 2 + .13);
      box(group, trim, .045, wh, .06, cx, cy, d / 2 + .13);
      if (x.arched) {
        arch(cx, cy + wh / 2, ww / 2 + .1, .085, trim);
        arch(cx, cy + wh / 2, ww / 2, .13, glassC);
      }
    }
  }
  for (const cx of doorXs) {
      box(group, trim, 2.6, 3.3, .14, cx, 1.65, d / 2 + .04);
      box(group, opening, 1.9, 2.75, .08, cx, 1.38, d / 2 + .1);
      box(group, trim, .07, 2.52, .03, cx, 1.3, d / 2 + .155);
      box(group, trim, 1.9, .07, .03, cx, 2.22, d / 2 + .155);
      if (x.arched) {
        arch(cx, 2.47, 1.14, .16, trim);
        arch(cx, 2.47, .94, .17, opening);
      } else box(group, trim, 3.1, .3, .5, cx, 3.45, d / 2 + .2);
  }
  if (x.band) box(group, trim, w * .86, .32, .1, 0, h - .37, d / 2 + .05);
  if (x.patternedBand) {
    const face = d / 2 + .035, y = h - .74;
    box(group, 0xa45b45, w, .98, .21, 0, y, face);
    for (let i = 0; i < Math.floor(w / .53); i++) {
      const px = (i + .5) * .53 - w / 2;
      box(group, i % 2 ? 0xb28651 : 0x593a30, .29, .29, .025, px, y, face + .12).rotation.z = Math.PI / 4;
      box(group, 0xb66b46, .18, .18, .027, px, y, face + .14).rotation.z = Math.PI / 4;
    }
  }
  if (x.balconies) {
    const floorH = h / x.balconies;
    for (let floor = 0; floor < x.balconies; floor++) {
      const y = floor * floorH;
      box(group, 0x627984, w, .23, d, 0, y + .06, 0);
      if (floor === 0) continue;
      for (const bar of [.16, .94]) box(group, 0xe7e3d8, w, .045, .048, 0, y + bar, d / 2);
      for (let k = 0; k <= 10; k++) box(group, 0xe7e3d8, .03, .81, .036, (k / 10 - .5) * w, y + .53, d / 2);
    }
  }
  if (x.oculus) {
    const radius = Math.min(.61, w * .24);
    piece(group, new THREE.CircleGeometry(radius + .10, 20), trim, 0, h - 1.05, d / 2 + .04);
    piece(group, new THREE.CircleGeometry(radius, 20), 0x4c3434, 0, h - 1.05, d / 2 + .052);
  }
  if (x.cornice) {
    box(group, x.material === 'brick' ? trim : color + 0x080808 > 0xffffff ? color : color + 0x080808, w + .5, .42, d + .5, 0, h + .21, 0);
  }
  if (x.clock) {
    box(group, 0xd4cab0, w + .1, h * .26, d + .1, 0, h * .87, 0);
    for (const [px, pz, ry] of [[0, d / 2, 0], [0, -d / 2, Math.PI]] as const) {
      const r = Math.min(w, d) * .3;
      const clock = new THREE.Group();
      clock.position.set(px, h * .86, pz + Math.cos(ry) * .065); clock.rotation.y = ry;
      piece(clock, new THREE.CircleGeometry(r, 24), 0xf1eee4);
      piece(clock, new THREE.RingGeometry(r * .96, r * 1.08, 24), 0x3c3934, 0, 0, .012);
      for (let i = 0; i < 12; i++) {
        const a = i * Math.PI / 6;
        const tick = box(clock, 0x48433a, .035, r * .19, .015, r * .78 * Math.sin(a), r * .78 * Math.cos(a), .017);
        tick.rotation.z = -a;
      }
      box(clock, 0x403a31, .038, r * .66, .021, r * .14, r * .19, .02).rotation.z = -.63;
      box(clock, 0x403a31, .048, r * .49, .022, -r * .21, r * .04, .025).rotation.z = 1.38;
      group.add(clock);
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
    if (x.solidRoof) {
      const end = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(d / 2, rise)]);
      const shell = new THREE.ExtrudeGeometry(end, { depth: w, bevelEnabled: false }).rotateY(-Math.PI / 2);
      piece(group, shell, color, w / 2, top, 0);
      const cap = box(group, rc, w + .26, .21, Math.hypot(d, rise) + .21, 0, top + rise / 2 + .09, 0);
      cap.rotation.x = -Math.atan2(rise, d);
    } else {
      const slab = box(group, rc, w + 1, .45, d + 2.5, 0, top + rise / 2, 1.25);
      slab.rotation.x = -Math.atan2(rise, d + 2.5);
      box(group, 0x7a4f32, w + .8, .08, d + 2.3, 0, top + rise / 2 - .26, 1.25).rotation.x = slab.rotation.x;
    }
  }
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
  for (const { id, building, baseY, extras, crown, nearby } of entries) {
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
          const e = frontEdge(building, x); if (!e) continue;
          const along = x.along ?? 0, out = (x.out ?? 0) + depth / 2;
          cx = e.mx - e.nz * along + e.nx * out; cz = e.mz + e.nx * along + e.nz * out; rot = Math.atan2(e.nx, e.nz);
        }
        if (x.type === 'mass') {
          massVolume(group, x);
          const sn = Math.sin(rot), cs = Math.cos(rot);
          const samples = [[0, 0], [-.48, .48], [.48, .48], [-.48, -.48], [.48, -.48]].map(([a, b]) =>
            ground(cx + cs * a * x.width + sn * b * x.depth, cz - sn * a * x.width + cs * b * x.depth));
          const gy = x.onGrade ? Math.max(...samples.slice(0, 3)) : baseY;
          group.position.set(cx, gy + (x.bottom ?? 0), cz);
          const foundation = gy + (x.bottom ?? 0) - Math.min(...samples) + .25;
          if (x.onGrade && x.foundation !== false && foundation > .25 && !x.plinth)
            box(group, hex(x.color, MASS_COLOR[x.material]), x.width, foundation, x.depth, 0, -foundation / 2, 0);
        } else {
          const grade = ground(cx, cz), top = (x.onGrade ? grade : baseY) + (x.top ?? 0);
          const run = x.run ?? Math.max(.68, Math.round(Math.max(0, top - grade) / .16) * .34);
          const depth = (x.landing ?? 1.6) + run;
          const foot = ground(cx + Math.sin(rot) * depth, cz + Math.cos(rot) * depth);
          if (top <= foot + .1) continue;
          stairFlight(group, { ...x, run }, top - foot);
          group.position.set(cx, foot, cz);
          box(group, hex(x.cheekColor, MASS_COLOR.stone), x.width, 1.8, depth, 0, -.9, depth / 2);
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
          box(bay, 0xd9d8cc, x.piers ? .42 : .14, x.height, x.piers ? .48 : .25, -chord / 2, x.height / 2, .16);
          group.add(bay);
        }
        piece(group, new THREE.CylinderGeometry(x.radius * 1.04, x.radius * 1.04, .5, sides), 0xdedbcf, 0, x.height + .23, 0);
      } else {
        const e = frontEdge(building, x); if (!e) continue;
        const width = x.anchor ? x.width : Math.min(x.width, e.len * 0.8);
        if (x.type === 'portico') {
          const trim = x.trimColor ? kitMaterials({ trimColor: x.trimColor }) : m;
          group.add(columnedFront({ ...x, width }, trim));
          if (x.balustrade) {
            const rail = balustrade(width + 0.6, 0.95, trim);
            rail.position.set(0, (x.stepRise ?? 0.5) + x.height + 0.14, x.depth / 2);
            group.add(rail);
          }
        } else {
          const color = x.color ? parseInt(x.color.slice(1), 16) : 0xb9b7ad;
          const glazed = new THREE.Group();
          glazed.position.z = x.depth;
          const surround = hex(x.surround, color);
          if (x.arched && x.height >= width / 2) archedGlazing(glazed, width, x.height, surround);
          else curtainWall(glazed, width, x.height, x.rows, 'near');
          group.add(glazed);
          if (!x.arched) {
            for (const side of [-1, 1]) box(group, surround, x.surround ? .65 : .24, x.height, x.depth + 0.3, side * width / 2, x.height / 2, x.depth / 2);
            if (x.surround) box(group, surround, width + .65, .42, x.depth + .28, 0, x.height - .04, x.depth / 2);
          }
          if (x.fins) {
            const { count, width: finWidth, depth } = x.fins;
            for (let i = 1; i < count; i++) {
              box(group, surround, finWidth, x.height, depth, width * (i / count - .5), x.height / 2, x.depth + depth / 2);
            }
          }
          if (x.door) {
            for (const side of [-1, 1]) {
              box(group, 0xd8d6ca, 1.36, 2.5, .15, side * .69, 1.25, x.depth + .19);
              box(group, 0x3b5662, 1.18, 2.05, .04, side * .69, 1.31, x.depth + .28);
            }
          }
          if (x.canopy) {
            const length = x.canopy + x.depth, rise = x.canopyRise ?? 0;
            const canopy = box(group, color, width + .6, .28, Math.hypot(length, rise), 0, x.height + rise / 2, length / 2);
            canopy.rotation.x = -Math.atan2(rise, length);
            for (const side of [-1, 1]) box(group, surround, rise ? .4 : .19, x.height + rise, rise ? .45 : .19,
              side * (width / 2 - .38), (x.height + rise) / 2, length - .25);
          }
        }
        // stand on the terrain in front of the wall (the building base is its lowest ground point)
        const gy = Math.max(...[0.5, 0.5 + x.depth].map((d) => ground(e.mx + e.nx * d, e.mz + e.nz * d)));
        const bottom = x.type === 'glazed-entry' ? x.bottom ?? 0 : 0;
        group.position.set(e.mx, Math.max(baseY, Math.min(gy, baseY + 8)) + bottom, e.mz);
        group.rotation.y = Math.atan2(e.nx, e.nz);
      }
      const batch = batchFacade(group, false, undefined, x.type === 'upper-block' || x.type === 'mass' || x.type === 'stair' ? shader : undefined);
      batch.userData.bid = building.idx; batch.name = 'extra:' + id + (x.type === 'cupola' ? ':cupola' : '');
      batch.userData.stairDetail = x.type === 'stair';
      batch.userData.photoBatch2 = nearby;
      batch.userData.entranceDetail = x.type === 'portico' || x.type === 'glazed-entry' || (x.type === 'mass' && (x.width * x.height < 90 || x.onGrade));
      root.add(batch); pickables.push(batch);
    }
  }
  return { root, pickables };
}
