// Photo batch 3: bespoke building models for records the facade shader could not express (recessed colonnades, monopitch
// wings, stepped gables, pergolas, stadium support buildings). Each model is built in world coordinates from the mapped
// outline and merged into a venue batch in venues.ts (one draw call per venue LOD). Sizes, heights, bay counts and colours
// are estimates read from the credited references and, where marked "inferred", from Maryland iMAP orthoimagery and OSM tags.
import * as THREE from 'three';
import type { Heightfield } from '../heightfield';
import { box, piece, ringPoints, type Detail } from '../kit/bespoke';
import { kitMaterials, masonryVolume } from '../kit';

type V2 = THREE.Vector2;
const V = (x: number, z: number) => new THREE.Vector2(x, z);
const lowest = (hf: Heightfield, pts: V2[]) => Math.min(...pts.map(p => hf.heightAt(p.x, p.y)));
const highest = (hf: Heightfield, pts: V2[]) => Math.max(...pts.map(p => hf.heightAt(p.x, p.y)));

/** Local frame: origin at world (x, y, z); local +x runs along the unit axis (ax, az); local +z is (-az, ax). */
function frame(parent: THREE.Object3D, x: number, y: number, z: number, ax: number, az: number) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = Math.atan2(-az, ax);
  parent.add(g);
  return g;
}
/** World x/z of a local frame point. */
const toWorld = (o: [number, number], a: [number, number], x: number, z: number) => V(o[0] + a[0] * x - a[1] * z, o[1] + a[1] * x + a[0] * z);

/** Running-bond brick block (facade shader brick) over a local rectangle. */
function brick(g: THREE.Object3D, x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, color = '#9c5a44') {
  const ring = [V(x0, z0), V(x1, z0), V(x1, z1), V(x0, z1)];
  const mesh = new THREE.Mesh(masonryVolume(ring, y1 - y0), kitMaterials({ brickColor: color }).brick);
  mesh.position.y = y0;
  g.add(mesh);
  return mesh;
}
/** Brick prism over any ring (world or local coordinates of the parent). */
function brickRing(g: THREE.Object3D, ring: V2[], y0: number, y1: number, color = '#9c5a44') {
  const mesh = new THREE.Mesh(masonryVolume(ring, y1 - y0), kitMaterials({ brickColor: color }).brick);
  mesh.position.y = y0;
  g.add(mesh);
  return mesh;
}
/** Thin brick slab from a 2D outline (local x/y), extruded `depth` along local +z; visible from both sides. */
function brickSlab(g: THREE.Object3D, outline: V2[], color: string, depth = .3) {
  const mesh = new THREE.Mesh(new THREE.ExtrudeGeometry(new THREE.Shape(outline), { depth, bevelEnabled: false }), kitMaterials({ brickColor: color }).brick);
  g.add(mesh);
  return mesh;
}
/** Plain-colour block between two corners. */
const block = (g: THREE.Object3D, color: number, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) =>
  box(g as THREE.Group, color, Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0), (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);

