// Landmark integration: match landmarks.json to the world, override heights, swap in kit facades / venue massing / props.
import * as THREE from 'three';
import type { Heightfield } from '../heightfield';
import type { Building, World } from '../world';
import { applyLandmarkHeights, matchLandmarks, type LandmarkMatch, type MatchResult } from './match';
import { buildFacades, facadeKind, GENERIC_PATH, type FacadeInfo } from './facades';
import { distanceToChunkSquared, withinDistance, type Quality } from '../perf/quality';
import { campusStyles } from '../style';
import { buildProps } from './props';
import { buildVenues, type VenueInfo } from './venues';
import { photoIndex, type PhotoEntry } from './photo';
import { buildExtras, frontEdge, type Extra, type ExtrasInput } from './extras';
import type { BuildingOverride } from '../buildings';

export type { LandmarkMatch } from './match';
export interface ModelInfo { kind: 'photo-matched' | 'kit-landmark-hints' | 'kit-generic-academic' | 'bespoke-bowl' | 'bespoke-arena-roof' | 'bespoke-facade' | 'generic-extrusion'; note: string }
export interface LandmarkInfo { match: LandmarkMatch; model: ModelInfo }

const MODEL_NOTE: Record<ModelInfo['kind'], string> = {
  'kit-landmark-hints': 'Procedural Georgian facade (src/kit) fitted to the OSM footprint using this landmark’s facade hints. All facade and roof dimensions, bay layout, trim and colours are modelling estimates.',
  'kit-generic-academic': 'Generic Georgian academic preset fitted to the OSM footprint. Style: assumed (heuristic). All detail is an estimate.',
  'photo-matched': 'Photo-matched procedural model based on the credited exterior photographs. Dimensions are estimates.',
  'bespoke-bowl': '', 'bespoke-arena-roof': '', 'bespoke-facade': '',
  'generic-extrusion': 'Generic extruded footprint (no facade model).',
};

/** Non-landmark buildings whose outline touches (within 1.2 m) a kit landmark's outline. */
function harmonised(world: World, kit: number[], skip: Set<number>, landmarkOf: Map<number, LandmarkMatch>, photo: ReturnType<typeof photoIndex>) {
  const out: { id: number; o: BuildingOverride }[] = [];
  const bbox = (r: number[]) => { let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (let i = 0; i < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); z0 = Math.min(z0, r[i + 1]); z1 = Math.max(z1, r[i + 1]); } return { x0, z0, x1, z1 }; };
  const near = (r: number[], s: number[]) => {
    for (let i = 0; i < r.length; i += 2) for (let k = 0; k < s.length; k += 2) {
      const j = (k + 2) % s.length, ax = s[k], az = s[k + 1], dx = s[j] - ax, dz = s[j + 1] - az, l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((r[i] - ax) * dx + (r[i + 1] - az) * dz) / l2));
      if (Math.hypot(r[i] - ax - t * dx, r[i + 1] - az - t * dz) < 1.2) return true;
    }
    return false;
  };
  const candidates = world.buildings.filter((b) => !b.hidden && !skip.has(b.idx) && !landmarkOf.has(b.idx) && !b.part);
  for (const k of kit) {
    const lb = world.buildings[k], ring = lb.polys[0].outer, box = bbox(ring);
    const m = landmarkOf.get(k), e = photo.byBuilding.get(k);
    const p = { ...(m?.landmark.facadeHints ?? {}), ...(e?.params ?? {}) } as import('../kit').FacadeParams;
    const c = new THREE.Color(p.brickColor ?? '#984d3b').multiplyScalar(1.4);
    for (const b of candidates) {
      const r = b.polys[0].outer, bb = bbox(r);
      if (bb.x0 > box.x1 + 1.2 || bb.x1 < box.x0 - 1.2 || bb.z0 > box.z1 + 1.2 || bb.z1 < box.z0 - 1.2) continue;
      if (!near(r, ring) && !near(ring, r)) continue;
      out.push({ id: b.id, o: { style: 0, wallHex: c.getHex(), floors: p.floors ?? null, bayTarget: p.windowSpacing ?? 3.4, roof: 'flat' } });
    }
  }
  return out;
}

