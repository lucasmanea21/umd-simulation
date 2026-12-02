// Step 2: build data/world/world.json.gz + meta.json deterministically from pipeline/cache/.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { ROOT, BBOX, NORTH_BBOX, CACHE, ORIGIN, OUT, OVERPASS, log, project, unproject, crossingNodeRecords } from './lib.mjs';
import { area, area2, assembleRings, centroid, pip } from './geom.mjs';
import { MARGIN, footprintCenter, majorityOnCampus, polygonMask, selectCampus } from './campus.mjs';
import { readTiff } from './tiff.mjs';

const rd = (n) => JSON.parse(readFileSync(join(CACHE, 'osm', n + '.json'), 'utf8'));
const dm = (v) => Math.round(v * 10);
const r1 = (v) => Math.round(v * 10) / 10;
const OVERRIDES = JSON.parse(readFileSync(join(ROOT, 'pipeline/overrides.json'), 'utf8'));
const boundarySource = rd('campus-boundary');
const { campus, buffered, info } = selectCampus(boundarySource);
const campusMask = polygonMask(campus);
const bufferMask = polygonMask(buffered);
const [bx0, bz0, bx1, bz1] = bufferMask.bounds;
const inCampusBuffer = (p) => bufferMask.contains(p);
const P = (g) => project(g.lon, g.lat);
const clipLine = (points) => bufferMask.clipLine(points).filter(seg => encLine(seg).length >= 4);
const clean = (r) => {
  const out = [];
  for (const p of r) {
    const q = p.map(r1);
    const previous = out.at(-1);
    if (!previous || previous[0] !== q[0] || previous[1] !== q[1]) out.push(q);
  }
  if (out.length > 1 && out[0][0] === out.at(-1)[0] && out[0][1] === out.at(-1)[1]) out.pop();
  return out;
};

// ---------- geometry extraction ----------
/** Polygons [{outer, holes}] in local metres from an Overpass way/relation element (out geom). */
function polysOf(el) {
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
const encRing = (r) => {
  const out = [];
  let px = 0, pz = 0;
  for (const p of r) {
    const x = dm(p[0]), z = dm(p[1]);
    if (!out.length || x !== px || z !== pz) out.push(x - px, z - pz);
    px = x; pz = z;
  }
  return out;
};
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
    const underground = t.location === 'underground' || t.location === 'underwater' || (num(t.layer) != null && num(t.layer) < 0);
    const polys = polysOf(el).map(normalise);
    if (!polys.length) continue;
    const c = footprintCenter(polys);
    if (campusMask.distance(c) > MARGIN || !majorityOnCampus(polys, campusMask)) continue;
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
      hidden: underground || undefined, underground: underground || undefined,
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
  for (const o of OVERRIDES.hideBuildings ?? []) {
    const b = raw.find((x) => x.id === o.osmId && (o.osmType == null || x.osm === o.osmType));
    if (b) b.hidden = true;
  }
  return raw;
}


