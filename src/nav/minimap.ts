// Small top-down minimap (north up) drawn from world data: building footprints, roads/paths, streams, heading arrow.
// Off by default; the canvas is only redrawn (at most ~8 Hz) while visible, so it costs nothing when hidden.
import type { World } from '../world';

const SIZE = 176, RANGE = 160; // canvas px, metres visible from centre to edge
interface Item { x0: number; z0: number; x1: number; z1: number; i: number }

export class Minimap {
  readonly canvas = document.createElement('canvas');
  visible = false;
  private g = this.canvas.getContext('2d')!;
  private last = 0; private lx = 1e9; private lz = 1e9; private lyaw = 1e9;
  private blds: Item[] = []; private roads: Item[] = []; private water: Item[] = [];
  constructor(private world: World, private isLandmark: (buildingIdx: number) => boolean) {
    const c = this.canvas; c.width = c.height = SIZE;
    c.style.cssText = `position:fixed;left:10px;bottom:10px;width:${SIZE}px;height:${SIZE}px;border-radius:8px;border:1px solid rgba(255,255,255,.35);background:#1b2b1f;z-index:5;display:none;pointer-events:none;opacity:.92`;
    c.setAttribute('aria-label', 'minimap');
    document.body.appendChild(c);
    const box = (pts: number[], i: number): Item => { let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (let k = 0; k < pts.length; k += 2) { x0 = Math.min(x0, pts[k]); x1 = Math.max(x1, pts[k]); z0 = Math.min(z0, pts[k + 1]); z1 = Math.max(z1, pts[k + 1]); } return { x0, z0, x1, z1, i }; };
    world.buildings.forEach((b, i) => { if (b.hidden || b.part) return; const all = b.polys.flatMap((p) => p.outer); if (all.length) this.blds.push(box(all, i)); });
    world.roads.forEach((r, i) => { if (r.hw !== 'steps') this.roads.push(box(r.pts, i)); });
    world.waterways.forEach((w, i) => this.water.push(box(w.pts, i)));
  }
  toggle(): boolean { this.visible = !this.visible; this.canvas.style.display = this.visible ? 'block' : 'none'; this.lx = 1e9; return this.visible; }
  /** Call every frame with the player pose; redraws only when visible and moved/turned/aged. */
  update(x: number, z: number, yaw: number, now = performance.now()) {
    if (!this.visible || now - this.last < 120) return;
    if (Math.hypot(x - this.lx, z - this.lz) < 0.4 && Math.abs(yaw - this.lyaw) < 0.02) return;
    this.last = now; this.lx = x; this.lz = z; this.lyaw = yaw;
    this.draw(x, z, yaw);
  }
  draw(px: number, pz: number, yaw: number) {
    const g = this.g, k = SIZE / (2 * RANGE), half = SIZE / 2;
    const sx = (x: number) => half + (x - px) * k, sy = (z: number) => half + (z - pz) * k;
    g.fillStyle = '#25382a'; g.fillRect(0, 0, SIZE, SIZE);
    const near = (it: Item) => it.x1 > px - RANGE && it.x0 < px + RANGE && it.z1 > pz - RANGE && it.z0 < pz + RANGE;
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.strokeStyle = '#4f86b8'; g.lineWidth = 1.5; g.beginPath();
    for (const it of this.water) if (near(it)) { const p = this.world.waterways[it.i].pts; g.moveTo(sx(p[0]), sy(p[1])); for (let j = 2; j < p.length; j += 2) g.lineTo(sx(p[j]), sy(p[j + 1])); }
    g.stroke();
    for (const pass of [0, 1]) { // paths under roads
      g.strokeStyle = pass ? '#8d9096' : '#b49a7c'; g.lineWidth = pass ? 3 : 1.2; g.beginPath();
      for (const it of this.roads) if (near(it)) {
        const r = this.world.roads[it.i], isPath = r.hw === 'footway' || r.hw === 'pedestrian' || r.hw === 'path' || r.hw === 'cycleway';
        if (isPath === !!pass) continue; const p = r.pts; g.moveTo(sx(p[0]), sy(p[1])); for (let j = 2; j < p.length; j += 2) g.lineTo(sx(p[j]), sy(p[j + 1]));
      }
      g.stroke();
    }
    for (const lmPass of [false, true]) {
      g.fillStyle = lmPass ? '#e0a63a' : '#c8c2b8'; g.beginPath();
      for (const it of this.blds) if (near(it) && this.isLandmark(it.i) === lmPass) for (const poly of this.world.buildings[it.i].polys) { const r = poly.outer; g.moveTo(sx(r[0]), sy(r[1])); for (let j = 2; j < r.length; j += 2) g.lineTo(sx(r[j]), sy(r[j + 1])); g.closePath(); }
      g.fill();
    }
    // heading arrow: forward = (-sin yaw, -cos yaw) in (x, z); screen y grows with z (south)
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), L = 9;
    g.save(); g.translate(half, half); g.rotate(Math.atan2(fx, -fz));
    g.fillStyle = '#ff4d3d'; g.strokeStyle = '#fff'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(0, -L); g.lineTo(L * 0.6, L * 0.7); g.lineTo(0, L * 0.3); g.lineTo(-L * 0.6, L * 0.7); g.closePath(); g.fill(); g.stroke(); g.restore();
    g.fillStyle = '#fff'; g.font = '11px system-ui'; g.fillText('N', SIZE - 14, 13);
  }
}
