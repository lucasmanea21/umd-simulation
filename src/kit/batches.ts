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

export function batchFacade(wings: THREE.Group, detailed: boolean, addRepeat?: (piece: Piece) => boolean) {
  const bins = new Map<Surface, THREE.BufferGeometry[]>();
  wings.updateMatrixWorld(true);
  wings.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const piece = object as Piece;
    if (addRepeat?.(piece)) return;
    const { material } = piece;
    const geometry = bake(piece.geometry, piece.matrixWorld);
    if (!detailed) {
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
    const surface = detailed ? material : distant();
    const bin = bins.get(surface) ?? [];
    bin.push(geometry);
    bins.set(surface, bin);
  });
  const result = new THREE.Group();
  for (const [material, parts] of bins) result.add(new THREE.Mesh(join(parts), material));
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
