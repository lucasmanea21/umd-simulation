import * as THREE from 'three';
import type { BuildingOverride } from '../buildings';
import type { Heightfield } from '../heightfield';
import { mulberry32 } from '../geo';
import type { LandmarkMatch } from '../landmarks/match';
import { splitWings } from '../landmarks/facades';
import type { Quality } from '../perf/quality';
import type { Building, World } from '../world';
import { BUFF_BRICK, UMD_BRICK, pickWeighted } from '../buildings/palette';
import { classifyStyle, type Style } from './classify';

/** Campus style presets: Georgian academic and residence-hall buildings in the campus core, drawn by the generic building
 *  path (src/buildings.ts) through per-building overrides: photo brick, Georgian or residence-hall windows, plinth, slate
 *  roofs with dormers on low buildings. The style is an estimate ("assumed (heuristic)"). */
export function campusStyles(world: World, hf: Heightfield, landmarks: Map<number, LandmarkMatch>, skip: Set<number>, quality: Quality) {
  void hf; void skip; void quality;
  const { buildings } = world;
  const assignments = new Map<number, Style>();
  const overrides = new Map<number, BuildingOverride>(); // by OSM id
  const skipped: Record<string, number> = {};
  const presets = { academic: 0, residence: 0 };
  let wings = 0;
  for (const building of buildings) {
    const style = classifyStyle(building, landmarks.get(building.idx));
    if (typeof style === 'string') { skipped[style] = (skipped[style] ?? 0) + 1; continue; }
    assignments.set(building.idx, style);
    presets[style.preset]++;
    wings += splitWings(building.polys[0]).length;
    const rnd = mulberry32((building.id ^ 0x5bd1e995) >>> 0);
    const academic = style.preset === 'academic';
    // Low Georgian buildings get slate roofs; tall slabs (the 1960s high-rise halls) keep a flat roof behind a parapet.
    const low = building.height <= (academic ? 24 : 17);
    const taggedFlat = building.roof?.shape === 'flat';
    const taggedPitched = /^(gabled|hipped|pyramidal|half-hipped|mansard|gambrel|saltbox)$/.test(building.roof?.shape ?? '');
    overrides.set(building.id, {
      style: academic ? 0 : 13,
      wallHex: rnd() < 0.05 ? BUFF_BRICK[0] : pickWeighted(UMD_BRICK, rnd),
      floors: null,
      bayTarget: academic ? 3.3 : 2.9,
      recessedWindows: true,
      roof: taggedPitched ? undefined : low && !taggedFlat ? (academic || rnd() < 0.5 ? 'hip' : 'gable') : 'flat',
      dormers: low && !taggedFlat,
    });
  }
  const summary = { classified: assignments.size, kitStyled: assignments.size, wings, presets, skipped, shellTriangles: 0, detailTriangles: 0 };
  const root = new THREE.Group();
  root.name = 'campus-facades';
  const pickables: THREE.Mesh[] = [];
  // The styled buildings are ordinary building-chunk geometry now; nothing to merge or swap per frame.
  function finish(_geom: Map<number, { baseY: number; topY: number }>, _meshes: THREE.Mesh[], _material: THREE.Material) { void _geom; void _meshes; void _material; }
  function update(_position: THREE.Vector3) { void _position; }
  return { assignments, overrides, finish, update, summary, root, pickables };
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
