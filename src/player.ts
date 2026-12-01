import * as THREE from 'three';
import { Heightfield } from './heightfield';
import { CollisionGrid } from './buildings';

export const EYE = 1.7, WALK = 1.4, RUN = 4.0, RADIUS = 0.4;

export class Player {
  pos = new THREE.Vector3(); yaw = 0; pitch = 0; moving = false; locked = false;
  /** Fly/noclip (F): no collision, no terrain following; Space up, C down, pitch-directed forward. */
  fly = false;
  /** True while a menu/overlay owns the keyboard: movement keys are ignored and cleared. */
  blocked = false;
  /** Touch controls feed these (-1..1). */
  touchFwd = 0; touchStrafe = 0; touchRun = false;
  private keys = new Set<string>(); private vy = 0;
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
    if (this.fly) {
      const sp = (running ? 80 : 25) * dt, cp = Math.cos(this.pitch), sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
      const up = (k.has('Space') ? 1 : 0) - (k.has('KeyC') ? 1 : 0);
      this.pos.x += (-sy * cp * fwd + cy * strafe) * sp; this.pos.z += (-cy * cp * fwd - sy * strafe) * sp;
      this.pos.y = Math.max(this.hf.heightAt(this.pos.x, this.pos.z) + 0.5, this.pos.y + (Math.sin(this.pitch) * fwd + up) * sp);
      this.apply(); return;
    }
    if (this.moving) {
      const speed = running ? RUN : WALK;
      const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
      // forward = (-sin yaw, -cos yaw) in x,z ; right = (cos yaw, -sin yaw)
      let dx = -sy * fwd + cy * strafe, dz = -cy * fwd - sy * strafe;
      const l = Math.max(1, Math.hypot(dx, dz)); dx = (dx / l) * speed * dt; dz = (dz / l) * speed * dt;
      const nx = this.pos.x + dx, nz = this.pos.z + dz;
      const inside = this.coll.hit(this.pos.x, this.pos.z, 0); // already inside (e.g. teleported): allow leaving
      if (inside || !this.coll.hit(nx, nz, RADIUS)) { this.pos.x = nx; this.pos.z = nz; }
      else if (!this.coll.hit(nx, this.pos.z, RADIUS)) this.pos.x = nx;
      else if (!this.coll.hit(this.pos.x, nz, RADIUS)) this.pos.z = nz;
    }
    const target = this.hf.heightAt(this.pos.x, this.pos.z) + EYE;
    this.pos.y += (target - this.pos.y) * Math.min(1, dt * 12);
    this.apply();
  }
  private apply() {
    this.cam.position.copy(this.pos);
    this.cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }
}
