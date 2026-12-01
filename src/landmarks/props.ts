import * as THREE from 'three';
import type { Heightfield } from '../heightfield';
import { batchFacade } from '../kit/batches';
import { box, piece, ringPoints } from '../kit/bespoke';
import type { Quality } from '../perf/quality';
import type { LandmarkMatch } from './match';

/** Hash-free deterministic scute layout on the carapace: u along the shell (-1 tail .. +1 head), v across (-1..1). */
function scuteOf(u: number, v: number) {
  const av = Math.abs(v);
  if (av < 0.3) { const k = Math.min(4, Math.floor((u + 1) * 2.5)); return { id: k, edge: Math.min(Math.abs(((u + 1) * 2.5) % 1), 1 - (((u + 1) * 2.5) % 1)) / 2.5, ring: av }; }
  if (av < 0.72) { const f = (u + 1) * 2 + 0.25 * Math.sign(v), k = Math.floor(f); return { id: 10 + k, edge: Math.min(f - k, 1 - (f - k)) / 2, ring: Math.hypot((f - k - 0.5) * 0.5, (av - 0.51) * 1.2) }; }
  const f = (u + 1) * 5.5, k = Math.floor(f); return { id: 30 + k, edge: Math.min(f - k, 1 - (f - k)) / 5.5, ring: Math.abs(f - k - 0.5) };
}

/** Bronze terrapin (Testudo) on a stepped sandstone-coloured plinth. Shapes follow the Commons photos; dimensions are estimates. */
function testudo(detailed: boolean) {
  const group = new THREE.Group();
  const sand = 0xb7a98a, bronze = 0x6a5035, dark = 0x3e2f20, copper = 0x9a6b3f, patina = 0x4d5a45;
  // plinth: base, shaft, cap and a small bronze plaque on the front
  box(group, 0xa89b7d, 2.16, .35, 1.43, 0, .175, 0);
  box(group, sand, 1.78, .78, 1.12, 0, .74, 0);
  box(group, 0xc3b698, 1.98, .14, 1.28, 0, 1.2, 0);
  box(group, dark, .03, .24, .5, 1.12, .64, 0);
  const top = 1.27;
  // carapace: half ellipsoid with per-vertex bronze tone per scute and a flared scalloped rim
  const A = .74, C = .52, H = .36, ws = detailed ? 44 : 14, hs = detailed ? 16 : 5;
  const dome = new THREE.SphereGeometry(1, ws, hs, 0, Math.PI * 2, 0, Math.PI / 2);
  dome.scale(A, H, C);
  const pos = dome.getAttribute('position'), col = new Float32Array(pos.count * 3), tint = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const sc = scuteOf(x / A, z / C), seam = sc.edge < 0.018 || (Math.abs(Math.abs(z / C) - 0.3) < .02 && y > .02) || (Math.abs(Math.abs(z / C) - 0.72) < .02 && y > .02);
    const n = Math.sin(sc.id * 12.9898) * 43758.5453, tone = 0.85 + (n - Math.floor(n)) * 0.3, rings = detailed ? 0.93 + 0.07 * Math.sin(sc.ring * 38) : 1;
    tint.setHex(seam ? 0x2d2216 : (sc.id + (y > .3 ? 1 : 0)) % 7 === 0 ? patina : bronze).multiplyScalar(seam ? 1 : tone * rings * (0.8 + 0.5 * (y / H)));
    if (!seam && y / H > .82) tint.lerp(new THREE.Color(copper), .35);
    col.set([tint.r, tint.g, tint.b], i * 3);
  }
  dome.setAttribute('color', new THREE.BufferAttribute(col, 3));
  dome.computeVertexNormals();
  const shell = piece(group, dome, 0xffffff, -.1, top, 0);
  shell.rotation.y = 0;
  const rim = piece(group, new THREE.TorusGeometry(1, .05, 6, detailed ? 40 : 12).rotateX(Math.PI / 2).scale(A * 1.02, 1, C * 1.02), bronze, -.1, top + .02, 0);
  rim.scale.set(A * 1.02, 1, C * 1.02);
  const ball = (color: number, x: number, y: number, z: number, w: number, h: number, d: number, rz = 0, ry = 0) => {
    const mesh = piece(group, new THREE.SphereGeometry(1, detailed ? 14 : 7, detailed ? 10 : 5), color, x, top + y, z);
    mesh.scale.set(w, h, d); mesh.rotation.z = rz; mesh.rotation.y = ry; return mesh;
  };
  // plastron skirt under the shell
  ball(dark, -.1, .02, 0, A * .96, .05, C * .96);
  // neck: a thick wrinkled tube rising forward, then the head pitched up ~30 degrees with a blunt hooked beak
  const neck = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(.52, .1, 0), new THREE.Vector3(.68, .17, 0), new THREE.Vector3(.82, .27, 0)]), detailed ? 8 : 3, .105, detailed ? 10 : 5, false);
  piece(group, neck, bronze, 0, top, 0);
  ball(bronze, .97, .33, 0, .2, .105, .115, .5);
  ball(copper, 1.1, .39, 0, .06, .05, .07, .5);
  ball(dark, 1.0, .29, 0, .17, .02, .09, .5); // mouth line
  for (const s of [-1, 1]) { ball(0x15110d, 1.0, .385, s * .098, .028, .028, .02); ball(copper, 1.0, .40, s * .09, .04, .016, .03); }
  // legs: splayed scaled forelegs with claws, tucked hind legs, short tail
  for (const s of [-1, 1]) {
    ball(bronze, .38, .09, s * .43, .13, .1, .14, 0, s * .5);
    ball(bronze, .48, .035, s * .56, .17, .045, .12, 0, s * .6);
    for (let c = -1; c <= 1; c++) ball(dark, .64, .03, s * (.6 + c * .035), .035, .02, .014, 0, s * .6);
    ball(bronze, -.5, .08, s * .36, .15, .09, .14);
    ball(bronze, -.6, .035, s * .46, .14, .04, .1, 0, -s * .3);
  }
  const tail = piece(group, new THREE.ConeGeometry(.06, .32, 6), bronze, -.98, top + .09, 0); tail.rotation.z = Math.PI / 2 + .25;
  return group;
}

