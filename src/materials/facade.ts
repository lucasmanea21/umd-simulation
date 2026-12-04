// Generic-building wall/roof material: one shared material whose fragment shader draws the facade from per-vertex parameters
// (bay width, floor height, wall height, style, door bay) in metre coordinates. Geometry (src/buildings.ts, src/buildings/*)
// supplies walls, plinth and cornice bands, pitched roofs, dormers and doors; the shader adds masonry, windows and trim.
//   aFacA = (bayWidth, floorHeight, wallHeight, style)
//   aFacB = (doorBay + 1000 * cornerFlags, seed + 1000 * plinth decimetres, signed edge length)
//   cornerFlags: 1 at the start, 2 at the end. The edge sign orients the UV tangent for recesses.
//   aGround = local ground above the wall base (m) at the vertex, interpolated along the wall (-1000: no ground contact)
//   uv = (metres along the edge, metres above the wall base); roofs: (metres along the eave, metres up the slope)
// Styles: 0 Georgian brick + stone trim · 1 modern brick + concrete bands · 2 precast panels · 3 glass curtain wall ·
//   4 parking structure · 5 low-slope roof · 6 slate/shingle roof · 7 rooftop equipment · 8 solid brick · 9 fittings ·
//   10 hedge · 11 glass with copper spandrels · 12 brick with cream courses · 13 residence-hall brick (punched 1/1 windows) ·
//   14 stone / painted trim · 15 siding · 16 aluminium bleacher rows.
// Masonry, slate and stone are CC0 photo textures (src/materials/buildingTextures.ts) recoloured per building by (tint / mean albedo).
// Windows: a recessed sash (parallax offset of the glass plane, lit sill, shaded head and jambs), muntins, stone sill and lintel.
// All of it is a procedural estimate; nothing per window is surveyed.
import * as THREE from 'three';
import { COMMON_GLSL, SURFACE_LIGHT_GLSL } from './glsl';
import { flatRoofTexture } from './textures';
import { BUILDING_TEXTURE_METRES, BUILDING_TEXTURE_REF, buildingTextures } from './buildingTextures';
import { WINDOW, RECESSED_WALL, WINDOW_SASH } from '../buildings/windows';
import { vertexLambert, type Daylight } from './daylight';
import { bindFountainWater, FOUNTAIN_WATER_GLSL } from './water';
import { fx } from '../perf/fx';

export const FAC_STYLE = { brickTrad: 0, brickModern: 1, precast: 2, glass: 3, garage: 4, flatRoof: 5, shingle: 6, equipment: 7, plainBrick: 8, plain: 9, hedge: 10, copperGlass: 11, creamBrick: 12, dorm: 13, trim: 14, siding: 15 } as const;

export const FACADE_GLSL_VERT = /* glsl */ `
attribute vec4 aFacA; attribute vec3 aFacB; attribute float aGround;
flat varying vec4 vFacA; flat varying vec3 vFacB; varying vec3 vWPos; varying vec2 vFUv; varying float vGround;
`;

