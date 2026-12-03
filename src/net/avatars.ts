import * as THREE from 'three';
import { EYE } from '../player';
import { Student } from '../avatar/student';
import { JetFlame } from '../avatar/jet-flame';
import type { State } from './transport';
import { Bubble } from '../chat/bubble';
import { EmoteView } from '../fun/emote';
import { PALETTE, lookColour, lookIt } from '../fun/rules';

export type Sample = { at: number; pos: THREE.Vector3; facing: THREE.Quaternion; jet: 0 | 1 };
const up = new THREE.Vector3(0, 1, 0);

export function sample([x, y, z, yaw, , jet = 0]: State, at: number): Sample {
  return {
    at,
    pos: new THREE.Vector3(x, y - EYE, z),
    facing: new THREE.Quaternion().setFromAxisAngle(up, yaw),
    jet,
  };
}

export class Avatar {
  readonly root = new THREE.Group();
  readonly student = new Student();
  private readonly flame = new JetFlame();
  private readonly label = new THREE.Sprite(new THREE.SpriteMaterial({ depthWrite: false }));
  private name = '';
  private lastUpdate?: number;
  private bubble?: Bubble;
  private look = 0;
  readonly emote = new EmoteView(this.student, this.root, 2.55);

  constructor() {
    this.root.name = 'Remote player';
    this.label.position.y = 2.03;
    this.student.mesh.add(this.flame);
    this.root.add(this.student.mesh, this.label);
  }

  update(name: string, samples: Sample[], time: number, opacity: number, jetting: boolean, now: number, look = 0) {
    if (name !== this.name) this.rename(name);
    if (look !== this.look) {
      this.look = look;
      this.student.setJacket(PALETTE[lookColour(look)]);
      this.emote.setIt(lookIt(look));
      this.root.userData.look = look;
    }
    this.student.fade(opacity);
    this.label.material.opacity = opacity;
    time = Math.max(time, this.lastUpdate ?? time);
    const dt = Math.min(0.25, (time - (this.lastUpdate ?? time)) / 1000);
    this.lastUpdate = time;
    while (samples.length > 2 && samples[1].at <= time) samples.shift();
    const [a, b] = samples;
    this.root.position.copy(a.pos);
    this.root.quaternion.copy(a.facing);
    let speed = 0;
    if (b) {
      const elapsed = b.at - a.at;
      // Snap across teleports and avoid estimating velocity from stationary heartbeats.
      if (a.pos.distanceToSquared(b.pos) > 400 || elapsed < 12 || elapsed > 500) {
        if (time >= b.at) {
          this.root.position.copy(b.pos);
          this.root.quaternion.copy(b.facing);
        }
      } else {
        const ratio = Math.max(0, (Math.min(time, b.at + 90) - a.at) / elapsed);
        this.root.position.lerp(b.pos, ratio);
        this.root.quaternion.slerp(b.facing, Math.min(1, ratio));
        if (ratio > 0 && time <= b.at + 90) {
          speed = Math.hypot(b.pos.x - a.pos.x, b.pos.z - a.pos.z) * 1000 / elapsed;
        }
      }
    }
    this.student.animate(jetting ? 0 : speed, dt);
    this.emote.update(now, speed > 0.5, opacity);
    this.flame.update(jetting, now);
  }

  /** Show a chat line above this avatar (one reused canvas sprite, created on first use). */
  say(text: string, now: number) {
    if (!this.bubble) {
      this.bubble = new Bubble(2.3);
      this.root.add(this.bubble.sprite);
    }
    this.bubble.show(text, now);
  }

  updateBubble(now: number, distanceSq: number, opacity: number) {
    this.bubble?.update(now, distanceSq, opacity);
  }

  dispose() {
    this.bubble?.dispose();
    this.emote.dispose();
    this.root.removeFromParent();
    this.label.material.map?.dispose();
    this.label.material.dispose();
    this.student.dispose();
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
