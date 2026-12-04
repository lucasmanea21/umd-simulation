// Self-made low-poly NPC geometry + one instanced Lambert material family. No skeletons: limbs swing in the vertex shader
// from a per-instance phase, fades are a screen-door dither, vehicle lamps are emissive faces.
// Per-instance attributes: iA = (x, y, z, yaw), iB = (phase | pitch, fade, scale, brake), iC = primary colour, iD = (secondary rgb, skin tone).
import * as THREE from 'three';
import { carGeometry, profiles } from '../detail/cars';
import { SOFT_LIGHT_GLSL, SOFT_LIGHT_PARS } from '../materials/glsl';
import { fx } from '../perf/fx';

type V3 = [number, number, number];
class Builder {
  pos: number[] = []; col: number[] = []; part: number[] = []; slot: number[] = []; light: number[] = [];
  quad(a: V3, b: V3, c: V3, d: V3, col: V3, part: number, slot: number, light = 0) {
    for (const p of [a, b, c, a, c, d]) { this.pos.push(...p); this.col.push(...col); this.part.push(part); this.slot.push(slot); this.light.push(light); }
  }
  /** Axis box (no bottom face unless `bottom`), CCW outward winding. */
  box(cx: number, y0: number, cz: number, sx: number, sy: number, sz: number, col: V3, part: number, slot: number, light = 0, bottom = false, taper = 1) {
    const x0 = cx - sx / 2, x1 = cx + sx / 2, z0 = cz - sz / 2, z1 = cz + sz / 2, y1 = y0 + sy;
    const tx0 = cx - (sx / 2) * taper, tx1 = cx + (sx / 2) * taper;
    this.quad([x0, y0, z1], [x1, y0, z1], [tx1, y1, z1], [tx0, y1, z1], col, part, slot, light);       // +z
    this.quad([x1, y0, z0], [x0, y0, z0], [tx0, y1, z0], [tx1, y1, z0], col, part, slot, light);       // -z
    this.quad([x1, y0, z1], [x1, y0, z0], [tx1, y1, z0], [tx1, y1, z1], col, part, slot, light);       // +x
    this.quad([x0, y0, z0], [x0, y0, z1], [tx0, y1, z1], [tx0, y1, z0], col, part, slot, light);       // -x
    this.quad([tx0, y1, z1], [tx1, y1, z1], [tx1, y1, z0], [tx0, y1, z0], col, part, slot, light);     // top
    if (bottom) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], col, part, slot, light);
  }
  build() {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('part', new THREE.Float32BufferAttribute(this.part, 1));
    g.setAttribute('slot', new THREE.Float32BufferAttribute(this.slot, 1));
    g.setAttribute('light', new THREE.Float32BufferAttribute(this.light, 1));
    g.computeVertexNormals();
    return g;
  }
}
const W: V3 = [1, 1, 1], SHOE: V3 = [0.12, 0.11, 0.1];
// parts: 0 rigid, 1/2 left/right leg, 3/4 left/right arm. Slots: 0 vertex colour, 1 shirt, 2 pants, 3 backpack, 4 skin, 5 hair, 6 paint, 7 glass.
export function personGeometry(detail: boolean) {
  const b = new Builder();
  if (detail) {
    for (const [side, part] of [[1, 1], [-1, 2]] as const) {
      b.box(side * 0.1, 0, 0.03, 0.11, 0.08, 0.27, SHOE, part, 0);
      b.box(side * 0.1, 0.07, 0, 0.13, 0.82, 0.15, W, part, 2);
    }
    b.box(0, 0.86, 0, 0.33, 0.59, 0.22, W, 0, 1, 0, false, 1.17);
    for (const [side, part] of [[1, 3], [-1, 4]] as const) {
      b.box(side * 0.23, 0.93, 0, 0.078, 0.49, 0.105, W, part, 1, 0, false, 1.26);
      b.box(side * 0.23, 0.82, 0, 0.069, 0.11, 0.08, W, part, 4);
    }
    b.box(0, 1.46, 0.01, 0.1, 0.05, 0.1, W, 0, 4);
    b.box(0, 1.50, 0.014, 0.163, 0.19, 0.192, W, 0, 4, 0, false, 1.12);
    b.box(0, 1.657, 0.004, 0.187, 0.073, 0.223, W, 0, 5, 0, false, 0.81);
    b.box(0, 1.0, -0.17, 0.3, 0.38, 0.13, W, 0, 3);
  } else {
    b.box(0, 0, 0, 0.3, 0.86, 0.18, W, 0, 2);
    b.box(0, 0.86, -0.02, 0.37, 0.6, 0.27, W, 0, 1, 0, false, 1.08);
    b.box(0, 1.46, 0.01, 0.17, 0.27, 0.20, W, 0, 4, 0, false, 0.94);
  }
  return b.build();
}

