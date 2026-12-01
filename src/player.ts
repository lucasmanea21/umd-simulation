import * as THREE from 'three';
import { Heightfield } from './heightfield';
import { CollisionGrid } from './buildings';

export const EYE = 1.7, RADIUS = 0.4;
export const MOVEMENT_SPEED = {
  walk: 5.5,
  run: 14,
  fly: 30,
  fastFly: 90,
} as const;

// At running speed, one step travels less than the collision radius.
const MAX_STEP = 1 / 60;

export class Player {
  pos = new THREE.Vector3(); yaw = 0; pitch = 0; moving = false; locked = false;
  /** Fly/noclip (F): no collision, no terrain following; Space up, C down, pitch-directed forward. */
  fly = false;
  /** True while a menu/overlay owns the keyboard: movement keys are ignored and cleared. */
  blocked = false;
  /** Touch controls feed these (-1..1). */
  touchFwd = 0; touchStrafe = 0; touchRun = false;
  private keys = new Set<string>();
  constructor(private cam: THREE.PerspectiveCamera, private dom: HTMLElement, private hf: Heightfield, private coll: CollisionGrid, public onLock: (locked: boolean) => void) {
    addEventListener('keydown', (e) => { if (!this.blocked && !(e.target instanceof HTMLInputElement)) this.keys.add(e.code); });
    addEventListener('keyup', (e) => { this.keys.delete(e.code); });
    addEventListener('blur', () => this.keys.clear());
    addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.yaw -= e.movementX * 0.0022; this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - e.movementY * 0.0022));
    });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === dom; if (!this.locked) this.keys.clear(); onLock(this.locked); });
  }
  lock() { try { const p: any = this.dom.requestPointerLock(); p?.catch?.(() => {}); } catch { /* headless / denied */ } }
  isDown(code: string) { return this.keys.has(code); }
  clearKeys() { this.keys.clear(); }
  setBlocked(b: boolean) { this.blocked = b; if (b) this.keys.clear(); }
  look(dyaw: number, dpitch: number) { this.yaw += dyaw; this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch + dpitch)); }
  toggleFly() { this.fly = !this.fly; return this.fly; }
  spawn(x: number, z: number, yaw: number) {
    // nudge out of buildings if needed
    let sx = x, sz = z;
    for (let r = 0; r < 60 && this.coll.hit(sx, sz, RADIUS); r += 2) { const a = r * 2.4; sx = x + Math.cos(a) * r; sz = z + Math.sin(a) * r; }
    this.pos.set(sx, this.hf.heightAt(sx, sz) + EYE, sz); this.yaw = yaw; this.pitch = 0; this.apply();
  }
  update(dt: number) {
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
    } else {
      const travel = (running ? MOVEMENT_SPEED.run : MOVEMENT_SPEED.walk) * step / magnitude;
      const dx = (-sy * fwd + cy * strafe) * travel;
      const dz = (-cy * fwd - sy * strafe) * travel;
      const groundBlend = 1 - Math.exp(-12 * step);
      for (let i = 0; i < steps; i++) {
        if (this.moving) this.walkStep(dx, dz);
        const target = this.hf.heightAt(this.pos.x, this.pos.z) + EYE;
        this.pos.y += (target - this.pos.y) * groundBlend;
      }
    }
    this.apply();
  }
  private walkStep(dx: number, dz: number) {
    const nx = this.pos.x + dx, nz = this.pos.z + dz;
    const inside = this.coll.hit(this.pos.x, this.pos.z, 0); // already inside (e.g. teleported): allow leaving
    if (inside || !this.coll.hit(nx, nz, RADIUS)) { this.pos.x = nx; this.pos.z = nz; }
    else if (!this.coll.hit(nx, this.pos.z, RADIUS)) this.pos.x = nx;
    else if (!this.coll.hit(this.pos.x, nz, RADIUS)) this.pos.z = nz;
  }
  private apply() {
    this.cam.position.copy(this.pos);
    this.cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }
}
