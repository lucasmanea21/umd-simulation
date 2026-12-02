// Initial photo-work manifest derived from the cropped world. Run once to seed it.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodePolys, footprintCenter } from './campus.mjs';
import { area } from './geom.mjs';
import { OUT, ROOT, unproject } from './lib.mjs';
import { loadWorld } from './terrain-audit.mjs';

const landmarkIds = new Set(JSON.parse(readFileSync(join(ROOT, 'data/landmarks/landmarks.json'), 'utf8'))
  .flatMap(landmark => landmark.osmIds ?? []));
const key = b => b.osm + '/' + b.id;
// OSM place_number=251 maps to the Denton Area Dining Hall in UMD's directory.
const names = new Map([['way/23899291', '251 North']]);
const residenceHalls = /^(allegany|anne arundel|baltimore|bel air|calvert|cambridge|caroline|carroll|cecil|centreville|charles|chestertown|cumberland|denton|dorchester|easton|elkton|ellicott|frederick|garrett|hagerstown|harford|howard|johnson whittle|kent|la ?plata|montgomery|oakland|prince frederick|prince george'?s|pyon chen|queen anne'?s|somerset|st mary'?s|talbot|washington|wicomico|worchester|worcester) hall$/;
const firstPass = new Set(['landmark', 'academic', 'residence', 'athletic', 'dining']);

function categoryOf(b) {
  const name = (b.name ?? '').toLowerCase().replace(/[.-]/g, ' ');
  if (/fraternity house|sorority house|^fraternity row|^graham cracker/.test(name) ||
      /^\d+ Fraternity Row,/.test(b.addr ?? '')) return 'greek';
  if (/dining hall|^the diner$|^251 north$/.test(name)) return 'dining';
  if (/^stadium$|^sports_hall$|^grandstand$/.test(b.type) ||
      /stadium|coliseum|xfinity center|recreation center|athletic|field ?house|team ?house|ludwig field|field hockey and lacrosse/.test(name) &&
        !/maintenance|parking garage|ticket booth/.test(name) ||
      /^(jones hill house|reckord armory|tyser tower)$/.test(name)) return 'athletic';
  if (residenceHalls.test(name) || /^(dormitory|apartments|residential)$/.test(b.type) ||
      /^(south campus commons|leonardtown housing)/.test(name)) return 'residence';
  if (landmarkIds.has(key(b)) || /^(north gate|west gate|south gate|paint branch gate|turner hall visitor center|president residence|nyumburu cultural center)$/.test(name)) return 'landmark';
  if (/parking garage|university college garage/.test(name) || b.type === 'parking') return 'parking';
  if (/^(shed|garage|garages|carport|shelter|silo|roof|barn|service|industrial)$/.test(b.type) ||
      /cooling tower|utilities|energy plant|maintenance|service building|storage|substation|equipment|hvac|ticket booth|police department|shuttle|\bapiary\b/.test(name)) return 'service';
  if (/^(university|school|college|greenhouse)$/.test(b.type) ||
      /\b(library|research|instructional|engineering|sciences?|chemistry)\b| hall$|^(leafhouse|manufacturing building|center for young children)$/.test(name)) return 'academic';
  return 'other';
}

const world = loadWorld(join(OUT, 'world.json.gz'));
const buildings = new Set(world.buildings.filter(b => !b.part && !b.dupOf).map(b => b.id));
const entries = world.buildings.filter(b => !b.dupOf && !(b.part && buildings.has(b.parent))).map(record => {
  const b = { ...record, name: record.name ?? names.get(key(record)) };
  const polys = decodePolys(b.fp);
  const [x, z] = footprintCenter(polys);
  const [lon, lat] = unproject(x, z);
  const footprint = polys.reduce((sum, { outer, holes }) => sum + area(outer) - holes.reduce((sum, hole) => sum + area(hole), 0), 0);
  const category = categoryOf(b);
  const important = firstPass.has(category);
  const skip = !important && (footprint < 90 && !b.name || /^(shed|garage|carport|roof|shelter)$/.test(b.type) && footprint < 100);
  const prominence = footprint * Math.max(3, b.height) / (1 + Math.hypot(x, z) / 550);
  return {
    osmId: b.id, osmType: b.osm, name: b.name ?? null, type: b.type,
    position: { lat: +lat.toFixed(6), lon: +lon.toFixed(6) },
    category, priority: important ? 'high' : skip ? 'skip-or-simple' : 'standard',
    photoStatus: 'pending',
    group: landmarkIds.has(key(b)) ? 0 : important ? 1 : skip ? 3 : 2,
    prominence,
  };
});
entries.sort((a, b) => a.group - b.group || b.prominence - a.prominence || a.osmId - b.osmId || a.osmType.localeCompare(b.osmType));
const inventory = entries.map(({ group, prominence, ...entry }, index) => ({ rank: index + 1, ...entry }));
const dir = join(ROOT, 'data/buildings');
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'inventory.json'), JSON.stringify(inventory, null, 2) + '\n', { flag: 'wx' });
console.log(`Seeded ${inventory.length} campus inventory records`);
