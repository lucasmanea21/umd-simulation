import * as THREE from 'three';

/**
 * Camera-following sun shadow map.
 *
 * - `static` (medium): VSM, re-rendered only when the snapped shadow box moves, the sun moves or
 *   something asks for it. Static casters only (buildings, landmarks, near trees, props), so a frame
 *   that does not refresh pays a single filtered lookup per lit pixel and no shadow pass at all.
 * - `dynamic` (high): soft PCF, re-rendered every frame so people, cars and the avatar cast too.
 *
 * The box is pushed ahead of the camera (most of the visible ground is in front) and its centre is
 * snapped to whole shadow texels in light space, so moving the camera never makes edges shimmer.
 */
export interface SunShadowOptions {
  mode: 'static' | 'dynamic';
  mapSize: number;
  halfWidth: number;
  /** How far ahead of the camera, along its horizontal view direction, the box is centred (m). */
  lead: number;
  /** Re-render the static map when the snapped centre has moved this far (m). */
  refreshDistance: number;
}

export const SHADOW_PRESETS = {
  med: { mode: 'static', mapSize: 1536, halfWidth: 58, lead: 26, refreshDistance: 6 },
  high: { mode: 'dynamic', mapSize: 2048, halfWidth: 66, lead: 26, refreshDistance: 0 },
} as const satisfies Record<string, SunShadowOptions>;

const X_AXIS = new THREE.Vector3(1, 0, 0), Y_AXIS = new THREE.Vector3(0, 1, 0);
const DEPTH = { offset: 320, near: 140, far: 520 };
export const SHADOW_DEPTH_REACH = Math.max(DEPTH.offset - DEPTH.near, DEPTH.far - DEPTH.offset);

export function createSunShadows(renderer: THREE.WebGLRenderer, sun: THREE.DirectionalLight, direction: THREE.Vector3, options: SunShadowOptions) {
  const dynamic = options.mode === 'dynamic';
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = dynamic ? THREE.PCFSoftShadowMap : THREE.VSMShadowMap;
  renderer.shadowMap.autoUpdate = dynamic;
  sun.castShadow = true;
  const shadow = sun.shadow;
  shadow.mapSize.set(options.mapSize, options.mapSize);
  const camera = shadow.camera;
  camera.left = camera.bottom = -options.halfWidth;
  camera.right = camera.top = options.halfWidth;
  camera.near = DEPTH.near;
  camera.far = DEPTH.far;
  camera.updateProjectionMatrix();
  const texel = (2 * options.halfWidth) / options.mapSize;
  if (dynamic) {
    shadow.normalBias = 0.06;
    shadow.bias = -0.00025;
    shadow.radius = 2.4;
  } else {
    // VSM: blur once at refresh time, a single moment lookup per pixel afterwards.
    shadow.normalBias = 0.05;
    shadow.bias = -0.0006;
    shadow.radius = 3.2;
    shadow.blurSamples = 8;
  }

  const right = new THREE.Vector3(), up = new THREE.Vector3(), centre = new THREE.Vector3(), forward = new THREE.Vector3();
  const lastCentre = new THREE.Vector3(Infinity, 0, 0), lastDirection = new THREE.Vector3();
  let pending = true, enabled = true, refreshes = 0;

  /** Place the shadow box for this frame; for the static map, decide whether to re-render it. */
  function update(view: THREE.Camera) {
    if (!enabled || !sun.castShadow) return;
    view.getWorldDirection(forward);
    forward.y = 0;
    if (forward.lengthSq() < 1e-6) forward.set(0, 0, -1);
    forward.normalize();
    centre.copy(view.position).addScaledVector(forward, options.lead);
    // Light-space basis; snap the centre to whole texels across the light direction.
    right.crossVectors(Math.abs(direction.y) > 0.99 ? X_AXIS : Y_AXIS, direction).normalize();
    up.crossVectors(direction, right);
    const step = dynamic ? texel : Math.max(texel, 0.5);
    const a = Math.round(centre.dot(right) / step) * step;
    const b = Math.round(centre.dot(up) / step) * step;
    const c = centre.dot(direction);
    centre.copy(right).multiplyScalar(a).addScaledVector(up, b).addScaledVector(direction, c);

    if (!dynamic) {
      const turned = lastDirection.dot(direction) < Math.cos(0.15 * Math.PI / 180);
      if (!pending && !turned && centre.distanceToSquared(lastCentre) < options.refreshDistance ** 2) return;
      pending = false;
      lastCentre.copy(centre);
      lastDirection.copy(direction);
      renderer.shadowMap.needsUpdate = true;
      refreshes++;
    }
    sun.target.position.copy(centre);
    sun.target.updateMatrixWorld();
    sun.position.copy(centre).addScaledVector(direction, DEPTH.offset);
    sun.updateMatrixWorld();
  }

  return {
    update,
    dynamic,
    /** Force a static re-render next frame (new casters streamed in, time of day changed, …). */
    invalidate() { pending = true; },
    /** Adaptive quality: drop the real-time shadow pass entirely. */
    setEnabled(on: boolean) {
      if (enabled === on) return;
      enabled = on;
      renderer.shadowMap.enabled = on;
      sun.castShadow = on;
      pending = true;
    },
    get enabled() { return enabled; },
    stats: () => ({ mode: options.mode, mapSize: options.mapSize, halfWidth: options.halfWidth, refreshes }),
  };
}
export type SunShadows = ReturnType<typeof createSunShadows>;
