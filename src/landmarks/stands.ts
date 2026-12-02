// Venue parts from photo batch 2 that the facade shader cannot express: raked grandstands, brick concourse arcades,
// open concrete stair frames and ramp drums. Everything is built in world coordinates from the mapped footprints and is
// merged into the venue batches in venues.ts (one draw call per venue LOD). Row counts, heights and bay widths are
// estimates read from the credited references, not surveyed.
import * as THREE from 'three';
import { TriSoup } from '../geo';
import type { Heightfield } from '../heightfield';
import { box, piece, ringPoints, stadiumStands, type Detail } from '../kit/bespoke';
import { kitMaterials, masonryVolume } from '../kit';

type V2 = THREE.Vector2;
type P3 = [number, number, number];

/** Two triangles whose normal points along `toward` (x, y, z). */
export function quadToward(soup: TriSoup, a: P3, b: P3, c: P3, d: P3, color: THREE.Color, toward: P3) {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const flip = n[0] * toward[0] + n[1] * toward[1] + n[2] * toward[2] < 0;
  const [p, q, r, s] = flip ? [a, d, c, b] : [a, b, c, d];
  soup.tri(p, q, r, color.r, color.g, color.b);
  soup.tri(p, r, s, color.r, color.g, color.b);
}

/** Upward-facing horizontal face over an x/z outline at y = 0. */
export function flatTop(points: V2[]) {
  const geometry = new THREE.ShapeGeometry(new THREE.Shape(points.map(p => new THREE.Vector2(p.x, -p.y))));
  return geometry.rotateX(-Math.PI / 2);
}

const lowest = (hf: Heightfield, pts: V2[]) => Math.min(...pts.map(p => hf.heightAt(p.x, p.y)));

function chain(points: V2[], from: number, to: number) {
  const out: V2[] = [];
  for (let i = from; ; i = (i + 1) % points.length) { out.push(points[i]); if (i === to) break; }
  return out;
}

function resample(line: V2[], n: number) {
  const lengths = [0];
  for (let i = 1; i < line.length; i++) lengths.push(lengths[i - 1] + line[i].distanceTo(line[i - 1]));
  const total = lengths.at(-1)!;
  return Array.from({ length: n + 1 }, (_, k) => {
    const s = total * k / n;
    let i = 1; while (i < line.length - 1 && lengths[i] < s) i++;
    const t = (s - lengths[i - 1]) / Math.max(1e-6, lengths[i] - lengths[i - 1]);
    return line[i - 1].clone().lerp(line[i], THREE.MathUtils.clamp(t, 0, 1));
  });
}

export interface GrandstandSpec {
  /** Ring vertex indices: the field-side edge runs from `inner[0]` to `inner[1]` in ring order. The back runs from `outer[0]` to `outer[1]`. */
  inner: [number, number];
  outer: [number, number];
  rows?: number;
  rise?: number;
  /** Fractions along the stand that have red chairback seats instead of aluminum benches. */
  red?: [number, number][];
  /** Concrete field wall in front of row 1 (m). */
  frontWall?: number;
  /** Seat runs start this high above the lowest ground in front of the stand. */
  lift?: number;
  /** Roofed rear rows: canopy from this fraction of the depth to the back, on white columns. */
  canopy?: { from: number; height: number; color?: string };
  /** Black pipe rail along the back. */
  rail?: boolean;
  /** Section length target (m). */
  section?: number;
  /** Constant stand depth (m) from the field-side edge, for outlines that include a press box or concourse behind. */
  depth?: number;
  /** Light towers at world x/z, pole height in metres as the third value. */
  lights?: [number, number, number][];
}

