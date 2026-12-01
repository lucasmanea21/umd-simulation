import * as THREE from 'three';
import type { Heightfield } from '../heightfield';
import { batchFacade } from '../kit/batches';
import { box, piece, ringPoints } from '../kit/bespoke';
import type { Quality } from '../perf/quality';
import type { LandmarkMatch } from './match';

function testudo(detailed: boolean) {
  const group = new THREE.Group();
  const bronze = 0x645039, shell = 0x53432f;
  box(group, 0x8e8d86, 2.16, .15, 1.43, 0, .075, 0);
  box(group, 0xa39f92, 1.99, .70, 1.25, 0, .45, 0);
  box(group, 0xbbb5a3, 2.04, .1, 1.29, 0, .85, 0);
  box(group, bronze, .023, .26, .53, 1.005, .51, 0);
  const ball = (color: number, x: number, y: number, z: number, w: number, h: number, d: number, angle = 0) => {
    const mesh = piece(group, new THREE.SphereGeometry(1, detailed ? 12 : 7, detailed ? 8 : 5), color, x, y, z);
    mesh.scale.set(w, h, d);
    mesh.rotation.z = angle;
  };
  ball(0x736047, -.13, 1.03, 0, .73, .15, .48);
  const dome = piece(group, new THREE.SphereGeometry(1, detailed ? 18 : 10, detailed ? 9 : 5, 0, Math.PI * 2, 0, Math.PI / 2), shell, -.13, 1.06, 0);
  dome.scale.set(.73, .42, .50);
  ball(bronze, .53, 1.1, 0, .31, .12, .14, .29);
  ball(bronze, .78, 1.20, 0, .23, .135, .166, -.11);
  ball(0xaa8550, .938, 1.18, 0, .074, .059, .1);
  ball(bronze, -.79, .98, 0, .23, .045, .059, .25);
  for (const side of [-1, 1]) {
    ball(bronze, .34, 1.00, side * .36, .18, .091, .215);
    ball(bronze, .44, .943, side * .51, .16, .054, .115);
    ball(bronze, -.55, .996, side * .35, .18, .087, .19);
    ball(bronze, -.64, .942, side * .46, .14, .051, .10);
    if (detailed) ball(0x241e17, .83, 1.231, side * .145, .025, .02, .014);
  }
  if (detailed) {
    // Angular seams follow the shell, with smaller central scutes and broader flank plates.
    const scute = (longitude: number, latitude: number, a: number, b: number) => {
      const reading = (lon: number, lat: number) => new THREE.Vector3(
        -.13 + .734 * Math.cos(lat) * Math.cos(lon), 1.06 + .424 * Math.sin(lat), .504 * Math.cos(lat) * Math.sin(lon));
      const points = Array.from({ length: 7 }, (_, i) => {
        const t = i * Math.PI / 3;
        return reading(longitude + Math.cos(t) * a, latitude + Math.sin(t) * b);
      });
      const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0), 12, .009, 3, false);
      piece(group, tube, 0x786045);
    };
    for (let i = 0; i < 8; i++) scute(i * Math.PI / 4, .45, .34, .27);
    for (let i = 0; i < 4; i++) scute((i + .5) * Math.PI / 2, 1.00, .68, .28);
  }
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
      label = 'Testudo statue: stylised placeholder for the bronze terrapin. All model dimensions are estimates.';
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