// ---------- building sanity pass (generic) ----------
// 1. Duplicate outlines: two footprints that are the same shape (way + multipolygon relation, or two parts at the same level) were both extruded,
//    which doubled the mass and z-fought the roof. The less informative one is hidden (`dupOf`).
// 2. Implausible heights: campus buildings are <= ~45 m. An explicit `height` above that which does not belong to a known landmark is clamped to
//    the levels-based or footprint-based default and recorded (heightClamp: {from, reason}). Heights with a levels tag up to 20 levels are trusted.
const MAX_PLAUSIBLE_M = 45, MAX_TRUSTED_LEVELS = 20;
const rank = (b) => (b.name ? 4 : 0) + (b.heightSource === 'osm:height' ? 2 : b.heightSource === 'osm:levels' ? 1.5 : 0) + (b.osm === 'way' ? 0.5 : 0);
function sanitiseBuildings(raw, landmarkWays) {
  const changes = [];
  const cell = new Map(), key = (c) => Math.floor(c[0] / 20) + ',' + Math.floor(c[1] / 20);
  for (const b of raw) { const k = key(b.c); (cell.get(k) ?? cell.set(k, []).get(k)).push(b); }
  for (const a of raw) {
    if (a.hidden) continue;
    const [cx, cz] = [Math.floor(a.c[0] / 20), Math.floor(a.c[1] / 20)];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const b of cell.get(`${cx + i},${cz + j}`) ?? []) {
      if (b === a || b.hidden || a.hidden || !!a.part !== !!b.part || (a.minHeight ?? 0) !== (b.minHeight ?? 0)) continue;
      if (raw.indexOf(b) < raw.indexOf(a)) continue; // handle each pair once
      const r = Math.min(a.area, b.area) / Math.max(a.area, b.area);
      if (r < 0.85 || Math.hypot(a.c[0] - b.c[0], a.c[1] - b.c[1]) > 3) continue;
      const ra = a.polys[0].outer, rb = b.polys[0].outer;
      const near = (p, ring) => nearestEdge(p, [ring]).d < 1.0;
      if (!(ra.every((p) => near(p, rb)) && rb.every((p) => near(p, ra)))) continue;
      const [win, lose] = rank(a) >= rank(b) ? [a, b] : [b, a];
      lose.hidden = true; lose.dupOf = win.id;
      changes.push({ kind: 'duplicate-outline', id: lose.id, osm: lose.osm, name: lose.name ?? null, keptId: win.id, keptName: win.name ?? null, height: lose.height, reason: `same footprint as ${win.osm} ${win.id} (${Math.round(r * 100)}% area match); hidden so it is not drawn twice` });
    }
  }
  for (const b of raw) {
    if (b.hidden || b.heightSource === 'inferred:default' || b.height <= MAX_PLAUSIBLE_M) continue;
    if (landmarkWays.has(b.id)) continue;
    if (b.levels && b.levels <= MAX_TRUSTED_LEVELS && b.heightSource === 'osm:levels') continue;
    const from = b.height; let to, why;
    if (b.levels && b.levels > 0 && b.levels <= MAX_TRUSTED_LEVELS) { to = r1(b.levels * LEVEL_M + (b.roofLevels ? b.roofLevels * ROOF_LEVEL_M : 0)); why = `height tag ${from} m > ${MAX_PLAUSIBLE_M} m; used building:levels=${b.levels}`; }
    else { const [d, note] = defaultHeight(b.type, b.area, { name: b.name }); to = d; why = `height tag ${from} m > ${MAX_PLAUSIBLE_M} m and no levels/landmark; used footprint default (${note})`; }
    b.heightClamp = { from, reason: why }; b.height = to; b.heightSource = 'inferred:clamped';
    changes.push({ kind: 'height-clamp', id: b.id, osm: b.osm, name: b.name ?? null, from, to, reason: why });
  }
  return changes;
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
    if ((hw === 'residential' || hw === 'living_street') && !campusMask.clipLine(pts).length) continue;
    let w = num(t.width), ws = 'osm:width';
    if (w == null || w <= 0) {
      const lanes = num(t.lanes);
      if (lanes && HW_W[hw] > 3) { w = lanes * LANE_W + (hw === 'service' ? 0 : 1); ws = 'osm:lanes'; }
      else { w = HW_W[hw]; ws = 'default'; }
      if (t.sidewalk === 'both' || t.sidewalk === 'yes') {/* sidewalks are separate ways when mapped */}
    }
    for (const seg of clipLine(pts)) {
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
  if (t.place === 'square' || le === 'plaza' || am === 'plaza' || (t.highway === 'pedestrian' && t.area === 'yes')) return 'plaza';
  return null;
}

