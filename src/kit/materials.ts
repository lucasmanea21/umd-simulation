import { isSurfaceLite, surfaceMaterial } from '../materials/lite';
import { Color, DataTexture, LinearFilter, LinearMipmapLinearFilter, LinearMipmapNearestFilter, MeshStandardMaterial, RepeatWrapping, RGBAFormat, SRGBColorSpace } from 'three';

export interface SurfaceOptions {
  brickColor?: string;
  trimColor?: string;
  brickBond?: 'running' | 'flemish';
  panes?: 6 | 12;
  shutters?: 'green' | 'black';
}

function tile(width: number, height: number, paint: (x: number, y: number) => readonly number[], repeat = true) {
  const pixels = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      pixels.set([...paint(x, y), 255], (y * width + x) * 4);
    }
  }
  const texture = new DataTexture(pixels, width, height, RGBAFormat);
  texture.colorSpace = SRGBColorSpace;
  if (repeat) texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = isSurfaceLite() ? LinearMipmapNearestFilter : LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = isSurfaceLite() ? 1 : 4;
  texture.needsUpdate = true;
  return texture;
}

function noise(x: number, y: number) {
  const hash = Math.imul(x + 1, 374761393) ^ Math.imul(y + 1, 668265263);
  return ((Math.imul(hash ^ (hash >>> 13), 1274126177) >>> 0) / 4294967296) - 0.5;
}

function brick(bond: SurfaceOptions['brickBond']) {
  const map = tile(256, 128, (x, y) => {
    const row = y >> 4;
    const shifted = (x + (row % 2) * (bond === 'flemish' ? 24 : 16)) % 256;
    const module = bond === 'flemish' ? 48 : 32;
    // Scale Flemish courses to a whole number of bonded modules per repeat.
    const u = bond === 'flemish' ? shifted * 240 / 256 : shifted;
    const joint = u % module;
    const header = bond === 'flemish' && joint >= 32;
    const edge = Math.min(joint - (header ? 32 : 0), (header ? 48 : 32) - joint, y % 16, 16 - y % 16);
    const grit = noise(x, y) * 9;
    if (edge < 1.3) return [207 + grit, 196 + grit, 181 + grit];
    const tone = noise(Math.floor(u / module) * 2 + Number(header), row) * 32 + grit;
    const bevel = edge < 2.5 ? ((y % 16) > 8 ? 13 : -19) : 0;
    return [152 + tone + bevel, 77 + tone + bevel, 59 + tone + bevel];
  });
  // Read metres as UVs. Each of the eight courses is about 77 mm high.
  map.repeat.set(1 / (bond === 'flemish' ? 1.8 : 1.92), 1 / 0.616);
  return map;
}

function sash(options: SurfaceOptions) {
  const columns = options.panes === 12 ? 4 : 3;
  const rows = options.panes === 12 ? 3 : 2;
  const trim = new Color(options.trimColor ?? '#f7f3e7').getHex();
  const trimRGB = [trim >> 16, (trim >> 8) & 255, trim & 255];
  return tile(128, 128, (x, y) => {
    const shutter = options.shutters ? 24 : 0;
    if (x < shutter || x >= 128 - shutter) {
      const value = y % 5 < 2 ? 0 : 11;
      return options.shutters === 'green' ? [23 + value, 43 + value, 35 + value] : [25 + value, 27 + value, 29 + value];
    }
    const u = (x - shutter) / (128 - shutter * 2);
    const v = y / 128;
    const paneX = (u * columns) % 1;
    const paneY = (v * rows * 2) % 1;
    if (u < .06 || u > .94 || v < .04 || v > .96 || Math.abs(v - .5) < .022 ||
        paneX < .055 || paneY < .06) return trimRGB;
    const sky = 11 * v + 14 * (1 - paneY) + noise(Math.floor(u * columns), Math.floor(v * rows * 2)) * 16;
    return [32 + sky, 47 + sky, 61 + sky];
  }, false);
}

export interface KitMaterials {
  brick: MeshStandardMaterial;
  trim: MeshStandardMaterial;
  stone: MeshStandardMaterial;
  slate: MeshStandardMaterial;
  glass: MeshStandardMaterial;
  sash: MeshStandardMaterial;
  copper: MeshStandardMaterial;
  wood: MeshStandardMaterial;
}

const materials = new Map<string, MeshStandardMaterial>();
const textures = new Map<string, DataTexture>();

function sharedTexture(key: string, create: () => DataTexture) {
  let result = textures.get(key);
  if (!result) {
    result = create();
    textures.set(key, result);
  }
  return result;
}

function surface(key: string, settings: ConstructorParameters<typeof MeshStandardMaterial>[0], accent = false) {
  let result = materials.get(key);
  if (!result) {
    result = surfaceMaterial(settings ?? {}, accent);
    // Three inserts the material name into a GLSL preprocessor definition.
    result.name = key.replace(/[^a-zA-Z0-9:_-]/g, '_');
    materials.set(key, result);
  }
  return result;
}

export function kitMaterials(options: SurfaceOptions = {}): KitMaterials {
  const bond = options.brickBond ?? 'running';
  const brickMap = sharedTexture(bond, () => brick(bond));
  const baseline = new Color('#984d3b');
  const tint = options.brickColor ? new Color(options.brickColor) : baseline.clone();
  tint.setRGB(tint.r / baseline.r, tint.g / baseline.g, tint.b / baseline.b);
  const trim = options.trimColor ?? '#f7f3e7';
  const slate = sharedTexture('slate', () => {
    const map = tile(128, 128, (x, y) => {
      const row = y >> 4;
      const u = (x + (row % 2) * 16) % 128;
      const tone = noise(u >> 5, row) * 25 + noise(x, y) * 7;
      return (y % 16 < 2 || u % 32 === 0 ? [40, 45, 49] : [67, 75, 83]).map(value => value + tone);
    });
    map.repeat.set(1 / 1.2, 1 / 1.4);
    return map;
  });
  const sashKey = ['sash', trim, options.panes ?? 6, options.shutters ?? 'none'].join(':');
  return {
    brick: surface(`brick:${bond}:${options.brickColor ?? 'red'}`, { color: tint, map: brickMap, roughness: .93 }),
    // Painted trim and limestone get a little emissive light standing in for sky and ground bounce, so porticos, soffits and
    // pediments in shade stay white instead of turning olive grey under the hemisphere light (a stylistic choice).
    trim: surface(`trim:${trim}`, { color: trim, roughness: .75, emissive: new Color(trim).multiplyScalar(.2) }),
    stone: surface('limestone', { color: '#cfc3af', roughness: .92, emissive: new Color('#cfc3af').multiplyScalar(.12) }),
    slate: surface('slate', { map: slate, roughness: .84 }),
    glass: surface('glass', { color: '#354852', roughness: .22, metalness: .12 }, true),
    sash: surface(sashKey, { map: sharedTexture(sashKey, () => sash(options)), roughness: .63 }),
    copper: surface('copper', { color: '#588176', roughness: .51, metalness: .39 }, true),
    wood: surface('wood', { color: '#3f5546', roughness: .6 }),
  };
}

/** Call after removing kit objects and disposing their per-object geometry. */
export function disposeKit() {
  materials.forEach(material => material.dispose());
  textures.forEach(texture => texture.dispose());
  materials.clear();
  textures.clear();
}
