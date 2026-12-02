// Step 3: validate data/world/world.json.gz and print a summary + landmark spot checks.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import { OUT } from './lib.mjs';
import { area, centroid } from './geom.mjs';
import { campusFailures } from './campus.mjs';
import { auditTerrain, auditFailures, heightfield } from './terrain-audit.mjs';

const world = JSON.parse(gunzipSync(readFileSync(join(OUT, 'world.json.gz'))).toString());
const meta = JSON.parse(readFileSync(join(OUT, 'meta.json'), 'utf8'));
const errors = [], warns = [];
const err = (m) => errors.push(m);
const [x0, z0, x1, z1] = world.localRect;
const TOL = 0.2;
const inside = (x, z, m = 0) => x >= x0 - TOL - m && x <= x1 + TOL + m && z >= z0 - TOL - m && z <= z1 + TOL + m;
const dec = (flat) => { const o = []; let x = 0, z = 0; for (let i = 0; i < flat.length; i += 2) { x += flat[i]; z += flat[i + 1]; o.push([x / 10, z / 10]); } return o; };
const finite = (a) => a.every((v) => Number.isFinite(v));

// terrain
const T = world.terrain;
if (T.h.length !== T.nx * T.nz) err('terrain size mismatch');
if (!finite(T.h)) err('terrain NaN');
let acc = 0; const H = T.h.map((d) => (acc += d) / 10);
let hmin = Infinity, hmax = -Infinity; for (const v of H) { if (v < hmin) hmin = v; if (v > hmax) hmax = v; }
const elevMin = hmin + T.originElev, elevMax = hmax + T.originElev;
if (T.originElev < 5 || T.originElev > 80) err(`origin elevation ${T.originElev} outside 5..80 m`);
if (elevMin < -5 || elevMax > 120) err(`terrain range ${elevMin}..${elevMax} implausible`);
// The plain ground outside the mesh shares the level of every perimeter sample.
const { at } = heightfield(world);
for (let i = 0; i < T.nx; i++) if (at(i, 0) || at(i, T.nz - 1)) err('terrain north/south edge is not level with the backdrop');
for (let j = 0; j < T.nz; j++) if (at(0, j) || at(T.nx - 1, j)) err('terrain east/west edge is not level with the backdrop');
errors.push(...campusFailures(world));

// buildings
let nb = 0, bad = 0;
const byName = new Map();
for (const b of world.buildings) {
  nb++;
  if (!(b.height > 0) || !Number.isFinite(b.height)) err(`building ${b.id} height ${b.height}`);
  if (!['osm:height', 'osm:levels', 'inferred:default', 'inferred:clamped'].includes(b.heightSource)) err(`building ${b.id} bad source`);
  if (!b.fp?.length) err(`building ${b.id} no footprint`);
  for (const poly of b.fp) for (const [k, ring] of poly.entries()) {
    const pts = dec(ring);
    if (pts.length < 3) { err(`building ${b.id} ring <3`); continue; }
    if (!finite(ring)) err(`building ${b.id} NaN`);
    if (k === 0 && area(pts) < 0.5) bad++;
    { let a2 = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a2 += p[0] * q[1] - q[0] * p[1]; } if (k === 0 ? a2 <= 0 : a2 >= 0) err(`building ${b.id} ring ${k} wrong winding`); }
    for (const [x, z] of pts) if (!inside(x, z, 80)) { err(`building ${b.id} vertex outside bbox`); break; }
  }
  if (b.name) { const c = centroid(dec(b.fp[0][0])); const e = byName.get(b.name) ?? []; e.push({ b, c, a: area(dec(b.fp[0][0])) }); byName.set(b.name, e); }
}
for (const r of world.roads) { const p = dec(r.pts); if (!finite(r.pts) || p.length < 2 || !(r.w > 0)) err(`road ${r.id} invalid`); if (p.some(([x, z]) => !inside(x, z))) err(`road ${r.id} outside bbox`); }
for (const a of world.areas) for (const ring of a.poly) { const p = dec(ring); if (p.length < 3 || !finite(ring)) err(`area ${a.id} invalid`); if (p.some(([x, z]) => !inside(x, z))) err(`area ${a.id} outside bbox`); }
for (let i = 0; i < world.trees.length; i += 4) if (!inside(world.trees[i] / 10, world.trees[i + 1] / 10)) err('tree outside bbox');

