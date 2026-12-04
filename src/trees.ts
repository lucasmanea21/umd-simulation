// Trees with provenance. 'osm' = surveyed OSM natural=tree nodes; 'inferred' = placed along an OSM natural=tree_row way; 'procedural' = generated here
// (woods/forest/scrub at forest density with clearings, light sprinkling on lawns/parks/golf, roadside street trees). Procedural trees are NOT surveyed.
// Rendering: one InstancedMesh per species and LOD (6 x 2 = 12 draw calls at most); the instance buffers are refilled from per-tile lists only when the
// camera has moved/turned enough, with distance LOD (full crown near, 20-triangle crown beyond) and per-tile distance culling.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { World } from './world';
import { Heightfield } from './heightfield';
import { CollisionGrid } from './buildings';
import { mulberry32, pip } from './geo';
import { roadMask, waterMask } from './masks';
import { NearestLine } from './detail/layout';
import { fx } from './perf/fx';
import type { Spot } from './nav/spots';
import { distanceToChunkSquared, type Quality } from './perf/quality';

// Species. Each is one merged geometry (trunk + blobs), unit height 1 and crown radius ≈0.5, scaled per instance.
export const SPECIES = ['white oak', 'red maple', 'willow oak', 'southern magnolia', 'loblolly pine', 'weeping willow'] as const;
const CROWN = [0x597c46, 0x608352, 0x728a4b, 0x496a47, 0x4c7053, 0x73934d];
const FAR = { crown: [0.44, 0.40, 0.37, 0.38, 0.30, 0.40], tall: [0.72, 0.89, 1.04, 0.86, 1.42, 0.87] };

/** Deterministic vertex wobble so low-poly blobs read as foliage clumps (same offset for duplicated vertices). */
function wobble(g: THREE.BufferGeometry, amt: number, seed: number) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = Math.sin(x * 91.7 + y * 47.3 + z * 63.1 + seed) * 43758.5453, r = k - Math.floor(k);
    const f = 1 + (r - 0.5) * amt; p.setXYZ(i, x * f, y * (1 + (r - 0.5) * amt * 0.5), z * f);
  }
  return g;
}
function paint(g: THREE.BufferGeometry, hex: number, shade: [number, number], y0: number, y1: number, leafy = 0) {
  const ng = g.index ? g.toNonIndexed() : g; const c = new THREE.Color(hex), p = ng.attributes.position, n = p.count;
  const a = new Float32Array(n * 3);
  const leaves = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = Math.max(0, Math.min(1, (p.getY(i) - y0) / (y1 - y0))), k = shade[0] + (shade[1] - shade[0]) * t;
    let kr = k, kg = k, kb = k;
    if (leafy) {
      // Foliage clumps: every triangle gets its own brightness and a lush-to-sun-yellow hue shift (baked, no runtime cost).
      const f = i - (i % 3), cx = p.getX(f) + p.getX(f + 1) + p.getX(f + 2), cy = p.getY(f) + p.getY(f + 1) + p.getY(f + 2), cz = p.getZ(f) + p.getZ(f + 1) + p.getZ(f + 2);
      const h1 = Math.sin(cx * 53.1 + cy * 91.7 + cz * 37.3 + leafy * 17) * 43758.5453, r1 = h1 - Math.floor(h1);
      const h2 = Math.sin(cx * 29.3 + cy * 71.9 + cz * 83.1 + leafy * 5) * 24634.6345, r2 = h2 - Math.floor(h2);
      const radial = Math.min(1, 2.4 * Math.hypot(p.getX(i), p.getZ(i)));
      const lum = (0.82 + 0.20 * radial) * (1.03 + (r1 - 0.5) * 0.16), warm = (r2 - 0.38) * 0.24;
      leaves[i] = 1;
      kr = k * lum * (1 + warm * 1.1); kg = k * lum * (1 + warm * 0.2); kb = k * lum * (1 - warm * 0.9);
    }
    a[i * 3] = c.r * kr; a[i * 3 + 1] = c.g * kg; a[i * 3 + 2] = c.b * kb;
  }
  ng.setAttribute('color', new THREE.BufferAttribute(a, 3));
  ng.setAttribute('treeLeaf', new THREE.BufferAttribute(leaves, 1));
  ng.deleteAttribute('uv');
  if (ng !== g) g.dispose();
  return ng;
}
function foliageLobe(r: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, hex: number, seed: number, detail = 0) {
  const g = wobble(new THREE.IcosahedronGeometry(r, detail), 0.29, seed).scale(sx, sy, sz);
  const p = g.attributes.position, normals = g.attributes.normal;
  const n = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    // Bias the local lobe's smooth normal toward the overall crown envelope.
    n.set(p.getX(i) / sx + x * 0.74, p.getY(i) / sy + (y - 0.66) * 0.51, p.getZ(i) / sz + z * 0.74).normalize();
    normals.setXYZ(i, n.x, n.y, n.z);
  }
  g.translate(x, y, z);
  return paint(g, hex, [0.69, 1.28], 0.24, 1.05, seed + 1);
}
function trunk(h: number, r0: number, r1: number, hex = 0x65523d, sides = 5, y = 0) {
  return paint(new THREE.CylinderGeometry(r1, r0, h, sides, 1, true).translate(0, y + h / 2, 0), hex, [0.68, 1.0], y, y + h);
}
function branch(x: number, y: number, z: number) {
  const root = new THREE.Vector3(0, 0.36, 0);
  const tip = new THREE.Vector3(x, y, z);
  const direction = tip.clone().sub(root);
  const shape = new THREE.CylinderGeometry(0.009, 0.029, direction.length(), 4, 1, true);
  shape.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize()));
  const middle = root.lerp(tip, 0.5);
  shape.translate(middle.x, middle.y, middle.z);
  return paint(shape, 0x65523d, [0.83, 1.06], 0.36, y);
}

