// Lambert terrain, draped areas, paved ribbons and recessed water. Distance detail fades
// per fragment; terrain tint and inexpensive mobile lighting interpolate from the vertices.
// Ribbon attributes carry kind, across, along, half width, and marking flags.
import * as THREE from 'three';
import { COMMON_GLSL } from './glsl';
import { concreteTexture, grassTexture, paverTexture } from './textures';
import { asphaltAggregate } from './groundTextures';
import type { bakeGroundShadows } from '../perf/ground-shadows';
import { vertexLambert, type Daylight } from './daylight';

interface GroundLight extends Daylight { terrainOnly?: boolean }

export const GROUND_KIND = { plain: 0, grass: 1, forest: 2, paver: 3, concrete: 4, asphalt: 5, parking: 6, water: 7, pitch: 8, track: 9, bare: 10, curb: 11, bank: 12, waterCut: 13, rail: 14 } as const;
/** Marking flags carried by road triangles. */
export const GROUND_FLAG = { center: 1, edge: 2, solidCenter: 8, lanes: 16, railHeads: 32 } as const;
/** Kinds drawn by the ribbon shader (the rest go to the terrain-like area shader). */
export const isRibbonKind = (k: number) => k === GROUND_KIND.paver || k === GROUND_KIND.concrete || k === GROUND_KIND.asphalt || k === GROUND_KIND.curb || k === GROUND_KIND.rail;

const VERT_PARS = `attribute vec4 aFacA; attribute vec3 aFacB; varying vec4 vGA; varying vec3 vGB; varying vec3 vWP; varying vec3 vTint; uniform vec2 uNear;\n`;
// SwiftShader loses perspective interpolation when a ground vertex sits exactly on
// the eye plane. Those vertices are outside the near plane already; give their clip
// divisor a small finite magnitude before clipping.
const SAFE_PROJECT = `#include <project_vertex>
  if (abs(gl_Position.w) < 0.025) gl_Position.w = gl_Position.w < 0.0 ? -0.025 : 0.025;`;
const VERT_NEAR = `${SAFE_PROJECT}
 { vec2 q = vWP.xz; float big = 0.5 + 0.3 * sin(q.x * 0.037 + 1.7 * sin(q.y * 0.021)) + 0.2 * sin(q.y * 0.049 + q.x * 0.013);
   vTint = mix(vec3(0.83, 0.91, 0.95), vec3(1.08, 1.02, 0.91), smoothstep(0.3, 0.7, big)); }`;
