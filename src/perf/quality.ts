import * as THREE from 'three';
import { coarsePointer } from '../input/touch-device';

const tiers = {
  low:  { pixelRatio: 0.8, scales: [0.65, 0.5], antialias: false, far: 520, fog: [95, 350], terrain: 550, fine: 125, overlays: 145, trees: 230, nearTrees: 65, facadeDetail: 32, props: 95, shadows: false },
  med:  { pixelRatio: 1.5, scales: [1.25, 1, 0.85], antialias: true, far: 850, fog: [250, 800], terrain: 950, fine: 220, overlays: 225, trees: 465, nearTrees: 130, facadeDetail: 65, props: 145, shadows: false },
  high: { pixelRatio: 2, scales: [1.5, 1.25, 1, 0.8], antialias: true, far: 1300, fog: [300, 1030], terrain: 1500, fine: 360, overlays: 370, trees: 745, nearTrees: 215, facadeDetail: 90, props: 215, shadows: true },
  mobile: { pixelRatio: 2, scales: [1.5, 1.25, 1], antialias: true, far: 580, fog: [160, 520], terrain: 600, fine: 105, overlays: 155, trees: 260, nearTrees: 55, facadeDetail: 32, props: 95, shadows: false },
} as const;

export function readQuality(value: string | null) {
  const mobile = coarsePointer();
  const name = value === 'low' || value === 'med' || value === 'high' || value === 'mobile' ? value : mobile ? 'mobile' : 'med';
  return { name, ...tiers[name], pixelRatio: Math.min(tiers[name].pixelRatio, mobile && name !== 'mobile' ? 1.5 : Infinity) };
}
export type Quality = ReturnType<typeof readQuality>;

export function distanceToChunkSquared(box: THREE.Box3, point: THREE.Vector3) {
  const x = Math.max(box.min.x - point.x, point.x - box.max.x, 0);
  const z = Math.max(box.min.z - point.z, point.z - box.max.z, 0);
  return x * x + z * z;
}

/** Use the nominal threshold on first observation and an 8 m band after that. */
export function withinDistance(distanceSquared: number, threshold: number, previous?: boolean) {
  const offset = previous === undefined ? 0 : previous ? 4 : -4;
  return distanceSquared <= Math.max(0, threshold + offset) ** 2;
}

export function configureShadows(renderer: THREE.WebGLRenderer, sun: THREE.DirectionalLight, direction: THREE.Vector3) {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const camera = sun.shadow.camera;
  camera.left = camera.bottom = -85;
  camera.right = camera.top = 85;
  camera.near = 150;
  camera.far = 390;
  camera.updateProjectionMatrix();
  sun.shadow.normalBias = 0.13;
  sun.shadow.radius = 2.2;
  sun.shadow.bias = -0.0002;
  const offset = direction.clone().multiplyScalar(300);
  return (position: THREE.Vector3) => {
    // Snap the light to a small grid so sub-metre player motion does not move the shadow map every frame.
    sun.target.position.set(Math.round(position.x / 2) * 2, Math.round(position.y / 2) * 2, Math.round(position.z / 2) * 2);
    sun.position.copy(sun.target.position).add(offset);
  };
}