// detail (slice 6)
const D = world.detail;
if (!D) err('no detail section');
else {
  for (const k of ['lamps', 'benches', 'bins', 'bikeRacks', 'fountains', 'artworks', 'flagpoles', 'picnic', 'bollards', 'entrances']) for (const r of D[k]) { if (!finite(r.slice(0, 3)) || !inside(r[1] / 10, r[2] / 10)) err(`detail ${k} ${r[0]} invalid/outside`); }
  for (const k of ['crossings', 'lines']) for (const l of D[k]) { const p = dec(l.pts); if (!finite(l.pts) || p.length < 2 || p.some(([x, z]) => !inside(x, z))) err(`detail ${k} ${l.id} invalid/outside`); }
  for (const [k, min] of [['lamps', 100], ['benches', 100], ['bikeRacks', 100], ['entrances', 300], ['lines', 100], ['crossings', 100]]) if (D[k].length < min) err(`detail ${k} count ${D[k].length} < ${min}`);
}
// summary
const c = meta.counts;
console.log('--- validate ---');
console.log(`file: ${(meta.files['world.json.gz'].bytes / 1024).toFixed(0)} KB gz / ${(meta.files['world.json.gz'].uncompressedBytes / 1024).toFixed(0)} KB json`);
const { south, west, north, east } = world.bbox;
console.log(`crop bounds: S${south.toFixed(6)} W${west.toFixed(6)} N${north.toFixed(6)} E${east.toFixed(6)}   local rect x[${x0},${x1}] z[${z0},${z1}] m`);
console.log(`terrain: ${T.nx}x${T.nz} @ ${T.res} m, origin elev ${T.originElev} m, range ${elevMin.toFixed(1)}..${elevMax.toFixed(1)} m`);
console.log(`buildings: ${nb} (parts ${c.buildingParts}, hidden outlines ${c.hiddenOutlines}, named ${c.buildingsWithName}, ref ${c.buildingsWithRef}) heights ${JSON.stringify(c.heightSources)}`);
console.log(`roads: ${c.roads} segs, ${c.roadsKm} km; areas ${c.areas}; waterways ${c.waterways}; rails ${c.rails}; trees ${c.trees} + ${c.treeRows} rows`);
if (D) console.log('detail: ' + Object.entries(D).map(([k, v]) => `${k} ${v.length}`).join(', '));
const CHECK = [
  ['McKeldin Library', /mckeldin library/i, 12, 40], ['Main Administration', /administration building|main administration/i, 8, 35], ['Stamp Student Union', /stamp student union|adele h\. stamp/i, 8, 45],
  ['Memorial Chapel', /memorial chapel/i, 8, 40], ['Xfinity Center', /xfinity/i, 10, 40], ['SECU Stadium', /^secu stadium/i, 8, 60, true, 8, 60],
];
console.log('landmark spot checks (local metres from McKeldin Mall centre):');
for (const [label, re, hmin, hmax] of CHECK) {
  const hits = [...byName.entries()].filter(([n]) => re.test(n));
  if (!hits.length) { err(`${label}: NOT FOUND by name`); continue; }
  for (const [n, es] of hits) for (const { b, c: cc, a } of es.sort((p, q) => q.a - p.a).slice(0, 2)) {
    const ok = b.height >= hmin && b.height <= hmax;
    if (!ok && !es.some((q) => q.b.height >= hmin && q.b.height <= hmax)) warns.push(`${label} height ${b.height} outside plausible ${hmin}-${hmax}`);
    console.log(`  ${label}: "${n}" osm ${b.osm}/${b.id} at x=${cc[0].toFixed(0)} z=${cc[1].toFixed(0)} (${Math.hypot(...cc).toFixed(0)} m from origin), footprint ${a.toFixed(0)} m2, h=${b.height} m [${b.heightSource}]${b.ref ? ' ref=' + b.ref : ''}${ok ? '' : '  <-- implausible'}`);
  }
}
if (bad) warns.push(`${bad} footprints <0.5 m2`);
warns.forEach((w) => console.log('WARN', w));
{ // global terrain + draping audit (slopes, spikes, road/path grades); see pipeline/terrain-audit.mjs
  const t = auditTerrain(world); console.log('terrain audit:', JSON.stringify({ ...t, worstSegments: undefined }));
  for (const m of auditFailures(t)) err('terrain audit: ' + m);
}
if (errors.length) { console.log(`FAIL: ${errors.length} errors`); errors.slice(0, 20).forEach((e) => console.log('  ', e)); process.exit(1); }
console.log('validate: PASS');
