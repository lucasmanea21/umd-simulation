import * as THREE from 'three';
import type { Heightfield } from '../heightfield';
import type { Building, World } from '../world';
import { pip } from '../geo';
import { batchFacade, type FacadeShaderOptions } from '../kit/batches';
import { kitMaterials, masonryVolume } from '../kit';
import { arenaRoof, box, curtainWall, onWall, piece, prism, ringPoints, stadiumStands, wallEdges, type Detail } from '../kit/bespoke';
import { splitWings } from './facades';
import type { LandmarkMatch } from './match';

export interface VenueInfo {
  idx: number;
  kind: 'stadium-bowl' | 'arena-roof' | 'bespoke-facade';
  note: string;
  topY: number;
}

const notes = {
  'xfinity-center': 'Photo-matched: brick body with cream precast piers, grey louvered barrel roof, four-column canopied entrance and broad stair. Roof form, height and all dimensions are estimates.',
  'secu-stadium': 'Photo-matched bowl: aluminum bleachers and red chair sections, concrete cross-aisles, exposed upper-deck supports and glazed Tyser Tower suites. Dimensions and section boundaries are estimates on the mapped Capital One Field outline.',
};

function mainEntrance(edges: ReturnType<typeof wallEdges>, heading: THREE.Vector2) {
  const front = Math.max(...edges.map(edge => edge.a.dot(heading)));
  const outer = edges.filter(edge => (edge.a.dot(heading) + edge.b.dot(heading)) / 2 >= front - 15);
  const score = (edge: typeof edges[number]) => Math.min(edge.length, 32) * Math.max(0, edge.normal.dot(heading)) ** 4;
  return (outer.length ? outer : edges).reduce((a, b) => score(b) > score(a) ? b : a);
}