/** A raked stand on a mapped outline: concrete treads and risers rising from the field-side edge to the back. */
export function grandstand(group: THREE.Group, ring: number[], hf: Heightfield, spec: GrandstandSpec, detail: Detail) {
  const near = detail === 'near';
  const points = ringPoints(ring);
  let inner = chain(points, spec.inner[0], spec.inner[1]);
  let outer = chain(points, spec.outer[0], spec.outer[1]).reverse();
  const innerLength = inner.reduce((sum, p, i) => i ? sum + p.distanceTo(inner[i - 1]) : 0, 0);
  const n = Math.max(1, Math.round(innerLength / (spec.section ?? 9)));
  inner = resample(inner, n); outer = resample(outer, n);
  if (spec.depth) outer = outer.map((p, i) => inner[i].clone().add(p.clone().sub(inner[i]).setLength(spec.depth!)));
  // stadiumStands draws risers facing (-dz, dx) of the inner direction, so that must point at the back.
  const d = inner[1].clone().sub(inner[0]), back = outer[0].clone().add(outer[1]).sub(inner[0]).sub(inner[1]);
  if (-d.y * back.x + d.x * back.y < 0) { inner.reverse(); outer.reverse(); }
  const depth = inner.reduce((sum, p, i) => sum + p.distanceTo(outer[i]), 0) / inner.length;
  const rows = spec.rows ?? Math.max(3, Math.round(depth / .82));
  const rise = spec.rise ?? rows * .4;
  const base = lowest(hf, inner) + (spec.lift ?? 0);
  const redSections = Array.from({ length: n }, (_, i) => i).filter(i =>
    (spec.red ?? []).some(([a, b]) => (i + .5) / n >= a && (i + .5) / n <= b));
  stadiumStands(group, inner, outer, base, { rows, rise, redSections }, detail);
  const soup = new TriSoup();
  const concrete = new THREE.Color(0x96938b), shadow = new THREE.Color(0x6f6c66);
  const ground = lowest(hf, [...inner, ...outer]) - .4;
  // End walls close the stepped section where a stand stops.
  for (const [i, j] of [[0, 1], [n, n - 1]]) {
    const a = inner[i], b = outer[i], along = inner[j].clone().sub(inner[i]);
    const toward: P3 = [-along.x, 0, -along.y];
    quadToward(soup, [a.x, ground, a.y], [b.x, ground, b.y], [b.x, base + rise, b.y], [a.x, base + .02, a.y], concrete, toward);
  }
  // A plain back wall from the ground to the top row; the field wall in front.
  for (let i = 0; i < n; i++) {
    const o = outer[i].clone().add(outer[i + 1]).sub(inner[i]).sub(inner[i + 1]);
    const shift = o.clone().setLength(.06), a = outer[i].clone().add(shift), b = outer[i + 1].clone().add(shift);
    quadToward(soup, [a.x, ground, a.y], [b.x, ground, b.y], [b.x, base + rise + (spec.rail ? 0 : .9), b.y], [a.x, base + rise + (spec.rail ? 0 : .9), a.y], shadow, [o.x, 0, o.y]);
    if (spec.frontWall) {
      const p = inner[i], q = inner[i + 1], f = p.clone().add(q).sub(a).sub(b);
      quadToward(soup, [p.x, ground, p.y], [q.x, ground, q.y], [q.x, base + spec.frontWall, q.y], [p.x, base + spec.frontWall, p.y], concrete, [f.x, 0, f.y]);
    }
  }
  const walls = soup.build();
  if (walls) piece(group, walls, 0xffffff);
  const top = base + rise;
  if (spec.rail) {
    for (let i = 0; i < n; i++) {
      const a = outer[i], b = outer[i + 1], length = a.distanceTo(b), mid = a.clone().lerp(b, .5);
      const rail = box(group, 0x24272a, .07, .07, length, mid.x, top + 1.05, mid.y);
      rail.rotation.y = Math.atan2(b.x - a.x, b.y - a.y);
      if (near) for (let k = 0; k <= Math.floor(length / 2.4); k++) {
        const p = a.clone().lerp(b, k / Math.max(1, Math.floor(length / 2.4)));
        box(group, 0x24272a, .06, 1.05, .06, p.x, top + .52, p.y);
      }
    }
  }
  if (spec.canopy) {
    const roof = new TriSoup();
    const color = new THREE.Color(spec.canopy.color ?? '#5b6269'), under = new THREE.Color(0xd9d6cd);
    const from = spec.canopy.from, h = spec.canopy.height;
    const at = (i: number, t: number) => inner[i].clone().lerp(outer[i], t);
    const yFront = base + rise * from + h, yBack = top + h + .7;
    for (let i = 0; i < n; i++) {
      const a = at(i, from), b = at(i + 1, from), c = outer[i + 1], e = outer[i];
      const pts: P3[] = [[a.x, yFront, a.y], [b.x, yFront, b.y], [c.x, yBack, c.y], [e.x, yBack, e.y]];
      quadToward(roof, pts[0], pts[1], pts[2], pts[3], color, [0, 1, 0]);
      quadToward(roof, pts[0], pts[1], pts[2], pts[3], under, [0, -1, 0]);
      const o = at(i, from).clone().lerp(at(i + 1, from), .5);
      piece(group, new THREE.CylinderGeometry(.16, .18, yFront - (base + rise * from), near ? 10 : 5), 0xe9e6dc,
        o.x, (yFront + base + rise * from) / 2, o.y);
    }
    const canopy = roof.build();
    if (canopy) piece(group, canopy, 0xffffff);
  }
  for (const [x, z, height] of spec.lights ?? []) {
    const foot = hf.heightAt(x, z);
    piece(group, new THREE.CylinderGeometry(.22, .38, height, near ? 8 : 4), 0x8c9194, x, foot + height / 2, z);
    box(group, 0x6f7477, 3.6, 2.2, .35, x, foot + height + .9, z);
    if (near) for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++)
      box(group, 0xf2f0e6, .62, .5, .1, x - 1.35 + c * .9, foot + height + .2 + r * .68, z + .2);
  }
  return { top, base };
}

