import * as THREE from 'three';
import { BUBBLE_MAX } from './rules';

const VISIBLE = 5_000;
const FADE = 600;
const CULL = 60 * 60;
const W = 512, H = 112, PAD = 18, LINE = 34;
const FONT = '500 26px system-ui, sans-serif';

/** Shorten to the bubble limit with an ellipsis. */
export function bubbleText(text: string) {
  return text.length > BUBBLE_MAX ? text.slice(0, BUBBLE_MAX - 1).replace(/[\ud800-\udbff]$/, '').trimEnd() + '…' : text;
}

/**
 * Speech bubble above an avatar: one fixed-size canvas texture sprite, redrawn only when a new line
 * arrives. Text is painted with fillText (never parsed as markup). `update` does no allocation.
 */
export class Bubble {
  readonly sprite: THREE.Sprite;
  private readonly canvas = document.createElement('canvas');
  private readonly ctx = this.canvas.getContext('2d')!;
  private readonly texture = new THREE.CanvasTexture(this.canvas);
  private shownAt = -Infinity;

  constructor(height: number) {
    this.canvas.width = W;
    this.canvas.height = H;
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texture, depthWrite: false, transparent: true }));
    this.sprite.name = 'Chat bubble';
    this.sprite.center.set(0.5, 0);
    this.sprite.position.y = height;
    this.sprite.scale.set(W / 200, H / 200, 1);
    this.sprite.renderOrder = 2;
    this.sprite.visible = false;
    this.sprite.userData.text = '';
  }

  show(text: string, now: number) {
    const shown = bubbleText(text);
    this.sprite.userData.text = shown;
    this.shownAt = now;
    const { ctx } = this;
    ctx.clearRect(0, 0, W, H);
    ctx.font = FONT;
    const lines = wrap(ctx, shown, W - 2 * PAD);
    let width = 0;
    for (const line of lines) width = Math.max(width, ctx.measureText(line).width);
    const boxW = Math.min(W, Math.ceil(width) + 2 * PAD), boxH = lines.length * LINE + 2 * PAD - 8;
    const x = (W - boxW) / 2, y = H - boxH - 10;
    ctx.fillStyle = '#fdfdfbf0';
    ctx.beginPath();
    ctx.roundRect(x, y, boxW, boxH, 14);
    ctx.moveTo(W / 2 - 9, y + boxH);
    ctx.lineTo(W / 2, H);
    ctx.lineTo(W / 2 + 9, y + boxH);
    ctx.fill();
    ctx.fillStyle = '#16202c';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    lines.forEach((line, i) => ctx.fillText(line, W / 2, y + PAD - 4 + LINE * (i + 0.5)));
    this.texture.needsUpdate = true;
  }

  /** `distanceSq` from the viewer; hides beyond 60 m and after ~5 s. */
  update(now: number, distanceSq: number, opacity = 1) {
    const age = now - this.shownAt;
    const visible = age < VISIBLE && distanceSq < CULL && opacity > 0;
    this.sprite.visible = visible;
    if (visible) this.sprite.material.opacity = opacity * Math.min(1, (VISIBLE - age) / FADE);
  }

  dispose() {
    this.sprite.removeFromParent();
    this.texture.dispose();
    this.sprite.material.dispose();
  }
}

function wrap(ctx: CanvasRenderingContext2D, text: string, max: number) {
  if (ctx.measureText(text).width <= max) return [text];
  const words = text.split(' ');
  let first = '';
  let i = 0;
  for (; i < words.length; i++) {
    const next = first ? `${first} ${words[i]}` : words[i];
    if (ctx.measureText(next).width > max) break;
    first = next;
  }
  if (!first) { // one long word: break by characters
    let cut = text.length;
    while (cut > 1 && ctx.measureText(text.slice(0, cut)).width > max) cut--;
    first = text.slice(0, cut);
    words.splice(0, words.length, text.slice(cut));
    i = 0;
  }
  let second = words.slice(i).join(' ');
  if (ctx.measureText(second).width > max) {
    while (second.length > 1 && ctx.measureText(second + '…').width > max) second = second.slice(0, -1);
    second += '…';
  }
  return second ? [first, second] : [first];
}
