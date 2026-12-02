import type * as THREE from 'three';

export interface Daylight {
  direction: THREE.Vector3;
  sun: THREE.DirectionalLight;
  hemisphere: THREE.HemisphereLight;
}

export function daylightUniforms(light: Daylight) {
  return {
    daylightSun: { value: light.sun.color.clone().multiplyScalar(light.sun.intensity / Math.PI) },
    daylightDirection: { value: light.direction },
    daylightSky: { value: light.hemisphere.color.clone().multiplyScalar(light.hemisphere.intensity / Math.PI) },
    daylightBounce: { value: light.hemisphere.groundColor.clone().multiplyScalar(light.hemisphere.intensity / Math.PI) },
  };
}

/** Unshadowed sun and hemisphere lighting on static meshes with baked normals. */
export function vertexLambert(shader: { uniforms: object; vertexShader: string; fragmentShader: string }, uniforms: ReturnType<typeof daylightUniforms>) {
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
