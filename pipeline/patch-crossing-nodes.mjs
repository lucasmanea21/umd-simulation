// Adds detail.crossingNodes to the committed data/world/world.json.gz without rebuilding the whole world
// (a full `npm run pipeline` needs the DEM tiles and every Overpass query again). Fetches only highway=crossing
// nodes (cached under pipeline/cache/osm/crossingNodes.json), reuses the same record function as build.mjs.
//   node pipeline/patch-crossing-nodes.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { OUT, crossingNodeRecords, overpass } from './lib.mjs';
import { decodePolys, polygonMask } from './campus.mjs';

const file = join(OUT, 'world.json.gz');
const world = JSON.parse(gunzipSync(readFileSync(file)).toString('utf8'));
const { south, west, north, east } = world.bbox;
const mask = polygonMask(decodePolys(world.campus.buffered));
const osm = await overpass('campus-crossingNodes', `[out:json][timeout:30];node["highway"="crossing"](${south},${west},${north},${east});out;`);
const recs = crossingNodeRecords(osm.elements, mask.contains);
world.detail.crossingNodes = recs;
const json = JSON.stringify(world), gz = gzipSync(Buffer.from(json), { level: 9 });
writeFileSync(file, gz);
const metaFile = join(OUT, 'meta.json'), meta = JSON.parse(readFileSync(metaFile, 'utf8'));
meta.files['world.json.gz'] = { bytes: gz.length, uncompressedBytes: json.length };
meta.counts.detail.crossingNodes = recs.length; meta.counts.detail.crossingNodesSeen = osm.elements.length;
meta.osmFetched.crossingNodes = osm._fetched;
writeFileSync(metaFile, JSON.stringify(meta, null, 2) + '\n');
console.log(`crossing nodes: ${osm.elements.length} fetched, ${recs.length} inside the campus buffer; world.json.gz ${gz.length} bytes`);
