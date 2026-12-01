import * as THREE from 'three';

export const SKY_COLORS = { horizon: new THREE.Color(0xc9dced), zenith: new THREE.Color(0x447cb7), ground: new THREE.Color(0x6e7a58) };

export function makeDaylight(renderer: THREE.WebGLRenderer, scene: THREE.Scene, fogRange: readonly [number, number]) {
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1;

  // Art-directed clear afternoon. Azimuth runs clockwise from north, with +X east and +Z south.
  const azimuth = THREE.MathUtils.degToRad(230), elevation = THREE.MathUtils.degToRad(37);
  const sunDir = new THREE.Vector3(
    Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), -Math.cos(azimuth) * Math.cos(elevation),
  );
  const sun = new THREE.DirectionalLight(0xffe6c6, 2.15);
  sun.position.copy(sunDir).multiplyScalar(300);
  const hemisphere = new THREE.HemisphereLight(0xdce9ff, 0x84806b, 1.65);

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
      varying vec3 vDir;
      uniform vec3 zenith, blue, horizon, sun;
      void main() {
        vec3 dir = normalize(vDir);
        float h = max(0.0, dir.y);
        vec3 color = mix(horizon, blue, smoothstep(0.0, 0.43, h));
        color = mix(color, zenith, smoothstep(0.24, 1.0, h));
        float angle = 1.0 - clamp(dot(dir, sun), 0.0, 1.0);
        float halo = exp(-angle * 18.0) * smoothstep(0.0, 0.15, h);
        float disk = 1.0 - smoothstep(0.000011, 0.000016, angle);
        color = mix(color, vec3(1.0, 0.83, 0.59), halo * 0.38 + disk * 0.60);
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 24, 12), mat);
  sky.frustumCulled = false;
  sky.renderOrder = 10;
  scene.add(sky, hemisphere, sun);
  return { sky, sun, sunDir };
}
