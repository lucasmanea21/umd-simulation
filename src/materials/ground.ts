// Ground materials: terrain and the draped overlay (areas, roads, paths) share one patched Lambert shader.
// Overlay triangles carry aFacA = (kind, across, along, halfWidth) and aFacB = (flags, 0, 0): kinds select grass / forest floor / paver /
// concrete / asphalt / water ..., `across` and `along` are metres in the ribbon frame (for areas: world x, z).
import * as THREE from 'three';
import { COMMON_GLSL } from './glsl';
import { asphaltTexture, concreteTexture, grassTexture, paverTexture } from './textures';

export const GROUND_KIND = { plain: 0, grass: 1, forest: 2, paver: 3, concrete: 4, asphalt: 5, parking: 6, water: 7, pitch: 8, track: 9, bare: 10 } as const;
/** flags: 1 centre line, 2 edge lines, 4 curb, 8 crosswalk-free */
export const GROUND_FLAG = { center: 1, edge: 2, curb: 4, solidCenter: 8 } as const;

const VERT_PARS = `attribute vec4 aFacA; attribute vec3 aFacB; varying vec4 vGA; varying vec3 vGB; varying vec3 vWP;\n`;
const FRAG_PARS = `varying vec4 vGA; varying vec3 vGB; varying vec3 vWP;
uniform sampler2D tGrass, tPaver, tConc, tAsph; uniform vec3 uSkyH, uSkyZ, uGround; uniform float uTerrain;
${COMMON_GLSL}
vec3 grassTone(vec2 w, vec3 base, out float bump) {
  vec4 a = texture2D(tGrass, w / 8.0), lo = texture2D(tGrass, w / 190.0);
#ifdef LOW_DETAIL
  vec4 b = a;
  float tone = 0.5 + (a.r - 0.5) * 1.3;
#else
  vec4 b = texture2D(tGrass, w.yx / 2.3 + 0.37);
  float tone = 0.5 + (a.r - 0.5) * 1.0 + (b.r - 0.5) * 0.6;
#endif
  float big = lo.b;                                                           // large-scale health variation (low-frequency channel, 190 m period)
  vec3 dry = vec3(1.16, 1.03, 0.72), lush = vec3(0.86, 1.04, 0.88);
  bump = (a.a - 0.5) * 0.05 + (b.a - 0.5) * 0.03;
  vec3 c = base * mix(lush, dry, smoothstep(0.35, 0.75, big)) * (0.62 + tone * 0.78);
  return mix(c, base * vec3(1.22, 1.2, 0.95), a.g * 0.35);               // clover / pale patches
}
`;
const FRAG_COLOR = `
  float gBump = 0.0;
  {
    vec3 base = vColor; vec2 w = vWP.xz; float kind = floor(vGA.x + 0.5);
    float dist = length(vViewPosition);
    float fw = max(fwidth(vGA.y), 1e-4);
    vec3 col = base;
    if (uTerrain > 0.5 || (kind > 0.5 && kind < 1.5)) {
      col = grassTone(w, base, gBump);
      float st = step(0.5, fract(dot(w, vec2(0.94, 0.34)) / 3.8));
      col *= 1.0 + (st - 0.5) * 0.07 * (1.0 - smoothstep(50.0, 130.0, dist)) * (uTerrain > 0.5 ? 0.0 : 1.0);
    } else if (kind < 2.5) {                                    // forest floor / scrub
      vec4 f1 = texture2D(tGrass, w / 5.0 + 0.3), f2 = texture2D(tGrass, w.yx / 1.7), f3 = texture2D(tGrass, w / 120.0);
      float n = f1.r * 0.55 + f2.r * 0.45;
      col = base * (0.45 + n * 0.9) * mix(vec3(1.0), vec3(1.25, 1.0, 0.7), f3.b);
    } else if (kind < 3.5) {                                    // brick paver path
      vec2 pu = vec2(vGA.z, vGA.y) / 1.6; vec4 t = texture2D(tPaver, pu);
      float hw = vGA.w, edge = abs(vGA.y);
      float border = fCov(edge - (hw - 0.22), fw);             // soldier course along both edges
      vec3 paver = mix(base * (0.62 + t.r * 0.8), vec3(0.45, 0.42, 0.38), t.g * 0.9);
      col = mix(paver, paver * vec3(0.78, 0.74, 0.72), border);
      gBump = t.a * 0.012 + border * 0.01;
    } else if (kind < 4.5) {                                    // concrete walk with curb edge
      vec2 cu = vec2(vGA.z, vGA.y) / 3.2; vec4 t = texture2D(tConc, cu);
      col = mix(base * (0.76 + t.r * 0.5), base * 0.6, t.g * 0.8);
      float edge = abs(vGA.y), hw = vGA.w;
      col *= 1.0 - 0.12 * fCov(edge - (hw - 0.12), fw);
      gBump = t.a * 0.008;
    } else if (kind < 6.5) {                                    // asphalt road or parking lot
      vec2 au = (kind < 5.5 ? vec2(vGA.z, vGA.y) : w) / 3.0; vec4 t = texture2D(tAsph, au);
      col = base * (0.55 + t.r * 0.95);
      gBump = t.a * 0.006;
      if (kind < 5.5) {
        float edge = abs(vGA.y), hw = vGA.w; int flags = int(vGB.x + 0.5);
        float curb = ((flags & 4) != 0) ? fCov(edge - (hw - 0.2), fw) : 0.0;
        col = mix(col, vec3(0.62, 0.61, 0.58) * (0.9 + t.r * 0.2), curb); gBump += curb * 0.1;
        if ((flags & 2) != 0) {                                 // white edge lines
          float el = fCov(abs(edge - (hw - 0.55)) - 0.075, fw);
          col = mix(col, vec3(0.82, 0.82, 0.78), el * 0.9);
        }
        if ((flags & 1) != 0) {                                 // centre line: dashed or double solid
          bool solid = (flags & 8) != 0;
          float dash = solid ? 1.0 : step(fract(vGA.z / 12.0), 0.33);
          float cl = solid ? max(fCov(abs(edge - 0.1) - 0.05, fw), 0.0) : fCov(edge - 0.07, fw);
          col = mix(col, vec3(0.86, 0.68, 0.14), cl * dash * 0.92);
        }
      } else {                                                  // parking bays are drawn as detail geometry; add oil stains
        col *= 0.92 + 0.12 * fNoise(w * 0.4);
      }
    } else if (kind < 7.5) {                                    // water: ripple + sky reflection
      float rip = fNoise(w * 0.9 + 3.0) * 0.5 + fNoise(w * 3.5) * 0.5;
      vec3 N0 = normalize(vNormal), Vv = normalize(vViewPosition);
      float fres = 0.1 + 0.75 * pow(1.0 - clamp(dot(N0, Vv), 0., 1.), 4.0);
      col = mix(base * (0.7 + rip * 0.4), fSky(inverseTransformDirection(reflect(-Vv, N0), viewMatrix)), fres);
    } else if (kind < 8.5) {                                    // sports pitch turf with strong mowing stripes
      col = grassTone(w, base, gBump);
      float st = step(0.5, fract(w.x / 5.0));
      col *= 1.0 + (st - 0.5) * 0.16 * (1.0 - smoothstep(60.0, 160.0, dist));
    } else if (kind < 9.5) {                                    // running track
      vec4 t = texture2D(tAsph, w / 2.0); col = base * (0.75 + t.r * 0.5);
    } else {                                                    // bare ground / sand
      vec4 t = texture2D(tGrass, w / 3.0); col = base * (0.6 + t.r * 0.8);
    }
    diffuseColor.rgb = col;
  }
`;

