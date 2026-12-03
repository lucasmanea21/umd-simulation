// Look up sourced building facts for the inspect card. Records come from
// data/buildings/facts.json (UMD Facilities inventory, landmark dataset, OSM, Wikidata).
import factsJson from '../../data/buildings/facts.json';
import type { Building } from '../world';

export interface BuildingSource {
  title: string;
  url: string;
  accessed: string;
  fields: string[];
}

export interface BuildingFact {
  osm: string;
  name: string;
  description?: string;
  yearBuilt?: number;
  yearRenovated?: number;
  houses?: string;
  function?: string;
  architect?: string;
  style?: string;
  umdBuildingNumber?: string;
  wikidata?: string;
  sources: BuildingSource[];
}

const records = (factsJson as { buildings: BuildingFact[] }).buildings;
const byOsm = new Map<string, BuildingFact>();
const byName = new Map<string, BuildingFact>();
for (const rec of records) {
  byOsm.set(rec.osm, rec);
  const k = rec.name.toLowerCase();
  if (!byName.has(k)) byName.set(k, rec);
}

/** Fact record for a footprint, its enclosing parent, or a same-name match. */
export function buildingFact(building: Building, parent?: Building | null): BuildingFact | undefined {
  return byOsm.get(`${building.osm}/${building.id}`)
    ?? (parent ? byOsm.get(`${parent.osm}/${parent.id}`) : undefined)
    ?? (building.name ? byName.get(building.name.toLowerCase()) : undefined);
}

export const factsAccessed = (factsJson as { accessed: string }).accessed;
export const factsCount = records.length;
export const factsNames = new Set(records.map((r) => r.name)).size;
