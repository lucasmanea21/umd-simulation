// Step 2: build data/world/world.json.gz + meta.json deterministically from pipeline/cache/.
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { BBOX, CACHE, ORIGIN, OUT, OVERPASS, log, project } from './lib.mjs';
import { area, area2, assembleRings, centroid, clipLine, clipRing, pip } from './geom.mjs';
import { readTiff } from './tiff.mjs';

const rd = (n) => JSON.parse(readFileSync(join(CACHE, 'osm', n + '.json'), 'utf8'));
const dm = (v) => Math.round(v * 10);
const r1 = (v) => Math.round(v * 10) / 10;
const [bx0, bz0] = project(BBOX.west, BBOX.north);
const [bx1, bz1] = project(BBOX.east, BBOX.south);
const RECT = [bx0, bz0, bx1, bz1];
const inRect = (p) => p[0] >= bx0 && p[0] <= bx1 && p[1] >= bz0 && p[1] <= bz1;
const P = (g) => project(g.lon, g.lat);

// ---------- geometry extraction ----------
/** Polygons [{outer, holes}] in local metres from an Overpass way/relation element (out geom). */
function polysOf(el) {
  const clean = (r) => { const o = []; for (const p of r) { const q = [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]; const l = o[o.length - 1]; if (!l || l[0] !== q[0] || l[1] !== q[1]) o.push(q); } if (o.length > 1 && o[0][0] === o[o.length - 1][0] && o[0][1] === o[o.length - 1][1]) o.pop(); return o; };
  if (el.type === 'way') {
    if (!el.geometry || el.geometry.length < 4) return [];
    const r = clean(el.geometry.map(P));
    return r.length >= 3 && area(r) > 0.5 ? [{ outer: r, holes: [] }] : [];
  }
  if (el.type === 'relation') {
    const ms = (el.members ?? []).filter((m) => m.type === 'way' && m.geometry);
    const seg = (role) => ms.filter((m) => (role === 'inner' ? m.role === 'inner' : m.role !== 'inner')).map((m) => m.geometry.map((g) => [g.lon, g.lat]));
    const toLocal = (r) => clean(r.map((p) => project(p[0], p[1])));
    const outers = assembleRings(seg('outer')).map(toLocal).filter((r) => r.length >= 3 && area(r) > 0.5);
    const inners = assembleRings(seg('inner')).map(toLocal).filter((r) => r.length >= 3);
    const polys = outers.map((o) => ({ outer: o, holes: [] }));
    for (const h of inners) { const t = polys.find((p) => pip(h[0], p.outer)); if (t) t.holes.push(h); }
    return polys;
  }
  return [];
}
const lineOf = (el) => (el.geometry ?? []).map(P);
const isBlank = (r) => !r || r.length < 3;
function normalise(poly) { // outer CCW (positive area2 in x,z), holes CW
  if (area2(poly.outer) < 0) poly.outer.reverse();
  poly.holes.forEach((h) => { if (area2(h) > 0) h.reverse(); });
  return poly;
}
function clipPoly(poly) {
  const o = clipRing(poly.outer, RECT);
  if (o.length < 3 || area(o) < 0.5) return null;
  return { outer: o, holes: poly.holes.map((h) => clipRing(h, RECT)).filter((h) => h.length >= 3) };
}
const encRing = (r) => { const o = []; let px = 0, pz = 0; for (const p of r) { const x = dm(p[0]), z = dm(p[1]); o.push(x - px, z - pz); px = x; pz = z; } return o; };
const encPoly = (p) => [encRing(p.outer), ...p.holes.map(encRing)];
const encLine = encRing;