/** Decode a delta-encoded ring (decimetres) to [x,z] metre pairs. */
function decRing(flat) {
  const pts = [];
  let x = 0, z = 0;
  for (let i = 0; i < flat.length; i += 2) { x += flat[i]; z += flat[i + 1]; pts.push([x / 10, z / 10]); }
  return pts;
}

/** Append override plazas (e.g. the paved surface over an underground wing). Grass islands become holes. */
function applyAreaOverrides(areas, buildings) {
  for (const o of OVERRIDES.areas ?? []) {
    const src = buildings.find((b) => b.id === (o.fromHiddenBuilding ?? o.osmId));
    if (!src?.polys?.length) continue;
    const outer = src.polys[0].outer.map((p) => p.slice());
    const holes = [];
    for (const a of areas) {
      if (!(o.cutKinds ?? []).includes(a.kind) || !a.poly?.[0]) continue;
      const ring = decRing(a.poly[0]);
      if (ring.length < 3) continue;
      const c = centroid(ring);
      if (!(pip(c, outer) || ring.some((p) => pip(p, outer)))) continue;
      const h = ring.map((p) => p.slice());
      if (area2(h) > 0) h.reverse();
      holes.push(h);
    }
    const poly = encPoly(normalise({ outer, holes }));
    const rec = { id: o.id ?? src.id, kind: o.kind ?? 'plaza', name: o.name, poly };
    const i = areas.findIndex((a) => a.id === rec.id && a.kind === rec.kind);
    if (i >= 0) areas[i] = rec; else areas.push(rec);
  }
  return areas;
}

