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
  'xfinity-center': 'Photo-matched: brick body with cream precast piers, grey louvered barrel roof, four-column canopied entrance and broad stair. Roof form, height and all dimensions are estimates.',
  'secu-stadium': 'Photo-matched details: red seat decks, black west end wall with the red M, brick home-side tower. Stepped horseshoe stands, press box and scoreboard are schematic. All their dimensions and placements are estimates. The field follows the mapped Capital One Field outline.',
};

function mainEntrance(edges: ReturnType<typeof wallEdges>, heading: THREE.Vector2) {
  const score = (edge: typeof edges[number]) => Math.min(edge.length, 32) * Math.max(0, edge.normal.dot(heading)) ** 4;
  return edges.reduce((a, b) => score(b) > score(a) ? b : a);
}

function xfinity(group: THREE.Group, b: Building, y: number, detail: Detail) {
  // Photo-matched (Commons: Comcast Center photos): red-brown brick body, cream precast piers with dark glass slots, grey louvered barrel roof,
  // a 4-column canopied entrance and a broad white stair. All dimensions are estimates.
  const poly = b.polys[0], eave = b.height * .64;
  prism(group, poly, y, y + eave, 0xa85c45);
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
  const outer = wallEdges(poly.outer);
  for (const edge of outer) { // cream precast piers with dark glass slots along every long wall
    if (edge.length < 14) continue;
    const face = onWall(group, edge, y);
    const n = Math.max(2, Math.round(edge.length / (detail === 'near' ? 9 : 18)));
    for (let i = 0; i < n; i++) {
      const x = (i + .5) * edge.length / n - edge.length / 2;
      box(face, 0xd4cdbd, 3.2, eave * .94, .5, x, eave * .47, .26);
      if (detail === 'near') box(face, 0x243040, .9, eave * .7, .12, x, eave * .5, .55);
    }
    box(face, 0xd4cdbd, edge.length, .7, .6, 0, eave - .35, .3);
    box(face, 0x59636a, edge.length, .9, .4, 0, eave + .45, .1);
  }
  const entry = mainEntrance(outer, new THREE.Vector2(0, 1));
  const face = onWall(group, entry, y);
  const w = Math.min(entry.length * .6, 22), h = eave * .82;
  curtainWall(face, w, h * .86, 3, detail);
  box(face, 0xd4cdbd, w + 2, .9, 4.4, 0, h, 2.2);
  for (let i = 0; i < 4; i++) { const x = (i / 3 - .5) * (w - 1.2); piece(face, new THREE.CylinderGeometry(.5, .55, h - .4, detail === 'near' ? 14 : 6), 0xd9d2c2, x, (h - .4) / 2, 3.6); }
  const steps = detail === 'near' ? 14 : 4;
  for (let i = 0; i < steps; i++) { const hh = 2.6 * (i + 1) / steps, d = 12 - i * 10 / steps; box(face, 0xe6e4de, w + 2.4, hh, d, 0, hh / 2, d / 2 + 1.2); }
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
  box(fieldGroup, 0xb5553b, 62, 5, 9, 5, pressY, pressZ);
  for (let i = 0; i < 9; i++) box(fieldGroup, 0xe8e6e0, 2.2, 5.2, 9.2, -21 + i * 8, pressY, pressZ);
  for (const x of [-21, -4, 14, 31]) {
    box(fieldGroup, 0xa39e92, 1.65, 5, 5, x, pressY - 5, pressZ);
  }
  const face = new THREE.Group();
  face.position.set(5, pressY - 1.8, pressZ - 4.5);
  face.rotation.y = Math.PI;
  fieldGroup.add(face);
  curtainWall(face, 58, 3.5, 1, detail);
  box(fieldGroup, 0x777a76, 64, .55, 10, 5, pressY + 2.65, pressZ);
  // West end wall (photo: black ribbed metal, huge red M with a yellow outline). Dimensions and placement are estimates.
  const wallX = west - 62, wallW = 2 * (width / 2 + 40) * .92;
  box(fieldGroup, 0x1f2022, 1.6, 34, wallW, wallX, baseline + 17, 0);
  box(fieldGroup, 0x1f2022, 1.6, 6, wallW * .72, wallX, baseline + 37, 0);
  const logo = (color: number, grow: number, dz: number) => {
    const t = 1.8 + grow, hgt = 15 + grow * 2, ym = baseline + 19;
    for (const s2 of [-1, 1]) box(fieldGroup, color, .3, hgt, t, wallX - 1, ym, s2 * 7 + dz);
    for (const s2 of [-1, 1]) { const m = box(fieldGroup, color, .3, hgt * .78, t, wallX - 1, ym + hgt * .08, s2 * 3.4 + dz); m.rotation.x = s2 * .62; }
  };
  logo(0xf2c230, .9, 0); logo(0xd5282e, 0, 0);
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
