import * as THREE from 'three';
import { mulberry32 } from './geo';
import { lunarPosition, solarPosition } from './astro';
import { createDaylightUniforms } from './materials/daylight';
import { fx } from './perf/fx';

const palette = (horizon: number, blue: number, zenith: number, ground: number, skyLight: number, bounce: number, key: number) => ({
  horizon: new THREE.Color(horizon), blue: new THREE.Color(blue), zenith: new THREE.Color(zenith), ground: new THREE.Color(ground),
  skyLight: new THREE.Color(skyLight), bounce: new THREE.Color(bounce), key: new THREE.Color(key),
});
const day = palette(0xa7bed4, 0x79a8d1, 0x356fa8, 0x6d8070, 0xd9e8ff, 0xb9aca0, 0xffdfb8);
const dawn = palette(0xe4a28d, 0x8b9ac8, 0x334a82, 0x6d626e, 0xc3caec, 0x918076, 0xffbd8b);
const goldenSky = palette(0xffb070, 0xd8a08c, 0x5d7fb8, 0x8a7560, 0xffd9b8, 0xb08a6c, 0xffa04a);
const dusk = palette(0xee9b71, 0x8b82ad, 0x38477b, 0x6a5560, 0xd5bcd7, 0x8d7464, 0xffad6c);
// Night palette is art direction: navy and darker than day, but lifted so fog and
// the sky never go near black and campus surfaces stay readable.
const dark = palette(0x384c70, 0x223454, 0x122038, 0x243248, 0xa8bce6, 0x847e8a, 0xb8c8e8);

export const SUN_DISTANCE = 300;

