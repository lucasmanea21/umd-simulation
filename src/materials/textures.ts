// Procedural tileable surface textures (no external assets, all generated at start-up).
// Channel convention for every texture: R = tone (0..1, 0.5 = neutral), G = joint/mortar mask, B = per-cell random, A = height.
// The surface shaders (facade.ts, ground.ts) read them with metre-based UVs and derive a bump normal from A.
import { isSurfaceLite } from './lite';
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, LinearMipmapNearestFilter, NoColorSpace, RepeatWrapping, RGBAFormat } from 'three';

const ANISO = 4; // 8x costs ~15% frame time on the software renderer for little gain
export const hash2 = (x: number, y: number, s = 0) => {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
};

/** Periodic value noise: period (in lattice cells) `p` so textures tile. */
export function pnoise(x: number, y: number, p: number, seed = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const g = (i: number, j: number) => hash2(((i % p) + p) % p, ((j % p) + p) % p, seed);
  const a = g(xi, yi), b = g(xi + 1, yi), c = g(xi, yi + 1), d = g(xi + 1, yi + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
/** Tileable fractal noise on a w x h tile, sampled at pixel (x, y). `base` = lattice cells across the tile for octave 0. */
export function fbm(x: number, y: number, w: number, base: number, octaves: number, seed = 0) {
  let sum = 0, amp = 0.5, tot = 0, f = base;
  for (let o = 0; o < octaves; o++) { sum += amp * pnoise((x / w) * f, (y / w) * f, f, seed + o * 7); tot += amp; amp *= 0.5; f *= 2; }
  return sum / tot;
}

export function makeTexture(w: number, h: number, paint: (x: number, y: number) => readonly [number, number, number, number]) {
  const px = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = paint(x, y), i = (y * w + x) * 4;
    px[i] = Math.max(0, Math.min(255, c[0] * 255)); px[i + 1] = Math.max(0, Math.min(255, c[1] * 255));
    px[i + 2] = Math.max(0, Math.min(255, c[2] * 255)); px[i + 3] = Math.max(0, Math.min(255, c[3] * 255));
  }
  const t = new DataTexture(px, w, h, RGBAFormat);
  t.colorSpace = NoColorSpace; t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter; t.minFilter = isSurfaceLite() ? LinearMipmapNearestFilter : LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = isSurfaceLite() ? 1 : ANISO;
  t.needsUpdate = true;
  return t;
}

/** Running-bond brick. One tile = 1.8 m x 0.9 m (8 bricks x 12 courses at 225 x 75 mm modules). */
export function brickTexture() {
  const W = 512, H = 384, bw = 64, bh = 32;
  return makeTexture(W, H, (x, y) => {
    const row = Math.floor(y / bh), off = (row % 2) * (bw / 2);
    const xs = (x + off) % W, col = Math.floor(xs / bw), lx = xs % bw, ly = y % bh;
    const mx = Math.min(lx, bw - 1 - lx), my = Math.min(ly, bh - 1 - ly);
    const edge = Math.min(mx / 3.2, my / 3.2); // joint = 3 px wide on every side
    const cellRand = hash2(col, row, 3), cellRand2 = hash2(col, row, 9);
    const grain = fbm(x, y, W, 24, 3, 5) - 0.5, fine = hash2(x, y, 1) - 0.5;
    const mortar = edge < 1 ? 1 : 0;
    const soft = Math.max(0, Math.min(1, 1.6 - edge)); // anti-aliased joint
    const tone = 0.5 + (cellRand - 0.5) * 0.34 + (cellRand2 > 0.93 ? -0.16 : 0) + grain * 0.18 + fine * 0.07;
    const bevel = Math.min(1, edge / 2.2);
    return [tone, Math.max(mortar, soft), cellRand, 0.25 + 0.75 * bevel * (0.9 + 0.1 * (fine + 0.5)) - 0.05 * soft] as const;
  });
}

/** Ashlar / precast panel texture: 1.2 m tile, 2 x 4 blocks of 0.6 x 0.3 m, staggered. */
export function stoneTexture() {
  const S = 256, bw = 128, bh = 64;
  return makeTexture(S, S, (x, y) => {
    const row = Math.floor(y / bh), off = (row % 2) * (bw / 2);
    const xs = (x + off) % S, col = Math.floor(xs / bw), lx = xs % bw, ly = y % bh;
    const edge = Math.min(Math.min(lx, bw - 1 - lx), Math.min(ly, bh - 1 - ly));
    const r = hash2(col, row, 21);
    const n = fbm(x, y, S, 6, 4, 2) - 0.5, fine = hash2(x, y, 4) - 0.5;
    const joint = edge < 1.5 ? 1 : 0;
    const tone = 0.5 + (r - 0.5) * 0.16 + n * 0.3 + fine * 0.07;
    return [tone, joint, r, joint ? 0.1 : 0.55 + n * 0.3 + fine * 0.1] as const;
  });
}

/** Slate / shingle roof: 1.2 m tile, courses of 0.2 m, 0.3 m wide tabs staggered. */
export function shingleTexture() {
  const S = 256, bh = 43, bw = 64;
  return makeTexture(S, S, (x, y) => {
    const row = Math.floor(y / bh), off = (row % 2) * (bw / 2);
    const xs = (x + off) % S, col = Math.floor(xs / bw), lx = xs % bw, ly = y % bh;
    const r = hash2(col, row, 31), fine = hash2(x, y, 6) - 0.5;
    const lap = ly < 3 ? 1 - ly / 3 : 0;
    const gap = lx < 2 ? 1 : 0;
    const tone = 0.5 + (r - 0.5) * 0.3 + fine * 0.09 - lap * 0.18;
    return [tone, Math.max(gap, lap * 0.8), r, 0.2 + 0.8 * (ly / bh) - gap * 0.2] as const;
  });
}

/** Low-slope roof: bitumen / gravel ballast with seams every 1 m. */
export function flatRoofTexture() {
  const S = 256;
  return makeTexture(S, S, (x, y) => {
    const seam = Math.min(x % 64, 63 - (x % 64)) < 1.5 ? 1 : 0;
    const n = fbm(x, y, S, 8, 3, 8) - 0.5, speck = hash2(x, y, 11);
    const tone = 0.5 + n * 0.28 + (speck - 0.5) * 0.22 + (speck > 0.96 ? 0.18 : 0);
    return [tone, seam, speck, 0.4 + (speck - 0.5) * 0.2] as const;
  });
}

/** Mown turf, packed: R = blade grain / clump tone (tile = 3.1 m near, 0.5 neutral), G = broad patch tone (sampled at ~30-57 m scales for
 *  meadow-scale variation without visible repeats), B = flecks (clover / dry blades, 1 = fleck). All channels tile. */
export function grassTexture() {
  const S = 512;
  return makeTexture(S, S, (x, y) => {
    const patch = fbm(x, y, S, 4, 4, 41), clump = fbm(x, y, S, 36, 3, 17) - 0.5, blade = hash2(x, y, 2) - 0.5, blade2 = hash2(x >> 1, y >> 1, 3) - 0.5;
    const streak = fbm(x * 0.5, y * 2, S, 24, 2, 29) - 0.5; // elongated like leaning blades
    const fleck = Math.max(0, fbm(x, y, S, 14, 2, 77) - 0.62) * 3 + (hash2(x >> 2, y >> 2, 5) > 0.985 ? 0.8 : 0);
    const tone = 0.5 + clump * 0.7 + streak * 0.35 + blade * 0.3 + blade2 * 0.18;
    return [tone, patch, Math.min(1, fleck), 1] as const;
  });
}

/** Brick pavers: 1.6 m tile, 200 x 100 mm pavers in a 45-degree-free running bond with colour variation. */
export function paverTexture() {
  const S = 512, bw = 64, bh = 32; // 8 x 16 pavers per 1.6 m
  return makeTexture(S, S, (x, y) => {
    const row = Math.floor(y / bh), off = (row % 2) * (bw / 2);
    const xs = (x + off) % S, col = Math.floor(xs / bw), lx = xs % bw, ly = y % bh;
    const edge = Math.min(Math.min(lx, bw - 1 - lx), Math.min(ly, bh - 1 - ly));
    const r = hash2(col, row, 51), fine = hash2(x, y, 8) - 0.5, n = fbm(x, y, S, 16, 3, 9) - 0.5;
    const joint = edge < 1.5 ? 1 : 0;
    return [0.5 + (r - 0.5) * 0.5 + n * 0.2 + fine * 0.1, joint, r, joint ? 0.2 : 0.7 + fine * 0.15] as const;
  });
}

/** Poured-concrete sidewalk: 3.2 m tile = 2 x 2 slabs with tooled joints (bevelled edge), broom finish, aggregate pits,
 *  rare hairline cracks and faint stains. R = tone, G = joint, B = slab random, A = height. */
export function concreteTexture() {
  const S = 512;
  return makeTexture(S, S, (x, y) => {
    const jx = Math.min(x % 256, 255 - (x % 256)), jy = Math.min(y % 256, 255 - (y % 256));
    const jd = Math.min(jx, jy), joint = jd < 2 ? 1 : 0;
    const bevel = jd < 7 ? (jd >= 2 ? 0.07 * (1 - (jd - 2) / 5) : 0) : 0; // lighter tooled lip beside the joint
    const slab = hash2(Math.floor(x / 256), Math.floor(y / 256), 61);
    const n = fbm(x, y, S, 8, 4, 12) - 0.5, stain = fbm(x, y, S, 3, 2, 33) - 0.5, fine = hash2(x, y, 14) - 0.5, broom = hash2(x >> 3, y, 15) - 0.5;
    const pit = hash2(x, y, 44) > 0.992 ? -0.2 : hash2(x, y, 45) > 0.994 ? 0.16 : 0; // aggregate pits and chips
    const crack = Math.abs(fbm(x, y, S, 9, 3, 46) - 0.5) < 0.0035 && fbm(x, y, S, 3, 2, 50) > 0.66 ? 1 : 0; // rare short hairline cracks
    const tone = 0.5 + (slab - 0.5) * 0.2 + n * 0.34 + stain * 0.22 + fine * 0.11 + broom * 0.06 + pit + bevel - crack * 0.2;
    return [tone, Math.max(joint, crack * 0.6), slab, joint ? 0.2 : crack ? 0.45 : 0.7 + fine * 0.1 + pit * 0.3] as const;
  });
}

/** Asphalt: 3 m tile with aggregate speckle, tar patches and cracks. */
export function asphaltTexture() {
  const S = 512;
  return makeTexture(S, S, (x, y) => {
    const n = fbm(x, y, S, 10, 4, 22) - 0.5, speck = hash2(x, y, 23), patch = fbm(x, y, S, 3, 3, 24) - 0.5;
    const crack = Math.abs(fbm(x, y, S, 7, 2, 25) - 0.5) < 0.012 ? 1 : 0;
    const tone = 0.5 + n * 0.25 + patch * 0.3 + (speck - 0.5) * 0.28 + (speck > 0.97 ? 0.2 : 0) - crack * 0.22;
    return [tone, crack, speck, 0.5 + (speck - 0.5) * 0.4] as const;
  });
}
