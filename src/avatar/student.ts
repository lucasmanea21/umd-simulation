import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const joints = [
  [0, 0, 0],
  [-0.245, 1.36, 0], [0.245, 1.36, 0],
  [-0.11, 0.88, 0], [0.11, 0.88, 0],
] as const;

function studentGeometry() {
  const pieces: THREE.BufferGeometry[] = [];
  function part(geometry: THREE.BufferGeometry, color: number, x: number, y: number, z: number, joint = 0) {
    geometry.translate(x, y, z);
    const n = geometry.attributes.position.count;
    const tint = new THREE.Color(color);
    const colors = new Float32Array(n * 3);
    const indices = new Uint16Array(n * 4);
    const weights = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      tint.toArray(colors, i * 3);
      indices[i * 4] = joint;
      weights[i * 4] = 1;
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('skinIndex', new THREE.BufferAttribute(indices, 4));
    geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
    pieces.push(geometry);
  }
  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
  const taper = (top: number, bottom: number, length: number, depth: number) =>
    new THREE.CylinderGeometry(top, bottom, length, 6).scale(1, 1, depth);
  const red = 0xb7243f, cuff = 0x79243d, skin = 0xc98e69, denim = 0x2d3d53, sole = 0xc9cbc5;
  part(taper(0.255, 0.20, 0.48, 0.66), red, 0, 1.14, 0);
  part(taper(0.195, 0.202, 0.10, 0.69), cuff, 0, 0.89, 0);
  part(taper(0.08, 0.082, 0.12, 0.92), skin, 0, 1.405, 0);
  part(new THREE.SphereGeometry(0.152, 8, 6).scale(0.91, 1.12, 0.91), skin, 0, 1.59, -0.02);
  part(new THREE.SphereGeometry(0.153, 8, 4, 0, Math.PI * 2, 0, Math.PI * 0.58), 0x332521, 0, 1.638, -0.008);
  part(box(0.29, 0.36, 0.16), 0x384554, 0, 1.19, 0.19);
  part(box(0.24, 0.15, 0.03), 0x566879, 0, 1.10, 0.28);
  for (const [i, side] of [-1, 1].entries()) {
    const arm = i + 1, leg = i + 3;
    part(box(0.045, 0.33, 0.022), 0x3c4651, side * 0.135, 1.21, -0.147);
    part(taper(0.09, 0.062, 0.42, 0.95), red, side * 0.258, 1.17, 0, arm);
    part(taper(0.059, 0.051, 0.10, 0.92), skin, side * 0.259, 0.925, 0, arm);
    part(taper(0.101, 0.068, 0.68, 0.96), denim, side * 0.11, 0.51, 0, leg);
    part(box(0.145, 0.12, 0.26), 0x333139, side * 0.11, 0.118, -0.055, leg);
    part(box(0.151, 0.039, 0.265), sole, side * 0.11, 0.04, -0.055, leg);
  }
  const geometry = mergeGeometries(pieces);
  for (const piece of pieces) piece.dispose();
  return geometry;
}

const geometry = studentGeometry();
const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });

export class Student {
  readonly mesh: THREE.SkinnedMesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>;
  phase = 0;
  private gait = 0;
  private idle = 0;
  private readonly bones = joints.map(([x, y, z]) => {
    const bone = new THREE.Bone();
    bone.position.set(x, y, z);
    return bone;
  });

  constructor(remote = false) {
    this.mesh = new THREE.SkinnedMesh(geometry, remote ? material.clone() : material);
    this.bones[0].add(...this.bones.slice(1));
    this.mesh.add(this.bones[0]);
    this.mesh.bind(new THREE.Skeleton(this.bones));
    this.mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.15);
  }

  animate(speed: number, dt: number) {
    const stride = THREE.MathUtils.clamp(speed / 5.5, 0, 1);
    const run = THREE.MathUtils.smoothstep(speed, 5.5, 14);
    this.gait = THREE.MathUtils.lerp(this.gait, stride, 1 - Math.exp(-14 * dt));
    if (speed > 0.06) {
      this.phase = (this.phase + dt * Math.min(speed / 2.4, 3.35) * Math.PI * 2) % (Math.PI * 2);
    }
    this.idle = (this.idle + dt * 2.8) % (Math.PI * 2);
    const swing = Math.sin(this.phase) * this.gait;
    this.bones[1].rotation.x = swing * (0.50 + 0.28 * run) + Math.sin(this.idle) * 0.035;
    this.bones[2].rotation.x = -swing * (0.50 + 0.28 * run) - Math.sin(this.idle) * 0.035;
    this.bones[3].rotation.x = -swing * (0.62 + 0.30 * run);
    this.bones[4].rotation.x = swing * (0.62 + 0.30 * run);
    this.mesh.position.y = Math.abs(swing) * (0.05 + 0.07 * run) + Math.sin(this.idle) * 0.009;
  }

  fade(opacity: number) {
    const m = this.mesh.material;
    m.opacity = opacity;
    if (m.transparent !== (opacity < 1)) {
      m.transparent = opacity < 1;
      m.depthWrite = !m.transparent;
      m.needsUpdate = true;
    }
  }

  dispose() {
    this.mesh.skeleton.dispose();
    if (this.mesh.material !== material) this.mesh.material.dispose();
  }
}