function xfinity(group: THREE.Group, b: Building, y: number, detail: Detail, hf: Heightfield) {
  // Photo-matched (Commons: "Comcast Center OUTSIDE.jpg", "Comcast Center at UMCP, main entrance"): red-brown brick body, tall
  // cream precast pylons with dark glass slots, stepped grey louvered roof volumes over the arena hall with a lighter curved
  // roof on top, a deep column-supported entrance canopy with a glass wall, and a broad white stair. All dimensions are estimates.
  const near = detail === 'near';
  const m = kitMaterials({ brickColor: '#9a5038' });
  const poly = b.polys[0];
  // The arena is dug into the hillside (the photos show the entrance plaza high above the low side): the body rises ~11 m above
  // the highest ground along its walls rather than from the lowest point, so it is not buried on the uphill side.
  let high = y; for (let i = 0; i < poly.outer.length; i += 2) high = Math.max(high, hf.heightAt(poly.outer[i], poly.outer[i + 1]));
  const eave = Math.max(Math.min(16, b.height * .6), high - y + 11);
  const ring = ringPoints(poly.outer);
  const body = new THREE.Mesh(masonryVolume(ring, eave), m.brick);
  body.position.y = y;
  group.add(body);
  const outer = wallEdges(poly.outer);
  const cream = 0xd8d0bf, metal = 0x8e979c, metalDark = 0x6d767c, glass = 0x2a3846;
  for (const edge of outer) {
    if (edge.length < 14) continue;
    const face = onWall(group, edge, y);
    const n = Math.max(2, Math.round(edge.length / (near ? 16 : 28)));
    for (let i = 0; i < n; i++) {
      const x = (i + .5) * edge.length / n - edge.length / 2;
      box(face, cream, 4.2, eave + 2.5, .8, x, (eave + 2.5) / 2, .4);                 // precast pylon
      box(face, glass, 1.1, eave * .78, .1, x, eave * .48, .85);                        // tall glass slot
      if (near) for (let k = 1; k < 6; k++) box(face, 0x9aa2a6, 1.15, .06, .12, x, eave * .09 + k * eave * .13, .9);
    }
    box(face, cream, edge.length, .7, .5, 0, eave - .35, .25);                          // coping band
    box(face, cream, edge.length, .45, .3, 0, eave * .38, .17);                         // stone string course
  }
  // arena hall: a louvered metal clerestory stepping back twice, then the curved roof
  const wing = splitWings(poly)[0];
  const edges = wallEdges(wing.ring);
  const width = Math.min(...edges.map(edge => edge.length));
  const depth = Math.max(...edges.map(edge => edge.length));
  const across = edges.find(edge => edge.length === width)!;
  const hall = new THREE.Group();
  hall.position.set(wing.cx, y + eave, wing.cz);
  hall.rotation.y = Math.atan2(across.normal.x, across.normal.y);
  group.add(hall);
  const tiers = [[0, 3.2, 4], [3.2, 2.6, 9]] as const;
  for (const [y0, h, inset] of tiers) {
    const w = width - 2 * inset, d = depth - 2 * inset;
    box(hall, metalDark, w, h, d, 0, y0 + h / 2, 0);
    const bands = near ? Math.round(h / .45) : 2;
    for (let k = 0; k < bands; k++) box(hall, metal, w + .2, h / bands * .45, d + .2, 0, y0 + (k + .7) * h / bands, 0);
  }
  const roofGroup = new THREE.Group(); roofGroup.position.y = 5.8; hall.add(roofGroup);
  arenaRoof(roofGroup, width - 18, depth - 18, Math.max(4, b.height - eave - 7), detail);
  // main entrance on the west front: canopy on four round columns, glass wall, broad stair
  const entry = mainEntrance(outer, new THREE.Vector2(-1, 0));
  // the entrance plaza: terrain in front of the entry wall (never below the body base)
  const mid = entry.a.clone().lerp(entry.b, .5);
  const plaza = Math.max(y, Math.min(y + eave - 6, hf.heightAt(mid.x + entry.normal.x * 10, mid.y + entry.normal.y * 10) - 2.4));
  const face = onWall(group, entry, plaza);
  const w = Math.min(entry.length * .83, 25), h = Math.min(9.4, eave * .69);
  curtainWall(face, w, h, 3, detail);
  box(face, cream, w + 3, 1.1, 7, 0, h + .55, 3.5);
  box(face, cream, w + 3.4, .3, 7.4, 0, h + 1.2, 3.6);
  for (let i = 0; i < 4; i++) {
    const x = (i / 3 - .5) * (w - 1.5);
    piece(face, new THREE.CylinderGeometry(.45, .55, h, near ? 16 : 6), cream, x, h / 2, 6.3);
    box(face, cream, 1.45, .26, 1.45, x, .13, 6.3);
  }
  const steps = near ? 16 : 4;
  for (let i = 0; i < steps; i++) { const hh = 2.6 * (i + 1) / steps, d = 14 - i * 11 / steps; box(face, 0xe8e6e0, w + 6, hh, d, 0, hh / 2 - .1, d / 2 + 6.8); }
}

