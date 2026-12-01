import * as THREE from 'three';
import { EYE } from '../player';
import type { State } from './transport';

export type Sample = { at: number; pos: THREE.Vector3; facing: THREE.Quaternion };
const up = new THREE.Vector3(0, 1, 0);
const body = new THREE.CapsuleGeometry(0.26, 0.72, 3, 8);
const head = new THREE.SphereGeometry(0.19, 8, 6);
const visor = new THREE.BoxGeometry(0.24, 0.08, 0.08);

export function sample([x, y, z, yaw]: State, at: number): Sample {
  return {
    at,
    pos: new THREE.Vector3(x, y - EYE, z),
    facing: new THREE.Quaternion().setFromAxisAngle(up, yaw),
  };
}

export class Avatar {
  readonly root = new THREE.Group();
  private readonly suit: THREE.MeshLambertMaterial;
  private readonly face = new THREE.MeshLambertMaterial({ color: 0x282e36, transparent: true });
  private readonly label = new THREE.Sprite(new THREE.SpriteMaterial({ depthWrite: false }));
  private name = '';

  constructor(id: string) {
    let hash = 0;
    for (const c of id) hash = Math.imul(hash, 31) + c.charCodeAt(0) | 0;
    this.suit = new THREE.MeshLambertMaterial({
      color: new THREE.Color().setHSL((hash >>> 0) % 360 / 360, 0.75, 0.55),
      transparent: true,
    });
    this.root.name = 'Remote player';
    const torso = new THREE.Mesh(body, this.suit);
    torso.position.y = 0.64;
    const helmet = new THREE.Mesh(head, this.suit);
    helmet.position.y = 1.45;
    const eyes = new THREE.Mesh(visor, this.face);
    eyes.position.set(0, 1.47, -0.16);
    this.label.position.y = 1.96;
    this.root.add(torso, helmet, eyes, this.label);
  }

  update(name: string, samples: Sample[], time: number, opacity: number) {
    if (name !== this.name) this.rename(name);
    this.suit.opacity = this.face.opacity = this.label.material.opacity = opacity;
    while (samples.length > 2 && samples[1].at <= time) samples.shift();
    const [a, b] = samples;
    this.root.position.copy(a.pos);
    this.root.quaternion.copy(a.facing);
    if (!b) return;
    const elapsed = b.at - a.at;
    // Snap across teleports and avoid estimating velocity from stationary heartbeats.
    if (a.pos.distanceToSquared(b.pos) > 400 || elapsed < 12 || elapsed > 350) {
      if (time >= b.at) {
        this.root.position.copy(b.pos);
        this.root.quaternion.copy(b.facing);
      }
      return;
    }
    const ratio = Math.max(0, (Math.min(time, b.at + 90) - a.at) / elapsed);
    this.root.position.lerp(b.pos, ratio);
    this.root.quaternion.slerp(b.facing, Math.min(1, ratio));
  }

  dispose() {
    this.root.removeFromParent();
    this.label.material.map?.dispose();
    this.label.material.dispose();
    this.suit.dispose();
    this.face.dispose();
  }

  private rename(name: string) {
    this.name = name;
    this.root.userData.playerName = name;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    const font = '600 30px system-ui, sans-serif';
    ctx.font = font;
    canvas.width = Math.ceil(ctx.measureText(name).width) + 32;
    canvas.height = 48;
    ctx.fillStyle = '#17202de8';
    ctx.beginPath();
    ctx.roundRect(0, 0, canvas.width, canvas.height, 12);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = font;
    ctx.textBaseline = 'middle';
    ctx.fillText(name, 16, 24);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    this.label.material.map?.dispose();
    this.label.material.map = texture;
    this.label.material.needsUpdate = true;
    this.label.scale.set(canvas.width / 130, canvas.height / 130, 1);
  }
}
