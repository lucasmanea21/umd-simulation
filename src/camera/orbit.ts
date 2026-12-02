import * as THREE from 'three';
import { CollisionGrid, type Collider } from '../buildings';
import type { Heightfield } from '../heightfield';

const CLEARANCE = 0.43;
const DISTANCE = Math.hypot(4, 1.2);
const ELEVATION = Math.atan2(1.2, 4);

/** Pad the indexed bounds so radius queries still see walls across cell boundaries. */
export function playerCollisionGrid(colliders: Collider[]) {
  return new CollisionGrid(colliders.map(c => ({
    ...c, x0: c.x0 - CLEARANCE, x1: c.x1 + CLEARANCE, z0: c.z0 - CLEARANCE, z1: c.z1 + CLEARANCE,
  })));
}

export class OrbitCamera {
  private focus = new THREE.Vector3();
  private target = new THREE.Vector3();
  private ray = new THREE.Vector3();
  private angle = 0;
  private elevation = ELEVATION;
  private distance = DISTANCE;
  private lastEye = new THREE.Vector3();
  private lastYaw = NaN;
  private lastPitch = NaN;
  private settled = false;

  constructor(private camera: THREE.PerspectiveCamera, private terrain: Heightfield, private buildings: CollisionGrid) {}

  update(eye: THREE.Vector3, yaw: number, pitch: number, dt?: number) {
    if (dt && this.settled && yaw === this.lastYaw && pitch === this.lastPitch && eye.equals(this.lastEye)) return this.distance;

    this.lastEye.copy(eye);
    this.lastYaw = yaw;
    this.lastPitch = pitch;
    const blend = dt ? 1 - Math.exp(-18 * dt) : 1;
    const turn = yaw - this.angle;
    const yawError = Math.atan2(Math.sin(turn), Math.cos(turn));
    const elevation = THREE.MathUtils.clamp(ELEVATION - pitch, -1.15, 1.35);
    this.angle = dt ? this.angle + yawError * blend : yaw;
    this.elevation = THREE.MathUtils.lerp(this.elevation, elevation, blend);
    this.focus.lerp(eye, blend);
    // Keep the head centered during fast movement and test the boom from the real player position.
    this.focus.sub(eye).clampLength(0, 0.4).add(eye);
    const horizontal = DISTANCE * Math.cos(this.elevation);
    this.target.copy(this.focus).add(this.ray.set(
      Math.sin(this.angle) * horizontal, DISTANCE * Math.sin(this.elevation), Math.cos(this.angle) * horizontal,
    ));
    this.ray.subVectors(this.target, eye);
    const desired = this.ray.length();
    this.ray.divideScalar(desired);
    const allowed = this.clearDistance(eye, desired);
    this.distance = Math.min(allowed, THREE.MathUtils.lerp(this.distance, allowed, blend));
    this.camera.position.copy(eye).addScaledVector(this.ray, this.distance);
    if (this.distance < 0.2) {
      this.camera.rotation.set(pitch, yaw, 0, 'YXZ');
    } else {
      this.camera.lookAt(this.focus);
    }
    this.settled = Math.abs(yawError) * (1 - blend) < 1e-5 && Math.abs(elevation - this.elevation) < 1e-5 &&
      this.focus.distanceToSquared(eye) < 1e-8 && allowed - this.distance < 1e-4;
    return this.distance;
  }

  private clearDistance(eye: THREE.Vector3, desired: number) {
    // The short boom is swept in sub-clearance steps; pull in immediately and ease back out.
    const steps = Math.ceil(desired / 0.2);
    for (let i = 1; i <= steps; i++) {
      const along = i * desired / steps;
      const x = eye.x + this.ray.x * along, z = eye.z + this.ray.z * along;
      const y = eye.y + this.ray.y * along;
      if (y < this.terrain.heightAt(x, z) + CLEARANCE || this.buildings.hit(x, z, CLEARANCE, y - CLEARANCE, y + CLEARANCE)) {
        return (i - 1) * desired / steps;
      }
    }
    return desired;
  }
}
