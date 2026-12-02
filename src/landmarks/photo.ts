// Photo-matched models: data/landmarks/photo-match.json records, per building, which reference photos
// the façade parameters were read from, what was seen, what is still an estimate, and the model parameters derived from them.
// Dimensions inferred from photos are estimates (no scale references); nothing here is surveyed.
import photoJson from '../../data/landmarks/photo-match.json';
import batch2Research from '../../data/buildings/refs/photo-batch2.json';
import batch2Models from '../../data/buildings/specs/photo-batch2.json';
import type { FacadeParams } from '../kit';
import type { CupolaOptions, PorticoOptions } from '../kit';
import type { BuildingOverride } from '../buildings';
import type { RoofWing } from '../buildings/roofs';
import type { Building, World } from '../world';
import type { LandmarkMatch } from './match';

export interface PhotoRef { title: string; pageUrl: string; author: string; license: string; licenseUrl?: string; imageUrl?: string }
export type ShaderOverride = Omit<BuildingOverride, 'wallHex' | 'avoidDoors' | 'noDoors'>
  & { wallHex: string; flat?: boolean };
/** Projecting horizontal slabs at every floor line (curtain-wall buildings such as Iribe). */
export interface BandsExtra { type: 'bands'; color: string; depth: number; thickness: number; fromFloor: number; /** Only these OSM ways (parts) get bands. */ ways?: number[] }
/** A point on a specific frontage, for mapped entrances that split a long wall into several edges. */
export interface FrontAnchor { from?: [number, number]; anchor?: [number, number] }
export interface PhotoExtra extends FrontAnchor, PorticoOptions { type: 'portico'; balustrade?: boolean; trimColor?: string }
export interface GlazedEntry extends FrontAnchor {
  type: 'glazed-entry'; width: number; height: number; depth: number; rows: number; bottom?: number;
  canopy?: number; canopyRise?: number; color?: string; surround?: string; door?: boolean; arched?: boolean;
  fins?: { count: number; width: number; depth: number };
}
export interface BarrelExtra { type: 'barrel'; width: number; length: number; spring: number; rise: number; center: [number, number]; bearing: number }
export interface UpperBlock { type: 'upper-block'; center: [number, number]; width: number; depth: number; bottom: number; height: number; color: string }
export interface GlazedDrum { type: 'glazed-drum'; center: [number, number]; radius: number; height: number; floors: number; piers?: boolean }
/** A photo-read volume beside or in front of the mapped walls: limestone entrance pavilions, glass stair towers, clock towers,
 *  theatre fly towers. Placed on the wall that faces `from` (offset `along` the wall, back face `out` m from it) or at `center`
 *  facing `facing`. All sizes are estimates read from the credited photos. */
export interface MassExtra extends FrontAnchor {
  type: 'mass'; along?: number; out?: number; center?: [number, number]; facing?: [number, number];
  width: number; depth: number; height: number; bottom?: number; onGrade?: boolean; foundation?: false;
  material: 'brick' | 'stone' | 'glass' | 'white' | 'panel' | 'dark' | 'metal' | 'open'; color?: string;
  cornice?: boolean; doors?: number; windows?: [number, number]; arched?: boolean; glassFront?: boolean;
  entrySashes?: boolean; doorSpan?: number; doorOffset?: number; plinth?: number; columns?: number;
  roof?: 'flat' | 'hip' | 'pyramid' | 'gable' | 'shed'; roofRise?: number; roofColor?: string; solidRoof?: boolean; clock?: boolean; band?: boolean;
  balconies?: number; patternedBand?: boolean; oculus?: boolean;
}
/** A flight of steps descending from the building's floor (or `top` m above its base) out to the grade, with cheek walls. */
export interface StairExtra extends FrontAnchor { type: 'stair'; along?: number; out?: number; width: number; top?: number; onGrade?: boolean; run?: number; landing?: number; cheeks?: boolean; rails?: number; color?: string; cheekColor?: string }
export interface CupolaExtra { type: 'cupola'; options: CupolaOptions }
export interface PhotoEntry {
  id: string; kind: 'kit' | 'shader' | 'bespoke' | 'prop'; landmarkId?: string; osmWay?: number; osmWays?: number[]; osmRelation?: number; name?: string;
  photos: PhotoRef[]; params?: FacadeParams; shader?: ShaderOverride; roofWings?: RoofWing[]; extras?: (PhotoExtra | BandsExtra | GlazedEntry | BarrelExtra | UpperBlock | GlazedDrum | MassExtra | StairExtra | CupolaExtra)[];
  seen: string[]; estimated: string[]; changed: string; confidence: 'high' | 'medium' | 'low';
  batch?: 2;
}
export const PHOTO_ENTRIES = photoJson as unknown as PhotoEntry[];

