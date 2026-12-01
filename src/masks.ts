import type { World } from './world';

/** 2 m occupancy grid of road/path surfaces so scattered trees stay off them. */
export function roadMask(world: World) {
  const cells = new Set<number>(); const C = 2, key = (x: number, z: number) => (Math.floor(x / C) + 5000) * 10000 + (Math.floor(z / C) + 5000);
  for (const r of world.roads) {
    const rad = r.w / 2 + 0.8;
    for (let i = 0; i + 3 < r.pts.length; i += 2) {
      const ax = r.pts[i], az = r.pts[i + 1], bx = r.pts[i + 2], bz = r.pts[i + 3], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 1.5));
      for (let k = 0; k <= n; k++) { const x = ax + ((bx - ax) * k) / n, z = az + ((bz - az) * k) / n; for (let dx = -rad; dx <= rad; dx += C) for (let dz = -rad; dz <= rad; dz += C) if (dx * dx + dz * dz <= rad * rad + 2) cells.add(key(x + dx, z + dz)); }
    }
  }
  return (x: number, z: number) => cells.has(key(x, z));
}

/** 4 m occupancy grid of cells within 30 m of streams and water bodies. */
export function waterMask(world: World) {
  const cells = new Set<number>(); const C = 4, key = (x: number, z: number) => (Math.floor(x / C) + 5000) * 10000 + (Math.floor(z / C) + 5000);
  const mark = (pts: number[]) => { for (let i = 0; i + 1 < pts.length; i += 2) for (let dx = -28; dx <= 28; dx += C) for (let dz = -28; dz <= 28; dz += C) if (dx * dx + dz * dz <= 900) cells.add(key(pts[i] + dx, pts[i + 1] + dz)); };
  for (const w of world.waterways) { const p: number[] = []; for (let i = 0; i + 3 < w.pts.length; i += 2) { const n = Math.ceil(Math.hypot(w.pts[i + 2] - w.pts[i], w.pts[i + 3] - w.pts[i + 1]) / 6); for (let k = 0; k < n; k++) p.push(w.pts[i] + ((w.pts[i + 2] - w.pts[i]) * k) / n, w.pts[i + 1] + ((w.pts[i + 3] - w.pts[i + 1]) * k) / n); } mark(p); }
  for (const a of world.areas) if (a.kind === 'water') { const o = a.poly.outer, p: number[] = []; for (let i = 0; i < o.length; i += 2) p.push(o[i], o[i + 1]); mark(p); }
  return (x: number, z: number) => cells.has(key(x, z));
}

