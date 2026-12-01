// Building colour palette. Campus brick is a warm mid red-orange with darker and lighter runs, white or cream trim and dark
// grey slate (see QUALITY_AUDIT.md #10). Per-building colours are a seeded pick from this palette (an estimate, not
// surveyed). OSM `building:colour` tags are kept as a hint but pulled into a plausible range for the material, so a
// stray tag cannot produce a mint or pink brick building.
import * as THREE from 'three';

/** Brick body colours (sRGB hex) and pick weights. */
export const UMD_BRICK: [number, number][] = [
  [0x9e5440, 5], [0xa65a43, 4], [0x934c3a, 3], [0xae624a, 2.5], [0x985040, 2], [0x844535, 1.2], [0xb66c52, 1], [0x9b5f4b, 0.8],
];
/** Lighter buff / tan brick, used sparingly (and for tagged light brick). */
export const BUFF_BRICK = [0xc39a72, 0xb98d66, 0xcfae86];
export const TRIM_WHITE = 0xefeadf, TRIM_CREAM = 0xe6dcc6;
export const SLATE = [0x434a52, 0x3e444b, 0x4a4f55, 0x3a4048];
export const ASPHALT_SHINGLE = [0x58534f, 0x4f4c4a, 0x625a52, 0x4a4d52];
export const FLAT_ROOF = [0x7d7c78, 0x8a8985, 0x6f6f6c, 0x5d5e60];

export function pickWeighted(list: [number, number][], rnd: () => number) {
  let t = rnd() * list.reduce((a, [, w]) => a + w, 0);
  for (const [c, w] of list) { if ((t -= w) <= 0) return c; }
  return list[0][0];
}

const hsl = { h: 0, s: 0, l: 0 };
/** Pull a tagged colour into the plausible range for a material family. */
export function clampColour(hex: number, family: 'brick' | 'stone' | 'glass' | 'any'): number {
  const c = new THREE.Color(hex); c.getHSL(hsl, THREE.SRGBColorSpace);
  let { h, s, l } = hsl;
  if (family === 'brick') {
    if (l > 0.62) { h = 0.09; s = 0.36; l = Math.min(l, 0.62); }               // white/cream/beige tag on brick: buff brick
    else {
      if (h > 0.12 && h < 0.92) h = 0.03;                                       // green, blue, purple: back to red brick
      if (h >= 0.92) h = 0.01;
      s = Math.min(Math.max(s, 0.3), 0.62); l = Math.min(Math.max(l, 0.24), 0.48);
    }
  } else if (family === 'stone') {
    s = Math.min(s, 0.22); l = Math.min(Math.max(l, 0.45), 0.82);
  } else if (family === 'glass') {
    if (h < 0.45 || h > 0.7) h = 0.57; s = Math.min(s, 0.35); l = Math.min(Math.max(l, 0.3), 0.6);
  } else {
    s = Math.min(s, 0.5);
  }
  return new THREE.Color().setHSL(h, s, l, THREE.SRGBColorSpace).getHex();
}
