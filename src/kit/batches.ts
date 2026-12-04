import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { surfaceMaterial } from '../materials/lite';

type Surface = THREE.MeshStandardMaterial;
type Piece = THREE.Mesh<THREE.BufferGeometry, Surface>;

function join(parts: THREE.BufferGeometry[]) {
  if (parts.length === 1) return parts[0];
  const geometry = mergeGeometries(parts);
  parts.forEach(part => part.dispose());
  if (!geometry) throw new Error('Incompatible facade geometries');
  return geometry;
}

function bake(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4) {
  if (!geometry.index) {
    geometry.setIndex(Array.from({ length: geometry.getAttribute('position').count }, (_, i) => i));
  }
  geometry.clearGroups();
  return geometry.applyMatrix4(matrix);
}

let distantSurfaceCache: Surface | undefined;
const distant = () => distantSurfaceCache ??= surfaceMaterial({ vertexColors: true, roughness: .88 });
const brick = new THREE.Color(0x984d3b);
const slate = new THREE.Color(0x434b53);
const sash = new THREE.Color(0x4a5863);

/** Options for drawing kit masonry with the shared facade shader (src/materials/facade.ts) instead of the kit's own materials. */
export interface FacadeShaderOptions {
  material: THREE.Material;
  /** Absolute terrain height, for the contact shading at the wall base (aGround). */
  ground?: (x: number, z: number) => number;
  /** y of the kit's local grade (wall uvs are metres above it). */
  baseY?: number;
  seed?: number;
}

const isBrick = (m: Surface) => m.name.startsWith('brick:');
const isSlate = (m: Surface) => m.name === 'slate';

/** World-baked, non-indexed copy of a kit piece with the facade shader attributes (style 8 brick, 6 slate, 9 plain colour). */
function facadePiece(piece: Piece, o: FacadeShaderOptions, bid = -1) {
  const { material } = piece;
  const source = piece.geometry;
  const geometry = (source.index ? source.toNonIndexed() : source.clone()).applyMatrix4(piece.matrixWorld);
  geometry.clearGroups();
  const own = geometry.getAttribute('color'); // keep per-vertex colours (stadium seat stripes) and tint them by the material
  for (const name of Object.keys(geometry.attributes)) if (!['position', 'normal', 'uv'].includes(name)) geometry.deleteAttribute(name);
  if (!geometry.hasAttribute('normal')) geometry.computeVertexNormals();
  const count = geometry.getAttribute('position').count;
  if (!geometry.hasAttribute('uv')) geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2).fill(.04), 2));
  const color = material.color.clone();
  // Kit brick is lifted a little: under ACES the photo-matched hexes read darker than the brick in the Commons photos.
  if (isBrick(material)) color.multiply(brick).multiplyScalar(1.4);
  else if (material.name.startsWith('sash:')) color.copy(sash);
  else if (isSlate(material)) color.copy(slate);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < colors.length; i += 3) {
    color.toArray(colors, i);
    if (own && own.count === count) { const k = i / 3; colors[i] *= own.getX(k); colors[i + 1] *= own.getY(k); colors[i + 2] *= own.getZ(k); }
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const style = isBrick(material) ? 8 : isSlate(material) ? 6 : 9;
  if (style === 9) geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2).fill(.10), 2));
  const facA = new Float32Array(count * 4), facB = new Float32Array(count * 3), ground = new Float32Array(count).fill(-1000);
  const pos = geometry.getAttribute('position');
  for (let i = 0; i < count; i++) {
    facA.set([1, 3, 3, style], i * 4); facB.set([-1, o.seed ?? (bid >= 0 ? bid % 997 : 0), 0], i * 3);
    if (style === 8 && o.ground && o.baseY !== undefined) ground[i] = o.ground(pos.getX(i), pos.getZ(i)) - o.baseY;
  }
  geometry.setAttribute('aFacA', new THREE.BufferAttribute(facA, 4));
  geometry.setAttribute('aFacB', new THREE.BufferAttribute(facB, 3));
  geometry.setAttribute('aGround', new THREE.BufferAttribute(ground, 1));
  if (source !== geometry) source.dispose();
  return geometry;
}

/** Merge kit pieces per material. With `shader`, brick and slate (and, for the distant LOD, everything) use the facade shader,
 *  so kit landmarks share the generic buildings' photo brick, mortar, slate and base shading. */
export function batchFacade(wings: THREE.Group, detailed: boolean, addRepeat?: (piece: Piece) => boolean, shader?: FacadeShaderOptions) {
  const bins = new Map<Surface, THREE.BufferGeometry[]>();
  const shaded: THREE.BufferGeometry[] = [];
  wings.updateMatrixWorld(true);
  wings.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const piece = object as Piece;
    if (addRepeat?.(piece)) return;
    const { material } = piece;
    const water = material.name === 'kit-fountain-water';
    if (shader && !water && (!detailed || isBrick(material) || isSlate(material))) { shaded.push(facadePiece(piece, shader)); return; }
    const geometry = bake(piece.geometry, piece.matrixWorld);
    if (!detailed && !water) {
      const color = material.color.clone();
      if (material.name.startsWith('brick:')) color.multiply(brick);
      else if (material.name.startsWith('sash:')) color.copy(sash);
      else if (material.name === 'slate') color.copy(slate);
      if (!geometry.hasAttribute('color')) {
        const colors = new Float32Array(geometry.getAttribute('position').count * 3);
        for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i);
        geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      }
    }
    const surface = detailed || water ? material : distant();
    const bin = bins.get(surface) ?? [];
    bin.push(geometry);
    bins.set(surface, bin);
  });
  const result = new THREE.Group();
  for (const [material, parts] of bins) result.add(new THREE.Mesh(join(parts), material));
  if (shaded.length && shader) result.add(new THREE.Mesh(join(shaded), shader.material));
  return result;
}

