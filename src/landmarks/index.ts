// Landmark integration: match landmarks.json to the world, override heights, swap in kit facades / venue massing / props.
import * as THREE from 'three';
import type { Heightfield } from '../heightfield';
import type { Building, World } from '../world';
import { applyLandmarkHeights, matchLandmarks, type LandmarkMatch, type MatchResult } from './match';
import { buildFacades, facadeKind, type FacadeInfo } from './facades';
import { distanceToChunkSquared, withinDistance, type Quality } from '../perf/quality';
import { campusStyles } from '../style';
import { buildProps } from './props';
import { buildVenues, type VenueInfo } from './venues';
import { photoIndex, type PhotoEntry } from './photo';
import { buildExtras } from './extras';

export type { LandmarkMatch } from './match';
export interface ModelInfo { kind: 'photo-matched' | 'kit-landmark-hints' | 'kit-generic-academic' | 'bespoke-bowl' | 'bespoke-arena-roof' | 'bespoke-facade' | 'generic-extrusion'; note: string }
export interface LandmarkInfo { match: LandmarkMatch; model: ModelInfo }

const MODEL_NOTE: Record<ModelInfo['kind'], string> = {
  'kit-landmark-hints': 'Procedural Georgian facade (src/kit) fitted to the OSM footprint using this landmark’s facade hints. All facade and roof dimensions, bay layout, trim and colours are modelling estimates.',
  'kit-generic-academic': 'Generic Georgian academic preset fitted to the OSM footprint. Style: assumed (heuristic). All detail is an estimate.',
  'photo-matched': 'Photo-matched procedural model: façade parameters were read from the Wikimedia Commons photos listed below (bays, floors, portico, roof, colours). Dimensions are estimates; nothing is surveyed.',
  'bespoke-bowl': '', 'bespoke-arena-roof': '', 'bespoke-facade': '',
  'generic-extrusion': 'Generic extruded footprint (no facade model).',
};

