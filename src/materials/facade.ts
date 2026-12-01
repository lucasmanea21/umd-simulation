// Generic-building wall/roof material: one shared MeshStandardMaterial whose fragment shader draws the facade from per-vertex
// parameters (bay width, floor height, wall height, style, door bay) in metre coordinates. No extra geometry per window.
//   aFacA = (bayWidth, floorHeight, wallHeight, style)   aFacB = (doorBay, seed, edgeLength)   uv = (metres along edge, metres above base)
// Styles: 0 brick + stone trim (traditional) · 1 brick + concrete bands (modern) · 2 precast panels · 3 glass curtain wall ·
//         4 parking structure · 5 low-slope roof · 6 slate/shingle roof · 7 rooftop equipment · 8 plain brick (uv in metres) · 9 plain/flat colour · 10 hedge.
import * as THREE from 'three';
import { COMMON_GLSL } from './glsl';
import { brickTexture, flatRoofTexture, shingleTexture, stoneTexture } from './textures';

export const FAC_STYLE = { brickTrad: 0, brickModern: 1, precast: 2, glass: 3, garage: 4, flatRoof: 5, shingle: 6, equipment: 7, plainBrick: 8, plain: 9 } as const;

export const FACADE_GLSL_VERT = /* glsl */ `
attribute vec4 aFacA; attribute vec3 aFacB;
flat varying vec4 vFacA; flat varying vec3 vFacB; varying vec3 vWPos; varying vec2 vFUv;
`;

const FRAG_PARS = /* glsl */ `
flat varying vec4 vFacA; flat varying vec3 vFacB; varying vec3 vWPos; varying vec2 vFUv;
uniform sampler2D tBrick, tStone, tShingle, tFlat;
uniform vec3 uSkyH, uSkyZ, uGround; uniform float uFar;
${COMMON_GLSL}
`;