export function createGroundMaterials(sky: { horizon: THREE.Color; zenith: THREE.Color; ground: THREE.Color }, lowDetail = false) {
  const tex = { tGrass: grassTexture(), tPaver: paverTexture(), tConc: concreteTexture(), tAsph: asphaltTexture() };
  const make = (terrain: boolean, params: THREE.MeshLambertMaterialParameters) => {
    const m = new THREE.MeshLambertMaterial({ vertexColors: true, ...params });
    m.name = terrain ? 'terrain' : 'overlay';
    m.onBeforeCompile = (shader) => {
      Object.entries(tex).forEach(([k, v]) => { shader.uniforms[k] = { value: v }; });
      shader.uniforms.uSkyH = { value: sky.horizon }; shader.uniforms.uSkyZ = { value: sky.zenith }; shader.uniforms.uGround = { value: sky.ground };
      shader.uniforms.uTerrain = { value: terrain ? 1 : 0 };
      shader.vertexShader = shader.vertexShader
        .replace('void main() {', VERT_PARS + (terrain ? '' : '') + 'void main() {')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n vGA = ' + (terrain ? 'vec4(1.0, 0.0, 0.0, 0.0)' : 'aFacA') + '; vGB = ' + (terrain ? 'vec3(0.0)' : 'aFacB') + '; vWP = (modelMatrix * vec4(position, 1.0)).xyz;');
      if (terrain) shader.vertexShader = shader.vertexShader.replace('attribute vec4 aFacA; attribute vec3 aFacB;', '');
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', (lowDetail ? '#define LOW_DETAIL\n' : '') + FRAG_PARS + '\nvoid main() {')
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + FRAG_COLOR)
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + (lowDetail ? '' : ' if (uTerrain < 0.5) normal = perturbBump(-vViewPosition, normal, gBump, faceDirection, 1.0);'));
    };
    m.customProgramCacheKey = () => 'ground-' + (terrain ? 't' : 'o') + (lowDetail ? 'L' : '') + '-v1';
    return m;
  };
  return { terrain: make(true, {}), overlay: make(false, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }) };
}
