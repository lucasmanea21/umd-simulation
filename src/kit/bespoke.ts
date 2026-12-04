import * as THREE from 'three';
import { TriSoup } from '../geo';
import { surfaceMaterial } from '../materials/lite';
import type { Poly } from '../world';

export type Detail = 'near' | 'far';
type Point = [number, number, number];

const palette = new Map<number, THREE.MeshStandardMaterial>();
// Water entries in the existing ODK and Riggs model palettes.
const fountainColors = new Set([0x568b9b, 0x8dbbc2, 0x3e5866]);
function material(color: number) {
  let surface = palette.get(color);
  if (!surface) {
    const water = fountainColors.has(color);
    surface = surfaceMaterial({ color, roughness: water ? .24 : .84 });
    if (water) surface.name = 'kit-fountain-water';
    palette.set(color, surface);
  }
  return surface;
}

export function piece(group: THREE.Group, geometry: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(geometry, material(color));
  mesh.position.set(x, y, z);
  group.add(mesh);
  return mesh;
}

export function box(group: THREE.Group, color: number, w: number, h: number, d: number, x: number, y: number, z: number) {
  return piece(group, new THREE.BoxGeometry(w, h, d), color, x, y, z);
}

export function ringPoints(ring: number[]) {
  return Array.from({ length: ring.length / 2 }, (_, i) => new THREE.Vector2(ring[i * 2], ring[i * 2 + 1]));
}

export function prism(group: THREE.Group, poly: Poly, bottom: number, top: number, color: number) {
  const shape = new THREE.Shape(ringPoints(poly.outer));
  shape.holes = poly.holes.map(ring => new THREE.Path(ringPoints(ring)));
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: top - bottom, bevelEnabled: false });
  geometry.rotateX(Math.PI / 2);
  return piece(group, geometry, color, 0, top, 0);
}

export function wallEdges(ring: number[]) {
  const points = ringPoints(ring);
  const clockwise = THREE.ShapeUtils.isClockWise(points);
  return points.map((a, i) => {
    const b = points[(i + 1) % points.length];
    const along = b.clone().sub(a);
    const length = along.length();
    const normal = new THREE.Vector2(along.y, -along.x).multiplyScalar((clockwise ? -1 : 1) / (length || 1));
    return { a, b, length, normal };
  }).filter(edge => edge.length > .05);
}

export function onWall(group: THREE.Group, edge: ReturnType<typeof wallEdges>[number], y: number) {
  const center = edge.a.clone().lerp(edge.b, .5);
  const face = new THREE.Group();
  face.position.set(center.x, y, center.y);
  face.rotation.y = Math.atan2(edge.normal.x, edge.normal.y);
  group.add(face);
  return face;
}

/** Opaque procedural glazing follows each mapped edge, including short chords of a curve. */
export function curtainWall(group: THREE.Group, width: number, height: number, floors: number, detail: Detail) {
  const near = detail === 'near';
  const columns = near ? Math.max(1, Math.round(width / 1.65)) : 1;
  const bay = width / columns;
  const storey = height / floors;
  box(group, 0x85979e, width, height, .09, 0, height / 2, .055);
  const glass = [0x38556a, 0x456577, 0x547384, 0x496777];
  for (let row = 0; row < floors; row++) {
    for (let col = 0; col < columns; col++) {
      const x = (col + .5) * bay - width / 2;
      const y = (row + .5) * storey;
      box(group, glass[(row + col * 3) % glass.length], bay * .94, storey * .81, .045, x, y, .115);
      if (near) box(group, 0x657982, bay * .94, storey * .09, .04, x, y - storey * .451, .115);
    }
  }
}

/** Low segmented barrel roof above a rectangular arena hall. */
export function arenaRoof(group: THREE.Group, width: number, depth: number, rise: number, detail: Detail) {
  const segments = detail === 'near' ? 12 : 4;
  const outline: THREE.Vector2[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    outline.push(new THREE.Vector2((t - .5) * width, .18 + Math.sin(Math.PI * t) * rise));
  }
  outline.push(new THREE.Vector2(width / 2, 0), new THREE.Vector2(-width / 2, 0));
  const geometry = new THREE.ExtrudeGeometry(new THREE.Shape(outline), { depth, bevelEnabled: false });
  piece(group, geometry, 0x59636a, 0, 0, -depth / 2);
  if (detail === 'near') {
    for (let i = 0; i < segments; i++) {
      const a = outline[i], b = outline[i + 1];
      box(group, 0x7d898d, .085, .075, depth, a.x, a.y, 0)
        .rotation.z = Math.atan2(b.y - a.y, b.x - a.x);
    }
  }
}

function quad(soup: TriSoup, a: Point, b: Point, c: Point, d: Point, color: THREE.Color) {
  soup.tri(a, b, c, color.r, color.g, color.b, -1, undefined, true);
  soup.tri(a, c, d, color.r, color.g, color.b, -1, undefined, true);
}