interface Batch2Model {
  osmId: number;
  osmType?: Building['osm'];
  /** First OSM ID of the research group, when the model uses another wing's or outline's source. */
  source?: number;
  name?: string;
  kind?: 'kit' | 'bespoke';
  params?: FacadeParams;
  shader?: ShaderOverride;
  extras?: PhotoEntry['extras'];
}

const batch2Sources = new Map(batch2Research.buildings.filter(b => b.status === 'photo-found')
  .map(b => [b.osmIds[0].osmId, b]));
const batch2 = batch2Models as unknown as Batch2Model[];

export function photoIndex(world: World, matches: LandmarkMatch[]) {
  const byBuilding = new Map<number, PhotoEntry>(); // building idx -> entry (kit and shader)
  const kit = new Map<number, PhotoEntry>();
  const shader = new Map<number, ShaderOverride>(); // OSM building id -> shader override
  const photoOnly = new Set<number>(); // kit buildings without a landmark record
  const byLandmark = new Map<string, PhotoEntry>();
  const landmarkBuildings = new Set(matches.map((m) => m.building?.idx).filter((i): i is number => i != null));
  const byWay = new Map<number, Building>(); for (const b of world.buildings) if (b.osm === 'way') byWay.set(b.id, b);
  const byRelation = new Map(world.buildings.filter(b => b.osm === 'relation').map(b => [b.id, b]));
  for (const e of PHOTO_ENTRIES) {
    if (!e.photos.length) continue;
    if (e.landmarkId) byLandmark.set(e.landmarkId, e);
    const targets = new Map<number, Building>();
    for (const m of matches) if (e.landmarkId && m.landmark.id === e.landmarkId && m.building && m.primary) targets.set(m.building.idx, m.building);
    for (const w of [e.osmWay, ...(e.osmWays ?? [])]) { const b = w != null ? byWay.get(w) : undefined; if (b) targets.set(b.idx, b); }
    if (e.osmRelation != null) {
      const b = byRelation.get(e.osmRelation);
      if (b) targets.set(b.idx, b);
    }
    for (const [idx, b] of targets) {
      byBuilding.set(idx, e);
      if (e.kind === 'kit') { if (!b.hidden) { kit.set(idx, e); if (!landmarkBuildings.has(idx)) photoOnly.add(idx); } }
      else if (e.kind === 'shader' && e.shader) shader.set(b.id, e.shader);
    }
    // parts of a hidden outline share its photo entry
    if (e.kind === 'shader') for (const b of world.buildings) if (b.parent != null && byWay.get(b.parent) && targets.has(byWay.get(b.parent)!.idx)) { shader.set(b.id, e.shader!); byBuilding.set(b.idx, e); }
  }
  // Batch 2 declares its render parts explicitly. A shared photo does not imply
  // that an annex has the same fenestration or the main building's portico.
  for (const spec of batch2) {
    const b = (spec.osmType === 'relation' ? byRelation : byWay).get(spec.osmId);
    const source = batch2Sources.get(spec.source ?? spec.osmId);
    if (!b || !source?.photos.length) continue;
    const previous = byBuilding.get(b.idx);
    const entry: PhotoEntry = {
      id: previous?.id ?? `batch2-${spec.osmType ?? 'way'}-${spec.osmId}`,
      kind: spec.kind ?? 'shader',
      name: spec.name ?? source.name ?? b.name,
      batch: 2,
      photos: source.photos,
      confidence: source.confidence as PhotoEntry['confidence'],
      seen: [source.features?.distinctive].filter((value): value is string => !!value),
      estimated: ['Dimensions and colors', 'Elevations or details outside the reference view'],
      changed: 'Batch 2 exterior modeled from the credited references.',
      params: spec.kind === 'kit' ? { ...previous?.params, ...spec.params } : undefined,
      shader: spec.shader,
      extras: spec.extras,
    };
    byBuilding.set(b.idx, entry);
    if (previous?.landmarkId) byLandmark.set(previous.landmarkId, entry);
    if (entry.kind === 'kit') {
      kit.set(b.idx, entry);
      if (!landmarkBuildings.has(b.idx)) photoOnly.add(b.idx);
    } else {
      kit.delete(b.idx);
      photoOnly.delete(b.idx);
    }
    if (entry.shader) shader.set(b.id, entry.shader);
  }
  return { byBuilding, kit, shader, photoOnly, byLandmark };
}
export type PhotoIndex = ReturnType<typeof photoIndex>;