const FRAG_PARS = /* glsl */ `
flat varying vec4 vFacA; flat varying vec3 vFacB; varying vec3 vWPos; varying vec2 vFUv; varying float vGround;
uniform sampler2D tBrickA, tBrickN, tSlateA, tStoneA, tFlat;
uniform vec2 uStoneMetres;
uniform vec3 uSkyH, uSkyZ, uGround, uBrickRef, uSlateRef, uStoneRef; uniform float uFar;
#ifdef CAMPUS_NIGHT
uniform float uNight;
float fGlow;
#endif
${COMMON_GLSL}
${SURFACE_LIGHT_GLSL}
float fGlass;
vec3 fReflection;
vec2 brickUv(vec2 q, float seed) { return q / ${BUILDING_TEXTURE_METRES.brick} + vec2(seed * 0.37, 0.0); }
vec3 masonry(vec4 photo, vec3 tint) {
  // Retain the photographed mortar but warm and soften it to suit the wall.
  vec3 mortar = mix(photo.rgb * vec3(0.88, 0.80, 0.74), tint, 0.22);
  vec3 brick = photo.rgb / uBrickRef * tint * vec3(1.18, 1.27, 1.31);
  return mix(mortar, brick, clamp((photo.a - 0.32) / 0.68, 0.0, 1.0));
}
vec3 stoneAt(vec2 q) {
  return mix(vec3(1.0), texture2D(tStoneA, q / uStoneMetres).rgb / uStoneRef, 0.65);
}
vec2 panelUv(vec3 world, vec3 normal) {
  if (abs(normal.y) > 0.7) return world.xz;
  return vec2(abs(normal.x) > abs(normal.z) ? world.z : world.x, world.y);
}
// Recessed window seen through the wall plane. wc: point relative to the opening centre (m), hs: half size,
// The signed edge orients the wall tangent. Depth is the recess in metres.
// Returns rgb and the opening coverage in .a.
vec3 windowGlass(vec3 view, vec3 outward, float cosine, float varied) {
  vec3 interior = mix(vec3(0.027, 0.041, 0.056), vec3(0.11, 0.105, 0.096), step(0.82, varied));
  vec3 ray = reflect(-view, outward);
  float fresnel = fresnelSchlick(cosine, 0.10);
  vec3 sky = fSky(ray);
  #ifdef FACADE_PBR
    // A soft horizon band catches the low sun even when it sits just outside the mirrored view.
    float towardSun = max(0.0, dot(ray, daylightDirection));
    float horizon = 1.0 - smoothstep(0.0, 0.26, abs(ray.y));
  #endif
  #ifndef NO_GLASS_REFLECTION
    fReflection = sky * (0.075 + 0.37 * fresnel);
    #ifdef FACADE_PBR
      fReflection += daylightSun * (0.18 * horizon * towardSun * towardSun);
    #endif
  #endif
  return mix(interior, sky * 0.9, 0.18 + 0.73 * fresnel);
}

vec4 fWindow(vec2 wc, vec2 hs, vec3 outward, float edge, float depth, vec2 panes, float rail,
             vec3 frameCol, vec3 revealCol, float varied, float blind, float fw, float distance) {
  vec2 delta = abs(wc) - hs;
  if (max(delta.x, delta.y) >= fw * 0.5) return vec4(0.0);
  float open = fCov(fSdBox(wc, hs), fw);
  if (open <= 0.0) return vec4(0.0);
  vec3 view = normalize(cameraPosition - vWPos);
  float cosine = dot(view, outward);
  #ifndef FACADE_PBR
    // At this range the reveal and individual muntins span less than a pixel.
    // Keep the opening, reflected sky and outer frame.
    if (distance > 85.0) {
      float frame = 1.0 - fCov(fSdBox(wc, hs - vec2(0.065)), fw);
      #ifdef CAMPUS_NIGHT
        if (varied > 0.58) fGlow = open * (1.0 - frame) * (0.32 + 0.68 * varied);
      #endif
      vec3 glass = windowGlass(view, outward, cosine, varied);
      fGlass = open * (1.0 - frame);
      return vec4(mix(glass * 0.9, frameCol, frame), open);
    }
  #endif
  vec3 tangent = vec3(outward.z, 0.0, -outward.x) * sign(edge);
  vec2 viewInPlane = vec2(dot(view, tangent), view.y);
  vec2 g = wc - viewInPlane / max(cosine, 0.22) * depth;            // where the eye ray meets the sash plane
  float onSash = fCov(fSdBox(g, hs), fw * 1.5);
  // reveal: head (shaded), sill (sky-lit), jambs
  float rv = g.y < -hs.y ? 0.46 : (g.y > hs.y ? 1.04 : 0.67);
  vec3 col = revealCol * rv;
  // sash: outer frame, muntin grid, meeting rail
  float frame = 1.0 - fCov(fSdBox(g, hs - vec2(0.065)), fw);
  vec2 pc = (g + hs) / (2.0 * hs) * panes;
  vec2 dm = abs(pc - floor(pc + 0.5)) * (2.0 * hs) / panes;  // metres to the nearest muntin line
  float mun = (panes.x > 1.5 ? fCov(dm.x - 0.014, fw) : 0.0) + (panes.y > 1.5 ? fCov(dm.y - 0.014, fw) : 0.0);
  mun *= 1.0 - smoothstep(0.05, 0.23, fw);
  float railM = rail > 0.5 ? fCov(abs(g.y) - 0.03, fw) : 0.0;
  // glass: darker under the head (shadow), optional blind in the upper part
  vec3 gl = windowGlass(view, outward, cosine, varied) * (0.72 + 0.28 * (1.0 - smoothstep(hs.y - 0.45, hs.y, g.y)));
  float bl = step(hs.y - blind * 2.0 * hs.y, g.y) * step(0.01, blind);
  gl = mix(gl, vec3(0.25, 0.24, 0.22) * (0.94 + 0.06 * sin(g.y * 119.0) * (1.0 - smoothstep(0.016, 0.055, fw))), bl);
  float trim = clamp(frame + mun + railM, 0.0, 1.0);
  #ifdef CAMPUS_NIGHT
    if (varied > 0.58) fGlow = open * onSash * (1.0 - trim) * (1.0 - bl * 0.85) * (0.32 + 0.68 * varied);
  #endif
  fGlass = open * onSash * (1.0 - trim) * (1.0 - bl);
  vec3 sash = mix(gl, frameCol, trim);
  col = mix(col, sash, onSash);
  return vec4(col, open);
}
`;

