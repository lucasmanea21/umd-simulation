// Low-poly procedural furniture templates (metres, origin on the ground, +z = the side a bench / lamp arm faces).
import * as THREE from 'three';
import { Soup, rgb } from './soup';

const DARK = rgb(0x282e2d), METAL = rgb(0x656e70), WOOD = rgb(0x956447), LAMP = rgb(0xf5ebce);
const make = (f: (s: Soup) => void) => { const s = new Soup(); f(s); return s.build(); };

function profile(s: Soup, rings: [number, number][], color: ReturnType<typeof rgb>, sides = 6, x = 0, z = 0) {
  const point = (y: number, radius: number, k: number) => [x + Math.sin(k / sides * Math.PI * 2) * radius, y, z + Math.cos(k / sides * Math.PI * 2) * radius];
  for (let i = 0; i + 1 < rings.length; i++) {
    for (let j = 0; j < sides; j++) {
      const [y, r] = rings[i], [yy, rr] = rings[i + 1];
      if (rr === 0) s.tri(point(y, r, j), point(y, r, j + 1), point(yy, rr, j), color);
      else s.quad(point(y, r, j), point(y, r, j + 1), point(yy, rr, j + 1), point(yy, rr, j), color);
    }
  }
}

function bin(color: number) {
  return make(s => {
    profile(s, [[0, 0.21], [0.09, 0.26], [0.83, 0.26], [0.85, 0.24]], rgb(color), 8);
    profile(s, [[0.84, 0.29], [0.93, 0.27], [0.93, 0.13]], DARK, 8);
    profile(s, [[0.899, 0.14], [0.899, 0]], rgb(0x171d1d), 8);
    s.box(0, 0.61, 0.244, 0.12, 0.09, 0.018, rgb(0xddd8c7));
  });
}

export const LAMP_LENS = 4;
export const FOUNTAIN_WATER = 5;

