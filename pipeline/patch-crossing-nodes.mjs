// Adds detail.crossingNodes to the committed data/world/world.json.gz without rebuilding the whole world
// (a full `npm run pipeline` needs the DEM tiles and every Overpass query again). Fetches only highway=crossing
// nodes (cached under pipeline/cache/osm/crossingNodes.json), reuses the same record function as build.mjs.
//   node pipeline/patch-crossing-nodes.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { BBOX, OUT, crossingNodeRecords, overpass } from './lib.mjs';

const b = `${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east}`;
const osm = await overpass('crossingNodes', `[out:json][timeout:60];(node["highway"="crossing"](${b}););out;`);
const file = join(OUT, 'world.json.gz');
const world = JSON.parse(gunzipSync(readFileSync(file)).toString('utf8'));
const [x0, z0, x1, z1] = world.localRect;
const recs = crossingNodeRecords(osm.elements, (p) => p[0] >= x0 && p[0] <= x1 && p[1] >= z0 && p[1] <= z1);
world.detail.crossingNodes = recs;
const json = JSON.stringify(world), gz = gzipSync(Buffer.from(json), { level: 9 });
writeFileSync(file, gz);
const metaFile = join(OUT, 'meta.json'), meta = JSON.parse(readFileSync(metaFile, 'utf8'));
meta.files['world.json.gz'] = { bytes: gz.length, uncompressedBytes: json.length };
meta.counts.detail.crossingNodes = recs.length; meta.counts.detail.crossingNodesSeen = osm.elements.length;
meta.osmFetched.crossingNodes = osm._fetched;
writeFileSync(metaFile, JSON.stringify(meta, null, 2) + '\n');
console.log(`crossing nodes: ${osm.elements.length} fetched, ${recs.length} inside the modelled rect; world.json.gz ${gz.length} bytes`);