/** Bicycle with a seated rider, facing +z. Wheels are hexagonal rings. */
export function bikeGeometry() {
  const b = new Builder();
  const tyre: V3 = [0.08, 0.08, 0.08], frame: V3 = [0.55, 0.57, 0.6];
  for (const z of [-0.52, 0.52]) {
    for (let i = 0; i < 6; i++) {
      const a0 = (i / 6) * Math.PI * 2, a1 = ((i + 1) / 6) * Math.PI * 2, r = 0.34, w = 0.03;
      const p = (a: number, rr: number, x: number): V3 => [x, 0.34 + Math.sin(a) * rr, z + Math.cos(a) * rr];
      b.quad(p(a0, r, -w), p(a1, r, -w), p(a1, r - 0.05, -w), p(a0, r - 0.05, -w), tyre, 0, 0);
      b.quad(p(a0, r - 0.05, w), p(a1, r - 0.05, w), p(a1, r, w), p(a0, r, w), tyre, 0, 0);
      b.quad(p(a0, r, w), p(a1, r, w), p(a1, r, -w), p(a0, r, -w), tyre, 0, 0);
    }
  }
  b.box(0, 0.62, 0, 0.05, 0.05, 0.95, frame, 0, 6);
  b.box(0, 0.34, 0.5, 0.04, 0.6, 0.04, frame, 0, 6);
  b.box(0, 0.34, -0.2, 0.04, 0.5, 0.04, frame, 0, 6);
  b.box(0, 0.92, 0.45, 0.5, 0.03, 0.04, frame, 0, 0);
  // rider: legs bent toward pedals, torso leaning forward, arms to the bars
  for (const side of [-1, 1]) {
    b.box(side * 0.1, 0.62, -0.05, 0.12, 0.14, 0.42, W, 0, 2);
    b.box(side * 0.1, 0.25, 0.12, 0.11, 0.42, 0.13, W, 0, 2);
    b.box(side * 0.2, 1.05, 0.25, 0.08, 0.09, 0.4, W, 0, 1);
  }
  b.box(0, 0.86, -0.08, 0.36, 0.52, 0.24, W, 0, 1, 0, false, 0.9);
  b.box(0, 1.36, 0.06, 0.19, 0.24, 0.21, W, 0, 4);
  b.box(0, 1.52, 0.05, 0.22, 0.09, 0.26, [0.15, 0.16, 0.18], 0, 0);
  return b.build();
}

/** Generic boxy transit bus (no logos), 12 m, facing +z. Paint slot = livery band. */
export function busGeometry() {
  const b = new Builder();
  const body: V3 = [0.92, 0.92, 0.9], glass: V3 = [0.16, 0.2, 0.24], dark: V3 = [0.1, 0.1, 0.11], L = 12, Wd = 2.55;
  b.box(0, 0.35, 0, Wd, 0.75, L, W, 0, 6);
  b.box(0, 1.1, 0, Wd, 1.15, L - 0.1, glass, 0, 7);
  b.box(0, 2.25, 0, Wd, 0.75, L, body, 0, 0);
  b.box(0, 3.0, 0, Wd - 0.5, 0.22, L * 0.45, [0.7, 0.71, 0.72], 0, 0);
  for (const side of [-1, 1]) {
    for (const z of [-L / 2 + 2.3, L / 2 - 2.6]) b.box(side * (Wd / 2 - 0.12), 0, z, 0.3, 0.95, 1.0, dark, 0, 0);
    b.box(side * 0.85, 0.55, L / 2 - 0.02, 0.35, 0.16, 0.06, [1, 0.96, 0.85], 0, 0, 1);
    b.box(side * 0.95, 0.6, -L / 2 + 0.02, 0.3, 0.25, 0.06, [0.8, 0.12, 0.08], 0, 0, 2);
  }
  b.box(0, 2.62, L / 2 - 0.01, 1.7, 0.3, 0.06, [0.95, 0.65, 0.15], 0, 0, 3); // destination sign
  return b.build();
}

