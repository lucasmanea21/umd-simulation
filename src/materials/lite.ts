// Lighting model switch: the low and medium tiers shade kit/prop surfaces with Lambert (cheap, fill-rate friendly); high keeps PBR.
import * as THREE from 'three';

let lite = false;
export const setSurfaceLite = (value: boolean) => { lite = value; };
export const isSurfaceLite = () => lite;

/** MeshStandardMaterial on the high tier; a Lambert material (same colour/map/vertexColors) otherwise. Typed as Standard for the kit's sake. */
export function surfaceMaterial(params: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial {
  if (!lite) return new THREE.MeshStandardMaterial(params);
  const { roughness: _r, metalness: _m, ...rest } = params; void _r; void _m;
  return new THREE.MeshLambertMaterial(rest as THREE.MeshLambertMaterialParameters) as unknown as THREE.MeshStandardMaterial;
}
