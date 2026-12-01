import * as THREE from 'three';
import { buildBuildings } from '../buildings';
import type { Heightfield } from '../heightfield';
import { chunkKey } from '../geo';
import { buildingFacadeGeometry, mergeBuildingFacadeTile } from '../kit/batches';
import type { LandmarkMatch } from '../landmarks/match';
import { distanceToChunkSquared, withinDistance, type Quality } from '../perf/quality';
import type { Building, World } from '../world';
import { classifyStyle, type Style } from './classify';
import { campusFacade } from './facades';

export function campusStyles(world: World, hf: Heightfield, landmarks: Map<number, LandmarkMatch>, skip: Set<number>, quality: Quality) {
  const { buildings } = world;
  const assignments = new Map<number, Style>();
  const skipped: Record<string, number> = {};
  const presets = { academic: 0, residence: 0 };
  for (const building of buildings) {
    const style = classifyStyle(building, landmarks.get(building.idx));
    if (typeof style === 'string') {
      skipped[style] = (skipped[style] ?? 0) + 1;
    } else {
      assignments.set(building.idx, style);
      presets[style.preset]++;
      skip.add(building.idx);
    }
  }
  const summary = { classified: assignments.size, kitStyled: 0, wings: 0, presets, skipped, shellTriangles: 0, detailTriangles: 0 };
  const tiles: { mesh: THREE.Mesh; baseCount: number; bounds: THREE.Box3; near?: boolean; standalone: boolean }[] = [];
  const root = new THREE.Group();
  root.name = 'campus-facades';
  const pickables: THREE.Mesh[] = [];

  function finish(geom: Map<number, { baseY: number; topY: number }>, meshes: THREE.Mesh[], material: THREE.Material) {
    // Use the ordinary extrusions for inspect rays, including tagged roof shapes.
    // They never enter the scene or the renderer.
    const styledBuildings = buildings.filter(building => assignments.has(building.idx));
    pickables.push(...buildBuildings({ ...world, buildings: styledBuildings }, hf, material).meshes);
    const byKey = new Map(meshes.map(mesh => {
      const positions = mesh.geometry.getAttribute('position');
      return [chunkKey(positions.getX(0), positions.getZ(0)), mesh];
    }));
    const batches = new Map<string, { shells: THREE.BufferGeometry[]; details: THREE.BufferGeometry[] }>();
    for (const [idx, style] of assignments) {
      const building = buildings[idx], heights = geom.get(idx)!;
      const { shell, detail, wings } = campusFacade(building, style, heights.baseY, heights.topY, quality.name !== 'low');
      const [x, z] = building.polys[0].outer;
      const key = chunkKey(x, z);
      const batch = batches.get(key) ?? { shells: [], details: [] };
      const shellGeometry = buildingFacadeGeometry(shell, idx)!;
      batch.shells.push(shellGeometry);
      summary.shellTriangles += shellGeometry.getAttribute('position').count / 3;
      const detailGeometry = buildingFacadeGeometry(detail, idx);
      if (detailGeometry) {
        batch.details.push(detailGeometry);
        summary.detailTriangles += detailGeometry.getAttribute('position').count / 3;
      }
      batches.set(key, batch);
      summary.kitStyled++;
      summary.wings += wings;
    }
    for (const [key, { shells, details }] of batches) {
      const existing = byKey.get(key);
      const mesh = existing ?? new THREE.Mesh(new THREE.BufferGeometry(), material);
      const bounds = new THREE.Box3();
      for (const shell of shells) {
        shell.computeBoundingBox();
        bounds.union(shell.boundingBox!);
      }
      const plain = mesh.geometry.getAttribute('position')?.count ?? 0;
      const baseCount = mergeBuildingFacadeTile(mesh, shells, details);
      if (existing) {
        const raycast = mesh.raycast.bind(mesh);
        mesh.raycast = (ray, hits) => {
          const { count } = mesh.geometry.drawRange;
          mesh.geometry.setDrawRange(0, plain);
          try { raycast(ray, hits); } finally { mesh.geometry.setDrawRange(0, count); }
        };
      } else {
        mesh.castShadow = quality.shadows;
        root.add(mesh);
      }
      tiles.push({ mesh, baseCount, bounds, standalone: !existing });
    }
  }

  function update(position: THREE.Vector3) {
    for (const tile of tiles) {
      const distance = distanceToChunkSquared(tile.bounds, position);
      tile.near = quality.name !== 'low' && withinDistance(distance, quality.facadeDetail, tile.near);
      tile.mesh.geometry.setDrawRange(0, tile.near ? Infinity : tile.baseCount);
      if (tile.standalone) tile.mesh.visible = distance <= (quality.fog[1] + 2) ** 2;
    }
  }

  return { assignments, finish, update, summary, root, pickables };
}

/** Add the procedural-style provenance to the existing building inspection table. */
export function showStyleProvenance(building: Building, style: Style | undefined) {
  if (!style) return;
  const link = document.querySelector(`a[href="https://www.openstreetmap.org/${building.osm}/${building.id}"]`);
  const table = link?.closest('table');
  if (!table) return;
  const row = table.insertRow();
  row.insertCell().textContent = 'Style';
  row.insertCell().textContent = style.provenance;
}
