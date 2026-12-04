// Street furniture + campus detail (slice 6). Chunked on the perf tile grid, distance- and frustum-culled with the quality tier.
// Provenance: 'osm' = a mapped OSM feature; 'inferred:*' = generated here (scatter, layout fitted to an OSM outline, default sizes).
import * as THREE from 'three';
import type { World, DPoint } from '../world';
import type { Heightfield } from '../heightfield';
import type { ContactShadow } from '../perf/ground-shadows';
import type { CollisionGrid } from '../buildings';
import { pip } from '../geo';
import { distanceToChunkSquared, type Quality } from '../perf/quality';
import { makeTiles } from '../perf/tiles';
import { CAR_COLORS, buildParkedCars, type ParkedCar } from './cars';
import { signFaces, type Sign } from './signs';
import type { Spot } from '../nav/spots';
import { FOUNTAIN_WATER, LAMP_LENS, MODELS, MODEL_TRIS } from './models';
import type { Daylight } from '../materials/daylight';
import { Soup, rgb, type RGB } from './soup';
import { COMMON_GLSL } from '../materials/glsl';
import { bindFountainWater, FOUNTAIN_WATER_GLSL } from '../materials/water';
import { NO_STALLS, NearestLine, mulberry32, obb, sportMarkings, stallStripes, trackLines } from './layout';

export interface DetailItem {
  kind: string; label: string; id?: number; osm?: 'node' | 'way' | 'relation'; tags?: Record<string, string>;
  prov: 'osm' | 'inferred:scatter' | 'inferred:layout'; notes: string[]; x: number; z: number;
}
const MALL_ID = 27643847;
const PATHS = new Set(['footway', 'pedestrian', 'path', 'cycleway']);
const LINE_STYLE: Record<string, { h: number; w: number; col: number }> = {
  fence: { h: 1.5, w: 0.06, col: 0x4b5258 }, wall: { h: 0.9, w: 0.3, col: 0xb8aa92 }, retaining_wall: { h: 1.0, w: 0.4, col: 0x9a9a94 }, hedge: { h: 1.1, w: 0.8, col: 0x3f7b3c },
};
const ENT_COL = [0x2c3a48, 0x4a2c1c, 0x5a5f66, 0x9e2b25, 0x9e2b25, 0x777777];
const ENT_NAME = ['entrance', 'main entrance', 'service entrance', 'emergency entrance', 'exit', 'staircase'];

interface Chunk { bounds: THREE.Box3; far: THREE.Object3D[]; mid: THREE.Object3D[]; near: THREE.Object3D[] }

