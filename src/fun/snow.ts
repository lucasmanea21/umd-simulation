// Snowballs: every client simulates each throw locally from the one broadcast event (origin + velocity),
// with a fixed 1/60 s step so the arc is identical everywhere. One InstancedMesh for balls, one for poofs.
import * as THREE from 'three';
import type { Heightfield } from '../heightfield';
import type { CollisionGrid } from '../buildings';

export const SNOW_SPEED = 18;
export const SNOW_LIFE = 2.5;
export const SNOW_COOLDOWN = 600;
export const MAX_BALLS = 24;
export const BALL_RADIUS = 0.11;
const GRAVITY = 9.8;
const STEP = 1 / 60;
const MAX_POOFS = 12;
const POOF_BITS = 8;
const POOF_LIFE = 0.45;

export interface Ball {
  id: string;
  /** Thrower session id ('' = this client). */
  owner: string;
  pos: THREE.Vector3;
  prev: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  alive: boolean;
}

/** Returns true if the ball hit something it should stop at (a player). Called once per fixed step. */
export type ContactTest = (ball: Ball) => boolean;

const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
const matrix = new THREE.Matrix4();
const scale = new THREE.Vector3();
const quaternion = new THREE.Quaternion();
const point = new THREE.Vector3();

export class Snowballs {
  readonly balls: Ball[] = [];
  readonly mesh: THREE.InstancedMesh;
  readonly poofMesh: THREE.InstancedMesh;
  private readonly poofs: { at: THREE.Vector3; age: number }[] = [];
  private nextPoof = 0;
  private carry = 0;
  /** Debug counters for tests. */
  readonly stats = { thrown: 0, poofs: 0, dropped: 0, drawnFrames: 0 };

  constructor(private readonly hf: Heightfield, private readonly coll: CollisionGrid) {
    const material = new THREE.MeshLambertMaterial({ color: 0xf4f8ff, emissive: 0x2a3440 });
    this.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(BALL_RADIUS, 1), material, MAX_BALLS);
    this.mesh.name = 'Snowballs';
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.poofMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.07, 0), material, MAX_POOFS * POOF_BITS);
    this.poofMesh.name = 'Snow poofs';
    this.poofMesh.frustumCulled = false;
    this.poofMesh.count = 0;
    for (let i = 0; i < MAX_POOFS; i++) this.poofs.push({ at: new THREE.Vector3(), age: Infinity });
  }

  /** Start a ball; the oldest is recycled past the cap. */
  spawn(id: string, owner: string, origin: ArrayLike<number>, velocity: ArrayLike<number>) {
    let ball = this.balls.find(b => !b.alive);
    if (!ball) {
      if (this.balls.length < MAX_BALLS) {
        ball = { id, owner, pos: new THREE.Vector3(), prev: new THREE.Vector3(), vel: new THREE.Vector3(), age: 0, alive: true };
        this.balls.push(ball);
      } else {
        ball = this.balls.reduce((a, b) => (a.age >= b.age ? a : b));
        this.stats.dropped++;
      }
    }
    ball.id = id;
    ball.owner = owner;
    ball.pos.set(origin[0], origin[1], origin[2]);
    ball.prev.copy(ball.pos);
    ball.vel.set(velocity[0], velocity[1], velocity[2]);
    ball.age = 0;
    ball.alive = true;
    this.stats.thrown++;
    return ball;
  }

  /** Drop the in-flight balls of a departed thrower. */
  dropOwner(owner: string) {
    for (const ball of this.balls) if (ball.alive && ball.owner === owner) ball.alive = false;
  }

  poof(at: THREE.Vector3) {
    const poof = this.poofs[this.nextPoof];
    this.nextPoof = (this.nextPoof + 1) % MAX_POOFS;
    poof.at.copy(at);
    poof.age = 0;
    this.stats.poofs++;
  }

  get active() { return this.balls.reduce((n, b) => n + Number(b.alive), 0); }

  update(dt: number, contact: ContactTest) {
    this.carry = Math.min(this.carry + dt, 0.25);
    while (this.carry >= STEP) {
      this.carry -= STEP;
      for (const ball of this.balls) if (ball.alive) this.step(ball, contact);
    }
    let n = 0;
    for (const ball of this.balls) {
      if (!ball.alive) continue;
      matrix.makeTranslation(ball.pos.x, ball.pos.y, ball.pos.z);
      this.mesh.setMatrixAt(n++, matrix);
    }
    for (let i = n; i < this.mesh.count; i++) this.mesh.setMatrixAt(i, hidden);
    this.mesh.count = n;
    if (n) this.stats.drawnFrames++;
    this.mesh.instanceMatrix.needsUpdate = true;

    let p = 0;
    for (const poof of this.poofs) {
      if (poof.age >= POOF_LIFE) continue;
      poof.age += dt;
      const k = Math.min(1, poof.age / POOF_LIFE);
      const size = 1.2 * (1 - k);
      scale.setScalar(size);
      for (let i = 0; i < POOF_BITS; i++) {
        const a = (i / POOF_BITS) * Math.PI * 2;
        const spread = 0.15 + 0.75 * Math.sqrt(k);
        point.set(poof.at.x + Math.cos(a) * spread, poof.at.y + 0.25 * Math.sin(k * Math.PI) + (i % 3) * 0.06, poof.at.z + Math.sin(a) * spread);
        matrix.compose(point, quaternion, scale);
        this.poofMesh.setMatrixAt(p++, matrix);
      }
    }
    this.poofMesh.count = p;
    this.poofMesh.instanceMatrix.needsUpdate = true;
  }

  private step(ball: Ball, contact: ContactTest) {
    ball.prev.copy(ball.pos);
    ball.vel.y -= GRAVITY * STEP;
    ball.pos.addScaledVector(ball.vel, STEP);
    ball.age += STEP;
    const ground = this.hf.heightAt(ball.pos.x, ball.pos.z);
    if (contact(ball)) {
      ball.alive = false;
      this.poof(ball.pos);
    } else if (ball.pos.y - BALL_RADIUS <= ground) {
      ball.alive = false;
      ball.pos.y = ground + BALL_RADIUS;
      this.poof(ball.pos);
    } else if (this.coll.hit(ball.pos.x, ball.pos.z, BALL_RADIUS, ball.pos.y - BALL_RADIUS, ball.pos.y + BALL_RADIUS)) {
      ball.alive = false;
      this.poof(ball.prev);
    } else if (ball.age >= SNOW_LIFE) {
      ball.alive = false;
    }
  }

  dispose() {
    this.mesh.removeFromParent();
    this.poofMesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.poofMesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
    this.poofMesh.dispose();
  }
}