export interface ArcadeSpec {
  height: number;
  /** Bay width of the arched openings (m). Edges shorter than one bay stay solid. */
  bay?: number;
  brick?: string;
  trim?: number;
  /** 'slate' adds a sloped slate skirt around a flat top. */
  roof?: 'flat' | 'slate' | 'metal';
  /** Square openings instead of round arches. */
  square?: boolean;
  /** Only edges whose outward normal faces this direction (dot > 0.3) get openings. */
  facing?: [number, number];
  /** Opening height as a fraction of the wall. */
  opening?: number;
  /** Openings start this far above grade (strip windows rather than doors). */
  sill?: number;
}

/** Brick arcade on a mapped outline: running-bond walls with dark arched openings, a stone coping and a roof. */
export function arcade(group: THREE.Group, ring: number[], hf: Heightfield, spec: ArcadeSpec, detail: Detail) {
  const near = detail === 'near';
  const points = ringPoints(ring);
  const bottom = lowest(hf, points) - .3;
  let high = bottom; for (const p of points) high = Math.max(high, hf.heightAt(p.x, p.y));
  const top = high + spec.height;
  const m = kitMaterials({ brickColor: spec.brick ?? '#9c5a44' });
  const body = new THREE.Mesh(masonryVolume(points, top - bottom), m.brick);
  body.position.y = bottom;
  group.add(body);
  const clockwise = THREE.ShapeUtils.isClockWise(points);
  const trim = spec.trim ?? 0xd8d0bf, dark = 0x23272a;
  const soup = new TriSoup();
  const slate = new THREE.Color(spec.roof === 'metal' ? 0x5f666b : 0x555c63);
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length], length = a.distanceTo(b);
    if (length < .3) continue;
    const u = b.clone().sub(a).divideScalar(length);
    const normal = new THREE.Vector2(u.y, -u.x).multiplyScalar(clockwise ? -1 : 1);
    const face = new THREE.Group();
    const mid = a.clone().lerp(b, .5);
    face.position.set(mid.x, 0, mid.y);
    face.rotation.y = Math.atan2(normal.x, normal.y);
    group.add(face);
    if (near) box(face, trim, length + .3, .38, .5, 0, top - .19, .1);
    const grade = Math.max(hf.heightAt(a.x, a.y), hf.heightAt(b.x, b.y), hf.heightAt(mid.x, mid.y));
    const bay = spec.bay ?? 4.4;
    const facing = !spec.facing || normal.dot(new THREE.Vector2(...spec.facing)) > .3;
    const count = facing ? Math.floor(length / bay) : 0;
    const sill = spec.sill ?? 0;
    const clear = (top - .45 - grade - sill) * (spec.opening ?? .72);
    for (let k = 0; k < count; k++) {
      const x = (k + .5) * length / count - length / 2, w = Math.min(bay * .62, length / count - 1);
      if (w < 1) continue;
      const outline = new THREE.Shape();
      const spring = spec.square ? clear : Math.max(.6, clear - w / 2);
      outline.moveTo(-w / 2, 0); outline.lineTo(w / 2, 0); outline.lineTo(w / 2, spring);
      if (spec.square) outline.lineTo(-w / 2, spring);
      else outline.absarc(0, spring, w / 2, 0, Math.PI, false);
      outline.lineTo(-w / 2, 0);
      const geometry = new THREE.ShapeGeometry(outline, near ? 8 : 2);
      piece(face, geometry, dark, x, grade + sill, .03);
      if (near && !spec.square) {
        // Brick soldier-course voussoir ring as a slightly proud, lighter band.
        const ring = new THREE.Shape(); ring.absarc(0, 0, w / 2 + .32, 0, Math.PI, false);
        ring.lineTo(-w / 2, 0); ring.absarc(0, 0, w / 2, Math.PI, 0, true); ring.lineTo(w / 2 + .32, 0);
        piece(face, new THREE.ShapeGeometry(ring, 8), 0xa8644b, x, grade + sill + spring, .02);
      }
    }
    if (spec.roof && spec.roof !== 'flat') {
      // Sloped skirt rising inward from the coping.
      const inward = normal.clone().multiplyScalar(-1.6);
      const p0: P3 = [a.x + normal.x * .45, top, a.y + normal.y * .45], p1: P3 = [b.x + normal.x * .45, top, b.y + normal.y * .45];
      const p2: P3 = [b.x + inward.x, top + 1.15, b.y + inward.y], p3: P3 = [a.x + inward.x, top + 1.15, a.y + inward.y];
      quadToward(soup, p0, p1, p2, p3, slate, [normal.x, 1.2, normal.y]);
    }
  }
  const roofTop = spec.roof && spec.roof !== 'flat' ? top + 1.15 : top + .05;
  piece(group, flatTop(points), spec.roof === 'flat' || !spec.roof ? 0x6e6f6d : 0x555c63, 0, roofTop, 0);
  const skirt = soup.build();
  if (skirt) piece(group, skirt, 0xffffff);
  return { top: roofTop, bottom };
}