export function buildDetail(world: World, hf: Heightfield, grid: CollisionGrid, quality: Quality, markers: { id: number; kind: number; bi: number; x: number; z: number; nx: number; nz: number; y0: number; w: number; h: number }[], spots: Spot[], night: Daylight['night']) {
  const tiles = makeTiles(hf), D = world.detail;
  const root = new THREE.Group(); root.name = 'detail';
  const chunks = new Map<number, Chunk>();
  const chunkAt = (x: number, z: number) => {
    const col = tiles.colAt(x), row = tiles.rowAt(z), key = tiles.key(col, row);
    let c = chunks.get(key);
    if (!c) {
      const x0 = tiles.xAt(col), z0 = tiles.zAt(row);
      c = { bounds: new THREE.Box3(new THREE.Vector3(x0, -20, z0), new THREE.Vector3(x0 + tiles.size, 90, z0 + tiles.size)), far: [], mid: [], near: [] };
      chunks.set(key, c);
    }
    return c;
  };
  const low = quality.name === 'low' || quality.name === 'mobile';
  const flatMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  night.add(flatMat);
  flatMat.onBeforeCompile = shader => {
    shader.uniforms.uNight = night.uniform;
    bindFountainWater(shader, night);
    shader.vertexShader = 'attribute float detailSurface; flat varying float vDetailSurface; varying vec3 vDetailPoint;\n'
      + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        vDetailSurface = detailSurface;
        vDetailPoint = (modelMatrix * vec4(position, 1.0)).xyz;`);
    shader.fragmentShader = 'flat varying float vDetailSurface; varying vec3 vDetailPoint; uniform vec3 uSkyH, uSkyZ, uGround; uniform float uNight;\n'
      + COMMON_GLSL + FOUNTAIN_WATER_GLSL + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        if (vDetailSurface == 3.0) {
          float leaf = fNoise(vDetailPoint.xz * 16.0 + vDetailPoint.y * 8.0);
          diffuseColor.rgb *= mix(0.65, 1.36, leaf);
        } else if (vDetailSurface > 0.5 && vDetailSurface < 2.5) {
          vec3 q = vDetailPoint;
          vec3 n = abs(cross(dFdx(q), dFdy(q)));
          vec2 uv = n.y > max(n.x, n.z) ? q.xz : vec2(n.x > n.z ? q.z : q.x, q.y);
          bool brick = vDetailSurface > 1.5;
          vec2 scale = brick ? vec2(0.23, 0.078) : vec2(0.58, 0.23);
          uv /= scale;
          uv.x += mod(floor(uv.y), 2.0) * 0.5;
          vec2 cell = fract(uv);
          float seam = min(min(cell.x, 1.0 - cell.x) * scale.x, min(cell.y, 1.0 - cell.y) * scale.y);
          float mortar = 1.0 - smoothstep(0.008, 0.019 + min(0.025, length(fwidth(q))), seam);
          float grain = fNoise(q.xz * 18.0 + q.y * 11.0);
          float variation = mix(0.79, 1.21, fH21(floor(uv)));
          diffuseColor.rgb *= mix(variation * mix(0.86, 1.09, grain), brick ? 1.28 : 0.62, mortar * 0.78);
        }`).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (vDetailSurface == ${FOUNTAIN_WATER}.0) {
          totalEmissiveRadiance += fountainReflection(vDetailPoint, vec3(0.0, 1.0, 0.0), normalize(cameraPosition - vDetailPoint));
        }
        #ifdef CAMPUS_NIGHT
          if (vDetailSurface == ${LAMP_LENS}.0) totalEmissiveRadiance += vec3(2.2, 1.45, 0.68) * uNight;
        #endif`);
  };
  const counts: Record<string, number> = {};
  const bump = (k: string, n = 1) => { counts[k] = (counts[k] ?? 0) + n; };

  // ---- nearest path lookup for orientation ----
  const near = new NearestLine();
  for (const r of world.roads) { if (r.hw === 'steps') continue; for (let i = 0; i + 3 < r.pts.length; i += 2) near.add(r.pts[i], r.pts[i + 1], r.pts[i + 2], r.pts[i + 3]); }

  // ---- instanced furniture: collect per (chunk, model) ----
  type Inst = { x: number; z: number; yaw: number; item: DetailItem };
  const up = new THREE.Vector3(0, 1, 0);
  const inst = new Map<string, Inst[]>(); // `${chunkKey}|${model}`
  const contactShadows: ContactShadow[] = [];
  const FAR = new Set(['lamp', 'flagpole', 'artwork', 'fountain']);
  const addInst = (model: string, x: number, z: number, yaw: number, item: DetailItem) => {
    const c = chunkAt(x, z), key = `${tiles.key(tiles.colAt(x), tiles.rowAt(z))}|${model}`;
    (inst.get(key) ?? inst.set(key, []).get(key)!).push({ x, z, yaw, item });
    void c;
    if (model === 'lamp' || model === 'bench' || model === 'bin' || model === 'rack' || model === 'bollard' || model === 'recycling' || model === 'sign') {
      contactShadows.push({ x, z, radius: model === 'bench' || model === 'rack' ? 1.55 : 1.05 });
    }
  };
  const hash = (id: number) => mulberry32(id >>> 0)();
  const facePath = (x: number, z: number, id: number, mode: 'bench' | 'lamp') => {
    const n = near.query(x, z, mode === 'bench' ? 9 : 10);
    if (!n) return hash(id) * Math.PI * 2;
    const dx = n.px - x, dz = n.pz - z, l = Math.hypot(dx, dz) || 1, nx = dx / l, nz = dz / l;
    return mode === 'bench' ? Math.atan2(nx, nz) : Math.atan2(-nz, nx); // bench faces the path; lamp arm reaches over it
  };
  const point = (kind: string, label: string, p: DPoint, model: string, mode?: 'bench' | 'lamp', extra: string[] = []) => {
    const item: DetailItem = { kind, label, id: p.id, osm: p.way ? 'way' : 'node', tags: p.tags, prov: 'osm', notes: extra, x: p.x, z: p.z };
    addInst(model, p.x, p.z, mode ? facePath(p.x, p.z, p.id, mode) : hash(p.id) * Math.PI * 2, item); bump(kind);
  };
  D.lamps.forEach((p) => point('lamp', 'Street lamp', p, 'lamp', 'lamp'));
  D.benches.forEach((p) => point('bench', 'Bench', p, 'bench', 'bench'));
  D.bins.forEach(p => {
    const recycling = p.tags?.amenity === 'recycling' || p.tags?.recycling === 'yes' || /recycl/i.test(p.tags?.name ?? '');
    point('bin', recycling ? 'Recycling bin' : 'Waste basket', p, recycling ? 'recycling' : 'bin');
    if (!recycling && hash(p.id + 19) < 0.27) {
      const yaw = facePath(p.x, p.z, p.id, 'bench'), x = p.x + 0.63 * Math.cos(yaw), z = p.z - 0.63 * Math.sin(yaw);
      if (!grid.hit(x, z, 0.30)) {
        addInst('recycling', x, z, yaw, { kind: 'bin', label: 'Recycling bin', prov: 'inferred:layout', notes: ['Modelled beside a mapped waste basket.'], x, z });
      }
    }
  });
  D.bikeRacks.forEach(p => {
    point('bikeRack', 'Bicycle parking', p, 'rack', 'bench');
    if (low || hash(p.id + 872) > 0.31) return;
    const yaw = facePath(p.x, p.z, p.id, 'bench'), x = p.x + Math.cos(yaw) * 0.35, z = p.z - Math.sin(yaw) * 0.35;
    addInst('bike', x, z, yaw, { kind: 'bike', label: 'Parked bicycle', prov: 'inferred:layout', notes: ['Procedural bicycle at a mapped rack.'], x, z });
  });
  D.flagpoles.forEach((p) => point('flagpole', 'Flagpole', p, 'flagpole', undefined, ['Flag colours are not modelled (neutral cloth).']));
  D.artworks.filter(p => p.id !== 259042342).forEach((p) =>
    point('artwork', 'Artwork', p, 'artwork', undefined, ['Generic plinth marker; the real shape is not modelled.']));
  D.fountains.filter((p) => p.id !== 66574557).forEach((p) => point('fountain', 'Fountain', p, 'fountain', undefined, ['Generic basin; the real size/shape is not modelled.']));
  if (!low) {
    D.picnic.forEach((p) => point('picnic', 'Picnic table', p, 'picnic'));
  }
  D.bollards.forEach(p => point('bollard', 'Bollard', p, 'bollard'));

  const signs: Sign[] = [];
  for (const spot of spots) {
    for (const side of [-1, 1]) {
      const nx = Math.cos(spot.yaw) * side, nz = -Math.sin(spot.yaw) * side;
      const x = spot.x + nx * 3.5, z = spot.z + nz * 3.5;
      if (grid.hit(x, z, 0.7)) continue;
      // The right-hand arrow points toward the landmark from the face of the sign.
      const yaw = spot.yaw + Math.PI / 2;
      signs.push({ x, z, yaw, name: spot.name });
      addInst('sign', x, z, yaw, { kind: 'wayfinding', label: spot.name, prov: 'inferred:layout', notes: ['Wayfinding sign placed near the computed landmark approach.'], x, z });
      bump('wayfinding');
      break;
    }
  }

  // ---- synthetic lamp scatter along Mall paths (labelled inferred:scatter) ----
  const mall = world.areas.find((a) => a.id === MALL_ID)?.poly.outer;
  const distToRing = (x: number, z: number, r: number[]) => {
    if (pip(x, z, r)) return 0; let m = 1e9;
    for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length, dx = r[j] - r[i], dz = r[j + 1] - r[i + 1], l2 = dx * dx + dz * dz || 1e-9, t = Math.max(0, Math.min(1, ((x - r[i]) * dx + (z - r[i + 1]) * dz) / l2)); m = Math.min(m, Math.hypot(x - r[i] - t * dx, z - r[i + 1] - t * dz)); }
    return m;
  };
  const SC = 14, sk = (x: number, z: number) => Math.floor(x / SC) * 100003 + Math.floor(z / SC);
  const lampHash = new Map<number, [number, number][]>();
  const addLampH = (x: number, z: number) => { const k = sk(x, z); (lampHash.get(k) ?? lampHash.set(k, []).get(k)!).push([x, z]); };
  const lampNear = (x: number, z: number, r: number) => { for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (const q of lampHash.get(sk(x + i * SC, z + j * SC)) ?? []) if (Math.hypot(q[0] - x, q[1] - z) < r) return true; return false; };
  D.lamps.forEach((p) => addLampH(p.x, p.z));
  const testudo = spots.find(spot => spot.id === 'testudo-mckeldin');
  let scatter = 0;
  if (mall) {
    const spacing = low ? 42 : 30;
    for (const r of world.roads) {
      if (!PATHS.has(r.hw) || r.w < 2) continue;
      let acc = hash(r.id) * spacing, side = hash(r.id + 7) < 0.5 ? 1 : -1;
      for (let i = 0; i + 3 < r.pts.length; i += 2) {
        const ax = r.pts[i], az = r.pts[i + 1], bx = r.pts[i + 2], bz = r.pts[i + 3], len = Math.hypot(bx - ax, bz - az); if (len < 1e-3) continue;
        const tx = (bx - ax) / len, tz = (bz - az) / len;
        while (acc < len) {
          const px = ax + tx * acc, pz = az + tz * acc, off = r.w / 2 + 0.9, x = px - tz * off * side, z = pz + tx * off * side;
          acc += spacing; side = -side;
          if (distToRing(px, pz, mall) > 25 || lampNear(x, z, 20) || grid.hit(x, z, 1.5)) continue;
          if (testudo && Math.hypot(x - testudo.cx, z - testudo.cz) < 6) continue;
          addLampH(x, z); scatter++;
          const item: DetailItem = { kind: 'lamp', label: 'Street lamp (synthetic)', prov: 'inferred:scatter', notes: [`Placed by a deterministic scatter every ~${spacing} m along McKeldin Mall paths where OSM maps no lamp within 20 m. Not surveyed.`, `Nearest mapped path: OSM way ${r.id}`], x, z };
          addInst('lamp', x, z, Math.atan2(tz * side, -tx * side) /* arm reaches back over the path */, item); bump('lampScatter');
        }
        acc -= len;
      }
    }
  }

  // ---- merged meshes (one per chunk and group) ----
  type Merge = { soup: Soup; items: DetailItem[] };
  const merges = new Map<string, Merge>();
  const soupFor = (x: number, z: number, g: 'fence' | 'marks' | 'mid' | 'far') => { const group = g === 'mid' ? 'mid' : 'far'; return soupForGroup(x, z, group); };
  const soupForGroup = (x: number, z: number, group: 'far' | 'mid') => {
    chunkAt(x, z); const k = `${tiles.key(tiles.colAt(x), tiles.rowAt(z))}|${group}`;
    return merges.get(k) ?? merges.set(k, { soup: new Soup(), items: [] }).get(k)!;
  };
  const flatRibbon = (m: Merge, pts: number[], width: number, col: RGB, lift: number, fid: number, closed = false) => {
    const P: number[][] = [];
    const n = pts.length / 2;
    for (let i = 0; i < n - (closed ? 0 : 1); i++) {
      const ax = pts[i * 2], az = pts[i * 2 + 1], j = (i + 1) % n, bx = pts[j * 2], bz = pts[j * 2 + 1], d = Math.hypot(bx - ax, bz - az), k = Math.max(1, Math.ceil(d / 3));
      for (let s = 0; s < k; s++) P.push([ax + ((bx - ax) * s) / k, az + ((bz - az) * s) / k]);
    }
    if (!closed) P.push([pts[(n - 1) * 2], pts[(n - 1) * 2 + 1]]); else P.push(P[0]);
    for (let i = 0; i + 1 < P.length; i++) {
      const a = P[i], b = P[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1, hx = (-dz / l) * width / 2, hz = (dx / l) * width / 2;
      const v = (x: number, z: number) => [x, hf.heightAt(x, z) + lift, z];
      m.soup.quad(v(a[0] + hx, a[1] + hz), v(a[0] - hx, a[1] - hz), v(b[0] - hx, b[1] - hz), v(b[0] + hx, b[1] + hz), col, fid);
    }
  };
  const WHITE = rgb(0xeeeeea);

  // furniture: template geometry transformed into the chunk's merged mesh (one draw call per chunk and range group, not per type)
  const mq = new THREE.Quaternion(), mv = new THREE.Vector3(), mm = new THREE.Matrix4(), ones = new THREE.Vector3(1, 1, 1);
  let placed = 0;
  const lampPools: { x: number; z: number }[] = [];
  for (const [key, list] of inst) {
    const model = key.split('|')[1], g = MODELS[model], P = g.attributes.position, C = g.attributes.color;
    const surfaces = g.attributes.detailSurface;
    for (const it of list) {
      if (model === 'lamp') lampPools.push(it);
      const m = soupFor(it.x, it.z, FAR.has(model) ? 'far' : 'mid'), fid = m.items.push(it.item) - 1;
      mm.compose(mv.set(it.x, hf.heightAt(it.x, it.z), it.z), mq.setFromAxisAngle(up, it.yaw), ones);
      for (let i = 0; i < P.count; i += 3) {
        const v = [0, 1, 2].map((k) => { mv.fromBufferAttribute(P, i + k).applyMatrix4(mm); return [mv.x, mv.y, mv.z]; });
        m.soup.surfaceKind = surfaces.getX(i);
        m.soup.tri(v[0], v[1], v[2], [C.getX(i), C.getY(i), C.getZ(i)], fid);
      }
      m.soup.surfaceKind = 0;
      placed++;
    }
  }
  const instanced = placed;

  // fences / hedges / walls
  let fenceM = 0;
  for (const ln of D.lines) {
    const st = LINE_STYLE[ln.k]; if (!st) continue;
    const hgt = ln.h ?? st.h;
    const hedge = ln.k === 'hedge', masonry = ln.k === 'wall' || ln.k === 'retaining_wall';
    const col = masonry && /brick/i.test(ln.m ?? '') ? rgb(0x9a5b45) : rgb(st.col);
    const mx = ln.pts[0], mz = ln.pts[1], m = soupFor(mx, mz, 'fence');
    const item: DetailItem = { kind: ln.k, label: ln.k === 'retaining_wall' ? 'Retaining wall' : ln.k[0].toUpperCase() + ln.k.slice(1), id: ln.id, osm: 'way', tags: { barrier: ln.k, ...(ln.m ? { material: ln.m } : {}), ...(ln.h ? { height: String(ln.h) } : {}) }, prov: 'osm',
      notes: [ln.h ? 'Height from the OSM height tag.' : `Height ${hgt} m is an inferred default for barrier=${ln.k} (not mapped).`, 'Thickness is a generic value.'], x: mx, z: mz };
    const fid = m.items.push(item) - 1; bump(ln.k);
    m.soup.surfaceKind = hedge ? 3 : masonry ? (/brick/i.test(ln.m ?? '') ? 2 : 1) : 0;
    const P: number[][] = [[ln.pts[0], ln.pts[1]]];
    for (let i = 2; i < ln.pts.length; i += 2) { const a = P[P.length - 1], d = Math.hypot(ln.pts[i] - a[0], ln.pts[i + 1] - a[1]), k = Math.max(1, Math.ceil(d / (hedge ? 1.7 : 4))); for (let s = 1; s <= k; s++) P.push([a[0] + ((ln.pts[i] - a[0]) * s) / k, a[1] + ((ln.pts[i + 1] - a[1]) * s) / k]); }
    const hw = st.w / 2, side: number[][][] = [];
    for (let i = 0; i < P.length; i++) {
      const p0 = P[Math.max(0, i - 1)], p1 = P[Math.min(P.length - 1, i + 1)]; const dx = p1[0] - p0[0], dz = p1[1] - p0[1], l = Math.hypot(dx, dz) || 1;
      const nx = (-dz / l) * hw, nz = (dx / l) * hw, y = hf.heightAt(P[i][0], P[i][1]);
      if (hedge) {
        const top = hgt * (0.90 + 0.16 * hash(ln.id + i * 79));
        side.push([[-0.74, -0.15], [-1, top * 0.52], [-0.56, top * 0.91], [0, top],
          [0.56, top * 0.91], [1, top * 0.52], [0.74, -0.15]]
          .map(([u, v]) => [P[i][0] + nx * u, y + v, P[i][1] + nz * u]));
        continue;
      }
      side.push([[P[i][0] + nx, y - 0.25, P[i][1] + nz], [P[i][0] - nx, y - 0.25, P[i][1] - nz], [P[i][0] + nx, y + hgt, P[i][1] + nz], [P[i][0] - nx, y + hgt, P[i][1] - nz]]);
    }
    for (let i = 0; i + 1 < P.length; i++) {
      const a = side[i], b = side[i + 1];
      if (hedge) {
        for (let j = 0; j + 1 < a.length; j++) m.soup.quad(a[j], b[j], b[j + 1], a[j + 1], col, fid);
        fenceM += Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]);
        continue;
      }
      m.soup.quad(a[0], b[0], b[2], a[2], col, fid); m.soup.quad(a[1], b[1], b[3], a[3], col, fid); m.soup.quad(a[2], b[2], b[3], a[3], col, fid);
      fenceM += Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]);
    }
  }
  bump('fenceMetres', Math.round(fenceM));

  // door markers: only entrances on plain-style buildings (sheds, utility buildings, garages). Every other entrance is drawn as a real recessed door
  // by src/buildings.ts (or by the landmark kit), so a marker there would stack a second door on top of it.
  const doorMarkers: { src: 'marker'; bi: number; x: number; z: number; nx: number; nz: number; w: number; h: number; y0: number; protrusion: number; bayW?: undefined }[] = [];
  for (const e of markers) {
    const m = soupFor(e.x, e.z, 'mid'), nx = e.nx, nz = e.nz, tx = -nz, tz = nx;
    const item: DetailItem = { kind: 'entrance', label: `Building ${ENT_NAME[e.kind] ?? 'entrance'}`, id: e.id, osm: 'node', tags: { entrance: ['yes', 'main', 'service', 'emergency', 'exit', 'staircase'][e.kind] ?? 'yes' }, prov: 'osm',
      notes: ['Mapped entrance on a utility-type building; drawn as a generic framed door (frame and leaf are not surveyed).'], x: e.x, z: e.z };
    const fid = m.items.push(item) - 1; bump('entrance');
    const col = rgb(ENT_COL[e.kind] ?? ENT_COL[0]), frame = rgb(0xcfc8b8), hw = e.w / 2, f = 0.1, o1 = 0.02, o2 = 0.04;
    const Q = (u0: number, u1: number, v0: number, v1: number, off: number, k: [number, number, number]) => {
      const P = (u: number, v: number) => [e.x + tx * u + nx * off, e.y0 + v, e.z + tz * u + nz * off];
      m.soup.quad(P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1), k, fid);
    };
    Q(-hw - f, hw + f, 0, e.h + f, o1, frame); Q(-hw, hw, 0, e.h, o2, col);       // frame (2 cm proud of the wall), leaf (4 cm)
    Q(-hw + 0.1, hw - 0.1, e.h * 0.52, e.h - 0.12, o2 + 0.005, rgb(0x2a3942));      // glazed upper panel
    doorMarkers.push({ src: 'marker', bi: e.bi, x: e.x, z: e.z, nx, nz, w: e.w + 2 * f, h: e.h + f, y0: e.y0, protrusion: o2 + 0.005 });
    m.soup.surfaceKind = 0;
  }

  // crossing nodes (highway=crossing): stripes lie parallel to the nearest vehicle road and are laid out across its width.
  // Nodes within 3 m of a mapped crossing way are skipped (that way already carries the stripes).
  const vroad = new NearestLine();
  const roadAt = new Map<string, (typeof world.roads)[number]>();
  for (const r of world.roads) {
    if (PATHS.has(r.hw) || r.hw === 'steps' || r.hw === 'service' && r.w < 4 || r.hw === 'track') continue;
    for (let i = 0; i + 3 < r.pts.length; i += 2) { vroad.add(r.pts[i], r.pts[i + 1], r.pts[i + 2], r.pts[i + 3]); roadAt.set(`${r.pts[i]},${r.pts[i + 1]}`, r); }
  }
  const stopBars = (m: Merge, x: number, z: number, crossingHalfWidth: number, fid: number) => {
    const road = vroad.query(x, z, 3.5);
    if (!road) return;
    const source = roadAt.get(`${road.ax},${road.az}`);
    if (!source || source.bridge || source.w < 5.5 || !/^(primary|secondary|tertiary)$/.test(source.hw)) return;
    for (const sign of [-1, 1]) {
      const px = road.px + road.tx * (crossingHalfWidth + 0.9) * sign;
      const pz = road.pz + road.tz * (crossingHalfWidth + 0.9) * sign;
      flatRibbon(m, [px, pz, px + road.tz * sign * (source.w / 2 - 0.4), pz - road.tx * sign * (source.w / 2 - 0.4)], 0.32, WHITE, 0.22, fid);
    }
  };

  // crossings: zebra stripes along OSM crossing ways
  for (const c of D.crossings) {
    if (c.c === 'unmarked' || c.mk === 'no') continue;
    const m = soupFor(c.pts[0], c.pts[1], 'mid');
    const item: DetailItem = { kind: 'crossing', label: 'Pedestrian crossing', id: c.id, osm: 'way', tags: { highway: 'footway', footway: 'crossing', ...(c.c ? { crossing: c.c } : {}), ...(c.mk ? { 'crossing:markings': c.mk } : {}) }, prov: 'osm', notes: ['Stripe pattern is generic zebra markings along the mapped crossing line.'], x: c.pts[0], z: c.pts[1] };
    const fid = m.items.push(item) - 1; let any = false;
    for (let i = 0; i + 3 < c.pts.length; i += 2) {
      const ax = c.pts[i], az = c.pts[i + 1], bx = c.pts[i + 2], bz = c.pts[i + 3], len = Math.min(30, Math.hypot(bx - ax, bz - az)); if (len < 2) continue;
      const tx = (bx - ax) / Math.hypot(bx - ax, bz - az), tz = (bz - az) / Math.hypot(bx - ax, bz - az), nx = -tz, nz = tx;
      for (let s = 0.7; s < len - 0.4; s += 0.9) {
        const cx = ax + tx * s, cz = az + tz * s, q4 = (u: number, v: number) => { const x = cx + tx * u + nx * v, z = cz + tz * u + nz * v; return [x, hf.heightAt(x, z) + 0.2, z]; };
        m.soup.quad(q4(-0.22, -1.2), q4(0.22, -1.2), q4(0.22, 1.2), q4(-0.22, 1.2), WHITE, fid); any = true;
      }
    }
    if (any) {
      bump('crossing');
      const i = (Math.floor(c.pts.length / 4) - 1) * 2;
      stopBars(m, (c.pts[i] + c.pts[i + 2]) / 2, (c.pts[i + 1] + c.pts[i + 3]) / 2, 1.2, fid);
    } else m.items.pop();
  }

  // Skip nodes already represented by a mapped crossing way.
  const cway = new NearestLine();
  for (const c of D.crossings) for (let i = 0; i + 3 < c.pts.length; i += 2) cway.add(c.pts[i], c.pts[i + 1], c.pts[i + 2], c.pts[i + 3]);
  let nodeMarked = 0, nodeCovered = 0, nodeNoRoad = 0, nodeUnmarked = 0;
  for (const n of D.crossingNodes) {
    const tg = n.tags ?? {};
    if (tg.crossing === 'unmarked' || tg.markings === 'no') { nodeUnmarked++; continue; }
    if (cway.query(n.x, n.z, 3)) { nodeCovered++; continue; }
    const q = vroad.query(n.x, n.z, 12);
    if (!q) { nodeNoRoad++; continue; }
    const rw = Math.max(3, Math.min(14, roadAt.get(`${q.ax},${q.az}`)?.w ?? 6));
    const m = soupFor(n.x, n.z, 'mid');
    const item: DetailItem = { kind: 'crossing', label: 'Pedestrian crossing (node)', id: n.id, osm: 'node', tags: { highway: 'crossing', ...(tg.crossing ? { crossing: tg.crossing } : {}), ...(tg.markings ? { 'crossing:markings': tg.markings } : {}) }, prov: 'osm',
      notes: ['Position is the mapped OSM node. Stripe direction follows the nearest road centreline and the crossing length is that road\'s width, both inferred; real markings are not surveyed.'], x: n.x, z: n.z };
    const fid = m.items.push(item) - 1;
    const tx = q.tx, tz = q.tz, nx = -tz, nz = tx; // t = along the road, n = across it (walking direction)
    for (let s = -rw / 2 + 0.5; s <= rw / 2 - 0.3; s += 0.9) {
      const q4 = (u: number, v: number) => { const x = n.x + tx * u + nx * v, z = n.z + tz * u + nz * v; return [x, hf.heightAt(x, z) + 0.2, z]; };
      m.soup.quad(q4(-1.2, s - 0.22), q4(1.2, s - 0.22), q4(1.2, s + 0.22), q4(-1.2, s + 0.22), WHITE, fid);
    }
    stopBars(m, q.px, q.pz, 1.2, fid);
    bump('crossingNode'); nodeMarked++;
  }
  bump('crossingNodeCovered', nodeCovered); bump('crossingNodeNoRoad', nodeNoRoad); bump('crossingNodeUnmarked', nodeUnmarked);
  void nodeMarked;

  // pitch / court / track markings and parking stripes (layouts inferred from the OSM outline + tags)
  let stalls = 0, lots = 0, pitchesMarked = 0;
  const cars: ParkedCar[] = [];
  const parkingFootprint = (a: (typeof world.areas)[number], x: number, z: number, yaw: number, rng: () => number) => {
    const keep = rng(), variant = Math.floor(rng() * 6), color = CAR_COLORS[Math.floor(rng() * CAR_COLORS.length)];
    if (keep >= 0.4) return;
    const h = Math.sin(yaw), k = Math.cos(yaw);
    for (const [u, v] of [[-1.0, -2.52], [1.0, -2.52], [-1.0, 2.52], [1.0, 2.52]]) {
      const px = x + k * u + h * v, pz = z - h * u + k * v;
      if (!pip(px, pz, a.poly.outer) || a.poly.holes.some(hole => pip(px, pz, hole)) || grid.hit(px, pz, 0.25)) return;
    }
    cars.push({
      x, z, yaw, variant, color,
      item: { kind: 'parkedCar', label: 'Parked car', prov: 'inferred:layout', notes: ['Placed by a seeded occupancy model using the mapped parking outline.'], x, z },
    });
    contactShadows.push({ x, z, radius: 2.0 });
  };
  for (const a of world.areas) {
    if (a.id === 143300298) continue; // SECU has its own field striping.
    const ring = a.poly.outer; if (ring.length < 6) continue;
    if ((a.kind === 'pitch' || a.kind === 'court' || a.kind === 'track') && (a.lei === 'pitch' || a.lei === 'track')) {
      const b = obb(ring); let lines: number[][] | null = null;
      if (a.lei === 'track' && /running/.test(a.sport ?? 'running')) lines = trackLines(ring, b);
      else if (a.lei === 'pitch') lines = sportMarkings(a.sport, b);
      if (!lines) continue;
      const m = soupFor(b.cx, b.cz, 'marks');
      const item: DetailItem = { kind: 'pitchMarkings', label: `${(a.sport ?? 'track').replace(/_/g, ' ')} ${a.lei === 'track' ? 'track' : 'pitch'} markings`, id: a.id, osm: a.o === 'r' ? 'relation' : 'way', tags: { leisure: a.lei!, ...(a.sport ? { sport: a.sport } : {}), ...(a.surface ? { surface: a.surface } : {}) }, prov: 'inferred:layout',
        notes: ['The area and its sport tag are from OSM; the line layout is a standard plan fitted to the outline\'s oriented box, not surveyed.'], x: b.cx, z: b.cz };
      const fid = m.items.push(item) - 1; pitchesMarked++; bump('pitchMarkings');
      for (const l of lines) flatRibbon(m, l, 0.14, WHITE, 0.2, fid);
    } else if (a.kind === 'parking' && (a.parking === 'surface' || (!a.parking && a.surface)) && !NO_STALLS.has(a.parking ?? '')) {
      const b = obb(ring); if (b.hw < 5.5 || b.hl * b.hw * 4 < 250) continue;
      const rng = mulberry32(a.id);
      const stripes = stallStripes(ring, a.poly.holes, b, (x, z) => !!grid.hit(x, z, 0.6),
        (x, z, yaw) => parkingFootprint(a, x, z, yaw, rng));
      if (stripes.length < 3) continue;
      const m = soupFor(b.cx, b.cz, 'mid');
      const item: DetailItem = { kind: 'parkingStripes', label: 'Parking lot stall striping', id: a.id, osm: a.o === 'r' ? 'relation' : 'way', tags: { amenity: 'parking', ...(a.parking ? { parking: a.parking } : {}), ...(a.surface ? { surface: a.surface } : {}), ...(a.cap ? { capacity: String(a.cap) } : {}) }, prov: 'inferred:layout',
        notes: [`The lot outline and tags are from OSM; the ${stripes.length} stall lines (2.6 m bays, 5.2 m deep) are a generated layout, not the real striping.${a.cap ? ` OSM capacity ${a.cap}.` : ''}`], x: b.cx, z: b.cz };
      const fid = m.items.push(item) - 1; lots++; stalls += stripes.length; bump('parkingLots');
      for (const s of stripes) flatRibbon(m, s, 0.1, WHITE, 0.2, fid);
    } else if (a.kind === 'parking' && (a.parking === 'street_side' || a.parking === 'lane')) {
      const b = obb(ring), rng = mulberry32(a.id);
      const parallel = b.hw < 2.65, spacing = parallel ? 6.1 : 2.65;
      const yaw = parallel ? Math.atan2(b.ux, b.uz) : Math.atan2(b.vx, b.vz);
      for (let u = -b.hl + spacing / 2; u < b.hl - spacing / 2; u += spacing) {
        parkingFootprint(a, b.cx + b.ux * u, b.cz + b.uz * u, yaw, rng);
      }
    }
  }
  bump('parkingStallLines', stalls);
  bump('parkedCar', cars.length);
  const parked = buildParkedCars(cars, hf, quality, night.daylight.daylightSky);

  let mergedTris = 0;
  for (const [key, mg] of merges) {
    const [ck, group] = key.split('|'); if (!mg.soup.tris) continue;
    const mesh = new THREE.Mesh(mg.soup.build(), flatMat);
    mesh.userData.items = mg.items; mesh.matrixAutoUpdate = false; mesh.name = 'detail:' + group;
    mergedTris += mg.soup.tris;
    chunks.get(Number(ck))![group as 'far' | 'mid'].push(mesh);
  }
  chunks.forEach((c) => c.far.length && c.far.forEach((o) => root.add(o)));
  chunks.forEach((c) => { c.mid.forEach((o) => root.add(o)); c.near.forEach((o) => root.add(o)); });
  root.traverse((o) => { if (o !== root) o.visible = false; });
  root.add(...parked.meshes);
  if (signs.length) root.add(signFaces(signs, hf));

  // ---- culling ----
  const R = quality.overlays, ranges = { far: R * 1.0, mid: R * 0.6, near: R * 0.4 };
  const frustum = new THREE.Frustum(), vp = new THREE.Matrix4(), lastViewProjection = new THREE.Matrix4();
  let visibleMeshes: THREE.Object3D[] = [];
  function update(camera: THREE.PerspectiveCamera) {
    camera.updateMatrixWorld();
    vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (vp.equals(lastViewProjection)) return;
    lastViewProjection.copy(vp);
    frustum.setFromProjectionMatrix(vp);
    parked.update(camera);
    visibleMeshes = parked.meshes.filter(mesh => mesh.visible);
    chunks.forEach((c) => {
      const d2 = distanceToChunkSquared(c.bounds, camera.position), inView = frustum.intersectsBox(c.bounds);
      for (const g of ['far', 'mid', 'near'] as const) {
        const vis = inView && d2 <= ranges[g] ** 2;
        for (const o of c[g]) { o.visible = vis; if (vis) visibleMeshes.push(o); }
      }
    });
  }

  function raycast(ray: THREE.Raycaster): { distance: number; item: DetailItem } | null {
    const hits = ray.intersectObjects(visibleMeshes.filter((o) => (o as THREE.Mesh).isMesh), false);
    for (const h of hits) {
      const items = h.object.userData.items as DetailItem[];
      if (h.instanceId != null) return { distance: h.distance, item: items[h.instanceId] };
      const fid = (h.object as THREE.Mesh).geometry.getAttribute('fid').getX(h.face!.a);
      return { distance: h.distance, item: items[fid] };
    }
    return null;
  }

  const tris = Object.entries(MODEL_TRIS).reduce((s, [, t]) => s + t, 0);
  const summary = () => {
    let vis = 0, meshes = 0; root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { meshes++; if (o.visible) vis++; } });
    return { counts: { ...counts, scatterLamps: scatter, instances: instanced }, meshes, visibleMeshes: vis, chunks: chunks.size, mergedTris, parkingLots: lots, pitchesMarked, templateTris: tris };
  };
  return { doorMarkers, root, contactShadows, lampPools, update, raycast, summary, counts, scatterLamps: scatter };
}
