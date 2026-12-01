import * as THREE from 'three';
import type { Heightfield } from '../heightfield';
import type { Building, World } from '../world';
import { pip } from '../geo';
import { batchFacade } from '../kit/batches';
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
  'hornbake-library': 'Raised plaza entrance with broad stairs, fins and recessed glazing. All facade dimensions and colours are estimates.',
  'clarice-smith-performing-arts-center': 'Masonry performance blocks and a glazed Grand Pavilion entrance. All roof forms, facade dimensions and colours are estimates.',
  'brendan-iribe-center': 'Procedural glass and metal cladding follows the OSM building parts and curved outline. Model heights from mapped levels, pane dimensions and rooftop garden layout are estimates.',
  'xfinity-center': 'Low barrel roof over the arena hall with a glazed main entrance. The roof form, height and facade dimensions are estimates.',
  'secu-stadium': 'Stepped horseshoe stands, press box and scoreboard are schematic. All their dimensions and placements are estimates. The field follows the mapped Capital One Field outline.',
};

function mainEntrance(edges: ReturnType<typeof wallEdges>, heading: THREE.Vector2) {
  const score = (edge: typeof edges[number]) => Math.min(edge.length, 32) * Math.max(0, edge.normal.dot(heading)) ** 4;
  return edges.reduce((a, b) => score(b) > score(a) ? b : a);
}

function hornbake(group: THREE.Group, b: Building, y: number, detail: Detail) {
  const poly = b.polys[0], h = b.height;
  prism(group, poly, y, y + h, 0xaaa18f);
  const edges = wallEdges(poly.outer);
  const entry = mainEntrance(edges, new THREE.Vector2(0, 1));
  for (const edge of edges) {
    if (edge.length < 6) continue;
    const face = onWall(group, edge, y);
    const count = detail === 'near' ? Math.round(edge.length / 2.5) : Math.round(edge.length / 6);
    const bay = edge.length / count;
    for (let i = 0; i < count; i++) {
      const x = (i + .5) * bay - edge.length / 2;
      box(face, 0x46525a, bay * .62, h * .22, .09, x, h * .64, .06);
      box(face, 0xbeb5a5, bay * .13, h * .6, .35, x - bay * .43, h * .56, .19);
    }
    box(face, 0xc3b9a6, edge.length, .48, .42, 0, h - .24, .12);
  }
  const face = onWall(group, entry, y);
  const width = Math.min(entry.length * .78, 20);
  curtainWall(face, width, 3.9, 1, detail);
  box(face, 0xbfb5a0, width + 1.2, .5, 3.3, 0, 4.12, 1.5);
  const steps = detail === 'near' ? 8 : 3;
  for (let i = 0; i < steps; i++) {
    const height = 1.4 * (i + 1) / steps, depth = 4.6 - i * 3.6 / steps;
    box(face, 0xaaa295, width + 1.4, height, depth, 0, height / 2, depth / 2);
  }
}

function clarice(group: THREE.Group, b: Building, y: number, detail: Detail) {
  for (const poly of b.polys) {
    const h = b.height;
    prism(group, poly, y, y + h * .72, 0x9a5945);
    for (const [i, wing] of splitWings(poly).slice(0, 4).entries()) {
      const ring = wing.ring.map((v, k) => v + (k % 2 ? wing.cz : wing.cx));
      const top = y + h * (1.05 - i * .06);
      prism(group, { outer: ring, holes: [] }, y + h * .69, top, 0x976956);
    }
    const edges = wallEdges(poly.outer);
    const entry = mainEntrance(edges, new THREE.Vector2(.7, 1).normalize());
    const face = onWall(group, entry, y);
    const width = Math.min(entry.length * .84, 26);
    box(face, 0x705952, width + 1.4, h * .94, 2.7, 0, h * .47, 1);
    const glazing = new THREE.Group();
    glazing.position.z = 2.36;
    face.add(glazing);
    curtainWall(glazing, width, h * .89, 3, detail);
    box(face, 0xb5a28c, width + 2.2, .48, 4.4, 0, h * .94, 1.7);
  }
}

function iribe(group: THREE.Group, b: Building, y: number, detail: Detail) {
  const bottom = b.minHeight ?? 0;
  const h = Math.max(.5, b.height - bottom);
  for (const poly of b.polys) {
    prism(group, poly, y + bottom, y + bottom + h, 0x7d8b8d);
    for (const edge of wallEdges(poly.outer)) {
      const face = onWall(group, edge, y + bottom);
      const floors = Math.max(1, Math.round(h / 3.5));
      curtainWall(face, edge.length, h - .12, floors, detail);
    }
    if (b.height >= 20) {
      const wing = splitWings(poly)[0];
      const ring = wing.ring.map((v, i) => v * .74 + (i % 2 ? wing.cz : wing.cx));
      prism(group, { outer: ring, holes: [] }, y + b.height - .05, y + b.height + .14, 0x65774c);
    }
  }
}

