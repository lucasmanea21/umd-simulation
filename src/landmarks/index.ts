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

export type { LandmarkMatch } from './match';
export interface ModelInfo { kind: 'kit-landmark-hints' | 'kit-generic-academic' | 'bespoke-bowl' | 'bespoke-arena-roof' | 'bespoke-facade' | 'generic-extrusion'; note: string }
export interface LandmarkInfo { match: LandmarkMatch; model: ModelInfo }

const MODEL_NOTE: Record<ModelInfo['kind'], string> = {
  'kit-landmark-hints': 'Procedural Georgian facade (src/kit) fitted to the OSM footprint using this landmark’s facade hints. All facade and roof dimensions, bay layout, trim and colours are modelling estimates.',
  'kit-generic-academic': 'Generic Georgian academic preset fitted to the OSM footprint. Style: assumed (heuristic). All detail is an estimate.',
  'bespoke-bowl': '', 'bespoke-arena-roof': '', 'bespoke-facade': '',
  'generic-extrusion': 'Generic extruded footprint (no facade model).',
};

export function createLandmarks(world: World, hf: Heightfield, quality: Quality) {
  const match: MatchResult = matchLandmarks(world);
  const heightOverrides = applyLandmarkHeights(match);
  const venues = buildVenues(world, hf, match.matches);
  const kitIdx = new Set<number>();
  for (const m of match.matches) if (facadeKind(m)) kitIdx.add(m.building!.idx);
  const skip = new Set<number>([...kitIdx, ...venues.skip]);
  const styles = campusStyles(world, hf, match.byBuilding, skip, quality);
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
    match, heightOverrides, skip, root, pickables, styles,
    get facades() { return facadeInfos; }, get venues(): VenueInfo[] { return venues.infos; }, get props() { return propsPlaced; },
    /** Call after buildBuildings(): needs the per-building ground/top heights. */
    finish(geom: Map<number, { baseY: number; topY: number }>, buildingMeshes: THREE.Mesh[], wallMaterial: THREE.Material) {
      styles.finish(geom, buildingMeshes, wallMaterial);
      pickables.push(...styles.pickables);
      const f = buildFacades(geom, match.matches, quality);
      updateFacades = f.update;
      facadeInfos = f.infos; root.add(f.root); pickables.push(...f.pickables);
      for (const i of f.infos) model.set(i.idx, { kind: i.kind === 'landmark-hints' ? 'kit-landmark-hints' : 'kit-generic-academic', note: MODEL_NOTE[i.kind === 'landmark-hints' ? 'kit-landmark-hints' : 'kit-generic-academic'] + (i.fallback ? ' Concave footprint: some wings use the kit’s plain brick fallback.' : '') + (i.wings > 1 ? ` Footprint split into ${i.wings} rectangular wings.` : '') });
      for (const v of venues.infos) { model.set(v.idx, { kind: v.kind === 'stadium-bowl' ? 'bespoke-bowl' : v.kind === 'arena-roof' ? 'bespoke-arena-roof' : 'bespoke-facade', note: v.note }); const g = geom.get(v.idx); if (g) g.topY = v.topY; }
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
