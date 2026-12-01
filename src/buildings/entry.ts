import type { Heightfield } from '../heightfield';
import type { BSoup, V3 } from './soup';

/** A threshold landing and up to four risers, fitted to the approach falling away from the door. */
export function entrySteps(
  soup: BSoup, hf: Heightfield, at: (u: number, y: number, outward: number) => V3,
  w: number, threshold: number, facing: V3, tangent: V3, bid: number, maxRisers: number,
) {
  const stone = [0.42, 0.40, 0.36], trim = [1, 3, 3, 14, -1, 0, 0];
  const landing = 0.62, tread = 0.32, half = w / 2 + 0.22;
  const ground = (u: number, d: number) => {
    const p = at(u, 0, d);
    return hf.heightAt(p[0], p[2]);
  };
  const base = Math.min(ground(-half, landing), ground(0, landing), ground(half, landing));
  const count = Math.min(maxRisers, Math.max(1, Math.ceil((threshold - base) / 0.16)));
  const rise = Math.max(0.10, Math.min(0.18, (threshold - base) / count));
  for (let i = 0; i < count; i++) {
    const back = i === 0 ? 0 : landing + (i - 1) * tread;
    const front = landing + i * tread;
    const y = threshold - 0.015 - i * rise;
    const a = at(-half, y, back), b = at(half, y, back), c = at(half, y, front), d = at(-half, y, front);
    const frontBottom = (u: number) => i === count - 1 ? Math.min(y - rise, ground(u, front) - 0.025) : y - rise;
    soup.quadF(a, b, c, d, stone, bid, trim, [0, 1, 0]);
    soup.quadF(d, c, at(half, frontBottom(half), front), at(-half, frontBottom(-half), front), stone, bid, trim, facing);
    for (const side of [-1, 1]) {
      const u = side * half;
      const low = Math.min(y - rise, ground(u, back) - 0.025);
      soup.quadF(at(u, y, back), at(u, y, front), at(u, frontBottom(u), front), at(u, low, back),
        stone, bid, trim, tangent.map((v) => v * side));
    }
  }
}
