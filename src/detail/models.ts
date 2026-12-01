// Low-poly procedural furniture templates (metres, origin on the ground, +z = the side a bench / lamp arm faces).
import * as THREE from 'three';
import { Soup, rgb } from './soup';

const DARK = rgb(0x3a3f45), METAL = rgb(0x80868c), WOOD = rgb(0x8a5a33), LAMP = rgb(0xf6edb4);
const make = (f: (s: Soup) => void) => { const s = new Soup(); f(s); return s.build(); };

export const MODELS: Record<string, THREE.BufferGeometry> = {
  lamp: make((s) => { s.cyl(0, 0, 0, 0.07, 4.6, 6, DARK); s.box(0.45, 4.5, 0, 1.0, 0.07, 0.08, DARK); s.box(0.95, 4.42, 0, 0.5, 0.1, 0.26, LAMP); }),
  bench: make((s) => { s.box(0, 0.44, 0, 1.6, 0.06, 0.45, WOOD); s.box(0, 0.62, -0.22, 1.6, 0.32, 0.05, WOOD); s.box(-0.7, 0, 0, 0.06, 0.44, 0.4, METAL); s.box(0.7, 0, 0, 0.06, 0.44, 0.4, METAL); }),
  bin: make((s) => { s.cyl(0, 0, 0, 0.25, 0.9, 8, rgb(0x3f5a46)); }),
  rack: make((s) => { for (const x of [-0.6, 0, 0.6]) { s.box(x, 0, -0.3, 0.04, 0.85, 0.04, METAL); s.box(x, 0, 0.3, 0.04, 0.85, 0.04, METAL); s.box(x, 0.85, 0, 0.04, 0.04, 0.64, METAL); } }),
  flagpole: make((s) => { s.cyl(0, 0, 0, 0.07, 9, 6, rgb(0xdedede)); s.box(0.8, 7.9, 0, 1.6, 1.0, 0.02, rgb(0x7f93b0)); }),
  picnic: make((s) => { s.box(0, 0.74, 0, 1.8, 0.05, 0.75, WOOD); s.box(0, 0.44, -0.62, 1.8, 0.05, 0.28, WOOD); s.box(0, 0.44, 0.62, 1.8, 0.05, 0.28, WOOD); s.box(-0.7, 0, 0, 0.06, 0.74, 1.4, METAL); s.box(0.7, 0, 0, 0.06, 0.74, 1.4, METAL); }),
  bollard: make((s) => { s.cyl(0, 0, 0, 0.1, 0.9, 6, rgb(0x6d7278)); }),
  artwork: make((s) => { s.box(0, 0, 0, 0.9, 0.45, 0.9, rgb(0x8d8f93)); s.cyl(0, 0.45, 0, 0.3, 1.6, 5, rgb(0xc08a3e)); }),
  fountain: make((s) => { s.cyl(0, 0, 0, 1.6, 0.35, 12, rgb(0x9aa3a8)); s.cyl(0, 0.3, 0, 1.35, 0.06, 12, rgb(0x5aa2c8)); s.cyl(0, 0.3, 0, 0.12, 1.0, 6, rgb(0x9aa3a8)); }),
};
export const MODEL_TRIS = Object.fromEntries(Object.entries(MODELS).map(([k, g]) => [k, g.attributes.position.count / 3]));