export function createLandmarks(world: World, hf: Heightfield, quality: Quality, wallMaterial?: THREE.Material) {
  const match: MatchResult = matchLandmarks(world);
  const heightOverrides = applyLandmarkHeights(match);
  const venues = buildVenues(world, hf, match.matches, wallMaterial && { material: wallMaterial, ground: (x, z) => hf.heightAt(x, z) });
  const photo = photoIndex(world, match.matches);
  const kitIdx = new Set<number>();
  for (const m of match.matches) if (facadeKind(m, photo)) kitIdx.add(m.building!.idx);
  for (const idx of photo.photoOnly) kitIdx.add(idx);
  const skip = new Set<number>([...kitIdx, ...venues.skip]);
  // photo-only kit buildings are handled here, so the campus-style classifier must treat them like landmarks
  const claimed = new Map(match.byBuilding); for (const idx of photo.photoOnly) claimed.set(idx, {} as LandmarkMatch);
  const styles = campusStyles(world, hf, claimed, skip, quality);
  const facadeOverrides = new Map<number, BuildingOverride>();
  for (const b of world.buildings) {
    const o = photo.shader.get(b.id);
    if (!o) continue;
    const avoidDoors: NonNullable<BuildingOverride['avoidDoors']> = [];
    for (const extra of photo.byBuilding.get(b.idx)?.extras ?? []) {
      if (extra.type !== 'portico' && extra.type !== 'glazed-entry' && extra.type !== 'stair' && !(extra.type === 'mass' && (extra.from || extra.anchor))) continue;
      const edge = frontEdge(b, extra);
      const along = extra.type === 'stair' || extra.type === 'mass' ? extra.along ?? 0 : 0;
      if (edge) avoidDoors.push([edge.mx - edge.nz * along, edge.mz + edge.nx * along, extra.width / 2 + 3]);
    }
    facadeOverrides.set(b.id, { ...o, wallHex: parseInt(o.wallHex.slice(1), 16), roof: o.roof ?? (o.flat ? 'flat' : undefined), avoidDoors });
  }
  // Landmarks on the generic building path (GENERIC_PATH): photo-matched brick, floors and roof, plus kit attachments
  // (portico, cupola) added in finish(). No generic door within the portico's reach.
  const genericExtras: { idx: number; id: string; extras: Extra[] }[] = [];
  for (const m of match.matches) {
    if (!m.building || !m.primary || !GENERIC_PATH.has(m.landmark.id)) continue;
    const b = m.building, e = photo.byLandmark.get(m.landmark.id);
    const p = { ...(m.landmark.facadeHints ?? {}), ...(e?.params ?? {}) } as import('../kit').FacadeParams;
    const extras: Extra[] = [...(e?.extras ?? [])];
    const avoid: [number, number, number][] = [];
    if (p.portico) {
      const pe = frontEdge(b, {});
      const width = p.portico.width ?? 12;
      extras.push({ type: 'portico', columns: p.portico.columns as 2 | 4 | 6, order: (p.portico.order ?? 'tuscan') as 'tuscan', width, height: p.portico.height ?? 8.6, depth: p.portico.depth ?? 3, pediment: p.portico.pediment ?? true, oculus: p.portico.oculus, stepRise: p.portico.stepRise ?? 0.8, balustrade: !!(p.portico as { balustrade?: boolean }).balustrade, trimColor: p.trimColor });
      if (pe) avoid.push([pe.mx, pe.mz, width / 2 + 4]); // the stair flares past the columns
    }
    if (p.cupola) extras.push({ type: 'cupola', options: p.cupola });
    facadeOverrides.set(b.id, { style: 0, wallHex: parseInt((p.brickColor ?? '#9a4532').slice(1), 16), floors: p.floors ?? null, bayTarget: p.windowSpacing ?? 3.4, roof: p.roofType === 'flat' ? 'flat' : p.roofType === 'gable' ? 'gable' : 'hip', roofRise: p.roofRise, roofWings: e?.roofWings, avoidDoors: avoid, dormers: (p.dormers ?? 0) > 0 });
    genericExtras.push({ idx: b.idx, id: m.landmark.id, extras });
  }
  // Annexes and wings mapped as separate outlines that touch a kit landmark take its brick, window module and a flat roof,
  // so the landmark reads as one building (McKeldin's flanking wings, for example). The match is geometric; colours are estimates.
  for (const n of harmonised(world, [...kitIdx], skip, match.byBuilding, photo)) if (!facadeOverrides.has(n.id)) facadeOverrides.set(n.id, n.o);
  for (const [id, o] of styles.overrides) if (!facadeOverrides.has(id)) facadeOverrides.set(id, o);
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
  const lastViewProjection = new THREE.Matrix4();
  const chunks: { object: THREE.Object3D; bounds: THREE.Box3; distance: number; within?: boolean }[] = [];
  const venueVisibility = venues.models.map(model => ({ ...model, within: undefined as boolean | undefined, detailed: undefined as boolean | undefined }));
  let updateFacades: ReturnType<typeof buildFacades>['update'] | undefined;

  return {
    update(camera: THREE.PerspectiveCamera) {
      viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      if (lastViewProjection.equals(viewProjection)) return;
      lastViewProjection.copy(viewProjection);
      frustum.setFromProjectionMatrix(viewProjection);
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
        venue.within = withinDistance(d2, venue.low ? quality.far * .5 : quality.far, venue.within);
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
    finish(geom: Map<number, { baseY: number; topY: number }>, buildingMeshes: THREE.Mesh[], wallMaterial: THREE.Material, crowns?: Map<number, { x: number; y: number; z: number; ax: number; az: number }>) {
      styles.finish(geom, buildingMeshes, wallMaterial);
      pickables.push(...styles.pickables);
      const f = buildFacades(geom, match.matches, quality, photo, (idx) => world.buildings[idx], { material: wallMaterial, ground: (x, z) => hf.heightAt(x, z) });
      updateFacades = f.update;
      facadeInfos = f.infos; root.add(f.root); pickables.push(...f.pickables);
      for (const i of f.infos) model.set(i.idx, { kind: i.photo ? 'photo-matched' : i.kind === 'landmark-hints' ? 'kit-landmark-hints' : 'kit-generic-academic', note: MODEL_NOTE[i.photo ? 'photo-matched' : i.kind === 'landmark-hints' ? 'kit-landmark-hints' : 'kit-generic-academic'] + (i.fallback ? ' Concave footprint: some wings use the kit’s plain brick fallback.' : '') + (i.wings > 1 ? ` Footprint split into ${i.wings} rectangular wings.` : '') });
      for (const v of venues.infos) { model.set(v.idx, { kind: v.kind === 'stadium-bowl' ? 'bespoke-bowl' : v.kind === 'arena-roof' ? 'bespoke-arena-roof' : 'bespoke-facade', note: v.note }); const g = geom.get(v.idx); if (g) g.topY = v.topY; }
      const extrasInput: ExtrasInput[] = [];
      const genericIndices = new Set(genericExtras.map(({ idx }) => idx));
      for (const [idx, entry] of photo.byBuilding) {
        const g = geom.get(idx);
        if (entry.extras?.length && g && !genericIndices.has(idx)) {
          extrasInput.push({ id: entry.id, building: world.buildings[idx], baseY: g.baseY,
            extras: entry.extras, crown: crowns?.get(idx), nearby: entry.batch === 2 });
        }
      }
      for (const { idx, id, extras } of genericExtras) { const g = geom.get(idx); if (g) extrasInput.push({ id, building: world.buildings[idx], baseY: g.baseY, extras, crown: crowns?.get(idx) }); }
      const ex = buildExtras(extrasInput, (x, z) => hf.heightAt(x, z), { material: wallMaterial });
      root.add(ex.root); pickables.push(...ex.pickables);
      for (const object of ex.pickables) {
        const { photoBatch2, stairDetail, entranceDetail } = object.userData;
        const distance = stairDetail ? quality.facadeDetail * 1.2
          : photoBatch2 ? quality.facadeDetail * (entranceDetail ? 1.4 : 3)
          : entranceDetail ? quality.facadeDetail * 3 : quality.far;
        chunks.push({ object, bounds: new THREE.Box3().setFromObject(object), distance, within: undefined });
      }
      for (const [idx, entry] of photo.byBuilding) if (entry.kind === 'shader' && !model.has(idx)) model.set(idx, { kind: 'photo-matched', note: MODEL_NOTE['photo-matched'] });
      const p = buildProps(hf, match.matches, quality); propsPlaced = p.placed; root.add(p.root); pickables.push(...p.pickables);
      for (const object of p.pickables) {
        chunks.push({ object, bounds: new THREE.Box3().setFromObject(object), distance: quality.props, within: undefined });
      }
      root.updateMatrixWorld(true);
      root.traverse(object => { object.matrixAutoUpdate = false; });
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
