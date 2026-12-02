// Step 1: download raw data (OSM via Overpass, terrain via USGS 3DEP) into pipeline/cache/. Reruns are offline.
import { existsSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BBOX, CACHE, UA, log, overpass, sleep, NORTH_BBOX, campusBoundaryQuery } from './lib.mjs';

const queries = ({ south, west, north, east }) => {
  const b = [south, west, north, east].join(',');
  return {
    buildings: `(way["building"](${b});relation["building"](${b});way["building:part"](${b});relation["building:part"](${b}););out geom;`,
    highways: `(way["highway"](${b}););out geom;`,
    parking: `(way["amenity"="parking"](${b});relation["amenity"="parking"](${b});way["amenity"="parking_space"](${b}););out geom;`,
    areas: `(way["landuse"](${b});relation["landuse"](${b});way["leisure"](${b});relation["leisure"](${b});way["natural"~"^(wood|scrub|wetland|grassland|heath|sand|bare_rock)$"](${b});relation["natural"~"^(wood|scrub|wetland|grassland|heath)$"](${b});way["amenity"~"^(grave_yard|school|college|university)$"](${b}););out geom;`,
    water: `(way["natural"="water"](${b});relation["natural"="water"](${b});way["landuse"="reservoir"](${b}););out geom;`,
    waterways: `(way["waterway"](${b}););out geom;`,
    trees: `(node["natural"="tree"](${b});way["natural"="tree_row"](${b}););out geom;`,
    railways: `(way["railway"](${b}););out geom;`,
    // slice 6: street furniture / campus detail (points + lines). Pitches/tracks/parking come with `out geom` + tags.
    detailNodes: `(node["highway"~"^(street_lamp|crossing)$"](${b});node["amenity"~"^(bench|waste_basket|bicycle_parking|fountain|drinking_water)$"](${b});node["tourism"="artwork"](${b});node["man_made"="flagpole"](${b});node["entrance"](${b});node["barrier"~"^(bollard|gate)$"](${b});node["leisure"="picnic_table"](${b}););out;`,
    detailWays: `(way["barrier"~"^(fence|wall|hedge|retaining_wall|guard_rail)$"](${b});way["leisure"~"^(pitch|track)$"](${b});way["amenity"~"^(bicycle_parking|fountain|bench)$"](${b});way["tourism"="artwork"](${b});way["highway"="crossing"](${b});way["footway"="crossing"](${b}););out geom;`,
    landmarks: `(nwr["name"~"McKeldin|Main Administration|Stamp Student Union|Memorial Chapel|Xfinity|SECU Stadium|Testudo|Hornbake|Clarice"](${b}););out center tags;`,
  };
};

if (!process.env.UMD_SKIP_OSM) {
  await overpass('campus-boundary', campusBoundaryQuery);
  for (const [prefix, bounds] of [['', BBOX], ['north-', NORTH_BBOX]]) {
    for (const [name, body] of Object.entries(queries(bounds))) {
      await overpass(prefix + name, `[out:json][timeout:30];${body}`);
      await sleep(1000);
    }
  }
}
if (process.argv.includes('--osm-only')) process.exit(0);

// ---- Terrain: USGS 3DEP ImageServer exportImage, float32 GeoTIFF tiles in EPSG:4326 ----
// The service picks the best available source (1 m lidar DEM where available, else 1/3 arc-second) and resamples to
// the requested pixel size (~4 m here; the build step resamples to the 5 m world grid). It is slow and rate-limited per
// request, so we use small 128x100 tiles, 3 in flight, with retries.
const EP = 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage';
const PAD = 0.0005;
const W = BBOX.west - PAD, E = BBOX.east + PAD, S = BBOX.south - PAD, N = BBOX.north + PAD;
const TS = 128, PX_LON = 0.0000461, PX_LAT = 0.0000360;
// The ImageServer silently grows/crops the requested bbox to the aspect ratio of `size`, which shifted every tile and left 7-14 m seams
// at tile borders. Rows are therefore chosen so that size has the same aspect ratio as the bbox (square pixels in degrees).
const TSY = Math.round((TS * PX_LAT) / PX_LON);
const TX = Math.ceil((E - W) / (TS * PX_LON)), TY = Math.ceil((N - S) / (TS * PX_LAT));
mkdirSync(join(CACHE, 'dem'), { recursive: true });
const meta = { endpoint: EP, tiles: [], bbox: { W, E, S, N }, pxLon: PX_LON, pxLat: PX_LAT, tileSize: TS, tileRows: TSY };
const jobs = [];
for (let ty = 0; ty < TY; ty++) for (let tx = 0; tx < TX; tx++) {
  const w = W + tx * TS * PX_LON, e = w + TS * PX_LON, s = S + ty * TS * PX_LAT, n = s + TS * PX_LAT;
  const t = { file: `tile_${tx}_${ty}.tif`, w, e, s, n };
  meta.tiles.push(t);
  const file = join(CACHE, 'dem', t.file);
  if (!existsSync(file)) jobs.push({ t, file });
}
async function getTile({ t, file }) {
  const url = `${EP}?bbox=${t.w},${t.s},${t.e},${t.n}&bboxSR=4326&imageSR=4326&size=${TS},${TSY}&format=tiff&pixelType=F32&interpolation=RSP_BilinearInterpolation&f=image`;
  for (let a = 0; a < 8; a++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 1000 || buf.toString('latin1', 0, 2) !== 'II') throw new Error('not a tiff');
      writeFileSync(file, buf); return;
    } catch (err) { log(`  dem ${t.file} try ${a + 1} failed: ${err.cause?.code ?? err.message}`); await sleep(3000 * (a + 1)); }
  }
  throw new Error('dem tile failed: ' + t.file);
}
log(`dem: ${meta.tiles.length} tiles, ${jobs.length} to fetch`);
let next = 0, done = 0;
await Promise.all([0, 1, 2].map(async () => { while (next < jobs.length) { const j = jobs[next++]; await getTile(j); if (++done % 5 === 0) log(`  dem ${done}/${jobs.length}`); } }));
const mf = join(CACHE, 'dem', 'meta.json');
meta.fetched = existsSync(mf) ? JSON.parse(readFileSync(mf, 'utf8')).fetched : new Date().toISOString();
writeFileSync(mf, JSON.stringify(meta, null, 1));
log('fetch done');