interface Instance {
  matrix: THREE.Matrix4;
  facade: THREE.Group;
}

export function facadeInstances() {
  const bins = new Map<Surface, Map<string, { geometry: THREE.BufferGeometry; instances: Instance[] }>>();
  function add(piece: Piece, facade: THREE.Group) {
    const { geometry, material } = piece;
    const key = material.name.startsWith('sash:') ? 'sash' : piece.userData.repeat as string | undefined;
    if (!key) return false;
    const byShape = bins.get(material) ?? new Map();
    bins.set(material, byShape);
    const matrix = piece.matrixWorld.clone();
    let unit: THREE.BufferGeometry | undefined;
    if (geometry instanceof THREE.CylinderGeometry) {
      const { radiusTop, radiusBottom, height, radialSegments } = geometry.parameters;
      matrix.scale(new THREE.Vector3(radiusBottom, height, radiusBottom));
      if (!byShape.has(key)) unit = new THREE.CylinderGeometry(radiusTop / radiusBottom, 1, 1, radialSegments);
    } else if (!byShape.has(key)) {
      unit = new THREE.PlaneGeometry(1, 1);
    }
    const batch = byShape.get(key) ?? { geometry: unit!, instances: [] };
    batch.instances.push({ matrix, facade });
    byShape.set(key, batch);
    geometry.dispose();
    return true;
  }

  function build(root: THREE.Group) {
    const batches = [...bins].flatMap(([material, byShape]) => [...byShape.values()].map(({ geometry, instances }) => {
      const mesh = new THREE.InstancedMesh(geometry, material, instances.length);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.visible = false;
      // The active facade bounds already passed the camera frustum test.
      mesh.frustumCulled = false;
      root.add(mesh);
      return { mesh, instances };
    }));
    return () => {
      for (const { mesh, instances } of batches) {
        let count = 0;
        for (const { matrix, facade } of instances) {
          if (facade.visible) mesh.setMatrixAt(count++, matrix);
        }
        if (count || mesh.count) mesh.instanceMatrix.needsUpdate = true;
        mesh.count = count;
        mesh.visible = count > 0;
      }
    };
  }
  return { add, build };
}

/** Bake kit pieces into the generic building batch's position/normal/color/uv/bid layout. */
export function buildingFacadeGeometry(pieces: THREE.Group, bid: number) {
  const parts: THREE.BufferGeometry[] = [];
  pieces.updateMatrixWorld(true);
  pieces.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const piece = object as Piece;
    const { material } = piece;
    const source = piece.geometry;
    const geometry = (source.index ? source.toNonIndexed() : source).applyMatrix4(piece.matrixWorld);
    if (source !== geometry) source.dispose();
    const count = geometry.getAttribute('position').count;
    const color = material.color.clone();
    if (material.name.startsWith('brick:')) color.multiply(brick);
    else if (material.name.startsWith('sash:')) color.copy(sash);
    else if (material.name === 'slate') color.copy(slate);
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i);
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    // Facade shader styles: brick pieces keep their metre UVs (running-bond brick), slate gets the roof shader, the rest is a plain tint.
    const style = material.name.startsWith('brick:') ? 8 : material.name === 'slate' ? 6 : 9;
    if (style !== 8) geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2).fill(.10), 2));
    const facA = new Float32Array(count * 4), facB = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) { facA.set([1, 3, 3, style], i * 4); facB.set([-1, bid % 997, 0], i * 3); }
    geometry.setAttribute('aFacA', new THREE.BufferAttribute(facA, 4));
    geometry.setAttribute('aFacB', new THREE.BufferAttribute(facB, 3));
    geometry.setAttribute('bid', new THREE.BufferAttribute(new Float32Array(count).fill(bid), 1));
    geometry.setAttribute('aGround', new THREE.BufferAttribute(new Float32Array(count).fill(-1000), 1));
    geometry.clearGroups();
    parts.push(geometry);
  });
  return parts.length ? join(parts) : undefined;
}

export function mergeBuildingFacadeTile(
  mesh: THREE.Mesh,
  shells: THREE.BufferGeometry[],
  details: THREE.BufferGeometry[],
) {
  const base = [...(mesh.geometry.hasAttribute('position') ? [mesh.geometry] : []), ...shells];
  const original = mesh.geometry;
  const originalBounds = original.boundingBox;
  const baseCount = base.reduce((count, geometry) => count + geometry.getAttribute('position').count, 0);
  mesh.geometry = join([...base, ...details]);
  mesh.geometry.computeBoundingBox();
  mesh.geometry.computeBoundingSphere();
  // The building distance culler retains a reference to the original bounds.
  originalBounds?.copy(mesh.geometry.boundingBox!);
  if (!original.hasAttribute('position')) original.dispose();
  return baseCount;
}
