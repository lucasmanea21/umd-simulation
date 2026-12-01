// Step 1: download raw data (OSM via Overpass, terrain via USGS 3DEP) into pipeline/cache/. Reruns are offline.
import { existsSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BBOX, CACHE, ORIGIN, UA, log, overpass, sleep } from './lib.mjs';

const b = `${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east}`;
const hdr = '[out:json][timeout:180]';
const Q = {
  buildings: `(way["building"](${b});relation["building"](${b});way["building:part"](${b});relation["building:part"](${b}););out geom;`,
  highways: `(way["highway"](${b}););out geom;`,
  parking: `(way["amenity"="parking"](${b});relation["amenity"="parking"](${b});way["amenity"="parking_space"](${b}););out geom;`,
  areas: `(way["landuse"](${b});relation["landuse"](${b});way["leisure"](${b});relation["leisure"](${b});way["natural"~"^(wood|scrub|wetland|grassland|heath|sand|bare_rock)$"](${b});relation["natural"~"^(wood|scrub|wetland|grassland|heath)$"](${b});way["amenity"~"^(grave_yard|school|college|university)$"](${b}););out geom;`,
  water: `(way["natural"="water"](${b});relation["natural"="water"](${b});way["landuse"="reservoir"](${b}););out geom;`,
  waterways: `(way["waterway"](${b}););out geom;`,
  trees: `(node["natural"="tree"](${b});way["natural"="tree_row"](${b}););out geom;`,
  railways: `(way["railway"](${b}););out geom;`,
  campus: `(relation(14718558);way(24942028););out tags bb;`,
  landmarks: `(nwr["name"~"McKeldin|Main Administration|Stamp Student Union|Memorial Chapel|Xfinity|SECU Stadium|Testudo|Hornbake|Clarice"](${b}););out center tags;`,
};

for (const [name, body] of Object.entries(Q)) {
  await overpass(name, `${hdr};${body}`);
  await sleep(1000);
}

// ---- Terrain: USGS 3DEP ImageServer exportImage, float32 TIFF tiles in EPSG:4326 ----
// Native 1/3 arc-second (~10 m) or 1 m lidar-derived DEM is served through the same service; we request ~2.5 m
// pixels and resample in the build step.
const EP = 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage';
const PAD = 0.0005;
const W = BBOX.west - PAD, E = BBOX.east + PAD, S = BBOX.south - PAD, N = BBOX.north + PAD;
const TILES_X = 3, TILES_Y = 3;
const PX_LON = 0.0000355, PX_LAT = 0.0000255; // ~3 m
mkdirSync(join(CACHE, 'dem'), { recursive: true });
const meta = { endpoint: EP, tiles: [], bbox: { W, E, S, N }, pxLon: PX_LON, pxLat: PX_LAT };
for (let ty = 0; ty < TILES_Y; ty++) {
  for (let tx = 0; tx < TILES_X; tx++) {
    const w = W + ((E - W) * tx) / TILES_X, e = W + ((E - W) * (tx + 1)) / TILES_X;
    const s = S + ((N - S) * ty) / TILES_Y, n = S + ((N - S) * (ty + 1)) / TILES_Y;
    const wpx = Math.round((e - w) / PX_LON), hpx = Math.round((n - s) / PX_LAT);
    const file = join(CACHE, 'dem', `tile_${tx}_${ty}.tif`);
    const t = { file: `tile_${tx}_${ty}.tif`, w, e, s, n, wpx, hpx };
    meta.tiles.push(t);
    if (existsSync(file)) continue;
    const url = `${EP}?bbox=${w},${s},${e},${n}&bboxSR=4326&imageSR=4326&size=${wpx},${hpx}&format=tiff&pixelType=F32&noData=-9999&interpolation=RSP_BilinearInterpolation&f=image`;
    let ok = false;
    for (let a = 0; a < 5 && !ok; a++) {
      try {
        log(`dem tile ${tx},${ty} ${wpx}x${hpx} (try ${a + 1})`);
        const ac = new AbortController();
        const to = setTimeout(() => ac.abort(), 120000);
        const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: ac.signal });
        clearTimeout(to);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length < 1000 || buf.toString('latin1', 0, 2) !== 'II') throw new Error('not a tiff: ' + buf.toString('utf8', 0, 200));
        writeFileSync(file, buf);
        ok = true;
      } catch (err) { log('  failed:', err.cause?.code ?? err.message); await sleep(4000 * (a + 1)); }
    }
    if (!ok) throw new Error('dem tile failed');
  }
}
meta.fetched = new Date().toISOString();
const mf = join(CACHE, 'dem', 'meta.json');
if (!existsSync(mf)) writeFileSync(mf, JSON.stringify(meta, null, 1));
else { const old = JSON.parse(readFileSync(mf, 'utf8')); meta.fetched = old.fetched; writeFileSync(mf, JSON.stringify(meta, null, 1)); }
log('fetch done');
