import * as THREE from 'three';

/** Grayscale detail masks. The ground shader provides the linear palette separately. */
function groundMask(file: string) {
  const texture = new THREE.TextureLoader().load(import.meta.env.BASE_URL + 'textures/ground/' + file);
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapNearestFilter;
  return texture;
}

export const asphaltAggregate = () => groundMask('asphalt-aggregate.webp');
export const lawnGrain = () => groundMask('lawn-grain.webp');