function buildAreas(...sets) {
  const out = []; const seen = new Set();
  for (const osm of sets) for (const el of osm.elements) {
    const t = el.tags ?? {};
    if (el.type === 'node' || (el.type === 'way' && (t.waterway || t.natural === 'tree_row' || t.building))) continue;
    if (t.highway || t.railway) continue;
    const kind = areaKind(t); if (!kind || kind === 'golf') continue;
    const k = el.type + el.id + kind; if (seen.has(k)) continue; seen.add(k);
    for (const p of polysOf(el).map(normalise)) {
      if (kind === 'parking' && !majorityOnCampus([p], campusMask)) continue;
      const ex = {};
      if (el.type === 'relation') ex.o = 'r';
      if (kind === 'pitch' || kind === 'court' || kind === 'track') { ex.lei = t.leisure; if (t.sport) ex.sport = t.sport; if (t.surface) ex.surface = t.surface; }
      if (kind === 'parking') { if (t.parking) ex.parking = t.parking; if (t.surface) ex.surface = t.surface; if (t.capacity) ex.cap = num(t.capacity) ?? undefined; if (t.access) ex.access = t.access; }
      for (const clipped of bufferMask.intersect([p])) {
        const c = { outer: clean(clipped.outer), holes: clipped.holes.map(clean).filter(h => h.length >= 3 && area(h) >= 0.5) };
        if (c.outer.length < 3 || area(c.outer) < 0.5) continue;
        out.push({ id: el.id, kind, name: t.name, ...ex, poly: encPoly(c), _a: area(c.outer) });
      }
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
    for (const seg of clipLine(lineOf(el))) out.push({ id: el.id, type: t.waterway, name: t.name, w: r1(w), pts: encLine(seg) });
  }
  return out;
}

// ---------- trees ----------
function buildTrees(osm) {
  const trees = [], rows = [];
  for (const el of osm.elements) {
    const t = el.tags ?? {};
    if (el.type === 'node' && t.natural === 'tree') {
      const p = project(el.lon, el.lat); if (!inCampusBuffer(p)) continue;
      const h = num(t.height);
      trees.push([dm(p[0]), dm(p[1]), t.leaf_type === 'needleleaved' ? 1 : 0, h ? Math.round(h) : 0]);
    } else if (el.type === 'way' && t.natural === 'tree_row') {
      for (const seg of clipLine(lineOf(el))) rows.push({ id: el.id, pts: encLine(seg) });
    }
  }
  trees.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return { trees: trees.flat(), rows, count: trees.length };
}


// ---------- slice 6: street furniture / campus detail ----------
const KEEP_TAGS = ['name', 'artwork_type', 'material', 'colour', 'capacity', 'bicycle_parking', 'covered', 'backrest', 'seats', 'height', 'access', 'subject', 'artist_name', 'flag:name', 'barrier', 'operator'];
function pointRecord(el) {
  const t = el.tags ?? {};
  let p;
  if (el.type === 'node') p = project(el.lon, el.lat);
  else if (el.geometry?.length) { const r = el.geometry.map(P); p = r.length >= 3 ? centroid(r) : r[Math.floor(r.length / 2)]; }
  if (!p || !inCampusBuffer(p)) return null;
  const tg = {};
  for (const k of KEEP_TAGS) if (t[k] != null && t[k] !== '') tg[k] = String(t[k]).slice(0, 60);
  const rec = [el.id, dm(p[0]), dm(p[1]), el.type === 'node' ? 0 : 1];
  if (Object.keys(tg).length) rec.push(tg);
  return rec;
}
function nearestEdge(pt, rings) {
  let best = null;
  for (const r of rings) for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1e-9;
    let u = ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dz) / l2; u = Math.max(0, Math.min(1, u));
    const qx = a[0] + u * dx, qz = a[1] + u * dz, d = Math.hypot(pt[0] - qx, pt[1] - qz);
    if (!best || d < best.d) best = { d, dx, dz, q: [qx, qz] };
  }
  return best;
}
const ENT_CODE = { main: 1, yes: 0, service: 2, emergency: 3, exit: 4, staircase: 5 };
function buildDetail(nodes, ways, bld) {
  const out = { lamps: [], benches: [], bins: [], bikeRacks: [], fountains: [], artworks: [], flagpoles: [], picnic: [], bollards: [], entrances: [], crossings: [], crossingNodes: [], lines: [] };
  const stats = { entrancesSeen: 0, entrancesOnBuildings: 0, crossingNodesSeen: 0 };
  // building rings for entrance snapping (all building outlines + parts, local metres)
  const rings = bld.filter((b) => !b.hidden).map((b) => ({ b, rs: b.polys.map((p) => p.outer), bb: (() => { let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const p of b.polys) for (const q of p.outer) { x0 = Math.min(x0, q[0]); z0 = Math.min(z0, q[1]); x1 = Math.max(x1, q[0]); z1 = Math.max(z1, q[1]); } return [x0 - 1.5, z0 - 1.5, x1 + 1.5, z1 + 1.5]; })() }));
  const crossNodes = [];
  for (const el of [...nodes.elements, ...ways.elements]) {
    const t = el.tags ?? {};
    const rec = () => pointRecord(el);
    if (t.highway === 'street_lamp') { const r = rec(); r && out.lamps.push(r); }
    else if (t.amenity === 'bench') { const r = rec(); r && out.benches.push(r); }
    else if (t.leisure === 'picnic_table') { const r = rec(); r && out.picnic.push(r); }
    else if (t.amenity === 'waste_basket') { const r = rec(); r && out.bins.push(r); }
    else if (t.amenity === 'bicycle_parking') { const r = rec(); r && out.bikeRacks.push(r); }
    else if (t.amenity === 'fountain' || t.amenity === 'drinking_water') { if (t.amenity === 'fountain') { const r = rec(); r && out.fountains.push(r); } }
    else if (t.tourism === 'artwork') { const r = rec(); r && out.artworks.push(r); }
    else if (t.man_made === 'flagpole') { const r = rec(); r && out.flagpoles.push(r); }
    else if (t.barrier === 'bollard' && el.type === 'node') { const r = rec(); r && out.bollards.push(r); }
    else if (t.entrance && el.type === 'node') {
      stats.entrancesSeen++;
      const p = project(el.lon, el.lat); if (!inCampusBuffer(p)) continue;
      let best = null;
      for (const q of rings) { if (p[0] < q.bb[0] || p[0] > q.bb[2] || p[1] < q.bb[1] || p[1] > q.bb[3]) continue; const e = nearestEdge(p, q.rs); if (e && (!best || e.d < best.e.d)) best = { e, q }; }
      if (!best || best.e.d > 1.2) continue;
      const { e, q } = best; const l = Math.hypot(e.dx, e.dz) || 1;
      let nx = e.dz / l, nz = -e.dx / l;
      if (q.rs.some((r) => pip([e.q[0] + nx * 0.6, e.q[1] + nz * 0.6], r))) { nx = -nx; nz = -nz; }
      stats.entrancesOnBuildings++;
      out.entrances.push([el.id, dm(e.q[0]), dm(e.q[1]), Math.round((Math.atan2(nz, nx) * 180) / Math.PI), ENT_CODE[t.entrance] ?? 0, q.b.id]);
    }
    else if (t.highway === 'crossing' && el.type === 'node') stats.crossingNodesSeen++; // records come from crossingNodeRecords() below
    else if (el.type === 'way' && (t.footway === 'crossing' || t.highway === 'crossing')) {
      const pts = lineOf(el); if (pts.length < 2) continue;
      for (const seg of clipLine(pts)) out.crossings.push({ id: el.id, c: t.crossing ?? undefined, mk: t['crossing:markings'] ?? undefined, pts: encLine(seg) });
    }
    else if (el.type === 'way' && t.barrier && ['fence', 'wall', 'hedge', 'retaining_wall'].includes(t.barrier)) {
      const pts = lineOf(el); const hh = num(t.height);
      for (const seg of clipLine(pts)) out.lines.push({ id: el.id, k: t.barrier, h: hh ? r1(hh) : undefined, m: t.material ?? t['fence_type'] ?? undefined, pts: encLine(seg) });
    }
  }
  out.crossingNodes = crossingNodeRecords(nodes.elements, inCampusBuffer);
  const byId = (a, b) => a[0] - b[0];
  for (const k of ['lamps', 'benches', 'bins', 'bikeRacks', 'fountains', 'artworks', 'flagpoles', 'picnic', 'bollards', 'entrances']) out[k].sort(byId);
  out.crossings.sort((a, b) => a.id - b.id); out.lines.sort((a, b) => a.id - b.id);
  return { out, stats };
}