const FRAG_PARS = `varying vec4 vGA; varying vec3 vGB; varying vec3 vWP; varying vec3 vTint; uniform vec2 uNear;
uniform sampler2D tGrass, tPaver, tConc, tAsph, tShadow; uniform vec4 uShadowRect; uniform float uWaterTime; uniform vec3 uSkyH, uSkyZ, uGround, uShadowTint;
#ifdef CAMPUS_NIGHT
uniform sampler2D tLampPool;
uniform float uNight;
#endif
${COMMON_GLSL}
`;
const FRAG_AREA = `
  float vNear = 1.0 - smoothstep(uNear.x, uNear.y, length(vViewPosition));
  float gBump = 0.0;
  {
    vec3 base = vColor; float kind = vGA.x; vec3 col = base * vTint; float tone = 0.5;
    // Broad meadow patches at two unrelated scales (never visibly repeats), cool/lush vs warm/sun-dried, plus fine blade grain close up.
    float gpatch;
#ifndef LOW_DETAIL
    { vec2 q = vWP.xz; gpatch = 0.5 * (fNoise(q / 57.0) + fNoise(mat2(0.8, 0.6, -0.6, 0.8) * q / 31.0 + 0.21)); }
#else
    gpatch = fNoise(vWP.xz / 57.0);
#endif
    float lush = smoothstep(0.30, 0.70, gpatch);
    float vege = step(kind, 2.5) + step(7.5, kind) * step(kind, 8.5);     // plain, grass, forest, pitch (not parking, track, bare ground)
    col *= mix(vec3(1.0), mix(vec3(0.87, 1.0, 1.02), vec3(1.10, 1.03, 0.85), lush), vege) * (0.91 + 0.18 * gpatch);
    if (vNear > 0.0) {
      vec4 g = texture2D(tGrass, vWP.xz / 3.1);
      float t = (g.r - 0.5) * 0.95;
#ifndef LOW_DETAIL
      if (vNear > 0.95) t += (texture2D(tGrass, vWP.zx / 2.3 + 0.37).r - 0.5) * 0.55;
#endif
      tone = 0.5 + t * vNear;
      col = mix(col, col * vec3(1.28, 1.2, 0.78), g.b * 0.55 * vNear * step(0.5, kind) * step(kind, 1.5));   // clover / dry-blade flecks on lawns
    }
    col *= 0.62 + tone * 0.78;
    if (kind > 0.5 && kind < 1.5) {
      // Alternating mower passes, muted in the distance and broken by the broad terrain tint.
      float stripe = smoothstep(-0.25, 0.25, sin((vWP.z + 0.035 * vWP.x) * 0.71));
      col *= mix(0.95, 1.05, stripe);
    } else if (kind > 7.5 && kind < 8.5) {                      // pitch: mowing stripes
      col *= 1.0 + (step(0.5, fract(vWP.x / 5.0)) - 0.5) * 0.16 * (0.4 + 0.6 * vNear);
    }
    diffuseColor.rgb = col;
  }
`;
const FRAG_WATER = `
  vec2 p = vWP.xz;
  float fine = 1.0 - smoothstep(25.0, 110.0, length(vViewPosition));
  float s0 = sin(dot(p, vec2(1.7, 2.3)) + uWaterTime * 1.45);
  float s1 = sin(dot(p, vec2(-3.3, 0.93)) - uWaterTime * 1.31);
  float s2 = sin(dot(p, vec2(0.61, -1.02)) + uWaterTime * 0.77);
  if (vGA.x > 11.5) {
    float rubble = fNoise(p * 7.5 + vWP.y * 11.0) * 0.65 + fNoise(p * 2.1) * 0.35;
    diffuseColor.rgb = vColor * mix(0.68, 1.23, rubble) * mix(0.67, 1.0, vGA.y);
  } else {
    vec3 n = normalize(vec3(0.024 * (s0 + s1 * 0.6) * fine, 1.0, 0.023 * (s1 - s2) * fine));
    vec3 viewDir = inverseTransformDirection(normalize(vViewPosition), viewMatrix);
    vec3 reflected = reflect(-viewDir, n);
    float fresnel = 0.052 + 0.65 * pow(1.0 - max(0.0, dot(viewDir, n)), 4.0);
    float depth = smoothstep(0.06, 3.1, vGA.y);
    vec3 shallow = vec3(0.100, 0.132, 0.088);
    vec3 deep = vColor * vec3(0.62, 0.82, 0.84);
    vec3 tint = mix(shallow, deep, depth);
    vec3 color = mix(tint, fSky(reflected) * vec3(0.63, 0.70, 0.77), fresnel);
    color += vec3(0.038, 0.043, 0.042) * fine * pow(0.5 + 0.5 * s0 * s2, 7.0) * (0.25 + 0.75 * fresnel);
    diffuseColor.rgb = color;
  }
`;
const FRAG_RIBBON = `
  float vNear = 1.0 - smoothstep(uNear.x, uNear.y, length(vViewPosition));
  float gBump = 0.0;
  {
    vec3 base = vColor; float kind = vGA.x, near = vNear;
    float hw = vGA.w, edge = abs(vGA.y), fw = max(fwidth(vGA.y), 1e-4);
    vec3 col = base * 0.95;
    if (kind > 13.5) {
      float steel = fCov(abs(edge - 0.7175) - 0.048, fw);
      // Street-running track has exposed rails but no ballast overlay on the asphalt.
      if ((int(vGB.x + 0.5) & 32) != 0 && steel < 0.42) discard;
      col = mix(base, vec3(0.27, 0.28, 0.29), steel);
    } else if (kind > 10.5) {
      col = base;
    } else if (kind < 3.5) {                                           // brick paver path: soldier-course border
      if (near > 0.0) { vec4 t = texture2D(tPaver, vec2(vGA.z, vGA.y) / 0.8); col = mix(col, mix(base * (0.62 + t.r * 0.8), vec3(0.45, 0.42, 0.38), t.g * 0.9), near); gBump = t.a * 0.012 * near; }
      col = mix(col, col * vec3(0.78, 0.74, 0.72), fCov((hw - 0.14) - edge, fw));
    } else if (kind < 4.5) {                                    // concrete walk with joints and a darker edge
      // Each 1.6 m slab is poured separately: its own tone (kept past the texture range, fading out before it would shimmer).
      float slabFade = 1.0 - smoothstep(uNear.x * 1.5, uNear.y * 2.2, length(vViewPosition));
      float slab = fH21(floor(vec2(vGA.z, vGA.y) / 1.6) + 7.0);
      col *= 1.0 + (slab - 0.5) * 0.15 * slabFade;
      if (near > 0.0) { vec4 t = texture2D(tConc, vec2(vGA.z, vGA.y) / 3.2); col = mix(col, mix(base * (0.68 + t.r * 0.66), base * 0.58, t.g * 0.85), near); gBump = t.a * 0.008 * near; }
      col *= 1.0 - 0.12 * fCov((hw - 0.08) - edge, fw);
    } else {                                                    // asphalt aggregate and lane markings
      col = base * 0.92;
      float wear = 0.5;
      if (near > 0.0) {
        float t = texture2D(tAsph, vWP.xz / 3.0).r;
        col *= 1.0 + (t - 0.5) * 0.60 * near;
#ifndef LOW_DETAIL
        // coarse aggregate: cheap analytic noise (no extra texture fetch) rotated against the photo grain, visible up close
        float t2 = fNoise(mat2(0.8, 0.6, -0.6, 0.8) * vWP.xz * 1.9);
        col *= 1.0 + (t2 - 0.5) * 0.30 * near;
        wear = t2;
#endif
      }
      // Wheel paths polish and darken the surface; the gutter beside the curb collects grit; resurfaced patches sit a shade apart.
      float lanes = max(1.0, floor(hw / 3.4 + 0.5)), lw = hw / lanes, lc = (floor(edge / lw) + 0.5) * lw;
      float wheel = fCov(abs(abs(edge - lc) - 0.85) - 0.28, 0.5);
      float roadFade = 1.0 - smoothstep(uNear.x, uNear.y * 1.6, length(vViewPosition));
      float gutter = smoothstep(hw - 0.75, hw - 0.1, edge);
      float patchRow = floor(vGA.z / 11.0), patchOn = step(0.86, fH21(vec2(patchRow, floor(edge / lw) + 3.0)));
      col *= (1.0 - 0.085 * wheel * roadFade) * (1.0 + 0.05 * gutter) * (1.0 + 0.07 * patchOn * roadFade * (fH21(vec2(patchRow, 9.0)) - 0.35));
      int flags = int(vGB.x + 0.5);
      if (flags != 0) {
        // paint is thin and chipped: it takes the aggregate texture, strongest where the wheels run
        float chip = 1.0 - 0.38 * smoothstep(0.35, 0.8, wear) * near;
        if ((flags & 2) != 0) col = mix(col, vec3(0.82, 0.82, 0.78), fCov(abs(edge - (hw - 0.55)) - 0.075, fw) * 0.9 * chip);
        if ((flags & 1) != 0) {
          bool solid = (flags & 8) != 0;
          float dash = solid ? 1.0 : fCov(fract(vGA.z / 12.0) - 0.30, max(fwidth(vGA.z / 12.0), 0.005));
          col = mix(col, vec3(0.86, 0.68, 0.14), (solid ? fCov(abs(edge - 0.1) - 0.05, fw) : fCov(edge - 0.07, fw)) * dash * 0.92 * chip);
        }
        if ((flags & 16) != 0) {
          float lane = fCov(abs(edge - hw * 0.50) - 0.055, fw);
          col = mix(col, vec3(0.76, 0.76, 0.72), lane * step(fract(vGA.z / 10.0), 0.32) * chip);
        }
      }
    }
    diffuseColor.rgb = col;
  }
`;

