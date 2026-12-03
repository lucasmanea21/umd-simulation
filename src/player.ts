import * as THREE from 'three';
import { Heightfield } from './heightfield';
import { CollisionGrid } from './buildings';
import { OrbitCamera } from './camera/orbit';
import { Student } from './avatar/student';
import { JetFlame } from './avatar/jet-flame';
import { trackJetpackFirstUse } from './analytics';

export const EYE = 1.7, RADIUS = 0.4;
export const MOVEMENT_SPEED = {
  walk: 5.5,
  run: 14,
  fly: 30,
  fastFly: 90,
} as const;

// One horizontal step at full air speed travels less than the collision radius.
const MAX_STEP = 1 / 60;
const GRAVITY = 20;
const THRUST = 54;
const MAX_ASCENT_SPEED = 25;
const MAX_FALL_SPEED = 42;
const SOFT_CAP_START = 60;
const SOFT_CAP_END = 70;
const HARD_CAP = 80;
type CameraMode = 'fp' | 'tp';
const CAMERA_KEY = 'umd.camera';

export class Player {
  pos = new THREE.Vector3(); yaw = 0; pitch = 0; moving = false; locked = false;
  private noclip = false;
  get fly() { return this.noclip; }
  readonly jet = { fuel: 1, vy: 0, jetting: false, alt: 0 };
  grounded = true;
  private readonly flame = new JetFlame();
  private vx = 0; private vz = 0;
  private stumble = 0;
  /** Snowball knockback velocity (m/s), decays quickly; separate from walking so input cannot cancel it. */
  private kx = 0; private kz = 0;
  private queuedJet = false;
  touchJet = false;
  /** True while a menu/overlay owns the keyboard: movement keys are ignored and cleared. */
  blocked = false;
  /** Touch controls feed these (-1..1). */
  touchFwd = 0; touchStrafe = 0; touchRun = false;
  readonly avatar = new Student();
  readonly avatarRoot = new THREE.Group();
  facing = 0;
  private keys = new Set<string>();
  private orbit: OrbitCamera;
  preferredCamera: CameraMode = 'tp';
  get cameraMode(): CameraMode { return this.fly ? 'fp' : this.preferredCamera; }
  constructor(private cam: THREE.PerspectiveCamera, private dom: HTMLElement, private hf: Heightfield, private coll: CollisionGrid, public onLock: (locked: boolean) => void, cameraOverride: string | null, private debugFly: boolean) {
    this.orbit = new OrbitCamera(cam, hf, coll);
    this.avatarRoot.name = 'Local player';
    this.avatar.mesh.add(this.flame);
    this.avatarRoot.add(this.avatar.mesh);
    if (cameraOverride === 'fp' || cameraOverride === 'tp') this.preferredCamera = cameraOverride;
    else {
      try { if (localStorage.getItem(CAMERA_KEY) === 'fp') this.preferredCamera = 'fp'; } catch { /* storage disabled */ }
    }
    addEventListener('keydown', (e) => {
      if (this.blocked || e.target instanceof HTMLInputElement ||
          (e.code === 'Space' && e.target instanceof HTMLButtonElement)) return;
      this.keys.add(e.code);
      if (e.code === 'Space' && !e.repeat && !this.fly) {
        this.requestJet();
        e.preventDefault();
      }
      if (e.code === 'KeyV' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) this.toggleCamera();
    });
    addEventListener('keyup', (e) => { this.keys.delete(e.code); });
    addEventListener('blur', () => this.clearKeys());
    addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.yaw -= e.movementX * 0.0022; this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - e.movementY * 0.0022));
    });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === dom; if (!this.locked) this.clearKeys(); onLock(this.locked); });
  }
  lock() { try { const p: any = this.dom.requestPointerLock(); p?.catch?.(() => {}); } catch { /* headless / denied */ } }
  isDown(code: string) { return this.keys.has(code); }
  clearKeys() { this.keys.clear(); this.queuedJet = false; }
  setBlocked(b: boolean) { this.blocked = b; if (b) this.clearKeys(); }
  requestJet() {
    if (this.blocked || this.fly) return;
    this.queuedJet = true;
  }
  cancelJetTap() { this.queuedJet = false; }
  /** Snowball hit: a short shove along (dx, dz), a small hop and a brief stumble. */
  knock(dx: number, dz: number, strength = 6) {
    const length = Math.hypot(dx, dz) || 1;
    this.kx = dx / length * strength;
    this.kz = dz / length * strength;
    this.stumble = Math.max(this.stumble, 0.6);
    if (!this.fly) {
      this.jet.vy = Math.max(this.jet.vy, 3);
      this.grounded = false;
    }
  }
  get stumbling() { return this.stumble > 0; }
  look(dyaw: number, dpitch: number) { this.yaw += dyaw; this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch + dpitch)); }
  toggleCamera() {
    this.preferredCamera = this.preferredCamera === 'tp' ? 'fp' : 'tp';
    try { localStorage.setItem(CAMERA_KEY, this.preferredCamera); } catch { /* storage disabled */ }
    this.apply();
  }
  toggleFly() {
    if (!this.debugFly || this.blocked) return this.fly;
    this.noclip = !this.noclip;
    this.resetMotion(false);
    if (!this.fly) {
      const { x, z } = this.pos;
      const ground = this.hf.heightAt(x, z);
      this.pos.y = THREE.MathUtils.clamp(this.pos.y, ground + EYE, ground + HARD_CAP + EYE);
      if (this.coll.hit(x, z, RADIUS, this.pos.y - EYE, this.pos.y)) this.spawn(x, z, this.yaw);
    }
    this.apply();
    return this.fly;
  }
  spawn(x: number, z: number, yaw: number) {
    // nudge out of buildings if needed
    let sx = x, sz = z, ground = this.hf.heightAt(x, z);
    for (let r = 2; this.coll.hit(sx, sz, RADIUS) || this.coll.hit(sx, sz, RADIUS, ground, ground + EYE); r += 2) {
      const a = r * 2.4;
      sx = x + Math.cos(a) * r; sz = z + Math.sin(a) * r;
      ground = this.hf.heightAt(sx, sz);
    }
    this.resetMotion(true);
    this.pos.set(sx, ground + EYE, sz); this.yaw = this.facing = yaw; this.pitch = 0; this.apply();
  }
  private resetMotion(grounded: boolean) {
    this.vx = this.vz = this.jet.vy = this.stumble = this.jet.alt = this.kx = this.kz = 0;
    this.jet.jetting = this.queuedJet = false;
    this.grounded = grounded;
    this.flame.visible = false;
  }
  update(dt: number) {
    const startX = this.pos.x, startZ = this.pos.z;
    const k = this.keys;
    const running = this.touchRun || k.has('ShiftLeft') || k.has('ShiftRight');
    const fwd = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) + (this.blocked ? 0 : this.touchFwd);
    const strafe = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0) + (this.blocked ? 0 : this.touchStrafe);
    this.moving = fwd !== 0 || strafe !== 0;
    const steps = Math.max(1, Math.ceil(dt / MAX_STEP));
    const step = dt / steps;
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const magnitude = Math.max(1, Math.hypot(fwd, strafe));

    if (this.fly) {
      const travel = (running ? MOVEMENT_SPEED.fastFly : MOVEMENT_SPEED.fly) * step;
      const cp = Math.cos(this.pitch);
      const up = Number(k.has('Space')) - Number(k.has('KeyC'));
      const dx = (-sy * cp * fwd + cy * strafe) / magnitude * travel;
      const dz = (-cy * cp * fwd - sy * strafe) / magnitude * travel;
      const dy = (Math.sin(this.pitch) * fwd / magnitude + up) * travel;
      for (let i = 0; i < steps; i++) {
        this.pos.x += dx;
        this.pos.z += dz;
        this.pos.y = Math.max(this.hf.heightAt(this.pos.x, this.pos.z) + 0.5, this.pos.y + dy);
      }
      this.jet.alt = this.pos.y - EYE - this.hf.heightAt(this.pos.x, this.pos.z);
    } else {
      const speed = (running ? MOVEMENT_SPEED.run : MOVEMENT_SPEED.walk) / magnitude;
      const vx = (-sy * fwd + cy * strafe) * speed;
      const vz = (-cy * fwd - sy * strafe) * speed;
      const held = !this.blocked && (k.has('Space') || this.touchJet);
      for (let i = 0; i < steps; i++) {
        const thrust = !this.blocked && (held || this.queuedJet);
        this.jetStep(step, vx, vz, thrust);
        this.queuedJet = false;
      }
    }
    const dx = this.pos.x - startX, dz = this.pos.z - startZ;
    const speed = dt > 0 ? Math.hypot(dx, dz) / dt : 0;
    if (this.cameraMode === 'fp') this.facing = this.yaw;
    else if (speed > 0.06) {
      const turn = Math.atan2(-dx, -dz) - this.facing;
      this.facing += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-16 * dt));
    }
    this.avatar.animate(this.grounded ? speed : 0, dt);
    this.flame.update(this.jet.jetting, this.jet.jetting ? performance.now() : 0);
    this.apply(dt);
  }
  private jetStep(dt: number, vx: number, vz: number, thrust: boolean) {
    const jet = this.jet;
    const feet = this.pos.y - EYE;
    const ground = this.hf.heightAt(this.pos.x, this.pos.z);
    const altitude = feet - ground;
    const fade = THREE.MathUtils.clamp((SOFT_CAP_END - altitude) / (SOFT_CAP_END - SOFT_CAP_START), 0, 1);
    const burn = thrust && fade > 0 ? dt : 0;
    jet.jetting = burn > 0;
    if (jet.jetting) trackJetpackFirstUse();
    jet.fuel = 1;

    this.stumble = Math.max(0, this.stumble - dt);
    const slow = this.stumble > 0 ? 0.65 : 1;
    if (this.grounded && burn === 0) {
      this.vx = vx * slow; this.vz = vz * slow;
    } else {
      const blend = 1 - Math.exp(-(vx || vz ? 4 : 1.8) * dt);
      this.vx += (vx * 1.12 * slow - this.vx) * blend;
      this.vz += (vz * 1.12 * slow - this.vz) * blend;
    }

    const decay = Math.exp(-5 * dt);
    this.kx = Math.abs(this.kx) > 0.05 ? this.kx * decay : 0;
    this.kz = Math.abs(this.kz) > 0.05 ? this.kz * decay : 0;
    const mx = this.vx + this.kx, mz = this.vz + this.kz;
    if (mx || mz) this.walkStep(mx * dt, mz * dt, feet);
    const { x, z } = this.pos;
    const terrain = mx || mz ? this.hf.heightAt(x, z) : ground;
    jet.vy = THREE.MathUtils.clamp(jet.vy - GRAVITY * dt + THRUST * fade * burn, -MAX_FALL_SPEED, MAX_ASCENT_SPEED);
    const followsTerrain = this.grounded && burn === 0 && feet <= ground + 1e-6;
    const target = followsTerrain ? terrain : feet + jet.vy * dt;
    const capped = Math.min(target, terrain + HARD_CAP);
    const boundedFeet = Math.max(terrain, capped);
    const roof = boundedFeet < feet ? this.coll.verticalSurface(x, z, RADIUS, feet, boundedFeet) : undefined;
    const ceiling = boundedFeet > feet && !followsTerrain
      ? this.coll.verticalSurface(x, z, RADIUS, feet + EYE, boundedFeet + EYE)
      : undefined;
    const nextFeet = ceiling !== undefined ? ceiling - EYE : roof ?? boundedFeet;
    const landed = roof !== undefined || nextFeet <= terrain;
    if (landed && !this.grounded && jet.vy < -12) this.stumble = 0.25;
    if (landed || ceiling !== undefined || (target > capped && jet.vy > 0)) jet.vy = 0;
    this.grounded = landed;
    this.pos.y = nextFeet + EYE;
    jet.alt = Math.max(0, nextFeet - terrain);
  }
  private walkStep(dx: number, dz: number, feet: number) {
    const nx = this.pos.x + dx, nz = this.pos.z + dz;
    if (this.canMove(nx, nz, feet)) { this.pos.x = nx; this.pos.z = nz; }
    else if (dx && this.canMove(nx, this.pos.z, feet)) this.pos.x = nx;
    else if (dz && this.canMove(this.pos.x, nz, feet)) this.pos.z = nz;
  }
  private canMove(x: number, z: number, feet: number) {
    const terrain = this.hf.heightAt(x, z);
    return !this.coll.hit(x, z, RADIUS, Math.min(feet, terrain + HARD_CAP), Math.max(feet, terrain) + EYE);
  }
  private apply(dt?: number) {
    const thirdPerson = this.cameraMode === 'tp';
    const near = thirdPerson ? 0.18 : 0.3;
    if (this.cam.near !== near) {
      this.cam.near = near;
      this.cam.updateProjectionMatrix();
    }
    if (thirdPerson) {
      this.avatarRoot.position.set(this.pos.x, this.pos.y - EYE, this.pos.z);
      this.avatarRoot.rotation.y = this.facing;
      this.avatarRoot.visible = this.orbit.update(this.pos, this.yaw, this.pitch, dt) > 0.7;
    } else {
      this.avatarRoot.visible = false;
      this.cam.position.copy(this.pos);
      this.cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    }
  }
}