// ---------- tag helpers ----------
const num = (s) => { if (s == null) return null; const m = String(s).replace(',', '.').match(/^\s*(-?\d+(\.\d+)?)\s*(m|ft|'|feet)?/i); if (!m) return null; let v = parseFloat(m[1]); if (m[3] && /ft|'|feet/i.test(m[3])) v *= 0.3048; return v; };
const pick = (t, ...ks) => { for (const k of ks) if (t[k] != null && t[k] !== '') return t[k]; return undefined; };
const LEVEL_M = 3.5, ROOF_LEVEL_M = 1.5;
// default heights (m) by building type; stadium/arena scale with footprint
function defaultHeight(bt, a, t) {
  const lv = (n) => n * LEVEL_M;
  if (/chapel|church/i.test(t.name ?? '') && a > 300) return [14, 'chapel/church by name'];
  if (/xfinity|arena|fieldhouse|armory|stadium/i.test(t.name ?? '') && a > 3000) return [a > 15000 ? 26 : 14, 'arena/stadium by footprint'];
  switch (bt) {
    case 'house': case 'detached': case 'semidetached_house': case 'terrace': case 'bungalow': return [lv(2), 'house'];
    case 'garage': case 'garages': case 'carport': return [3, 'garage'];
    case 'shed': case 'hut': case 'cabin': case 'kiosk': case 'service': case 'roof': case 'gazebo': case 'pavilion': return [3, bt];
    case 'parking': return [lv(3), 'parking structure'];
    case 'stadium': return [a > 15000 ? 28 : a > 4000 ? 18 : 10, 'stadium'];
    case 'sports_hall': case 'sports_centre': case 'grandstand': return [a > 3000 ? 14 : 9, bt];
    case 'dormitory': case 'residential': case 'apartments': return [lv(4), bt];
    case 'church': case 'chapel': return [12, bt];
    case 'greenhouse': return [4, bt];
    case 'industrial': case 'warehouse': return [8, bt];
    case 'retail': case 'commercial': case 'supermarket': return [lv(2), bt];
    case 'hospital': return [lv(4), bt];
    case 'university': case 'college': case 'school': case 'civic': case 'public': case 'office': return [a > 6000 ? lv(4) : lv(3), bt === 'university' ? 'university building' : bt];
    default:
      if (a < 25) return [3, 'small building'];
      if (a > 6000) return [lv(4), 'large building'];
      return [lv(3), bt === 'yes' ? 'generic building' : bt];
  }
}
function heightsOf(t, polyArea, isPart) {
  const mh = num(pick(t, 'min_height')) ?? (num(t['building:min_level']) != null ? num(t['building:min_level']) * LEVEL_M : null);
  const h = num(t.height);
  const lv = num(t['building:levels']), rl = num(t['roof:levels']);
  let height, src, note;
  if (h != null && h > 0) { height = h; src = 'osm:height'; }
  else if (lv != null && lv > 0) { height = lv * LEVEL_M + (rl ? rl * ROOF_LEVEL_M : 0); src = 'osm:levels'; }
  else { const [d, why] = defaultHeight(t.building ?? t['building:part'], polyArea, t); height = d; src = 'inferred:default'; note = why; }
  return { height: r1(height), src, lv, rl, mh, note };
}
const addr = (t) => { const s = [pick(t, 'addr:housenumber'), pick(t, 'addr:street')].filter(Boolean).join(' '); const c = [s, pick(t, 'addr:city')].filter(Boolean).join(', '); return c || undefined; };

// ---------- buildings ----------
function buildBuildings(osm, stadiums) {
  const raw = [];
  for (const el of osm.elements) {
    const t = el.tags ?? {};
    const isPart = t['building:part'] != null && t.building == null;
    if (t.building == null && t['building:part'] == null) continue;
    if (t.building === 'no' || t['building:part'] === 'no') continue;
    if (t.disused || t.abandoned || t.construction === 'yes' && t.building === 'construction') {/* keep construction */}
    const polys = polysOf(el).map(normalise);
    if (!polys.length) continue;
    const c = centroid(polys[0].outer);
    if (!inRect(c)) continue;
    const a = polys.reduce((s, p) => s + area(p.outer) - p.holes.reduce((q, h) => q + area(h), 0), 0);
    const hh = heightsOf(t, a, isPart);
    const col = pick(t, 'building:colour', 'colour');
    const roof = {};
    if (t['roof:shape']) roof.shape = t['roof:shape'];
    if (t['roof:colour']) roof.colour = t['roof:colour'];
    if (t['roof:material']) roof.material = t['roof:material'];
    const rh = num(t['roof:height']); if (rh != null) roof.height = r1(rh);
    const ref = pick(t, 'ref', 'ref:umd', 'building:ref', 'old_ref', 'uom:ref');
    raw.push({
      id: el.id, osm: el.type, name: t.name ?? t['official_name'] ?? undefined, ref, addr: addr(t),
      type: t.building ?? t['building:part'], part: isPart || undefined,
      height: hh.height, heightSource: hh.src, levels: hh.lv ?? undefined, roofLevels: hh.rl ?? undefined, minHeight: hh.mh != null ? r1(hh.mh) : undefined,
      defaultNote: hh.note, colour: col, material: t['building:material'], roof: Object.keys(roof).length ? roof : undefined,
      operator: t.operator, wikidata: t.wikidata, polys, area: Math.round(a), c,
    });
  }
  // unnamed buildings inside a named leisure=stadium outline (e.g. SECU Stadium stands) inherit the stadium's name
  const stadia = (stadiums ?? []).elements.filter((e) => e.tags?.leisure === 'stadium' && e.tags.name).flatMap((e) => polysOf(e).map((p) => ({ name: e.tags.name, ring: p.outer })));
  for (const b of raw) if (!b.name) { const st = stadia.find((s) => pip(b.c, s.ring)); if (st) { b.name = st.name; b.inherited = ['name']; } }
  // parts: attach to containing building, inherit identity; flag parents whose area is mostly covered by parts
  const whole = raw.filter((b) => !b.part);
  const covered = new Map();
  for (const p of raw.filter((b) => b.part)) {
    const parent = whole.find((w) => w.polys.some((q) => pip(p.c, q.outer)));
    if (!parent) continue;
    p.parent = parent.id;
    covered.set(parent, (covered.get(parent) ?? 0) + p.area);
    for (const k of ['name', 'ref', 'addr']) if (!p[k] && parent[k]) { p[k] = parent[k]; (p.inherited ??= []).push(k); }
  }
  for (const [w, ca] of covered) if (ca / Math.max(w.area, 1) > 0.7) w.hidden = true; // outline replaced by its parts
  return raw;
}

// ---------- roads ----------
const HW_W = { motorway: 14, trunk: 12, primary: 11, secondary: 10, tertiary: 8.5, unclassified: 6.5, residential: 6.5, living_street: 5, service: 4.5, pedestrian: 5, footway: 2.4, path: 2, steps: 2.2, cycleway: 2.4, track: 3.5, bridleway: 2, road: 6 };
const LANE_W = 3.3;
function buildHighways(osm) {
  const out = [];
  for (const el of osm.elements) {
    const t = el.tags ?? {};
    const hw = t.highway;
    if (!hw || !HW_W[hw] || el.type !== 'way' || t.area === 'yes') continue;
    if (t.tunnel && t.tunnel !== 'no' && t.tunnel !== 'building_passage') continue;
    const pts = lineOf(el);
    let w = num(t.width), ws = 'osm:width';
    if (w == null || w <= 0) {
      const lanes = num(t.lanes);
      if (lanes && HW_W[hw] > 3) { w = lanes * LANE_W + (hw === 'service' ? 0 : 1); ws = 'osm:lanes'; }
      else { w = HW_W[hw]; ws = 'default'; }
      if (t.sidewalk === 'both' || t.sidewalk === 'yes') {/* sidewalks are separate ways when mapped */}
    }
    for (const seg of clipLine(pts, RECT)) {
      out.push({ id: el.id, hw, name: t.name, w: r1(w), ws, lanes: num(t.lanes) ?? undefined, surface: t.surface, bridge: t.bridge && t.bridge !== 'no' ? 1 : undefined, oneway: t.oneway === 'yes' ? 1 : undefined, pts: encLine(seg) });
    }
  }
  return out;
}

// ---------- areas ----------
function areaKind(t) {
  const lu = t.landuse, le = t.leisure, na = t.natural, am = t.amenity;
  if (am === 'parking' || am === 'parking_space') return 'parking';
  if (le === 'pitch') return t.sport === 'tennis' || t.sport === 'basketball' ? 'court' : 'pitch';
  if (le === 'track' || le === 'stadium') return 'track';
  if (le === 'playground') return 'playground';
  if (le === 'golf_course') return 'golf';
  if (le === 'park' || le === 'garden' || le === 'common' || le === 'nature_reserve' || le === 'recreation_ground') return 'park';
  if (le === 'swimming_pool') return 'pool';
  if (na === 'water' || lu === 'reservoir' || lu === 'basin') return 'water';
  if (na === 'wood' || lu === 'forest') return 'wood';
  if (na === 'scrub' || na === 'heath') return 'scrub';
  if (na === 'wetland') return 'wetland';
  if (na === 'grassland' || lu === 'grass' || lu === 'meadow' || lu === 'village_green' || lu === 'recreation_ground' || lu === 'cemetery' || am === 'grave_yard') return 'grass';
  if (lu === 'farmland' || lu === 'farmyard' || lu === 'orchard') return 'farm';
  if (lu === 'construction' || lu === 'brownfield') return 'bare';
  return null;
}
function buildAreas(...sets) {
  const out = []; const seen = new Set();
  for (const osm of sets) for (const el of osm.elements) {
    const t = el.tags ?? {};
    if (el.type === 'node' || (el.type === 'way' && (t.waterway || t.natural === 'tree_row' || t.building))) continue;
    if (t.highway || t.railway) continue;
    const kind = areaKind(t); if (!kind) continue;
    const k = el.type + el.id + kind; if (seen.has(k)) continue; seen.add(k);
    for (const p of polysOf(el)) {
      const c = clipPoly(normalise(p)); if (!c) continue;
      out.push({ id: el.id, kind, name: t.name, poly: encPoly(c), _a: area(c.outer) });
    }
  }
  out.sort((a, b) => b._a - a._a || a.id - b.id); // large first = painter's order
  out.forEach((o) => delete o._a);
  return out;
}

// ---------- water lines ----------
const WW_W = { river: 9, stream: 2.8, canal: 6, ditch: 1.5, drain: 1.5, brook: 2.5 };
function buildWaterways(osm) {
  const out = [];
  for (const el of osm.elements) {
    const t = el.tags ?? {};
    if (el.type !== 'way' || !t.waterway || !WW_W[t.waterway]) continue;
    if ((t.tunnel && t.tunnel !== 'no') || t.culvert === 'yes' || t.covered === 'yes') continue;
    const w = num(t.width) ?? WW_W[t.waterway];
    for (const seg of clipLine(lineOf(el), RECT)) out.push({ id: el.id, type: t.waterway, name: t.name, w: r1(w), pts: encLine(seg) });
  }
  return out;
}

// ---------- trees ----------
function buildTrees(osm) {
  const trees = [], rows = [];
  for (const el of osm.elements) {
    const t = el.tags ?? {};
    if (el.type === 'node' && t.natural === 'tree') {
      const p = project(el.lon, el.lat); if (!inRect(p)) continue;
      const h = num(t.height);
      trees.push([dm(p[0]), dm(p[1]), t.leaf_type === 'needleleaved' ? 1 : 0, h ? Math.round(h) : 0]);
    } else if (el.type === 'way' && t.natural === 'tree_row') {
      for (const seg of clipLine(lineOf(el), RECT)) rows.push({ id: el.id, pts: encLine(seg) });
    }
  }
  trees.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return { trees: trees.flat(), rows, count: trees.length };
}

// ---------- terrain ----------
const RES = 5;
function buildTerrain() {
  const meta = JSON.parse(readFileSync(join(CACHE, 'dem', 'meta.json'), 'utf8'));
  const tiles = meta.tiles.map((t) => ({ ...t, ...readTiff(readFileSync(join(CACHE, 'dem', t.file))) }));
  const sample = (lon, lat) => {
    const t = tiles.find((q) => lon >= q.w && lon <= q.e && lat >= q.s && lat <= q.n) ?? tiles[0];
    const fx = ((lon - t.w) / (t.e - t.w)) * t.width - 0.5, fy = ((t.n - lat) / (t.n - t.s)) * t.height - 0.5;
    const x0 = Math.max(0, Math.min(t.width - 2, Math.floor(fx))), y0 = Math.max(0, Math.min(t.height - 2, Math.floor(fy)));
    const ax = Math.max(0, Math.min(1, fx - x0)), ay = Math.max(0, Math.min(1, fy - y0));
    const g = (x, y) => t.data[y * t.width + x];
    const v = [g(x0, y0), g(x0 + 1, y0), g(x0, y0 + 1), g(x0 + 1, y0 + 1)];
    if (v.some((q) => !(q > -1000 && q < 1000))) return NaN;
    return (v[0] * (1 - ax) + v[1] * ax) * (1 - ay) + (v[2] * (1 - ax) + v[3] * ax) * ay;
  };
  const x0 = Math.floor(bx0 / RES) * RES, z0 = Math.floor(bz0 / RES) * RES;
  const nx = Math.ceil((bx1 - x0) / RES) + 1, nz = Math.ceil((bz1 - z0) / RES) + 1;
  const [ol, oa] = [ORIGIN.lon, ORIGIN.lat];
  const originElev = sample(ol, oa);
  const KX = (6378137 * Math.PI / 180) * Math.cos(oa * Math.PI / 180), KZ = (6378137 * Math.PI) / 180;
  const raw = new Float64Array(nx * nz);
  let nan = 0, voids0 = 0;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + i * RES, z = z0 + j * RES;
    raw[j * nx + i] = sample(ol + x / KX, oa - z / KZ);
    if (Number.isNaN(raw[j * nx + i])) nan++;
  }
  voids0 = nan;
  // fill rare voids by neighbour average
  for (let pass = 0; pass < 20 && nan > 0; pass++) for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i; if (!Number.isNaN(raw[k])) continue;
    const nb = [i > 0 && raw[k - 1], i < nx - 1 && raw[k + 1], j > 0 && raw[k - nx], j < nz - 1 && raw[k + nx]].filter((v) => v !== false && !Number.isNaN(v));
    if (nb.length) { raw[k] = nb.reduce((a, b) => a + b, 0) / nb.length; nan--; }
  }
  const q = Array.from(raw, (v) => Math.round((v - originElev) * 10)); // decimetres relative to origin
  const deltas = q.map((v, i) => (i === 0 ? v : v - q[i - 1]));
  let absMin = Infinity, absMax = -Infinity; for (const v of raw) { if (v < absMin) absMin = v; if (v > absMax) absMax = v; }
  return { res: RES, nx, nz, x0, z0, originElev: Math.round(originElev * 100) / 100, h: deltas, stats: { minElev: +absMin.toFixed(1), maxElev: +absMax.toFixed(1), voidsFilled: voids0 }, _q: q, sample, tiles: meta };
}

