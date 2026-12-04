// Named places for the teleport list: one entry per named building group in the world
// (plus aliases and a display category). Display names prefer the landmark dataset, then
// data/buildings/facts.json, then the cleaned OSM name. Groups merge building parts,
// parent outlines, and same-name footprints so Iribe, CSIC, SECU Stadium and similar
// complexes appear once. Future named buildings in the world file show up automatically.
import { buildingFact } from '../buildings/facts';
import { LANDMARKS, normName } from '../landmarks/match';
import type { Building, Ring, World } from '../world';

export const PLACE_GROUPS = [
  'Academic',
  'Libraries',
  'Administration',
  'Student life',
  'Dining',
  'Residence',
  'Greek life',
  'Athletics & recreation',
  'Parking',
  'Campus',
  'Services',
] as const;
export type PlaceGroupName = (typeof PLACE_GROUPS)[number];

export interface NamedBuildingGroup {
  /** Stable teleport / ?at= id. Landmark ids are reused when a landmark matches the group. */
  id: string;
  name: string;
  aliases: string[];
  group: PlaceGroupName;
  kind: string;
  buildings: Building[];
  rings: Ring[];
  osmIds: number[];
}

const RESIDENCE_NAMES = new Set([
  'allegany hall', 'annapolis hall', 'anne arundel hall', 'anacostia', 'baltimore hall',
  'bel air hall', 'calvert hall', 'cambridge hall', 'caroline hall', 'carroll hall',
  'cecil hall', 'centreville hall', 'charles hall', 'chesapeake', 'chestertown hall',
  'chincoteague hall', 'cumberland hall', 'denton hall', 'discovery house', 'dorchester hall',
  'easton hall', 'elkton hall', 'ellicott hall', 'frederick hall', 'garrett hall',
  'hagerstown hall', 'harford hall', 'howard hall', 'johnson whittle hall', 'kent hall',
  'laplata hall', 'la plata hall', 'montgomery hall', 'oakland hall', 'prince frederick hall',
  'prince georges hall', "prince george's hall", 'pyon chen hall', "queen annes hall",
  "queen anne's hall", 'somerset hall', 'st marys hall', "st mary's hall", 'susquehanna hall',
  'talbot hall', 'washington hall', 'wicomico hall', 'worchester hall', 'worcester hall',
].map(normName));