type Side = 'x+' | 'x-' | 'z+' | 'z-';
const SIDE_ROT: Record<Side, number> = { 'z+': 0, 'x+': Math.PI / 2, 'z-': Math.PI, 'x-': -Math.PI / 2 };
/** A flat panel facing `side` (windows, signs, recess shadows). `u` is the horizontal coordinate along that face. */
function panel(g: THREE.Object3D, color: number, side: Side, plane: number, u: number, y: number, w: number, h: number) {
  const m = piece(g as THREE.Group, new THREE.PlaneGeometry(w, h), color);
  m.rotation.y = SIDE_ROT[side];
  if (side[0] === 'z') m.position.set(u, y, plane); else m.position.set(plane, y, u);
  return m;
}
/** Rows of punched windows along a face: `from`..`to` in the face's horizontal coordinate. */
function windows(g: THREE.Object3D, side: Side, plane: number, from: number, to: number, rows: number[], o: { bay: number; w: number; h: number; color?: number; frame?: number; skip?: (u: number, row: number) => boolean }) {
  const n = Math.max(1, Math.round(Math.abs(to - from) / o.bay));
  const out = side[1] === '+' ? .03 : -.03;
  rows.forEach((y, row) => {
    for (let i = 0; i < n; i++) {
      const u = from + (i + .5) * (to - from) / n;
      if (o.skip?.(u, row)) continue;
      if (o.frame !== undefined) panel(g, o.frame, side, plane + out * .6, u, y, o.w + .24, o.h + .24);
      panel(g, o.color ?? 0x2b343b, side, plane + out, u, y, o.w, o.h);
    }
  });
}
/** Sloped roof slab in a frame: low edge along local x at z = zLow (height yLow), rising to z = zHigh (height yHigh). */
function slope(g: THREE.Object3D, color: number, x0: number, x1: number, zLow: number, yLow: number, zHigh: number, yHigh: number, overhang = .4, thick = .22) {
  const run = zHigh - zLow, rise = yHigh - yLow, len = Math.hypot(run, rise) + overhang * 2;
  const m = box(g as THREE.Group, color, x1 - x0 + overhang * 2, thick, len, (x0 + x1) / 2, (yLow + yHigh) / 2, (zLow + zHigh) / 2);
  m.rotation.x = -Math.atan2(rise, run);
  return m;
}
/** Gable roof with its ridge along local x, gable ends at x0 and x1 (brick infill), eaves at z0 and z1. */
function gable(g: THREE.Object3D, x0: number, x1: number, z0: number, z1: number, eave: number, rise: number, roofColor: number, brickColor?: string, overhang = .4) {
  const zc = (z0 + z1) / 2;
  slope(g, roofColor, x0, x1, z0 - overhang * .9, eave - overhang * .9 * rise / (zc - z0), zc + .05, eave + rise, overhang);
  slope(g, roofColor, x0, x1, z1 + overhang * .9, eave - overhang * .9 * rise / (zc - z0), zc - .05, eave + rise, overhang);
  if (brickColor) for (const [x, rot] of [[x1, Math.PI / 2], [x0, -Math.PI / 2]] as const) {
    const half = (z1 - z0) / 2;
    const mesh = brickSlab(g, [V(-half, 0), V(half, 0), V(0, rise)], brickColor, .3);
    mesh.position.set(x + (rot > 0 ? -.3 : .3), eave, zc);
    mesh.rotation.y = rot;
  }
}
/** Hip roof over a local rectangle (ridge along the longer side). */
function hip(g: THREE.Object3D, x0: number, x1: number, z0: number, z1: number, eave: number, rise: number, color: number, overhang = .45) {
  x0 -= overhang; x1 += overhang; z0 -= overhang; z1 += overhang;
  const alongX = x1 - x0 >= z1 - z0;
  const half = (alongX ? z1 - z0 : x1 - x0) / 2;
  const r = alongX ? [x0 + half, x1 - half] : [z0 + half, z1 - half];
  const top = eave + rise;
  const P = (x: number, y: number, z: number) => [x, y, z] as const;
  const xc = (x0 + x1) / 2, zc = (z0 + z1) / 2;
  const a = alongX ? P(r[0], top, zc) : P(xc, top, r[0]);
  const b = alongX ? P(r[1], top, zc) : P(xc, top, r[1]);
  const c = [P(x0, eave, z0), P(x1, eave, z0), P(x1, eave, z1), P(x0, eave, z1)];
  const quads: (readonly [number, number, number])[][] = alongX
    ? [[c[0], c[1], b, a], [c[2], c[3], a, b], [c[3], c[0], a], [c[1], c[2], b]]
    : [[c[1], c[2], b, a], [c[3], c[0], a, b], [c[0], c[1], a], [c[2], c[3], b]];
  const pos: number[] = [];
  for (const q of quads) {
    const tris = q.length === 4 ? [[q[0], q[1], q[2]], [q[0], q[2], q[3]]] : [[q[0], q[1], q[2]]];
    for (const t of tris) {
      // Face up: flip when the normal points down.
      const u = [t[1][0] - t[0][0], t[1][1] - t[0][1], t[1][2] - t[0][2]], v = [t[2][0] - t[0][0], t[2][1] - t[0][1], t[2][2] - t[0][2]];
      const ny = u[2] * v[0] - u[0] * v[2];
      for (const p of ny < 0 ? [t[0], t[2], t[1]] : t) pos.push(...p);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.computeVertexNormals();
  piece(g as THREE.Group, geometry, color);
  block(g, color, x0 + overhang, x1 - overhang, eave - .02, eave, z0 + overhang, z1 - overhang); // soffit cap
}
function cylinder(g: THREE.Object3D, color: number, r: number, h: number, x: number, y: number, z: number, segments: number, open = false) {
  return piece(g as THREE.Group, new THREE.CylinderGeometry(r, r, h, segments, 1, open), color, x, y + h / 2, z);
}
/** Mullioned glazing: dark glass with light frames on a grid. */
function glazing(g: THREE.Object3D, side: Side, plane: number, u0: number, u1: number, y0: number, y1: number, cols: number, rows: number, near: boolean, glass = 0x33454f, mullion = 0xd9dcd8) {
  const out = side[1] === '+' ? .04 : -.04;
  panel(g, glass, side, plane + out, (u0 + u1) / 2, (y0 + y1) / 2, Math.abs(u1 - u0), y1 - y0);
  if (!near) return;
  for (let i = 0; i <= cols; i++) panel(g, mullion, side, plane + out * 2, u0 + (u1 - u0) * i / cols, (y0 + y1) / 2, .12, y1 - y0);
  for (let j = 0; j <= rows; j++) panel(g, mullion, side, plane + out * 2, (u0 + u1) / 2, y0 + (y1 - y0) * j / rows, Math.abs(u1 - u0), .12);
}

const DARK = 0x262c31, GLASS = 0x34464f, WHITE = 0xece9e1, CONCRETE = 0xb7b2a8, SLATE = 0x50565c;

// ---------------------------------------------------------------------------------------------------------------------
// Parren Mitchell Art-Sociology (UMD Facilities photo #146, from the north plaza). Three brick storeys over a dark recessed
// ground-floor colonnade on the plaza fronts, a pale green standing-seam roof slope behind the north parapet (seen in the
// photo and the orthoimage) and flat roofs with skylight boxes elsewhere. Block extents follow the mapped outline.
function artSociology(g: THREE.Group, hf: Heightfield, detail: Detail) {
  const near = detail === 'near';
  const B = '#a0664a', top = 13.4, ground = 4.4;
  const blocks: { r: [number, number, number, number]; colonnade?: boolean }[] = [
    { r: [-456.7, -419.5, 45.1, 63.5], colonnade: true },   // NE block facing the plaza (photographed)
    { r: [-443.8, -421.6, 63.4, 98.4] },                    // east wing
    { r: [-516.1, -461.5, 66.6, 99.6], colonnade: true },   // west block, colonnade on its north front
    { r: [-461.6, -443.7, 83.9, 98.8] },
  ];
  const all = blocks.flatMap(b => [V(b.r[0], b.r[2]), V(b.r[1], b.r[3])]);
  const y0 = lowest(hf, [V(-456, 45.1), V(-420, 45.1), V(-438, 45.1)]) - .3;
  const yTop = y0 + .3 + top;
  void all;
  for (const { r: [x0, x1, z0, z1], colonnade } of blocks) {
    const g0 = lowest(hf, [V(x0, z0), V(x1, z0), V(x1, z1), V(x0, z1)]) - .3;
    if (colonnade) {
      const inset = 2.6;
      brick(g, x0, x1, z0, z1, y0 + ground + .3, yTop, B);                  // upper storeys oversail the colonnade
      brick(g, x0, x1, z0 + inset, z1, g0, y0 + ground + .35, B);          // recessed ground floor
      // Dark storefront glazing on the recessed wall, doors at the centre of the NE front.
      glazing(g, 'z-', z0 + inset, x0 + .4, x1 - .4, g0 + .3, y0 + ground + .2, near ? Math.round((x1 - x0) / 2.4) : 1, 1, near, 0x1f272c, 0x3b4246);
      const bays = Math.round((x1 - x0) / 5.2);
      for (let i = 0; i <= bays; i++) {
        const x = x0 + .45 + (x1 - x0 - .9) * i / bays;
        brick(g, x - .45, x + .45, z0, z0 + .9, g0, y0 + ground + .35, B); // brick piers on the building line
      }
      block(g, 0x2a2f33, x0, x1, y0 + ground + .28, y0 + ground + .32, z0, z0 + inset); // soffit shadow
      if (x0 > -460) {
        // Name band over the entrance and the central doors.
        panel(g, 0xd9cfb9, 'z-', z0 - .03, (x0 + x1) / 2 - 2, y0 + ground + .75, 11, .42);
        if (near) for (let k = 0; k < 4; k++) panel(g, 0x8d969b, 'z-', z0 + inset - .08, (x0 + x1) / 2 - 3.6 + k * 2.4, g0 + 1.5, .08, 2.6);
      }
    } else {
      brick(g, x0, x1, z0, z1, g0, yTop, B);
    }
    block(g, 0xb9b8b1, x0 + .35, x1 - .35, yTop, yTop + .06, z0 + .35, z1 - .35);  // flat roof membrane
    block(g, 0xc7bba5, x0 - .05, x1 + .05, yTop - .35, yTop + .25, z0 - .05, z0 + .3); // pale coping
    block(g, 0xc7bba5, x0 - .05, x1 + .05, yTop - .35, yTop + .25, z1 - .3, z1 + .05);
    // Upper-floor windows: wide spacing on the plaza front (7 across the photographed face), punched windows elsewhere.
    const ups = [y0 + ground + 2.4, y0 + ground + 6.6];
    const opts = { bay: colonnade ? 5.3 : 3.9, w: 1.55, h: 1.9, color: 0x262d33, frame: 0x6b5a4c };
    windows(g, 'z-', z0, x0 + 1, x1 - 1, ups, opts);
    windows(g, 'z+', z1, x0 + 1, x1 - 1, colonnade ? ups : [y0 + 2.2, ...ups], opts);
    windows(g, 'x-', x0, z0 + 1, z1 - 1, colonnade ? ups : [y0 + 2.2, ...ups], opts);
    windows(g, 'x+', x1, z0 + 1, z1 - 1, colonnade ? ups : [y0 + 2.2, ...ups], opts);
  }
  // Standing-seam roof slope behind the north parapet of the NE block, then rooftop skylight boxes on the west block.
  slope(g, 0x9db3aa, -456.4, -419.8, 45.6, yTop + .05, 51.6, yTop + 3.6, .1);
  block(g, 0x8a9d96, -456.4, -419.8, yTop + .05, yTop + 3.6, 51.5, 53);
  if (near) for (let i = 0; i < 14; i++) slope(g, 0x7f918a, -455.8 + i * 2.6, -455.7 + i * 2.6, 45.6, yTop + .12, 51.6, yTop + 3.67, 0, .06);
  for (let i = 0; i < 4; i++) for (const z of [72.5, 91.5]) {
    const x = -512 + i * 9.5;
    block(g, 0xc9cfd0, x, x + 5, yTop, yTop + 1.6, z - 2.6, z + 2.6);
  }
  block(g, 0x77736d, -497, -485, yTop, yTop + 2.8, 79, 90); // mechanical penthouse
}

// ---------------------------------------------------------------------------------------------------------------------
// Architecture Building (UMD Facilities photo 145, from Campus Drive). Dark brown brick: a tall east wing under a single
// monopitch roof rising to the west, three sawtooth bays with grey shingle monopitch roofs and south-facing clerestories, a
// dark recessed entrance under a concrete fascia, low brick ramp walls on the north, a monopitch west wing and the flat-roofed
// two-storey south block. Wing extents follow the mapped outline and the orthoimage; heights and pitches are estimates.
function architecture(g: THREE.Group, hf: Heightfield, detail: Detail) {
  const near = detail === 'near';
  const B = '#6f4434', ROOF = 0x55585c, LIGHT = 0x8c8f92;
  const y0 = lowest(hf, [V(-508, 146), V(-438, 146), V(-419, 216), V(-464, 216)]) - .3;
  const win = { bay: 4.2, w: 1.5, h: 1.6, color: 0x22282c };
  // East wing: high wall at the west (13 m), low eave on the east (6.5 m); north gable end blank brick.
  {
    const x0 = -456.3, x1 = -437.8, z0 = 145.9, z1 = 179.6, hiY = y0 + 13.2, loY = y0 + 6.6;
    brick(g, x0, x1, z0, z1, y0, loY, B);
    // Trapezoid brick ends under the monopitch.
    for (const z of [z0, z1 - .3]) brickSlab(g, [V(x0, 0), V(x1, 0), V(x1, loY - y0), V(x0, hiY - y0)], B).position.set(0, y0, z);
    brick(g, x0, x0 + .5, z0, z1, loY, hiY, B);
    const s = frame(g, x1, 0, z0, 0, 1); // local x along +z (north→south), local +z = west
    slope(s, LIGHT, 0, z1 - z0, -.3, loY, x1 - x0 + .2, hiY + .15, .35);
    windows(g, 'x+', x1, z0 + 2, z1 - 2, [y0 + 2.2, y0 + 5], { ...win, bay: 3.4 });
  }
  // Sawtooth bays: two rows, each a monopitch rising south to a clerestory strip.
  for (const [x0, x1] of [[-496.6, -484.4], [-484, -471.3], [-470.9, -458.2]]) {
    for (const [zl, zh] of [[149.4, 160.4], [160.6, 171.2]]) {
      brick(g, x0, x1, zl, zh, y0, y0 + 6, B);
      const s = frame(g, 0, 0, 0, 1, 0);
      slope(s, ROOF, x0, x1, zl - .3, y0 + 6, zh, y0 + 9.6, .25);
      brick(g, x0, x1, zh - .3, zh, y0 + 6, y0 + 9.6, B);
      glazing(g, 'z+', zh, x0 + .5, x1 - .5, y0 + 6.5, y0 + 9.2, near ? 6 : 1, 1, near, 0x5b6f78, 0xb9c0c2);
      // Triangular brick ends (shape x = world z after the -90° turn, extruded along +x).
      for (const x of [x0, x1 - .3]) { const tri = brickSlab(g, [V(-zl, 0), V(-zh, 0), V(-zh, 3.6)], B); tri.position.set(x, y0 + 6, 0); tri.rotation.y = Math.PI / 2; }
    }
    brick(g, x0, x1, 171.4, 179.6, y0, y0 + 4.2, B);                      // low front studio block
    block(g, 0xb7b4ad, x0, x1, y0 + 4.2, y0 + 4.3, 171.4, 179.6);
    windows(g, 'z+', 179.6, x0 + 1, x1 - 1, [y0 + 2], { ...win, bay: 3, h: 2.1 });
  }
  brick(g, -497.2, -458, 147.6, 149.5, y0, y0 + 3.1, B);                  // north wall under the first sawtooth
  // Recessed entrance at the junction with the east wing: dark glazing under a concrete fascia.
  brick(g, -458.2, -456.2, 151, 179.6, y0, y0 + 7.2, B);
  block(g, 0xc9c6bd, -460.5, -455.8, y0 + 5.2, y0 + 6.1, 145.4, 151.5);
  glazing(g, 'z-', 151, -460.4, -456.3, y0 + .1, y0 + 5.2, near ? 3 : 1, 2, near, 0x1d2328, 0x3a4044);
  block(g, 0x1d2226, -458.2, -456.3, y0, y0 + 5.2, 147, 151);
  // Low brick ramp walls and the sunken ramp in front (north) of the sawtooth bays.
  if (near || true) {
    const yr = highest(hf, [V(-480, 141), V(-460, 141)]);
    brick(g, -484, -460.5, 141.6, 142.2, yr - 1.8, yr + .95, B);
    brick(g, -460.5, -459.9, 141.6, 146.5, yr - 1.8, yr + .95, B);
    block(g, 0xbdb9b0, -484, -460.5, yr + .95, yr + 1.05, 141.5, 142.3);
  }
  // West wing: monopitch rising west.
  {
    const x0 = -508.6, x1 = -497.1, z0 = 147.5, z1 = 180.7;
    brick(g, x0, x1, z0, z1, y0, y0 + 6.4, B);
    const s = frame(g, x1, 0, z0, 0, 1);
    slope(s, ROOF, 0, z1 - z0, -.3, y0 + 6.4, x1 - x0 + .2, y0 + 9.4, .3);
    brick(g, x0, x0 + .4, z0, z1, y0 + 6.4, y0 + 9.4, B);
    for (const z of [z0, z1 - .3]) brickSlab(g, [V(x1, 0), V(x0, 0), V(x0, 3)], B).position.set(0, y0 + 6.4, z);
    windows(g, 'x-', x0, z0 + 2, z1 - 2, [y0 + 2.2, y0 + 5], { ...win, bay: 4.6 });
  }
  // Link and the flat-roofed two-storey south block.
  brick(g, -459, -451.9, 179.6, 189.6, y0, y0 + 7.4, B);
  brick(g, -464.7, -419, 189.6, 216, y0, y0 + 8.2, B);
  block(g, 0x4a4b4d, -464.4, -419.3, y0 + 8.2, y0 + 8.27, 189.9, 215.7);
  block(g, 0xc1bdb3, -431, -425, y0 + 8.2, y0 + 10.6, 198, 206);
  for (const [side, plane, a, b] of [['z+', 216, -464, -419], ['x-', -464.7, 190, 215], ['x+', -419, 192, 215], ['z-', 189.6, -451, -419]] as const)
    windows(g, side, plane, a, b, [y0 + 2.3, y0 + 5.8], { ...win, bay: 3.6 });
}

// ---------------------------------------------------------------------------------------------------------------------
// Turner Hall Visitor Center (UMD Facilities photo 079, from the east). A three-storey brick block whose east gable end
// rises into a flat-topped stepped parapet between two chimney stacks, with an oculus and a red "M"; white six-over-six
// windows; a broad white pergola with paired columns across the front; one-storey arched-window wings to either side.
// The block is aligned with the mapped outline (axis toward Baltimore Avenue); all sizes are estimates.
const TURNER = { c: [431, -29] as [number, number], u: [.8973, .4415] as [number, number] };
function turner(g: THREE.Group, hf: Heightfield, detail: Detail) {
  const near = detail === 'near';
  const B = '#8f4c37';
  const { c, u } = TURNER;
  const ground = (x: number, z: number) => hf.heightAt(...toWorld(c, u, x, z).toArray() as [number, number]);
  const y0 = Math.min(ground(17, -8), ground(17, 9), ground(-14, 0), ground(18, 0), ground(8, -16)) - .3;
  const f = frame(g, c[0], y0, c[1], u[0], u[1]);
  // Main block: local x -14..17.2 (east gable at +x), z -8.6..8.6.
  const X0 = -14, X1 = 17.2, Z = 8.6, eave = 12.4, rise = 6.2;
  brick(f, X0, X1, -Z, Z, 0, eave, B);
  gable(f, X0, X1 - .7, -Z, Z, eave, rise, 0x4c5157, B, .35);
  // Stepped parapet on the east end: rakes up to two chimney stacks, a flat top between them.
  {
    const cx = 4.4, top = eave + rise + 3.4;
    const shape = new THREE.Shape([V(-Z - .2, 0), V(-cx, rise - (Z - cx) * rise / Z + .7), V(-cx, top + 1.5 - eave), V(-cx + 1.5, top + 1.5 - eave),
      V(-cx + 1.5, top - eave), V(cx - 1.5, top - eave), V(cx - 1.5, top + 1.5 - eave), V(cx, top + 1.5 - eave), V(cx, rise - (Z - cx) * rise / Z + .7), V(Z + .2, 0)]);
    const wall = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: .7, bevelEnabled: false }), kitMaterials({ brickColor: B }).brick);
    wall.rotation.y = Math.PI / 2; wall.position.set(X1 - .7, eave, 0);
    f.add(wall);
    // Stone copings on the rakes and the flat top.
    block(f, 0xd6cdbb, X1 - .75, X1 + .05, top - .15, top + .05, -cx + 1.5, cx - 1.5);
    // Oculus and the red M in the gable, two windows either side of the M.
    const ex = X1 + .04;
    cylinder(f, 0xf0ede6, .95, .06, ex, eave + rise + .2, 0, near ? 16 : 6).rotation.z = Math.PI / 2;
    cylinder(f, 0x2e3438, .55, .08, ex + .01, eave + rise + .2, 0, near ? 16 : 6).rotation.z = Math.PI / 2;
    if (near) {
      for (const [dz, dy, w, h, r] of [[-.5, 0, .14, 1.1, 0], [.5, 0, .14, 1.1, 0], [-.25, .15, .12, .75, -.5], [.25, .15, .12, .75, .5]] as const)
        panel(f, 0x7b2b25, 'x+', ex + .02, dz, eave + 2.7 + dy, w, h).rotation.z = r;
    } else panel(f, 0x7b2b25, 'x+', ex + .02, 0, eave + 2.7, 1.1, 1.1);
    for (const dz of [-2.4, 2.4]) {
      panel(f, 0xf2f0ea, 'x+', ex, dz, eave + 2.6, 1.3, 1.8);
      panel(f, GLASS, 'x+', ex + .01, dz, eave + 2.6, 1.05, 1.55);
    }
  }
  // White-framed six-over-six windows: five per floor on the gable end, a regular rhythm on the long sides.
  const sash = { w: 1.15, h: 1.9, color: GLASS, frame: 0xf2f0ea };
  windows(f, 'x+', X1, -6.8, 6.8, [5.6, 9.4], { ...sash, bay: 2.72 });
  windows(f, 'x+', X1, -6.8, 6.8, [2], { ...sash, bay: 2.72, h: 2.5 });
  windows(f, 'z+', Z, X0 + 1, X1 - 1, [2, 5.6, 9.4], { ...sash, bay: 3.1 });
  windows(f, 'z-', -Z, X0 + 1, X1 - 1, [2, 5.6, 9.4], { ...sash, bay: 3.1 });
  windows(f, 'x-', X0, -6.8, 6.8, [2, 5.6, 9.4], { ...sash, bay: 2.72 });
  block(f, 0xe9e5dc, X0 - .1, X1 + .1, eave - .35, eave, -Z - .2, Z + .2); // white eave cornice
  // Dormers on the long roof slopes.
  if (near) for (const side of [-1, 1]) for (let i = 0; i < 4; i++) {
    const x = X0 + 4 + i * 6.5, z = side * Z * .5;
    block(f, 0xe9e5dc, x - .8, x + .8, eave + rise * .45, eave + rise * .45 + 1.6, z - .6, z + .6);
    panel(f, GLASS, side > 0 ? 'z+' : 'z-', z + side * .61, x, eave + rise * .45 + .8, .9, 1.1);
  }
  // One-storey wings: arched windows under a white entablature (south side +z, as in the photo's left), flat roofs.
  for (const [z0, z1, x0, x1] of [[Z, 15.4, -7.6, 17], [Z, 18.3, -7.6, 7.8], [-17.7, -Z, -16.1, 6.7], [-11.5, -Z, 6.7, 8.1], [-11.9, 2.5, -17.2, X0]] as const) {
    brick(f, x0, x1, z0, z1, 0, 4.8, B);
    block(f, 0xe9e5dc, x0 - .15, x1 + .15, 4.8, 5.5, z0 - .15, z1 + .15);
    block(f, 0x9c9b97, x0, x1, 5.5, 5.56, z0, z1);
  }
  for (const zc of [10.3, 13.5]) {
    const arch = new THREE.Shape(); arch.moveTo(-.7, 0); arch.lineTo(.7, 0); arch.lineTo(.7, 1.9); arch.absarc(0, 1.9, .7, 0, Math.PI, false); arch.lineTo(-.7, 0);
    const m = piece(f, new THREE.ShapeGeometry(arch, near ? 8 : 2), GLASS, 17.04, .9, zc);
    m.rotation.y = Math.PI / 2;
    const rim = piece(f, new THREE.ShapeGeometry(arch, near ? 8 : 2), 0xf2f0ea, 17.02, .82, zc); rim.rotation.y = Math.PI / 2; rim.scale.set(1.15, 1.08, 1);
  }
  // White pergola across the east front: paired round columns, beams and rafters, a central entry entablature.
  {
    const px0 = X1 + .4, px1 = X1 + 5.6, pz0 = -17.5, pz1 = 8.2, h = 3.8;
    const ys = Math.max(0, ground(X1 + 3, 0) - y0 - .3);
    for (let i = 0; i <= 6; i++) {
      const z = pz0 + (pz1 - pz0) * i / 6;
      for (const dz of [-.35, .35]) cylinder(f, WHITE, .2, h, px1, ys, z + dz, near ? 10 : 5);
      if (i > 0 && i < 6) for (const dz of [-.35, .35]) cylinder(f, WHITE, .18, h, px0 + 1.8, ys, z + dz, near ? 10 : 5);
    }
    for (const x of [px0 + 1.8, px1]) block(f, WHITE, x - .25, x + .25, ys + h, ys + h + .55, pz0 - .6, pz1 + .6);
    const rafters = near ? 26 : 6;
    for (let i = 0; i <= rafters; i++) {
      const z = pz0 - .4 + (pz1 - pz0 + .8) * i / rafters;
      block(f, WHITE, px0, px1 + .7, ys + h + .55, ys + h + .8, z - .09, z + .09);
    }
    // Entry entablature ("Visitor Center") over the steps.
    block(f, WHITE, px0, px1 + 1, ys + h + .55, ys + h + 1.35, -3.4, 3.4);
    panel(f, 0x9aa3a8, 'x+', px1 + 1.01, 0, ys + h + .95, 3.2, .26);
    block(f, 0xc9c3b6, X1, px1 + 1.6, -.3, ys + .2, -3.4, 3.4);
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Patuxent Building (UMD Facilities photo 010, from the north-west). Three brick storeys under grey gable roofs with white
// eaves: the long north-south block, the west wing whose steep west gable carries an oculus, and the east wing. In the inner
// corner a white glazed bay rises over the entrance canopy ("PATUXENT BUILDING") and the steps; tall white window strips.
function patuxent(g: THREE.Group, hf: Heightfield, detail: Detail) {
  const near = detail === 'near';
  const B = '#6f3c2f', ROOF = 0x5d6267, eave = 12.2;
  const y0 = lowest(hf, [V(-117.8, -304.8), V(-109.3, -320.6), V(-87.5, -321), V(-87, -301.3), V(-117.4, -288.5)]) - .3;
  const sash = { w: 1.2, h: 2.1, color: GLASS, frame: 0xf1efe8 };
  const ys = [1.9, 5.7, 9.5].map(y => y0 + y);
  // North-south block (ridge along z).
  {
    const s = frame(g, 0, y0, 0, 0, 1); // local x = world z, local z = -world x
    const x0 = -320.8, x1 = -288.6, z0 = 97.6, z1 = 109.3; // local z = -world x
    brick(s, x0, x1, z0, z1, 0, eave, B);
    gable(s, x0, x1, z0, z1, eave, 4.6, ROOF, B, .45);
    block(s, WHITE, x0 - .2, x1 + .2, eave - .3, eave + .05, z0 - .3, z1 + .3);
  }
  // East wing (ridge along x), lower hip-like roof.
  brick(g, -97.6, -87.3, -321, -301.2, y0, y0 + eave, B);
  hip(g, -97.6, -87.3, -321, -301.2, y0 + eave, 3.4, ROOF, .4);
  // West wing: ridge along x with a steep west gable.
  {
    const x0 = -117.8, x1 = -109.3, z0 = -304.8, z1 = -288.5;
    brick(g, x0, x1, z0, z1, y0, y0 + eave, B);
    const s = frame(g, 0, y0, 0, 1, 0);
    gable(s, x0, x1 + .2, z0, z1, eave, 7.4, ROOF, B, .45);
    block(g, WHITE, x0 - .3, x1, y0 + eave - .3, y0 + eave + .05, z0 - .3, z1 + .3);
    // Oculus high in the west gable; white raking boards.
    cylinder(g, 0xf1efe8, .7, .06, x0 - .03, y0 + eave + 4.2, (z0 + z1) / 2, near ? 14 : 6).rotation.z = Math.PI / 2;
    cylinder(g, 0x2a3136, .45, .08, x0 - .05, y0 + eave + 4.2, (z0 + z1) / 2, near ? 14 : 6).rotation.z = Math.PI / 2;
    // Tall white window strips on the north face (white spandrels between floors).
    for (const x of [-116.2, -113.6, -111]) {
      panel(g, 0xf1efe8, 'z-', z0 - .03, x, y0 + 6.4, 1.6, 10.4);
      for (const y of ys) panel(g, GLASS, 'z-', z0 - .05, x, y, 1.25, 2.3);
    }
    windows(g, 'x-', x0, z0 + 1.5, z1 - 1.5, ys, { ...sash, bay: 3.2 });
    windows(g, 'z+', z1, x0 + 1, x1 - 1, ys, { ...sash, bay: 3.2 });
  }
  // West face of the long block: punched windows, then the glazed bay and canopy near the inner corner.
  windows(g, 'x-', -109.3, -320, -311, ys, { ...sash, bay: 3.3 });
  {
    const zc = -307.6, w = 5.4;
    block(g, 0xf3f1ea, -109.9, -109.3, y0 + 4.5, y0 + 11.6, zc - w / 2, zc + w / 2);
    for (const [y, h] of [[y0 + 6, 2.4], [y0 + 9.8, 2.4]] as const)
      glazing(g, 'x-', -109.9, zc - w / 2 + .35, zc + w / 2 - .35, y - h / 2, y + h / 2, 3, 2, near, 0x3b4c55, 0xf3f1ea);
    block(g, 0xf3f1ea, -113.4, -109.3, y0 + 3.6, y0 + 4.35, zc - 3.8, zc + 3.8);   // canopy
    panel(g, 0x4c4f52, 'x-', -113.43, zc, y0 + 3.97, 4.6, .3);                      // name letters
    glazing(g, 'x-', -109.33, zc - 2.6, zc + 2.6, y0 + .9, y0 + 3.4, 4, 1, near, 0x24303a, 0xe8e8e4);
    for (let i = 0; i < 4; i++) block(g, 0xb27a64, -112.6 + i * .32, -109.3, y0 + .1, y0 + .9 - i * .2, zc - 2, zc + 2); // brick steps
  }
  windows(g, 'z-', -320.8, -109, -88, ys, { ...sash, bay: 3.3 });
  windows(g, 'x+', -87.3, -320, -302, ys, { ...sash, bay: 3.3 });
  windows(g, 'x+', -97.6, -300, -290, ys, { ...sash, bay: 3.3 });
  windows(g, 'z+', -288.6, -109, -98, ys, { ...sash, bay: 3.3 });
}

// ---------------------------------------------------------------------------------------------------------------------
// Manufacturing Building (UMD Facilities photo #148, from the south-west). A two-storey brick shed under a black gable roof
// with its ridge east-west; the west gable end holds a large arched window over the entrance; a dark sloped metal band runs
// along the eaves of the long sides; rooftop vents. Outline is the mapped rectangle; heights and the arch are estimates.
function manufacturing(g: THREE.Group, hf: Heightfield, detail: Detail) {
  const near = detail === 'near';
  const B = '#7c4637', x0 = 229.6, x1 = 267.4, z0 = -792.6, z1 = -759.5, eave = 7.2, rise = 5.6;
  const y0 = lowest(hf, [V(x0, z0), V(x1, z0), V(x1, z1), V(x0, z1)]) - .3;
  const f = frame(g, 0, y0, 0, 1, 0);
  brick(f, x0, x1, z0, z1, 0, eave, B);
  gable(f, x0, x1, z0, z1, eave, rise, 0x26292c, B, .5);
  // Black fascia boards on the rakes and a dark metal mansard band along the long sides.
  for (const side of [-1, 1]) {
    const zc = (z0 + z1) / 2, half = (z1 - z0) / 2;
    const b = box(f, 0x1d1f21, .3, .45, Math.hypot(half, rise) + .6, x0 - .3, eave + rise / 2, zc + side * half / 2);
    b.rotation.x = side * Math.atan2(rise, half);
    const z = side > 0 ? z1 : z0;
    slope(f, 0x2b2e31, x0, x1, z + side * .9, eave - 1.4, z - side * .1, eave + .05, .05, .18).rotation.x *= side > 0 ? -1 : 1;
  }
  // Arched window in the west gable end.
  {
    const w = 7.4, spring = 4.6;
    const arch = new THREE.Shape(); arch.moveTo(-w / 2, 0); arch.lineTo(w / 2, 0); arch.lineTo(w / 2, spring); arch.absarc(0, spring, w / 2, 0, Math.PI, false); arch.lineTo(-w / 2, 0);
    const zc = (z0 + z1) / 2;
    const rim = piece(f, new THREE.ShapeGeometry(arch, near ? 12 : 4), 0x5e3428, x0 - .04, 0, zc); rim.rotation.y = -Math.PI / 2; rim.scale.set(1.08, 1.05, 1);
    const glass = piece(f, new THREE.ShapeGeometry(arch, near ? 12 : 4), 0x1e2529, x0 - .07, .05, zc); glass.rotation.y = -Math.PI / 2;
    if (near) {
      for (let i = 1; i < 6; i++) { const u = -w / 2 + w * i / 6; const top = spring + Math.sqrt(Math.max(0, (w / 2) ** 2 - u * u)); panel(f, 0x4b5257, 'x-', x0 - .1, zc - u, top / 2 + .05, .12, top); }
      for (const y of [2.6, 4.6, 6.6]) panel(f, 0x4b5257, 'x-', x0 - .1, zc, y, w * (y > spring ? .8 : 1), .12);
    }
    glazing(f, 'x-', x0 - .12, zc - 1.4, zc + 1.4, .1, 2.5, 2, 1, near, 0x2a3338, 0xc7cbcc);
  }
  // Long sides: two rows of small windows, louvers and service doors.
  const win = { bay: 4.4, w: 1.3, h: 1.4, color: 0x283035, frame: 0x8b8f90 };
  windows(f, 'z+', z1, x0 + 2.5, x1 - 2, [1.8, 4.6], win);
  windows(f, 'z-', z0, x0 + 2.5, x1 - 2, [1.8, 4.6], win);
  windows(f, 'x+', x1, z0 + 3, z1 - 3, [1.8, 4.6], { ...win, bay: 5 });
  for (const x of [x0 + 7, x0 + 18]) for (const z of [z0 + 10, z1 - 8]) block(f, 0x8f9496, x - 1.2, x + 1.2, eave + rise * .45, eave + rise * .45 + 1.6, z - 1.2, z + 1.2);
  if (near) cylinder(f, 0x6d7275, .5, 2.2, x0 + 25, eave + rise * .6, z1 - 6, 8);
}

// ---------------------------------------------------------------------------------------------------------------------
// E.A. Fernandez IDEA Factory (Blacktupelo, Commons, CC BY-SA 4.0). A one-storey glass pavilion with a glass-railed roof
// terrace at the west, and over it the grey-panelled tower whose south face holds a green glass box set in a deep white
// chamfered frame; a concrete exterior stair climbs to the terrace. Heights follow OSM (22 m); proportions are estimates.
function ideaFactory(g: THREE.Group, hf: Heightfield, detail: Detail) {
  const near = detail === 'near';
  const x0 = 321.7, x1 = 359.6, z0 = -498.2, z1 = -487.9;
  const y0 = lowest(hf, [V(x0, z0), V(x1, z0), V(x1, z1), V(x0, z1), V(321.6, -506.1)]) - .3;
  const f = frame(g, 0, y0, 0, 1, 0);
  const PANEL = 0xadb1b3, PANEL2 = 0x9a9ea1, top = 22.3, pav = 5;
  // Glass pavilion along the whole south front, and the west strip.
  block(f, 0x2e3b42, x0, x1, 0, pav, z0 + .5, z1 - .6);
  block(f, 0x2e3b42, 321.6, 325.2, 0, pav, -506.1, z0 + .5);
  glazing(f, 'z+', z1 - .6, x0 + .2, x1 - .2, .2, pav - .45, near ? 22 : 1, 2, near, 0x506873, 0xc9cfd1);
  glazing(f, 'x-', x0, z0 + .6, z1 - .7, .2, pav - .45, near ? 5 : 1, 2, near, 0x506873, 0xc9cfd1);
  block(f, 0xd2d3cf, x0 - .2, x1 + .2, pav - .45, pav, z0 + .3, z1 - .3);  // white slab edge
  // Terrace glass railing on the pavilion roof west of the tower.
  block(f, 0x8fb2b6, x0, 334, pav, pav + 1.1, z1 - .7, z1 - .62);
  block(f, 0x8fb2b6, x0, x0 + .08, pav, pav + 1.1, z0 + .5, z1 - .62);
  // Tower: grey panels (lighter and darker courses), a dark vertical slot, then the framed green glass box.
  const tx0 = 337.5, tx1 = 359.3, tz0 = -498, tz1 = -490.2;
  block(f, PANEL, tx0, tx1, pav, top, tz0, tz1);
  if (near) for (let y = pav + 1.6; y < top - .5; y += 1.6) block(f, PANEL2, tx0 - .03, tx1 + .03, y, y + .06, tz0 - .03, tz1 + .03);
  panel(f, 0x2f3a40, 'z+', tz1 + .03, tx0 + 2.2, (pav + top) / 2 + 2, .7, 9);
  // White chamfered frame: a deep box open to the south, narrowing to the green glass.
  const gx0 = 342, gx1 = 353, gy0 = 8.6, gy1 = 19.6, depth = 2.2;
  const W = 0xe6e5df;
  block(f, W, gx0 - 1, gx1 + 1, gy1, gy1 + 1.2, tz1, tz1 + depth);            // head
  block(f, W, gx0 - 1, gx1 + 1, gy0 - 1.1, gy0, tz1, tz1 + depth * .5);         // sill
  block(f, W, gx0 - 1, gx0, gy0, gy1, tz1, tz1 + depth * .8);
  block(f, W, gx1, gx1 + 1, gy0, gy1, tz1, tz1 + depth * .8);
  block(f, 0x1f9a77, gx0, gx1, gy0, gy1, tz1 - .05, tz1 + .05);
  if (near) {
    for (let i = 1; i < 8; i++) panel(f, 0x167a5d, 'z+', tz1 + .07, gx0 + (gx1 - gx0) * i / 8, (gy0 + gy1) / 2, .07, gy1 - gy0);
    for (let j = 1; j < 9; j++) panel(f, 0x5cc5a2, 'z+', tz1 + .07, (gx0 + gx1) / 2, gy0 + (gy1 - gy0) * j / 9, gx1 - gx0, .06);
  }
  // Cantilevered cap at the roof and a darker east face.
  block(f, W, tx0 + 4, tx1 + .6, top - 1.2, top, tz1, tz1 + 2.2);
  panel(f, 0x7f8486, 'x+', tx1 + .03, (tz0 + tz1) / 2, (pav + top) / 2, tz1 - tz0, top - pav);
  // Concrete exterior stair from the plaza to the terrace.
  {
    const sx = 332.6, steps = near ? 18 : 4;
    block(f, CONCRETE, sx - 1.1, sx + 1.1, 0, pav, z1 + .6, z1 + 1.1);
    for (let i = 0; i < steps; i++) {
      const y = pav * (i + 1) / steps;
      block(f, 0xc6c2b8, sx - 2.1, sx - .9, y - pav / steps, y, z1 - .6 + i * 7 / steps * 0 + .4, z1 + 6.4 - i * 6 / steps);
    }
    block(f, 0x9fa3a3, sx - 2.15, sx - .85, pav + .95, pav + 1.05, z1 + .4, z1 + 6.4);
  }
}

/** The block mapped directly behind the IDEA Factory front (1499355517): the same grey-panelled tower, dark slot windows. */
function ideaNorth(g: THREE.Group, ring: number[], hf: Heightfield, detail: Detail) {
  const pts = ringPoints(ring);
  const y0 = lowest(hf, pts) - .3, h = 27;
  piece(g, masonryVolume(pts, h), 0xadb1b3, 0, y0, 0);
  const near = detail === 'near';
  const f = frame(g, 0, y0, 0, 1, 0);
  if (near) for (let y = 3; y < h - .5; y += 1.6) block(f, 0xa3a4a1, 325.1, 366.5, y, y + .06, -508.8, -498.1);
  for (const x of [329, 341, 353, 362]) panel(f, 0x2f3a40, 'z-', -508.8, x, h / 2 + 2, .7, h - 8);
  block(f, 0x7f8486, 325.4, 366.2, h, h + .3, -508.6, -498.3);
  return y0 + h;
}

// ---------------------------------------------------------------------------------------------------------------------
// Regents Drive Garage additions (UMD Facilities photo, bldg 202): the board-formed concrete helix drum at the north-east
// end of the diagonal frontage and the concrete-framed glass stair tower beside it, both rising above the decks. The decks
// themselves stay on the shared facade path. Positions follow the rounded corner of the mapped outline; heights are estimates.
function regentsGarage(g: THREE.Group, hf: Heightfield, detail: Detail) {
  const near = detail === 'near';
  const dc: [number, number] = [70.6, -476.2], r = 7.6;
  const y0 = hf.heightAt(dc[0], dc[1]) - .4, h = 17.6, seg = near ? 32 : 12;
  cylinder(g, 0xb9b5ab, r, h, dc[0], y0, dc[1], seg);
  for (let y = 2.9; y < h; y += 2.9) cylinder(g, 0x8f8c84, r + .04, .14, dc[0], y0 + y, dc[1], seg, true);
  if (near) for (let k = 0; k < 20; k++) {
    const a = k / 20 * Math.PI * 2;
    box(g, 0xa9a59c, .09, h - .4, .09, dc[0] + Math.cos(a) * (r + .03), y0 + h / 2, dc[1] + Math.sin(a) * (r + .03));
  }
  cylinder(g, 0xc6c2b8, r + .25, .5, dc[0], y0 + h, dc[1], seg);
  // Stair tower on the diagonal frontage (normal toward the north-east).
  const a: [number, number] = [.695, -.719]; // along the frontage from the drum toward Regents Drive... (outward normal)
  const along: [number, number] = [a[1], -a[0]]; // unit along the wall, so that local +z is the outward normal
  const base = V(81.5, -475.5).add(V(along[0], along[1]).multiplyScalar(-5)).add(V(a[0], a[1]).multiplyScalar(1.5));
  const ty = hf.heightAt(base.x, base.y) - .3, th = 20.2;
  const f = frame(g, base.x, ty, base.y, along[0], along[1]); // local +z = (-along.z, along.x) = outward normal
  block(f, 0x46585f, -3.2, 3.2, 0, th - .6, -2.4, 2.4);
  glazing(f, 'z+', 2.4, -3, 3, .4, th - 1, near ? 3 : 1, near ? 7 : 1, near, 0x4d5f68, 0x8b9497);
  block(f, 0xb3afa5, -.6, .6, 0, th - 1, 2.3, 3.1);
  glazing(f, 'x+', 3.2, -2.3, 2.3, .4, th - 1, near ? 2 : 1, near ? 7 : 1, near, 0x4d5f68, 0x8b9497);
  for (const x of [-3.6, 3.6]) block(f, 0xb3afa5, x - .55, x + .55, 0, th, -2.7, 2.9);
  block(f, 0xb3afa5, -4.1, 4.1, th - 1.1, th, -2.7, 2.9);
  block(f, 0xb3afa5, -.5, .5, 0, th - 1, 2.4, 3);
}

// ---------------------------------------------------------------------------------------------------------------------
// SECU Stadium south-east corner. Ramp drum (1183444263): a round buff precast tower with a large dark oculus toward the
// field, a brick band under the eave and a low grey conical roof, as seen at the left edge of NT1952's 2010 "Byrd Stadium
// Pano" (CC BY-SA 4.0) and in the orthoimage. Gate building (980371040, inferred from the orthoimage and OSM): brick, with a
// long ridged range along the stand and a hipped pavilion on the plaza (local +z) side, matching the mapped outline.
function secuDrum(g: THREE.Group, ring: number[], hf: Heightfield, detail: Detail) {
  const near = detail === 'near';
  const pts = ringPoints(ring);
  const c = pts.reduce((s, p) => s.add(p), V(0, 0)).divideScalar(pts.length);
  const r = pts.reduce((s, p) => s + p.distanceTo(c), 0) / pts.length;
  const y0 = lowest(hf, pts) - .3, h = Math.max(9, highest(hf, pts) - y0 + 6.6), seg = near ? 28 : 10;
  cylinder(g, 0xd4c7aa, r, h - 1.3, c.x, y0, c.y, seg);
  piece(g, new THREE.CylinderGeometry(r + .05, r + .05, 1.3, seg), 0xa0583f, c.x, y0 + h - .65, c.y);
  cylinder(g, 0xe5dcc6, r + .3, .3, c.x, y0 + h, c.y, seg);
  piece(g, new THREE.ConeGeometry(r + .35, 1.8, seg), 0x5c6166, c.x, y0 + h + .3 + .9, c.y);
  // Oculus toward the field (north-west) and toward the plaza, dark doors at the base.
  for (const ang of [Math.atan2(-.8, -.6), Math.atan2(.8, .6)]) {
    const d = V(Math.cos(ang), Math.sin(ang));
    const o = frame(g, c.x + d.x * (r + .02), y0, c.y + d.y * (r + .02), d.y, -d.x); // local +z = outward
    const ringGeom = new THREE.RingGeometry(1.25, 1.55, near ? 20 : 8);
    const rim = piece(o, ringGeom, 0xf0ebdf, 0, h * .62, .02); rim.rotation.y = 0;
    piece(o, new THREE.CircleGeometry(1.25, near ? 20 : 8), 0x22272b, 0, h * .62, .03);
    panel(o, 0x2a2f33, 'z+', .03, 0, 1.2, 1.8, 2.4);
  }
  return y0 + h + 1.2;
}
function secuGate(g: THREE.Group, hf: Heightfield, detail: Detail) {
  const near = detail === 'near';
  const B = '#9a5843', ROOF = 0x7f7669;
  // Local frame along the stand: origin at the north-west corner, +x toward the south-east end.
  const o: [number, number] = [-437.6, -377.4], ax: [number, number] = [.5935, -.8048];
  const ring: [number, number][] = [[-411, -384.5], [-418, -375.1], [-424.9, -380.3], [-430.8, -372.3], [-437.6, -377.4], [-418.4, -403.4], [-411.6, -398.3], [-417.9, -389.7]];
  const pts = ring.map(([x, z]) => V(x, z));
  const y0 = lowest(hf, pts) - .3;
  const f = frame(g, o[0], y0, o[1], ax[0], ax[1]);
  // Long range: x 0..32.3, z 0..8.5. Local +z is ENE, toward the plaza; the OSM jog is at z 8.5..17.2.
  // An earlier draft placed the pavilions at z -8.6..0, outside the mapped outline and on the stand side.
  const L = 32.3, D = 8.5, eave = highest(hf, pts) - y0 + 4.6;
  brick(f, 0, L, 0, D, 0, eave, B);
  gable(f, 0, L, 0, D, eave, 2.6, ROOF, B, .45);
  brick(f, 9.8, 21.6, D, 17.2, 0, eave - .4, B);
  hip(f, 9.8, 21.6, D, 17.2, eave - .4, 3.2, ROOF, .45);
  windows(f, 'z+', 17.2, 10.8, 20.6, [eave - 2.6], { bay: 2.6, w: 1.4, h: 2.4, color: 0x2a3034, frame: 0xd8d0bf });
  block(f, 0xd8d0bf, 9.7, 21.7, eave - .75, eave - .4, 17.05, 17.4);
  windows(f, 'x-', 0, .8, D - .8, [eave - 2.6], { bay: 2.6, w: 1.2, h: 2.2, color: 0x2a3034 });
  windows(f, 'x+', L, .8, D - .8, [eave - 2.6], { bay: 2.6, w: 1.2, h: 2.2, color: 0x2a3034 });
  windows(f, 'z+', D, .8, 9.5, [eave - 2.6], { bay: 2.8, w: 1.3, h: 2.2, color: 0x2a3034 });
  windows(f, 'z+', D, 22, L - 1, [eave - 2.6], { bay: 2.8, w: 1.3, h: 2.2, color: 0x2a3034 });
  windows(f, 'z-', 0, 1, L - 1, [eave - 2.6], { bay: 2.8, w: 1.3, h: 2.2, color: 0x2a3034 });
  return y0 + eave + 3.2;
}

function ludwigHouse(g: THREE.Group, hf: Heightfield, detail: Detail) {
  const near = detail === 'near';
  const x0 = -784.5, x1 = -772.8, z0 = -197.2, z1 = -175.85, eave = 3.7, rise = 2.5, B = '#94553f';
  const y0 = lowest(hf, [V(x0, z0), V(x1, z0), V(x1, z1), V(x0, z1)]) - .3;
  const f = frame(g, 0, y0, 0, 0, 1); // local x = world z, local z = -world x
  brick(f, z0, z1, -x1, -x0, 0, eave, B);
  gable(f, z0, z1, -x1, -x0, eave, rise, 0x8b9196, B, .55);
  if (near) for (let i = 0; i < 16; i++) for (const side of [-1, 1]) {
    const x = z0 + .6 + i * (z1 - z0 - 1.2) / 15, zc = -(x0 + x1) / 2, half = (x1 - x0) / 2;
    slope(f, 0x7a8086, x - .03, x + .03, zc + side * (half + .5), y0 * 0 + eave - .45 * rise / half, zc, eave + rise + .04, 0, .05).rotation.x *= side > 0 ? -1 : 1;
  }
  for (const zz of [z0 + 5, z1 - 5]) for (const side of [-1, 1]) {
    const zc = -(x0 + x1) / 2 + side * 2.6;
    block(f, 0xe5e2da, zz - .7, zz + .7, eave + rise * .35, eave + rise * .35 + .9, zc - .5, zc + .5);
  }
  block(f, 0xe5e2da, z0 - .1, z1 + .1, eave - .3, eave, -x1 - .3, -x0 + .3);
  windows(f, 'z-', -x1, z0 + 2, z1 - 2, [1.8], { bay: 4.2, w: 1.4, h: 1.5, color: 0x2a3034, frame: 0xe5e2da });
  windows(f, 'z+', -x0, z0 + 2, z1 - 2, [1.8], { bay: 4.2, w: 1.4, h: 1.5, color: 0x2a3034, frame: 0xe5e2da });
  for (const [side, plane] of [['x-', z0], ['x+', z1]] as const) panel(f, 0x5a3a30, side, plane + (side === 'x+' ? .03 : -.03), -(x0 + x1) / 2, 1.2, 1.8, 2.4);
}
function ludwigEast(g: THREE.Group, ring: number[], hf: Heightfield, detail: Detail) {
  const near = detail === 'near';
  const pts = ringPoints(ring);
  const xs = pts.map(p => p.x), zs = pts.map(p => p.y);
  const cx0 = Math.min(...xs), cx1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  const front = cx0 - 5.6; // the seats extend west of the canopy toward the track
  const y0 = lowest(hf, [V(front, z0), V(front, z1), V(cx1, z0), V(cx1, z1)]) - .2;
  const rows = 9, run = (cx1 - .6 - front) / rows, step = .42;
  const f = frame(g, 0, y0, 0, 1, 0);
  block(f, 0x8f8b83, front, front + .3, 0, 1.2, z0, z1);                     // field wall
  for (let i = 0; i < rows; i++) {
    const xa = front + .3 + i * run, y = .7 + i * step;
    block(f, i % 2 ? 0x9a978f : 0x928f87, xa, cx1 - .3, 0, y, z0, z1);        // stepped concrete tread
    if (near) {
      const seats = Math.floor((z1 - z0 - 1.6) / .55);
      block(f, 0xb3242b, xa + run * .55, xa + run * .62, y, y + .82, z0 + .8, z1 - .8);   // chair backs (one run per row)
      block(f, 0x8e1d22, xa + run * .2, xa + run * .62, y + .38, y + .44, z0 + .8, z1 - .8); // seat pans
      if (seats > 0 && i % 3 === 0) block(f, 0x6b6a66, xa, xa + run, y + .01, y + .03, (z0 + z1) / 2 - .5, (z0 + z1) / 2 + .5); // aisle
    } else block(f, 0xa8262c, xa + run * .2, xa + run * .62, y, y + .7, z0 + .8, z1 - .8);
  }
  const deck = .7 + (rows - 1) * step;
  block(f, 0x6f6c66, cx1 - .3, cx1, 0, deck + 1, z0, z1);                    // back wall
  for (const z of [z0, z1]) block(f, 0x8f8b83, front, cx1, 0, deck + .2, z - .15, z + .15); // end walls
  // White gabled canopy on posts over the back rows (the mapped outline).
  const eave = deck + 2.6, rise = .9;
  for (let k = 0; k <= 4; k++) {
    const z = z0 + .3 + (z1 - z0 - .6) * k / 4;
    for (const x of [cx0 + .3, cx1 - .3]) block(f, 0xdedcd5, x - .09, x + .09, deck - 1.5 + (x > cx0 + 1 ? 1.5 : 0), eave, z - .09, z + .09);
  }
  const s = frame(f, 0, 0, 0, 0, 1); // ridge along z: local x = world z, local z = -world x
  gable(s, z0 - .3, z1 + .3, -cx1 - .4, -cx0 + .4, eave, rise, 0xf1f0ec, undefined, .2);
  block(f, 0xe6e4dd, cx0 - .5, cx0 - .3, eave - .5, eave, z0 - .3, z1 + .3);
  return y0 + eave + rise;
}

// ---------------------------------------------------------------------------------------------------------------------
// Robert E. Taylor Stadium support buildings. 612768044: the press box / clubhouse behind the third-base stand, seen at the
// left of NT1952's 2011 panorama (CC BY-SA 3.0): buff block with strip windows toward the field, a brick end, a maroon
// "TERRAPIN SOFTBALL" fascia, flat roof and a red awning, with the pergola beside it in the orthoimage. 612768875 (small
// gabled brick building, matching the OSM roof tag) and 612768934 (light grey gabled shed) have no photograph: inferred from the orthoimage and OSM.
function taylorPress(g: THREE.Group, ring: number[], hf: Heightfield, detail: Detail) {
  const near = detail === 'near';
  // Long axis from the south end (202.6,-1167.7) to the north end (208.4,-1142.8).
  // Frame origin at the north end, local +x runs south, local +z faces east toward the field.
  const a = V(202.6 - 208.4, -1167.7 + 1142.8).normalize();
  const o = V(209.3, -1143.6);
  const pts = ringPoints(ring);
  const y0 = lowest(hf, pts) - .3, yHi = highest(hf, pts);
  const f = frame(g, o.x, y0, o.y, a.x, a.y);
  const L = 25.4, W0 = -3.2, W1 = 3.4, h = Math.max(3.5, yHi - y0 + 3.2, hf.heightAt(240, -1165) + 8.6 - y0);
  block(f, 0xcbb28c, 4, L, 0, h, W0, W1);                        // buff split-face block
  brick(f, 0, 4.2, W0, W1, 0, h + .2, '#9a5a45');                // brick north end
  block(f, 0x7a2a2c, 0, L, h, h + 1.2, W1 - .05, W1 + .25);       // maroon fascia band
  panel(f, 0xe9e1cc, 'z+', W1 + .27, L * .52, h + .6, 9, .5);    // TERRAPIN SOFTBALL lettering
  block(f, 0x8f8d88, 0, L, h + 1.2, h + 1.3, W0, W1 + .25);       // roof
  glazing(f, 'z+', W1, 6, L - 2, h - 2.2, h - .6, near ? 10 : 1, 1, near, 0x313c43, 0xd6d0c3);
  windows(f, 'z+', W1, 6, L - 2, [1.2], { bay: 3.2, w: 1.6, h: 1.2, color: 0x2d363c });
  slope(f, 0xb3262c, L - 6, L - .5, W1 + 2.2, h - 1.1, W1, h - .2, .05, .08); // red awning
  // Pergola beside the building toward the plaza (orthoimage).
  for (let i = 0; i <= 5; i++) {
    const x = 1 + i * 2.2;
    block(f, 0xe9e6dd, x - .12, x + .12, 0, 2.9, W0 - 4.3, W0 - 4.06);
    block(f, 0xe9e6dd, x - .06, x + .06, 2.9, 3.1, W0 - 4.4, W0 + .1);
  }
  block(f, 0xe9e6dd, .9, 12.1, 2.9, 3.05, W0 - 4.3, W0 - 4.1);
  return y0 + h + 1.3;
}
function smallHip(g: THREE.Group, ring: number[], hf: Heightfield, height: number, roof: number, B: string, gableRoof: boolean, wall?: number) {
  const pts = ringPoints(ring);
  // Oriented rectangle from the longest edge.
  let best = 0, ia = 0;
  for (let i = 0; i < pts.length; i++) { const d = pts[i].distanceTo(pts[(i + 1) % pts.length]); if (d > best) { best = d; ia = i; } }
  const A = pts[ia], Bp = pts[(ia + 1) % pts.length], ax = Bp.clone().sub(A).normalize();
  let z0 = 0, z1 = 0, x0 = 0, x1 = best;
  for (const p of pts) { const d = p.clone().sub(A); const z = -ax.y * d.x + ax.x * d.y; z0 = Math.min(z0, z); z1 = Math.max(z1, z); const x = ax.x * d.x + ax.y * d.y; x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
  const y0 = lowest(hf, pts) - .3;
  const f = frame(g, A.x, y0, A.y, ax.x, ax.y);
  const eave = height * .62;
  if (wall !== undefined) block(f, wall, x0, x1, 0, eave, z0, z1); else brick(f, x0, x1, z0, z1, 0, eave, B);
  if (gableRoof) gable(f, x0, x1, z0, z1, eave, height - eave, roof, wall === undefined ? B : undefined, .4);
  else hip(f, x0, x1, z0, z1, eave, height - eave, roof, .4);
  if (gableRoof && wall !== undefined) for (const [x, rot] of [[x1, Math.PI / 2], [x0, -Math.PI / 2]] as const) {
    const half = (z1 - z0) / 2;
    const m = piece(f, new THREE.ShapeGeometry(new THREE.Shape([V(-half, 0), V(half, 0), V(0, height - eave)])), wall, x, eave, (z0 + z1) / 2);
    m.rotation.y = rot;
  }
  const side: Side = 'z-';
  panel(f, 0x3a3f42, side, z0 - .03, (x0 + x1) / 2, 1.15, 1.2, 2.2);
  windows(f, 'z+', z1, x0 + 1, x1 - 1, [1.7], { bay: 3, w: 1.1, h: 1, color: 0x2d353a });
  return y0 + height;
}

// ---------------------------------------------------------------------------------------------------------------------
// Bob "Turtle" Smith Stadium (1499355469): the covered gallery along the back of the curved grandstand. Billcasey905's
// "Shipley Field" (CC BY-SA 3.0) shows it from the outfield: white columns carrying a dark flat roof and a white fascia with
// "MARYLAND BASEBALL" over the top rows; Baseball Panoramic's 2016 panorama (CC BY 3.0) shows the columns from inside.
// The brick back wall toward Fieldhouse Drive is not photographed (estimate).
function shipleyGallery(g: THREE.Group, ring: number[], hf: Heightfield, detail: Detail) {
  const near = detail === 'near';
  const pts = ringPoints(ring);
  // Field-side chain (south edge) and the two back-wall chains toward Fieldhouse Drive.
  const field = [4, 3, 2, 1, 0, 22, 21, 20, 19, 18, 17].map(i => pts[i]);
  const backs = [[5, 6, 7, 8, 9], [12, 13, 14, 15, 16]].map(c => c.map(i => pts[i]));
  const back = backs.flat();
  const ground = lowest(hf, pts) - .3;
  const standTop = lowest(hf, field) + 4.4 + .2; // matches the grandstand spec (rise 4.4)
  const roofY = standTop + 3.4;
  const B = '#93543f';
  for (const chainPts of backs) for (let i = 0; i < chainPts.length - 1; i++) {
    const a = chainPts[i], b = chainPts[i + 1];
    if (a.distanceTo(b) < .3) continue;
    const ax = b.clone().sub(a);
    const len = ax.length(); ax.normalize();
    const f = frame(g, a.x, 0, a.y, ax.x, ax.y);
    brick(f, 0, len, -.2, .35, ground, roofY, B);
    if (near) windows(f, 'z+', .35, .6, len - .6, [ground + 2.2], { bay: 4.4, w: 1.6, h: 2.2, color: 0x2b3135 });
    windows(f, 'z-', -.2, .6, len - .6, [standTop + 1.6], { bay: 3.6, w: 1.4, h: 1.2, color: 0x2b3135 });
  }
  // Plaza entrance in the north bulge only — do not stitch in field-edge vertices (that made a bow-tie).
  brickRing(g, [pts[9], pts[10], pts[11], pts[12]], ground, roofY - .6, B);
  const backMid = back[0].clone().add(back[back.length - 1]).multiplyScalar(.5);
  const segs: { a: V2; len: number; ax: V2; sgn: number }[] = [];
  let total = 0;
  for (let i = 0; i < field.length - 1; i++) {
    const a = field[i], b = field[i + 1], len = a.distanceTo(b);
    if (len < .15) continue;
    const ax = b.clone().sub(a).normalize();
    const toBack = backMid.clone().sub(a);
    const sgn = Math.sign(-ax.y * toBack.x + ax.x * toBack.y) || 1;
    segs.push({ a, len, ax, sgn });
    total += len;
  }
  // Continuous dark roof and white fascia, overlapping joints so the curve does not read as split bars.
  const roofDepth = 6.2;
  for (const seg of segs) {
    const f = frame(g, seg.a.x, 0, seg.a.y, seg.ax.x, seg.ax.y);
    const zb = seg.sgn * roofDepth, zFront = -.9 * seg.sgn;
    block(f, 0x3d4247, -.35, seg.len + .35, roofY, roofY + .32, Math.min(zFront, zb), Math.max(zFront, zb));
    block(f, 0xf1efe8, -.35, seg.len + .35, roofY - .75, roofY + .38, zFront - .14 * seg.sgn, zFront + .14 * seg.sgn);
  }
  // Evenly spaced columns along the whole field-side chain, including at medium LOD.
  const nCol = Math.max(2, Math.round(total / 2.6));
  let si = 0, acc = 0;
  for (let k = 0; k <= nCol; k++) {
    const t = total * k / nCol;
    while (si < segs.length - 1 && acc + segs[si].len < t) { acc += segs[si].len; si++; }
    const seg = segs[si], u = Math.min(seg.len, Math.max(0, t - acc));
    const f = frame(g, seg.a.x, 0, seg.a.y, seg.ax.x, seg.ax.y);
    cylinder(f, 0xf1efe8, .24, roofY - standTop - .55, u, standTop, -.55 * seg.sgn, near ? 10 : 6);
  }
  // "MARYLAND BASEBALL" fascia lettering, mid-span, visible at the recorded medium-tier view.
  let mid = 0, midAcc = 0;
  const midT = total * .5;
  while (mid < segs.length - 1 && midAcc + segs[mid].len < midT) { midAcc += segs[mid].len; mid++; }
  const mseg = segs[mid];
  const mf = frame(g, mseg.a.x, 0, mseg.a.y, mseg.ax.x, mseg.ax.y);
  panel(mf, 0x3b4148, mseg.sgn > 0 ? 'z-' : 'z+', -.9 * mseg.sgn - .16 * mseg.sgn, mseg.len * .5, roofY - .1, Math.min(14, total * .28), .32);
  return roofY + .35;
}

export type ModelName = 'art-sociology' | 'architecture' | 'turner' | 'patuxent' | 'manufacturing' | 'idea-factory' | 'idea-north' | 'regents-garage'
  | 'secu-drum' | 'secu-gate' | 'ludwig-house' | 'ludwig-east' | 'taylor-press' | 'taylor-booth' | 'taylor-shed' | 'shipley-gallery';

/** Build a named model into `group`; returns the top height when it is cheap to know. */
export function buildModel(group: THREE.Group, name: ModelName, ring: number[], hf: Heightfield, detail: Detail): number | undefined {
  switch (name) {
    case 'art-sociology': artSociology(group, hf, detail); return undefined;
    case 'architecture': architecture(group, hf, detail); return undefined;
    case 'turner': turner(group, hf, detail); return undefined;
    case 'patuxent': patuxent(group, hf, detail); return undefined;
    case 'manufacturing': manufacturing(group, hf, detail); return undefined;
    case 'idea-factory': ideaFactory(group, hf, detail); return undefined;
    case 'idea-north': return ideaNorth(group, ring, hf, detail);
    case 'regents-garage': regentsGarage(group, hf, detail); return undefined;
    case 'secu-drum': return secuDrum(group, ring, hf, detail);
    case 'secu-gate': return secuGate(group, hf, detail);
    case 'ludwig-house': ludwigHouse(group, hf, detail); return undefined;
    case 'ludwig-east': return ludwigEast(group, ring, hf, detail);
    case 'taylor-press': return taylorPress(group, ring, hf, detail);
    case 'taylor-booth': return smallHip(group, ring, hf, 4.6, 0x5a6066, '#9a5a45', true);
    case 'taylor-shed': return smallHip(group, ring, hf, 5.1, 0xb9bcbd, '#9a5a45', true, 0xc7b391);
    case 'shipley-gallery': return shipleyGallery(group, ring, hf, detail);
  }
}