export function createLandmarks(world: World, hf: Heightfield, quality: Quality) {
  const match: MatchResult = matchLandmarks(world);
  const heightOverrides = applyLandmarkHeights(match);
  const venues = buildVenues(world, hf, match.matches);
  const photo = photoIndex(world, match.matches);
  const kitIdx = new Set<number>();
  for (const m of match.matches) if (facadeKind(m, photo)) kitIdx.add(m.building!.idx);
  for (const idx of photo.photoOnly) kitIdx.add(idx);
  const skip = new Set<number>([...kitIdx, ...venues.skip]);
  // photo-only kit buildings are handled here, so the campus-style classifier must treat them like landmarks
  const claimed = new Map(match.byBuilding); for (const idx of photo.photoOnly) claimed.set(idx, {} as LandmarkMatch);
  const styles = campusStyles(world, hf, claimed, skip, quality);
  const facadeOverrides = new Map<number, { style: number; wallHex: number; floors: number | null; bayTarget: number; noDoors?: boolean }>();
  for (const [id, o] of photo.shader) facadeOverrides.set(id, { style: o.style, wallHex: parseInt(o.wallHex.slice(1), 16), floors: o.floors, bayTarget: o.bayTarget, noDoors: !!photo.byBuilding.get(world.buildings.find((b) => b.id === id)?.idx ?? -1)?.extras?.length }); // a photo-matched portico attachment carries its own door between its columns
  const model = new Map<number, ModelInfo>();
  const root = new THREE.Group(); root.name = 'landmarks';
  root.add(styles.root);
  for (const { near, far } of venues.models) root.add(near, far);
  let facadeInfos: FacadeInfo[] = [], propsPlaced: { id: string; x: number; z: number; label: string }[] = [];
  const venuePickables = venues.models.map(({ near, far }) => {
    const proxy = new THREE.Object3D();
    proxy.raycast = (raycaster, hits) => {
      if (near.visible || far.visible) hits.push(...raycaster.intersectObject(near.visible ? near : far));
    };
    return proxy;
  });
  const pickables: THREE.Object3D[] = [...venuePickables];

  const frustum = new THREE.Frustum(), viewProjection = new THREE.Matrix4();
  const chunks: { object: THREE.Object3D; bounds: THREE.Box3; distance: number; within?: boolean }[] = [];
  const venueVisibility = venues.models.map(model => ({ ...model, within: undefined as boolean | undefined, detailed: undefined as boolean | undefined }));
  let updateFacades: ReturnType<typeof buildFacades>['update'] | undefined;

  return {
    update(camera: THREE.PerspectiveCamera) {
      frustum.setFromProjectionMatrix(viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      styles.update(camera.position);
      updateFacades?.(camera.position, frustum);
      for (const chunk of chunks) {
        chunk.within = withinDistance(distanceToChunkSquared(chunk.bounds, camera.position), chunk.distance, chunk.within);
        chunk.object.visible = chunk.within && frustum.intersectsBox(chunk.bounds);
      }
      // The projection's far plane is index 4. At this depth fog has blended
      // more than 99.7% of the landmark colour in every quality tier.
      frustum.planes[4].constant += quality.fog[1] - 8 - camera.far;
      for (const venue of venueVisibility) {
        const d2 = distanceToChunkSquared(venue.bounds, camera.position);
        venue.within = withinDistance(d2, quality.far, venue.within);
        venue.detailed = withinDistance(d2, quality.facadeDetail, venue.detailed);
        const visible = venue.within && frustum.intersectsBox(venue.bounds);
        venue.near.visible = visible && venue.detailed;
        venue.far.visible = visible && !venue.detailed;
      }
    },
    match, heightOverrides, skip, root, pickables, styles, facadeOverrides, photo, extraCount: () => photo.byBuilding.size,
    photoFor(b: Building | null | undefined): PhotoEntry | null { return b ? photo.byBuilding.get(b.idx) ?? null : null; },
    get facades() { return facadeInfos; }, get venues(): VenueInfo[] { return venues.infos; }, get props() { return propsPlaced; },
    /** Call after buildBuildings(): needs the per-building ground/top heights. */
    finish(geom: Map<number, { baseY: number; topY: number }>, buildingMeshes: THREE.Mesh[], wallMaterial: THREE.Material) {
      styles.finish(geom, buildingMeshes, wallMaterial);
      pickables.push(...styles.pickables);
      const f = buildFacades(geom, match.matches, quality, photo, (idx) => world.buildings[idx]);
      updateFacades = f.update;
      facadeInfos = f.infos; root.add(f.root); pickables.push(...f.pickables);
      for (const i of f.infos) model.set(i.idx, { kind: i.photo ? 'photo-matched' : i.kind === 'landmark-hints' ? 'kit-landmark-hints' : 'kit-generic-academic', note: MODEL_NOTE[i.photo ? 'photo-matched' : i.kind === 'landmark-hints' ? 'kit-landmark-hints' : 'kit-generic-academic'] + (i.fallback ? ' Concave footprint: some wings use the kit’s plain brick fallback.' : '') + (i.wings > 1 ? ` Footprint split into ${i.wings} rectangular wings.` : '') });
      for (const v of venues.infos) { model.set(v.idx, { kind: v.kind === 'stadium-bowl' ? 'bespoke-bowl' : v.kind === 'arena-roof' ? 'bespoke-arena-roof' : 'bespoke-facade', note: v.note }); const g = geom.get(v.idx); if (g) g.topY = v.topY; }
      const extrasInput: { entry: PhotoEntry; building: Building; baseY: number }[] = [];
      for (const [idx, entry] of photo.byBuilding) { const g = geom.get(idx); if (entry.extras?.length && g && !world.buildings[idx].hidden) extrasInput.push({ entry, building: world.buildings[idx], baseY: g.baseY }); }
      const ex = buildExtras(extrasInput); root.add(ex.root); pickables.push(...ex.pickables);
      for (const object of ex.pickables) chunks.push({ object, bounds: new THREE.Box3().setFromObject(object), distance: quality.far, within: undefined });
      for (const [idx, entry] of photo.byBuilding) if (entry.kind === 'shader' && !model.has(idx)) model.set(idx, { kind: 'photo-matched', note: MODEL_NOTE['photo-matched'] });
      const p = buildProps(hf, match.matches, quality); propsPlaced = p.placed; root.add(p.root); pickables.push(...p.pickables);
      for (const object of p.pickables) {
        chunks.push({ object, bounds: new THREE.Box3().setFromObject(object), distance: quality.props, within: undefined });
      }
    },
    info(b: Building | null | undefined): LandmarkInfo | null {
      if (!b) return null; const m = match.byBuilding.get(b.idx); if (!m) return null;
      return { match: m, model: model.get(b.idx) ?? { kind: 'generic-extrusion', note: MODEL_NOTE['generic-extrusion'] } };
    },
    /** Resolve a raycast hit on any landmark pickable to a building index or a prop match. */
    resolve(h: THREE.Intersection): { idx?: number; prop?: { match: LandmarkMatch; label: string } } {
      for (let o: THREE.Object3D | null = h.object; o; o = o.parent) {
        if (o.userData.prop) return { prop: o.userData.prop };
        if (o.userData.bid != null) return { idx: o.userData.bid };
      }
      const a = (h.object as THREE.Mesh).geometry?.getAttribute('bid');
      return a && h.face ? { idx: a.getX(h.face.a) } : {};
    },
  };
}
export type Landmarks = ReturnType<typeof createLandmarks>;
