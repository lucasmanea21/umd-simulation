import type { Daylight } from './daylight';
import { fx } from '../perf/fx';

/** `?fx=nowater` (debug): flat, glint-free water everywhere. */
export const WATER_FLAT = fx.has('nowater');

// Shared by open water and the fountain basins.
export const WATER_RIPPLES_GLSL = /* glsl */ `
${WATER_FLAT ? '#define WATER_FLAT' : ''}
vec3 waterNormal(vec2 p, float time, float fine) {
  #ifdef WATER_FLAT
    return vec3(0.0, 1.0, 0.0);
  #endif
  float swell = cos(dot(p, vec2(0.68, 1.05)) + time * 1.06);
  float crossWave = cos(dot(p, vec2(2.85, -1.51)) - time * 1.62 + 0.62 * swell);
  float chop = cos(dot(p, vec2(-4.10, 5.31)) + time * 2.24 + 0.72 * crossWave);
  vec2 slope = vec2(0.016, 0.033) * swell
    + fine * (vec2(0.038, -0.023) * crossWave + vec2(-0.019, 0.025) * chop);
  return normalize(vec3(slope.x, 1.0, slope.y));
}

vec3 waterGlint(vec3 normal, vec3 eye, vec3 key, vec3 keyColor) {
  #ifdef WATER_FLAT
    return vec3(0.0);
  #endif
  vec3 halfway = normalize(eye + key);
  float alignment = max(0.0, dot(normal, halfway));
  // pow(alignment, 32) and pow(sheen, 7) by repeated squaring.
  float a2 = alignment * alignment, a4 = a2 * a2, a8 = a4 * a4, a16 = a8 * a8;
  float sheen = a16 * a16;
  float s2 = sheen * sheen, s4 = s2 * s2;
  float sparkle = s4 * s2 * sheen;
  return keyColor * (0.15 * sheen + 1.05 * sparkle);
}
`;

export const FOUNTAIN_WATER_GLSL = /* glsl */ `
uniform float uWaterTime;
uniform vec3 daylightDirection, daylightSun, daylightSky, daylightBounce;
${WATER_RIPPLES_GLSL}
vec3 fountainReflection(vec3 point, vec3 baseNormal, vec3 eye) {
  vec3 n;
  if (baseNormal.y > 0.5) {
    n = waterNormal(point.xz * 2.0, uWaterTime, 1.0);
  } else {
    // Run the ripple crests downhill on the spillway faces.
    vec3 ripple = waterNormal(vec2(point.x + point.z, point.y * 2.5 + uWaterTime * 1.25), uWaterTime, 1.0);
    n = normalize(baseNormal + vec3(ripple.x, ripple.z, -ripple.x));
  }
  float rim = 1.0 - clamp(dot(n, eye), 0.0, 1.0), r2 = rim * rim;
  float towardSky = reflect(-eye, n).y;
  vec3 sky = mix(daylightBounce, daylightSky, smoothstep(-0.15, 0.25, towardSky));
  return sky * (0.10 + 0.57 * r2 * r2) + waterGlint(n, eye, daylightDirection, daylightSun) * 0.7;
}
`;

export function bindFountainWater(shader: { uniforms: object }, night: Daylight['night']) {
  Object.assign(shader.uniforms, night.daylight, { uWaterTime: night.surfaceTime });
}
