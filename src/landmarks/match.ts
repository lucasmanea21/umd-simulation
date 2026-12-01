// Match data/landmarks/landmarks.json records to world features: typed OSM id first, then wikidata, then normalized name/alias.
import landmarksJson from '../../data/landmarks/landmarks.json';
import type { Landmark } from '../kit/landmarkTypes';
import type { AreaFeat, Building, World } from '../world';

export const LANDMARKS = landmarksJson as unknown as Landmark[];
export type MatchMethod = 'osm-id' | 'wikidata' | 'name';
export interface LandmarkMatch {
  landmark: Landmark; method: MatchMethod;
  building?: Building; area?: AreaFeat; point?: { x: number; z: number };
  /** True for the first (primary) OSM object of the landmark; extra objects only get metadata. */
  primary: boolean;
  /** World OSM name that does not normalize to the landmark name/alias (kept visible in the panel). */
  nameMismatch?: string;
}

export const normName = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/\b(the|jr|sr)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const wdOf = (l: Landmark): string | null => {
  const any = l as unknown as { wikidata?: string };
  if (any.wikidata) return any.wikidata;
  for (const s of l.sources) { const m = /wikidata\.org\/(?:wiki|entity)\/(Q\d+)/.exec(s.url); if (m) return m[1]; }
  return null;
};

const EARTH = 6378137, ORIGIN_FALLBACK = { lat: 38.9859, lon: -76.9423 };
/** Same equirectangular projection as pipeline/lib.mjs (x east, z south). */
export function project(world: Pick<World, 'origin'>, lat: number, lon: number) {
  const o = world.origin ?? ORIGIN_FALLBACK, k = (EARTH * Math.PI) / 180;
  return { x: (lon - o.lon) * k * Math.cos((o.lat * Math.PI) / 180), z: -(lat - o.lat) * k };
}

export interface MatchResult {
  matches: LandmarkMatch[];
  byBuilding: Map<number, LandmarkMatch>;
  byArea: Map<number, LandmarkMatch>;
  unmatched: Landmark[];
  counts: { total: number; matchedLandmarks: number; osmId: number; wikidata: number; name: number; buildings: number; areas: number; points: number };
}

export function matchLandmarks(world: World, landmarks: Landmark[] = LANDMARKS): MatchResult {
  const matches: LandmarkMatch[] = [], byBuilding = new Map<number, LandmarkMatch>(), byArea = new Map<number, LandmarkMatch>();
  const matched = new Set<string>(), unmatched: Landmark[] = [];
  const bKey = new Map<string, Building>(); for (const b of world.buildings) bKey.set(`${b.osm}/${b.id}`, b);
  const aKey = new Map<number, AreaFeat>(); for (const a of world.areas) aKey.set(a.id, a);
  const names = (l: Landmark) => new Set([l.name, ...l.aliases].map(normName));
  const addBuilding = (m: LandmarkMatch) => {
    const b = m.building!;
    if (!byBuilding.has(b.idx)) { byBuilding.set(b.idx, m); matches.push(m); matched.add(m.landmark.id); }
    // a hidden outline is drawn through its parts: those carry the landmark too
    if (b.hidden) for (const p of world.buildings) if (p.parent === b.id && !p.hidden && !byBuilding.has(p.idx)) {
      const pm = { ...m, building: p }; byBuilding.set(p.idx, pm); matches.push(pm);
    }
  };
  const mism = (l: Landmark, b: Building) => (b.name && !names(l).has(normName(b.name)) ? b.name : undefined);

  // 1. typed OSM id
  for (const l of landmarks) l.osmIds.forEach((id, i) => {
    const b = bKey.get(id);
    if (b) return addBuilding({ landmark: l, method: 'osm-id', building: b, primary: i === 0, nameMismatch: mism(l, b) });
    const [type, num] = id.split('/');
    if (type === 'way' && aKey.has(+num)) { const a = aKey.get(+num)!, m: LandmarkMatch = { landmark: l, method: 'osm-id', area: a, primary: i === 0 }; if (!byArea.has(a.id)) { byArea.set(a.id, m); matches.push(m); matched.add(l.id); } }
  });
  // 2. wikidata (landmark records carry no wikidata today; supported when a record or source URL provides a Q-id)
  for (const l of landmarks) {
    if (matched.has(l.id)) continue;
    const q = wdOf(l); if (!q) continue;
    const b = world.buildings.find((x) => x.wikidata === q && !x.hidden && !byBuilding.has(x.idx));
    if (b) addBuilding({ landmark: l, method: 'wikidata', building: b, primary: true, nameMismatch: mism(l, b) });
  }
  // 3. normalized name / alias (buildings only; unambiguous: the largest named match wins, others stay generic)
  for (const l of landmarks) {
    if (matched.has(l.id) || l.kind === 'sculpture') continue;
    const n = names(l);
    const c = world.buildings.filter((x) => !x.hidden && x.name && !byBuilding.has(x.idx) && n.has(normName(x.name)));
    if (c.length) addBuilding({ landmark: l, method: 'name', building: c[0], primary: true });
  }
  // venues: also attach to the OSM buildings that carry the venue name (e.g. stands inheriting "SECU Stadium"); the `stadium`-type building is primary
  for (const l of landmarks) {
    if (l.kind !== 'venue') continue;
    const n = names(l);
    for (const x of world.buildings) if (!x.hidden && x.name && !byBuilding.has(x.idx) && n.has(normName(x.name))) addBuilding({ landmark: l, method: 'name', building: x, primary: x.type === 'stadium' });
  }
  // sculptures/points: place at the landmark's OSM node position (approxLatLon is that node's lat/lon)
  for (const l of landmarks) {
    const node = l.osmIds.find((i) => i.startsWith('node/'));
    if (node && l.approxLatLon) { matches.push({ landmark: l, method: 'osm-id', point: project(world, l.approxLatLon[0], l.approxLatLon[1]), primary: true }); matched.add(l.id); }
  }
  for (const l of landmarks) if (!matched.has(l.id)) unmatched.push(l);
  const count = (m: MatchMethod) => new Set(matches.filter((x) => x.method === m).map((x) => x.landmark.id)).size;
  return {
    matches, byBuilding, byArea, unmatched,
    counts: { total: landmarks.length, matchedLandmarks: matched.size, osmId: count('osm-id'), wikidata: count('wikidata'), name: count('name'), buildings: byBuilding.size, areas: byArea.size, points: matches.filter((m) => m.point).length },
  };
}

/** Override heights with researched landmark values; tags the source `landmark:<url>`. Estimates stay labelled. */
export function applyLandmarkHeights(res: MatchResult) {
  let n = 0;
  for (const m of res.matches) {
    const b = m.building, h = m.landmark.heightM;
    if (!b || !m.primary || h == null || !(h > 0)) continue;
    const src = m.landmark.sources.find((s) => s.fields.includes('heightM'));
    if (!src) continue; // unsourced value: keep the world's own height and label
    b.heightBeforeLandmark = { height: b.height, source: b.heightSource };
    b.height = h; b.heightSource = 'landmark:' + src.url; n++;
  }
  return n;
}