function xfinity(group: THREE.Group, b: Building, y: number, detail: Detail) {
  const poly = b.polys[0], eave = b.height * .64;
  prism(group, poly, y, y + eave, 0xa1846d);
  const wing = splitWings(poly)[0];
  const edges = wallEdges(wing.ring);
  const width = Math.min(...edges.map(edge => edge.length));
  const depth = Math.max(...edges.map(edge => edge.length));
  const across = edges.find(edge => edge.length === width)!;
  const hall = new THREE.Group();
  hall.position.set(wing.cx, y + eave, wing.cz);
  hall.rotation.y = Math.atan2(across.normal.x, across.normal.y);
  group.add(hall);
  arenaRoof(hall, width, depth, b.height - eave - .18, detail);
  const entry = mainEntrance(wallEdges(poly.outer), new THREE.Vector2(0, 1));
  const entryFace = onWall(group, entry, y);
  const entryWidth = Math.min(entry.length * .85, 30);
  curtainWall(entryFace, entryWidth, eave * .79, 3, detail);
  box(entryFace, 0xc2b7a9, entryWidth + 1.5, .65, 3.2, 0, eave * .8, 1.4);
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

  const inner: THREE.Vector2[] = [], outer: THREE.Vector2[] = [];
  const near = detail === 'near';
  const sections = near ? 12 : 4;
  const baseline = terrain(0, 0);
  const west = -length / 2 + 11, east = length / 2 + 3;
  for (let i = 0; i <= sections; i++) {
    const x = THREE.MathUtils.lerp(east, west, i / sections);
    inner.push(new THREE.Vector2(x, -width / 2 - 7));
    outer.push(new THREE.Vector2(x, -width / 2 - 40));
  }
  for (let i = 1; i < sections; i++) {
    const angle = Math.PI * i / sections;
    inner.push(new THREE.Vector2(west - 24 * Math.sin(angle), -(width / 2 + 7) * Math.cos(angle)));
    outer.push(new THREE.Vector2(west - 60 * Math.sin(angle), -(width / 2 + 40) * Math.cos(angle)));
  }
  for (let i = 0; i <= sections; i++) {
    const x = THREE.MathUtils.lerp(west, east, i / sections);
    inner.push(new THREE.Vector2(x, width / 2 + 7));
    outer.push(new THREE.Vector2(x, width / 2 + 40));
  }
  stadiumStands(fieldGroup, inner, outer, baseline + 1.2, 18, detail);
  for (const side of [-1, 1]) {
    const a = [], b = [];
    for (let i = 0; i <= sections; i++) {
      const x = THREE.MathUtils.lerp(east, west, (side < 0 ? i : sections - i) / sections);
      a.push(new THREE.Vector2(x, side * (width / 2 + 42)));
      b.push(new THREE.Vector2(x, side * (width / 2 + (side < 0 ? 70 : 71))));
    }
    stadiumStands(fieldGroup, a, b, baseline + 20, side < 0 ? 10 : 7, detail);
  }
  const pressZ = width / 2 + 66, pressY = baseline + 30;
  box(fieldGroup, 0xc4b9a6, 62, 5, 9, 5, pressY, pressZ);
  for (const x of [-21, -4, 14, 31]) {
    box(fieldGroup, 0xa39e92, 1.65, 5, 5, x, pressY - 5, pressZ);
  }
  const face = new THREE.Group();
  face.position.set(5, pressY - 1.8, pressZ - 4.5);
  face.rotation.y = Math.PI;
  fieldGroup.add(face);
  curtainWall(face, 58, 3.5, 1, detail);
  box(fieldGroup, 0x777a76, 64, .55, 10, 5, pressY + 2.65, pressZ);
  const boardX = length / 2 + 13, boardY = baseline + 12;
  box(fieldGroup, 0x801f29, 1.8, 7.4, 23, boardX, boardY, 0);
  box(fieldGroup, 0x18232e, .18, 5.7, 20.5, boardX - .96, boardY + .15, 0);
  for (const z of [-8, 8]) box(fieldGroup, 0x787874, 1.6, 9, 1.5, boardX, baseline + 4.5, z);
}

export function buildVenues(world: World, hf: Heightfield, matches: LandmarkMatch[]) {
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
        case 'hornbake-library': hornbake(group, b, y, detail); break;
        case 'clarice-smith-performing-arts-center': clarice(group, b, y, detail); break;
        case 'brendan-iribe-center': iribe(group, b, y, detail); break;
        case 'xfinity-center': xfinity(group, b, y, detail); break;
        case 'secu-stadium': stadium(group, field!, hf, detail); break;
      }
      const batch = batchFacade(group, false);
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