export function createGroundMaterials(sky: { horizon: THREE.Color; zenith: THREE.Color; ground: THREE.Color }, lowDetail = false, near: [number, number] = [60, 115], night: Daylight['night'], light?: GroundLight) {
  const vertexLight = light?.uniforms;
  const tex = { tGrass: grassTexture(), tPaver: paverTexture(), tConc: concreteTexture(), tAsph: asphaltAggregate() };
  // ground is viewed at grazing angles: anisotropic trilinear sampling is the single most expensive thing on a fill-rate bound renderer
  for (const t of Object.values(tex)) { t.anisotropy = 1; t.minFilter = THREE.LinearMipmapNearestFilter; }
  const shadow = { value: null as THREE.DataTexture | null };
  const lampPool = { value: null as THREE.DataTexture | null };
  const waterTime = { value: 0 };
  const shadowTint = { value: new THREE.Vector3() };
  const shadowRect = { value: new THREE.Vector4() };
  const make = (variant: 'terrain' | 'area' | 'ribbon' | 'water', params: THREE.MeshLambertMaterialParameters) => {
    const m = new THREE.MeshLambertMaterial({ vertexColors: true, ...params });
    m.name = variant;
    night.add(m);
    const terrain = variant === 'terrain';
    const useVertexLight = vertexLight && (!light.terrainOnly || terrain);
    m.onBeforeCompile = (shader) => {
      if (useVertexLight) vertexLambert(shader, vertexLight);
      Object.entries(tex).forEach(([k, v]) => { shader.uniforms[k] = { value: v }; });
      shader.uniforms.uWaterTime = waterTime;
      shader.uniforms.uNight = night.uniform; shader.uniforms.uShadowTint = shadowTint;
      shader.uniforms.tShadow = shadow; shader.uniforms.tLampPool = lampPool; shader.uniforms.uShadowRect = shadowRect;
      shader.uniforms.uSkyH = { value: sky.horizon }; shader.uniforms.uSkyZ = { value: sky.zenith }; shader.uniforms.uGround = { value: sky.ground };
      shader.uniforms.uNear = { value: new THREE.Vector2(near[0], near[1]) };
      shader.vertexShader = shader.vertexShader
        .replace('void main() {', VERT_PARS + 'void main() {')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n vGA = ' + (terrain ? 'vec4(1.0, 0.0, 0.0, 0.0)' : 'aFacA') + '; vGB = ' + (terrain ? 'vec3(0.0)' : 'aFacB') + '; vWP = (modelMatrix * vec4(position, 1.0)).xyz;')
        .replace('#include <project_vertex>', VERT_NEAR);
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', (lowDetail ? '#define LOW_DETAIL\n' : '') + FRAG_PARS + '\nvoid main() {')
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + (variant === 'water' ? FRAG_WATER : variant === 'ribbon' ? FRAG_RIBBON : FRAG_AREA))
        .replace('#include <opaque_fragment>', `
          vec2 shadowUv = (vWP.xz - uShadowRect.xy) * uShadowRect.zw;
          float shade = texture2D(tShadow, shadowUv).r;
          outgoingLight *= 1.0 - uShadowTint * shade;
          #ifdef CAMPUS_NIGHT
            float pool = texture2D(tLampPool, shadowUv).r;
            outgoingLight += diffuseColor.rgb * vec3(1.27, 0.84, 0.39) * (pool * uNight);
          #endif
          #include <opaque_fragment>
        `)
        // derivative bump only on the ribbons (paver/curb relief), and not on the low tier
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + (variant === 'ribbon' && !lowDetail ? ' normal = perturbBump(-vViewPosition, normal, gBump, faceDirection, 1.0);' : ''));
    };
    m.customProgramCacheKey = () => 'ground-' + variant + (lowDetail ? 'L' : '') + (useVertexLight ? '-vertex-light' : '') + '-v3';
    return m;
  };
  const offset = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
  const setShadows = (bake: ReturnType<typeof bakeGroundShadows>) => {
    shadow.value = bake.texture;
    lampPool.value = bake.lampTexture;
    shadowRect.value.copy(bake.rect);
  };
  const dryGround = { stencilWrite: true, stencilWriteMask: 0, stencilFunc: THREE.NotEqualStencilFunc, stencilRef: 1 };
  const waterCut = new THREE.MeshBasicMaterial({
    colorWrite: false, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
    stencilWrite: true, stencilRef: 1, stencilZPass: THREE.ReplaceStencilOp,
  });
  waterCut.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', SAFE_PROJECT);
  };
  return {
    setShadows,
    setShadowStrength: (strength: number) => { shadowTint.value.set(0.54, 0.48, 0.38).multiplyScalar(strength); },
    setWaterTime: (t: number) => { waterTime.value = t; },
    terrain: make('terrain', dryGround),
    overlay: make('area', { ...dryGround, ...offset }),
    ribbon: make('ribbon', { ...offset, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
    water: make('water', { side: THREE.DoubleSide }),
    waterCut,
  };
}