function variant(kind: number, high: boolean): THREE.BufferGeometry {
  const c = CROWN[kind], detail = high ? 1 : 0;
  const parts: THREE.BufferGeometry[] = [];
  if (kind === 0) {
    parts.push(trunk(0.64, 0.045, 0.023), branch(-0.26, 0.68, 0.13), branch(0.28, 0.72, -0.09),
      foliageLobe(0.36, 0.02, 0.76, 0, 1.04, 0.68, 1.10, c, 1, detail),
      foliageLobe(0.26, -0.26, 0.66, 0.14, 1.02, 0.77, 0.90, c, 2),
      foliageLobe(0.26, 0.27, 0.69, -0.16, 0.99, 0.88, 1.06, c, 3),
      foliageLobe(0.26, -0.13, 0.83, -0.19, 0.91, 0.74, 1.05, c, 4),
      foliageLobe(0.24, 0.15, 0.68, 0.22, 1.12, 0.79, 0.92, c, 22));
  } else if (kind === 1) {
    parts.push(trunk(0.60, 0.04, 0.022), branch(-0.26, 0.64, 0.12), branch(0.29, 0.73, 0.02),
      foliageLobe(0.31, 0, 0.78, 0, 1.05, 0.83, 1.04, c, 5, detail),
      foliageLobe(0.24, -0.25, 0.65, 0.14, 1, 0.84, 1.13, c, 6),
      foliageLobe(0.25, 0.24, 0.73, -0.09, 1, 0.90, 0.99, c, 7),
      foliageLobe(0.27, -0.08, 0.66, -0.20, 0.90, 0.75, 1.04, c, 27),
      foliageLobe(0.20, 0.12, 0.83, 0.19, 0.87, 0.91, 1.0, c, 28));
  } else if (kind === 2) {
    parts.push(trunk(0.65, 0.04, 0.024), branch(-0.21, 0.72, 0.08),
      foliageLobe(0.29, 0.01, 0.81, 0, 1.02, 1.0, 0.95, c, 8, detail),
      foliageLobe(0.23, 0.19, 0.66, 0.08, 1.00, 0.93, 1.03, c, 9),
      foliageLobe(0.25, -0.22, 0.73, -0.10, 0.89, 1.0, 1.04, c, 12),
      foliageLobe(0.19, -0.10, 0.67, 0.21, 1, 1.08, 0.93, c, 13),
      foliageLobe(0.22, 0.11, 0.74, -0.20, 0.94, 0.91, 1.04, c, 29));
  } else if (kind === 3) {
    parts.push(trunk(0.52, 0.044, 0.030), branch(-0.18, 0.54, 0.15),
      foliageLobe(0.40, 0, 0.59, 0, 1.08, 0.72, 1, c, 10, detail),
      foliageLobe(0.29, 0.06, 0.79, 0, 0.93, 0.81, 0.90, c, 11),
      foliageLobe(0.24, -0.20, 0.62, -0.15, 1.04, 0.74, 0.9, c, 37));
  } else if (kind === 4) {
    parts.push(trunk(0.86, 0.045, 0.015),
      foliageLobe(0.20, 0.02, 0.89, 0, 0.84, 0.96, 0.81, c, 14),
      foliageLobe(0.27, -0.04, 0.77, 0.03, 0.94, 0.58, 0.99, c, 15, detail),
      foliageLobe(0.32, 0.05, 0.66, -0.03, 0.96, 0.50, 1.02, c, 16),
      foliageLobe(0.35, -0.06, 0.55, -0.03, 1.02, 0.41, 0.94, c, 36));
  } else {
    parts.push(trunk(0.55, 0.048, 0.023), foliageLobe(0.37, 0, 0.70, 0, 1.04, 0.76, 1.01, c, 17, detail));
    for (let i = 0; i < 5; i++) {
      const angle = i * Math.PI * 2 / 5;
      const x = Math.sin(angle) * 0.28, z = Math.cos(angle) * 0.28;
      const lobe = foliageLobe(0.22, x, 0.52 + i * 0.023, z, 0.82, 1.48, 0.89, c, 19 + i);
      parts.push(lobe);
    }
  }
  const geometry = mergeGeometries(parts)!;
  parts.forEach(part => part.dispose());
  return geometry;
}
function farVariant(kind: number): THREE.BufferGeometry {
  const crown = foliageLobe(FAR.crown[kind], 0, 0.66, 0, 1, FAR.tall[kind], 1, CROWN[kind], kind + 30);
  // An open trunk reaches below grade to keep distant trees rooted on the coarser terrain.
  const trunkG = trunk(0.93, 0.052, 0.035, 0x695a44, 3, -0.33);
  const geometry = mergeGeometries([trunkG, crown])!;
  trunkG.dispose();
  crown.dispose();
  return geometry;
}

