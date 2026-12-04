import * as THREE from 'three';

/**
 * Camera-following sun shadows.
 *
 * - `dynamic` (high): soft PCF shadow map re-rendered every frame. Buildings, landmarks, trees, props and the
 *   avatar cast; ground, walls, trees and props receive per pixel.
 * - `mask` (medium): the shadow map is rendered only when the shadow box moves (or the sun does), and is then
 *   projected once onto a camera-following ground mask that replaces the ground material's baked shadow lookup
 *   (`tShadow`, one texture fetch it already makes). Frames that do not refresh pay nothing at all, and the main
 *   pass keeps the tier's cheap vertex-lit programs because the sun never casts during it. The baked contact
 *   shadows under trees and props are folded into the same mask. Beyond the mask the ground is unshadowed, and
 *   at night (no sun shadows) the full baked campus mask with its lamp pools is restored.
 *
 * The box is pushed ahead of the camera (most of the visible ground is in front) and snapped to whole texels,
 * so moving the camera never makes shadow edges shimmer.
 */
export interface SunShadowOptions {
  mode: 'mask' | 'dynamic';
  mapSize: number;
  /** Half width of the shadowed square around the box centre (m). */
  halfWidth: number;
  /** How far ahead of the camera, along its horizontal view direction, the box is centred (m). */
  lead: number;
  /** Re-render a mask when its snapped centre has moved this far (m). */
  refreshDistance: number;
  /** Mask resolution (texels across). */
  maskSize: number;
}

export const SHADOW_PRESETS = {
  med: { mode: 'mask', mapSize: 2048, halfWidth: 62, lead: 30, refreshDistance: 7, maskSize: 1024 },
  high: { mode: 'dynamic', mapSize: 2048, halfWidth: 66, lead: 26, refreshDistance: 0, maskSize: 0 },
} as const satisfies Record<string, SunShadowOptions>;

const DEPTH = { offset: 320, near: 140, far: 520 };
export const SHADOW_DEPTH_REACH = Math.max(DEPTH.offset - DEPTH.near, DEPTH.far - DEPTH.offset);
/** Layer used only by the mask pass, so the main camera and the shadow camera never see the mask grid. */
const MASK_LAYER = 7;
const X_AXIS = new THREE.Vector3(1, 0, 0), Y_AXIS = new THREE.Vector3(0, 1, 0);

export interface ShadowMaskBake { texture: THREE.Texture; rect: THREE.Vector4 }

function maskMaterial() {
  return new THREE.ShaderMaterial({
    lights: true,
    // Winding flips in the top-down projection below.
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.lights, {
      region: { value: new THREE.Vector4() },
      baked: { value: null },
      bakedRect: { value: new THREE.Vector4() },
    }]),
    vertexShader: `
      #include <common>
      #include <shadowmap_pars_vertex>
      uniform vec4 region; // x0, z0, 1 / size, unused
      varying vec2 vLocal;
      varying vec2 vWorld;
      void main() {
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vec3 transformedNormal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
        #include <shadowmap_vertex>
        vWorld = worldPosition.xz;
        vLocal = (worldPosition.xz - region.xy) * region.z;
        gl_Position = vec4(vLocal * 2.0 - 1.0, 0.5, 1.0);
      }`,
    fragmentShader: `
      #include <common>
      #include <packing>
      #include <lights_pars_begin>
      #include <shadowmap_pars_fragment>
      #include <shadowmask_pars_fragment>
      uniform sampler2D baked;
      uniform vec4 bakedRect;
      varying vec2 vLocal;
      varying vec2 vWorld;
      void main() {
        float sun = 1.0 - getShadowMask();
        float contact = texture2D(baked, (vWorld - bakedRect.xy) * bakedRect.zw).r;
        // Fade the sun shadow out over the last few metres so the edge of the mask is never a line,
        // and leave the outermost texels empty: the ground clamps to them beyond the mask.
        vec2 edge = abs(vLocal - 0.5) * 2.0;
        float border = max(edge.x, edge.y);
        float fade = 1.0 - smoothstep(0.9, 0.985, border);
        gl_FragColor = vec4(max(sun * fade, contact * step(border, 0.99)), 0.0, 0.0, 1.0);
      }`,
  });
}