/** Parked-car profile geometry reused from detail/cars.ts, tagged with paint slot and lamp faces. */
export function carGeom(profile: number) {
  const src = carGeometry(profiles[profile]);
  const g = new THREE.InstancedBufferGeometry();
  for (const k of ['position', 'normal', 'color']) g.setAttribute(k, src.getAttribute(k));
  const fid = src.getAttribute('fid'), surface = src.getAttribute('detailSurface'), col = src.getAttribute('color'), n = fid.count;
  const slot = new Float32Array(n), light = new Float32Array(n);
  const head = new THREE.Color(0xf3e7d2), tail = new THREE.Color(0xb52c1a);
  for (let i = 0; i < n; i++) {
    slot[i] = surface.getX(i) > 0.5 ? 7 : fid.getX(i) > 0.5 ? 6 : 0;
    const r = col.getX(i), gg = col.getY(i), bb = col.getZ(i);
    if (Math.abs(r - head.r) + Math.abs(gg - head.g) + Math.abs(bb - head.b) < 0.02) light[i] = 1;
    else if (Math.abs(r - tail.r) + Math.abs(gg - tail.g) + Math.abs(bb - tail.b) < 0.02) light[i] = 2;
  }
  g.setAttribute('part', new THREE.Float32BufferAttribute(new Float32Array(n), 1));
  g.setAttribute('slot', new THREE.Float32BufferAttribute(slot, 1));
  g.setAttribute('light', new THREE.Float32BufferAttribute(light, 1));
  src.dispose();
  return g;
}

export const npcUniforms = { uNight: { value: 0 } };

export function npcMaterial(walk: boolean, doubleSide = false, student = walk, polish = true) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: doubleSide ? THREE.DoubleSide : THREE.FrontSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = npcUniforms.uNight;
    sh.vertexShader = `attribute vec4 iA; attribute vec4 iB; attribute vec3 iC; attribute vec4 iD; attribute float part; attribute float slot; attribute float light;
uniform float uNight; varying float vFade; varying vec3 vEmit; flat varying float vPolish;
float npcPitch() {
#ifdef NPC_WALK
  if (part < 0.5) return 0.0;
  float side = mod(part, 2.0) > 0.5 ? 1.0 : -1.0;
  return (part < 2.5 ? 0.42 : -0.36) * side * sin(iB.x) * iB.w;
#else
  return -iB.x;
#endif
}
vec3 npcRotate(vec3 p, vec2 turn) {
  return vec3(p.x, p.y * turn.x - p.z * turn.y, p.y * turn.y + p.z * turn.x);
}
vec3 npcLocal(vec3 p, vec2 turn) {
  p *= iB.z;
#ifdef NPC_WALK
  float hip = part < 2.5 ? 0.88 : 1.4;
  vec3 pivot = vec3(0.0, hip * iB.z, 0.0);
  p = npcRotate(p - pivot, turn) + pivot;
  p.y += abs(cos(iB.x)) * 0.035 * iB.w;
#else
  p = npcRotate(p, turn);
#endif
  return p;
}
vec3 npcYaw(vec3 p) { float c = cos(iA.w), s = sin(iA.w); return vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z); }
` + sh.vertexShader
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
  float pitch = npcPitch();
  vec2 turn = vec2(cos(pitch), sin(pitch));
  objectNormal = npcYaw(npcRotate(objectNormal, turn));`)
      .replace('#include <begin_vertex>', 'vec3 transformed = npcYaw(npcLocal(position, turn)) + iA.xyz;')
      .replace('#include <color_vertex>', `#include <color_vertex>
  vec3 skin = mix(vec3(0.93, 0.76, 0.62), vec3(0.36, 0.23, 0.15), iD.w);
  if (slot > 0.5 && slot < 1.5) vColor.rgb = iC;
  else if (slot > 1.5 && slot < 2.5) vColor.rgb = iD.rgb;
  else if (slot > 2.5 && slot < 3.5) vColor.rgb = vec3(iC.z, iD.x, iC.y) * 0.55 + 0.04;
  else if (slot > 3.5 && slot < 4.5) vColor.rgb = skin;
  else if (slot > 4.5 && slot < 5.5) vColor.rgb = mix(vec3(0.05, 0.04, 0.03), vec3(0.42, 0.28, 0.14), fract(iD.w * 7.31));
  else if (slot > 5.5 && slot < 6.5) vColor.rgb = iC;
  vPolish = slot > 6.5 ? 0.34 : 0.10 * step(5.5, slot);
  vFade = iB.y;
  vEmit = light > 2.5 ? vec3(0.9, 0.55, 0.1) * (0.2 + uNight)
        : light > 1.5 ? vec3(0.85, 0.08, 0.04) * (0.15 + uNight * 0.7 + iB.w * 0.9)
        : light > 0.5 ? vec3(1.0, 0.93, 0.78) * uNight * 1.4 : vec3(0.0);`);
    sh.fragmentShader = 'varying float vFade; varying vec3 vEmit; flat varying float vPolish;\n' + sh.fragmentShader
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
  if (vFade < 0.999 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) > vFade) discard;`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += vEmit;');
    if (student && !fx.has('nonpcfx')) sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', SOFT_LIGHT_PARS + '\nvoid main() {')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        ${SOFT_LIGHT_GLSL}
        totalEmissiveRadiance += diffuseColor.rgb * softLight;`);
    else sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `
      #if NUM_HEMI_LIGHTS > 0
        if (${polish && !fx.has('nocarfx') ? 'vPolish > 0.0' : 'false'}) {
          float rim = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
          outgoingLight += hemisphereLights[0].skyColor * vPolish * (0.34 + 0.65 * rim * rim);
        }
      #endif
      #include <opaque_fragment>`);
  };
  if (walk) m.defines = { NPC_WALK: '' };
  m.customProgramCacheKey = () => (walk ? 'npc-walk' : 'npc-rigid') + (doubleSide ? '2' : '1') + (student ? '-student' : '') + (polish ? '' : '-nopolish');
  return m;
}