const treeTime = { value: 0 };
// `?fx=nowind` (debug, perf/fx.ts) compiles the canopies without the wind sway.
const windVertex = fx.has('nowind') ? '' : /* glsl */ `
  #ifdef USE_INSTANCING
    vec2 root = instanceMatrix[3].xz;
    float breeze = sin(uTreeTime * 1.55 + dot(root, vec2(0.27, 0.39)));
    float gust = sin(uTreeTime * 0.71 + dot(root, vec2(-0.051, 0.083)));
    float bend = max(0.0, position.y);
    // Convert the fixed world wind axis to the instance's rotated local basis.
    vec2 wind = vec2(dot(instanceMatrix[0].xz, vec2(0.88, 0.48)), dot(instanceMatrix[2].xz, vec2(0.88, 0.48)));
    transformed.xz += normalize(wind) * (0.014 * breeze + 0.013 * gust) * bend * bend;
  #endif
`;

/** `key`: the shared daylight key uniforms (world direction, colour / π), for the light-through-leaves term. */
export function treeMaterial(key?: { daylightDirection: { value: THREE.Vector3 }; daylightSun: { value: THREE.Color } }) {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const leafLight = !!key && !fx.has('noleaf');
  material.customProgramCacheKey = () => 'tree-canopy' + (leafLight ? '-leaf' : '');
  material.onBeforeCompile = shader => {
    shader.uniforms.uTreeTime = treeTime;
    if (key) Object.assign(shader.uniforms, key);
    // Light through the leaves near the key-light terminator, per vertex (canopies are low-poly lobes).
    shader.vertexShader = 'attribute float treeFade; attribute float treeLeaf; uniform float uTreeTime; flat varying float vTreeFade; varying vec3 vLeafLight;\n'
      + (leafLight ? 'uniform vec3 daylightDirection, daylightSun;\n' : '')
      + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        ${windVertex}
        vTreeFade = treeFade;`).replace('#include <fog_vertex>', `#include <fog_vertex>
        vLeafLight = vec3(0.0);
        ${leafLight ? `if (treeLeaf > 0.5) {
          float key = dot(normalize(transformedNormal), normalize(mat3(viewMatrix) * daylightDirection));
          vLeafLight = daylightSun * (3.14159265 * 0.15 * (1.0 - smoothstep(0.05, 0.92, abs(key)))) * vec3(0.72, 1.0, 0.48);
        }` : ''}`);
    shader.fragmentShader = 'flat varying float vTreeFade; varying vec3 vLeafLight;\n' + shader.fragmentShader.replace('#include <clipping_planes_fragment>', `
      #include <clipping_planes_fragment>
      if (abs(vTreeFade) < 0.999) {
        ivec2 pixel = ivec2(gl_FragCoord.xy) & 3;
        int a = (pixel.x & 1) ^ (pixel.y & 1);
        int b = ((pixel.x >> 1) & 1) ^ ((pixel.y >> 1) & 1);
        float threshold = (float(8 * a + 4 * (pixel.y & 1) + 2 * b + (pixel.y >> 1)) + 0.5) / 16.0;
        if (vTreeFade > 0.0 ? threshold >= vTreeFade : threshold < 1.0 + vTreeFade) discard;
      }
    `).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance += diffuseColor.rgb * vLeafLight;
    `);
  };
  return material;
}


