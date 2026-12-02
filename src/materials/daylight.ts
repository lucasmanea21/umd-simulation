import type * as THREE from 'three';

export type Daylight = ReturnType<typeof createDaylightUniforms>;

export function createDaylightUniforms(direction: THREE.Vector3, sun: THREE.DirectionalLight, hemisphere: THREE.HemisphereLight) {
  const uniforms = {
    daylightSun: { value: sun.color.clone() },
    daylightDirection: { value: direction },
    daylightSky: { value: hemisphere.color.clone() },
    daylightBounce: { value: hemisphere.groundColor.clone() },
  };
  return {
    uniforms,
    night: { value: 0 },
    sync() {
      uniforms.daylightSun.value.copy(sun.color).multiplyScalar(sun.intensity / Math.PI);
      uniforms.daylightSky.value.copy(hemisphere.color).multiplyScalar(hemisphere.intensity / Math.PI);
      uniforms.daylightBounce.value.copy(hemisphere.groundColor).multiplyScalar(hemisphere.intensity / Math.PI);
    },
  };
}

/** Unshadowed sun and hemisphere lighting on static meshes with baked normals. */
export function vertexLambert(shader: { uniforms: object; vertexShader: string; fragmentShader: string }, uniforms: Daylight['uniforms']) {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = 'uniform vec3 daylightSun, daylightDirection, daylightSky, daylightBounce; varying vec3 vDaylight;\n'
    + shader.vertexShader.replace('#include <normal_vertex>', `#include <normal_vertex>
      vec3 n = normalize(mat3(modelMatrix) * normal);
      vDaylight = daylightSun * max(0.0, dot(n, daylightDirection)) + mix(daylightBounce, daylightSky, n.y * 0.5 + 0.5);
    `);
  shader.fragmentShader = 'varying vec3 vDaylight;\n' + shader.fragmentShader.replace(
    'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;',
    'vec3 outgoingLight = vDaylight * diffuseColor.rgb + totalEmissiveRadiance;',
  );
}
