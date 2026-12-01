import {
  BufferGeometry, Float32BufferAttribute, Group, Mesh, ShapeUtils, Vector2, Vector3,
} from 'three';
import { box } from './components';
import { kitMaterials, type KitMaterials } from './materials';

export type RoofType = 'gable' | 'hip' | 'flat' | 'mansard';

export interface RoofOptions {
  type: RoofType;
  rise: number;
  dormers?: number;
}

class Faces {
  private positions: number[] = [];
  private uv: number[] = [];

  triangle(a: Vector3, b: Vector3, c: Vector3, ua: Vector2, ub: Vector2, uc: Vector2, outward: Vector3) {
    const normal = b.clone().sub(a).cross(c.clone().sub(a));
    if (normal.lengthSq() < 1e-14) return;
    if (normal.dot(outward) < 0) {
      [b, c] = [c, b];
      [ub, uc] = [uc, ub];
    }
    this.positions.push(...a, ...b, ...c);
    this.uv.push(...ua, ...ub, ...uc);
  }

  surface(ring: Vector2[], height: (p: Vector2) => number, upward = true) {
    const vertices = ring.map(p => new Vector3(p.x, height(p), p.y));
    for (const [a, b, c] of ShapeUtils.triangulateShape(ring, [])) {
      this.triangle(vertices[a], vertices[b], vertices[c], ring[a], ring[b], ring[c], new Vector3(0, upward ? 1 : -1, 0));
    }
  }

  wall(a: Vector2, b: Vector2, bottom: number, topA: number, topB: number, clockwise: boolean) {
    const width = a.distanceTo(b);
    const normal = new Vector3(b.y - a.y, 0, a.x - b.x).multiplyScalar(clockwise ? -1 : 1);
    const p = new Vector3(a.x, bottom, a.y);
    const q = new Vector3(b.x, bottom, b.y);
    const r = new Vector3(b.x, topB, b.y);
    const s = new Vector3(a.x, topA, a.y);
    this.triangle(p, q, r, new Vector2(0, bottom), new Vector2(width, bottom), new Vector2(width, topB), normal);
    this.triangle(p, r, s, new Vector2(0, bottom), new Vector2(width, topB), new Vector2(0, topA), normal);
  }

  geometry() {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('uv', new Float32BufferAttribute(this.uv, 2));
    geometry.computeVertexNormals();
    return geometry;
  }
}

export function masonryVolume(ring: Vector2[], height: number) {
  const faces = new Faces();
  const clockwise = ShapeUtils.isClockWise(ring);
  ring.forEach((a, i) => faces.wall(a, ring[(i + 1) % ring.length], 0, height, height, clockwise));
  faces.surface(ring, () => 0, false);
  faces.surface(ring, () => height);
  return faces.geometry();
}

function half(ring: Vector2[], mid: number, side: number) {
  const result: Vector2[] = [];
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    if ((a.y - mid) * side >= 0) result.push(a.clone());
    if ((a.y - mid) * (b.y - mid) < 0) result.push(a.clone().lerp(b, (mid - a.y) / (b.y - a.y)));
  });
  return result;
}