// Runs in place of <color_fragment>. Writes diffuseColor.rgb, fRough, fMetal, fBump.
const FRAG_COLOR = /* glsl */ `
  float fRough = 0.9, fMetal = 0.0, fBump = 0.0;
  {
    vec3 tint = vColor;
    float style = floor(vFacA.w + 0.5);
    float variant = 0.0;                                   // 11 = glass with copper spandrels, 12 = brick with cream courses
    if (style > 10.5 && style < 11.5) { style = 3.0; variant = 1.0; } else if (style > 11.5) { style = 1.0; variant = 2.0; }
    float seed = vFacB.y;
    vec2 q = vFUv;
    vec3 col = tint;
    float fdist = length(vViewPosition);
    if (fdist > uFar) {
      // beyond the detail range: flat tint with a cheap window-band hint (no texture fetches, no bump)
      col = tint * 0.9;
      if (style < 4.5) {
        float bw = max(vFacA.x, 0.5), fh = max(vFacA.y, 1.5);
        vec2 f = vec2(fract(q.x / bw), fract(q.y / fh));
        float win = step(0.3, f.x) * step(f.x, 0.7) * step(0.3, f.y) * step(f.y, 0.72) * step(2.6, vFacA.z) * step(1.6, bw);
        col *= 1.0 - (style > 2.5 ? 0.35 : 0.5) * win;
      }
    } else if (style > 4.5 && style < 7.5) {
      // roofs and equipment: world-projected
      vec2 w = vWPos.xz;
      if (style < 5.5) {
        vec4 t = texture2D(tFlat, w / 3.2 + seed);
        col = mix(tint * (0.65 + t.r * 0.8), tint * 0.5, t.g * 0.7); fBump = (t.a - 0.4) * 0.02; fRough = 0.95;
      } else if (style < 6.5) {
        vec4 t = texture2D(tShingle, w / 1.2 + seed);
        col = mix(tint * (0.55 + t.r * 0.95), tint * 0.35, t.g * 0.75); fBump = t.a * 0.03; fRough = 0.8;
      } else {
        vec2 e = vec2(vWPos.x + vWPos.z, vWPos.y);
        float rib = step(0.5, fract(e.x * 2.5)) * 0.1;
        col = tint * (0.85 + rib); fRough = 0.55; fMetal = 0.35; fBump = rib * 0.03;
      }
    } else if (style > 7.5 && style < 8.5) {
      vec4 t = texture2D(tBrick, (q + vec2(seed * 1.37, 0.)) / vec2(1.8, 0.9));
      col = mix(tint * (0.65 + t.r * 0.7), vec3(0.62, 0.59, 0.53), t.g); fBump = t.a * 0.012;
    } else if (style > 9.5) {
      // clipped hedge: layered leaf noise in world space
      vec3 hp = vWPos; float n = fNoise(hp.xz * 6.0 + hp.y * 3.0) * 0.5 + fNoise(hp.xz * 17.0 + hp.y * 9.0) * 0.35 + fNoise(hp.xz * 41.0 + hp.y * 21.0) * 0.15;
      col = tint * (0.55 + n * 0.95); fRough = 1.0; fBump = n * 0.08;
    } else if (style > 8.5) {
      col = tint * (0.9 + fNoise(vWPos.xz * 0.7) * 0.2);
    } else {
      float bayW = max(vFacA.x, 0.5), floorH = max(vFacA.y, 1.5), wallH = vFacA.z, len = vFacB.z;
      float fw = max(fwidth(q.x) + fwidth(q.y), 1e-4);
      float bay = floor(q.x / bayW), bu = q.x - (bay + 0.5) * bayW;
      float nF = max(1., floor(wallH / floorH + 0.5));
      float fl = min(floor(q.y / floorH), nF - 1.), fv = q.y - fl * floorH;
      bool isDoorBay = abs(bay - vFacB.x) < 0.5 && fl < 0.5;
      vec3 wallCol; float wallBump = 0.0;
      // masonry base colour
      vec4 bt = texture2D(tBrick, (q + vec2(seed * 1.37, 0.)) / vec2(1.8, 0.9));
      vec4 st = texture2D(tStone, (q + vec2(seed * 0.71, 0.)) / vec2(1.2, 1.2));
      vec3 limestone = vec3(0.62, 0.58, 0.50) * (0.8 + st.r * 0.5);
      limestone = mix(limestone, limestone * 0.72, st.g);
      vec3 brickCol = mix(tint * (0.62 + bt.r * 0.76), vec3(0.64, 0.61, 0.55) * (0.9 + 0.2 * bt.b), bt.g);
      vec3 panelCol = mix(tint * (0.78 + st.r * 0.45), tint * 0.5, st.g);
      bool brick = style < 1.5;
      wallCol = brick ? brickCol : (style < 2.5 ? mix(brickCol, brickCol, 0.) : panelCol);
      wallBump = brick ? bt.a * 0.012 : st.a * 0.01;
      if (style > 0.5 && style < 1.5) wallCol = brickCol;
      // large-scale weathering and rain streaks
      float wea = fNoise(q * vec2(0.35, 0.18) + seed) ;
      wallCol *= 0.9 + 0.2 * wea;
      vec3 trimCol = vec3(0.80, 0.77, 0.70) * (0.92 + 0.12 * st.r);
      vec3 glassCol = vec3(0.0); float glassMask = 0.0, frameMask = 0.0, trimMask = 0.0, recess = 0.0, shade = 1.0, concMask = 0.0;
      bool hasWin = bayW > 1.6 && len > 2.0 && wallH > 2.6;
      float wl = 0., wh = 0., sill = 0.;
      if (style < 0.5) { // traditional
        wl = clamp(bayW * 0.38, 0.8, 1.3); wh = clamp(floorH * 0.46, 1.1, 1.9); sill = floorH * (fl < 0.5 ? 0.30 : 0.28);
        if (nF > 1. && fl > nF - 1.5 && wallH > 9.) wh *= 0.9;
        if (hasWin && !isDoorBay) {
          vec2 wc = vec2(bu, fv - sill - wh * .5);
          float dW = fSdBox(wc, vec2(wl * .5, wh * .5));
          glassMask = fCov(dW + 0.07, fw);                      // glass inside the sash
          frameMask = fCov(dW, fw) * (1. - glassMask);          // white sash frame
          vec2 pc = (wc + vec2(wl, wh) * .5) / vec2(wl, wh);
          float dm = min((0.5 - abs(fract(pc.x * 2.) - .5)) * wl / 2., (0.5 - abs(fract(pc.y * 3.) - .5)) * wh / 3.);
          frameMask = max(frameMask, glassMask * fCov(dm - 0.014, fw));
          glassMask *= (1. - fCov(dm - 0.014, fw));
          trimMask = max(fCov(fSdBox(wc, vec2(wl * .5 + 0.10, wh * .5 + 0.10)), fw), fCov(fSdBox(vec2(bu, fv - sill - wh - 0.12), vec2(wl * .5 + 0.2, 0.12)), fw));
          trimMask = max(trimMask, fCov(fSdBox(vec2(bu, fv - sill + 0.02), vec2(wl * .5 + 0.14, 0.06)), fw));
          recess = max(recess, fCov(dW + 0.03, fw));
          shade = 1.0 - 0.45 * fCov(dW + 0.05, fw) * smoothstep(0.0, 0.4, (wc.y + wh * .5) / wh) * 0.0;
        }
        // string course at each floor line, cornice, base course
        float fline = min(fv, floorH - fv);
        if (nF > 1. && fl > 0.5 && fv < 0.13) trimMask = max(trimMask, 1.0);
        if (nF > 1. && fl < nF - 1.5 && floorH - fv < 0.13) trimMask = max(trimMask, 1.0);
        if (q.y > wallH - 0.55 && q.y <= wallH) trimMask = 1.0;
        if (q.y > wallH - 0.66 && q.y <= wallH - 0.55) shade *= 0.55;
        if (q.y < 0.85) { trimMask = 1.0; limestone *= 0.78; }
        if (q.y >= 0.85 && q.y < 0.97) trimMask = 1.0;
        // quoins
        float eu = min(q.x, len - q.x);
        if (len > 6. && eu < 0.45 && q.y > 0.97 && q.y < wallH - 0.66 && fract(q.y / 0.8) < 0.5) trimMask = max(trimMask, 1.);
      } else if (style < 1.5) { // modern brick: wide ribbon windows between concrete bands
        wl = bayW * 0.76; wh = floorH * 0.5; sill = floorH * 0.26;
        float band = fCov(abs(fv - 0.12) - 0.19, fw);          // concrete band at the floor line
        if (nF > 1. && fl > 0.5 || (fl < 0.5 && false)) concMask = max(concMask, band);
        if (hasWin && !isDoorBay) {
          vec2 wc = vec2(bu, fv - sill - wh * .5);
          float dW = fSdBox(wc, vec2(wl * .5, wh * .5));
          glassMask = fCov(dW + 0.06, fw); frameMask = fCov(dW, fw) * (1. - glassMask);
          frameMask = max(frameMask, glassMask * fCov(abs(bu) - 0.025, fw));
          glassMask *= 1. - fCov(abs(bu) - 0.025, fw);
          concMask = max(concMask, fCov(fSdBox(vec2(bu, fv - sill + 0.03), vec2(wl * .5 + 0.06, 0.05)), fw));
          recess = fCov(dW + 0.03, fw);
        }
        if (q.y > wallH - 0.45) concMask = 1.;
        if (q.y < 0.6) concMask = 1.;
      } else if (style < 2.5) { // precast panel grid
        wl = bayW * 0.46; wh = floorH * 0.52; sill = floorH * 0.26;
        if (hasWin && !isDoorBay) {
          vec2 wc = vec2(bu, fv - sill - wh * .5);
          float dW = fSdBox(wc, vec2(wl * .5, wh * .5));
          glassMask = fCov(dW + 0.07, fw); frameMask = fCov(dW, fw) * (1. - glassMask);
          trimMask = fCov(fSdBox(wc, vec2(wl * .5 + 0.14, wh * .5 + 0.14)), fw);
          recess = fCov(dW + 0.04, fw);
        }
        if (q.y > wallH - 0.4) trimMask = 1.;
        if (q.y < 0.5) concMask = 1.;
      } else if (style < 3.5) { // curtain wall
        float spand = 0.95;
        float mv = fCov(abs(bu) - 0.045, fw), mh = fCov(abs(fv - spand) - 0.04, fw);
        float spandrel = fCov(fv - spand + 0.02, fw) * 0. + step(fv, spand);
        glassMask = (1. - spandrel) * (1. - max(mv, mh)); frameMask = max(mv, mh) * (1. - spandrel);
        concMask = spandrel; // tinted opaque spandrel
        wallCol = variant > 0.5 && variant < 1.5 ? vec3(0.42, 0.17, 0.09) * (0.85 + 0.3 * st.r) : tint * 0.45; wallBump = variant > 0.5 && variant < 1.5 ? 0.04 * spandrel : 0.;
        if (q.y > wallH - 0.35 || q.y < 0.45) { glassMask = 0.; frameMask = 1.; }
        if (isDoorBay) { glassMask = max(glassMask, step(0.5, 1. - concMask)); }
      } else { // parking structure: open decks with slabs and columns
        float slab = fCov(abs(fv - 0.28) - 0.28, fw);
        float colm = fCov(abs(bu) - 0.22, fw);
        float rail = fCov(abs(fv - 1.0) - 0.05, fw);
        concMask = max(max(slab, colm), rail * 0.8);
        wallCol = tint; glassMask = 0.; wallBump = 0.;
        shade = mix(0.28 + 0.1 * fH21(vec2(bay, fl) + seed), 1., concMask);
        if (q.y < 0.3) concMask = 1.;
      }
      // door bay (ground floor): recessed opening with stone surround and glazing
      if (isDoorBay && hasWin && style < 3.5 && style > -0.5) {
        float dw = 0.95, dh = 2.55;
        vec2 dc = vec2(bu, q.y - dh * .5);
        float dD = fSdBox(dc, vec2(dw, dh * .5));
        float sur = fCov(fSdBox(dc, vec2(dw + 0.22, dh * .5 + 0.22)), fw);
        float doorM = fCov(dD, fw);
        trimMask = max(trimMask, sur * (style < 0.5 ? 1. : 0.));
        concMask = max(concMask, sur * (style < 0.5 ? 0. : 1.));
        glassMask = max(glassMask, doorM * step(0.0, abs(bu) - 0.02));
        frameMask = max(frameMask, doorM * (1. - fCov(abs(bu) - 0.03, fw)) * 0. + doorM * fCov(abs(bu) - 0.03, fw) * 0.);
        float transom = fCov(abs(q.y - 2.05) - 0.03, fw) * doorM; frameMask = max(frameMask, transom);
        glassMask *= 1. - transom;
        recess = max(recess, doorM);
      }
      vec3 concCol = (variant > 1.5 ? vec3(0.72, 0.63, 0.42) : vec3(0.60, 0.59, 0.56)) * (0.85 + st.r * 0.35);
      if (variant > 1.5 && style < 1.5) concMask = max(concMask, step(fract(q.y / 1.2), 0.2));
      col = wallCol;
      col = mix(col, limestone * (0.9 + 0.2 * wea), trimMask);
      col = mix(col, concCol, concMask);
      col *= shade;
      // dirt streak below openings, ground splash
      col *= 1.0 - 0.18 * smoothstep(0.7, 0.0, q.y) - 0.12 * recess * 0.0;
      // glass: dark interior blended with a reflected sky gradient (fresnel)
      vec3 N0 = normalize(vNormal), Vv = normalize(vViewPosition);
      float ndv = clamp(dot(N0, Vv), 0., 1.);
      vec3 Rw = inverseTransformDirection(reflect(-Vv, N0), viewMatrix);
      float fres = 0.16 + 0.62 * pow(1. - ndv, 3.);
      float rnd = fH21(vec2(bay * 1.7 + fl * 5.3, seed));
      vec3 interior = mix(vec3(0.025, 0.04, 0.055), vec3(0.11, 0.12, 0.13), step(0.78, rnd) * 0.8);
      if (style > 2.5 && style < 3.5) interior = tint * 0.5 + vec3(0.02);
      vec3 gl = mix(interior, fSky(Rw) * (style > 2.5 && style < 3.5 ? 1.05 : 0.9), fres + (style > 2.5 && style < 3.5 ? 0.18 : 0.));
      col = mix(col, vec3(0.88, 0.87, 0.82) * (style < 0.5 ? 1. : 0.),  frameMask * (style < 0.5 ? 1. : 0.));
      col = mix(col, vec3(0.13, 0.14, 0.15), frameMask * (style < 0.5 ? 0. : 1.));
      col = mix(col, gl, glassMask);
      fRough = mix(0.9, 0.08, glassMask); fMetal = glassMask * 0.0;
      float wallRelief = wallBump * (1. - max(trimMask, max(concMask, glassMask)));
      fBump = wallRelief - 0.09 * recess + 0.02 * trimMask + 0.012 * concMask + 0.006 * frameMask;
    }
    diffuseColor.rgb = col;
  }
`;

