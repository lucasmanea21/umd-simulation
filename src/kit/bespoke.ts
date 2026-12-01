import * as THREE from 'three';
import { TriSoup } from '../geo';
import { surfaceMaterial } from '../materials/lite';
import type { Poly } from '../world';

export type Detail = 'near' | 'far';
type Point = [number, number, number];

const palette = new Map<number, THREE.MeshStandardMaterial>();
function material(color: number) {
  let surface = palette.get(color);
  if (!surface) {
    surface = surfaceMaterial({ color, roughness: .84 });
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

/** Concentric stand strips. Each corresponding inner/outer point defines a seating rake. */
export function stadiumStands(group: THREE.Group, inner: THREE.Vector2[], outer: THREE.Vector2[], base: number, rise: number, detail: Detail) {
  const soup = new TriSoup();
  const rows = detail === 'near' ? 18 : 4;
  const concrete = new THREE.Color(0xa6a39a);
  const seats = [new THREE.Color(0x9c3036), new THREE.Color(0x79222c)];
  const point = (i: number, t: number, y: number): Point => [
    THREE.MathUtils.lerp(inner[i].x, outer[i].x, t), y, THREE.MathUtils.lerp(inner[i].y, outer[i].y, t),
  ];
  for (let i = 0; i < inner.length - 1; i++) {
    for (let row = 0; row < rows; row++) {
      const t0 = row / rows, t1 = (row + 1) / rows;
      const y0 = base + t0 * rise, y1 = base + t1 * rise;
      const aisle = i % 4 === 3 || row === Math.floor(rows / 2);
      const color = aisle ? concrete : seats[row % 2];
      quad(soup, point(i, t0, y0), point(i + 1, t0, y0), point(i + 1, t1, y0), point(i, t1, y0), color);
      quad(soup, point(i + 1, t1, y0), point(i, t1, y0), point(i, t1, y1), point(i + 1, t1, y1), concrete);
    }
    quad(soup, point(i, 1, base - 4), point(i + 1, 1, base - 4), point(i + 1, 1, base + rise), point(i, 1, base + rise), concrete);
  }
  const geometry = soup.build()!;
  piece(group, geometry, 0xffffff);
}
