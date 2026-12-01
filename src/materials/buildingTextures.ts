// CC0 photo textures for buildings (ambientCG, see SOURCES.md "Building textures"), converted by scripts/building-textures.py.
//   <name>.webp    sRGB albedo
//   <name>_h.webp  linear data: R displacement, G ambient occlusion, B roughness
// Loading starts on import, in parallel with the world file, so the textures are normally resident before the first frame.
// `ref` is the mean linear albedo (for brick: of the brick faces, without mortar): shaders multiply the photo by (tint / ref), so every building keeps its own estimated colour.
import * as THREE from 'three';
import { isSurfaceLite } from './lite';

export const BUILDING_TEXTURE_REF = {
  brick: new THREE.Vector3(0.3479, 0.1351, 0.0768), // brick body only (displacement > 0.72); the mortar keeps the photo colour
  slate: new THREE.Vector3(0.0356, 0.0382, 0.0354),
  stone: new THREE.Vector3(0.4821, 0.4821, 0.4821),
} as const;
/** Physical size of one texture repeat, metres (Bricks101: 24 courses of US modular brick at 66.7 mm). */
export const BUILDING_TEXTURE_METRES = { brick: 1.6, slate: 1.6, stone: 2.0 } as const;

type Name = keyof typeof BUILDING_TEXTURE_REF;
const loader = new THREE.TextureLoader();
const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
const pending: Promise<unknown>[] = [];
function load(file: string, srgb: boolean) {
  const t = new THREE.Texture();
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = isSurfaceLite() ? 2 : 4;
  pending.push(new Promise<void>((resolve) => {
    loader.load(`${base}textures/buildings/${file}`, (tex) => { t.image = tex.image; t.needsUpdate = true; resolve(); }, undefined, () => { console.warn('building texture failed to load:', file); resolve(); });
  }));
  return t;
}
const cache = new Map<string, THREE.Texture>();
export function buildingTexture(name: Name, kind: 'albedo' | 'data' = 'albedo') {
  const key = name + kind;
  let t = cache.get(key);
  if (!t) { t = load(kind === 'albedo' ? `${name}.webp` : `${name}_h.webp`, kind === 'albedo'); cache.set(key, t); }
  return t;
}
// start every download at import time, in parallel with the world file
for (const n of ['brick', 'slate', 'stone'] as const) { buildingTexture(n); buildingTexture(n, 'data'); }
/** Resolves when every requested texture has loaded (or failed). */
export const buildingTexturesReady = () => Promise.all(pending);
