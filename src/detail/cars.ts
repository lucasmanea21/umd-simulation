import * as THREE from 'three';
import type { Heightfield } from '../heightfield';
import type { Quality } from '../perf/quality';
import { Soup, rgb } from './soup';
import type { DetailItem } from './index';
import { fx } from '../perf/fx';

export interface ParkedCar {
  x: number;
  z: number;
  yaw: number;
  variant: number;
  color: number;
  item: DetailItem;
}

export const profiles = [
  [4.42, 1.76, 1.40, 0.95, 1.04, 0.86, 0], // sedan
  [3.77, 1.66, 1.45, 0.79, 1.23, 0.91, 0], // hatchback
  [4.73, 1.89, 1.72, 1.13, 1.75, 1.02, 0], // crossover
  [4.36, 1.79, 1.58, 0.97, 1.52, 0.70, 0], // wagon
  [4.98, 1.93, 1.74, 0.97, 0.80, 1.15, 1], // pickup
  [4.95, 1.93, 1.86, 1.00, 2.19, 0.80, 0], // minivan
] as const;
export const CAR_COLORS = [0x9b3632, 0x38587a, 0xbfc4c6, 0x4c5051, 0xdcd6c7, 0x6f7776, 0x69795d, 0x856b51];

export function carGeometry(profile: typeof profiles[number]) {
  const [length, width, height, front, rear, hood, truck] = profile;
  const s = new Soup();
  const paint = rgb(0xe4e4e4), trim = rgb(0x2e3337), glass = rgb(0x3e596b), tail = rgb(0xb52c1a), head = rgb(0xf3e7d2);
  const W = width / 2, L = length / 2, belt = height * 0.58;
  const ring = (y: number, w: number, l: number) => [[-w, y, -l], [w, y, -l], [w * 0.90, y, l], [-w * 0.90, y, l]];
  const lower = ring(0.31, W * 0.96, L), upper = ring(belt, W, L - 0.12);
  for (let k = 0; k < 4; k++) {
    const j = (k + 1) % 4;
    s.quad(lower[k], upper[k], upper[j], lower[j], paint, 1);
  }
  s.quad(upper[3], upper[2], upper[1], upper[0], paint, 1);
  const zFront = L - hood, zRear = zFront - rear - front * 0.58;
  const bottom = [[-W * 0.84, belt, zRear], [W * 0.84, belt, zRear], [W * 0.85, belt, zFront], [-W * 0.85, belt, zFront]];
  const roof = [[-W * 0.69, height, zRear + 0.28], [W * 0.69, height, zRear + 0.28], [W * 0.66, height, zFront - 0.43], [-W * 0.66, height, zFront - 0.43]];
  s.surfaceKind = 1;
  for (let k = 0; k < 4; k++) {
    const j = (k + 1) % 4;
    s.quad(bottom[k], roof[k], roof[j], bottom[j], glass);
  }
  s.surfaceKind = 0;
  s.quad(roof[3], roof[2], roof[1], roof[0], paint, 1);
  if (truck) s.box(0, belt, -L * 0.67, W * 1.6, 0.035, L * 0.47, trim);
  for (const side of [-1, 1]) {
    const x = side * W * 0.72;
    s.box(x, belt - 0.19, L - 0.07, 0.34, 0.11, 0.08, head);
    s.box(x, belt - 0.19, -L + 0.07, 0.30, 0.12, 0.08, tail);
    for (const z of [-L + 0.77, L - 0.79]) {
      const rim = (i: number, r: number, w: number) => [side * w, 0.34 + Math.sin(i / 6 * Math.PI * 2) * r, z + Math.cos(i / 6 * Math.PI * 2) * r];
      for (let i = 0; i < 6; i++) s.quad(rim(i, 0.34, W * 0.84), rim(i + 1, 0.34, W * 0.84), rim(i + 1, 0.34, W * 1.015), rim(i, 0.34, W * 1.015), trim);
      s.quad(rim(0, 0.34, W * 1.015), rim(1, 0.34, W * 1.015), rim(2, 0.34, W * 1.015), rim(3, 0.34, W * 1.015), trim);
      s.quad(rim(3, 0.34, W * 1.015), rim(4, 0.34, W * 1.015), rim(5, 0.34, W * 1.015), rim(0, 0.34, W * 1.015), trim);
    }
  }
  return s.build();
}

