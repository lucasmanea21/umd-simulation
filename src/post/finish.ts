import * as THREE from 'three';

/**
 * Display-space post chain. The scene renders into a target flagged `isXRRenderTarget`, which in r170 is the
 * renderer's display-target path: ACES tone mapping, sRGB encoding and output-space fog all happen in the scene
 * pass exactly as for a direct canvas render, and the art-directed (display-referred) sky and night palette keep
 * their look. Everything here therefore works on display-referred colour and never tone maps or encodes again.
 *
 * Passes (each optional, chosen per tier and toggled by adaptive quality):
 *  - AO: half-resolution scalable ambient obscurance from the resolved depth buffer (high).
 *  - Bloom: quarter-resolution threshold + two separable blur iterations (high), mostly lamps,
 *    lit windows and the sun.
 *  - Final: edge AA (fast 3-tap or FXAA-style), AO and bloom composite, then a light grade:
 *    s-curve contrast, saturation, warm/cool balance and a soft vignette.
 */
export interface FinishOptions {
  msaa: boolean;
  /** Cheap 3-tap edge filter (low/mobile/MSAA medium) instead of the FXAA-style filter. */
  fast: boolean;
  ao: boolean;
  bloom: boolean;
}

export interface Grade {
  /** 0 = off. Strength of the s-curve. */
  contrast: number;
  saturation: number;
  vignette: number;
  /** Positive warms, negative cools (display-space white balance nudge). */
  warmth: number;
  bloom: number;
  ao: number;
}

const VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }`;

const FINAL = `
  uniform sampler2D image;
  uniform vec2 texel;
  uniform bool filterEdges;
  uniform vec4 grade;
  uniform float warmth;
  #ifdef USE_AO
    uniform sampler2D aoMap;
    uniform vec2 aoTexel;
    uniform float aoStrength;
  #endif
  #ifdef USE_BLOOM
    uniform sampler2D bloomMap;
    uniform float bloomStrength;
  #endif
  varying vec2 vUv;
  float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
  vec3 edges() {
    vec3 center = texture2D(image, vUv).rgb;
    if (!filterEdges) return center;
    #ifdef FAST_AA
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
      return center;
    #else
      float nw = luma(texture2D(image, vUv - texel).rgb);
      float ne = luma(texture2D(image, vUv + texel * vec2(1.0, -1.0)).rgb);
      float sw = luma(texture2D(image, vUv + texel * vec2(-1.0, 1.0)).rgb);
      float se = luma(texture2D(image, vUv + texel).rgb);
      float lo = min(luma(center), min(min(nw, ne), min(sw, se)));
      float hi = max(luma(center), max(max(nw, ne), max(sw, se)));
      if (hi - lo < max(0.035, hi * 0.14)) return center;
      vec2 dir = vec2(sw + se - nw - ne, nw + sw - ne - se);
      float reduction = max((nw + ne + sw + se) * 0.03125, 0.0078125);
      dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + reduction), -6.0, 6.0) * texel;
      vec3 inner = 0.5 * (texture2D(image, vUv - dir / 6.0).rgb + texture2D(image, vUv + dir / 6.0).rgb);
      vec3 outer = 0.5 * inner + 0.25 * (texture2D(image, vUv - dir * 0.5).rgb + texture2D(image, vUv + dir * 0.5).rgb);
      float mid = luma(outer);
      return mid < lo || mid > hi ? inner : outer;
    #endif
  }
  void main() {
    vec3 color = edges();
    #ifdef USE_AO
      // Four bilinear taps over the half-resolution AO soften its sampling pattern.
      float ao = 0.25 * (texture2D(aoMap, vUv + aoTexel * vec2(-0.5, -0.5)).r + texture2D(aoMap, vUv + aoTexel * vec2(0.5, -0.5)).r
        + texture2D(aoMap, vUv + aoTexel * vec2(-0.5, 0.5)).r + texture2D(aoMap, vUv + aoTexel * vec2(0.5, 0.5)).r);
      color *= mix(1.0, ao, aoStrength);
    #endif
    #ifdef USE_BLOOM
      vec3 glow = texture2D(bloomMap, vUv).rgb * bloomStrength;
      color = 1.0 - (1.0 - color) * (1.0 - glow);
    #endif
    // grade.x: s-curve amount, grade.y: saturation, grade.z: vignette.
    // Pivot near the scene's mid-grey (0.4) so the curve adds punch without dimming the image overall.
    vec3 t = clamp(color / 0.8, 0.0, 1.0);
    vec3 curve = mix(color, 0.8 * t * t * (3.0 - 2.0 * t) + max(color - 0.8, 0.0), 1.0);
    color = mix(color, curve, grade.x) * (1.0 + 0.06 * grade.x);
    float l = luma(color);
    color = max(vec3(0.0), mix(vec3(l), color, grade.y));
    color *= vec3(1.0 + warmth, 1.0 + warmth * 0.25, 1.0 - warmth);
    vec2 v = vUv - 0.5;
    color *= 1.0 - grade.z * smoothstep(0.18, 0.62, dot(v, v) * 1.6);
    gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
  }`;

const AO = `
  uniform sampler2D depthMap;
  uniform mat4 projectionInverse;
  uniform vec2 aoTexel;
  uniform float radius;
  uniform vec2 projScale; // pixels-per-metre-at-1m in UV units, per axis (x differs from y on non-square views)
  varying vec2 vUv;
  vec3 viewPosition(vec2 uv) {
    float depth = texture2D(depthMap, uv).r;
    vec4 clip = vec4(vec3(uv, depth) * 2.0 - 1.0, 1.0);
    vec4 view = projectionInverse * clip;
    return view.xyz / view.w;
  }
  void main() {
    float depth = texture2D(depthMap, vUv).r;
    if (depth >= 0.99999) { gl_FragColor = vec4(1.0); return; }
    vec3 p = viewPosition(vUv);
    float distance = -p.z;
    // Normal from the nearer of the two neighbours on each axis, so silhouettes stay clean.
    vec3 px = viewPosition(vUv + vec2(aoTexel.x, 0.0)), nx = viewPosition(vUv - vec2(aoTexel.x, 0.0));
    vec3 py = viewPosition(vUv + vec2(0.0, aoTexel.y)), ny = viewPosition(vUv - vec2(0.0, aoTexel.y));
    vec3 dx = abs(px.z - p.z) < abs(nx.z - p.z) ? px - p : p - nx;
    vec3 dy = abs(py.z - p.z) < abs(ny.z - p.z) ? py - p : p - ny;
    vec3 n = normalize(cross(dx, dy));
    vec2 screenRadius = radius * projScale / distance;
    float angle = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
    float occlusion = 0.0;
    const int SAMPLES = 6;
    for (int i = 0; i < SAMPLES; i++) {
      float t = (float(i) + 0.5) / float(SAMPLES);
      float a = angle + t * 14.0;
      vec2 offset = vec2(cos(a), sin(a)) * screenRadius * t;
      vec3 s = viewPosition(vUv + offset);
      vec3 v = s - p;
      float vv = dot(v, v);
      float range = max(0.0, 1.0 - vv / (radius * radius * 1.8));
      occlusion += max(0.0, dot(v, n) - 0.02 * distance) / (vv + 0.05) * range;
    }
    occlusion = clamp(occlusion * 2.0 / float(SAMPLES), 0.0, 1.0);
    occlusion *= 1.0 - smoothstep(60.0, 140.0, distance);
    gl_FragColor = vec4(vec3(1.0 - occlusion), 1.0);
  }`;

const EXTRACT = `
  uniform sampler2D image;
  uniform vec2 texel;
  uniform float threshold;
  varying vec2 vUv;
  void main() {
    vec3 c = 0.25 * (texture2D(image, vUv + texel * vec2(-1.0, -1.0)).rgb + texture2D(image, vUv + texel * vec2(1.0, -1.0)).rgb
      + texture2D(image, vUv + texel * vec2(-1.0, 1.0)).rgb + texture2D(image, vUv + texel * vec2(1.0, 1.0)).rgb);
    float l = max(c.r, max(c.g, c.b));
    float knee = smoothstep(threshold, threshold + 0.18, l);
    gl_FragColor = vec4(c * knee, 1.0);
  }`;

const BLUR = `
  uniform sampler2D image;
  uniform vec2 step;
  varying vec2 vUv;
  void main() {
    // 9-tap Gaussian folded into 5 bilinear fetches.
    vec3 c = texture2D(image, vUv).rgb * 0.2270270270;
    c += (texture2D(image, vUv + step * 1.3846153846).rgb + texture2D(image, vUv - step * 1.3846153846).rgb) * 0.3162162162;
    c += (texture2D(image, vUv + step * 3.2307692308).rgb + texture2D(image, vUv - step * 3.2307692308).rgb) * 0.0702702703;
    gl_FragColor = vec4(c, 1.0);
  }`;

function quad(material: THREE.ShaderMaterial) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(mesh);
  return { scene, mesh };
}

function pass(fragmentShader: string, uniforms: Record<string, THREE.IUniform>, defines: Record<string, string> = {}) {
  const material = new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader, uniforms, defines, depthTest: false, depthWrite: false, toneMapped: false });
  return { material, ...quad(material) };
}

const colourTarget = (scale = 1) => Object.assign(new THREE.WebGLRenderTarget(1, 1, {
  depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, internalFormat: 'RGBA8',
}), { scale });

export function createFinish(renderer: THREE.WebGLRenderer, options: FinishOptions) {
  const size = new THREE.Vector2();
  const features = { ao: options.ao, bloom: options.bloom };
  const target = Object.assign(new THREE.WebGLRenderTarget(1, 1, {
    samples: options.msaa ? Math.min(renderer.capabilities.maxSamples, 4) : 0,
    stencilBuffer: true,
    // The full-screen passes read colour, and depth only for AO.
    resolveDepthBuffer: options.ao,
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
  if (options.ao) {
    const depth = new THREE.DepthTexture(1, 1, THREE.UnsignedInt248Type);
    depth.format = THREE.DepthStencilFormat;
    target.depthTexture = depth;
  }

  const finalPass = pass(FINAL, {
    image: { value: target.texture }, texel: { value: new THREE.Vector2() }, filterEdges: { value: true },
    grade: { value: new THREE.Vector4(0, 1, 0, 0) }, warmth: { value: 0 },
    aoMap: { value: null }, aoTexel: { value: new THREE.Vector2() }, aoStrength: { value: 0 },
    bloomMap: { value: null }, bloomStrength: { value: 0 },
  });
  const setDefines = () => {
    const d: Record<string, string> = {};
    if (options.fast) d.FAST_AA = '';
    if (features.ao) d.USE_AO = '';
    if (features.bloom) d.USE_BLOOM = '';
    finalPass.material.defines = d;
    finalPass.material.needsUpdate = true;
  };
  setDefines();

  const aoTarget = options.ao ? colourTarget(0.5) : undefined;
  const aoPass = options.ao ? pass(AO, {
    depthMap: { value: target.depthTexture }, projectionInverse: { value: new THREE.Matrix4() },
    aoTexel: { value: new THREE.Vector2() }, radius: { value: 1.1 }, projScale: { value: new THREE.Vector2(1, 1) },
  }) : undefined;
  if (aoTarget) finalPass.material.uniforms.aoMap.value = aoTarget.texture;

  const bloomA = options.bloom ? colourTarget(0.25) : undefined;
  const bloomB = options.bloom ? colourTarget(0.25) : undefined;
  const extract = options.bloom ? pass(EXTRACT, { image: { value: target.texture }, texel: { value: new THREE.Vector2() }, threshold: { value: 0.8 } }) : undefined;
  const blur = options.bloom ? pass(BLUR, { image: { value: null }, step: { value: new THREE.Vector2() } }) : undefined;
  if (bloomA) finalPass.material.uniforms.bloomMap.value = bloomA.texture;

  const screenCamera = new THREE.Camera();
  const draw = (scene: THREE.Scene, into: THREE.WebGLRenderTarget | null) => {
    renderer.setRenderTarget(into);
    renderer.render(scene, screenCamera);
  };

  const resize = (w: number, h: number) => {
    target.setSize(w, h);
    target.depthTexture?.image && Object.assign(target.depthTexture.image, { width: w, height: h });
    finalPass.material.uniforms.texel.value.set(1 / w, 1 / h);
    for (const t of [aoTarget, bloomA, bloomB]) if (t) t.setSize(Math.max(1, Math.round(w * t.scale)), Math.max(1, Math.round(h * t.scale)));
    if (aoTarget && aoPass) {
      aoPass.material.uniforms.aoTexel.value.set(1 / aoTarget.width, 1 / aoTarget.height);
      finalPass.material.uniforms.aoTexel.value.set(1 / aoTarget.width, 1 / aoTarget.height);
    }
    if (extract && bloomA) extract.material.uniforms.texel.value.set(1 / w, 1 / h);
  };

  return {
    target,
    features,
    /** Adaptive quality: switch a feature off (or back on, if the tier built it). */
    setFeature(name: 'ao' | 'bloom', on: boolean) {
      const built = name === 'ao' ? options.ao : options.bloom;
      if (features[name] === (on && built)) return;
      features[name] = on && built;
      setDefines();
    },
    render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, filterEdges: boolean, grade: Grade) {
      renderer.getDrawingBufferSize(size);
      if (target.width !== size.x || target.height !== size.y) resize(size.x, size.y);
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      const autoClear = renderer.autoClear;
      renderer.autoClear = false;
      if (features.ao && aoPass && aoTarget && grade.ao > 0) {
        aoPass.material.uniforms.projectionInverse.value.copy(camera.projectionMatrixInverse);
        // UV-space disk: horizontal and vertical projection scales differ by the aspect ratio.
        const e = camera.projectionMatrix.elements;
        aoPass.material.uniforms.projScale.value.set(0.5 * e[0], 0.5 * e[5]);
        draw(aoPass.scene, aoTarget);
      }
      if (features.bloom && extract && blur && bloomA && bloomB && grade.bloom > 0) {
        draw(extract.scene, bloomA);
        const u = blur.material.uniforms;
        for (const spread of [1.6]) {
          u.image.value = bloomA.texture; u.step.value.set(spread / bloomA.width, 0); draw(blur.scene, bloomB);
          u.image.value = bloomB.texture; u.step.value.set(0, spread / bloomA.height); draw(blur.scene, bloomA);
        }
      }
      renderer.setRenderTarget(null);
      const f = finalPass.material.uniforms;
      f.filterEdges.value = filterEdges;
      f.grade.value.set(grade.contrast, grade.saturation, grade.vignette, 0);
      f.warmth.value = grade.warmth;
      f.aoStrength.value = grade.ao;
      f.bloomStrength.value = grade.bloom;
      renderer.render(finalPass.scene, screenCamera);
      renderer.autoClear = autoClear;
    },
  };
}
export type Finish = ReturnType<typeof createFinish>;
