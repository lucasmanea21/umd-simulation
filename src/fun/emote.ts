// Procedural emotes on the Student rig plus a small emoji pop above the head, and the icy "it" marker.
// Shared by the local player and remote avatars. Emoji textures are shared (4 + 1 tiny canvases);
// each view owns only its sprite materials, released by dispose().
import * as THREE from 'three';
import type { Student } from '../avatar/student';
import { EMOTE_EMOJI } from './rules';

export const EMOTE_MS = 2500;
const THROW_MS = 420;
const POP_MS = 1600;
/** Emotes cancelled by walking: wave and point. */
const CANCELLED_BY_MOVING = new Set([0, 3]);

const textures = new Map<string, THREE.CanvasTexture>();
function emojiTexture(emoji: string) {
  let texture = textures.get(emoji);
  if (!texture) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffffe6';
    ctx.beginPath();
    ctx.arc(32, 32, 30, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = '38px system-ui, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#1b5f9e';
    ctx.fillText(emoji, 32, 35);
    texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    textures.set(emoji, texture);
  }
  return texture;
}

const smooth = (t: number) => t * t * (3 - 2 * t);

export class EmoteView {
  /** Current emote index (0..3) or -1. */
  emote = -1;
  private startedAt = 0;
  private throwAt = -Infinity;
  private pop?: THREE.Sprite;
  private popAt = -Infinity;
  private marker?: THREE.Sprite;

  constructor(private readonly student: Student, private readonly root: THREE.Object3D, private readonly height: number) {}

  play(emote: number, now: number) {
    this.emote = emote;
    this.startedAt = now;
    if (!this.pop) {
      this.pop = new THREE.Sprite(new THREE.SpriteMaterial({ depthWrite: false, transparent: true }));
      this.pop.name = 'Emote pop';
      this.pop.renderOrder = 3;
      this.pop.center.set(0.5, 0);
      this.root.add(this.pop);
    }
    this.pop.material.map = emojiTexture(EMOTE_EMOJI[emote]);
    this.pop.material.needsUpdate = true;
    this.pop.userData.emote = emote;
    this.popAt = now;
  }

  /** Short overarm throw on the right arm (local throw or a remote throw event). */
  throwArm(now: number) {
    if (this.emote === 0 || this.emote === 3) this.emote = -1;
    this.throwAt = now;
  }

  setIt(it: boolean) {
    if (it && !this.marker) {
      this.marker = new THREE.Sprite(new THREE.SpriteMaterial({ map: emojiTexture('❄'), depthWrite: false, transparent: true }));
      this.marker.name = 'It marker';
      this.marker.renderOrder = 3;
      this.marker.center.set(0.5, 0);
      this.marker.scale.set(0.3, 0.3, 1);
      this.root.add(this.marker);
    }
    if (this.marker) this.marker.visible = it;
  }

  get it() { return !!this.marker?.visible; }

  /** Call after student.animate(): layers the emote over the gait. `moving` cancels wave and point. */
  update(now: number, moving: boolean, opacity = 1) {
    const { student } = this;
    if (this.emote >= 0 && (now - this.startedAt >= EMOTE_MS || (moving && CANCELLED_BY_MOVING.has(this.emote)))) {
      this.emote = -1;
    }
    const t = (now - this.startedAt) / 1000;
    const envelope = this.emote < 0 ? 0 :
      Math.min(smooth(Math.min(1, t / 0.2)), smooth(Math.min(1, (EMOTE_MS / 1000 - t) / 0.3)));
    let rp = 0, lp = 0, rr = 0, lr = 0, lift = 0, twist = 0;
    if (this.emote === 0) { // wave: right arm up, hand rocking
      rr = 2.6 + 0.35 * Math.sin(t * 12);
    } else if (this.emote === 1) { // dance: alternating arms, bounce and hip twist
      rp = 0.7 + 0.6 * Math.sin(t * 8);
      lp = 0.7 - 0.6 * Math.sin(t * 8);
      rr = lr = 0.45;
      lift = 0.08 * Math.abs(Math.sin(t * 8));
      twist = 0.45 * Math.sin(t * 4);
    } else if (this.emote === 2) { // jump-cheer: both arms high, hops
      rr = lr = 2.75 + 0.2 * Math.sin(t * 14);
      lift = 0.42 * Math.max(0, Math.sin(t * Math.PI * 2));
    } else if (this.emote === 3) { // point forward
      rp = 1.55;
    }
    rp *= envelope; lp *= envelope; rr *= envelope; lr *= envelope; lift *= envelope; twist *= envelope;
    let override = envelope;
    const thrown = (now - this.throwAt) / THROW_MS;
    if (thrown >= 0 && thrown < 1) { // wind up behind, release overhead and follow through
      const swing = thrown < 0.35 ? -1.2 * smooth(thrown / 0.35) : -1.2 + 3.4 * smooth((thrown - 0.35) / 0.65);
      const weight = Math.min(1, (1 - thrown) / 0.25);
      rp = rp * (1 - weight) + swing * weight;
      rr = rr * (1 - weight) + 0.3 * weight;
      override = Math.max(override, weight);
    }
    student.armOverride = override;
    student.setArms(rp, lp, rr, lr);
    student.mesh.position.y += lift;
    student.mesh.rotation.y = twist;

    if (this.pop) {
      const age = (now - this.popAt) / POP_MS;
      this.pop.visible = age >= 0 && age < 1 && opacity > 0;
      if (this.pop.visible) {
        const grow = Math.min(1, age / 0.12);
        const size = 0.46 * (grow < 1 ? smooth(grow) * 1.15 : 1);
        this.pop.scale.set(size, size, 1);
        this.pop.position.y = this.height + 0.05 + 0.3 * age;
        this.pop.material.opacity = opacity * Math.min(1, (1 - age) / 0.3);
      }
    }
    if (this.marker?.visible) {
      this.marker.position.y = this.height - 0.3 + 0.04 * Math.sin(now / 300);
      this.marker.material.opacity = opacity;
    }
  }

  dispose() {
    this.pop?.removeFromParent();
    this.pop?.material.dispose();
    this.marker?.removeFromParent();
    this.marker?.material.dispose();
    this.pop = this.marker = undefined;
  }
}