export interface FacadeMaterial extends THREE.MeshStandardMaterial { userData: { facade: true } }

export function createFacadeMaterial(sky: { horizon: THREE.Color; zenith: THREE.Color; ground: THREE.Color }, lite = false, farDetail = 110, lowBump = false) {
  const brick = brickTexture(), stone = stoneTexture(), shingle = shingleTexture(), flat = flatRoofTexture();
  const mat = (lite ? new THREE.MeshLambertMaterial({ vertexColors: true }) : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 })) as THREE.MeshStandardMaterial;
  mat.name = 'facade';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.tBrick = { value: brick }; shader.uniforms.tStone = { value: stone };
    shader.uniforms.tShingle = { value: shingle }; shader.uniforms.tFlat = { value: flat };
    shader.uniforms.uFar = { value: farDetail }; shader.uniforms.uSkyH = { value: sky.horizon }; shader.uniforms.uSkyZ = { value: sky.zenith }; shader.uniforms.uGround = { value: sky.ground };
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', FACADE_GLSL_VERT + '\nvoid main() {')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vFacA = aFacA; vFacB = aFacB; vFUv = uv; vWPos = (modelMatrix * vec4(position, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', FRAG_PARS + '\nvoid main() {')
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + FRAG_COLOR)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = fRough;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n metalnessFactor = fMetal;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + (lowBump ? '' : ' if (length(vViewPosition) < uFar) normal = perturbBump(-vViewPosition, normal, fBump, faceDirection, 1.0);'));
  };
  mat.customProgramCacheKey = () => 'facade-v2' + (lite ? 'L' : '');
  return mat;
}
