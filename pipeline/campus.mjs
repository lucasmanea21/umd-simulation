// The source relation includes independent properties across College Park.
import ClipperLib from 'clipper-lib';
import { area2, assembleRings, centroid, pip } from './geom.mjs';
import { CAMPUS_ID, project } from './lib.mjs';

const { Clipper, ClipperOffset, PolyTree, ClipType, PolyType, PolyFillType, JoinType, EndType } = ClipperLib;
const SCALE = 100; // centimetres for the integer geometry operations
export const MARGIN = 40;
const OUTERS = [[488114799], [1105865364, 1105865387], [1105865396]];
const INNERS = [[1105865373, 911584147]];
const BIOLOGY_PSYCHOLOGY = 23958000;

const path = (ring) => ring.map(([x, z]) => ({ X: Math.round(x * SCALE), Y: Math.round(z * SCALE) }));
const ring = (path) => path.map(({ X, Y }) => [X / SCALE, Y / SCALE]);
const paths = (polys) => polys.flatMap(({ outer, holes }) => [outer, ...holes].map(path));
const signedArea = ({ outer, holes }) => (area2(outer) + holes.reduce((sum, h) => sum + area2(h), 0)) / 2;
const totalArea = (polys) => polys.reduce((sum, poly) => sum + signedArea(poly), 0);
const posWinding = (r, positive) => (area2(r) > 0) === positive ? r : r.toReversed();
export const boundsOf = (rings) => rings.flat().reduce(([x0, z0, x1, z1], [x, z]) =>
  [Math.min(x0, x), Math.min(z0, z), Math.max(x1, x), Math.max(z1, z)], [Infinity, Infinity, -Infinity, -Infinity]);

function polygons(tree) {
  const out = [];
  function visit(node) {
    for (const child of node.Childs()) {
      if (!child.IsHole()) out.push({ outer: ring(child.Contour()), holes: child.Childs().map((hole) => ring(hole.Contour())) });
      visit(child);
    }
  }
  visit(tree);
  return out;
}

export function decodeRing(encoded) {
  let x = 0, z = 0;
  const result = [];
  for (let i = 0; i < encoded.length; i += 2) result.push([(x += encoded[i]) / 10, (z += encoded[i + 1]) / 10]);
  return result;
}
export const decodePolys = (polys) => polys.map(([outer, ...holes]) => ({ outer: decodeRing(outer), holes: holes.map(decodeRing) }));

export function footprintCenter(polys) {
  let x = 0, z = 0, sum = 0;
  for (const { outer, holes } of polys) for (const r of [outer, ...holes]) {
    const weight = area2(r);
    const [cx, cz] = centroid(r);
    x += cx * weight; z += cz * weight; sum += weight;
  }
  return sum > 0 ? [x / sum, z / sum] : centroid(polys[0].outer);
}

export function polygonMask(polys) {
  const clipPaths = paths(polys);
  const rings = polys.flatMap(({ outer, holes }) => [outer, ...holes]);
  const bounds = boundsOf(rings);
  const edges = rings.flatMap((r) => r.map(([x, z], i) => {
    const [nx, nz] = r[(i + 1) % r.length];
    return [x, z, nx - x, nz - z];
  })).filter(([, , dx, dz]) => dx || dz);
  const contains = ([x, z]) => x >= bounds[0] && x <= bounds[2] && z >= bounds[1] && z <= bounds[3]
    && polys.some(({ outer, holes }) => pip([x, z], outer) && !holes.some((h) => pip([x, z], h)));
  function distance(p) {
    if (contains(p)) return 0;
    let best = Infinity;
    for (const [x, z, dx, dz] of edges) {
      const px = p[0] - x, pz = p[1] - z;
      const t = Math.max(0, Math.min(1, (px * dx + pz * dz) / (dx * dx + dz * dz)));
      best = Math.min(best, (px - t * dx) ** 2 + (pz - t * dz) ** 2);
    }
    return Math.sqrt(best);
  }
  function intersect(subject) {
    const clipper = new Clipper();
    clipper.PreserveCollinear = true;
    clipper.AddPaths(paths(subject), PolyType.ptSubject, true);
    clipper.AddPaths(clipPaths, PolyType.ptClip, true);
    const tree = new PolyTree();
    clipper.Execute(ClipType.ctIntersection, tree, PolyFillType.pftNonZero, PolyFillType.pftNonZero);
    const clipped = polygons(tree);
    // Preserve the mapped point order when the clip leaves the polygon intact.
    return Math.abs(totalArea(clipped) - totalArea(subject)) < 0.0001 ? subject : clipped;
  }

  // Segment intersections preserve the source way direction and vertex order, even
  // when one way enters and exits several times or follows an edge of the mask.
  function clipLine(points) {
    const out = [];
    let current = null;
    for (let i = 1; i < points.length; i++) {
      const [x, z] = points[i - 1], [bx, bz] = points[i];
      const dx = bx - x, dz = bz - z;
      if (dx === 0 && dz === 0) continue;
      const x0 = Math.min(x, bx), x1 = Math.max(x, bx), z0 = Math.min(z, bz), z1 = Math.max(z, bz);
      if (x1 < bounds[0] || x0 > bounds[2] || z1 < bounds[1] || z0 > bounds[3]) {
        current = null;
        continue;
      }
      const cuts = [0, 1];
      for (const [ex, ez, edx, edz] of edges) {
        if (Math.max(ex, ex + edx) < x0 || Math.min(ex, ex + edx) > x1 ||
            Math.max(ez, ez + edz) < z0 || Math.min(ez, ez + edz) > z1) continue;
        const det = dx * edz - dz * edx;
        if (Math.abs(det) < 1e-9) continue;
        const t = ((ex - x) * edz - (ez - z) * edx) / det;
        const u = ((ex - x) * dz - (ez - z) * dx) / det;
        if (t > 0 && t < 1 && u >= 0 && u <= 1) cuts.push(t);
      }
      cuts.sort((a, b) => a - b);
      for (let k = 1; k < cuts.length; k++) {
        const a = cuts[k - 1], b = cuts[k];
        if (b - a < 1e-9) continue;
        const mid = (a + b) / 2;
        const p = [x + mid * dx, z + mid * dz];
        if (!contains(p) && distance(p) > 1e-6) { current = null; continue; }
        if (!current) { current = [a === 0 ? points[i - 1] : [x + a * dx, z + a * dz]]; out.push(current); }
        current.push(b === 1 ? points[i] : [x + b * dx, z + b * dz]);
      }
    }
    return out;
  }
  return { bounds, contains, distance, intersect, clipLine };
}

