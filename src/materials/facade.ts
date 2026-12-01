// Generic-building wall/roof material: one shared material whose fragment shader draws the facade from per-vertex parameters
// (bay width, floor height, wall height, style, door bay) in metre coordinates. Geometry (src/buildings.ts, src/buildings/*)
// supplies walls, plinth and cornice bands, pitched roofs, dormers and doors; the shader adds masonry, windows and trim.
//   aFacA = (bayWidth, floorHeight, wallHeight, style)
//   aFacB = (doorBay [ground-floor window suppressed; the door itself is geometry], seed + 1000 * plinth decimetres, edgeLength)
//   aGround = local ground above the wall base (m) at the vertex, interpolated along the wall (-1000: no ground contact)
//   uv = (metres along the edge, metres above the wall base); roofs: (metres along the eave, metres up the slope)
// Styles: 0 Georgian brick + stone trim · 1 modern brick + concrete bands · 2 precast panels · 3 glass curtain wall ·
//   4 parking structure · 5 low-slope roof · 6 slate/shingle roof · 7 rooftop equipment · 8 plain brick · 9 plain colour ·
//   10 hedge · 11 glass with copper spandrels · 12 brick with cream courses · 13 residence-hall brick (punched 1/1 windows) ·
//   14 stone / painted trim (cornices, plinth caps, fascias).
// Masonry, slate and stone are CC0 photo textures (src/materials/buildingTextures.ts) recoloured per building by (tint / mean albedo).
// Windows: a recessed sash (parallax offset of the glass plane, lit sill, shaded head and jambs), muntins, stone sill and lintel.
// All of it is a procedural estimate; nothing per window is surveyed.
import * as THREE from 'three';
import { COMMON_GLSL } from './glsl';
import { flatRoofTexture, stoneTexture } from './textures';
import { BUILDING_TEXTURE_REF, buildingTexture } from './buildingTextures';

export const FAC_STYLE = { brickTrad: 0, brickModern: 1, precast: 2, glass: 3, garage: 4, flatRoof: 5, shingle: 6, equipment: 7, plainBrick: 8, plain: 9, hedge: 10, copperGlass: 11, creamBrick: 12, dorm: 13, trim: 14 } as const;

export const FACADE_GLSL_VERT = /* glsl */ `
attribute vec4 aFacA; attribute vec3 aFacB; attribute float aGround;
flat varying vec4 vFacA; flat varying vec3 vFacB; varying vec3 vWPos; varying vec2 vFUv; varying float vGround;
`;

const FRAG_PARS = /* glsl */ `
flat varying vec4 vFacA; flat varying vec3 vFacB; varying vec3 vWPos; varying vec2 vFUv; varying float vGround;
uniform sampler2D tBrickA, tBrickH, tSlateA, tStoneA, tStone, tFlat;
uniform vec3 uSkyH, uSkyZ, uGround, uBrickRef, uSlateRef, uStoneRef; uniform float uFar;
${COMMON_GLSL}
// Recessed window seen through the wall plane. wc: point relative to the opening centre (m), hs: half size,
// vt: view direction in wall space (x along the wall, y up, z out of the wall), depth: recess (m).
// Returns rgb and the opening coverage in .a.
vec4 fWindow(vec2 wc, vec2 hs, vec3 vt, float depth, vec2 panes, float rail, vec3 frameCol, vec3 revealCol, vec3 glassCol, float blind, float fw) {
  float open = fCov(fSdBox(wc, hs), fw);
  if (open <= 0.0) return vec4(0.0);
  vec2 g = wc - vt.xy / max(vt.z, 0.22) * depth;            // where the eye ray meets the sash plane
  float onSash = fCov(fSdBox(g, hs), fw * 1.5);
  // reveal: head (shaded), sill (sky-lit), jambs
  float rv = g.y > hs.y ? 0.42 : (g.y < -hs.y ? 1.08 : 0.66);
  vec3 col = revealCol * rv;
  // sash: outer frame, muntin grid, meeting rail
  float frame = 1.0 - fCov(fSdBox(g, hs - vec2(0.065)), fw);
  vec2 pc = (g + hs) / (2.0 * hs) * panes;
  vec2 dm = abs(pc - floor(pc + 0.5)) * (2.0 * hs) / panes;  // metres to the nearest muntin line
  float mun = (panes.x > 1.5 ? fCov(dm.x - 0.016, fw) : 0.0) + (panes.y > 1.5 ? fCov(dm.y - 0.016, fw) : 0.0);
  float railM = rail > 0.5 ? fCov(abs(g.y) - 0.03, fw) : 0.0;
  // glass: darker under the head (shadow), optional blind in the upper part
  vec3 gl = glassCol * (0.72 + 0.28 * smoothstep(hs.y, hs.y - 0.45, g.y));
  float bl = step(hs.y - blind * 2.0 * hs.y, g.y) * step(0.01, blind);
  gl = mix(gl, vec3(0.62, 0.58, 0.5) * (0.85 + 0.15 * step(0.5, fract(g.y * 22.0))), bl);
  vec3 sash = mix(gl, frameCol, clamp(frame + mun + railM, 0.0, 1.0));
  col = mix(col, sash, onSash);
  return vec4(col, open);
}
`;