function stadium(group: THREE.Group, field: number[], hf: Heightfield, detail: Detail) {
  const corners = ringPoints(field);
  const along = corners[2].clone().sub(corners[1]);
  const across = corners[0].clone().sub(corners[1]);
  const length = along.length(), width = across.length();
  const center = corners[0].clone().lerp(corners[2], .5);
  const u = along.normalize(), v = across.normalize();
  const fieldGroup = new THREE.Group();
  fieldGroup.position.set(center.x, 0, center.y);
  fieldGroup.rotation.y = Math.atan2(-u.y, u.x);
  group.add(fieldGroup);
  const world = (x: number, z: number) => center.clone().addScaledVector(u, x).addScaledVector(v, z);
  const terrain = (x: number, z: number) => {
    const p = world(x, z);
    return hf.heightAt(p.x, p.y);
  };
  const paint = (x: number, z: number, w: number, d: number, color: number, lift: number) => {
    // Sample the field in small patches so paint follows the existing terrain.
    const nx = Math.ceil(w / 4), nz = Math.ceil(d / 4);
    const geometry = new THREE.PlaneGeometry(w, d, nx, nz);
    geometry.rotateX(-Math.PI / 2);
    const vertices = geometry.getAttribute('position');
    for (let i = 0; i < vertices.count; i++) {
      vertices.setY(i, terrain(x + vertices.getX(i), z + vertices.getZ(i)) + lift);
    }
    geometry.computeVertexNormals();
    piece(fieldGroup, geometry, color, x, 0, z);
  };
  const bands = 12;
  for (let i = 0; i < bands; i++) {
    const band = length / bands, x = (i + .5) * band - length / 2;
    paint(x, 0, band, width, i === 0 || i === bands - 1 ? 0x892932 : i % 2 ? 0x4a7034 : 0x557c3b, .27);
    if (i > 0) paint(x - band / 2, 0, .14, width, 0xe6e5d7, .33);
  }
  for (const side of [-1, 1]) paint(0, side * (width / 2 - .18), length, .22, 0xe6e5d7, .33);

  const near = detail === 'near';
  const baseline = terrain(0, 0);
  const west = -length / 2 + 3, east = length / 2 + 4;
  const sections = 10;
  const sideline = (side: number, innerDepth: number, outerDepth: number, from = west, to = east) => {
    const inner: THREE.Vector2[] = [], outer: THREE.Vector2[] = [];
    for (let i = 0; i <= sections; i++) {
      const x = THREE.MathUtils.lerp(side < 0 ? to : from, side < 0 ? from : to, i / sections);
      inner.push(new THREE.Vector2(x, side * (width / 2 + innerDepth)));
      outer.push(new THREE.Vector2(x, side * (width / 2 + outerDepth)));
    }
    return [inner, outer] as const;
  };
  stadiumStands(fieldGroup, ...sideline(-1, 7, 37), baseline + 1.2,
    { rows: 32, rise: 13.8, concourse: .62, redSections: [3, 4, 5, 6] }, detail);
  stadiumStands(fieldGroup, ...sideline(1, 7, 39), baseline + 1.2,
    { rows: 34, rise: 14.4, concourse: .62, redSections: [2, 3, 4, 5, 6, 7] }, detail);
  const turn = (depth: number, radius: number) => Array.from({ length: 11 }, (_, i) => {
    const angle = Math.PI * i / 10;
    return new THREE.Vector2(west - radius * Math.sin(angle), -(width / 2 + depth) * Math.cos(angle));
  });
  stadiumStands(fieldGroup, turn(7, 11), turn(38, 49), baseline + 1.2,
    { rows: 30, rise: 13.5, concourse: .63, redSections: [2, 3, 6, 7] }, detail);
  stadiumStands(fieldGroup, ...sideline(-1, 35, 63, west + 9, east - 8), baseline + 17.2,
    { rows: 29, rise: 14, redSections: [], openBack: true }, detail);
  stadiumStands(fieldGroup, ...sideline(1, 41, 48, west + 12, east - 11), baseline + 15.6,
    { rows: 8, rise: 3.4, redSections: [2, 3, 4, 5, 6, 7] }, detail);

  // Tyser Tower has three long glazed suite galleries and a shallow projecting roof.
  const pressZ = width / 2 + 53;
  const pressWidth = length * .78;
  box(fieldGroup, 0xab5d43, pressWidth, 13.5, 11, 4, baseline + 15.6, pressZ);
  const face = new THREE.Group();
  face.position.set(4, baseline + 19, pressZ - 5.55);
  face.rotation.y = Math.PI;
  fieldGroup.add(face);
  curtainWall(face, pressWidth, 9.4, 3, detail);
  for (let i = 0; i < 4; i++) {
    box(fieldGroup, 0xcfcbc1, pressWidth + (i === 3 ? 2.6 : .9), i === 3 ? .6 : .26, i === 3 ? 14 : 1.8,
      4, baseline + 19 + i * 3.16, pressZ - (i === 3 ? .6 : 5.1));
  }
  if (near) for (const side of [-1, 1]) for (const x of [-length * .43, length * .44]) {
    const z = side * (width / 2 + 43);
    piece(fieldGroup, new THREE.CylinderGeometry(.19, .34, 25, 6), 0xa5a9a5, x, baseline + 21, z);
    box(fieldGroup, 0xa0a6a7, 5.2, 1.35, .6, x, baseline + 33.5, z);
  }
  // West end wall (photo: black ribbed metal, huge red M with a yellow outline). Dimensions and placement are estimates.
  const wallX = west - 51, wallW = 2 * (width / 2 + 16) * .92;
  box(fieldGroup, 0x4c5057, 1.6, 23, wallW, wallX, baseline + 11.5, 0);
  box(fieldGroup, 0x4c5057, 1.6, 6, wallW * .72, wallX, baseline + 24.8, 0);
  for (let k = 1; k < 6; k++) box(fieldGroup, 0x646971, 1.65, .18, wallW, wallX + .1, baseline + k * 3.7, 0);
  const logo = (color: number, grow: number, dz: number) => {
    const t = .83 + grow, hgt = 5.4 + grow * 2, ym = baseline + 24;
    for (const s2 of [-1, 1]) box(fieldGroup, color, .3, hgt, t, wallX - 1, ym, s2 * 2.8 + dz);
    for (const s2 of [-1, 1]) { const m = box(fieldGroup, color, .3, hgt * .78, t, wallX - 1, ym + hgt * .08, s2 * 1.38 + dz); m.rotation.x = s2 * .62; }
  };
  logo(0xf2c230, .26, 0); logo(0xd5282e, 0, 0);
  const gateY = terrain(wallX - 4, 0);
  const gateW = wallW * .64;
  box(fieldGroup, 0x6a685f, 4.5, .42, gateW + 1.3, wallX - 2.7, gateY + 3.4, 0);
  for (let i = 0; i <= 8; i++) {
    const z = (i / 8 - .5) * gateW;
    box(fieldGroup, 0xa76548, 3.5, 3.4, .72, wallX - 2.4, gateY + 1.7, z);
    if (i < 8) box(fieldGroup, 0x363936, .1, 2.65, gateW / 8 - .8, wallX - 1.06, gateY + 1.34, z + gateW / 16);
  }
  const boardX = length / 2 + 13, boardY = baseline + 12;
  box(fieldGroup, 0x801f29, 1.8, 7.4, 23, boardX, boardY, 0);
  box(fieldGroup, 0x18232e, .18, 5.7, 20.5, boardX - .96, boardY + .15, 0);
  for (const z of [-8, 8]) box(fieldGroup, 0x787874, 1.6, 9, 1.5, boardX, baseline + 4.5, z);
}