/** Extra search aliases keyed by landmark / slug id. */
export const EXTRA_ALIASES: Record<string, string[]> = {
  'mckeldin-library': ['McKeldin', 'McKeldin Library', 'Theodore R. McKeldin Library'],
  'hornbake-library': ['Hornbake'],
  'stamp-student-union': ['Stamp', 'the Stamp', 'STAMP', 'Stamp Student Union'],
  'memorial-chapel': ['Chapel', 'the Chapel', 'Memorial Chapel'],
  'brendan-iribe-center': ['IRB', 'Iribe', 'Iribe Center'],
  'edward-st-john-learning-and-teaching-center': ['ESJ', 'ESJ LTC', 'Edward St. John', 'St. John', 'Edward St. John Learning and Teaching Center'],
  'kim-engineering-building': ['KEB', 'Kim', 'Kim Engineering', 'Jeong H. Kim Engineering Building', 'Jeong H Kim Engineering Building'],
  'a-james-clark-hall': ['Clark Hall', 'AJC', 'A. James Clark Hall'],
  'van-munching-hall': ['VMH', 'Van Munching', 'Smith School'],
  'clarice-smith-performing-arts-center': ['Clarice', 'CSPAC', 'The Clarice'],
  'xfinity-center': ['Xfinity', 'XFINITY Center', 'Comcast Center'],
  'secu-stadium': ['SECU', 'Byrd Stadium', 'Maryland Stadium', 'Capital One Field'],
  'cole-field-house': ['Cole', 'Cole Field House', 'Jones-Hill', 'Jones-Hill House'],
  'eppley-recreation-center': ['Eppley', 'ERC', 'the Rec', 'Eppley Rec', 'Geary F. Eppley Recreation Center'],
  'computer-science-instructional-center': ['CSIC'],
  'physical-sciences-complex': ['PSC'],
  'school-of-public-health': ['SPH', 'Public Health'],
  'reckord-armory': ['Armory', 'Reckord'],
  'a-v-williams-building': ['AVW', 'AV Williams', 'A.V. Williams'],
  'glenn-l-martin-hall': ['Martin Hall', 'GLM'],
  'john-s-toll-physics': ['Toll', 'Physics', 'Toll Physics'],
  'william-e-kirwan-hall': ['Kirwan', 'Kirwan Hall', 'Math Building'],
  'parren-mitchell-art-sociology-building': ['Art-Soc', 'Art-Sociology', 'ASY', 'Art Sociology'],
  'tawes-fine-arts-building': ['Tawes'],
  'e-a-fernandez-idea-factory': ['IDEA', 'IDEA Factory', 'Fernandez IDEA Factory'],
  'umd-health-center': ['Health Center', 'UHC', 'the Health Center'],
  'yahentamitsi-dining-hall': ['Yahentamitsi', 'Yahenta', 'YAH'],
  'the-diner': ['Diner', 'The Diner', 'Ellicott Diner'],
  'south-campus-dining-hall': ['South Campus Dining', 'SCDH'],
  'main-administration': ['Miller', 'Main Admin', 'Admin Building', 'Main Administration'],
  'mitchell-building': ['Mitchell', 'Mitchell Building', 'Clarence M. Mitchell, Jr. Building'],
  'mckeldin-mall': ['the Mall', 'McKeldin Mall'],
  'testudo-mckeldin': ['Testudo', 'the turtle'],
  'testudo-alumni-center': ['Testudo Alumni', 'Riggs Testudo'],
  'odk-fountain': ['ODK', 'ODK Fountain', 'the fountain'],
  'thurgood-marshall-hall': ['Marshall Hall', 'Public Policy'],
  'francis-scott-key-hall': ['Key Hall', 'FSK'],
  'millard-and-joseph-tydings-hall': ['Tydings', 'Tydings Hall'],
  'jimenez-hall': ['Jimenez', 'Jiménez Hall', 'JMZ'],
  'nyumburu-cultural-center': ['Nyumburu'],
  'samuel-riggs-iv-alumni-center': ['Riggs', 'Alumni Center', 'Riggs Alumni Center'],
  'robert-e-taylor-stadium': ['Taylor Stadium', 'Taylor'],
  'shipley-field-at-bob-turtle-smith-stadium': ['Shipley', 'Shipley Field', 'Bob Smith Stadium'],
  'jh-kehoe-track-ludwig-field': ['Ludwig', 'Ludwig Field', 'Kehoe Track'],
  'thomas-v-miller-jr-administration-building': ['Miller', 'Main Admin', 'Admin Building', 'Main Administration'],
  'clarence-m-mitchell-jr-building': ['Mitchell', 'Mitchell Building'],
  'geary-f-eppley-recreation-center': ['Eppley', 'ERC', 'the Rec', 'Eppley Rec'],
  'jeong-h-kim-engineering-building': ['KEB', 'Kim', 'Kim Engineering'],
  'worchester-hall': ['Worcester Hall', 'Worcester'],
  'architecture-building': ['Architecture', 'ARCH'],
  'chemistry-building': ['Chemistry', 'Chem'],
  'biology-psychology-building': ['Bio-Psych', 'BPS'],
  'marie-mount-hall': ['MMH', 'Marie Mount'],
  'h-j-patterson-hall': ['HJP', 'H.J. Patterson'],
  'j-m-patterson-building': ['JMP', 'J.M. Patterson'],
  'skinner-building': ['Skinner'],
  'lee-building': ['Lee'],
  'knight-hall': ['Journalism', 'Merrill'],
};

export function slugify(name: string): string {
  return normName(name).replace(/\s+/g, '-');
}

/** "Leonardtown Housing1" → "Leonardtown Housing 1"; trim messy OSM punctuation. */
export function cleanOsmName(name: string): string {
  return name
    .replace(/\s+/g, ' ')
    .replace(/(Housing)(\d+)/g, '$1 $2')
    .replace(/\bXFINITY\b/g, 'Xfinity')
    .trim();
}