// Runs in place of <color_fragment>. Writes diffuseColor.rgb, fRough, fMetal.
const FRAG_COLOR = /* glsl */ `
  float fRough = 0.86, fMetal = 0.0, fBrick = 0.0, fBump = 0.0;
  fGlass = 0.0; fReflection = vec3(0.0);
  #ifdef CAMPUS_NIGHT
    fGlow = 0.0;
  #endif
  vec2 fBrickUv = vec2(0.0);
  vec2 brickSlope = vec2(0.0);
  #if defined(FACADE_PBR) || defined(FACADE_RELIEF)
    vec2 brickDx = dFdx(vFUv) / ${BUILDING_TEXTURE_METRES.brick};
    vec2 brickDy = dFdy(vFUv) / ${BUILDING_TEXTURE_METRES.brick};
  #endif
  {
    vec3 tint = vColor;
    float style = floor(vFacA.w + 0.5);
    #ifndef FACADE_KIT
    bool sash = style >= ${WINDOW_SASH}.0;
    bool cutWall = !sash && style >= ${RECESSED_WALL}.0;
    if (sash) style -= ${WINDOW_SASH}.0;
    else if (cutWall) style -= ${RECESSED_WALL}.0;
    float variant = 0.0;                                  // 1 copper spandrels, 2 cream courses, 3 residence hall
    if (style > 10.5 && style < 11.5) { style = 3.0; variant = 1.0; }
    else if (style > 11.5 && style < 12.5) { style = 1.0; variant = 2.0; }
    else if (style > 12.5 && style < 13.5) { style = 0.0; variant = 3.0; }
    #endif
    float plinth = floor(vFacB.y / 1000.0) * 0.1, seed = mod(vFacB.y, 1000.0);
    vec2 q = vFUv;
    vec3 col = tint;
    float fdist = length(vViewPosition);
    float relief = 1.0 - smoothstep(24.0, uFar * 0.38, fdist);
    float facadeDetail = 1.0 - smoothstep(uFar, uFar + 55.0, fdist);
    vec3 Nw = normalize(inverseTransformDirection(normalize(vNormal), viewMatrix));
    float ao = mix(0.6, 1.0, clamp((q.y - vGround) / 1.5, 0.0, 1.0));
    if (style == 6.0) {
      vec2 sq = q.x == 0.04 && q.y == 0.04 ? vWPos.xz : q;
      vec3 a = texture2D(tSlateA, sq / ${BUILDING_TEXTURE_METRES.slate} + vec2(seed * 0.13, 0.0)).rgb;
      col = a / uSlateRef * tint;
      float slateTone = clamp(a.g / uSlateRef.g, 0.0, 2.0);
      fRough = mix(0.66, 0.84, slateTone * 0.5);
      fBump = slateTone * 0.0015 * (1.0 - smoothstep(18.0, 55.0, fdist));
      // Weathered roof planes: broad light/dark drift and a few replaced (lighter) slates; fades out with distance.
      float rd = 1.0 - smoothstep(45.0, 120.0, fdist);
      if (rd > 0.0) {
        float drift = fNoise(sq * vec2(0.5, 0.35) + seed * 1.7) - 0.5;
        float redo = step(0.955, fH21(floor(sq / vec2(0.32, 0.2)) + seed));
        col *= 1.0 + (drift * 0.3 + redo * 0.2) * rd;
      }
    } else if (style == 8.0) {
      fBrickUv = brickUv(q, seed);
      col = masonry(texture2D(tBrickA, fBrickUv), tint) * ao;
      fBrick = 1.0;
    } else if (style == 9.0) {
      col = tint * mix(vec3(1.0), stoneAt(panelUv(vWPos, Nw)), 0.24) * ao;
    }
    #ifndef FACADE_KIT
    else if (style > 4.5 && style < 7.5) {
      vec2 w = vWPos.xz;
      if (style < 5.5) {
        vec4 t = texture2D(tFlat, w / 3.2 + seed);
        col = mix(tint * (0.65 + t.r * 0.8), tint * 0.5, t.g * 0.7);
        fRough = mix(0.8, 0.98, t.r);
        fBump = t.r * 0.004 * (1.0 - smoothstep(18.0, 55.0, fdist));
        // Membrane sheets about 3 m wide with lapped seams, and weathering that varies per sheet (estimate).
        float fwR = max(fwidth(w.x) + fwidth(w.y), 1e-3);
        float sheet = floor(w.x / 3.05);
        float seam = fCov(1.47 - abs(fract(w.x / 3.05) - 0.5) * 3.05, fwR) * (1.0 - smoothstep(0.08, 0.4, fwR));
        col *= (0.93 + 0.12 * fH21(vec2(sheet, seed))) * (1.0 - 0.18 * seam);
      } else {
        vec2 e = vec2(vWPos.x + vWPos.z, vWPos.y);
        float rib = step(0.5, fract(e.x * 2.5)) * 0.1;
        col = tint * (0.85 + rib); fRough = 0.55; fMetal = 0.35;
      }
    } else if (style > 14.5) {
      if (style == 16.0) {
        float row = fract(q.x / 0.79);
        float rail = fCov(abs(row - 0.38) * 0.79 - 0.11, max(fwidth(q.x), 0.001));
        float aisle = fCov(abs(fract(q.y / 8.5) - 0.5) * 8.5 - 0.56, max(fwidth(q.y), 0.001));
        col = mix(tint * 0.78, vec3(0.58, 0.60, 0.60), rail * (1.0 - aisle));
      } else {
        // Small service buildings and sheds: shallow lap siding over a concrete base.
        float course = fract(q.y / 0.21);
        float joint = fCov(min(course, 1.0 - course) * 0.21 - 0.012, max(fwidth(q.y), 0.001));
        vec3 grain = tint * stoneAt(panelUv(vWPos, Nw));
        vec3 siding = grain * (0.91 + 0.15 * course - 0.22 * joint);
        col = mix(grain * 0.76, siding, smoothstep(0.28, 0.31, q.y)) * ao;
      }
    } else if (style > 13.5) {
      col = tint * stoneAt(panelUv(vWPos, Nw)) * ao;
    } else if (style > 9.5) {
      vec3 hp = vWPos;
      float n = fNoise(hp.xz * 6.0 + hp.y * 3.0) * 0.65 + fNoise(hp.xz * 17.0 + hp.y * 9.0) * 0.35;
      col = tint * (0.55 + n * 0.95); fRough = 1.0;
    } else {
      float bayW = max(vFacA.x, 0.5), floorH = max(vFacA.y, 1.5), wallH = vFacA.z, len = abs(vFacB.z);
      float flags = floor((vFacB.x + 1.0) / 1000.0);
      float profileFlags = floor(flags * 0.25);
      float corners = flags - 4.0 * profileFlags;
      float pattern = profileFlags - 16.0 * step(64.0, flags);
      float cornerU = min(mod(corners, 2.0) > 0.5 ? q.x : 1e4, corners > 1.5 ? len - q.x : 1e4);
      float fw = max(fwidth(q.x) + fwidth(q.y), 1e-4);
      float qy = q.y - plinth;                              // the floor grid starts on the plinth
      float bay = floor(q.x / bayW), bu = q.x - (bay + 0.5) * bayW;
      float nF = max(1.0, floor((wallH - plinth) / floorH + 0.25));
      float fl = clamp(floor(qy / floorH), 0.0, nF - 1.0), fv = qy - fl * floorH;
      float doorBay = mod(vFacB.x + 1.0, 1000.0) - 1.0;
      bool isDoorBay = abs(bay - doorBay) < 0.5 && fl < 0.5;
      float rnd = fH21(vec2(bay * 1.7 + fl * 5.3, seed));
      vec3 stoneK = vec3(1.0);
      vec3 wallCol = tint;
      fBrickUv = brickUv(q, seed);
      if (style < 1.5) {
        wallCol = masonry(texture2D(tBrickA, fBrickUv), tint);
        fBrick = 1.0;
      } else if (style < 2.5 || style > 3.5) {
        stoneK = stoneAt(q + seed * 0.11);
        wallCol *= stoneK;
      }
      vec3 brickCol = wallCol;
      vec3 panelCol = tint * stoneK;
      vec3 limestone = vec3(0.53, 0.48, 0.40) * stoneK;
      // Rain streaking: faint vertical bands, darker towards the base of the wall and lighter high up.
      float streak = fNoise(vec2(q.x * 1.6 + seed * 3.1, q.y * 0.07)) - 0.5;
      #ifdef FACADE_PBR
        wallCol *= (0.95 + 0.11 * fNoise(q * vec2(0.22, 0.14) + seed)) * (1.0 + streak * 0.14);
      #else
        if (fdist < 85.0) wallCol *= (1.005 + (fNoise(q * vec2(0.22, 0.14) + seed) - 0.5) * 0.11
          * (1.0 - smoothstep(45.0, 85.0, fdist))) * (1.0 + streak * 0.14 * (1.0 - smoothstep(30.0, 85.0, fdist)));
        else wallCol *= 1.005;
      #endif
      float blind = step(0.69, rnd) * (0.15 + 0.48 * fH21(vec2(bay, fl + seed)));
      float trimMask = 0.0, concMask = 0.0; vec4 win = vec4(0.0);
      if (variant > 2.5) {
        float shaft = smoothstep(0.33, 0.46, abs(bu) / bayW);
        wallCol *= 1.0 + 0.10 * shaft * step(2.5, mod(bay, 4.0));
      }
      bool hasWin = flags < 64.0 && bayW > 1.5 && len > 2.0 && wallH - plinth > 2.4 && qy > 0.0 && qy < wallH - plinth && q.y > vGround + 0.14;
      #ifndef FACADE_PBR
        // From the end of the facade fade, glazing and trim contribute no color.
        hasWin = hasWin && (sash || facadeDetail > 0.0);
      #endif
      float depth = sash ? 0.0 : relief;
      if (style < 0.5) {
        // Georgian / residence-hall brick
        bool dorm = variant > 2.5;
        float wl = dorm ? clamp(bayW * ${WINDOW.dormWidthFactor}, ${WINDOW.dormWidthMin}, ${WINDOW.dormWidthMax})
                        : clamp(bayW * ${WINDOW.georgianWidthFactor}, ${WINDOW.georgianWidthMin}, ${WINDOW.georgianWidthMax});
        float wh = dorm ? clamp(floorH * ${WINDOW.dormHeightFactor}, ${WINDOW.dormHeightMin}, ${WINDOW.dormHeightMax})
                        : clamp(floorH * ${WINDOW.georgianHeightFactor}, ${WINDOW.georgianHeightMin}, ${WINDOW.georgianHeightMax});
        float panes = dorm ? 1.0 : 3.0;
        if (pattern > 0.5) {
          bool base = fl < 0.5;
          if (pattern < 3.5) {
            wl = clamp(bayW * (base ? 0.46 : 0.33), 0.78, 1.65);
            wh = floorH * (base ? 0.62 : 0.40);
            panes = 2.0;
            if (base && pattern > 1.5 && pattern < 2.5) {
              float joint = fCov(min(mod(q.y, 0.48), 0.48 - mod(q.y, 0.48)) - 0.012, fw);
              wallCol = vec3(0.67, 0.63, 0.55) * (1.0 - 0.19 * joint);
              fBrick = 0.0;
            }
          } else if (pattern < 4.5) {
            wl = bayW * 0.61;
            wh = floorH * 0.46;
            bu -= 0.09 * bayW * (mod(bay, 2.0) * 2.0 - 1.0);
            panes = 2.0;
          } else if (pattern < 5.5) {
            bool stack = mod(bay, 4.0) == 1.0 || mod(bay, 4.0) == 2.0;
            wl = bayW * (stack ? 0.79 : 0.46);
            wh = floorH * (stack ? 0.81 : 0.49);
            panes = 2.0;
            if (base || stack) wallCol = mix(wallCol, vec3(0.51, 0.46, 0.39), base ? 0.87 : 0.35);
          } else if (pattern < 6.5) {
            bool attic = fl > nF - 1.5;
            bool projection = len > 8.0 && len < 14.0 && bay == floor(len / bayW * 0.5);
            wl = bayW * (projection ? 0.69 : 0.43);
            wh = floorH * (projection ? 0.72 : attic ? 0.48 : 0.54);
            panes = projection ? 3.0 : 2.0;
            float bayPanel = projection && !base ? fCov(abs(bu) - bayW * 0.46, fw) : 0.0;
            float cream = max(bayPanel, attic ? 1.0 : 0.0);
            wallCol = mix(wallCol, vec3(0.70, 0.66, 0.58), cream);
            fBrick *= 1.0 - cream;
          } else if (pattern == 9.0) {
            wh = floorH * (base ? 0.7 : 0.62);
            wl = clamp(bayW * 0.45, 1.05, 1.7);
          }
        }
        float sill = (floorH - wh) * (fl < 0.5 ? 0.48 : 0.53);
        vec2 wc = vec2(bu, fv - sill - wh * 0.5), hs = vec2(wl, wh) * 0.5;
        if (hasWin && !isDoorBay && floorH >= wh + 0.46 && q.y - fv + sill > vGround + 0.18) {
          if (pattern == 14.0) {
            float shutter = fCov(fSdBox(vec2(abs(wc.x) - hs.x - 0.23, wc.y), vec2(0.19, hs.y)), fw);
            float louvre = 0.94 + 0.1 * cos(wc.y * 115.0) * (1.0 - smoothstep(0.01, 0.06, fw));
            wallCol = mix(wallCol, vec3(0.042, 0.055, 0.056) * louvre, shutter);
          }
          if (!cutWall) win = fWindow(wc, hs, Nw, vFacB.z, (dorm ? 0.12 : 0.17) * depth, vec2(panes, dorm ? (pattern > 0.5 ? 2.0 : 1.0) : 4.0), 1.0,
                        dorm ? vec3(0.55, 0.53, 0.50) : vec3(0.69, 0.65, 0.56), brickCol * 0.93, rnd, blind, fw, fdist);
          if (pattern == 3.0 && fl < 0.5 && wc.y > hs.y - hs.x) {
            float arch = length(vec2(wc.x, wc.y - hs.y + hs.x)) - hs.x;
            float coverage = fCov(arch, fw);
            win.a *= coverage;
            fGlass *= coverage;
            #ifdef CAMPUS_NIGHT
              fGlow *= coverage;
            #endif
            trimMask = max(trimMask, fCov(arch - 0.11, fw) - coverage);
          }
          // stone sill with a cast shadow under it; head: keystone lintel (Georgian) or soldier course (residence)
          if (!cutWall) trimMask = max(trimMask, fCov(fSdBox(wc - vec2(0.0, -hs.y - 0.055), vec2(hs.x + 0.1, 0.055)), fw));
          concMask = fCov(fSdBox(wc - vec2(0.0, -hs.y - 0.2), vec2(hs.x + 0.06, 0.1)), fw) * 0.35;
          if (dorm) concMask = max(concMask, fCov(fSdBox(wc - vec2(0.0, hs.y + 0.11), vec2(hs.x + 0.04, 0.11)), fw) * 0.3);
          else {
            trimMask = max(trimMask, fCov(fSdBox(wc - vec2(0.0, hs.y + 0.15), vec2(hs.x + 0.16, 0.15)), fw));
            trimMask = max(trimMask, fCov(fSdBox(wc - vec2(0.0, hs.y + 0.19), vec2(0.15 - (wc.y - hs.y - 0.19) * 0.12, 0.19)), fw));
          }
        }
        // Alternate stone blocks at the ends of the Georgian facade.
        float course = fract(qy / 0.34);
        if (!dorm && len > 6.0 && qy > 0.0 && q.y < wallH - 0.5) {
          float quoin = fCov(cornerU - (mod(floor(qy / 0.34), 2.0) < 1.0 ? 0.42 : 0.27), fw);
          quoin *= fCov(0.017 - min(course, 1.0 - course) * 0.34, fw);
          trimMask = max(trimMask, quoin * 0.85);
        }
      } else if (style < 1.5) {
        // modern brick: ribbon windows between concrete bands
        float wl = bayW * 0.82, wh = floorH * 0.48, sill = floorH * 0.27;
        float u = bu, panes = max(1.0, floor(wl / 1.1));
        if (pattern == 11.0) {
          // A pair of narrow, stacked slots inside each continuous precast strip.
          float pier = fCov(abs(bu) - min(bayW * 0.30, 1.45), fw);
          wallCol = mix(wallCol, vec3(0.52, 0.49, 0.43), pier);
          fBrick *= 1.0 - pier;
          u = abs(bu) - min(bayW * 0.13, 0.68);
          wl = min(bayW * 0.17, 0.86); wh = floorH * 0.67; sill = floorH * 0.16; panes = 1.0;
        } else if (pattern == 15.0) {
          wl = min(bayW * 0.29, 1.4); wh = floorH * 0.40; sill = floorH * 0.34; panes = 1.0;
        } else if (nF > 1.0 && fl > 0.5) {
          concMask = max(concMask, fCov(abs(fv - 0.12) - 0.2, fw));
        }
        vec2 wc = vec2(u, fv - sill - wh * 0.5), hs = vec2(wl, wh) * 0.5;
        if (hasWin && !isDoorBay && q.y - fv + sill > vGround + 0.18) win = fWindow(wc, hs, Nw, vFacB.z, 0.1 * depth, vec2(panes, 1.0), 0.0, vec3(0.16, 0.17, 0.18), panelCol * 0.8, rnd, blind, fw, fdist);
        if (variant > 1.5) concMask = max(concMask, step(fract(q.y / 1.2), 0.2));
        if (pattern == 8.0) concMask = max(concMask, fCov(abs(fv - floorH * 0.12) - floorH * 0.17, fw));
      } else if (style < 2.5) {
        // precast panels with punched windows
        float wl = bayW * (pattern == 7.0 ? 0.31 : 0.5), wh = floorH * (pattern == 7.0 ? 0.73 : 0.55), sill = floorH * (pattern == 7.0 ? 0.14 : 0.25);
        vec2 wc = vec2(bu, fv - sill - wh * 0.5), hs = vec2(wl, wh) * 0.5;
        concMask = max(concMask, fCov(bayW * 0.5 - abs(bu) - 0.025, fw) * 0.4 + fCov(abs(fv) - 0.02, fw) * 0.4);
        if (hasWin && !isDoorBay && q.y - fv + sill > vGround + 0.18) win = fWindow(wc, hs, Nw, vFacB.z, 0.18 * depth, vec2(2.0, 1.0), 0.0, vec3(0.2, 0.21, 0.22), panelCol * 0.82, rnd, blind, fw, fdist);
        if (pattern == 12.0) {
          float base = fCov(qy - floorH, fw);
          float recess = fCov(abs(bu) - bayW * 0.34, fw);
          wallCol = mix(wallCol, tint * 0.55, recess * (1.0 - base));
          if (base > 0.0) {
            wallCol = mix(wallCol, masonry(texture2D(tBrickA, fBrickUv), vec3(0.30, 0.115, 0.071)), base);
            fBrick = base;
          }
        }
      } else if (style < 3.5) {
        // curtain wall: mullion grid, opaque spandrels at the floor lines
        float spand = pattern == 12.0 ? (fl < .5 ? floorH * 0.34 : floorH * 0.24) : 0.95;
        float mv = fCov(bayW * 0.5 - abs(bu) - 0.045, fw), mh = fCov(abs(fv - spand) - 0.04, fw);
        float pier = fCov(cornerU - min(0.42, bayW * 0.27), fw);
        float spandrel = step(fv, spand);
        vec3 sp = variant > 0.5 && variant < 1.5 ? vec3(0.42, 0.17, 0.09) : tint * 0.45;
        vec3 view = normalize(cameraPosition - vWPos);
        vec3 gl2 = windowGlass(view, Nw, dot(view, Nw), rnd);
        gl2 = mix(gl2, fSky(reflect(-view, Nw)), 0.24) * mix(vec3(1.0), tint + vec3(0.65), 0.6);
        float glazing = (1.0 - spandrel) * (1.0 - max(mv, mh));
        col = mix(gl2, sp, spandrel);
        if (pattern == 12.0) {
          if (fl < .5 && spandrel > .5) {
            col = masonry(texture2D(tBrickA, fBrickUv), vec3(0.31, 0.12, 0.08));
            fBrick = 1.0;
          }
          float grid = fCov(abs(fract(q.x / (bayW / 3.0) + 0.5) - 0.5) * (bayW / 3.0) - 0.022, fw);
          grid = max(grid, fCov(abs(fv - (spand + floorH) * 0.5) - 0.036, fw));
          col = mix(col, vec3(0.53, 0.53, 0.49), grid * (1.0 - spandrel));
          glazing *= 1.0 - grid;
        }
        col = mix(col, vec3(0.14, 0.15, 0.16), max(mv, mh) * (1.0 - spandrel * 0.5));
        col *= 1.0 - 0.30 * (1.0 - smoothstep(spand, spand + 0.27, fv)) * (1.0 - spandrel);
        if (pattern == 10.0) {
          float fin = fCov(abs(fract(q.y / 0.30) - 0.5) * 0.30 - 0.037, fw);
          col = mix(col, vec3(0.17, 0.20, 0.23), fin * (1.0 - smoothstep(25.0, 170.0, fdist)));
        }
        float edge = max(pier, max(step(wallH - 0.35, q.y), step(qy, 0.20)));
        col = mix(col, vec3(0.18, 0.19, 0.20) * stoneAt(q), edge);
        #ifdef CAMPUS_NIGHT
          if (rnd > 0.60) fGlow = (1.0 - spandrel) * (1.0 - max(mv, mh)) * (1.0 - edge) * (0.32 + 0.68 * rnd);
        #endif
        fGlass = glazing * (1.0 - edge);
        wallCol = col;
        fRough = mix(0.48, 0.67, spandrel);
        fMetal = (1.0 - fGlass) * (variant > 0.5 && variant < 1.5 ? 0.55 : 0.27);
      } else {
        float slab = fCov(abs(fv - 0.28) - 0.28, fw), colm = fCov(abs(bu) - 0.22, fw), rail = fCov(abs(fv - 1.0) - 0.05, fw);
        concMask = max(max(slab, colm), rail * 0.8);
        float shadow = 0.67 + 0.33 * smoothstep(0.0, 0.52, floorH - fv);
        vec3 deck = tint * (0.13 + 0.07 * rnd) * shadow;
        wallCol = mix(deck, panelCol, max(concMask, step(qy, 0.0)));
        if (pattern == 13.0) {
          float infill = fCov(abs(fv - 0.62) - 0.40, fw) * fCov(abs(bu) - bayW * 0.43, fw);
          float cap = fCov(abs(fv - 1.08) - 0.10, fw);
          wallCol = mix(wallCol, masonry(texture2D(tBrickA, fBrickUv), vec3(0.28, 0.105, 0.065)), infill);
          wallCol = mix(wallCol, panelCol * 1.15, cap);
          fBrick = infill;
        }
        concMask = 0.0;
      }
      // base below the plinth top: darker brick with a stone water table
      if (style < 1.5 && q.y < plinth) wallCol *= 0.89;
      vec3 concCol = (variant > 1.5 && variant < 2.5 ? vec3(0.72, 0.63, 0.42) : vec3(0.6, 0.59, 0.56)) * stoneK;
      col = wallCol;
      col = mix(col, limestone, trimMask * facadeDetail);
      col = mix(col, concCol, concMask * facadeDetail);
      col = mix(col, win.rgb, sash ? win.a : win.a * facadeDetail);
      #ifdef CAMPUS_NIGHT
        fGlow *= sash ? 1.0 : facadeDetail;
      #endif
      // Slightly darken the end piers and the first metre above the terrain.
      float corner = smoothstep(0.0, 0.9, cornerU);
      col *= ao * mix(0.88, 1.0, corner);
      fGlass *= sash ? 1.0 : facadeDetail;
      fRough = mix(fRough, 0.18 + 0.08 * rnd, fGlass);
      fBump += (stoneK.g - 1.0) * 0.004 * max(trimMask, concMask) * relief;
      fBrick *= 1.0 - max(trimMask, max(concMask, win.a));
    }
    #endif
    #if defined(FACADE_PBR) || defined(FACADE_RELIEF)
      #ifdef FACADE_PBR
        float normalFade = 1.0 - smoothstep(32.0, 95.0, fdist);
        float roughFade = 1.0 - smoothstep(58.0, 115.0, fdist);
      #else
        float normalFade = 1.0 - smoothstep(16.0, 42.0, fdist);
        float roughFade = normalFade;
      #endif
      fRough = mix(fRough, 0.89, fBrick);
      if (fBrick > 0.01 && roughFade > 0.0) {
        vec3 packedBrick = textureGrad(tBrickN, fBrickUv, brickDx, brickDy).rgb;
        fRough = mix(fRough, mix(0.76, 0.98, packedBrick.b), fBrick * roughFade);
        brickSlope = (packedBrick.rg * 2.0 - 1.0) * (0.59 * fBrick * normalFade);
      }
    #endif
    diffuseColor.rgb = col;
  }
`;