// Two tree ridges and scattered low rooflines, baked as angular height profiles.
function horizonProfile() {
  const size = 1024, rgb = new Uint8Array(size * 4), random = mulberry32(821);
  for (let i = 0; i < size; i++) {
    const a = i * Math.PI * 2 / size;
    const hill = Math.sin(a * 3 + 0.7) * 12 + Math.sin(a * 5 - 2) * 9 + Math.cos(a * 9) * 4;
    const crown = Math.abs(Math.sin(a * 83)) * 3.5 + Math.abs(Math.cos(a * 151)) * 2.5;
    rgb[i * 4] = Math.round(88 + hill + crown * 0.7);
    rgb[i * 4 + 1] = Math.round(65 + hill * 0.55 + crown * 1.65 + random() * 2);
    rgb[i * 4 + 3] = 255;
  }
  for (let i = 0; i < 80; i++) {
    const start = Math.floor(random() * size), length = 2 + Math.floor(random() * 5);
    const roof = Math.round(rgb[start * 4 + 1] + 4 + random() * 10);
    for (let j = 0; j < length; j++) rgb[((start + j) % size) * 4 + 2] = roof;
  }
  const texture = new THREE.DataTexture(rgb, size, 1);
  texture.wrapS = THREE.RepeatWrapping;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// Tileable cloud field: raw fbm value (coverage is thresholded in the shader so it can
// change with weather/time) on a periodic lattice, so the layer can drift without seams.
function cloudField(size: number, octaves: number) {
  const data = new Uint8Array(size * size);
  const smooth = THREE.MathUtils.smoothstep;
  const lerp = THREE.MathUtils.lerp;
  const hash = (x: number, y: number) => {
    let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const noise = (x: number, y: number, period: number) => {
    const i = Math.floor(x), j = Math.floor(y);
    const u = smooth(x - i, 0, 1), v = smooth(y - j, 0, 1);
    const w = (n: number) => ((n % period) + period) % period;
    const i0 = w(i), i1 = w(i + 1), j0 = w(j), j1 = w(j + 1);
    return lerp(lerp(hash(i0, j0), hash(i1, j0), u), lerp(hash(i0, j1), hash(i1, j1), u), v);
  };
  const base = 6;
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    let value = 0, weight = 0.5, total = 0, period = base;
    for (let o = 0; o < octaves; o++) {
      value += weight * noise((i + 0.5) / size * period + o * 17, (j + 0.5) / size * period + o * 31, period);
      total += weight; weight *= 0.5; period *= 2;
    }
    data[j * size + i] = Math.round(THREE.MathUtils.clamp((value / total - 0.5) * 2.2 + 0.5, 0, 1) * 255);
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RedFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

// Preetham daylight model, adapted from three/examples/jsm/objects/Sky.js (MIT, three.js authors).
// The same maths runs in the dome shader and here on the CPU, so fog and haze use the sky's own horizon.
const SKY = { turbidity: 2.6, rayleigh: 1.25, mie: 0.005, mieG: 0.8, exposure: 0.45 };
const totalRayleigh = [5.804542996261093e-6, 1.3562911419845635e-5, 3.0265902468824876e-5];
const mieConst = [1.8399918514433978e14, 2.7798023919660528e14, 4.0790479543861094e14];
function skyCoefficients(sunY: number) {
  const sunE = 1000 * Math.max(0, 1 - Math.exp(-((1.6110731556870734 - Math.acos(THREE.MathUtils.clamp(sunY, -1, 1))) / 1.5)));
  return {
    sunE,
    // Keep the dome's brightness steadier as the sun drops; the art-directed twilight palette takes over below the horizon.
    exposure: SKY.exposure * Math.min(4, Math.pow(297 / Math.max(sunE, 1), 0.75)),
    betaR: new THREE.Vector3(...totalRayleigh.map((v) => v * SKY.rayleigh)),
    betaM: new THREE.Vector3(...mieConst.map((v) => 0.434 * 0.2 * SKY.turbidity * 10e-18 * v * SKY.mie)),
  };
}
const acesFit = (x: number) => THREE.MathUtils.clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0, 1);
function skyRadiance(dir: THREE.Vector3, sun: THREE.Vector3, k: ReturnType<typeof skyCoefficients>, into: THREE.Color) {
  const zenith = Math.acos(Math.max(0, dir.y));
  const inv = 1 / (Math.cos(zenith) + 0.15 * Math.pow(93.885 - (zenith * 180) / Math.PI, -1.253));
  const cosTheta = dir.dot(sun);
  const rPhase = (3 / (16 * Math.PI)) * (1 + (cosTheta * 0.5 + 0.5) ** 2);
  const g2 = SKY.mieG ** 2;
  const mPhase = (1 / (4 * Math.PI)) * (1 - g2) / Math.pow(1 - 2 * SKY.mieG * cosTheta + g2, 1.5);
  const sunset = THREE.MathUtils.clamp((1 - sun.y) ** 5, 0, 1);
  const out = [0, 1, 2].map((i) => {
    const bR = k.betaR.getComponent(i), bM = k.betaM.getComponent(i);
    const fex = Math.exp(-(bR * 8.4e3 * inv + bM * 1.25e3 * inv));
    const ratio = (bR * rPhase + bM * mPhase) / (bR + bM);
    let lin = Math.pow(k.sunE * ratio * (1 - fex), 1.5);
    lin *= 1 - sunset + sunset * Math.sqrt(k.sunE * ratio * fex);
    return acesFit(((lin + 0.1 * fex) * 0.04 + [0, 0.0003, 0.00075][i]) * k.exposure);
  });
  return into.setRGB(out[0], out[1], out[2]);
}
const SKY_GLSL = `
  uniform vec3 skyBetaR, skyBetaM;
  uniform float skySunE, skyExposure;
  vec3 acesFit(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
  vec3 physicalSky(vec3 dir, vec3 sunDir) {
    float zenithAngle = acos(max(0.0, dir.y));
    float inv = 1.0 / (cos(zenithAngle) + 0.15 * pow(93.885 - zenithAngle * 57.29578, -1.253));
    vec3 fex = exp(-(skyBetaR * 8.4e3 * inv + skyBetaM * 1.25e3 * inv));
    float cosTheta = dot(dir, sunDir);
    float rPhase = 0.05968310 * (1.0 + pow(cosTheta * 0.5 + 0.5, 2.0));
    const float g = ${SKY.mieG.toFixed(3)};
    float mPhase = 0.07957747 * (1.0 - g * g) / pow(1.0 - 2.0 * g * cosTheta + g * g, 1.5);
    vec3 ratio = (skyBetaR * rPhase + skyBetaM * mPhase) / (skyBetaR + skyBetaM);
    vec3 lin = pow(skySunE * ratio * (1.0 - fex), vec3(1.5));
    float sunset = clamp(pow(1.0 - sunDir.y, 5.0), 0.0, 1.0);
    lin *= mix(vec3(1.0), sqrt(skySunE * ratio * fex), sunset);
    return acesFit(((lin + 0.1 * fex) * 0.04 + vec3(0.0, 0.0003, 0.00075)) * skyExposure);
  }
`;

// Aerial perspective: distant fog leans toward a warm, sun-coloured haze when looking
// toward the sun. These are plain {x,y,z(,w)} objects on purpose: UniformsUtils.clone
// copies Vector/Color values per material but keeps plain objects by reference, so every
// built-in material shares (and re-uploads each frame) the same values.
// fogSunColor is in output (display) space like fogColor; w is the tint strength.
export const fogSun = { dir: { x: 0, y: 1, z: 0 }, color: { x: 1, y: 1, z: 1, w: 0 } };
let heightFogInstalled = false;
function installHeightFog() {
  if (heightFogInstalled) return;
  heightFogInstalled = true;
  for (const shader of Object.values(THREE.ShaderLib) as { uniforms: Record<string, THREE.IUniform> }[]) {
    if (!shader.uniforms.fogColor) continue;
    shader.uniforms.fogSunDir = { value: fogSun.dir };
    shader.uniforms.fogSunColor = { value: fogSun.color };
  }
  THREE.ShaderChunk.fog_pars_vertex += '\n#ifdef USE_FOG\nvarying float vFogHeight;\nvarying vec3 vFogDir;\n#endif\n';
  THREE.ShaderChunk.fog_pars_fragment += '\n#ifdef USE_FOG\nvarying float vFogHeight;\nvarying vec3 vFogDir;\nuniform vec3 fogSunDir;\nuniform vec4 fogSunColor;\n#endif\n';
  THREE.ShaderChunk.fog_vertex = THREE.ShaderChunk.fog_vertex.replace(
    'vFogDepth = - mvPosition.z;',
    'vFogDepth = -mvPosition.z; vFogHeight = cameraPosition.y + dot(viewMatrix[1].xyz, mvPosition.xyz); vFogDir = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;',
  );
  THREE.ShaderChunk.fog_fragment = THREE.ShaderChunk.fog_fragment.replace(
    'float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );',
    `
      float range = clamp((vFogDepth - fogNear) / (fogFar - fogNear), 0.0, 1.0);
      float density = mix(5.2, 1.8, clamp((vFogHeight + 20.0) / 170.0, 0.0, 1.0));
      float fogFactor = range <= 0.0 ? 0.0 : range >= 1.0 ? 1.0
        : (1.0 - exp2(-density * range * range)) / (1.0 - exp2(-density));
    `,
  ).replace(
    'gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );',
    `vec3 fogTint = fogColor;
      #ifndef FOG_EXP2
        float toSun = max(dot(normalize(vFogDir), fogSunDir), 0.0);
        fogTint = mix(fogColor, fogSunColor.rgb, fogSunColor.w * toSun * toSun * toSun * toSun);
      #endif
      gl_FragColor.rgb = mix( gl_FragColor.rgb, fogTint, fogFactor );`,
  );
}

/** `detail`: 0 = plain gradient (low), 1 = textured clouds + physical day sky (medium), 2 = detailed clouds (high).
 * Medium and high both get a PMREM environment from the dome, re-captured as the sun moves. */
export function makeDaylight(renderer: THREE.WebGLRenderer, scene: THREE.Scene, fogRange: readonly [number, number], detail = 2, environment = detail > 0) {
  installHeightFog();
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const sunDir = new THREE.Vector3(-0.61, 0.60, 0.51).normalize();
  const keyDirection = sunDir.clone();
  const moonDir = new THREE.Vector3();
  const nightFillDir = new THREE.Vector3(-0.32, 0.86, 0.40).normalize();
  const sun = new THREE.DirectionalLight(day.key, 1.95);
  sun.position.copy(keyDirection).multiplyScalar(SUN_DISTANCE);
  const hemisphere = new THREE.HemisphereLight(day.skyLight, day.bounce, 1.22);
  const daylight = createDaylightUniforms(keyDirection, sun, hemisphere);

  const colors = { horizon: day.horizon.clone(), zenith: day.zenith.clone(), ground: day.ground.clone() };
  const blue = day.blue.clone();
  scene.background = colors.horizon;
  const fog = scene.fog = new THREE.Fog(colors.horizon, ...fogRange);
  // `?fx=noskyfx` keeps the pre-overhaul gradient sky on medium/mobile; `?fx=noclouds` drops the cloud layer (debug).
  // Physical day sky and the cloud layer are high-tier extras; medium/mobile use the art-directed gradient sky.
  const physicalSky = detail > 1 && !fx.has('noskyfx');
  const clouds = detail > 1 && !fx.has('noclouds');
  if (fx.has('noenv')) environment = false;
  const envStep = fx.has('envslow') ? 8 : 2;
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    // These display-referred colors are authored to meet Three's output-space fog.
    toneMapped: false,
    uniforms: {
      zenith: { value: colors.zenith },
      blue: { value: blue },
      horizon: { value: colors.horizon },
      sun: { value: sunDir },
      moon: { value: moonDir },
      sunGlow: { value: 1 },
      cloudLight: { value: 1 },
      stars: { value: 0 },
      moonGlow: { value: 0 },
      skyline: { value: horizonProfile() },
      cloudField: { value: clouds ? cloudField(detail > 1 ? 512 : 256, detail > 1 ? 6 : 5) : null },
      cloudOffset: { value: new THREE.Vector2(0.31, 0.77) },
      cloudCover: { value: 0.56 },
      cloudLit: { value: new THREE.Color(1, 0.99, 0.96) },
      cloudShade: { value: new THREE.Color(0.62, 0.68, 0.77) },
      physical: { value: 0 },
      hazeSun: { value: new THREE.Color(1, 0.8, 0.6) },
      hazeAmount: { value: 0 },
      skyBetaR: { value: new THREE.Vector3() },
      skyBetaM: { value: new THREE.Vector3() },
      skySunE: { value: 0 },
      skyExposure: { value: SKY.exposure },
    },
    // The smooth Rayleigh/Mie gradient is evaluated per vertex on a dense dome (cheap on fill-rate bound GPUs);
    // the sharp part around the sun is the per-pixel halo below.
    vertexShader: `
      varying vec3 vDir;
      varying vec3 vPhysical;
      uniform vec3 sun;
      uniform float physical;
      ${SKY_GLSL}
      void main() {
        vDir = position;
        vec3 d = normalize(position);
        vPhysical = physical > 0.0 ? physicalSky(normalize(vec3(d.x, max(d.y, 0.0), d.z)), sun) : vec3(0.0);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position.z = gl_Position.w;
      }`,
    fragmentShader: `
      #define CLOUDS ${clouds ? 'true' : 'false'}
      #define DETAIL ${detail}
      varying vec3 vDir;
      varying vec3 vPhysical;
      uniform vec3 zenith, blue, horizon, sun, moon, cloudLit, cloudShade, hazeSun;
      uniform float sunGlow, cloudLight, stars, moonGlow, physical, hazeAmount, cloudCover;
      uniform vec2 cloudOffset;
      uniform sampler2D skyline, cloudField;
      float h21(vec2 p){
        vec3 q = fract(vec3(p.xyx) * 0.1031);
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }
      float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
        return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
      float cloudDensity(vec2 uv) {
        float d = texture2D(cloudField, uv).r;
        #if DETAIL > 1
          d = d * 0.78 + texture2D(cloudField, uv * 3.17 + vec2(0.37, 0.61)).r * 0.22;
        #endif
        return d;
      }
      void main() {
        vec3 dir = normalize(vDir);
        float h = max(0.0, dir.y);
        vec3 color = mix(horizon, blue, smoothstep(0.0, 0.43, h));
        color = mix(color, zenith, smoothstep(0.24, 1.0, h));
        #if DETAIL > 0
          color = mix(color, vPhysical, physical);
        #endif
        // Horizon haze matches the distance fog, warmed toward the sun.
        float toSun = max(dot(dir, sun), 0.0);
        float toSun2 = toSun * toSun;
        vec3 haze = mix(horizon, hazeSun, hazeAmount * toSun2 * toSun2);
        color = mix(color, haze, 1.0 - smoothstep(0.0, mix(0.05, 0.13, physical), h));
        float angle = 1.0 - toSun;
        float halo = exp(-angle * 18.0) * smoothstep(0.0, 0.15, h);
        float disk = 1.0 - smoothstep(0.000011, 0.000016, angle);
        color = mix(color, vec3(1.0, 0.83, 0.59), (halo * (0.38 - 0.24 * physical) + disk * 0.60) * sunGlow);
        if (stars > 0.0 && h > 0.025) {
          vec2 uv = vec2(atan(dir.z, dir.x) / 6.2831853, asin(h) / 3.1415927) * vec2(512.0, 256.0);
          vec2 cell = floor(uv);
          float seed = h21(cell);
          if (seed > 0.977) {
            vec2 pos = vec2(h21(cell + 17.0), h21(cell - 13.0)) * 0.62 + 0.19;
            float radius = length(fract(uv) - pos);
            color += vec3(0.55, 0.68, 0.91) * (1.0 - smoothstep(0.035, 0.16, radius))
              * (0.25 + 0.75 * smoothstep(0.977, 1.0, seed)) * stars * smoothstep(0.025, 0.15, h);
          }
        }
        // Drifting cumulus layer projected onto a plane: self-shadowed away from the sun,
        // silver-lined toward it, and fading into the horizon haze.
        if (CLOUDS && cloudLight > 0.0 && dir.y > 0.01) {
          vec2 uv = dir.xz / (dir.y + 0.12) * 0.18 + cloudOffset;
          float d = cloudDensity(uv);
          float cover = smoothstep(cloudCover, cloudCover + 0.3, d) * smoothstep(0.01, 0.2, dir.y);
          if (cover > 0.0) {
            #if DETAIL > 1
              float towardSun = cloudDensity(uv + normalize(sun.xz + vec2(1e-4)) * 0.03);
            #else
              float towardSun = d + 0.08;
            #endif
            float thick = smoothstep(cloudCover, cloudCover + 0.45, d);
            float shade = clamp(thick * 0.45 + (towardSun - d) * 3.0 + 0.2, 0.0, 1.0);
            vec3 cc = mix(cloudLit, cloudShade, shade);
            cc += cloudLit * pow(toSun, 10.0) * (1.0 - thick) * 0.7 * sunGlow;
            cc = mix(cc, haze, (1.0 - smoothstep(0.02, 0.35, dir.y)) * 0.55);
            color = mix(color, cc, cover * 0.92 * cloudLight);
          }
        }
        if (moonGlow > 0.0) {
          float alignment = dot(dir, moon);
          if (alignment > 0.99994) {
            // Light the visible hemisphere of the disc from the actual direction of the Sun.
            vec3 offset = (dir - moon * alignment) / 0.0085;
            float r2 = dot(offset, offset);
            vec3 surface = offset - moon * sqrt(max(0.0, 1.0 - r2));
            float phase = smoothstep(-0.04, 0.08, dot(surface, sun));
            float maria = 0.85 + 0.15 * vn(offset.xy * 5.0 + 17.0);
            color = mix(color, vec3(0.91, 0.95, 1.0) * (0.016 + 0.90 * phase * maria),
              (1.0 - smoothstep(0.83, 1.02, r2)) * moonGlow);
          }
        }
        if (dir.y < 0.105) {
          const float radius = 1920.0;
          vec2 horizontal = normalize(dir.xz + vec2(0.00001));
          float along = dot(cameraPosition.xz, horizontal);
          float groundDistance = sqrt(max(1.0, along * along + radius * radius - dot(cameraPosition.xz, cameraPosition.xz))) - along;
          vec2 edge = cameraPosition.xz + horizontal * groundDistance;
          float y = cameraPosition.y + dir.y * groundDistance / max(0.04, length(dir.xz));
          float u = atan(edge.y, edge.x) / 6.2831853 + 0.5;
          vec3 profile = texture2D(skyline, vec2(u, 0.5)).rgb * 255.0 - 57.0;
          float aa = max(fwidth(y), 0.9);
          color = mix(color, haze * vec3(0.64, 0.74, 0.79), (1.0 - smoothstep(profile.r - aa, profile.r + aa, y)) * 0.38);
          color = mix(color, haze * vec3(0.49, 0.62, 0.69), (1.0 - smoothstep(profile.g - aa, profile.g + aa, y)) * 0.40);
          float rooftops = step(0.0, profile.b) * (1.0 - smoothstep(profile.b - aa, profile.b + aa, y));
          color = mix(color, haze * vec3(0.55, 0.64, 0.73), rooftops * smoothstep(profile.g - 5.0, profile.g + 1.0, y) * 0.37);
          color = mix(haze * 0.89, color, smoothstep(-160.0, -30.0, y));
        }
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 64, 40), mat);
  sky.frustumCulled = false;
  sky.renderOrder = 10;
  scene.add(sky, hemisphere, sun);

  // Image-based light and reflections from the sky dome itself (kit glass, copper, trim).
  // Re-captured when the sun has moved enough to change the dome noticeably.
  let pmrem: THREE.PMREMGenerator | undefined;
  let envTarget: THREE.WebGLRenderTarget | undefined;
  let envAltitude = Infinity;
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(sky.geometry, mat));
  const captureEnvironment = (altitude: number) => {
    if (!environment || Math.abs(altitude - envAltitude) < envStep) return false;
    try {
      pmrem ??= new THREE.PMREMGenerator(renderer);
      const target = pmrem.fromScene(envScene, 0, 0.1, 2000);
      envTarget?.dispose();
      envTarget = target;
      scene.environment = target.texture;
      envAltitude = altitude;
      return true;
    } catch (e) { console.warn('environment map unavailable', e); return false; }
  };

  const smooth = THREE.MathUtils.smoothstep;
  const lerp = THREE.MathUtils.lerp;
  const physicalHorizon = new THREE.Color(), physicalZenith = new THREE.Color(), towardSun = new THREE.Color();
  const probe = new THREE.Vector3(), flatSun = new THREE.Vector3();
  const golden = new THREE.Color(0xffa35a), goldenCloud = new THREE.Color(0xffb486), duskCloud = new THREE.Color(0xd99a9a);
  const scratch = new THREE.Color();
  function setTime(date: Date) {
    const solar = solarPosition(date);
    const lunar = lunarPosition(date, solar);
    const altitude = solar.altitude;
    sunDir.set(...solar.direction);
    moonDir.set(...lunar.direction);
    const twilight = 1 - smooth(altitude, 1, 20);
    const darkness = 1 - smooth(altitude, -13, -2);
    // Golden hour: the sun is low but up; the key light, haze and clouds warm up.
    const goldenHour = smooth(altitude, -3, 1.5) * (1 - smooth(altitude, 9, 16));
    const warm = sunDir.x > 0 ? dawn : dusk;
    // While the low sun is still up, lean the warm palette toward a saturated golden/peach one.
    const goldenMix = goldenHour * smooth(altitude, -1, 2) * 0.85;
    const blend = (name: keyof typeof day, into: THREE.Color) =>
      into.copy(day[name]).lerp(warm[name], twilight).lerp(goldenSky[name], goldenMix * (name === 'ground' ? 0.2 : name === 'skyLight' || name === 'bounce' ? 0.3 : 1)).lerp(dark[name], darkness);

    blend('horizon', colors.horizon);
    blend('blue', blue);
    blend('zenith', colors.zenith);
    blend('ground', colors.ground);
    blend('skyLight', hemisphere.color);
    blend('bounce', hemisphere.groundColor);
    blend('key', sun.color);
    sun.color.lerp(golden, goldenHour * 0.7);

    // Physically based day sky: the dome evaluates it per pixel; fog uses the same model's horizon.
    // The Preetham model is pale near the horizon at low sun; let the warm art palette show through in golden hour.
    const physical = physicalSky ? smooth(altitude, -4, 7) * (1 - 0.78 * goldenMix) : 0;
    const k = skyCoefficients(sunDir.y);
    if (physical > 0) {
      flatSun.set(sunDir.x, 0, sunDir.z).normalize();
      const side = probe.set(-flatSun.z, 0.045, flatSun.x).normalize();
      skyRadiance(side, sunDir, k, physicalHorizon);
      skyRadiance(probe.set(-flatSun.x, 0.045, -flatSun.z).normalize(), sunDir, k, scratch);
      physicalHorizon.lerp(scratch, 0.5);
      skyRadiance(probe.set(0, 1, 0), sunDir, k, physicalZenith);
      colors.horizon.lerp(physicalHorizon, physical * 0.8);
      colors.zenith.lerp(physicalZenith, physical * 0.5);
    }
    fog.color.copy(colors.horizon);
    // Warm, sun-side aerial perspective: strongest in golden hour, a soft glare at midday.
    skyRadiance(probe.set(sunDir.x, Math.max(0.03, sunDir.y), sunDir.z).normalize(), sunDir, k, towardSun);
    towardSun.lerp(golden, Math.max(goldenHour, twilight * 0.6)).lerp(colors.horizon, 1 - smooth(altitude, -7, -1));
    const hazeAmount = smooth(altitude, -8, -1) * lerp(0.25, 0.9, Math.max(goldenHour, twilight * 0.7));
    const u = mat.uniforms;
    u.physical.value = physical;
    u.skyBetaR.value.copy(k.betaR);
    u.skyBetaM.value.copy(k.betaM);
    u.skySunE.value = k.sunE;
    u.skyExposure.value = k.exposure;
    u.hazeSun.value.copy(towardSun);
    u.hazeAmount.value = hazeAmount;
    scratch.copy(towardSun).convertLinearToSRGB();
    Object.assign(fogSun.dir, { x: sunDir.x, y: sunDir.y, z: sunDir.z });
    Object.assign(fogSun.color, { x: scratch.r, y: scratch.g, z: scratch.b, w: hazeAmount });

    const moonAbove = smooth(lunar.altitude, -1, 12);
    const sunlight = smooth(altitude, -4, 16);
    // Keep a cool fill even when the Moon is down, then add a little extra moonlight.
    const moonlight = 0.28 + 0.22 * moonAbove * lunar.illuminated;
    keyDirection.copy(nightFillDir).lerp(moonDir, moonAbove).lerp(sunDir, smooth(altitude, -5, 0)).normalize();
    // Long golden-hour shadows, but never so grazing that walls flicker.
    const minimumKey = lerp(0.2, 0.16, smooth(altitude, -2, 4));
    if (keyDirection.y < minimumKey) { keyDirection.y = minimumKey; keyDirection.normalize(); }
    sun.intensity = lerp(moonlight, 2.15, sunlight) + goldenHour * 0.35;
    sun.position.copy(sun.target.position).addScaledVector(keyDirection, SUN_DISTANCE);
    hemisphere.intensity = lerp(0.62, 1.22, smooth(altitude, -12, 14)) + goldenHour * 0.15;
    scene.environmentIntensity = lerp(0.14, 0.42, sunlight);
    renderer.toneMappingExposure = lerp(1.16, 1.05, sunlight) + goldenHour * 0.1;

    daylight.night.update(1 - smooth(altitude, -9, -1));
    daylight.sync();
    u.sunGlow.value = smooth(altitude, -10, 4);
    u.cloudLight.value = smooth(altitude, -12, 16);
    u.stars.value = 1 - smooth(altitude, -14, -5);
    u.moonGlow.value = smooth(lunar.altitude, -0.5, 2) * (1 - smooth(altitude, -3, 10));
    // Clouds: white with blue-grey undersides by day; peach and rose around sunset.
    u.cloudLit.value.setRGB(1, 0.99, 0.96).lerp(goldenCloud, Math.max(goldenHour, twilight * 0.5)).lerp(duskCloud, darkness * 0.6);
    u.cloudShade.value.copy(colors.zenith).lerp(scratch.setRGB(0.6, 0.64, 0.7), 0.6).lerp(duskCloud, goldenHour * 0.3);
    captureEnvironment(altitude);
    return {
      sunAltitude: altitude, sunAzimuth: solar.azimuth, moonAltitude: lunar.altitude, moonIlluminated: lunar.illuminated,
      moonVisible: u.moonGlow.value > 0, stars: u.stars.value, lampGlow: daylight.night.uniform.value, litWindows: daylight.night.uniform.value,
      physicalSky: Math.round(physical * 100) / 100, goldenHour: Math.round(goldenHour * 100) / 100,
      goldenUp: goldenMix / 0.85,
      /** 0 at night, 1 in full daylight: post-processing grades less strongly in the dark. */
      daylight: sunlight,
    };
  }
  /** Drift the cloud layer (seconds of real time). */
  const animate = (seconds: number) => { mat.uniforms.cloudOffset.value.set(0.31 + seconds * 0.0011, 0.77 + seconds * 0.0004); };
  return { sky, sun, sunDir, keyDirection, daylight, colors, setTime, animate };
}