export function buildParkedCars(cars: ParkedCar[], hf: Heightfield, quality: Quality, sky: { value: THREE.Color }) {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  // Sky polish on paint and glass: per pixel on high, per vertex below (boxy low-poly bodies, nearly identical).
  // Car polish is a high-tier extra.
  const perPixel = quality.name === 'high', polish = perPixel && !fx.has('nocarfx');
  material.customProgramCacheKey = () => 'parked-car-finish' + (perPixel ? '' : '-vertex') + (polish ? '' : '-flat');
  material.onBeforeCompile = shader => {
    shader.uniforms.uCarSky = sky;
    shader.vertexShader = 'attribute float fid, detailSurface; flat varying float vPolish; uniform vec3 uCarSky; varying vec3 vCarSheen;\n' + shader.vertexShader.replace(
      '#include <color_vertex>', `#include <color_vertex>
      if (fid < 0.5) vColor.rgb = color.rgb;
      vPolish = detailSurface > 0.5 ? 0.36 : 0.11 * fid;`,
    ).replace('#include <fog_vertex>', `#include <fog_vertex>
      vCarSheen = vec3(0.0);
      ${!perPixel && polish ? `if (vPolish > 0.0) {
        vec3 eye = normalize(-mvPosition.xyz), n = normalize(transformedNormal);
        vec3 ray = reflect(-eye, n);
        float facing = 1.0 - clamp(abs(dot(eye, n)), 0.0, 1.0);
        float horizon = 1.0 - smoothstep(0.02, 0.55, abs((vec4(ray, 0.0) * viewMatrix).y));
        vCarSheen = uCarSky * vPolish * (0.23 + 0.48 * horizon + 0.50 * facing * facing);
      }` : ''}`);
    shader.fragmentShader = 'uniform vec3 uCarSky; flat varying float vPolish; varying vec3 vCarSheen;\n' + shader.fragmentShader.replace(
      '#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance += vCarSheen;
      if (${perPixel && polish ? 'vPolish > 0.0' : 'false'}) {
        vec3 ray = reflect(-normalize(vViewPosition), normal);
        float facing = 1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0);
        float horizon = 1.0 - smoothstep(0.02, 0.55, abs(inverseTransformDirection(ray, viewMatrix).y));
        totalEmissiveRadiance += uCarSky * vPolish * (0.23 + 0.48 * horizon + 0.50 * facing * facing);
      }`,
    );
  };
  const max = quality.name === 'high' ? 140 : quality.name === 'med' ? 96 : 60;
  const range = quality.name === 'high' ? 170 : quality.name === 'med' ? 135 : 105;
  const meshes = profiles.map((profile) => {
    const mesh = new THREE.InstancedMesh(carGeometry(profile), material, max);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.count = 0;
    mesh.name = 'parked cars';
    mesh.userData.items = [];
    return mesh;
  });
  const matrix = new THREE.Matrix4(), position = new THREE.Vector3(), rotation = new THREE.Quaternion();
  const size = new THREE.Vector3(1, 1, 1), color = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
  const last = new THREE.Vector3(Infinity, Infinity, Infinity), oldDir = new THREE.Vector3(), dir = new THREE.Vector3();
  function update(camera: THREE.Camera) {
    camera.getWorldDirection(dir);
    if (camera.position.distanceToSquared(last) < 16 && dir.dot(oldDir) > 0.985) return;
    last.copy(camera.position); oldDir.copy(dir);
    const near = cars.flatMap(car => {
      const dx = car.x - last.x, dz = car.z - last.z, d2 = dx * dx + dz * dz;
      return d2 <= range * range && dx * dir.x + dz * dir.z > -22 ? [{ car, d2 }] : [];
    }).sort((a, b) => a.d2 - b.d2).slice(0, max);
    for (const mesh of meshes) { mesh.count = 0; mesh.userData.items.length = 0; }
    for (const { car } of near) {
      const mesh = meshes[car.variant], index = mesh.count++;
      position.set(car.x, hf.heightAt(car.x, car.z) + 0.13, car.z);
      matrix.compose(position, rotation.setFromAxisAngle(up, car.yaw), size);
      mesh.setMatrixAt(index, matrix);
      mesh.setColorAt(index, color.setHex(car.color));
      mesh.userData.items.push(car.item);
    }
    for (const mesh of meshes) {
      mesh.visible = mesh.count > 0;
      mesh.boundingSphere = null;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
  return { meshes, update };
}