function fountain(ring: number[], hf: Heightfield, detailed: boolean) {
  const corners = ringPoints(ring);
  const center = corners[0].clone().lerp(corners[2], .5);
  const long = corners[1].distanceTo(corners[2]) > corners[0].distanceTo(corners[1]);
  const axis = (long ? corners[2].clone().sub(corners[1]) : corners[1].clone().sub(corners[0]));
  const length = axis.length(), width = long ? corners[0].distanceTo(corners[1]) : corners[1].distanceTo(corners[2]);
  axis.normalize();
  const sample = (x: number) => hf.heightAt(center.x + axis.x * x, center.y + axis.y * x);
  const group = new THREE.Group();
  group.position.set(center.x, 0, center.y);
  group.rotation.y = Math.atan2(-axis.y, axis.x);
  const stone = 0xb9afa0;
  let previous: number | undefined;
  for (let i = 0; i < 5; i++) {
    const size = length / 5, x = (i - 2) * size;
    const top = Math.max(sample(x - size / 2), sample(x), sample(x + size / 2)) + .29;
    const base = Math.min(sample(x - size / 2), sample(x + size / 2), sample(x)) - .08;
    box(group, 0x568b9b, size, .12, width, x, top - .19, 0);
    for (const sign of [-1, 1]) {
      box(group, stone, size, top - base, .24, x, (top + base) / 2, sign * width / 2);
      if (detailed) box(group, 0xd0c3ad, size, .08, .35, x, top + .02, sign * width / 2);
    }
    const edge = x - size / 2;
    const wallTop = Math.max(previous ?? top, top);
    const wallBase = Math.min(previous ?? base, base);
    box(group, stone, .24, wallTop - wallBase, width, edge, (wallTop + wallBase) / 2, 0);
    if (detailed && previous !== undefined) {
      const drop = Math.abs(previous - top) + .11;
      box(group, 0x8dbbc2, .28, drop, width * .74, edge, wallTop - drop / 2 + .01, 0);
    }
    if (i === 4) box(group, stone, .24, top - base, width, x + size / 2, (top + base) / 2, 0);
    previous = top;
  }
  return { group, x: center.x, z: center.y };
}

export function buildProps(hf: Heightfield, matches: LandmarkMatch[], quality: Quality) {
  const root = new THREE.Group(); root.name = 'landmark-props';
  const pickables: THREE.Object3D[] = [], placed: { id: string; x: number; z: number; label: string }[] = [];
  for (const m of matches) {
    let group: THREE.Group, x: number, z: number, label: string;
    if (m.landmark.id === 'testudo-mckeldin' && m.point) {
      ({ x, z } = m.point);
      group = testudo(quality.name !== 'low');
      group.position.set(x, hf.heightAt(x, z), z);
      label = 'Testudo statue: photo-matched bronze terrapin (domed shell with scute pattern, raised head, splayed forelegs) on a stepped plinth. All model dimensions are estimates.';
    } else if (m.landmark.id === 'odk-fountain' && m.area?.poly.outer.length === 8) {
      ({ group, x, z } = fountain(m.area.poly.outer, hf, quality.name !== 'low'));
      label = 'Five-tier fountain along the OSM water outline. Rim, tier spacing and spillway dimensions are estimates.';
    } else continue;
    const batch = batchFacade(group, false);
    batch.name = 'prop:' + m.landmark.id;
    batch.userData.prop = { match: m, label };
    root.add(batch); pickables.push(batch); placed.push({ id: m.landmark.id, x, z, label });
  }
  return { root, pickables, placed };
}