function rootId(b: Building, byId: Map<number, Building>): number {
  let cur: Building | undefined = b;
  const seen = new Set<number>();
  while (cur?.parent != null && !seen.has(cur.id)) {
    seen.add(cur.id);
    const p = byId.get(cur.parent);
    if (!p) break;
    cur = p;
  }
  return cur.id;
}

function centroidOf(rings: Ring[]): { x: number; z: number; x0: number; z0: number; x1: number; z1: number } {
  let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
  for (const r of rings) for (let i = 0; i < r.length; i += 2) {
    x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]);
    z0 = Math.min(z0, r[i + 1]); z1 = Math.max(z1, r[i + 1]);
  }
  if (x0 > x1) return { x: 0, z: 0, x0: 0, z0: 0, x1: 0, z1: 0 };
  return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, x0, z0, x1, z1 };
}

export function inferGroup(name: string, type?: string, fn?: string, kind?: string): PlaceGroupName {
  const n = name.toLowerCase();
  const nn = normName(name);
  if (kind === 'landscape' || kind === 'sculpture' || kind === 'fountain') return 'Campus';
  if (/\blibrary\b/.test(n)) return 'Libraries';
  if (/\bdining\b|\bdiner\b|yahentamitsi/.test(n)) return 'Dining';
  if (/\bgarage\b|parking garage/.test(n)) return 'Parking';
  if (type === 'dormitory' || type === 'apartments' || RESIDENCE_NAMES.has(nn) || /\bcommons\b|\bhousing\b/.test(n)) return 'Residence';
  if (/fraternity|sorority/.test(n)) return 'Greek life';
  if (/preinkert/.test(n)) return 'Academic';
  if (/stadium|coliseum|xfinity|eppley|recreation center|field house|team house|teamhouse|track|ludwig|lacrosse|hockey|shipley|gossett|tyser|varsity sports|kehoe/.test(n)) {
    return 'Athletics & recreation';
  }
  if (/stamp|student union|nyumburu|health center|young children|community center/.test(n)) return 'Student life';
  if (/\bchapel\b|\bmall\b|fountain|testudo|\bgarden\b/.test(n)) return 'Campus';
  if (fn === 'Administrative' || /administration|visitor center|alumni|president/.test(n)) return 'Administration';
  if (fn === 'Library') return 'Libraries';
  if (fn?.startsWith('Academic')) return 'Academic';
  if (type === 'university' || type === 'school') return 'Academic';
  if (/police|shuttle|gate|utilities|utility|\bshed\b|\bbarn\b|greenhouse|cooling|substation|hvac|grounds|storage|service building|energy plant|animal|apiary|motorcycle|wind tunnel|leafhouse|wework|hotel|marriott|umgc|satellite central|heavy equipment|maintenance|paint branch|neutral buoyancy|building 011/.test(n)) {
    return 'Services';
  }
  if (fn === 'Auxiliary') return 'Student life';
  if (fn === 'Non Academic') return 'Services';
  return 'Services';
}

export function aliasesFor(id: string, names: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (s: string) => {
    const t = s.trim();
    if (!t) return;
    const k = t.toLowerCase();
    if (seen.has(k)) return;
    seen.add(k);
    out.push(t);
  };
  for (const n of names) add(n);
  const extra = EXTRA_ALIASES[id];
  if (extra) for (const a of extra) add(a);
  for (const n of names) {
    const sl = slugify(n);
    const more = EXTRA_ALIASES[sl];
    if (more) for (const a of more) add(a);
  }
  return out;
}

/**
 * One group per named building (parts and same-name footprints merged).
 * Unnamed footprints are omitted, except when they belong to a named parent.
 */
