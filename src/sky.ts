import * as THREE from 'three';
import { mulberry32 } from './geo';
import { lunarPosition, solarPosition } from './astro';
import { createDaylightUniforms } from './materials/daylight';

const palette = (horizon: number, blue: number, zenith: number, ground: number, skyLight: number, bounce: number, key: number) => ({
  horizon: new THREE.Color(horizon), blue: new THREE.Color(blue), zenith: new THREE.Color(zenith), ground: new THREE.Color(ground),
  skyLight: new THREE.Color(skyLight), bounce: new THREE.Color(bounce), key: new THREE.Color(key),
});
const day = palette(0xa7bed4, 0x79a8d1, 0x356fa8, 0x6d8070, 0xd9e8ff, 0xb9aca0, 0xffdfb8);
const dawn = palette(0xe4a28d, 0x8b9ac8, 0x334a82, 0x6d626e, 0xc3caec, 0x918076, 0xffbd8b);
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

// The medium cloud layer is a static noise field. Cache its three octaves in
// one small texture, while the shader still projects and relights it each frame.
function cloudField() {
  const size = 256, data = new Uint8Array(size * size);
  const fract = (x: number) => x - Math.floor(x);
  const mix = THREE.MathUtils.lerp;
  const smooth = THREE.MathUtils.smoothstep;
  const hash = (x: number, y: number) => {
    const a = fract(x * 0.1031), b = fract(y * 0.1031);
    const n = a * (b + 33.33) + b * (a + 33.33) + a * (a + 33.33);
    return fract((a + b + 2 * n) * (a + n));
  };
  function noise(x: number, y: number) {
    const i = Math.floor(x), j = Math.floor(y);
    const u = smooth(x - i, 0, 1), v = smooth(y - j, 0, 1);
    return mix(mix(hash(i, j), hash(i + 1, j), u), mix(hash(i, j + 1), hash(i + 1, j + 1), u), v);
  }
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    // At the shader's 0.02 lower fade bound, projected coordinates stay within ±6.5.
    let x = ((i + 0.5) / size - 0.5) * 13 * 1.6;
    let y = ((j + 0.5) / size - 0.5) * 13 * 1.6;
    let value = 0;
    for (let weight = 0.5; weight >= 0.125; weight *= 0.5) {
      value += weight * noise(x, y);
      x = x * 2.03 + 17;
      y = y * 2.03 + 17;
    }
    data[j * size + i] = Math.round(smooth(value, 0.5, 0.8) * 255);
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RedFormat);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

let heightFogInstalled = false;
function installHeightFog() {
  if (heightFogInstalled) return;
  heightFogInstalled = true;
  THREE.ShaderChunk.fog_pars_vertex += '\n#ifdef USE_FOG\nvarying float vFogHeight;\n#endif\n';
  THREE.ShaderChunk.fog_pars_fragment += '\n#ifdef USE_FOG\nvarying float vFogHeight;\n#endif\n';
  THREE.ShaderChunk.fog_vertex = THREE.ShaderChunk.fog_vertex.replace(
    'vFogDepth = - mvPosition.z;',
    'vFogDepth = -mvPosition.z; vFogHeight = cameraPosition.y + dot(viewMatrix[1].xyz, mvPosition.xyz);',
  );
  THREE.ShaderChunk.fog_fragment = THREE.ShaderChunk.fog_fragment.replace(
    'float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );',
    `
      float range = clamp((vFogDepth - fogNear) / (fogFar - fogNear), 0.0, 1.0);
      float density = mix(5.2, 1.8, clamp((vFogHeight + 20.0) / 170.0, 0.0, 1.0));
      float fogFactor = range <= 0.0 ? 0.0 : range >= 1.0 ? 1.0
        : (1.0 - exp2(-density * range * range)) / (1.0 - exp2(-density));
    `,
  );
}

