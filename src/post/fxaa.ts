import * as THREE from 'three';

/** Filter the resolved, display-space image so fog, MSAA and scene tone mapping keep their normal paths. */
export function createFxaa(renderer: THREE.WebGLRenderer, msaa: boolean, fast: boolean) {
  const size = new THREE.Vector2();
  const target = Object.assign(new THREE.WebGLRenderTarget(1, 1, {
    samples: msaa ? Math.min(renderer.capabilities.maxSamples, 4) : 0,
    stencilBuffer: true,
    // The full-screen pass reads only color. Depth and stencil are needed in the scene pass.
    resolveDepthBuffer: false,
    resolveStencilBuffer: false,
    colorSpace: THREE.SRGBColorSpace,
    internalFormat: 'RGBA8',
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  }), {
    // In r170 this is the renderer's display-target path. It applies the same
    // output transform and output-space fog as a direct canvas render.
    isXRRenderTarget: true,
  });
  const material = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, toneMapped: false,
    uniforms: { image: { value: target.texture }, texel: { value: new THREE.Vector2() }, filterEdges: { value: true } },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = position.xy * 0.5 + 0.5;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }`,
    fragmentShader: fast ? `
      uniform sampler2D image;
      uniform vec2 texel;
      uniform bool filterEdges;
      varying vec2 vUv;
      float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
      void main() {
        vec3 center = texture2D(image, vUv).rgb;
        if (!filterEdges) {
          gl_FragColor = vec4(center, 1.0);
          return;
        }
        float c = luma(center);
        float x = luma(texture2D(image, vUv + vec2(texel.x, 0.0)).rgb);
        float y = luma(texture2D(image, vUv + vec2(0.0, texel.y)).rgb);
        float hi = max(c, max(x, y));
        float dx = abs(x - c), dy = abs(y - c);
        float contrast = max(dx, dy);
        if (contrast > max(0.045, hi * 0.16)) {
          vec2 offset = texel * vec2(dy, dx) / max(dx + dy, 0.001) * 0.56;
          vec3 a = texture2D(image, vUv - offset).rgb;
          vec3 b = texture2D(image, vUv + offset).rgb;
          center = mix(center, (a + b) * 0.5, 0.72);
        }
        gl_FragColor = vec4(center, 1.0);
      }` : `
      uniform sampler2D image;
      uniform vec2 texel;
      varying vec2 vUv;
      float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
      void main() {
        vec3 center = texture2D(image, vUv).rgb;
        float nw = luma(texture2D(image, vUv - texel).rgb);
        float ne = luma(texture2D(image, vUv + texel * vec2(1.0, -1.0)).rgb);
        float sw = luma(texture2D(image, vUv + texel * vec2(-1.0, 1.0)).rgb);
        float se = luma(texture2D(image, vUv + texel).rgb);
        float lo = min(luma(center), min(min(nw, ne), min(sw, se)));
        float hi = max(luma(center), max(max(nw, ne), max(sw, se)));
        if (hi - lo < max(0.035, hi * 0.14)) {
          gl_FragColor = vec4(center, 1.0);
          return;
        }
        vec2 dir = vec2(sw + se - nw - ne, nw + sw - ne - se);
        float reduction = max((nw + ne + sw + se) * 0.03125, 0.0078125);
        dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + reduction), -6.0, 6.0) * texel;
        vec3 inner = 0.5 * (texture2D(image, vUv - dir / 6.0).rgb + texture2D(image, vUv + dir / 6.0).rgb);
        vec3 outer = 0.5 * inner + 0.25 * (texture2D(image, vUv - dir * 0.5).rgb + texture2D(image, vUv + dir * 0.5).rgb);
        float mid = luma(outer);
        gl_FragColor = vec4(mid < lo || mid > hi ? inner : outer, 1.0);
      }`,
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const triangle = new THREE.Mesh(geometry, material);
  triangle.frustumCulled = false;
  const screen = new THREE.Scene();
  screen.add(triangle);
  const screenCamera = new THREE.Camera();
  return (scene: THREE.Scene, camera: THREE.Camera, filterEdges: boolean) => {
    renderer.getDrawingBufferSize(size);
    if (target.width !== size.x || target.height !== size.y) {
      target.setSize(size.x, size.y);
      material.uniforms.texel.value.set(1 / size.x, 1 / size.y);
    }
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    material.uniforms.filterEdges.value = filterEdges;
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.render(screen, screenCamera);
    renderer.autoClear = autoClear;
  };
}
