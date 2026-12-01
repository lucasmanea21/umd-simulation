// Ground materials. Three patched Lambert shaders, split so the cheap, screen-filling ones stay cheap:
//   terrain  - turf: vertex colour x per-vertex lawn tint x one detail fetch, only within `near` metres
//   area     - draped areas (lawns, woods, pitches, water, parking): same as terrain plus a water branch
//   ribbon   - roads and paths (paver / concrete / asphalt): detail fetch near, curbs, edge lines and centre lines drawn analytically
// Triangles carry aFacA = (kind, across, along, halfWidth) and aFacB = (flags, 0, 0). Distance fade (`vNear`) and large-scale lawn tint
// use fragment distance and interpolated vertex tint, respectively.
import * as THREE from 'three';
import { COMMON_GLSL } from './glsl';
import { concreteTexture, grassTexture, paverTexture } from './textures';
import { asphaltAggregate } from './groundTextures';
import type { bakeGroundShadows } from '../perf/ground-shadows';

export const GROUND_KIND = { plain: 0, grass: 1, forest: 2, paver: 3, concrete: 4, asphalt: 5, parking: 6, water: 7, pitch: 8, track: 9, bare: 10, curb: 11 } as const;
/** Marking flags carried by road triangles. */
export const GROUND_FLAG = { center: 1, edge: 2, solidCenter: 8, lanes: 16 } as const;
/** Kinds drawn by the ribbon shader (the rest go to the terrain-like area shader). */
export const isRibbonKind = (k: number) => k === GROUND_KIND.paver || k === GROUND_KIND.concrete || k === GROUND_KIND.asphalt || k === GROUND_KIND.curb;

const VERT_PARS = `attribute vec4 aFacA; attribute vec3 aFacB; varying vec4 vGA; varying vec3 vGB; varying vec3 vWP; varying vec3 vTint; uniform vec2 uNear;\n`;
const VERT_NEAR = `#include <project_vertex>
 { vec2 q = vWP.xz; float big = 0.5 + 0.3 * sin(q.x * 0.037 + 1.7 * sin(q.y * 0.021)) + 0.2 * sin(q.y * 0.049 + q.x * 0.013);
   vTint = mix(vec3(0.83, 0.91, 0.95), vec3(1.08, 1.02, 0.91), smoothstep(0.3, 0.7, big)); }`;