// ---------- terrain ----------
const RES = 5;
const DRAPE_PAD = 16, FADE_WIDTH = 65;
const TERRAIN_PAD = DRAPE_PAD + FADE_WIDTH;
function buildTerrain() {
  const meta = JSON.parse(readFileSync(join(CACHE, 'dem', 'meta.json'), 'utf8'));
  const tiles = meta.tiles.map((t) => ({ ...t, ...readTiff(readFileSync(join(CACHE, 'dem', t.file))) }));
  const sample = (lon, lat) => {
    const t = tiles.find((q) => lon >= q.w && lon <= q.e && lat >= q.s && lat <= q.n);
    if (!t) throw new Error(`Missing DEM coverage at ${lat}, ${lon}`);
    const fx = ((lon - t.w) / (t.e - t.w)) * t.width - 0.5, fy = ((t.n - lat) / (t.n - t.s)) * t.height - 0.5;
    const x0 = Math.max(0, Math.min(t.width - 2, Math.floor(fx))), y0 = Math.max(0, Math.min(t.height - 2, Math.floor(fy)));
    const ax = Math.max(0, Math.min(1, fx - x0)), ay = Math.max(0, Math.min(1, fy - y0));
    const g = (x, y) => t.data[y * t.width + x];
    const v = [g(x0, y0), g(x0 + 1, y0), g(x0, y0 + 1), g(x0 + 1, y0 + 1)];
    if (v.some((q) => !(q > -1000 && q < 1000))) return NaN;
    return (v[0] * (1 - ax) + v[1] * ax) * (1 - ay) + (v[2] * (1 - ax) + v[3] * ax) * ay;
  };
  const x0 = Math.floor((bx0 - TERRAIN_PAD) / RES) * RES, z0 = Math.floor((bz0 - TERRAIN_PAD) / RES) * RES;
  const nx = Math.ceil((bx1 + TERRAIN_PAD - x0) / RES) + 1, nz = Math.ceil((bz1 + TERRAIN_PAD - z0) / RES) + 1;
  const [ol, oa] = [ORIGIN.lon, ORIGIN.lat];
  const originElev = sample(ol, oa);
  const raw = new Float64Array(nx * nz);
  let nan = 0, voids0 = 0;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + i * RES, z = z0 + j * RES;
    const distance = bufferMask.distance([x, z]);
    const t = Math.max(0, Math.min(1, (distance - DRAPE_PAD) / FADE_WIDTH));
    // Keep the DEM at feature grade, then smoothly blend to the level backdrop.
    raw[j * nx + i] = t === 1 ? originElev : originElev + (sample(...unproject(x, z)) - originElev) * (1 - t * t * (3 - 2 * t));
    if (Number.isNaN(raw[j * nx + i])) nan++;
  }
  voids0 = nan;
  // fill rare voids by neighbour average
  for (let pass = 0; pass < 20 && nan > 0; pass++) for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i; if (!Number.isNaN(raw[k])) continue;
    const nb = [i > 0 && raw[k - 1], i < nx - 1 && raw[k + 1], j > 0 && raw[k - nx], j < nz - 1 && raw[k + nx]].filter((v) => v !== false && !Number.isNaN(v));
    if (nb.length) { raw[k] = nb.reduce((a, b) => a + b, 0) / nb.length; nan--; }
  }
  // despike: a cell more than 2.5 m away from the median of its 8 neighbours is a DEM artefact (building/vehicle returns, tile-edge noise)
  let spikes = 0;
  {
    const src = Float64Array.from(raw);
    for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const nb = []; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) if (di || dj) nb.push(src[(j + dj) * nx + i + di]);
      nb.sort((a, b) => a - b); const med = (nb[3] + nb[4]) / 2;
      if (Math.abs(src[j * nx + i] - med) > 2.5) { raw[j * nx + i] = med; spikes++; }
    }
  }
  // clamp unrealistic slopes (> 45 degrees between neighbouring 5 m samples); real grade changes (retaining walls, embankments below that) stay.
  const MAX_SLOPE = 1.0; let clamped = 0;
  for (let pass = 0; pass < 40; pass++) {
    let moved = 0;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) for (const [di, dj] of [[1, 0], [0, 1]]) {
      if (i + di >= nx || j + dj >= nz) continue;
      const a = j * nx + i, b = (j + dj) * nx + i + di, d = raw[b] - raw[a], lim = MAX_SLOPE * RES;
      if (Math.abs(d) > lim) { const ex = (Math.abs(d) - lim) / 2 * Math.sign(d); raw[a] += ex; raw[b] -= ex; moved++; }
    }
    clamped = pass === 0 ? moved : clamped; if (!moved) break;
  }
  const q = Array.from(raw, (v) => Math.round((v - originElev) * 10)); // decimetres relative to origin
  const deltas = q.map((v, i) => (i === 0 ? v : v - q[i - 1]));
  let absMin = Infinity, absMax = -Infinity; for (const v of raw) { if (v < absMin) absMin = v; if (v > absMax) absMax = v; }
  return { res: RES, nx, nz, x0, z0, originElev: Math.round(originElev * 100) / 100, h: deltas, stats: { minElev: +absMin.toFixed(1), maxElev: +absMax.toFixed(1), voidsFilled: voids0, spikesRemoved: spikes, slopeEdgesClamped: clamped }, tiles: meta };
}