// Runs in place of <color_fragment>. Writes diffuseColor.rgb, fRough, fMetal, fBump.
const FRAG_COLOR = /* glsl */ `
  float fRough = 0.9, fMetal = 0.0, fBump = 0.0;
  {
    vec3 tint = vColor;
    float style = floor(vFacA.w + 0.5);
    float variant = 0.0;                                  // 1 copper spandrels, 2 cream courses, 3 residence hall
    if (style > 10.5 && style < 11.5) { style = 3.0; variant = 1.0; }
    else if (style > 11.5 && style < 12.5) { style = 1.0; variant = 2.0; }
    else if (style > 12.5 && style < 13.5) { style = 0.0; variant = 3.0; }
    float plinth = floor(vFacB.y / 1000.0) * 0.1, seed = mod(vFacB.y, 1000.0);
    vec2 q = vFUv;
    vec3 col = tint;
    float fdist = length(vViewPosition);
    bool near = fdist < uFar;
    float ao = mix(0.6, 1.0, clamp((q.y - vGround) / 1.5, 0.0, 1.0));
    if (style > 4.5 && style < 7.5) {
      vec2 w = vWPos.xz;
      if (style < 5.5) {
        vec4 t = texture2D(tFlat, w / 3.2 + seed);
        col = mix(tint * (0.65 + t.r * 0.8), tint * 0.5, t.g * 0.7); fBump = (t.a - 0.4) * 0.02; fRough = 0.95;
      } else if (style < 6.5) {
        vec2 sq = q.x == 0.04 && q.y == 0.04 ? w : q;          // slate rows run along the eave when the roof has uvs
        vec3 a = near ? texture2D(tSlateA, sq / 1.6 + seed * 0.13).rgb : uSlateRef;
        col = a / uSlateRef * tint; fRough = 0.7;
      } else {
        vec2 e = vec2(vWPos.x + vWPos.z, vWPos.y);
        float rib = step(0.5, fract(e.x * 2.5)) * 0.1;
        col = tint * (0.85 + rib); fRough = 0.55; fMetal = 0.35; fBump = rib * 0.03;
      }
    } else if (style > 7.5 && style < 8.5) {
      if (near) {
        vec2 bq = q / 1.6 + vec2(seed * 0.37, 0.0);
        vec3 a = texture2D(tBrickA, bq).rgb; float h = texture2D(tBrickH, bq).r;
        col = mix(a / uBrickRef * tint, a * 0.95, 1.0 - smoothstep(0.62, 0.72, h));
        fBump = (h - 0.6) * 0.03;
      } else col = mix(tint, vec3(0.42, 0.34, 0.26), 0.13);
      col *= ao;
    } else if (style > 13.5) {
      vec3 a = near ? texture2D(tStoneA, vWPos.xz * 0.3 + vWPos.y * 0.37) .rgb : uStoneRef;
      col = tint * mix(vec3(1.0), a / uStoneRef, 0.45) * ao;
    } else if (style > 9.5) {
      vec3 hp = vWPos; float n = fNoise(hp.xz * 6.0 + hp.y * 3.0) * 0.5 + fNoise(hp.xz * 17.0 + hp.y * 9.0) * 0.35 + fNoise(hp.xz * 41.0 + hp.y * 21.0) * 0.15;
      col = tint * (0.55 + n * 0.95); fRough = 1.0; fBump = n * 0.08;
    } else if (style > 8.5) {
      col = tint * (0.9 + fNoise(vWPos.xz * 0.7) * 0.2) * ao;
    } else {
      float bayW = max(vFacA.x, 0.5), floorH = max(vFacA.y, 1.5), wallH = vFacA.z, len = vFacB.z;
      float fw = max(fwidth(q.x) + fwidth(q.y), 1e-4);
      float qy = q.y - plinth;                              // the floor grid starts on the plinth
      float bay = floor(q.x / bayW), bu = q.x - (bay + 0.5) * bayW;
      float nF = max(1.0, floor((wallH - plinth) / floorH + 0.25));
      float fl = clamp(floor(qy / floorH), 0.0, nF - 1.0), fv = qy - fl * floorH;
      bool isDoorBay = abs(bay - vFacB.x) < 0.5 && fl < 0.5;
      float rnd = fH21(vec2(bay * 1.7 + fl * 5.3, seed));
      // masonry: photo brick recoloured by the building tint, mortar kept light
      vec3 brickCol, stoneA = uStoneRef; float bh = 0.5;
      if (near) {
        vec2 bq = q / 1.6 + vec2(seed * 0.37, 0.0);
        vec3 a = texture2D(tBrickA, bq).rgb; bh = texture2D(tBrickH, bq).r;
        brickCol = mix(a / uBrickRef * tint, a * 0.95, 1.0 - smoothstep(0.62, 0.72, bh));
        stoneA = texture2D(tStoneA, q / 2.0 + seed * 0.11).rgb;
      } else brickCol = mix(tint, vec3(0.42, 0.34, 0.26), 0.13);
      vec3 stoneK = mix(vec3(1.0), stoneA / uStoneRef, 0.5);
      vec3 limestone = vec3(0.74, 0.70, 0.62) * stoneK;
      vec3 panelCol = tint * mix(vec3(1.0), stoneA / uStoneRef, 0.7);
      vec3 wallCol = style < 1.5 ? brickCol : (style < 2.5 ? panelCol : tint);
      float wallBump = style < 1.5 ? (bh - 0.6) * 0.03 : 0.0;
      wallCol *= 0.92 + 0.16 * fNoise(q * vec2(0.3, 0.16) + seed);       // large-scale weathering
      // wall-space view vector (x along the wall, y up, z out) for the recessed windows
      vec3 Nw = normalize(inverseTransformDirection(normalize(vNormal), viewMatrix));
      vec3 Tw = normalize(vec3(Nw.z, 0.0, -Nw.x) + 1e-5);
      if (dot(dFdx(vWPos), Tw) * dFdx(q.x) + dot(dFdy(vWPos), Tw) * dFdy(q.x) < 0.0) Tw = -Tw;
      vec3 Vw = normalize(cameraPosition - vWPos);
      vec3 vt = vec3(dot(Vw, Tw), Vw.y, max(dot(Vw, Nw), 0.05));
      // glass: dark interior with a fresnel sky reflection
      vec3 Rw = reflect(-Vw, Nw);
      float fres = 0.12 + 0.6 * pow(1.0 - clamp(vt.z, 0.0, 1.0), 3.0);
      vec3 interior = mix(vec3(0.03, 0.04, 0.05), vec3(0.12, 0.11, 0.1), step(0.8, rnd));
      vec3 glassCol = mix(interior, fSky(Rw) * 0.85, fres);
      float blind = step(0.55, fH21(vec2(seed, bay * 3.1 + fl * 1.3))) * (0.15 + 0.5 * fH21(vec2(bay, fl + seed)));
      float trimMask = 0.0, concMask = 0.0; vec4 win = vec4(0.0);
      bool hasWin = bayW > 1.5 && len > 2.0 && wallH - plinth > 2.4 && qy > 0.0 && qy < wallH - plinth - 0.4;
      float depth = near && fdist < uFar * 0.7 ? 1.0 : 0.0;
      if (style < 0.5) {
        // Georgian / residence-hall brick
        bool dorm = variant > 2.5;
        float wl = dorm ? clamp(bayW * 0.36, 0.9, 1.15) : clamp(bayW * 0.40, 0.95, 1.3);
        float wh = dorm ? clamp(floorH * 0.42, 1.15, 1.5) : clamp(floorH * 0.56, 1.45, 2.35);
        float sill = (floorH - wh) * (fl < 0.5 ? 0.5 : 0.55);
        vec2 wc = vec2(bu, fv - sill - wh * 0.5), hs = vec2(wl, wh) * 0.5;
        if (hasWin && !isDoorBay) {
          win = fWindow(wc, hs, vt, (dorm ? 0.12 : 0.17) * depth, dorm ? vec2(1.0, 1.0) : vec2(3.0, 4.0), 1.0,
                        vec3(0.86, 0.85, 0.8), brickCol * 0.9, glassCol, blind, fw);
          // stone sill with a cast shadow under it; head: keystone lintel (Georgian) or soldier course (residence)
          trimMask = max(trimMask, fCov(fSdBox(wc - vec2(0.0, -hs.y - 0.05), vec2(hs.x + 0.1, 0.05)), fw));
          concMask = fCov(fSdBox(wc - vec2(0.0, -hs.y - 0.2), vec2(hs.x + 0.06, 0.1)), fw) * 0.35;
          if (dorm) concMask = max(concMask, fCov(fSdBox(wc - vec2(0.0, hs.y + 0.11), vec2(hs.x + 0.04, 0.11)), fw) * 0.3);
          else {
            trimMask = max(trimMask, fCov(fSdBox(wc - vec2(0.0, hs.y + 0.15), vec2(hs.x + 0.16, 0.15)), fw));
            trimMask = max(trimMask, fCov(fSdBox(wc - vec2(0.0, hs.y + 0.19), vec2(0.15 - (wc.y - hs.y - 0.19) * 0.12, 0.19)), fw));
          }
        }
        // English basement: small windows in a tall plinth
        if (plinth > 1.3 && q.y < plinth - 0.3 && bayW > 1.5 && !isDoorBay) {
          vec2 bc = vec2(bu, q.y - (plinth - 0.95)); vec2 bs = vec2(min(0.55, wl * 0.45), 0.4);
          win = fWindow(bc, bs, vt, 0.14 * depth, vec2(2.0, 1.0), 0.0, vec3(0.78, 0.77, 0.72), brickCol * 0.85, glassCol, 0.0, fw);
        }
        // string course over the ground floor, quoins
        if (!dorm && nF > 1.0 && abs(qy - floorH) < 0.09) trimMask = max(trimMask, 1.0);
        float eu = min(q.x, len - q.x);
        if (!dorm && mod(seed, 2.0) < 1.0 && len > 6.0 && eu < (fract(qy / 0.62) < 0.5 ? 0.46 : 0.3) && qy > 0.0 && q.y < wallH - 0.6) trimMask = max(trimMask, 0.8 * step(0.06, abs(fract(qy / 0.31) - 0.5) * 2.0));
      } else if (style < 1.5) {
        // modern brick: ribbon windows between concrete bands
        float wl = bayW * 0.82, wh = floorH * 0.48, sill = floorH * 0.27;
        vec2 wc = vec2(bu, fv - sill - wh * 0.5), hs = vec2(wl, wh) * 0.5;
        if (nF > 1.0 && fl > 0.5) concMask = max(concMask, fCov(abs(fv - 0.12) - 0.2, fw));
        if (hasWin && !isDoorBay) win = fWindow(wc, hs, vt, 0.1 * depth, vec2(max(1.0, floor(wl / 1.1)), 1.0), 0.0, vec3(0.16, 0.17, 0.18), panelCol * 0.8, glassCol, blind, fw);
        if (variant > 1.5) concMask = max(concMask, step(fract(q.y / 1.2), 0.2));
      } else if (style < 2.5) {
        // precast panels with punched windows
        float wl = bayW * 0.5, wh = floorH * 0.55, sill = floorH * 0.25;
        vec2 wc = vec2(bu, fv - sill - wh * 0.5), hs = vec2(wl, wh) * 0.5;
        concMask = max(concMask, fCov(abs(bu) - (bayW * 0.5 - 0.02), fw) * 0.4 + fCov(abs(fv) - 0.02, fw) * 0.4);
        if (hasWin && !isDoorBay) win = fWindow(wc, hs, vt, 0.18 * depth, vec2(2.0, 1.0), 0.0, vec3(0.2, 0.21, 0.22), panelCol * 0.82, glassCol, blind, fw);
      } else if (style < 3.5) {
        // curtain wall: mullion grid, opaque spandrels at the floor lines
        float spand = 0.95;
        float mv = fCov(abs(bu) - 0.045, fw), mh = fCov(abs(fv - spand) - 0.04, fw);
        float spandrel = step(fv, spand);
        vec3 sp = variant > 0.5 && variant < 1.5 ? vec3(0.42, 0.17, 0.09) : tint * 0.45;
        vec3 gl2 = mix(tint * 0.35 + vec3(0.02), fSky(Rw) * 1.02, fres + 0.2);
        col = mix(gl2, sp, spandrel);
        col = mix(col, vec3(0.14, 0.15, 0.16), max(mv, mh) * (1.0 - spandrel * 0.5));
        if (q.y > wallH - 0.35 || q.y < 0.45) col = vec3(0.2, 0.21, 0.22);
        wallCol = col; fRough = mix(0.3, 0.6, spandrel);
      } else {
        float slab = fCov(abs(fv - 0.28) - 0.28, fw), colm = fCov(abs(bu) - 0.22, fw), rail = fCov(abs(fv - 1.0) - 0.05, fw);
        concMask = max(max(slab, colm), rail * 0.8);
        wallCol = mix(tint * (0.28 + 0.1 * fH21(vec2(bay, fl) + seed)), tint, concMask);
        concMask = 0.0;
      }
      // base below the plinth top: darker brick with a stone water table
      if (style < 1.5 && q.y < plinth) wallCol *= 0.82;
      if (style < 1.5 && abs(q.y - plinth) < 0.07) trimMask = max(trimMask, 1.0);
      vec3 concCol = (variant > 1.5 && variant < 2.5 ? vec3(0.72, 0.63, 0.42) : vec3(0.6, 0.59, 0.56)) * stoneK;
      col = wallCol;
      col = mix(col, limestone, trimMask);
      col = mix(col, concCol, concMask);
      col = mix(col, win.rgb, win.a);
      col *= ao;
      fRough = mix(fRough, 0.1, win.a);
      fBump = wallBump * (1.0 - max(trimMask, max(concMask, win.a))) - 0.06 * win.a + 0.02 * trimMask;
    }
    diffuseColor.rgb = col;
  }
`;