export interface StandProfile {
  rows: number;
  rise: number;
  /** Distance from the stand's front at the cross-aisle, as a fraction of its depth. */
  concourse?: number;
  redSections: number[];
  openBack?: boolean;
}

/** Concrete treads and risers with section aisles and aluminum or red seat runs. */
export function stadiumStands(group: THREE.Group, inner: THREE.Vector2[], outer: THREE.Vector2[], base: number, profile: StandProfile, detail: Detail) {
  const soup = new TriSoup();
  const near = detail === 'near';
  const rows = near ? profile.rows : Math.ceil(profile.rows / 4);
  const concrete = new THREE.Color(0x99968e), riser = new THREE.Color(0x736f67);
  const aluminum = new THREE.Color(0xaaa9a6), red = new THREE.Color(0x9e242e);
  const chairFaces = [0x9f2732, 0x95222e, 0xac2b33].map(color => new THREE.Color(color));
  const chairBack = new THREE.Color(0x76232b);
  const deckPoint = (i: number, t: number) => inner[i].clone().lerp(outer[i], t);
  const point = (i: number, t: number, u: number, y: number): Point => {
    const p = deckPoint(i, t).lerp(deckPoint(i + 1, t), u);
    return [p.x, y, p.y];
  };
  const tread = (i: number, t0: number, t1: number, u0: number, u1: number, y: number, color: THREE.Color) =>
    quad(soup, point(i, t0, u0, y), point(i, t0, u1, y), point(i, t1, u1, y), point(i, t1, u0, y), color);
  for (let i = 0; i < inner.length - 1; i++) {
    const length = (inner[i].distanceTo(inner[i + 1]) + outer[i].distanceTo(outer[i + 1])) / 2;
    const aisle = Math.min(.22, .62 / length);
    const chairSection = profile.redSections.includes(i);
    const seat = chairSection ? red : aluminum;
    const chairs = Math.max(1, Math.round((length - 1.24) / .56));
    const cross = profile.concourse === undefined ? -1 : Math.floor(rows * profile.concourse);
    const step = profile.rise / (rows - (cross >= 0 ? 1 : 0));
    let y = base;
    for (let row = 0; row < rows; row++) {
      const t0 = row / rows, t1 = (row + 1) / rows;
      const y1 = y + (row === cross ? 0 : step);
      tread(i, t0, t1, 0, 1, y, concrete);
      if (row !== cross) {
        // Bench tops sit above each tread. At far LOD the colour covers more of the aggregated row.
        const t = THREE.MathUtils.lerp(t0, t1, near ? .44 : .18);
        const end = THREE.MathUtils.lerp(t0, t1, .93);
        const seatY = y + (near ? .36 : .08);
        if (near && chairSection) {
          const span = (1 - 2 * aisle) / chairs;
          for (let j = 0; j < chairs; j++) {
            const u0 = aisle + (j + .07) * span, u1 = aisle + (j + .93) * span;
            const tint = chairFaces[(i + 2 * row + j * 7) % chairFaces.length];
            tread(i, t, end, u0, u1, seatY, tint);
            const a = point(i, end, u0, seatY), b = point(i, end, u1, seatY);
            const c = point(i, t1, u1, seatY + .32), d = point(i, t1, u0, seatY + .32);
            quad(soup, b, a, d, c, tint);
            quad(soup, a, b, c, d, chairBack);
          }
        } else {
          tread(i, t, end, aisle, 1 - aisle, seatY, seat);
          if (near) quad(soup, point(i, t, 1 - aisle, y + .23), point(i, t, aisle, y + .23),
            point(i, t, aisle, seatY), point(i, t, 1 - aisle, seatY), seat);
        }
        quad(soup, point(i, t1, 1, y), point(i, t1, 0, y), point(i, t1, 0, y1), point(i, t1, 1, y1), riser);
      }
      y = y1;
    }
    const soffit = profile.openBack ? base + profile.rise - 2 : base - 3;
    quad(soup, point(i, 1, 0, soffit), point(i, 1, 1, soffit), point(i, 1, 1, y), point(i, 1, 0, y), concrete);
    if (profile.openBack) {
      const a = deckPoint(i, .02), b = deckPoint(i, 1), height = base + profile.rise - 2;
      const span = a.distanceTo(b);
      const beam = box(group, 0x9d9a93, .52, .65, Math.hypot(span, profile.rise), (a.x + b.x) / 2, height - profile.rise / 2, (a.y + b.y) / 2);
      beam.rotation.order = 'YXZ';
      beam.rotation.set(-Math.atan2(profile.rise, span), Math.atan2(b.x - a.x, b.y - a.y), 0);
      box(group, 0xa6a39b, .65, profile.rise + 8, .74, b.x, height - (profile.rise + 8) / 2, b.y);
    }
  }
  piece(group, soup.build()!, 0xffffff);
}