export type TreeProv = 'osm' | 'inferred' | 'procedural';
export const PROV_NAME: Record<number, TreeProv> = { 0: 'osm', 1: 'inferred', 2: 'procedural' };
const CONTEXT = ['OSM natural=tree node', 'OSM natural=tree_row way', 'wood/forest/scrub area', 'lawn/park/golf area', 'street verge', 'path-side lawn', 'McKeldin Mall oak allée'];
const HEIGHT_K = [1, 0.95, 1.15, 0.7, 1.05, 0.9], WIDTH_K = [0.92, 0.76, 0.70, 0.68, 0.62, 0.85];
const TILE = 128;

const ringOf = (poly: { outer: number[]; holes: number[][] }) => [poly.outer, ...poly.holes];
const inPoly = (x: number, z: number, poly: { outer: number[]; holes: number[][] }) => pip(x, z, poly.outer) && !poly.holes.some((h) => pip(x, z, h));
const bboxOf = (r: number[]) => { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (let i = 0; i < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); z0 = Math.min(z0, r[i + 1]); z1 = Math.max(z1, r[i + 1]); } return [x0, z0, x1, z1]; };
function vnoise(x: number, z: number, s: number) {
  const h = (a: number, b: number) => { const k = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return k - Math.floor(k); };
  const xi = Math.floor(x / s), zi = Math.floor(z / s), fx = x / s - xi, fz = z / s - zi, sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  return (h(xi, zi) * (1 - sx) + h(xi + 1, zi) * sx) * (1 - sz) + (h(xi, zi + 1) * (1 - sx) + h(xi + 1, zi + 1) * sx) * sz;
}

export interface TreeRec { x: number; z: number; h: number; sp: number; prov: 0 | 1 | 2; ctx: number; r: number }

