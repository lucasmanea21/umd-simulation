import {
  BoxGeometry, BufferGeometry, CircleGeometry, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute,
  Group, LatheGeometry, Mesh, PlaneGeometry, RingGeometry, Shape, Vector2,
} from 'three';
import { kitMaterials, type KitMaterials } from './materials';

type Surface = KitMaterials[keyof KitMaterials];

function piece(parent: Group, geometry: BufferGeometry, material: Surface, x: number, y: number, z: number) {
  const mesh = new Mesh(geometry, material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

export function box(parent: Group, material: Surface, width: number, height: number, depth: number, x: number, y: number, z: number) {
  return piece(parent, new BoxGeometry(width, height, depth), material, x, y, z);
}

function round(parent: Group, material: Surface, top: number, bottom: number, height: number, x: number, y: number, z: number, sides = 12) {
  return piece(parent, new CylinderGeometry(top, bottom, height, sides), material, x, y, z);
}

function prism(points: [number, number][], depth: number) {
  const outline = new Shape(points.map(([x, y]) => new Vector2(x, y)));
  return new ExtrudeGeometry(outline, { depth, bevelEnabled: false });
}

export interface WallOptions {
  width: number;
  height: number;
  floors: number;
  bays: number;
  windowSpacing?: number;
  windowWidth?: number;
  windowHeight?: number;
  entry?: boolean;
  lintel?: 'flat' | 'keystone';
  /** Round-headed windows: a glazed half-round head with a stone archivolt and keystone (chapel / Palladian style). */
  arched?: boolean;
  shutters?: boolean;
  masonry?: boolean;
  thickness?: number;
  flatTrim?: boolean;
}

/** Trim and openings for a masonry wall on z = 0, facing +z. */
export function windowWall(o: WallOptions, m = kitMaterials({ shutters: o.shutters ? 'green' : undefined })): Group {
  const group = new Group();
  if (o.masonry !== false) {
    const depth = o.thickness ?? .34;
    brickBox(group, o.width, o.height, depth, -depth / 2, m);
  }
  const pitch = Math.min(o.windowSpacing ?? o.width / o.bays, o.width / o.bays);
  const storey = o.height / o.floors;
  const width = Math.min(o.windowWidth ?? 1.32, pitch * (o.shutters ? .55 : .72));
  const height = Math.min(o.windowHeight ?? 1.85, storey * .65);
  const openingWidth = width * (o.shutters ? 1.6 : 1);
  for (let floor = 0; floor < o.floors; floor++) {
    for (let bay = 0; bay < o.bays; bay++) {
      const x = (bay - (o.bays - 1) / 2) * pitch;
      if (floor === 0 && o.entry && Math.abs(x) < (o.bays % 2 ? .1 : pitch * .6)) continue;
      const y = (floor + .54) * storey;
      piece(group, new PlaneGeometry(1, 1), m.sash, x, y, .018).scale.set(openingWidth, height, 1);
      if (o.arched) {
        const rad = openingWidth / 2, top = y + height / 2;
        piece(group, new CircleGeometry(rad, 16, 0, Math.PI), m.glass, x, top, .018);
        for (let k = 1; k < 4; k++) box(group, m.trim, .03, rad, .02, x + Math.cos(Math.PI * k / 4) * rad / 2, top + Math.sin(Math.PI * k / 4) * rad / 2, .03).rotation.z = Math.PI * k / 4 - Math.PI / 2;
        piece(group, new RingGeometry(rad, rad + .2, 16, 1, 0, Math.PI), m.stone, x, top, .03);
        box(group, m.stone, .24, .34, .1, x, top + rad + .08, .04);
      }
      if (o.flatTrim) continue;
      box(group, m.stone, width + .22, .12, .24, x, y - height / 2, .04);
      box(group, m.stone, width + .16, .11, .14, x, y + height / 2, .035);
      if (o.lintel === 'keystone' && !o.arched) {
        const key = prism([[-.07, 0], [.07, 0], [.11, .19], [-.11, .19]], .12);
        piece(group, key, m.stone, x, y + height / 2 - .02, .045);
      }
    }
  }
  return group;
}

export function beltCourse(width: number, y: number, m = kitMaterials()): Group {
  const group = new Group();
  box(group, m.stone, width, .18, .16, 0, y, .035);
  return group;
}

export function dentilCornice(width: number, y: number, m = kitMaterials(), dentils = true): Group {
  const group = new Group();
  box(group, m.trim, width + .28, .22, .35, 0, y - .08, .08);
  box(group, m.trim, width + .16, .10, .27, 0, y - .30, .055);
  for (let x = -width / 2 + .22; dentils && x < width / 2 - .12; x += .42) {
    box(group, m.trim, .17, .16, .19, x, y - .20, .14);
  }
  return group;
}

export function cornerQuoins(height: number, angle = Math.PI / 2, m = kitMaterials()): Group {
  const group = new Group();
  const returnWall = new Group();
  returnWall.rotation.y = -angle;
  group.add(returnWall);
  for (let y = .35, i = 0; y < height - .35; y += .46, i++) {
    const width = i % 2 ? .36 : .56;
    box(group, m.stone, width + .06, .23, .12, width / 2 - .03, y, .035);
    box(returnWall, m.stone, 1.0 - width, .23, .12, -(1.0 - width) / 2, y, .035);
  }
  return group;
}

/** Flat framed door: nothing sits more than 5 cm off the wall plane (casing 3 cm, leaf 4 cm, panels and bars 5 cm). Painted leaf, light trim, glazed fanlight. */
export function fanlightDoor(width: number, height: number, m = kitMaterials()): Group {
  const group = new Group();
  const radius = width / 2;
  const spring = Math.max(0.5, height - radius);
  box(group, m.trim, width + .22, spring + .06, .03, 0, (spring + .06) / 2, .015);
  box(group, m.wood, width, spring * .94, .02, 0, spring / 2, .03);
  for (const x of [-width * .25, width * .25]) {
    for (const y of [spring * .25, spring * .70]) {
      box(group, m.trim, width * .34, spring * .33, .01, x, y, .04);
      box(group, m.wood, width * .30, spring * .29, .01, x, y, .045);
    }
  }
  piece(group, new CircleGeometry(radius + .11, 20, 0, Math.PI), m.trim, 0, spring, .031);
  piece(group, new CircleGeometry(radius, 20, 0, Math.PI), m.glass, 0, spring, .036);
  for (let i = -2; i <= 2; i++) {
    const angle = Math.PI * i / 6;
    box(group, m.trim, .035, radius, .01, -Math.sin(angle) * radius / 2, spring + Math.cos(angle) * radius / 2, .045)
      .rotation.z = angle;
  }
  return group;
}

export interface PorticoOptions {
  width: number;
  height: number;
  depth: number;
  columns: 2 | 4 | 6 | 8 | 10;
  order?: 'doric' | 'ionic' | 'corinthian' | 'tuscan' | 'square';
  pediment?: boolean;
  oculus?: boolean;
  stepRise?: number;
  /** false: no dentils, coffers or 16-sided shafts (distant LOD). */
  detail?: boolean;
}

export function entrancePortico(o: PorticoOptions, m = kitMaterials()): Group {
  // Classical portico (a procedural estimate of the order, not measured): stylobate, columns with base, tapered shaft and an
  // order-specific capital, a three-part entablature (architrave, frieze, cornice with dentils and a soffit) and a pediment whose
  // tympanum is recessed behind raking cornices.
  const group = new Group();
  const riser = o.stepRise ?? .54;
  const ent = Math.min(2.2, Math.max(1.0, o.height * .2));
  const shaft = o.height - ent;
  const r = Math.min(shaft * .066, o.width / o.columns * .22);
  const z = o.depth - r * 1.5;
  const near = o.detail !== false;
  const sides = near ? 16 : 8;
  // stylobate under the colonnade
  box(group, m.stone, o.width + .3, .22, o.depth + .2, 0, riser - .11, o.depth / 2);
  for (let i = 0; i < o.columns; i++) {
    const x = (i / (o.columns - 1) - .5) * (o.width - 3.8 * r);
    box(group, m.stone, r * 2.7, r * .38, r * 2.7, x, riser + r * .19, z);                       // plinth
    if (o.order === 'square') {
      box(group, m.stone, r * 2.2, shaft - .7 * r, r * 2.2, x, riser + r * .38 + (shaft - .7 * r) / 2, z);
      box(group, m.trim, r * 2.7, .3 * r, r * 2.7, x, riser + shaft - .15 * r, z);
      continue;
    }
    round(group, m.trim, r * 1.06, r * 1.2, r * .26, x, riser + r * .51, z, sides);              // torus base
    const sh = shaft - r * 1.35;
    round(group, m.trim, r * .84, r, sh, x, riser + r * .64 + sh / 2, z, sides).userData.repeat = 'column shaft';
    round(group, m.trim, r * .9, r * .9, r * .1, x, riser + r * .69 + sh, z, sides);              // necking ring
    if (o.order === 'corinthian') {
      round(group, m.trim, r * 1.3, r * .86, r * .62, x, riser + shaft - r * .36, z, 12);
      round(group, m.trim, r * 1.12, r * 1.06, r * .30, x, riser + shaft - r * .72, z, 10);
    } else {
      round(group, m.trim, r * 1.2, r * .86, r * .34, x, riser + shaft - r * .3, z, sides).userData.repeat = 'column capital'; // echinus
    }
    box(group, m.trim, (o.order === 'corinthian' ? 3.2 : 2.7) * r, .26 * r, (o.order === 'corinthian' ? 3.1 : 2.7) * r, x, riser + shaft - r * .07, z); // abacus
    if (o.order === 'ionic') {
      for (const side of [-1, 1]) {
        round(group, m.trim, .42 * r, .42 * r, .5 * r, x + side * 1.05 * r, riser + shaft - .42 * r, z, 10).rotation.x = Math.PI / 2;
      }
    }
  }
  // entablature: architrave, frieze (set back), cornice with soffit and dentils
  const y0 = riser + shaft, beam = o.depth + .25;
  box(group, m.trim, o.width, ent * .36, beam, 0, y0 + ent * .18, beam / 2 - .1);
  box(group, m.trim, o.width - .06, ent * .32, beam - .06, 0, y0 + ent * .52, beam / 2 - .13);
  box(group, m.trim, o.width + .5, ent * .2, beam + .4, 0, y0 + ent * .78, beam / 2 + .1);
  box(group, m.stone, o.width + .64, ent * .12, beam + .5, 0, y0 + ent * .94, beam / 2 + .12);
  if (near) for (let x = -o.width / 2 + .12; x < o.width / 2 - .05; x += .32) box(group, m.trim, .14, ent * .1, .14, x, y0 + ent * .63, beam - .05);
  if (o.pediment !== false) {
    const top = y0 + ent;
    const peak = o.width * .2;
    // tympanum, recessed about 0.35 m behind the cornice face
    const gable: [number, number][] = [[-o.width / 2 + .3, 0], [o.width / 2 - .3, 0], [0, peak - .25]];
    piece(group, prism(gable, beam + .05), m.trim, 0, top, -.1);
    const pitch = Math.atan2(peak, o.width / 2);
    for (const side of [-1, 1]) {
      // raking cornice: a projecting moulding with a lighter crown
      box(group, m.trim, Math.hypot(peak, o.width / 2) + .36, .34, beam + .42, side * o.width / 4, top + peak / 2 + .02, beam / 2 + .1)
        .rotation.z = -side * pitch;
      box(group, m.stone, Math.hypot(peak, o.width / 2) + .4, .1, beam + .5, side * o.width / 4, top + peak / 2 + .2, beam / 2 + .12)
        .rotation.z = -side * pitch;
    }
    if (o.oculus) {
      const radius = peak * .2;
      piece(group, new CircleGeometry(radius * 1.25, 24), m.stone, 0, top + peak * .38, beam - .041);
      piece(group, new CircleGeometry(radius, 24), m.glass, 0, top + peak * .38, beam - .034);
    }
  }
  return group;
}

export function columnedFront(o: PorticoOptions, m = kitMaterials()): Group {
  const group = entrancePortico(o, m);
  const rise = o.stepRise ?? .54;
  if (rise > 0) {
    const steps = Math.ceil(rise / .18);
    // foundation under the flight, so a portico on falling ground never floats
    box(group, m.stone, o.width + .6, 2.5, o.depth + steps * .3, 0, -1.25, (o.depth + steps * .3) / 2);
    for (let i = 1; i <= steps; i++) {
      const depth = o.depth + (steps - i + 1) * .30;
      box(group, m.stone, o.width + .6, rise / steps, depth, 0, rise / steps * (i - .5), depth / 2);
    }
  }
  // The door stands on the wall behind the portico, centred between the two middle columns (even column counts leave a gap on the axis);
  // its width is clamped so the leaf and casing never reach a column base.
  const shaft = o.height * .80, cr = Math.min(shaft * .066, o.width / o.columns * .22), pitch = (o.width - 3.8 * cr) / (o.columns - 1);
  const clear = Math.max(1.0, pitch - 2.8 * cr - .5);
  const door = fanlightDoor(Math.min(2.1, o.width * .29, o.height * .82, clear), Math.min(2.6, o.height * .82), m);
  door.position.y = rise;
  group.add(door);
  return group;
}

function brickBox(group: Group, width: number, height: number, depth: number, z: number, m: KitMaterials) {
  const shaft = box(group, m.brick, width, height, depth, 0, height / 2, z);
  const uv = shaft.geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) {
    const face = Math.floor(i / 4);
    uv.setXY(i, uv.getX(i) * (face < 2 ? depth : width), uv.getY(i) * (face === 2 || face === 3 ? depth : height));
  }
}

export function chimney(width: number, height: number, depth: number, m = kitMaterials()): Group {
  const group = new Group();
  brickBox(group, width, height, depth, 0, m);
  box(group, m.stone, width + .18, .14, depth + .18, 0, height, 0);
  return group;
}

export interface CupolaOptions {
  type: 'octagonal' | 'square' | 'steeple';
  roof?: 'dome' | 'bell' | 'spire';
  finish?: 'copper' | 'white' | 'slate';
  /** Square brick tower under the belfry, rising this many metres from the roof (church steeples). */
  brickBase?: number;
  width?: number;
  height?: number;
  weathervane?: boolean;
  clock?: boolean;
  offsetTowardFront?: number;
}

export function cupola(o: CupolaOptions, m = kitMaterials()): Group {
  const group = new Group();
  const width = o.width ?? 3.4;
  const height = o.height ?? width * (o.type === 'steeple' ? 2.6 : 1.35);
  const sides = o.type === 'octagonal' ? 8 : 4;
  const radius = width / (2 * Math.cos(Math.PI / sides));
  const steeple = o.type === 'steeple';
  const drum = height * (steeple ? .53 : .57);
  const belfryScale = steeple ? .80 : 1;
  const trimCap = round(group, m.trim, radius * 1.08, radius * 1.08, drum * .15, 0, drum * .075, 0, sides);
  const lower = steeple ? drum * .26 : 0;
  const body = round(group, m.trim, radius * belfryScale, radius * belfryScale, drum - lower, 0, (drum + lower) / 2, 0, sides);
  if (steeple) {
    box(group, m.trim, width, lower, width, 0, lower / 2, 0);
    box(group, m.stone, width * 1.06, drum * .048, width * 1.06, 0, lower, 0);
    box(group, m.trim, width * .85, drum * .045, width * .85, 0, drum * .66, 0);
  }
  const upper = round(group, m.trim, radius * belfryScale * 1.07, radius * belfryScale * 1.07, drum * .13, 0, drum * .96, 0, sides);
  if (sides === 4) {
    for (const mesh of [trimCap, body, upper]) mesh.rotation.y = Math.PI / 4;
  }
  const roof = o.roof ?? (o.type === 'steeple' ? 'spire' : 'bell');
  const profile = roof === 'spire' ? [[1.05, 0], [.82, .07], [.04, 1]]
    : roof === 'dome' ? [[1.06, 0], [1.0, .28], [.84, .56], [.59, .79], [.27, .96], [.04, 1]]
    : [[1.08, 0], [.87, .22], [.68, .42], [.53, .72], [.27, .91], [.04, 1]];
  const cap = piece(group, new LatheGeometry(profile.map(([r, y]) => new Vector2(r * radius * belfryScale, y * (height - drum))), roof === 'spire' ? sides : 16), o.finish === 'white' ? m.trim : o.finish === 'slate' ? m.slate : m.copper, 0, drum, 0);
  if (roof === 'spire' && sides === 4) cap.rotation.y = Math.PI / 4;
  for (let i = 0; i < sides; i++) {
    const face = new Group();
    face.rotation.y = (i + (sides === 4 ? 0 : .5)) * 2 * Math.PI / sides;
    const x = width * (sides === 4 ? .32 : .18);
    const y = drum * .41;
    const opening = drum * (steeple ? .24 : .36);
    const z = width * belfryScale / 2 + .012;
    box(face, m.glass, x, opening, .035, 0, y, z);
    piece(face, new CircleGeometry(x / 2, 12, 0, Math.PI), m.glass, 0, y + opening / 2, z + .020);
    for (let slat = 0; slat < 5; slat++) box(face, m.trim, x, drum * .018, .045, 0, y + (slat - 2) * opening / 6, z + .014);
    if (steeple) {
      for (const sign of [-1, 1]) {
        box(face, m.trim, width * .09, drum * .33, .09, sign * width * .32, drum * .44, z);
      }
    }
    if (o.clock && sides === 4) {
      const r = width * .14;
      const dialY = drum * (steeple ? .80 : .78);
      piece(face, new CircleGeometry(r * 1.11, 20), m.stone, 0, dialY, z + .013);
      piece(face, new CircleGeometry(r, 20), m.trim, 0, dialY, z + .019);
      for (const angle of [Math.PI / 4, -Math.PI * .62]) {
        const length = r * (angle > 0 ? .7 : .51);
        const hand = box(face, m.wood, r * .09, length, .035, -Math.sin(angle) * length / 2,
          dialY + Math.cos(angle) * length / 2, z + .033);
        hand.rotation.z = angle;
      }
    }
    group.add(face);
  }
  round(group, m.copper, .03, .065, .50, 0, height + .20, 0, 8);
  if (o.brickBase) {
    // the belfry and spire stand on a square brick tower with a stone cornice; everything above moves up
    const b = o.brickBase;
    for (const child of group.children) child.position.y += b;
    const tower = new Mesh(new BoxGeometry(width * 1.12, b + 2, width * 1.12), m.brick);
    tower.position.y = b / 2 - 1;
    const uv = tower.geometry.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * width * 1.12, uv.getY(i) * (i >= 8 && i < 16 ? width * 1.12 : b + 2));
    group.add(tower);
    box(group, m.trim, width * 1.24, .32, width * 1.24, 0, b - .1, 0);
    box(group, m.stone, width * 1.16, .3, width * 1.16, 0, .4, 0);
  }
  if (o.weathervane) {
    box(group, m.copper, width * .34, .045, .06, 0, height + .38, 0);
    piece(group, prism([[0, -.12], [.25, 0], [0, .12]], .034), m.copper, width * .15, height + .38, -.017);
  }
  return group;
}

export function balustrade(width: number, height = .95, m = kitMaterials()): Group {
  const group = new Group();
  box(group, m.trim, width, .12, .28, 0, .06, 0);
  box(group, m.trim, width, .12, .3, 0, height - .06, 0);
  const count = Math.max(1, Math.floor(width / .35));
  for (let i = 0; i < count; i++) {
    const x = ((i + .5) / count - .5) * width;
    round(group, m.trim, .05, .094, height * .44, x, height * .7, 0, 8);
    round(group, m.trim, .094, .07, height * .44, x, height * .30, 0, 8);
  }
  return group;
}
