import * as THREE from 'three';
import type { Heightfield } from '../heightfield';
import { batchFacade } from '../kit/batches';
import { box, piece, ringPoints } from '../kit/bespoke';
import type { Quality } from '../perf/quality';
import type { LandmarkMatch } from './match';

/** Mock engraving made from stroke geometry so the statue needs no image asset. */
function testudoInscription(group: THREE.Group, x: number, y: number) {
  const t = [[0, 1, 1, 1], [.5, 1, .5, 0]];
  const glyphs = [
    t,
    [[1, 1, 0, 1], [0, 1, 0, 0], [0, .5, .8, .5], [0, 0, 1, 0]],
    [[1, 1, .1, 1], [.1, 1, 0, .55], [0, .55, .9, .45], [.9, .45, 1, 0], [1, 0, 0, 0]],
    t,
    [[0, 1, 0, .11], [0, .11, .18, 0], [.18, 0, .82, 0], [.82, 0, 1, .11], [1, .11, 1, 1]],
    [[0, 0, 0, 1], [0, 1, .7, 1], [.7, 1, 1, .74], [1, .74, 1, .26], [1, .26, .7, 0], [.7, 0, 0, 0]],
    [[.15, 1, .85, 1], [.85, 1, 1, .8], [1, .8, 1, .2], [1, .2, .85, 0], [.85, 0, .15, 0], [.15, 0, 0, .2], [0, .2, 0, .8], [0, .8, .15, 1]],
  ];
  glyphs.forEach((glyph, i) => {
    const left = (i - 3) * .116 - .036;
    for (const [u, v, U, V] of glyph) {
      const dz = (U - u) * .072, dy = (V - v) * .096;
      const stroke = box(group, 0x554b3d, .008, Math.hypot(dy, dz) + .007, .011, x, y + (v + V) * .048, -left - (u + U) * .036);
      stroke.rotation.x = -Math.atan2(dz, dy);
    }
  });
}