export const majorityOnCampus = (polys, campus) => totalArea(campus.intersect(polys)) > totalArea(polys) / 2;

export function campusFailures(world) {
  const { site, buffered, marginM } = world.campus ?? {};
  if (!site?.length || !buffered?.length || marginM !== MARGIN) return ['Missing or invalid 40 m campus crop'];
  const campus = polygonMask(decodePolys(site));
  const buffer = polygonMask(decodePolys(buffered));
  const errors = [];
  const tolerance = 0.2; // decimetre coordinate quantization and rounded offset arcs
  for (const b of world.buildings) {
    if (!b.fp?.[0]?.[0]?.length) continue; // footprint format is checked separately
    const footprint = decodePolys(b.fp);
    const distance = campus.distance(footprintCenter(footprint));
    if (distance > marginM + tolerance) errors.push(`building ${b.osm}/${b.id} centroid ${distance.toFixed(1)} m from campus`);
    if (!majorityOnCampus(footprint, campus)) errors.push(`building ${b.osm}/${b.id} has most of its footprint outside campus`);
  }
  const outside = (p) => buffer.distance(p) > tolerance;
  for (const [kind, lines] of Object.entries({
    roads: world.roads, waterways: world.waterways, rails: world.rails, treeRows: world.treeRows,
    crossings: world.detail?.crossings, detailLines: world.detail?.lines,
  })) for (const line of lines ?? []) {
    const points = decodeRing(line.pts);
    if (points.some(outside)) errors.push(`${kind} ${line.id} outside campus buffer`);
  }
  for (const a of world.areas) {
    if (a.poly.some(r => decodeRing(r).some(outside))) errors.push(`area ${a.id} outside campus buffer`);
  }
  for (let i = 0; i < world.trees.length; i += 4) {
    if (outside([world.trees[i] / 10, world.trees[i + 1] / 10])) errors.push('OSM tree outside campus buffer');
  }
  for (const [kind, records] of Object.entries(world.detail ?? {})) {
    if (kind === 'crossings' || kind === 'lines') continue;
    for (const [id, x, z] of records) {
      if (outside([x / 10, z / 10])) errors.push(`${kind} ${id} outside campus buffer`);
    }
  }
  return errors;
}

export function selectCampus(osm) {
  const relation = osm.elements.find((e) => e.type === 'relation' && e.id === CAMPUS_ID);
  if (relation?.tags?.amenity !== 'university') throw new Error('OSM university boundary is missing');
  const selected = (ids, role) => {
    const segments = ids.map(id => {
      const member = relation.members.find((m) => m.type === 'way' && m.role === role && m.ref === id);
      if (!member?.geometry?.length) throw new Error(`Campus ${role} way ${id} is missing geometry`);
      return member.geometry.map(({ lon, lat }) => [lon, lat]);
    });
    const [r, ...extra] = assembleRings(segments);
    if (!r || extra.length) throw new Error(`Could not assemble campus ${role} ring from ${ids.join(', ')}`);
    return posWinding(r.map(([lon, lat]) => project(lon, lat).map((v) => Math.round(v * SCALE) / SCALE)), role === 'outer');
  };
  const campus = OUTERS.map((ids) => ({ outer: selected(ids, 'outer'), holes: [] }));
  if (!pip([0, 0], campus[0].outer)) throw new Error('The selected main campus ring must contain McKeldin Mall');
  campus[0].holes = INNERS.map((ids) => selected(ids, 'inner'));
  // Inner way 23958000 is the actual UMD Biology-Psychology Building. Keep its
  // footprint on campus, while honoring the separate LDS Institute inholding.
  const offset = new ClipperOffset(2, 0.12 * SCALE);
  offset.AddPaths(paths(campus), JoinType.jtRound, EndType.etClosedPolygon);
  const tree = new PolyTree();
  offset.Execute(tree, MARGIN * SCALE);
  const buffered = polygons(tree);
  if (!buffered.length) throw new Error('Campus buffer has no geometry');
  const info = {
    osmId: CAMPUS_ID, name: relation.tags.name, osmTags: { amenity: relation.tags.amenity, type: relation.tags.type },
    endpoint: osm._endpoint, fetched: osm._fetched, osmTimestamp: osm.osm3s?.timestamp_osm_base,
    searchResults: osm.elements.map(({ type, id, tags }) => ({ type, id, name: tags?.name })),
    outerRings: OUTERS, innerRings: INNERS, omittedInnerWays: [BIOLOGY_PSYCHOLOGY],
    omittedOuterWays: relation.members.filter((m) => m.role === 'outer' && !OUTERS.flat().includes(m.ref)).map((m) => m.ref),
  };
  return { campus, buffered, info };
}
