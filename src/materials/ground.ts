// Lambert terrain, draped areas, paved ribbons and recessed water. Distance detail fades
// per fragment; terrain tint and inexpensive mobile lighting interpolate from the vertices.
// Ribbon attributes carry kind, across, along, half width, and marking flags.
import * as THREE from 'three';
import { COMMON_GLSL } from './glsl';
import { concreteTexture, paverTexture } from './textures';
import { asphaltAggregate, lawnGrain } from './groundTextures';
import type { bakeGroundShadows } from '../perf/ground-shadows';

interface GroundLight { direction: THREE.Vector3; sun: THREE.DirectionalLight; hemisphere: THREE.HemisphereLight; terrainOnly?: boolean }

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
uniform sampler2D tGrass, tPaver, tConc, tAsph, tShadow; uniform vec4 uShadowRect; uniform float uWaterTime; uniform vec3 uSkyH, uSkyZ, uGround;
${COMMON_GLSL}
`;
const FRAG_AREA = `
  float vNear = 1.0 - smoothstep(uNear.x, uNear.y, length(vViewPosition));
  float gBump = 0.0;
  {
    vec3 base = vColor; float kind = vGA.x; vec3 col = base * vTint; float tone = 0.5;
    if (vNear > 0.0) {
      float a = texture2D(tGrass, vWP.xz / 2.8).r;
      float t = (a - 0.47) * 0.72;
#ifndef LOW_DETAIL
      if (vNear > 0.95) t += (texture2D(tGrass, vWP.zx / 2.3 + 0.37).r - 0.5) * 0.6;
#endif
      tone = 0.5 + t * vNear;
    }
    col *= 0.62 + tone * 0.78;
    if (kind > 0.5 && kind < 1.5) {
      // Alternating mower passes, muted in the distance and broken by the broad terrain tint.
      float stripe = smoothstep(-0.25, 0.25, sin((vWP.z + 0.035 * vWP.x) * 0.71));
      col *= mix(0.96, 1.045, stripe);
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
      if (near > 0.0) { vec4 t = texture2D(tConc, vec2(vGA.z, vGA.y) / 3.2); col = mix(col, mix(base * (0.76 + t.r * 0.5), base * 0.6, t.g * 0.8), near); gBump = t.a * 0.008 * near; }
      col *= 1.0 - 0.12 * fCov((hw - 0.08) - edge, fw);
    } else {                                                    // asphalt aggregate and lane markings
      col = base * 0.92;
      if (near > 0.0) { float t = texture2D(tAsph, vWP.xz / 3.0).r; col *= 1.0 + (t - 0.5) * 0.50 * near; }
      int flags = int(vGB.x + 0.5);
      if (flags != 0) {
        if ((flags & 2) != 0) col = mix(col, vec3(0.82, 0.82, 0.78), fCov(abs(edge - (hw - 0.55)) - 0.075, fw) * 0.9);
        if ((flags & 1) != 0) {
          bool solid = (flags & 8) != 0;
          float dash = solid ? 1.0 : fCov(fract(vGA.z / 12.0) - 0.30, max(fwidth(vGA.z / 12.0), 0.005));
          col = mix(col, vec3(0.86, 0.68, 0.14), (solid ? fCov(abs(edge - 0.1) - 0.05, fw) : fCov(edge - 0.07, fw)) * dash * 0.92);
        }
        if ((flags & 16) != 0) {
          float lane = fCov(abs(edge - hw * 0.50) - 0.055, fw);
          col = mix(col, vec3(0.76, 0.76, 0.72), lane * step(fract(vGA.z / 10.0), 0.32));
        }
      }
    }
    diffuseColor.rgb = col;
  }
`;

export function createGroundMaterials(sky: { horizon: THREE.Color; zenith: THREE.Color; ground: THREE.Color }, lowDetail = false, near: [number, number] = [60, 115], light?: GroundLight) {
  const vertexLight = light && {
    groundSun: { value: light.sun.color.clone().multiplyScalar(light.sun.intensity / Math.PI) },
    groundSunDir: { value: light.direction },
    groundSky: { value: light.hemisphere.color.clone().multiplyScalar(light.hemisphere.intensity / Math.PI) },
    groundBounce: { value: light.hemisphere.groundColor.clone().multiplyScalar(light.hemisphere.intensity / Math.PI) },
  };
  const tex = { tGrass: lawnGrain(), tPaver: paverTexture(), tConc: concreteTexture(), tAsph: asphaltAggregate() };
  // ground is viewed at grazing angles: anisotropic trilinear sampling is the single most expensive thing on a fill-rate bound renderer
  for (const t of Object.values(tex)) { t.anisotropy = 1; t.minFilter = THREE.LinearMipmapNearestFilter; }
  const shadow = { value: null as THREE.DataTexture | null };
  const waterTime = { value: 0 };
  const shadowRect = { value: new THREE.Vector4() };
  const make = (variant: 'terrain' | 'area' | 'ribbon' | 'water', params: THREE.MeshLambertMaterialParameters) => {
    const m = new THREE.MeshLambertMaterial({ vertexColors: true, ...params });
    m.name = variant;
    const terrain = variant === 'terrain';
    const useVertexLight = vertexLight && (!light.terrainOnly || terrain);
    m.onBeforeCompile = (shader) => {
      if (useVertexLight) {
        Object.assign(shader.uniforms, vertexLight);
        shader.vertexShader = 'uniform vec3 groundSun, groundSunDir, groundSky, groundBounce; varying vec3 vGroundLight;\n'
          + shader.vertexShader.replace('#include <normal_vertex>', `#include <normal_vertex>
            vec3 n = normalize(mat3(modelMatrix) * normal);
            vGroundLight = groundSun * max(0.0, dot(n, groundSunDir)) + mix(groundBounce, groundSky, n.y * 0.5 + 0.5);
          `);
        shader.fragmentShader = 'varying vec3 vGroundLight;\n' + shader.fragmentShader.replace(
          'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;',
          'vec3 outgoingLight = vGroundLight * diffuseColor.rgb;',
        );
      }
      Object.entries(tex).forEach(([k, v]) => { shader.uniforms[k] = { value: v }; });
      shader.uniforms.uWaterTime = waterTime;
      shader.uniforms.tShadow = shadow; shader.uniforms.uShadowRect = shadowRect;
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
          float shade = texture2D(tShadow, (vWP.xz - uShadowRect.xy) * uShadowRect.zw).r;
          outgoingLight *= mix(vec3(1.0), vec3(0.46, 0.52, 0.62), shade);
          #include <opaque_fragment>
        `)
        // derivative bump only on the ribbons (paver/curb relief), and not on the low tier
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + (variant === 'ribbon' && !lowDetail ? ' normal = perturbBump(-vViewPosition, normal, gBump, faceDirection, 1.0);' : ''));
    };
    m.customProgramCacheKey = () => 'ground-' + variant + (lowDetail ? 'L' : '') + (useVertexLight ? '-vertex-light' : '') + '-v2';
    return m;
  };
  const offset = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
  const setShadows = (bake: ReturnType<typeof bakeGroundShadows>) => {
    shadow.value = bake.texture;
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
    setWaterTime: (t: number) => { waterTime.value = t; },
    terrain: make('terrain', dryGround),
    overlay: make('area', { ...dryGround, ...offset }),
    ribbon: make('ribbon', { ...offset, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
    water: make('water', { side: THREE.DoubleSide }),
    waterCut,
  };
}