function originCheck(areasOsm) {
  const m = areasOsm.elements.find((e) => e.id === 27643847 && e.type === 'way');
  if (!m) return null;
  const r = m.geometry.map(P); const c = centroid(r);
  return { mckeldinMallPolygonCentroidLocalM: [r1(c[0]), r1(c[1])], mallAreaM2: Math.round(area(r)), note: 'origin kept at 38.98590,-76.94230; the OSM McKeldin Mall lawn centroid lies within ~10 m of it' };
}
// ---------- run ----------
export function build() {
  const osm = {};
  const fetched = { 'campus-boundary': boundarySource._fetched };
  for (const name of ['buildings', 'highways', 'parking', 'areas', 'water', 'waterways', 'trees', 'railways', 'landmarks', 'detailNodes', 'detailWays']) {
    const base = rd(name), north = rd('north-' + name);
    const elements = new Map(base.elements.map(el => [el.type + '/' + el.id, el]));
    for (const el of north.elements) {
      const key = el.type + '/' + el.id;
      if (!elements.has(key)) elements.set(key, el);
    }
    osm[name] = { elements: [...elements.values()] };
    fetched[name] = base._fetched;
    fetched['north-' + name] = north._fetched;
  }
  const b = buildBuildings(osm.buildings, osm.areas);
  const landmarkWays = new Set(JSON.parse(readFileSync(join(ROOT, 'data/landmarks/landmarks.json'), 'utf8')).filter((l) => l.heightM != null).flatMap((l) => (l.osmIds ?? []).map((i) => Number(String(i).split('/')[1]))));
  const buildingChanges = sanitiseBuildings(b, landmarkWays);
  const buildings = b.map((x) => {
    const o = {
      id: x.id, osm: x.osm, name: x.name, ref: x.ref, addr: x.addr, type: x.type, part: x.part, parent: x.parent, hidden: x.hidden || undefined,
      height: x.height, heightSource: x.heightSource, defaultNote: x.defaultNote, dupOf: x.dupOf, heightClamp: x.heightClamp, levels: x.levels, roofLevels: x.roofLevels, minHeight: x.minHeight,
      colour: x.colour, material: x.material, roof: x.roof, wikidata: x.wikidata, inherited: x.inherited,
      fp: x.polys.map(encPoly),
    };
    return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
  });
  const roads = buildHighways(osm.highways);
  const areas = applyAreaOverrides(buildAreas(osm.areas, osm.parking, osm.water), b);
  const waterways = buildWaterways(osm.waterways);
  const tr = buildTrees(osm.trees);
  const rails = [];
  for (const el of osm.railways.elements) { if (el.type !== 'way' || !['rail', 'light_rail', 'subway', 'tram'].includes(el.tags?.railway)) continue; if (el.tags.tunnel && el.tags.tunnel !== 'no') continue; for (const seg of clipLine(lineOf(el))) rails.push({ id: el.id, type: el.tags.railway, pts: encLine(seg) }); }
  const terrain = buildTerrain();
  const { out: detail, stats: detailStats } = buildDetail(osm.detailNodes, osm.detailWays, b);
  const [west, north] = unproject(bx0, bz0), [east, south] = unproject(bx1, bz1);
  const world = {
    version: 1, unit: 'decimetres (coordinates are integers; ring/line coordinates are delta-encoded in x,z pairs)',
    origin: ORIGIN, bbox: { south, west, north, east }, localRect: bufferMask.bounds.map(r1),
    campus: { marginM: MARGIN, site: campus.map(encPoly), buffered: buffered.map(encPoly) },
    terrain: { res: terrain.res, nx: terrain.nx, nz: terrain.nz, x0: terrain.x0, z0: terrain.z0, originElev: terrain.originElev, h: terrain.h },
    buildings, roads, areas, waterways, rails, treeRows: tr.rows, trees: tr.trees, detail,
  };
  const json = JSON.stringify(world);
  const gz = gzipSync(Buffer.from(json), { level: 9 });
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'world.json.gz'), gz);
  const demMeta = terrain.tiles;
  const roadsKm = roads.reduce((s, r) => { let l = 0; for (let i = 2; i < r.pts.length; i += 2) l += Math.hypot(r.pts[i], r.pts[i + 1]) / 10; return s + l / 1000; }, 0);
  const buildingTypes = new Map();
  for (const building of buildings) buildingTypes.set(building.type, (buildingTypes.get(building.type) ?? 0) + 1);
  const meta = {
    name: 'UMD College Park campus world', version: 1,
    bbox: world.bbox, origin: { ...ORIGIN, description: 'McKeldin Mall centre', frame: 'x east, z south, y up; metres; equirectangular about origin' },
    localRect: world.localRect,
    bboxNote: 'Bounds of the selected campus polygon plus 40 m. Roads, areas and detail are clipped to that polygon. Buildings retain their footprints when a majority lies on campus and the centroid is within 40 m.',
    sourceBboxes: [BBOX, NORTH_BBOX],
    originCheck: originCheck(osm.areas),
    campusRelation: { ...info, marginM: MARGIN },
    files: { 'world.json.gz': { bytes: gz.length, uncompressedBytes: json.length } },
    buildingChanges,
    counts: {
      buildings: buildings.length, buildingParts: buildings.filter((x) => x.part).length, hiddenOutlines: buildings.filter((x) => x.hidden).length,
      buildingsWithName: buildings.filter((x) => x.name).length, buildingsWithRef: buildings.filter((x) => x.ref).length,
      buildingTypes: Object.fromEntries([...buildingTypes].sort(([a], [b]) => a.localeCompare(b))),
      heightSources: Object.fromEntries(['osm:height', 'osm:levels', 'inferred:default'].map((s) => [s, buildings.filter((x) => x.heightSource === s).length])),
      roads: roads.length, roadsKm: +roadsKm.toFixed(2), areas: areas.length, waterways: waterways.length, rails: rails.length, trees: tr.count, treeRows: tr.rows.length,
      detail: { ...Object.fromEntries(Object.entries(detail).map(([k, v]) => [k, v.length])), ...detailStats, pitchAreas: areas.filter((a) => a.sport).length, parkingAreas: areas.filter((a) => a.kind === 'parking').length, parkingWithSurfaceTag: areas.filter((a) => a.kind === 'parking' && a.surface).length },
      terrainGrid: `${terrain.nx}x${terrain.nz} @ ${terrain.res} m`,
    },
    terrain: { source: 'USGS 3DEP ImageServer exportImage (float32 GeoTIFF, 128×100)', resolutionM: terrain.res, originElevationM_NAVD88: terrain.originElev, ...terrain.stats, endpoint: demMeta.endpoint, fetched: demMeta.fetched, drapePadM: DRAPE_PAD, fadeWidthM: FADE_WIDTH },
    osmFetched: fetched, overpassMirrors: OVERPASS,
    heights: { levelMetres: LEVEL_M, roofLevelMetres: ROOF_LEVEL_M, note: 'height tag > building:levels*3.5(+roof:levels*1.5) > inferred default by building type/footprint' },
    licences: { osm: 'ODbL 1.0 (c) OpenStreetMap contributors', terrain: 'USGS 3DEP, public domain (US Government)' },
  };
  writeFileSync(join(OUT, 'meta.json'), JSON.stringify(meta, null, 2) + '\n');
  log(`wrote world.json.gz ${(gz.length / 1024).toFixed(0)} KB (json ${(json.length / 1024).toFixed(0)} KB)`);
  return meta;
}
if (process.argv[1].endsWith('build.mjs')) build();
