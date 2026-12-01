// GLSL helpers shared by the facade and ground shaders.
export const COMMON_GLSL = /* glsl */ `
float fH21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float fSdBox(vec2 p, vec2 b){ vec2 d = abs(p) - b; return length(max(d, 0.)) + min(max(d.x, d.y), 0.); }
float fCov(float d, float fw){ return clamp(0.5 - d / fw, 0., 1.); }
float fNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(fH21(i), fH21(i+vec2(1,0)), f.x), mix(fH21(i+vec2(0,1)), fH21(i+vec2(1,1)), f.x), f.y); }
vec3 fSky(vec3 r){ float h = clamp(r.y, -1., 1.); return h > 0. ? mix(uSkyH, uSkyZ, smoothstep(0., .65, h)) : mix(uSkyH, uGround, smoothstep(0., .35, -h)); }
vec3 perturbBump(vec3 pos, vec3 n, float h, float fd, float gain){
  vec3 sx = dFdx(pos), sy = dFdy(pos); vec2 d = vec2(dFdx(h), dFdy(h)) * gain;
  vec3 r1 = cross(sy, n), r2 = cross(n, sx); float det = dot(sx, r1) * fd;
  if (abs(det) < 1e-10) return n;
  vec3 pn = abs(det) * n - sign(det) * (d.x * r1 + d.y * r2);
  return dot(pn, pn) > 1e-20 ? normalize(pn) : n;
}
`;