export interface FacadeMaterial extends THREE.MeshStandardMaterial { userData: { facade: true } }

export function createFacadeMaterial(
  sky: { horizon: THREE.Color; zenith: THREE.Color; ground: THREE.Color },
  tier: string,
  kit = false,
  daylight?: Daylight,
) {
  const pbr = tier === 'high';
  // Brick normal relief is a high-tier extra (PBR walls); medium keeps flat photo brick for frame time.
  // `?fx=relief` forces the medium relief back on for comparison; `?fx=noglass` drops the sky reflection (perf/fx.ts).
  const relief = tier === 'med' && fx.has('relief');
  const glass = !fx.has('noglass');
  const light = tier === 'med' ? daylight?.uniforms : undefined;
  const mat = pbr
    ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86 })
    : new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.name = 'facade';
  daylight?.night.add(mat);
  mat.onBeforeCompile = (shader) => {
    if (light) vertexLambert(shader, light);
    Object.assign(shader.uniforms, daylight?.night.daylight ?? {
      daylightSun: { value: new THREE.Color(0, 0, 0) },
      daylightDirection: { value: new THREE.Vector3(0, 1, 0) },
    });
    Object.assign(shader.uniforms, {
      tBrickA: { value: buildingTextures.brick }, tBrickN: { value: buildingTextures.brickNormal },
      tSlateA: { value: buildingTextures.slate }, tStoneA: { value: buildingTextures.stone },
      tFlat: { value: flatRoofTexture() }, uStoneMetres: { value: BUILDING_TEXTURE_METRES.stone },
      uBrickRef: { value: BUILDING_TEXTURE_REF.brick }, uSlateRef: { value: BUILDING_TEXTURE_REF.slate },
      uStoneRef: { value: BUILDING_TEXTURE_REF.stone }, uFar: { value: tier === 'high' ? 270 : 220 },
      uNight: daylight?.night.uniform ?? { value: 0 },
      uSkyH: { value: sky.horizon }, uSkyZ: { value: sky.zenith }, uGround: { value: sky.ground },
    });
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', FACADE_GLSL_VERT + '\nvoid main() {')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vFacA = aFacA; vFacB = aFacB; vFUv = uv; vGround = aGround; vWPos = (modelMatrix * vec4(position, 1.0)).xyz;');
    // Kit batches carry only slate, brick and plain trim. Omit generic window
    // and wall modules from their shader while keeping the same surface shading.
    shader.fragmentShader = (pbr ? '#define FACADE_PBR\n' : relief ? '#define FACADE_RELIEF\n' : '')
      + (light ? '#define FACADE_VERTEX_LIGHT\n' : '') + (glass ? '' : '#define NO_GLASS_REFLECTION\n') + (kit ? '#define FACADE_KIT\n' : '') + shader.fragmentShader
      .replace('void main() {', FRAG_PARS + '\nvoid main() {')
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + FRAG_COLOR)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        // A modest warm masonry bounce keeps shaded elevations readable under the shared daylight.
        vec3 masonryBounce = diffuseColor.rgb * fBrick * vec3(0.18, 0.15, 0.13);
        #ifdef CAMPUS_NIGHT
          masonryBounce = masonryBounce * (1.0 - 0.88 * uNight) + vec3(1.0, 0.63, 0.29) * (fGlow * uNight * 0.88);
        #endif
        totalEmissiveRadiance += masonryBounce + fReflection * fGlass;
        #if defined(FACADE_VERTEX_LIGHT) && (defined(FACADE_PBR) || defined(FACADE_RELIEF))
          totalEmissiveRadiance += fRelight * diffuseColor.rgb;
        #endif`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = fRough;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n metalnessFactor = fMetal;');
    if (pbr || relief) shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 baseNormal = normal;
        vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition);
        #ifdef FACADE_VERTEX_LIGHT
          vec3 fRelight = vec3(0.0);
        #endif
        #ifdef FACADE_PBR
          normal = perturbBump(-vViewPosition, normal, fBump, faceDirection, 1.0);
        #endif
        // The UV derivatives preserve the brick tangent on rotated walls and landmark geometry.
        if (dot(brickSlope, brickSlope) > 1e-8) {
          vec3 t0 = cross(q1, normal), t1 = cross(normal, q0);
          vec3 tangent = t0 * brickDx.x + t1 * brickDy.x;
          vec3 bitangent = t0 * brickDx.y + t1 * brickDy.y;
          float span = max(dot(tangent, tangent), dot(bitangent, bitangent));
          if (span > 1e-12) {
            vec3 slope = tangent * brickSlope.x + bitangent * brickSlope.y;
            normal = normalize(slope * inversesqrt(span) + normal * sqrt(max(0.0, 1.0 - dot(brickSlope, brickSlope))));
            #ifdef FACADE_VERTEX_LIGHT
              fRelight = surfaceRelight(baseNormal, normal);
            #endif
          }
        }`);
  };
  mat.customProgramCacheKey = () => 'facade-surfaces-' + tier + (kit ? '-kit' : '') + (light ? '-vertex-light' : '') + (relief ? '' : '-flat') + (glass ? '' : '-noglass');
  return mat;
}

/** Attach the shared sky and animation uniforms to materials carried by the landmark batches. */
export function installKitWindowGlow(root: THREE.Object3D, night: Daylight['night'], glint = true) {
  const glazing = new Set<THREE.Material>();
  const water = new Set<THREE.Material>();
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh) || Array.isArray(object.material)) return;
    const { material } = object;
    if (material.name.startsWith('sash:') || material.name === 'glass') glazing.add(material);
    else if (material.name === 'kit-fountain-water') water.add(material);
  });
  for (const material of water) {
    material.customProgramCacheKey = () => 'kit-fountain-water';
    material.onBeforeCompile = shader => {
      bindFountainWater(shader, night);
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', FOUNTAIN_WATER_GLSL + '\nvoid main() {')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          vec3 eye = inverseTransformDirection(normalize(vViewPosition), viewMatrix);
          vec3 worldNormal = inverseTransformDirection(normal, viewMatrix);
          vec3 point = cameraPosition - inverseTransformDirection(vViewPosition, viewMatrix) * length(vViewPosition);
          totalEmissiveRadiance += fountainReflection(point, worldNormal, eye);`);
    };
  }
  let sashes = 0;
  for (const material of glazing) {
    const sash = material.name.startsWith('sash:');
    if (sash) {
      night.add(material);
      sashes++;
    }
    material.customProgramCacheKey = () => (sash ? 'kit-sash-sky' : 'kit-glass-sky') + (glint ? '-glint' : '');
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, night.daylight, { uNight: night.uniform });
      if (sash) shader.vertexShader = `#if defined(CAMPUS_NIGHT) && defined(USE_INSTANCING)
        flat varying float vWindowSeed;
      #endif
      ` + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        #if defined(CAMPUS_NIGHT) && defined(USE_INSTANCING)
          vWindowSeed = fract(sin(dot(instanceMatrix[3].xyz, vec3(19.73, 71.53, 31.19))) * 41278.61);
        #endif`);
      shader.fragmentShader = `uniform float uNight;
      uniform vec3 daylightSky, daylightBounce, daylightSun, daylightDirection;
      #if defined(CAMPUS_NIGHT) && defined(USE_INSTANCING)
        flat varying float vWindowSeed;
      #endif
      ` + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        float pane = ${sash ? 'smoothstep(0.008, 0.03, diffuseColor.b - diffuseColor.r)' : '1.0'};`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, 0.22, pane);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (${fx.has('noglass') ? 'false' : 'pane > 0.0'}) {
          vec3 view = normalize(vViewPosition);
          vec3 ray = inverseTransformDirection(reflect(-view, normal), viewMatrix);
          float rim = 1.0 - clamp(dot(normal, view), 0.0, 1.0), rim2 = rim * rim;
          vec3 sky = mix(daylightBounce, daylightSky, smoothstep(-0.17, 0.42, ray.y));
          totalEmissiveRadiance += pane * sky * (0.17 + 0.7 * rim2 * rim2);
          ${glint ? `float horizon = 1.0 - smoothstep(0.0, 0.24, abs(ray.y));
          float key = max(0.0, dot(daylightDirection, ray));
          totalEmissiveRadiance += pane * daylightSun * (0.13 * horizon * key * key);` : ''}
        }
        #if defined(CAMPUS_NIGHT) && defined(USE_INSTANCING)
          if (vWindowSeed > 0.56) {
            totalEmissiveRadiance += vec3(1.0, 0.63, 0.29) * pane * uNight * (0.28 + 0.60 * vWindowSeed);
          }
        #endif`);
    };
  }
  return sashes;
}
