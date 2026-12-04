// GLSL helpers shared by the facade and ground shaders.
export const COMMON_GLSL = /* glsl */ `
float fH21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float fSdBox(vec2 p, vec2 b){ vec2 d = abs(p) - b; return length(max(d, 0.)) + min(max(d.x, d.y), 0.); }
float fCov(float d, float fw){ return clamp(0.5 - d / fw, 0., 1.); }
float fNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(fH21(i), fH21(i+vec2(1,0)), f.x), mix(fH21(i+vec2(0,1)), fH21(i+vec2(1,1)), f.x), f.y); }
vec3 fSky(vec3 r){ float h = clamp(r.y, -1., 1.); return h > 0. ? mix(uSkyH, uSkyZ, smoothstep(0., .65, h)) : mix(uSkyH, uGround, smoothstep(0., .35, -h)); }
float fresnelSchlick(float cosine, float f0) {
  float x = 1.0 - clamp(cosine, 0.0, 1.0), x2 = x * x;
  return f0 + (1.0 - f0) * x2 * x2 * x;
}
vec3 perturbBump(vec3 pos, vec3 n, float h, float fd, float gain){
  vec3 sx = dFdx(pos), sy = dFdy(pos); vec2 d = vec2(dFdx(h), dFdy(h)) * gain;
  vec3 r1 = cross(sy, n), r2 = cross(n, sx); float det = dot(sx, r1) * fd;
  if (abs(det) < 1e-10) return n;
  vec3 pn = abs(det) * n - sign(det) * (d.x * r1 + d.y * r2);
  return dot(pn, pn) > 1e-20 ? normalize(pn) : n;
}
`;

export const SURFACE_LIGHT_GLSL = /* glsl */ `
uniform vec3 daylightSun, daylightDirection;
vec3 surfaceRelight(vec3 positionNormal, vec3 detailNormal) {
  vec3 key = mat3(viewMatrix) * daylightDirection;
  return daylightSun * (max(dot(detailNormal, key), 0.0) - max(dot(positionNormal, key), 0.0));
}
`;

// Add a small diffuse contribution around the key-light terminator. Ambient and shadows still come from Three.
export const SOFT_LIGHT_GLSL = /* glsl */ `
float facing = dot(normal, normalize(vViewPosition));
float rim = 1.0 - clamp(facing, 0.0, 1.0);
vec3 softLight = getHemisphereLightIrradianceFallback(normal) * (0.028 + 0.045 * rim * rim);
#if NUM_DIR_LIGHTS > 0
  float lit = dot(normal, directionalLights[0].direction);
  float wrap = max(0.0, 1.0 - abs(lit * 1.6 - 0.18));
  softLight += directionalLights[0].color * (0.045 * wrap);
#endif
`;

export const SOFT_LIGHT_PARS = /* glsl */ `
vec3 getHemisphereLightIrradianceFallback(vec3 n) {
  #if NUM_HEMI_LIGHTS > 0
    return getHemisphereLightIrradiance(hemisphereLights[0], n);
  #else
    return ambientLightColor;
  #endif
}
`;