/** Exposed concrete frame: columns, floor slabs with parapet bands and a dark recessed core. */
export function openFrame(group: THREE.Group, ring: number[], hf: Heightfield, height: number, levels: number, detail: Detail) {
  const points = ringPoints(ring);
  const bottom = lowest(hf, points) - .2;
  let high = bottom; for (const p of points) high = Math.max(high, hf.heightAt(p.x, p.y));
  const top = high + height;
  const center = points.reduce((sum, p) => sum.add(p), new THREE.Vector2()).divideScalar(points.length);
  const core = points.map(p => p.clone().sub(center).multiplyScalar(.8).add(center));
  piece(group, masonryVolume(core, top - bottom - .4), 0x55595c, 0, bottom, 0);
  const clockwise = THREE.ShapeUtils.isClockWise(points);
  for (let level = 1; level <= levels; level++) {
    const y = bottom + (top - bottom) * level / levels;
    for (let i = 0; i < points.length; i++) {
      const a = points[i], b = points[(i + 1) % points.length], length = a.distanceTo(b);
      if (length < .3) continue;
      const u = b.clone().sub(a).divideScalar(length), normal = new THREE.Vector2(u.y, -u.x).multiplyScalar(clockwise ? -1 : 1);
      const mid = a.clone().lerp(b, .5);
      const band = box(group, 0xa29f97, length + .4, 1.05, .3, mid.x + normal.x * .1, y - .5, mid.y + normal.y * .1);
      band.rotation.y = Math.atan2(normal.x, normal.y);
    }
  }
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length], length = a.distanceTo(b);
    const columns = Math.max(1, Math.round(length / 6.5));
    for (let k = 0; k < columns; k++) {
      const p = a.clone().lerp(b, k / columns);
      box(group, 0xaaa79f, .75, top - bottom, .75, p.x, (top + bottom) / 2, p.y);
    }
  }
  piece(group, flatTop(points), 0x8d8a83, 0, top + .02, 0);
  if (detail === 'near') {
    // A black steel stair rising across the open side.
    const a = points[0], b = points[1], mid = a.clone().lerp(b, .5);
    const flight = box(group, 0x25282b, 1.4, .25, Math.hypot(a.distanceTo(b) * .6, top - bottom), mid.x, (top + bottom) / 2, mid.y);
    flight.rotation.order = 'YXZ';
    flight.rotation.set(-Math.atan2(top - bottom, a.distanceTo(b) * .6), Math.atan2(b.x - a.x, b.y - a.y), 0);
  }
  return { top, bottom };
}

/** Round parking/stair ramp drum: banded concrete parapets over a dark core. */
export function rampDrum(group: THREE.Group, ring: number[], hf: Heightfield, height: number, detail: Detail) {
  const points = ringPoints(ring);
  const center = points.reduce((sum, p) => sum.add(p), new THREE.Vector2()).divideScalar(points.length);
  const radius = points.reduce((sum, p) => sum + p.distanceTo(center), 0) / points.length;
  const bottom = lowest(hf, points) - .2;
  const segments = detail === 'near' ? 24 : 10;
  piece(group, new THREE.CylinderGeometry(radius * .86, radius * .86, height, segments), 0x34383b, center.x, bottom + height / 2, center.y);
  const levels = Math.max(2, Math.round(height / 2.6));
  for (let k = 1; k <= levels; k++) {
    const y = bottom + height * k / levels;
    piece(group, new THREE.CylinderGeometry(radius, radius, 1.1, segments, 1, true), 0xb3afa6, center.x, y - .55, center.y);
  }
  for (let k = 0; k < (detail === 'near' ? 8 : 4); k++) {
    const angle = k / (detail === 'near' ? 8 : 4) * Math.PI * 2;
    box(group, 0xa8a49b, .6, height, .6, center.x + Math.cos(angle) * radius * .96, bottom + height / 2, center.y + Math.sin(angle) * radius * .96);
  }
  const cap = new THREE.CircleGeometry(radius, segments); cap.rotateX(-Math.PI / 2);
  piece(group, cap, 0x8d8a83, center.x, bottom + height, center.y);
  return { top: bottom + height, bottom };
}
