import * as THREE from 'three';
const aggregateUrl = import.meta.env.BASE_URL + 'textures/ground/asphalt-aggregate.webp';

/** Monochrome aggregate mask from ambientCG Asphalt 001. The shader supplies the pavement colour. */
export function asphaltAggregate() {
  const texture = new THREE.Texture();
  const neutral = document.createElement('canvas');
  neutral.width = neutral.height = 1;
  const ctx = neutral.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 1, 1);
  texture.image = neutral;
  new THREE.ImageLoader().load(aggregateUrl, (image) => {
    texture.image = image;
    texture.needsUpdate = true;
  });
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapNearestFilter;
  return texture;
}