export function collectNamedBuildingGroups(world: World): NamedBuildingGroup[] {
  const byId = new Map<number, Building>();
  for (const b of world.buildings) byId.set(b.id, b);

  const parentRoot = new Map<number, number>();
  for (const b of world.buildings) parentRoot.set(b.id, rootId(b, byId));

  // Union-find over parent roots, then over shared normalized names.
  const parent = new Map<number, number>();
  const find = (x: number): number => {
    let r = parent.get(x) ?? x;
    while ((parent.get(r) ?? r) !== r) r = parent.get(r)!;
    parent.set(x, r);
    return r;
  };
  const union = (a: number, b: number) => {
    const ra = find(a), rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };
  for (const b of world.buildings) {
    parent.set(b.id, b.id);
    union(b.id, parentRoot.get(b.id)!);
  }
  const byNorm = new Map<string, number>();
  for (const b of world.buildings) {
    if (!b.name) continue;
    const k = normName(b.name);
    if (!k) continue;
    const prev = byNorm.get(k);
    if (prev != null) union(b.id, prev);
    else byNorm.set(k, b.id);
  }

  const buckets = new Map<number, Building[]>();
  for (const b of world.buildings) {
    const r = find(b.id);
    (buckets.get(r) ?? buckets.set(r, []).get(r)!).push(b);
  }

  const usedIds = new Set<string>();
  const groups: NamedBuildingGroup[] = [];
  for (const members of buckets.values()) {
    const named = members.filter((b) => b.name);
    if (!named.length) continue;
    const rings: Ring[] = [];
    const osmIds: number[] = [];
    for (const b of members) {
      osmIds.push(b.id);
      for (const p of b.polys) rings.push(p.outer);
    }
    if (!rings.length) continue;

    const osmNames = [...new Set(named.map((b) => b.name!).filter(Boolean))];
    let factName: string | undefined;
    let factFn: string | undefined;
    for (const b of members) {
      const fact = buildingFact(b, b.parent != null ? byId.get(b.parent) : undefined);
      if (fact) { factName = fact.name; factFn = fact.function; break; }
    }
    // Landmark match is applied later (needs Landmarks); seed id/name from facts/OSM.
    const baseName = factName ?? cleanOsmName(osmNames[0]);
    let id = slugify(baseName);
    if (usedIds.has(id)) {
      const { x, z } = centroidOf(rings);
      id = `${id}-${Math.round(x)}-${Math.round(z)}`;
    }
    usedIds.add(id);

    const type = named.find((b) => b.type && b.type !== 'yes')?.type ?? named[0].type;
    const group = inferGroup(baseName, type, factFn);
    const aliases = aliasesFor(id, [baseName, ...osmNames, ...osmNames.map(cleanOsmName)]);
    groups.push({ id, name: baseName, aliases, group, kind: 'building', buildings: members, rings, osmIds });
  }

  // Prefer landmark ids and official landmark names when a landmark claims any building.
  // (Applied in buildSpots once matches are available; ids here stay as slugs until then.)
  return groups.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
}

/** Bind landmark ids/names/aliases onto building groups that the landmark dataset already covers. */
export function applyLandmarkNames(groups: NamedBuildingGroup[], byBuildingIdx: Map<number, { landmark: { id: string; name: string; aliases: string[]; kind: string } }>): void {
  const taken = new Set(groups.map((g) => g.id));
  for (const g of groups) {
    const lm = g.buildings.map((b) => byBuildingIdx.get(b.idx)).find(Boolean)?.landmark;
    if (!lm) continue;
    taken.delete(g.id);
    g.id = lm.id;
    g.name = lm.name;
    g.kind = lm.kind;
    g.group = inferGroup(lm.name, g.buildings.find((b) => b.type && b.type !== 'yes')?.type, undefined, lm.kind);
    g.aliases = aliasesFor(lm.id, [lm.name, ...lm.aliases, ...g.aliases]);
    taken.add(g.id);
  }
  // Keep leftover slug collisions unique after landmark id swaps (rare).
  void taken;
}

export function groupOrder(name: string): number {
  const i = (PLACE_GROUPS as readonly string[]).indexOf(name);
  return i < 0 ? PLACE_GROUPS.length : i;
}

/** True if query matches a place name, id, alias or category. */
export function placeMatches(name: string, id: string, aliases: string[], group: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (name.toLowerCase().includes(q) || id.includes(q) || group.toLowerCase().includes(q)) return true;
  return aliases.some((a) => a.toLowerCase().includes(q));
}

/** Landmark records that are not buildings (the Mall, Testudo, fountains, fields). */
export function nonBuildingLandmarks() {
  return LANDMARKS.filter((l) => l.kind !== 'building' && l.kind !== 'venue');
}