/** Roof on an x/z ring whose long axis runs along x. Geometry starts at eave height y = 0. */
export function roof(ring: Vector2[], options: RoofOptions, m = kitMaterials()): Group {
  const group = new Group();
  const xMin = Math.min(...ring.map(p => p.x));
  const xMax = Math.max(...ring.map(p => p.x));
  const zMin = Math.min(...ring.map(p => p.y));
  const zMax = Math.max(...ring.map(p => p.y));
  const mid = (zMin + zMax) / 2;
  const halfDepth = (zMax - zMin) / 2;
  const rise = options.rise;
  const slopes = new Faces();
  const infill = new Faces();
  const height = (p: Vector2) => rise * Math.max(0, 1 - Math.abs(p.y - mid) / halfDepth);
  if (options.type === 'flat') {
    slopes.surface(ring, () => .045);
  } else if (options.type === 'gable') {
    for (const side of [-1, 1]) slopes.surface(half(ring, mid, side), height);
    const clockwise = ShapeUtils.isClockWise(ring);
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length];
      if ((a.y - mid) * (b.y - mid) < 0) {
        const c = a.clone().lerp(b, (mid - a.y) / (b.y - a.y));
        infill.wall(a, c, 0, height(a), rise, clockwise);
        infill.wall(c, b, 0, rise, height(b), clockwise);
      } else {
        infill.wall(a, b, 0, height(a), height(b), clockwise);
      }
    });
  } else if (options.type === 'mansard' && ring.length === 4) {
    // Second Empire roof: steep lower slopes up to a flat deck inset by ~40% of the half-depth.
    const inset = Math.min(halfDepth * .42, (xMax - xMin) / 4);
    const O = [[xMin, zMin], [xMax, zMin], [xMax, zMax], [xMin, zMax]].map(([x, z]) => new Vector3(x, 0, z));
    const I = [[xMin + inset, zMin + inset], [xMax - inset, zMin + inset], [xMax - inset, zMax - inset], [xMin + inset, zMax - inset]].map(([x, z]) => new Vector3(x, rise, z));
    const c = new Vector3((xMin + xMax) / 2, 0, mid);
    for (let k = 0; k < 4; k++) {
      const a = O[k], b = O[(k + 1) % 4], d = I[k], e = I[(k + 1) % 4], out = a.clone().add(b).multiplyScalar(.5).sub(c).setY(.6);
      const u = (p: Vector3) => new Vector2(p.x, p.z);
      slopes.triangle(a, b, e, u(a), u(b), u(e), out); slopes.triangle(a, e, d, u(a), u(e), u(d), out);
    }
    slopes.surface([new Vector2(I[0].x, I[0].z), new Vector2(I[1].x, I[1].z), new Vector2(I[2].x, I[2].z), new Vector2(I[3].x, I[3].z)], () => rise);
    const lowRise = rise;
    // dormers sit on the steep slope
    const count = Math.min(options.dormers ?? 0, Math.floor((xMax - xMin - 4) / 3.4));
    for (let i = 0; i < count; i++) {
      const x = (xMin + xMax) / 2 + ((i + .5) / count - .5) * (xMax - xMin - 4);
      for (const side of [-1, 1]) group.add(roofDormer(x, lowRise * .46, mid + side * (halfDepth - inset * .46), side, m));
    }
  } else {
    const rectangular = ring.length === 4 && ring.every(p =>
      (Math.abs(p.x - xMin) < 1e-5 || Math.abs(p.x - xMax) < 1e-5) &&
      (Math.abs(p.y - zMin) < 1e-5 || Math.abs(p.y - zMax) < 1e-5));
    if (rectangular) {
      const run = Math.min(halfDepth, (xMax - xMin) / 2);
      const left = new Vector2(xMin + run, mid);
      const right = new Vector2(xMax - run, mid);
      for (const z of [zMin, zMax]) slopes.surface([new Vector2(xMin, z), new Vector2(xMax, z), right.clone(), left.clone()].filter((p, i) => i !== 3 || !p.equals(right)), height);
      for (const [x, peak] of [[xMin, left], [xMax, right]] as const) {
        slopes.surface([new Vector2(x, zMin), new Vector2(x, zMax), peak.clone()], height);
      }
    } else {
      const center = ring.reduce((sum, p) => sum.add(p), new Vector2()).multiplyScalar(1 / ring.length);
      ring.forEach((a, i) => slopes.surface([a, ring[(i + 1) % ring.length], center], p => p === center ? rise : 0));
    }
  }
  if (options.type === 'gable' && ring.length === 4 && rise > .5) {
    // raking cornices on both gable ends (white trim boards following the verges)
    const slope = Math.atan2(rise, halfDepth), len = Math.hypot(rise, halfDepth) + .35;
    for (const [x, out] of [[xMin, -1], [xMax, 1]] as const) for (const side of [-1, 1]) {
      const board = box(group, m.trim, .32, .3, len, x + out * .08, rise / 2 + .05, mid + side * halfDepth / 2);
      board.rotation.x = side * slope;
    }
  }
  group.add(new Mesh(slopes.geometry(), m.slate));
  const gable = infill.geometry();
  if (gable.getAttribute('position').count) group.add(new Mesh(gable, m.brick));
  else gable.dispose();

  const dormers = options.dormers ?? 0;
  // Keep dormers on the central rectangular slope, clear of the hips and eaves.
  if (options.type !== 'flat' && options.type !== 'mansard' && ring.length === 4 && halfDepth > 2.5 && rise > 1) {
    const usable = xMax - xMin - (options.type === 'hip' ? halfDepth * 2 : 2);
    const count = Math.min(dormers, Math.floor(usable / 2.5));
    const rectangular = ring.every(p =>
      (Math.abs(p.x - xMin) < 1e-5 || Math.abs(p.x - xMax) < 1e-5) &&
      (Math.abs(p.y - zMin) < 1e-5 || Math.abs(p.y - zMax) < 1e-5));
    for (let i = 0; rectangular && i < count; i++) {
      const x = (xMin + xMax) / 2 + ((i + .5) / count - .5) * usable;
      for (const side of [-1, 1]) {
        const z = mid + side * halfDepth * .56;
        const y = height(new Vector2(x, z));
        group.add(roofDormer(x, y, z, side, m));
      }
    }
  }
  return group;
}

function roofDormer(x: number, y: number, z: number, side: number, m: KitMaterials) {
  const group = new Group();
  group.position.set(x, y, z);
  group.rotation.y = side === 1 ? 0 : Math.PI;
  box(group, m.trim, 1.32, 1.75, 1.25, 0, .24, 0);
  box(group, m.glass, .75, .79, .08, 0, .48, .645);
  box(group, m.trim, .05, .80, .06, 0, .48, .695);
  box(group, m.trim, .78, .05, .06, 0, .48, .695);
  const cap = roof([new Vector2(-.76, -.75), new Vector2(.76, -.75), new Vector2(.76, .75), new Vector2(-.76, .75)], { type: 'gable', rise: .46 }, m);
  cap.rotation.y = Math.PI / 2;
  cap.position.y = 1.10;
  group.add(cap);
  return group;
}
