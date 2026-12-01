import type { Heightfield } from '../heightfield';

/** Extrema along the wall can only occur where it crosses a terrain triangle edge. */
export function wallGrade(hf: Heightfield, rings: number[][]) {
  let low = Infinity, high = -Infinity;
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length;
      const x = ring[i], z = ring[i + 1], dx = ring[j] - x, dz = ring[j + 1] - z;
      const sample = (t: number) => {
        const h = hf.heightAt(x + dx * t, z + dz * t);
        low = Math.min(low, h);
        high = Math.max(high, h);
      };
      sample(0);
      for (const [start, delta, origin] of [[x, dx, hf.x0], [z, dz, hf.z0], [x + z, dx + dz, hf.x0 + hf.z0]]) {
        if (Math.abs(delta) < 0.0001) continue;
        const a = (start - origin) / hf.res, b = (start + delta - origin) / hf.res;
        for (let k = Math.floor(Math.min(a, b)) + 1; k < Math.max(a, b); k++) sample((k - a) / (b - a));
      }
    }
  }
  return { low, high };
}