export const MODELS: Record<string, THREE.BufferGeometry> = {
  lamp: make(s => {
    profile(s, [[0, 0.20], [0.14, 0.20], [0.20, 0.14], [0.77, 0.14], [0.90, 0.083], [5.15, 0.063], [5.23, 0.16]], DARK);
    s.surfaceKind = LAMP_LENS;
    profile(s, [[5.22, 0.13], [5.39, 0.25], [5.64, 0.23], [5.84, 0.11], [5.87, 0]], LAMP, 8);
    s.surfaceKind = 0;
    profile(s, [[5.75, 0.155], [5.84, 0.115], [5.93, 0.055], [5.98, 0]], DARK);
  }),
  bench: make(s => {
    for (const z of [-0.17, 0, 0.17]) s.box(0, 0.43, z, 1.75, 0.055, 0.14, WOOD);
    for (const y of [0.62, 0.78]) s.box(0, y, -0.22, 1.75, 0.13, 0.045, WOOD);
    for (const x of [-0.72, 0.72]) {
      s.box(x, 0, 0.13, 0.065, 0.44, 0.075, DARK);
      s.box(x, 0, -0.22, 0.065, 0.9, 0.075, DARK);
      s.box(x, 0.62, -0.005, 0.07, 0.055, 0.46, DARK);
    }
  }),
  bin: bin(0x465747),
  recycling: bin(0x315e80),
  rack: make(s => {
    for (const x of [-0.63, 0, 0.63]) {
      const hoop = [[-0.31, 0], [-0.31, 0.60], [-0.22, 0.77], [0, 0.82], [0.22, 0.77], [0.31, 0.60], [0.31, 0]];
      for (let i = 1; i < hoop.length; i++) {
        const [z0, y0] = hoop[i - 1], [z1, y1] = hoop[i];
        const vertices = [[x - 0.028, y0, z0], [x + 0.028, y0, z0], [x + 0.028, y1, z1], [x - 0.028, y1, z1]];
        s.quad(vertices[0], vertices[1], vertices[2], vertices[3], METAL);
        s.quad([x, y0 + 0.028, z0 + 0.026], [x, y0 - 0.028, z0 - 0.026], [x, y1 - 0.028, z1 - 0.026], [x, y1 + 0.028, z1 + 0.026], DARK);
      }
    }
  }),
  bike: make(s => {
    const red = rgb(0x9e4030);
    for (const z of [-0.54, 0.54]) {
      for (let i = 0; i < 10; i++) {
        const ring = (k: number, r: number) => [0, 0.31 + Math.sin(k / 10 * Math.PI * 2) * r, z + Math.cos(k / 10 * Math.PI * 2) * r];
        s.quad(ring(i, 0.31), ring(i + 1, 0.31), ring(i + 1, 0.267), ring(i, 0.267), DARK);
      }
    }
    const bar = (z0: number, y0: number, z1: number, y1: number, color = red) => {
      s.quad([0.015, y0, z0], [-0.015, y0 + 0.038, z0], [-0.015, y1 + 0.038, z1], [0.015, y1, z1], color);
    };
    bar(-0.54, 0.31, -0.23, 0.65); bar(-0.54, 0.31, -0.05, 0.31);
    bar(-0.23, 0.65, -0.05, 0.31); bar(-0.23, 0.65, 0.37, 0.70);
    bar(-0.05, 0.31, 0.37, 0.70); bar(0.54, 0.31, 0.36, 0.91, METAL);
    s.box(0, 0.70, -0.25, 0.17, 0.035, 0.19, DARK);
    s.box(0, 0.91, 0.36, 0.45, 0.035, 0.045, METAL);
  }),
  sign: make(s => {
    s.box(0, 0, 0, 0.115, 2.45, 0.13, DARK);
    s.box(0, 1.53, 0, 1.52, 0.72, 0.10, rgb(0x622128));
    s.box(0, 2.22, 0, 1.53, 0.03, 0.103, rgb(0xc5a455));
  }),
  flagpole: make((s) => { s.cyl(0, 0, 0, 0.07, 9, 6, rgb(0xdedede)); s.box(0.8, 7.9, 0, 1.6, 1.0, 0.02, rgb(0x7f93b0)); }),
  picnic: make((s) => { s.box(0, 0.74, 0, 1.8, 0.05, 0.75, WOOD); s.box(0, 0.44, -0.62, 1.8, 0.05, 0.28, WOOD); s.box(0, 0.44, 0.62, 1.8, 0.05, 0.28, WOOD); s.box(-0.7, 0, 0, 0.06, 0.74, 1.4, METAL); s.box(0.7, 0, 0, 0.06, 0.74, 1.4, METAL); }),
  bollard: make((s) => { profile(s, [[0, 0.13], [0.12, 0.13], [0.18, 0.085], [0.82, 0.085], [0.89, 0.065], [0.91, 0]], DARK); profile(s, [[0.72, 0.086], [0.77, 0.086]], rgb(0xd7b465)); }),
  artwork: make((s) => { s.box(0, 0, 0, 0.9, 0.45, 0.9, rgb(0x8d8f93)); s.cyl(0, 0.45, 0, 0.3, 1.6, 5, rgb(0xc08a3e)); }),
  fountain: make(s => {
    const stone = rgb(0xa9adae);
    profile(s, [[0, 1.44], [0.13, 1.6], [0.37, 1.6], [0.41, 1.54],
      [0.41, 1.37], [0.32, 1.35]], stone, 12);
    s.surfaceKind = FOUNTAIN_WATER;
    profile(s, [[0.327, 1.36], [0.327, 0]], rgb(0x508d9b), 12);
    s.surfaceKind = 0;
    s.cyl(0, 0.3, 0, 0.12, 0.78, 6, stone);
  }),
};
export const MODEL_TRIS = Object.fromEntries(Object.entries(MODELS).map(([k, g]) => [k, g.attributes.position.count / 3]));