/** All tree positions (pure data): surveyed, row-inferred and procedural, kept off roads, paths, buildings, water, pitches, tracks, courts and parking. */
export function generateTrees(world: World, coll: CollisionGrid, maxProcedural = 60000, spots: Spot[] = []) {
  const [rx0, rz0, rx1, rz1] = world.rect;
  const onRoad = roadMask(world), nearWater = waterMask(world);
  // 2 m raster of surfaces trees never stand on (non-road ground uses: pitches, courts, tracks, playgrounds, parking, water bodies, streams)
  const C = 2, key = (x: number, z: number) => (Math.floor(x / C) + 5000) * 10000 + (Math.floor(z / C) + 5000);
  const blocked = new Set<number>();
  for (const a of world.areas) {
    if (!/^(pitch|track|court|playground|parking|plaza|water|pool|bare)$/.test(a.kind)) continue;
    const [x0, z0, x1, z1] = bboxOf(a.poly.outer);
    for (let x = Math.floor(x0 / C) * C; x <= x1; x += C) for (let z = Math.floor(z0 / C) * C; z <= z1; z += C) if (inPoly(x + 1, z + 1, a.poly)) blocked.add(key(x, z));
  }
  for (const w of world.waterways) for (let i = 0; i + 3 < w.pts.length; i += 2) {
    const ax = w.pts[i], az = w.pts[i + 1], bx = w.pts[i + 2], bz = w.pts[i + 3], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 1.5)), rad = w.w / 2 + 2;
    for (let k = 0; k <= n; k++) for (let dx = -rad; dx <= rad; dx += C) for (let dz = -rad; dz <= rad; dz += C) blocked.add(key(ax + ((bx - ax) * k) / n + dx, az + ((bz - az) * k) / n + dz));
  }
  const clearSightLine = (x: number, z: number, surveyed = false) => {
    if (x * x + z * z < 36 || (x < 0 && x > -48 && Math.abs(z) < 6)) return false;
    return spots.every(spot => {
      const dx = x - spot.x, dz = z - spot.z;
      if (dx * dx + dz * dz < 36) return false;
      const along = -dx * Math.sin(spot.yaw) - dz * Math.cos(spot.yaw);
      const across = Math.abs(dx * Math.cos(spot.yaw) - dz * Math.sin(spot.yaw));
      if (!surveyed && spot.entranceClearance !== undefined) {
        return along < -3 || along > spot.entranceClearance || across > spot.radius + 4;
      }
      return along < 0 || along > Math.min(20, Math.hypot(spot.cx - spot.x, spot.cz - spot.z)) || across > 3.5;
    });
  };
  const free = (x: number, z: number) => {
    if (x < rx0 + 3 || x > rx1 - 3 || z < rz0 + 3 || z > rz1 - 3) return false;
    if (world.campus && !world.campus.buffered.some(p => inPoly(x, z, p))) return false;
    for (const [dx, dz] of [[0, 0], [2.5, 0], [-2.5, 0], [0, 2.5], [0, -2.5]]) if (onRoad(x + dx, z + dz) || blocked.has(key(x + dx, z + dz))) return false; // crown clearance
    return !coll.hit(x, z, 2.5) && clearSightLine(x, z);
  };
  const out: TreeRec[] = [];
  const hash = new Map<number, number[]>(); // spatial hash for minimum spacing
  const H = 6, hk = (x: number, z: number) => (Math.floor(x / H) + 2000) * 10000 + (Math.floor(z / H) + 2000);
  const near = (x: number, z: number, d: number) => { const gx = Math.floor(x / H), gz = Math.floor(z / H), g = Math.ceil(d / H); for (let i = -g; i <= g; i++) for (let j = -g; j <= g; j++) for (const k of hash.get((gx + i + 2000) * 10000 + gz + j + 2000) ?? []) if (Math.hypot(out[k].x - x, out[k].z - z) < d) return true; return false; };
  const add = (t: TreeRec) => { out.push(t); const k = hk(t.x, t.z); (hash.get(k) ?? hash.set(k, []).get(k)!).push(out.length - 1); };
  const pick = (x: number, z: number, ctx: number, u: number): number => {
    if (nearWater(x, z) && u < 0.3) return 5;                                   // weeping willow near water
    if (ctx === 2) return u < 0.4 ? 0 : u < 0.7 ? 1 : 4;                        // woods: white oak, red maple, loblolly pine
    if (ctx === 4) return u < 0.6 ? 2 : 1;                                      // streets: willow oak, red maple
    return u < 0.33 ? 0 : u < 0.58 ? 1 : u < 0.84 ? 2 : u < 0.93 ? 3 : 4;      // lawns and parks
  };
  // 1. surveyed OSM trees (kept unless inside a building)
  const r0 = mulberry32(12345);
  for (const t of world.trees) {
    if (coll.hit(t.x, t.z, 0.3) || !clearSightLine(t.x, t.z, true)) continue;
    add({ x: t.x, z: t.z, h: t.h > 2 ? t.h : 7 + r0() * 9, sp: t.conifer ? 4 : pick(t.x, t.z, 3, r0()), prov: 0, ctx: 0, r: r0() });
  }
  // 2. natural=tree_row ways: one tree every 6-10 m along the line, 'inferred' (the way is surveyed, the individual positions are not)
  for (const row of world.treeRows) {
    const rr = mulberry32(row.length * 2654435761 >>> 0);
    for (let i = 0; i + 3 < row.length; i += 2) {
      const ax = row[i], az = row[i + 1], bx = row[i + 2], bz = row[i + 3], d = Math.hypot(bx - ax, bz - az);
      for (let s = 3 + rr() * 3; s < d; s += 6 + rr() * 4) { const x = ax + ((bx - ax) * s) / d, z = az + ((bz - az) * s) / d; if (free(x, z)) add({ x, z, h: 9 + rr() * 6, sp: pick(x, z, 4, rr()), prov: 1, ctx: 1, r: rr() }); }
    }
  }
  // 3. procedural: jittered grid per area (spacing s, minimum separation 0.6 s), woods with noise-driven clearings
  const AREA: Record<string, { s: number; ctx: number; keep: number; clear?: boolean; big?: number }> = {
    wood: { s: 6.3, ctx: 2, keep: 1, clear: true }, scrub: { s: 8, ctx: 2, keep: 0.6, clear: true }, wetland: { s: 12, ctx: 2, keep: 0.5, clear: true },
    park: { s: 14, ctx: 3, keep: 0.5 }, grass: { s: 17, ctx: 3, keep: 0.45, big: 120000 }, golf: { s: 30, ctx: 3, keep: 0.4 },
  };
  let proc = 0;
  const mall = world.areas.find(a => a.id === 27643847)?.poly;
  if (mall) {
    const rng = mulberry32(27643847), [x0, , x1] = bboxOf(mall.outer);
    for (let x = x0 + 24; x < x1 - 17 && proc < maxProcedural; x += 15.5) {
      const edges: number[] = [];
      const ring = mall.outer;
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        if ((ring[i] > x) === (ring[j] > x)) continue;
        const t = (x - ring[i]) / (ring[j] - ring[i]);
        edges.push(ring[i + 1] + t * (ring[j + 1] - ring[i + 1]));
      }
      if (edges.length < 2) continue;
      for (const z of [Math.min(...edges) + 10, Math.max(...edges) - 10]) {
        const h = 16.5 + rng() * 4.5;
        if (!inPoly(x, z, mall) || !free(x, z) || near(x, z, 11)) continue;
        add({ x, z, h, sp: rng() < 0.7 ? 0 : 2, prov: 2, ctx: 6, r: rng() });
        proc++;
      }
    }
  }
  for (const a of world.areas) {
    const cfg = AREA[a.kind]; if (!cfg || a.poly === mall) continue;
    const rnd = mulberry32((a.id >>> 0) ^ 0x9e3779b9), [x0, z0, x1, z1] = bboxOf(a.poly.outer), s = cfg.s;
    const seed = (a.id % 997) * 3.1;
    for (let gx = x0; gx < x1 && proc < maxProcedural; gx += s) for (let gz = z0; gz < z1 && proc < maxProcedural; gz += s) {
      const x = gx + (0.1 + 0.8 * rnd()) * s, z = gz + (0.1 + 0.8 * rnd()) * s, u = rnd(), keep = rnd(), u2 = rnd(), hv = rnd(), rv = rnd();
      if (keep > cfg.keep || !inPoly(x, z, a.poly)) continue;
      if (cfg.clear && vnoise(x + seed, z - seed, 38) < 0.2) continue;                          // clearings (about a quarter of the wood area)
      // lawns/parks: stay away from paths, i.e. keep trees off the 5 m band beside any road/path (mask already holds the surface itself)
      if (cfg.ctx === 3 && (onRoad(x + 4.5, z) || onRoad(x - 4.5, z) || onRoad(x, z + 4.5) || onRoad(x, z - 4.5))) continue;
      if (!free(x, z) || near(x, z, s * 0.6)) continue;
      add({ x, z, h: cfg.ctx === 2 ? 12 + hv * 10 : 9 + hv * 8, sp: pick(x, z, cfg.ctx, u2 * 0.999 + 0 * u), prov: 2, ctx: cfg.ctx, r: rv }); proc++;
    }
  }
  // 4. procedural street trees: roadside verge on both sides of named streets, ~18 m apart (probability 0.55), willow oak / red maple
  const STREET = /^(primary|secondary|tertiary|unclassified|residential|living_street)$/;
  for (const r of world.roads) {
    if (!STREET.test(r.hw) || r.bridge) continue;
    const rnd = mulberry32((r.id >>> 0) ^ 0x51ed270b), off = r.w / 2 + 3.4;
    for (let i = 0; i + 3 < r.pts.length && proc < maxProcedural; i += 2) {
      const ax = r.pts[i], az = r.pts[i + 1], bx = r.pts[i + 2], bz = r.pts[i + 3], d = Math.hypot(bx - ax, bz - az); if (d < 1) continue;
      const nx = -(bz - az) / d, nz = (bx - ax) / d;
      for (const side of [-1, 1]) for (let q = 4 + rnd() * 10; q < d - 2; q += 12 + rnd() * 8) {
        const x = ax + ((bx - ax) * q) / d + nx * off * side + (rnd() - 0.5) * 1.2, z = az + ((bz - az) * q) / d + nz * off * side + (rnd() - 0.5) * 1.2, keep = rnd(), u = rnd(), hv = rnd(), rv = rnd();
        if (keep > 0.7 || !free(x, z) || near(x, z, 8)) continue;
        add({ x, z, h: 10 + hv * 7, sp: pick(x, z, 4, u), prov: 2, ctx: 4, r: rv }); proc++;
      }
    }
  }
  // 5. procedural path-side trees: where a footway/path runs through a lawn or park, a tree every ~24 m on the lawn side (probability 0.5), 3.6 m off the path edge
  const lawn = new Set<number>(), L = 4, lk = (x: number, z: number) => (Math.floor(x / L) + 2500) * 10000 + (Math.floor(z / L) + 2500);
  for (const a of world.areas) {
    if (!/^(park|grass|golf)$/.test(a.kind)) continue;
    const [x0, z0, x1, z1] = bboxOf(a.poly.outer);
    for (let x = Math.floor(x0 / L) * L; x <= x1; x += L) for (let z = Math.floor(z0 / L) * L; z <= z1; z += L) if (inPoly(x + L / 2, z + L / 2, a.poly)) lawn.add(lk(x, z));
  }
  const PATHS = /^(footway|pedestrian|path|cycleway)$/;
  for (const r of world.roads) {
    if (!PATHS.test(r.hw) || r.bridge) continue;
    const rnd = mulberry32((r.id >>> 0) ^ 0x2545f491), off = r.w / 2 + 3.6;
    for (let i = 0; i + 3 < r.pts.length && proc < maxProcedural; i += 2) {
      const ax = r.pts[i], az = r.pts[i + 1], bx = r.pts[i + 2], bz = r.pts[i + 3], d = Math.hypot(bx - ax, bz - az); if (d < 1) continue;
      const nx = -(bz - az) / d, nz = (bx - ax) / d;
      for (const side of [-1, 1]) for (let q = 3 + rnd() * 12; q < d - 2; q += 11 + rnd() * 12) {
        const x = ax + ((bx - ax) * q) / d + nx * off * side, z = az + ((bz - az) * q) / d + nz * off * side, keep = rnd(), u = rnd(), hv = rnd(), rv = rnd();
        if (keep > 0.75 || (mall && inPoly(x, z, mall)) || !lawn.has(lk(x, z)) || !free(x, z) || near(x, z, 8)) continue;
        add({ x, z, h: 9 + hv * 8, sp: pick(x, z, 3, u), prov: 2, ctx: 5, r: rv }); proc++;
      }
    }
  }
  return out;
}

