// ambientCG CC0 maps, converted by scripts/building-textures.py (see SOURCES.md).
import * as THREE from 'three';

export const BUILDING_TEXTURE_REF = {
  brick: new THREE.Vector3(0.3479, 0.1351, 0.0768), // mean brick face in linear RGB
  slate: new THREE.Vector3(0.0356, 0.0382, 0.0354),
  stone: new THREE.Vector3(0.4821, 0.4821, 0.4821),
};
export const BUILDING_TEXTURE_METRES = { brick: 1.6, slate: 1.6, stone: new THREE.Vector2(1.1, 0.55) };

const loader = new THREE.TextureLoader();
const pending: Promise<void>[] = [];

function load(file: string, colorSpace: string) {
  const texture = new THREE.Texture();
  texture.colorSpace = colorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  pending.push(new Promise<void>((resolve) => {
    loader.load(`${import.meta.env.BASE_URL}textures/buildings/${file}.webp`, (loaded) => {
      texture.image = loaded.image;
      texture.needsUpdate = true;
      resolve();
    }, undefined, () => {
      const rgba = file === 'brick_n' ? [128, 128, 220, 255] : [150, 150, 150, 255];
      // Use a canvas for the fallback so the texture can keep its normal image upload path.
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const context = canvas.getContext('2d')!;
      context.fillStyle = `rgb(${rgba.slice(0, 3).join(',')})`;
      context.fillRect(0, 0, 1, 1);
      texture.image = canvas;
      texture.needsUpdate = true;
      console.warn('Building texture failed to load:', file);
      resolve();
    });
  }));
  return texture;
}

export const buildingTextures = {
  brick: load('brick', THREE.SRGBColorSpace),
  brickNormal: load('brick_n', THREE.NoColorSpace),
  slate: load('slate', THREE.SRGBColorSpace),
  stone: load('stone', THREE.SRGBColorSpace),
};

/** Loading overlaps the world download so the first rendered frame has its textures. */
export const buildingTexturesReady = () => Promise.all(pending);