const FRAG_PARS = `varying vec4 vGA; varying vec3 vGB; varying vec3 vWP; varying vec3 vTint; uniform vec2 uNear;
uniform sampler2D tGrass, tPaver, tConc, tAsph, tShadow; uniform vec4 uShadowRect; uniform vec3 uSkyH, uSkyZ, uGround;
${COMMON_GLSL}
`;
const FRAG_AREA = `
  float vNear = 1.0 - smoothstep(uNear.x, uNear.y, length(vViewPosition));
  float gBump = 0.0;
  {
    vec3 base = vColor; float kind = vGA.x; vec3 col = base * vTint; float tone = 0.5;
    if (vNear > 0.0) {
      vec4 a = texture2D(tGrass, vWP.xz / 8.0);
      float t = (a.r - 0.5) * 1.3;
#ifndef LOW_DETAIL
      if (vNear > 0.95) t += (texture2D(tGrass, vWP.zx / 2.3 + 0.37).r - 0.5) * 0.6;
#endif
      tone = 0.5 + t * vNear; col += base * a.g * 0.07 * vNear;
    }
    col *= 0.62 + tone * 0.78;
    if (kind > 6.5 && kind < 7.5) {                             // water: sky reflection with a cheap ripple
      vec3 N0 = normalize(vNormal), Vv = normalize(vViewPosition);
      float fres = 0.1 + 0.75 * pow(1.0 - clamp(dot(N0, Vv), 0., 1.), 4.0);
      col = mix(base * (0.85 + 0.3 * sin(vWP.x * 1.7 + sin(vWP.z * 1.3) * 2.0)), fSky(inverseTransformDirection(reflect(-Vv, N0), viewMatrix)), fres);
    } else if (kind > 0.5 && kind < 1.5) {
      // Alternating mower passes, muted in the distance and broken by the broad terrain tint.
      float stripe = smoothstep(-0.25, 0.25, sin((vWP.z + 0.035 * vWP.x) * 0.71));
      col *= mix(0.96, 1.045, stripe);
    } else if (kind > 7.5 && kind < 8.5) {                      // pitch: mowing stripes
      col *= 1.0 + (step(0.5, fract(vWP.x / 5.0)) - 0.5) * 0.16 * (0.4 + 0.6 * vNear);
    }
    diffuseColor.rgb = col;
  }
`;
const FRAG_RIBBON = `
  float vNear = 1.0 - smoothstep(uNear.x, uNear.y, length(vViewPosition));
  float gBump = 0.0;
  {
    vec3 base = vColor; float kind = vGA.x, near = vNear;
    float hw = vGA.w, edge = abs(vGA.y), fw = max(fwidth(vGA.y), 1e-4);
    vec3 col = base * 0.95;
    if (kind > 10.5) {
      col = base;
    } else if (kind < 3.5) {                                           // brick paver path: soldier-course border
      if (near > 0.0) { vec4 t = texture2D(tPaver, vec2(vGA.z, vGA.y) / 0.8); col = mix(col, mix(base * (0.62 + t.r * 0.8), vec3(0.45, 0.42, 0.38), t.g * 0.9), near); gBump = t.a * 0.012 * near; }
      col = mix(col, col * vec3(0.78, 0.74, 0.72), fCov((hw - 0.14) - edge, fw));
    } else if (kind < 4.5) {                                    // concrete walk with joints and a darker edge
      if (near > 0.0) { vec4 t = texture2D(tConc, vec2(vGA.z, vGA.y) / 3.2); col = mix(col, mix(base * (0.76 + t.r * 0.5), base * 0.6, t.g * 0.8), near); gBump = t.a * 0.008 * near; }
      col *= 1.0 - 0.12 * fCov((hw - 0.08) - edge, fw);
    } else {                                                    // asphalt road: aggregate, curb, edge lines, centre line
      col = base * 0.58;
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

export function createGroundMaterials(sky: { horizon: THREE.Color; zenith: THREE.Color; ground: THREE.Color }, lowDetail = false, near: [number, number] = [60, 115]) {
  const tex = { tGrass: grassTexture(), tPaver: paverTexture(), tConc: concreteTexture(), tAsph: asphaltAggregate() };
  // ground is viewed at grazing angles: anisotropic trilinear sampling is the single most expensive thing on a fill-rate bound renderer
  for (const t of Object.values(tex)) { t.anisotropy = 1; t.minFilter = THREE.LinearMipmapNearestFilter; t.needsUpdate = true; }
  const shadow = { value: null as THREE.DataTexture | null };
  const shadowRect = { value: new THREE.Vector4() };
  const make = (variant: 'terrain' | 'area' | 'ribbon', params: THREE.MeshLambertMaterialParameters) => {
    const m = new THREE.MeshLambertMaterial({ vertexColors: true, ...params });
    m.name = variant;
    const terrain = variant === 'terrain';
    m.onBeforeCompile = (shader) => {
      Object.entries(tex).forEach(([k, v]) => { shader.uniforms[k] = { value: v }; });
      shader.uniforms.tShadow = shadow; shader.uniforms.uShadowRect = shadowRect;
      shader.uniforms.uSkyH = { value: sky.horizon }; shader.uniforms.uSkyZ = { value: sky.zenith }; shader.uniforms.uGround = { value: sky.ground };
      shader.uniforms.uNear = { value: new THREE.Vector2(near[0], near[1]) };
      shader.vertexShader = shader.vertexShader
        .replace('void main() {', VERT_PARS + 'void main() {')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n vGA = ' + (terrain ? 'vec4(1.0, 0.0, 0.0, 0.0)' : 'aFacA') + '; vGB = ' + (terrain ? 'vec3(0.0)' : 'aFacB') + '; vWP = (modelMatrix * vec4(position, 1.0)).xyz;')
        .replace('#include <project_vertex>', VERT_NEAR);
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', (lowDetail ? '#define LOW_DETAIL\n' : '') + FRAG_PARS + '\nvoid main() {')
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + (variant === 'ribbon' ? FRAG_RIBBON : FRAG_AREA))
        .replace('#include <opaque_fragment>', `
          float shade = texture2D(tShadow, (vWP.xz - uShadowRect.xy) * uShadowRect.zw).r;
          outgoingLight *= mix(vec3(1.0), vec3(0.46, 0.52, 0.62), shade);
          #include <opaque_fragment>
        `)
        // derivative bump only on the ribbons (paver/curb relief), and not on the low tier
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + (variant === 'ribbon' && !lowDetail ? ' normal = perturbBump(-vViewPosition, normal, gBump, faceDirection, 1.0);' : ''));
    };
    m.customProgramCacheKey = () => 'ground-' + variant + (lowDetail ? 'L' : '') + '-v2';
    return m;
  };
  const offset = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
  const setShadows = (bake: ReturnType<typeof bakeGroundShadows>) => {
    shadow.value = bake.texture;
    shadowRect.value.copy(bake.rect);
  };
  return { setShadows, terrain: make('terrain', {}), overlay: make('area', offset), ribbon: make('ribbon', { ...offset, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }) };
}