function originCheck(areasOsm) {
  const m = areasOsm.elements.find((e) => e.id === 27643847 && e.type === 'way');
  if (!m) return null;
  const r = m.geometry.map(P); const c = centroid(r);
  return { mckeldinMallPolygonCentroidLocalM: [r1(c[0]), r1(c[1])], mallAreaM2: Math.round(area(r)), note: 'origin kept at 38.98590,-76.94230; the OSM McKeldin Mall lawn centroid lies within ~10 m of it' };
}
// ---------- run ----------
export function build() {
  const osm = { buildings: rd('buildings'), highways: rd('highways'), parking: rd('parking'), areas: rd('areas'), water: rd('water'), waterways: rd('waterways'), trees: rd('trees'), railways: rd('railways'), campus: rd('campus'), landmarks: rd('landmarks') };
  const b = buildBuildings(osm.buildings, osm.areas);
  const buildings = b.map((x) => {
    const o = {
      id: x.id, osm: x.osm, name: x.name, ref: x.ref, addr: x.addr, type: x.type, part: x.part, parent: x.parent, hidden: x.hidden || undefined,
      height: x.height, heightSource: x.heightSource, defaultNote: x.defaultNote, levels: x.levels, roofLevels: x.roofLevels, minHeight: x.minHeight,
      colour: x.colour, material: x.material, roof: x.roof, wikidata: x.wikidata, inherited: x.inherited,
      fp: x.polys.map(encPoly),
    };
    return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
  });
  const roads = buildHighways(osm.highways);
  const areas = buildAreas(osm.areas, osm.parking, osm.water);
  const waterways = buildWaterways(osm.waterways);
  const tr = buildTrees(osm.trees);
  const rails = [];
  for (const el of osm.railways.elements) { if (el.type !== 'way' || !['rail', 'light_rail', 'subway', 'tram'].includes(el.tags?.railway)) continue; if (el.tags.tunnel && el.tags.tunnel !== 'no') continue; for (const seg of clipLine(lineOf(el), RECT)) rails.push({ id: el.id, type: el.tags.railway, pts: encLine(seg) }); }
  const terrain = buildTerrain();
  const world = {
    version: 1, unit: 'decimetres (coordinates are integers; ring/line coordinates are delta-encoded in x,z pairs)',
    origin: ORIGIN, bbox: BBOX, localRect: RECT.map((v) => Math.round(v * 10) / 10),
    terrain: { res: terrain.res, nx: terrain.nx, nz: terrain.nz, x0: terrain.x0, z0: terrain.z0, originElev: terrain.originElev, h: terrain.h },
    buildings, roads, areas, waterways, rails, treeRows: tr.rows, trees: tr.trees,
  };
  const json = JSON.stringify(world);
  const gz = gzipSync(Buffer.from(json), { level: 9 });
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'world.json.gz'), gz);
  const fetched = Object.fromEntries(Object.entries(osm).map(([k, v]) => [k, v._fetched]));
  const demMeta = terrain.tiles;
  const roadsKm = roads.reduce((s, r) => { let l = 0; for (let i = 2; i < r.pts.length; i += 2) l += Math.hypot(r.pts[i], r.pts[i + 1]) / 10; return s + l / 1000; }, 0);
  const meta = {
    name: 'UMD College Park campus world', version: 1,
    bbox: BBOX, origin: { ...ORIGIN, description: 'McKeldin Mall centre', frame: 'x east, z south, y up; metres; equirectangular about origin' },
    localRect: world.localRect,
    bboxNote: 'Requested bbox S38.9800 W-76.9560 N38.9975 E-76.9250 widened by ~0.0005-0.001 deg (55-110 m) so Adelphi Rd / Campus Dr / Route 1 / University Blvd edge roads and the Discovery District are fully covered. The OSM campus relation (14718558) spans 38.967-39.008 N, -76.966..-76.918 E (incl. South Campus, golf course); only the main campus is modelled.',
    originCheck: originCheck(osm.areas),
    campusRelation: { osmId: 14718558, name: 'University of Maryland, College Park' },
    files: { 'world.json.gz': { bytes: gz.length, uncompressedBytes: json.length } },
    counts: {
      buildings: buildings.length, buildingParts: buildings.filter((x) => x.part).length, hiddenOutlines: buildings.filter((x) => x.hidden).length,
      buildingsWithName: buildings.filter((x) => x.name).length, buildingsWithRef: buildings.filter((x) => x.ref).length,
      heightSources: Object.fromEntries(['osm:height', 'osm:levels', 'inferred:default'].map((s) => [s, buildings.filter((x) => x.heightSource === s).length])),
      roads: roads.length, roadsKm: +roadsKm.toFixed(2), areas: areas.length, waterways: waterways.length, rails: rails.length, trees: tr.count, treeRows: tr.rows.length,
      terrainGrid: `${terrain.nx}x${terrain.nz} @ ${terrain.res} m`,
    },
    terrain: { source: 'USGS 3DEP ImageServer exportImage (float32 GeoTIFF)', resolutionM: terrain.res, originElevationM_NAVD88: terrain.originElev, ...terrain.stats, endpoint: demMeta.endpoint, fetched: demMeta.fetched },
    osmFetched: fetched, overpassMirrors: OVERPASS,
    heights: { levelMetres: LEVEL_M, roofLevelMetres: ROOF_LEVEL_M, note: 'height tag > building:levels*3.5(+roof:levels*1.5) > inferred default by building type/footprint' },
    licences: { osm: 'ODbL 1.0 (c) OpenStreetMap contributors', terrain: 'USGS 3DEP, public domain (US Government)' },
  };
  writeFileSync(join(OUT, 'meta.json'), JSON.stringify(meta, null, 2) + '\n');
  log(`wrote world.json.gz ${(gz.length / 1024).toFixed(0)} KB (json ${(json.length / 1024).toFixed(0)} KB)`);
  return meta;
}
if (process.argv[1].endsWith('build.mjs')) build();