export function buildTrees(world: World, hf: Heightfield, coll: CollisionGrid, material: THREE.Material, quality: Quality, spots: Spot[] = [], maxScatter = 60000) {
  const recs = generateTrees(world, coll, maxScatter, spots);
  const counts = { osm: 0, inferred: 0, procedural: 0 };
  const speciesCount = new Array<number>(SPECIES.length).fill(0);
  for (const t of recs) { counts[PROV_NAME[t.prov]]++; speciesCount[t.sp]++; }
  // per-tile, per-species lists of tree indices
  const tiles = new Map<string, { cx: number; cz: number; box: THREE.Box3; lists: number[][] }>();
  recs.forEach((t, i) => {
    const gx = Math.floor(t.x / TILE), gz = Math.floor(t.z / TILE), k = gx + ',' + gz;
    let tile = tiles.get(k);
    if (!tile) { tile = { cx: gx, cz: gz, box: new THREE.Box3(new THREE.Vector3(gx * TILE, -50, gz * TILE), new THREE.Vector3((gx + 1) * TILE, 100, (gz + 1) * TILE)), lists: SPECIES.map(() => []) }; tiles.set(k, tile); }
    tile.lists[t.sp].push(i);
  });
  const tileList = [...tiles.values()];
  const elevations = recs.map(t => hf.heightAt(t.x, t.z));
  const geoms = SPECIES.map((_, k) => variant(k, quality.name === 'high')), farGeoms = SPECIES.map((_, k) => farVariant(k));
  const shadowMaterial = quality.shadows ? new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }) : undefined;
  if (shadowMaterial) {
    shadowMaterial.customProgramCacheKey = () => 'tree-wind-depth';
    shadowMaterial.onBeforeCompile = shader => {
      shader.uniforms.uTreeTime = treeTime;
      shader.vertexShader = 'uniform float uTreeTime;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + windVertex);
    };
  }
  // one InstancedMesh per species and LOD
  const pool = SPECIES.flatMap((_, sp) => [0, 1].map((lod) => {
    const total = speciesCount[sp], cap = Math.max(1, total);
    const mesh = new THREE.InstancedMesh(lod === 0 ? geoms[sp] : farGeoms[sp], material, cap);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (lod === 0) mesh.customDepthMaterial = shadowMaterial;
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.name = 'trees'; mesh.visible = false;
    mesh.geometry.setAttribute('treeFade', new THREE.InstancedBufferAttribute(new Float32Array(cap), 1).setUsage(THREE.DynamicDrawUsage));
    mesh.userData = { sp, lod, ids: new Int32Array(cap) };
    return mesh;
  }));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color(), e = new THREE.Euler();
  const place = (mesh: THREE.InstancedMesh, n: number, t: TreeRec, id: number, fade: number, grow = 1) => {
    const r = t.r, hh = t.h * HEIGHT_K[t.sp] * (0.8 + r * 0.45), w = hh * WIDTH_K[t.sp] * (0.85 + ((r * 7.31) % 1) * 0.3) * grow;
    e.set(0, r * 6.28, 0); q.setFromEuler(e); pos.set(t.x, elevations[id] - 0.1, t.z); sc.set(w, hh, w);
    m4.compose(pos, q, sc); mesh.setMatrixAt(n, m4);
    const tint = 0.89 + r * 0.22, hue = (r * 13.7) % 1;
    if (t.sp === 1 && hue < 0.14) col.setRGB(tint * 1.30, tint * 0.83, tint * 0.62);
    else col.setRGB(tint * (0.91 + 0.19 * hue), tint, tint * (1.08 - 0.27 * hue));
    mesh.setColorAt(n, col); mesh.geometry.attributes.treeFade.setX(n, fade); (mesh.userData.ids as Int32Array)[n] = id;
  };
  const last = new THREE.Vector3(1e9, 0, 1e9); let lastAspect = 0, instances = 0, rebuilds = 0, visibleTiles = 0;
  const dir = new THREE.Vector3(), lastDir = new THREE.Vector3(), frustum = new THREE.Frustum(), vp = new THREE.Matrix4();
  const bounds = new THREE.Sphere(new THREE.Vector3());
  function update(camera: THREE.PerspectiveCamera) {
    treeTime.value = performance.now() * 0.001;
    camera.getWorldDirection(dir);
    if (camera.position.distanceToSquared(last) < 9 && dir.dot(lastDir) > 0.993 && camera.aspect === lastAspect) return;
    last.copy(camera.position); lastDir.copy(dir); lastAspect = camera.aspect; rebuilds++;
    frustum.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const nearD = quality.nearTrees, farD = quality.trees, counts2 = new Array(pool.length).fill(0);
    const budget = quality.name === 'high' ? 360 : quality.name === 'med' ? 180 : 85;
    const blend = 12, candidates: { id: number; d: number; fade: number; widen: number }[] = [];
    visibleTiles = 0;
    for (const tile of tileList) {
      if (distanceToChunkSquared(tile.box, camera.position) > (farD + 18) ** 2) continue;
      visibleTiles++;
      for (const ids of tile.lists) for (const id of ids) {
        const t = recs[id], dx = t.x - camera.position.x, dz = t.z - camera.position.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > farD * farD) continue;
        bounds.center.set(t.x, elevations[id] + t.h * 0.52, t.z);
        bounds.radius = t.h * 0.66 + 9;
        if (!frustum.intersectsSphere(bounds) && !(quality.shadows && d2 < 48 ** 2)) continue;
        const d = Math.sqrt(d2);
        // Thin stable instances over a band and dissolve the distant edge.
        const thin = THREE.MathUtils.smoothstep(d, farD * 0.60, farD * 0.79);
        const fade = (t.r < 0.54 || t.ctx === 6 ? 1 : 1 - thin) * (1 - THREE.MathUtils.smoothstep(d, farD - 30, farD));
        if (fade > 0.001) candidates.push({ id, d, fade, widen: 1 + thin * 0.18 });
      }
    }
    const nearest = candidates.filter(t => t.d < nearD + blend).sort((a, b) => a.d - b.d).slice(0, budget);
    const nearIds = new Set(nearest.map(t => t.id));
    for (const { id, d, fade, widen } of candidates) {
      const t = recs[id], index = t.sp * 2;
      if (nearIds.has(id)) {
        const mix = THREE.MathUtils.smoothstep(d, nearD - blend, nearD + blend);
        if (mix < 0.999) place(pool[index], counts2[index]++, t, id, 1 - mix);
        if (mix > 0.001) place(pool[index + 1], counts2[index + 1]++, t, id, -mix);
      } else {
        place(pool[index + 1], counts2[index + 1]++, t, id, fade, widen);
      }
    }
    instances = 0;
    pool.forEach((mesh, i) => {
      mesh.count = counts2[i]; mesh.visible = counts2[i] > 0; instances += counts2[i];
      mesh.instanceMatrix.needsUpdate = true; mesh.geometry.attributes.treeFade.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.castShadow = quality.shadows && (mesh.userData.lod === 0); mesh.boundingSphere = null;
    });
  }
  /** Nearest tree under a ray: record + provenance text for the inspect panel. */
  function raycast(ray: THREE.Raycaster) {
    let best: { distance: number; id: number } | null = null;
    for (const mesh of pool) {
      if (!mesh.visible) continue;
      const hits = ray.intersectObject(mesh, false);
      for (const h of hits) if (h.instanceId != null && (!best || h.distance < best.distance)) best = { distance: h.distance, id: (mesh.userData.ids as Int32Array)[h.instanceId] };
    }
    if (!best) return null;
    const t = recs[best.id], prov = t.prov === 0 ? 'osm' : t.prov === 1 ? 'inferred:tree-row' : 'inferred:procedural';
    const notes = t.prov === 0 ? ['A surveyed OSM natural=tree node. Species and height are not tagged here; they are a generic estimate.']
      : t.prov === 1 ? ['Placed along a mapped OSM natural=tree_row way at a regular 6-10 m spacing; the position and species are inferred, not surveyed.']
      : [`Procedurally generated (${CONTEXT[t.ctx]}); not a surveyed tree. Species, size and position are placeholders chosen by context.`];
    return { distance: best.distance, item: { kind: 'tree', label: `Tree: ${SPECIES[t.sp]} (${PROV_NAME[t.prov]})`, prov, notes, tags: t.prov === 0 ? { natural: 'tree' } : undefined }, rec: t };
  }
  return {
    meshes: pool, update, raycast, count: recs.length, osmCount: counts.osm, scattered: counts.procedural, species: Object.fromEntries(SPECIES.map((n, i) => [n, speciesCount[i]])),
    provenance: counts, records: recs, stats: () => ({ rebuilds, visibleTiles, drawn: instances, drawCalls: pool.filter((m) => m.visible).length }),
  };
}
