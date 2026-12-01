import * as THREE from 'three';

export const SKY_COLORS = { horizon: new THREE.Color(0xc9dced), zenith: new THREE.Color(0x447cb7), ground: new THREE.Color(0x6e7a58) };

/** `detail`: 0 = plain gradient (low), 1 = cheap clouds, no environment map (medium), 2 = full clouds + PMREM environment (high). */
export function makeDaylight(renderer: THREE.WebGLRenderer, scene: THREE.Scene, fogRange: readonly [number, number], detail = 2) {
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;

  // Art-directed clear afternoon. Azimuth runs clockwise from north, with +X east and +Z south.
  const azimuth = THREE.MathUtils.degToRad(230), elevation = THREE.MathUtils.degToRad(37);
  const sunDir = new THREE.Vector3(
    Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), -Math.cos(azimuth) * Math.cos(elevation),
  );
  const sun = new THREE.DirectionalLight(0xffe6c6, 2.15);
  sun.position.copy(sunDir).multiplyScalar(300);
  const hemisphere = new THREE.HemisphereLight(0xdce9ff, 0x7d7a62, 1.35);

  const horizon = new THREE.Color(0xc9dced);
  scene.background = horizon;
  scene.fog = new THREE.Fog(horizon, ...fogRange);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    // These display-referred colors are authored to meet Three's output-space fog.
    toneMapped: false,
    uniforms: {
      zenith: { value: new THREE.Color(0x447cb7) },
      blue: { value: new THREE.Color(0x83b4df) },
      horizon: { value: horizon },
      sun: { value: sunDir },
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
      float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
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
  return { sky, sun, sunDir };
}