/** Instanced draw: one Mesh over an InstancedBufferGeometry with growable-free fixed-capacity attributes. */
export class InstancedNpcs {
  readonly mesh: THREE.Mesh; readonly A: Float32Array; readonly B: Float32Array; readonly C: Float32Array; readonly D: Float32Array;
  count = 0;
  private attrs: THREE.InstancedBufferAttribute[];
  constructor(name: string, readonly geometry: THREE.InstancedBufferGeometry, material: THREE.Material, readonly cap: number) {
    this.A = new Float32Array(cap * 4); this.B = new Float32Array(cap * 4); this.C = new Float32Array(cap * 3); this.D = new Float32Array(cap * 4);
    this.attrs = [new THREE.InstancedBufferAttribute(this.A, 4), new THREE.InstancedBufferAttribute(this.B, 4), new THREE.InstancedBufferAttribute(this.C, 3), new THREE.InstancedBufferAttribute(this.D, 4)];
    ['iA', 'iB', 'iC', 'iD'].forEach((k, i) => { this.attrs[i].setUsage(THREE.DynamicDrawUsage); geometry.setAttribute(k, this.attrs[i]); });
    geometry.instanceCount = 0;
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = name; this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.matrixAutoUpdate = false;
  }
  get tris() { return this.geometry.getAttribute('position').count / 3; }
  begin() { this.count = 0; }
  push(x: number, y: number, z: number, yaw: number, b0: number, fade: number, scale: number, b3: number, c: ArrayLike<number>, d: ArrayLike<number>) {
    if (this.count >= this.cap) return;
    const i = this.count++, i4 = i * 4, i3 = i * 3;
    this.A[i4] = x; this.A[i4 + 1] = y; this.A[i4 + 2] = z; this.A[i4 + 3] = yaw;
    this.B[i4] = b0; this.B[i4 + 1] = fade; this.B[i4 + 2] = scale; this.B[i4 + 3] = b3;
    this.C[i3] = c[0]; this.C[i3 + 1] = c[1]; this.C[i3 + 2] = c[2];
    this.D[i4] = d[0]; this.D[i4 + 1] = d[1]; this.D[i4 + 2] = d[2]; this.D[i4 + 3] = d[3];
  }
  /** Frames left during which the mesh stays visible even when empty, so its shader compiles at load, not mid-walk. */
  warm = 3;
  end() {
    this.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0 || this.warm-- > 0;
    if (!this.count) return;
    for (const a of this.attrs) { a.clearUpdateRanges(); a.addUpdateRange(0, this.count * a.itemSize); a.needsUpdate = true; }
  }
}