export function buildVenues(world: World, hf: Heightfield, matches: LandmarkMatch[], shader?: FacadeShaderOptions) {
  const models: { near: THREE.Group; far: THREE.Group; bounds: THREE.Box3 }[] = [];
  const infos: VenueInfo[] = [], skip = new Set<number>();
  const field = world.areas.find(area => area.id === 143300298)?.poly.outer;
  for (const m of matches) {
    const b = m.building, id = m.landmark.id as keyof typeof notes;
    if (!b || !m.primary || b.hidden || !Object.hasOwn(notes, id)) continue;
    if (id === 'secu-stadium' && (b.type !== 'stadium' || field?.length !== 8)) continue;
    const poly = b.polys[0];
    const y = hf.minUnder(poly.outer, (x, z) => pip(x, z, poly.outer) && !poly.holes.some(hole => pip(x, z, hole)));
    const build = (detail: Detail) => {
      const group = new THREE.Group();
      switch (id) {
        case 'xfinity-center': xfinity(group, b, y, detail, hf); break;
        case 'secu-stadium': stadium(group, field!, hf, detail); break;
      }
      const batch = batchFacade(group, false, undefined, shader && { ...shader, baseY: y });
      batch.name = `landmark:${id}:${b.id}:${detail}`;
      batch.userData.bid = b.idx;
      return batch;
    };
    const near = build('near'), far = build('far');
    const bounds = new THREE.Box3().setFromObject(near).expandByObject(far);
    const kind = id === 'secu-stadium' ? 'stadium-bowl' : id === 'xfinity-center' ? 'arena-roof' : 'bespoke-facade';
    infos.push({ idx: b.idx, kind, note: notes[id], topY: bounds.max.y });
    models.push({ near, far, bounds });
    skip.add(b.idx);
  }
  return { models, infos, skip };
}
