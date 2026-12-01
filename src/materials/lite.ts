// Lighting model switch: the low and medium tiers shade kit/prop surfaces with Lambert (cheap, fill-rate friendly); high keeps PBR.
import * as THREE from 'three';

let lite = false, accents = false;
/** `pbrAccents`: keep PBR (with the sky environment map) for small reflective parts - glass and copper - while everything else is Lambert. */
export const setSurfaceLite = (value: boolean, pbrAccents = false) => { lite = value; accents = pbrAccents; };
export const isSurfaceLite = () => lite;

/** MeshStandardMaterial on the high tier; a Lambert material (same colour/map/vertexColors) otherwise. Typed as Standard for the kit's sake. */
export function surfaceMaterial(params: THREE.MeshStandardMaterialParameters, accent = false): THREE.MeshStandardMaterial {
  if (!lite || (accent && accents)) return new THREE.MeshStandardMaterial(params);
  const { roughness: _r, metalness: _m, ...rest } = params; void _r; void _m;
  return new THREE.MeshLambertMaterial(rest as THREE.MeshLambertMaterialParameters) as unknown as THREE.MeshStandardMaterial;
}
