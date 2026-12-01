import { pip } from '../geo';
import type { LandmarkMatch } from '../landmarks/match';
import type { Building } from '../world';

// Approximate core in world metres, from the existing campus map. Excludes the
// Route 1 frontage, Old Town, and the sports and research precincts to the west/east.
const CORE = [-580, -815, -360, -915, 115, -870, 500, -645, 518, -343,
  450, -155, 411, 140, 320, 485, -365, 470, -554, 305, -605, -145, -580, -430];

const PARKING = /\b(parking|garage|carport|garages)\b/;
const SERVICE = /\b(shed|hut|roof|service|barn|greenhouse|storage|maintenance|utilities|substation|cooling tower|hvac|ticket booth|gate ?house|kiosk)\b/;
const MODERN = /iribe|idea factory|physical sciences complex|biomolecular sciences|biosciences research|zupnik|james clark|kim engineering|pyon chen|johnson.whittle|yahentamitsi|prince frederick|south campus commons/;
const SPECIAL = /stadium|team ?house|recreation|coliseum|field ?house|sports |power plant|wind tunnel/;
const HOME = /^(house|detached|semidetached_house|terrace|bungalow)$/;
const RESIDENCE = /^(dormitory|residential|apartments)$/;
const CAMPUS_RESIDENCES = /^(hagerstown|elkton|ellicott|denton|oakland|la ?plata|cumberland|cambridge|centreville|chestertown|bel air|easton|anne arundel|carroll|wicomico|caroline|dorchester|st\. mary.s|queen anne.s|somerset|washington|baltimore|frederick|harford|prince george.s|cecil|kent|calvert|garrett|talbot|annapolis) hall$/;

export type Style = {
  preset: 'academic' | 'residence';
  provenance: 'assumed (heuristic)';
};

export function footprintArea(ring: number[]) {
  let area = 0;
  for (let i = 0; i < ring.length; i += 2) {
    const j = (i + 2) % ring.length;
    area += ring[i] * ring[j + 1] - ring[j] * ring[i + 1];
  }
  return Math.abs(area) / 2;
}

export function classifyStyle(b: Building & { start_date?: string }, landmark?: LandmarkMatch): Style | string {
  const name = b.name?.toLowerCase() ?? '';
  const label = `${b.type} ${name}`;
  if (b.hidden) return 'hidden outline';
  if (PARKING.test(label)) return 'parking';
  if (SERVICE.test(label)) return 'service or outbuilding';
  if (HOME.test(b.type)) return 'house';
  if (landmark) return 'landmark treatment';
  if (SPECIAL.test(label)) return 'special-use building';
  if (b.part || b.polys.length !== 1 || (b.minHeight ?? 0) > 0) return 'building part or complex geometry';
  const campusResidence = CAMPUS_RESIDENCES.test(name) || b.type === 'dormitory';
  const poly = b.polys[0];
  const ring = poly.outer;
  let x = 0, z = 0;
  for (let i = 0; i < ring.length; i += 2) {
    x += ring[i];
    z += ring[i + 1];
  }
  const vertices = ring.length / 2;
  if (!campusResidence && !pip(x / vertices, z / vertices, CORE)) return 'outside core';
  const year = Number(/^(\d{4})/.exec(b.start_date ?? '')?.[1]);
  const material = b.material?.toLowerCase();
  if (MODERN.test(name) || year >= 2000 || /^(glass|metal|steel|concrete)$/.test(material ?? '')) {
    return 'modern signal';
  }
  const area = footprintArea(ring) - poly.holes.reduce((total, hole) => total + footprintArea(hole), 0);
  if (area < 150 || area > 7800 || b.height < 6 || b.height > 36) return 'footprint or height';
  const pitched = /^(gabled|hipped|pyramidal)$/.test(b.roof?.shape ?? '');
  const brick = material === 'brick' || /^(red|brown|maroon|brick)$/.test(b.colour?.toLowerCase() ?? '');
  const residential = RESIDENCE.test(b.type);
  if (residential && !campusResidence && !(brick && pitched && b.ref)) return 'uncertain residential use';
  const academic = b.type === 'university' || b.type === 'college' || Boolean(b.ref);
  if (!campusResidence && !academic && !(name && (brick || pitched))) return 'insufficient campus signals';
  return { preset: campusResidence || residential ? 'residence' : 'academic', provenance: 'assumed (heuristic)' };
}
