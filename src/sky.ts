import * as THREE from 'three';

/** Gradient sky dome + sun glow; follows the camera, ignores fog. */
export function makeSky(sunDir: THREE.Vector3, fogColour: THREE.Color) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(0x3d7fd0) }, mid: { value: new THREE.Color(0x9fc9ee) }, horizon: { value: fogColour.clone() }, sun: { value: sunDir.clone().normalize() } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w; }',
    fragmentShader: `varying vec3 vDir; uniform vec3 top; uniform vec3 mid; uniform vec3 horizon; uniform vec3 sun;
      void main(){ float h = clamp(vDir.y, 0.0, 1.0);
        vec3 c = mix(horizon, mid, smoothstep(0.0, 0.18, h)); c = mix(c, top, smoothstep(0.15, 0.8, h));
        float s = max(dot(normalize(vDir), sun), 0.0); c += vec3(1.0,0.93,0.75) * (pow(s, 600.0) * 1.2 + pow(s, 12.0) * 0.12);
        gl_FragColor = vec4(c, 1.0); }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1000, 24, 12), mat);
  mesh.frustumCulled = false; mesh.renderOrder = -10;
  return mesh;
}