/** Anatomical forms and scute relief use the bronze casts as reference. Dimensions are estimated. */
function testudo(detailed: boolean) {
  const pedestal = new THREE.Group(), group = new THREE.Group();
  const bronze = 0x55544b, skin = 0x425955, shadow = 0x393c35, polished = 0x9a7751;
  // Rusticated footing, recessed joints, tall dressed stone courses and a projecting bevelled cap.
  const stone = [
    [2.35, .11, 1.66, 0x77736a], [2.19, .16, 1.54, 0x8f8a7c],
    [2.06, .13, 1.44, 0x817a6c], [1.89, .17, 1.20, 0x918575],
    [1.80, .56, 1.12, 0xaaa090], [1.91, .07, 1.22, 0x888178],
    [2.03, .11, 1.31, 0xb7ae9d], [1.98, .075, 1.26, 0xbfb5a4],
  ];
  let top = 0;
  for (const [w, h, d, color] of stone) {
    if (detailed) {
      const bevel = .013, x = w / 2 - bevel, z = d / 2 - bevel;
      const outline = new THREE.Shape([new THREE.Vector2(-x, -z), new THREE.Vector2(x, -z),
        new THREE.Vector2(x, z), new THREE.Vector2(-x, z)]);
      const geometry = new THREE.ExtrudeGeometry(outline, { depth: h - 2 * bevel, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1 });
      piece(pedestal, geometry.rotateX(-Math.PI / 2), color, 0, top + bevel, 0);
    } else box(pedestal, color, w, h, d, 0, top + h / 2, 0);
    top += h;
  }
  for (const z of [-.3, .3]) box(pedestal, 0x6f6655, .008, .43, .012, .902, .82, z);
  box(pedestal, 0x3f3931, .008, .25, .46, .905, .82, 0);
  box(pedestal, 0xb5ab9b, .014, .128, .91, 1.022, top - .124, 0);
  if (detailed) testudoInscription(pedestal, 1.033, top - .175);
  // Flattened rear, high central scutes, and a swept-down front over the neck.
  const A = .80, C = .55, H = .45, shellX = -.18, shellY = top + .13;
  const dome = new THREE.SphereGeometry(1, detailed ? 84 : 20, detailed ? 30 : 8, 0, Math.PI * 2, 0, Math.PI / 2);
  const pos = dome.getAttribute('position'), colors: number[] = [], tint = new THREE.Color();
  const patina = new THREE.Color(0x577672);
  const centers = [
    ...[-.82, -.47, -.09, .30, .68].map(x => [x, 0]),
    ...[-1, 1].flatMap(side => [-.66, -.27, .15, .57].map(x => [x, side * .49])),
    ...Array.from({ length: 16 }, (_, i) => [Math.cos(i * Math.PI / 8) * .96, Math.sin(i * Math.PI / 8) * .96]),
  ];
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i), h = pos.getY(i), v = pos.getZ(i);
    let inner = Infinity, outer = Infinity, cell = 0;
    centers.forEach(([x, z], k) => {
      const d = (x - u) ** 2 + (z - v) ** 2 * .62;
      if (d < inner) { outer = inner; inner = d; cell = k; }
      else if (d < outer) outer = d;
    });
    const seam = 1 - THREE.MathUtils.smoothstep(outer - inner, 0, .048);
    const rings = .5 + .5 * Math.cos(Math.sqrt(inner) * 56);
    pos.setXYZ(i, A * u, H * h * (1 - u * .20) - seam * .009, C * v * (1 + u * .06));
    tint.setHex(bronze).lerp(patina, Math.min(.9, .18 + seam * .46 + rings * .12 + (1 - h) * .24));
    tint.multiplyScalar(.72 + .27 * h + .09 * Math.sin(cell * 1.6) + .33 * rings + .15 * seam);
    colors.push(tint.r, tint.g, tint.b);
  }
  dome.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  dome.computeVertexNormals();
  piece(group, dome, 0xffffff, shellX, shellY, 0);
  piece(group, new THREE.TorusGeometry(1, .035, 6, detailed ? 44 : 18)
    .rotateX(Math.PI / 2).scale(A, .83, C), shadow, shellX, shellY, 0);
  const form = (color: number, x: number, y: number, z: number, w: number, h: number, d: number, pitch = 0, yaw = 0) => {
    const mesh = piece(group, new THREE.SphereGeometry(1, detailed ? 18 : 9, detailed ? 10 : 5), color, x, top + y, z);
    mesh.scale.set(w, h, d);
    mesh.rotation.set(0, yaw, pitch);
  };
  form(shadow, shellX, .103, 0, A * .96, .095, C * .95);
  form(skin, .52, .23, 0, .32, .135, .14, .62);
  form(0x75624b, .718, .377, 0, .244, .119, .127, .64);
  form(polished, .842, .467, 0, .11, .081, .112, .58);
  form(0x857052, .743, .326, 0, .186, .056, .112, .62);
  if (detailed) for (let i = 0; i < 6; i++) {
    const groove = piece(group, new THREE.TorusGeometry(.125 - i * .003, .005, 4, 17)
      .rotateY(Math.PI / 2).rotateZ(.62), i % 2 ? 0x546a61 : 0x4a5c51, .49 + .031 * i, top + .213 + .021 * i, 0);
    groove.scale.z = 1.1;
  }
  for (const side of [-1, 1]) {
    form(shadow, .797, .425, side * .113, .047, .041, .019, .55);
    form(0x2a231b, .806, .429, side * .127, .023, .023, .011, .55);
    form(polished, .791, .454, side * .105, .056, .021, .029, .55);
    form(skin, .31, .118, side * .40, .18, .121, .135, 0, side * -.4);
    form(skin, .38, .075, side * .51, .173, .072, .113, -.27, side * -.46);
    form(bronze, -.63, .073, side * .33, .21, .071, .12, -.13, side * .52);
    if (detailed) for (let toe = 0; toe < 4; toe++) {
      form(polished, .53 - toe * .041, .025, side * (.49 + toe * .043), .067, .022, .018, -.16, side * -.4);
    }
  }
  form(shadow, -.91, .045, 0, .16, .042, .059, .2);
  const statuary = batchFacade(group, false);
  const material = new THREE.MeshPhongMaterial({ vertexColors: true, specular: 0x72654e, shininess: 23 });
  for (const mesh of statuary.children as THREE.Mesh[]) mesh.material = material;
  const model = batchFacade(pedestal, false);
  model.add(statuary);
  return model;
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
      label = 'Testudo statue: photo-matched bronze terrapin (domed shell with scute pattern, raised head, splayed forelegs) on an inscribed, stepped stone pedestal. All model dimensions are estimates.';
    } else if (m.landmark.id === 'odk-fountain' && m.area?.poly.outer.length === 8) {
      ({ group, x, z } = fountain(m.area.poly.outer, hf, quality.name !== 'low'));
      label = 'Five-tier fountain along the OSM water outline. Rim, tier spacing and spillway dimensions are estimates.';
    } else continue;
    const batch = m.landmark.id === 'testudo-mckeldin' ? group : batchFacade(group, false);
    batch.name = 'prop:' + m.landmark.id;
    batch.userData.prop = { match: m, label };
    root.add(batch); pickables.push(batch); placed.push({ id: m.landmark.id, x, z, label });
  }
  return { root, pickables, placed };
}