export interface FacadeMaterial extends THREE.MeshStandardMaterial { userData: { facade: true } }

export function createFacadeMaterial(sky: { horizon: THREE.Color; zenith: THREE.Color; ground: THREE.Color }, lite = false, farDetail = 110, lowBump = false) {
  const stone = stoneTexture(), flat = flatRoofTexture();
  const brickA = buildingTexture('brick'), brickH = buildingTexture('brick', 'data'), slateA = buildingTexture('slate'), stoneA = buildingTexture('stone');
  const mat = (lite ? new THREE.MeshLambertMaterial({ vertexColors: true }) : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 })) as THREE.MeshStandardMaterial;
  mat.name = 'facade';
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      tBrickA: { value: brickA }, tBrickH: { value: brickH }, tSlateA: { value: slateA }, tStoneA: { value: stoneA }, tStone: { value: stone }, tFlat: { value: flat },
      uBrickRef: { value: BUILDING_TEXTURE_REF.brick }, uSlateRef: { value: BUILDING_TEXTURE_REF.slate }, uStoneRef: { value: BUILDING_TEXTURE_REF.stone },
      uFar: { value: farDetail }, uSkyH: { value: sky.horizon }, uSkyZ: { value: sky.zenith }, uGround: { value: sky.ground },
    });
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', FACADE_GLSL_VERT + '\nvoid main() {')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vFacA = aFacA; vFacB = aFacB; vFUv = uv; vGround = aGround; vWPos = (modelMatrix * vec4(position, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', FRAG_PARS + '\nvoid main() {')
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + FRAG_COLOR)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = fRough;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n metalnessFactor = fMetal;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + (lowBump ? '' : ' if (length(vViewPosition) < uFar) normal = perturbBump(-vViewPosition, normal, fBump, faceDirection, 1.0);'));
  };
  mat.customProgramCacheKey = () => 'facade-v4' + (lite ? 'L' : '');
  return mat;
}