/** `detail`: 0 = plain gradient (low), 1 = cheap clouds, no environment map (medium), 2 = full clouds + PMREM environment (high). */
export function makeDaylight(renderer: THREE.WebGLRenderer, scene: THREE.Scene, fogRange: readonly [number, number], detail = 2) {
  installHeightFog();
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  // The initial daytime palette is also the high-tier environment map's source.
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
      cloudField: { value: detail === 1 ? cloudField() : null },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position.z = gl_Position.w;
      }`,
    fragmentShader: `
      #define CLOUDS ${detail > 0 ? 'true' : 'false'}
      #define OCT ${detail > 1 ? 5 : 3}
      varying vec3 vDir;
      uniform vec3 zenith, blue, horizon, sun, moon;
      uniform float sunGlow, cloudLight, stars, moonGlow;
      uniform sampler2D skyline, cloudField;
      float h21(vec2 p){
        #if OCT > 3
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        #else
          vec3 q = fract(vec3(p.xyx) * 0.1031);
          q += dot(q, q.yzx + 33.33);
          return fract((q.x + q.y) * q.z);
        #endif
      }
      float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
        return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
      float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < OCT; i++) { s += a * vn(p); p = p * 2.03 + 17.; a *= .5; } return s; }
      void main() {
        vec3 dir = normalize(vDir);
        float h = max(0.0, dir.y);
        vec3 color = mix(horizon, blue, smoothstep(0.0, 0.43, h));
        color = mix(color, zenith, smoothstep(0.24, 1.0, h));
        float angle = 1.0 - clamp(dot(dir, sun), 0.0, 1.0);
        float halo = exp(-angle * 18.0) * smoothstep(0.0, 0.15, h);
        float disk = 1.0 - smoothstep(0.000011, 0.000016, angle);
        color = mix(color, vec3(1.0, 0.83, 0.59), (halo * 0.38 + disk * 0.60) * sunGlow);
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
        // cumulus layer projected onto a plane, thinning toward the horizon; lit from the sun side
        if (CLOUDS && cloudLight > 0.0 && dir.y > 0.02) {
          vec2 cp = dir.xz / (dir.y + 0.12) * 0.9;
          #if OCT > 3
          float c = smoothstep(0.52, 0.78, fbm(cp * 1.3) * 0.75 + fbm(cp * 4.0) * 0.25);
          #else
          float c = texture2D(cloudField, cp / 13.0 + 0.5).r;
          #endif
          c *= smoothstep(0.02, 0.22, dir.y);
          float lit = 0.8 + 0.2 * clamp(dot(normalize(vec3(cp.x, 0.4, cp.y)), sun) * 0.5 + 0.5, 0., 1.);
          vec3 cc = mix(vec3(0.78, 0.82, 0.88), vec3(1.0, 0.99, 0.96), lit);
          color = mix(color, cc, c * 0.85 * cloudLight);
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
          color = mix(color, horizon * vec3(0.64, 0.74, 0.79), (1.0 - smoothstep(profile.r - aa, profile.r + aa, y)) * 0.38);
          color = mix(color, horizon * vec3(0.49, 0.62, 0.69), (1.0 - smoothstep(profile.g - aa, profile.g + aa, y)) * 0.40);
          float rooftops = step(0.0, profile.b) * (1.0 - smoothstep(profile.b - aa, profile.b + aa, y));
          color = mix(color, horizon * vec3(0.55, 0.64, 0.73), rooftops * smoothstep(profile.g - 5.0, profile.g + 1.0, y) * 0.37);
          color = mix(horizon * 0.89, color, smoothstep(-160.0, -30.0, y));
        }
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 24, 12), mat);
  sky.frustumCulled = false;
  sky.renderOrder = 10;
  scene.add(sky, hemisphere, sun);
  // Image-based light and reflections from the sky dome itself (kit glass, copper, trim).
  if (detail > 1) try {
    const envScene = new THREE.Scene(); envScene.add(new THREE.Mesh(sky.geometry, mat));
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(envScene, 0, 0.1, 2000).texture;
    scene.environmentIntensity = 0.38;
    pmrem.dispose();
  } catch (e) { console.warn('environment map unavailable', e); }
  const smooth = THREE.MathUtils.smoothstep;
  const lerp = THREE.MathUtils.lerp;
  function setTime(date: Date) {
    const solar = solarPosition(date);
    const lunar = lunarPosition(date, solar);
    const altitude = solar.altitude;
    sunDir.set(...solar.direction);
    moonDir.set(...lunar.direction);
    const twilight = 1 - smooth(altitude, 1, 20);
    const darkness = 1 - smooth(altitude, -13, -2);
    const warm = sunDir.x > 0 ? dawn : dusk;
    const blend = (name: keyof typeof day, into: THREE.Color) =>
      into.copy(day[name]).lerp(warm[name], twilight).lerp(dark[name], darkness);

    blend('horizon', colors.horizon);
    blend('blue', blue);
    blend('zenith', colors.zenith);
    blend('ground', colors.ground);
    blend('skyLight', hemisphere.color);
    blend('bounce', hemisphere.groundColor);
    blend('key', sun.color);
    fog.color.copy(colors.horizon);

    const moonAbove = smooth(lunar.altitude, -1, 12);
    const sunlight = smooth(altitude, -4, 19);
    // Keep a cool fill even when the Moon is down, then add a little extra moonlight.
    const moonlight = 0.28 + 0.22 * moonAbove * lunar.illuminated;
    keyDirection.copy(nightFillDir).lerp(moonDir, moonAbove).lerp(sunDir, smooth(altitude, -5, 0)).normalize();
    if (keyDirection.y < 0.2) { keyDirection.y = 0.2; keyDirection.normalize(); }
    sun.intensity = lerp(moonlight, 1.95, sunlight);
    sun.position.copy(sun.target.position).addScaledVector(keyDirection, SUN_DISTANCE);
    hemisphere.intensity = lerp(0.62, 1.22, smooth(altitude, -12, 14));
    scene.environmentIntensity = lerp(0.14, 0.38, sunlight);
    renderer.toneMappingExposure = lerp(1.16, 1.05, sunlight);

    daylight.night.update(1 - smooth(altitude, -9, -1));
    daylight.sync();
    const u = mat.uniforms;
    u.sunGlow.value = smooth(altitude, -10, 4);
    u.cloudLight.value = smooth(altitude, -12, 16);
    u.stars.value = 1 - smooth(altitude, -14, -5);
    u.moonGlow.value = smooth(lunar.altitude, -0.5, 2) * (1 - smooth(altitude, -3, 10));
    return {
      sunAltitude: altitude, sunAzimuth: solar.azimuth, moonAltitude: lunar.altitude, moonIlluminated: lunar.illuminated,
      moonVisible: u.moonGlow.value > 0, stars: u.stars.value, lampGlow: daylight.night.uniform.value, litWindows: daylight.night.uniform.value,
    };
  }
  return { sky, sun, sunDir, keyDirection, daylight, colors, setTime };
}