export function createSunShadows(
  renderer: THREE.WebGLRenderer, scene: THREE.Scene, sun: THREE.DirectionalLight, direction: THREE.Vector3,
  options: SunShadowOptions, heightAt: (x: number, z: number) => number,
) {
  const dynamic = options.mode === 'dynamic';
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = dynamic;
  sun.castShadow = dynamic;
  const shadow = sun.shadow;
  shadow.mapSize.set(options.mapSize, options.mapSize);
  const camera = shadow.camera;
  // The mask is an axis-aligned square on the ground; its light-space footprint needs up to √2 more.
  const reach = dynamic ? options.halfWidth : options.halfWidth * Math.SQRT2 + 4;
  camera.left = camera.bottom = -reach;
  camera.right = camera.top = reach;
  camera.near = DEPTH.near;
  camera.far = DEPTH.far;
  camera.updateProjectionMatrix();
  const texel = (2 * reach) / options.mapSize;
  shadow.normalBias = dynamic ? 0.06 : 0.1;
  shadow.bias = -0.00025;
  shadow.radius = dynamic ? 2.4 : 3;

  const right = new THREE.Vector3(), up = new THREE.Vector3(), centre = new THREE.Vector3(), forward = new THREE.Vector3();
  const lastCentre = new THREE.Vector3(Infinity, 0, 0), lastDirection = new THREE.Vector3();
  let pending = true, enabled = true, sunUp = true, refreshes = 0, lastRefreshMs = 0;

  // --- mask mode ---
  const maskSize = options.maskSize;
  const maskTarget = dynamic ? undefined : new THREE.WebGLRenderTarget(maskSize, maskSize, {
    depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, internalFormat: 'RGBA8',
  });
  const maskRect = new THREE.Vector4();
  const material = dynamic ? undefined : maskMaterial();
  const segments = 96;
  const grid = new THREE.PlaneGeometry(2 * options.halfWidth, 2 * options.halfWidth, segments, segments).rotateX(-Math.PI / 2);
  const gridBase = Float32Array.from(grid.attributes.position.array);
  const maskMesh = material ? new THREE.Mesh(grid, material) : undefined;
  const maskCamera = new THREE.OrthographicCamera();
  maskCamera.layers.set(MASK_LAYER);
  if (maskMesh) {
    // Lights are only collected when visible to the viewing camera's layers.
    sun.layers.enable(MASK_LAYER);
    maskMesh.layers.set(MASK_LAYER);
    maskMesh.frustumCulled = false;
    maskMesh.receiveShadow = true;
    maskMesh.castShadow = false;
    maskMesh.matrixAutoUpdate = false;
    scene.add(maskMesh);
  }
  const clearColour = new THREE.Color();
  // The shadow pass only draws objects on the *viewing* camera's layers, so the casters are rendered by a
  // separate call through a layer-0 camera that sees nothing (colour writes off), then the mask is drawn
  // through a camera that sees only the mask grid while the fresh shadow map is still bound.
  const casterCamera = new THREE.OrthographicCamera(-0.01, 0.01, 0.01, -0.01, 0.1, 0.2);
  casterCamera.position.set(0, -1e5, 0);
  casterCamera.lookAt(0, -2e5, 0);
  casterCamera.updateMatrixWorld();
  const noColour = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false });
  const scratch = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });

  function renderMask() {
    if (!maskMesh || !maskTarget || !material) return;
    const started = performance.now();
    const half = options.halfWidth;
    // Ground grid at terrain height around the (axis-aligned, texel-snapped) centre.
    const position = grid.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < position.count; i++) {
      const x = gridBase[i * 3] + centre.x, z = gridBase[i * 3 + 2] + centre.z;
      position.setXYZ(i, x, heightAt(x, z) + 0.05, z);
    }
    position.needsUpdate = true;
    maskRect.set(centre.x - half, centre.z - half, 1 / (2 * half), 1 / (2 * half));
    material.uniforms.region.value.copy(maskRect);

    const background = scene.background, autoClear = renderer.autoClear;
    renderer.getClearColor(clearColour);
    const clearAlpha = renderer.getClearAlpha();
    const previousTarget = renderer.getRenderTarget();
    scene.background = null;
    renderer.autoClear = true;
    renderer.setClearColor(0x000000, 1);
    sun.castShadow = true;
    const override = scene.overrideMaterial;
    scene.overrideMaterial = noColour;
    renderer.shadowMap.needsUpdate = true;
    renderer.setRenderTarget(scratch);
    renderer.render(scene, casterCamera);
    scene.overrideMaterial = override;
    renderer.shadowMap.needsUpdate = false;
    renderer.setRenderTarget(maskTarget);
    renderer.render(scene, maskCamera);
    sun.castShadow = false;
    renderer.setRenderTarget(previousTarget);
    renderer.setClearColor(clearColour, clearAlpha);
    renderer.autoClear = autoClear;
    scene.background = background;
    lastRefreshMs = Math.round(performance.now() - started);
  }

  /** Place the shadow box for this frame. In mask mode, returns true when the mask was re-rendered. */
  function update(view: THREE.Camera) {
    if (!enabled || !sunUp) return false;
    view.getWorldDirection(forward);
    forward.y = 0;
    if (forward.lengthSq() < 1e-6) forward.set(0, 0, -1);
    forward.normalize();
    centre.copy(view.position).addScaledVector(forward, options.lead);
    if (dynamic) {
      // Snap to whole shadow texels across the light direction.
      right.crossVectors(Math.abs(direction.y) > 0.99 ? X_AXIS : Y_AXIS, direction).normalize();
      up.crossVectors(direction, right);
      const a = Math.round(centre.dot(right) / texel) * texel;
      const b = Math.round(centre.dot(up) / texel) * texel;
      const c = centre.dot(direction);
      centre.copy(right).multiplyScalar(a).addScaledVector(up, b).addScaledVector(direction, c);
    } else {
      const step = (2 * options.halfWidth) / maskSize;
      centre.set(Math.round(centre.x / step) * step, 0, Math.round(centre.z / step) * step);
      centre.y = heightAt(centre.x, centre.z);
      const turned = lastDirection.dot(direction) < Math.cos(0.2 * Math.PI / 180);
      if (!pending && !turned && centre.distanceToSquared(lastCentre) < options.refreshDistance ** 2) return false;
    }
    sun.target.position.copy(centre);
    sun.target.updateMatrixWorld();
    sun.position.copy(centre).addScaledVector(direction, DEPTH.offset);
    sun.updateMatrixWorld();
    if (dynamic) return false;
    pending = false;
    lastCentre.copy(centre);
    lastDirection.copy(direction);
    renderMask();
    refreshes++;
    return true;
  }

  return {
    update,
    dynamic,
    /** Mask mode: the camera-following ground mask, valid while `active`. */
    mask: maskTarget ? { texture: maskTarget.texture, rect: maskRect, target: maskTarget } : undefined,
    /** Fold the baked contact shadows (tree and prop bases) into the mask. */
    setBaked(bake: ShadowMaskBake) {
      if (!material) return;
      material.uniforms.baked.value = bake.texture;
      material.uniforms.bakedRect.value.copy(bake.rect);
    },
    /** Force a re-render next frame (time of day changed, casters streamed in, …). */
    invalidate() { pending = true; },
    /** Sun high enough to cast (set by the time-of-day logic). */
    setSunUp(on: boolean) {
      if (sunUp === on) return;
      sunUp = on;
      pending = true;
      if (dynamic) sun.castShadow = on && enabled;
    },
    /** Adaptive quality: drop the real-time shadows entirely. */
    setEnabled(on: boolean) {
      if (enabled === on) return;
      enabled = on;
      pending = true;
      if (dynamic) { renderer.shadowMap.enabled = on; sun.castShadow = on && sunUp; }
    },
    /** True while sun shadows are being drawn (mask mode: the ground should use `mask`). */
    get active() { return enabled && sunUp; },
    get enabled() { return enabled; },
    stats: () => ({ mode: options.mode, mapSize: options.mapSize, halfWidth: options.halfWidth, refreshes, lastRefreshMs }),
  };
}
export type SunShadows = ReturnType<typeof createSunShadows>;
