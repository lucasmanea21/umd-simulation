import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SOFT_LIGHT_GLSL, SOFT_LIGHT_PARS } from '../materials/glsl';

const shoulder = 1.36, hip = 0.88;
const DEFAULT_JACKET = 0xb7243f;
const CUFF_SHADE = 0.62;

function studentGeometry() {
  const pieces: THREE.BufferGeometry[] = [];
  function part(geometry: THREE.BufferGeometry, color: number, x: number, y: number, z: number, joint = 0, jacket = 0) {
    geometry.translate(x, y, z);
    const n = geometry.attributes.position.count;
    const tint = new THREE.Color(color);
    const colors = new Float32Array(n * 3);
    const limbs = new Float32Array(n * 2);
    const tints = new Float32Array(n);
    const side = joint % 2 === 0 ? -1 : 1;
    const pivot = joint === 0 ? 0 : joint <= 2 ? shoulder : hip;
    for (let i = 0; i < n; i++) {
      tint.toArray(colors, i * 3);
      limbs[i * 2] = side;
      limbs[i * 2 + 1] = pivot;
      tints[i] = jacket * (0.90 + 0.15 * THREE.MathUtils.smoothstep(geometry.attributes.position.getY(i), 0.88, shoulder));
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('studentLimb', new THREE.BufferAttribute(limbs, 2));
    // > 0 marks jacket parts recoloured by the player's colour choice (value = shade).
    geometry.setAttribute('studentJacket', new THREE.BufferAttribute(tints, 1));
    pieces.push(geometry);
  }
  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
  const taper = (top: number, bottom: number, length: number, depth: number) =>
    new THREE.CylinderGeometry(top, bottom, length, 8).scale(1, 1, depth);
  const red = 0xb7243f, cuff = 0x79243d, skin = 0xc98e69, denim = 0x2d3d53, sole = 0xc9cbc5;
  part(taper(0.232, 0.193, 0.48, 0.66), red, 0, 1.14, 0, 0, 1);
  part(taper(0.193, 0.195, 0.10, 0.68), cuff, 0, 0.89, 0, 0, CUFF_SHADE);
  part(taper(0.073, 0.080, 0.12, 0.92), skin, 0, 1.405, 0);
  part(new THREE.SphereGeometry(0.143, 10, 7).scale(0.91, 1.12, 0.91), skin, 0, 1.585, -0.02);
  part(new THREE.SphereGeometry(0.147, 10, 5, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(0.93, 1.09, 0.94), 0x332521, 0, 1.599, -0.007);
  part(box(0.29, 0.36, 0.16), 0x384554, 0, 1.19, 0.19);
  part(box(0.24, 0.15, 0.03), 0x566879, 0, 1.10, 0.28);
  for (const [i, side] of [-1, 1].entries()) {
    const arm = i + 1, leg = i + 3;
    part(box(0.045, 0.33, 0.022), 0x3c4651, side * 0.135, 1.21, -0.147);
    part(taper(0.085, 0.058, 0.42, 0.95), red, side * 0.247, 1.17, 0, arm, 1);
    part(taper(0.055, 0.046, 0.10, 0.92), skin, side * 0.248, 0.925, 0, arm);
    part(taper(0.101, 0.068, 0.68, 0.96), denim, side * 0.11, 0.51, 0, leg);
    part(box(0.145, 0.12, 0.26), 0x333139, side * 0.11, 0.118, -0.055, leg);
    part(box(0.151, 0.039, 0.265), sole, side * 0.11, 0.04, -0.055, leg);
  }
  const geometry = mergeGeometries(pieces);
  for (const piece of pieces) piece.dispose();
  return geometry;
}

const geometry = studentGeometry();
geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.15);

export class Student {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>;
  phase = 0;
  private gait = 0;
  private idle = 0;
  private readonly turns = { value: new THREE.Vector4(1, 0, 1, 0) };
  /** Emote arm pose: (right pitch, left pitch, right raise, left raise) in radians, on top of the gait. */
  private readonly arms = { value: new THREE.Vector4() };
  private readonly jacket = { value: new THREE.Color(DEFAULT_JACKET) };
  /** 0..1: how much the emote pose replaces the walking arm swing. */
  armOverride = 0;

  constructor() {
    const material = new THREE.MeshLambertMaterial({ vertexColors: true });
    material.customProgramCacheKey = () => 'student-soft-light';
    material.onBeforeCompile = shader => {
      shader.uniforms.uStudentTurns = this.turns;
      shader.uniforms.uStudentArms = this.arms;
      shader.uniforms.uStudentJacket = this.jacket;
      shader.vertexShader = `
        attribute vec2 studentLimb;
        attribute float studentJacket;
        uniform vec4 uStudentTurns;
        uniform vec4 uStudentArms;
        uniform vec3 uStudentJacket;
        vec2 swingLimb(vec2 yz, vec2 turn) {
          return vec2(yz.x * turn.x - yz.y * turn.y, yz.x * turn.y + yz.y * turn.x);
        }
      ` + shader.vertexShader
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
          vec2 turn = studentLimb.y == 0.0 ? vec2(1.0, 0.0) : (studentLimb.y > 1.0 ? uStudentTurns.xy : uStudentTurns.zw);
          turn.y *= studentLimb.x;
          objectNormal.yz = swingLimb(objectNormal.yz, turn);
          // Emote pose for arms (studentLimb.x < 0 is the right arm at +x): pitch forward, then raise sideways.
          bool emoteArm = studentLimb.y > 1.0;
          vec2 armPose = studentLimb.x < 0.0 ? uStudentArms.xz : uStudentArms.yw;
          vec2 armPitch = vec2(cos(armPose.x), sin(armPose.x));
          float raise = -studentLimb.x * armPose.y;
          vec2 armRaise = vec2(cos(raise), sin(raise));
          if (emoteArm) {
            objectNormal.yz = swingLimb(objectNormal.yz, armPitch);
            objectNormal.xy = swingLimb(objectNormal.xy, armRaise);
          }`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec2 joint = vec2(studentLimb.y, 0.0);
          transformed.yz = swingLimb(transformed.yz - joint, turn) + joint;
          if (emoteArm) {
            transformed.yz = swingLimb(transformed.yz - joint, armPitch) + joint;
            vec2 pivot = vec2(-studentLimb.x * 0.2, studentLimb.y);
            transformed.xy = swingLimb(transformed.xy - pivot, armRaise) + pivot;
          }`)
        .replace('#include <color_vertex>', `#include <color_vertex>
          if (studentJacket > 0.0) vColor.rgb = uStudentJacket * studentJacket;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', SOFT_LIGHT_PARS + '\nvoid main() {')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          ${SOFT_LIGHT_GLSL}
          totalEmissiveRadiance += diffuseColor.rgb * softLight;`);
    };
    this.mesh = new THREE.Mesh(geometry, material);
    // Write nearby student depth before the terrain and facade passes.
    this.mesh.renderOrder = -2;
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
    const breath = Math.sin(this.idle);
    const arm = (swing * (0.50 + 0.28 * run) + breath * 0.035) * (1 - this.armOverride);
    const leg = -swing * (0.62 + 0.30 * run);
    this.turns.value.set(Math.cos(arm), Math.sin(arm), Math.cos(leg), Math.sin(leg));
    this.mesh.position.y = Math.abs(swing) * (0.05 + 0.07 * run) + breath * 0.009;
  }

  /** Emote arm pose in radians: pitch forward (+) and sideways raise (+ = away from the body). */
  setArms(rightPitch: number, leftPitch: number, rightRaise: number, leftRaise: number) {
    this.arms.value.set(rightPitch, leftPitch, rightRaise, leftRaise);
  }

  /** Jacket colour (sRGB hex). */
  setJacket(hex: number) {
    this.jacket.value.setHex(hex);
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
    this.mesh.material.dispose();
  }
}
