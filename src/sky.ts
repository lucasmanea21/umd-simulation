import * as THREE from 'three';
import { mulberry32 } from './geo';

export const SKY_COLORS = { horizon: new THREE.Color(0xa7bed4), zenith: new THREE.Color(0x356fa8), ground: new THREE.Color(0x6d8070) };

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

  // Art-directed clear afternoon. Azimuth runs clockwise from north, with +X east and +Z south.
  const azimuth = THREE.MathUtils.degToRad(230), elevation = THREE.MathUtils.degToRad(37);
  const sunDir = new THREE.Vector3(
    Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), -Math.cos(azimuth) * Math.cos(elevation),
  );
  const sun = new THREE.DirectionalLight(0xffdfb8, 1.95);
  sun.position.copy(sunDir).multiplyScalar(300);
  const hemisphere = new THREE.HemisphereLight(0xd9e8ff, 0xb9aca0, 1.22);

  const { horizon, zenith } = SKY_COLORS;
  scene.background = horizon;
  scene.fog = new THREE.Fog(horizon, ...fogRange);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    // These display-referred colors are authored to meet Three's output-space fog.
    toneMapped: false,
    uniforms: {
      zenith: { value: zenith },
      blue: { value: new THREE.Color(0x79a8d1) },
      horizon: { value: horizon },
      sun: { value: sunDir },
      skyline: { value: horizonProfile() },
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
      uniform vec3 zenith, blue, horizon, sun;
      uniform sampler2D skyline;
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
        color = mix(color, vec3(1.0, 0.83, 0.59), halo * 0.38 + disk * 0.60);
        // cumulus layer projected onto a plane, thinning toward the horizon; lit from the sun side
        if (CLOUDS && dir.y > 0.02) {
          vec2 cp = dir.xz / (dir.y + 0.12) * 0.9;
          #if OCT > 3
          float c = smoothstep(0.52, 0.78, fbm(cp * 1.3) * 0.75 + fbm(cp * 4.0) * 0.25);
#else
          float c = smoothstep(0.5, 0.8, fbm(cp * 1.6));
#endif
          c *= smoothstep(0.02, 0.22, dir.y);
          float lit = 0.8 + 0.2 * clamp(dot(normalize(vec3(cp.x, 0.4, cp.y)), sun) * 0.5 + 0.5, 0., 1.);
          vec3 cc = mix(vec3(0.78, 0.82, 0.88), vec3(1.0, 0.99, 0.96), lit);
          color = mix(color, cc, c * 0.85);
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
  return { sky, sun, sunDir, hemisphere };
}
