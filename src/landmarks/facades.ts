// Replace the generic extrusion of matched Georgian landmark buildings with src/kit facades fitted to the OSM footprint.
// Concave rings are split into rectangular wings (greedy maximal rectangles in the footprint's oriented frame) so each
// wing gets the detailed (convex) facade; convex rings with few vertices are used as they are.
import * as THREE from 'three';
import { georgianPieces, type FacadeParams } from '../kit';
import { batchFacade, facadeInstances, type FacadeShaderOptions } from '../kit/batches';
import { distanceToChunkSquared, withinDistance, type Quality } from '../perf/quality';
import { facadePresets } from '../kit/presets';
import type { Poly } from '../world';
import type { LandmarkMatch } from './match';
import { pip } from '../geo';
import type { PhotoEntry, PhotoIndex } from './photo';

/** Mall-side academic buildings without their own facade record: the generic academic preset (an estimate). */
export const GENERIC_ACADEMIC = new Set(['francis-scott-key-hall', 'marie-mount-hall', 'tydings-hall', 'taliaferro-hall', 'shoemaker-building', 'lefrak-hall']);
/** Named presets: params.height is the documented eave height of the modelled elevation (estimate). */
const PRESET_BY_ID: Record<string, { params: FacadeParams }> = {
  'mckeldin-library': facadePresets.mckeldinLibrary, 'main-administration': facadePresets.mainAdministration, 'memorial-chapel': facadePresets.memorialChapel,
};

/** Landmarks whose footprint the kit's rectangular wings cannot cover: drawn by the generic building path (real walls on the
 *  whole outline, wing roofs, photo brick) with photo-matched overrides and kit attachments (src/landmarks/index.ts). */
export const GENERIC_PATH = new Set(['stamp-student-union']);

export type FacadeKind = 'landmark-hints' | 'generic-academic' | 'photo-only';
export interface FacadeInfo { photo?: string; idx: number; kind: FacadeKind; wings: number; fallback: boolean; baseY: number; topY: number; eave: number; highTris: number; midTris: number }

type P2 = [number, number];
const area2 = (r: number[]) => { let a = 0; for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length; a += r[i] * r[j + 1] - r[j] * r[i + 1]; } return a / 2; };
function isConvex(r: number[]) {
  let sign = 0; const n = r.length / 2;
  for (let i = 0; i < n; i++) {
    const a = i * 2, b = ((i + 1) % n) * 2, c = ((i + 2) % n) * 2;
    const cr = (r[b] - r[a]) * (r[c + 1] - r[b + 1]) - (r[b + 1] - r[a + 1]) * (r[c] - r[b]);
    if (Math.abs(cr) < 1e-6) continue; const s = Math.sign(cr); if (sign && s !== sign) return false; sign = s;
  }
  return true;
}
/** Remove duplicate and near-collinear vertices (keeps shape within ~0.3 m). */
function simplify(r: number[]): number[] {
  const pts: P2[] = []; for (let i = 0; i < r.length; i += 2) pts.push([r[i], r[i + 1]]);
  let changed = true;
  while (changed && pts.length > 3) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i + pts.length - 1) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
      const l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1e-9, d = Math.abs((c[0] - a[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (c[1] - a[1])) / l;
      if (d < 0.3 || Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.3) { pts.splice(i, 1); changed = true; break; }
    }
  }
  return pts.flat();
}

interface Wing { cx: number; cz: number; ring: number[]; area: number } // ring relative to (cx, cz)
function minRect(r: number[]) {
  let best: { a: number; area: number } | null = null;
  for (let i = 0; i < r.length; i += 2) {
    const j = (i + 2) % r.length, a = Math.atan2(r[j + 1] - r[i + 1], r[j] - r[i]), c = Math.cos(a), s = Math.sin(a);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (let k = 0; k < r.length; k += 2) { const u = r[k] * c + r[k + 1] * s, v = -r[k] * s + r[k + 1] * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const area = (u1 - u0) * (v1 - v0); if (!best || area < best.area) best = { a, area };
  }
  return best!.a;
}

export function splitWings(poly: Poly): Wing[] {
  const outer = simplify(poly.outer), A = Math.abs(area2(outer));
  if (poly.holes.length === 0 && outer.length / 2 <= 14 && isConvex(outer)) {
    let cx = 0, cz = 0; const n = outer.length / 2; for (let i = 0; i < outer.length; i += 2) { cx += outer[i] / n; cz += outer[i + 1] / n; }
    return [{ cx, cz, ring: outer.map((v, i) => v - (i % 2 ? cz : cx)), area: A }];
  }
  const a = minRect(outer), c = Math.cos(a), s = Math.sin(a), CELL = 1;
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (let k = 0; k < outer.length; k += 2) { const u = outer[k] * c + outer[k + 1] * s, v = -outer[k] * s + outer[k + 1] * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
  const nu = Math.max(1, Math.ceil((u1 - u0) / CELL)), nv = Math.max(1, Math.ceil((v1 - v0) / CELL));
  const free = new Uint8Array(nu * nv);
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const u = u0 + (i + 0.5) * CELL, v = v0 + (j + 0.5) * CELL, x = u * c - v * s, z = u * s + v * c;
    free[j * nu + i] = pip(x, z, poly.outer) && !poly.holes.some((h) => pip(x, z, h)) ? 1 : 0;
  }
  const wings: Wing[] = [], minArea = Math.max(40, A * 0.06);
  for (let iter = 0; iter < 6; iter++) {
    // largest all-free axis-aligned rectangle (histogram method)
    const h = new Int32Array(nu); let best = { area: 0, i0: 0, i1: 0, j0: 0, j1: 0 };
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) h[i] = free[j * nu + i] ? h[i] + 1 : 0;
      const st: number[] = [];
      for (let i = 0; i <= nu; i++) {
        const cur = i === nu ? 0 : h[i];
        while (st.length && h[st[st.length - 1]] >= cur) {
          const top = st.pop()!, hh = h[top], left = st.length ? st[st.length - 1] + 1 : 0, ar = hh * (i - left);
          if (ar > best.area) best = { area: ar, i0: left, i1: i, j0: j - hh + 1, j1: j + 1 };
        }
        st.push(i);
      }
    }
    if (best.area * CELL * CELL < minArea) break;
    for (let j = best.j0; j < best.j1; j++) for (let i = best.i0; i < best.i1; i++) free[j * nu + i] = 0;
    const ua = u0 + best.i0 * CELL, ub = u0 + best.i1 * CELL, va = v0 + best.j0 * CELL, vb = v0 + best.j1 * CELL;
    const W = (u: number, v: number): P2 => [u * c - v * s, u * s + v * c];
    const cen = W((ua + ub) / 2, (va + vb) / 2);
    const corners = [W(ua, va), W(ub, va), W(ub, vb), W(ua, vb)];
    wings.push({ cx: cen[0], cz: cen[1], ring: corners.flatMap((p) => [p[0] - cen[0], p[1] - cen[1]]), area: best.area * CELL * CELL });
    if (wings.reduce((t, w) => t + w.area, 0) > A * 0.93) break;
  }
  if (!wings.length) { const o = outer; let cx = 0, cz = 0; const n = o.length / 2; for (let i = 0; i < o.length; i += 2) { cx += o[i] / n; cz += o[i + 1] / n; } return [{ cx, cz, ring: o.map((v, i) => v - (i % 2 ? cz : cx)), area: A }]; }
  return wings.sort((x, y) => y.area - x.area);
}

const bearingTo = (fromX: number, fromZ: number, toX: number, toZ: number) => ((Math.atan2(toX - fromX, -(toZ - fromZ)) * 180) / Math.PI + 360) % 360;
function triangles(group: THREE.Group) {
  let total = 0;
  group.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    total += (object.geometry.index?.count ?? object.geometry.getAttribute('position').count) / 3;
  });
  return total;
}

export function facadeKind(m: LandmarkMatch, photo?: PhotoIndex): FacadeKind | null {
  const l = m.landmark;
  if (!m.building || !m.primary || m.building.hidden || l.kind !== 'building') return null;
  if (GENERIC_PATH.has(l.id) || photo?.byBuilding.get(m.building.idx)?.kind === 'shader') return null;
  if (photo?.kit.has(m.building.idx)) return 'landmark-hints';
  if (l.facadeHints && (l.facadeHints.bays || PRESET_BY_ID[l.id])) return 'landmark-hints';
  if (GENERIC_ACADEMIC.has(l.id)) return 'generic-academic';
  return null;
}

export function buildFacades(geom: Map<number, { baseY: number; topY: number }>, matches: LandmarkMatch[], quality: Quality, photo?: PhotoIndex, buildingsByIdx?: (idx: number) => import('../world').Building, shader?: FacadeShaderOptions) {
  const root = new THREE.Group(); root.name = 'landmark-facades';
  const pickables: THREE.Object3D[] = [], infos: FacadeInfo[] = [];
  const instances = facadeInstances();
  const facades: { high: THREE.Group; mid: THREE.Group; bounds: THREE.Box3; near?: boolean; within?: boolean }[] = [];
  type Item = { m?: LandmarkMatch; b: import('../world').Building; kind: FacadeKind; photo?: PhotoEntry };
  const items: Item[] = [];
  for (const m of matches) { const kind = facadeKind(m, photo); if (kind) items.push({ m, b: m.building!, kind, photo: photo?.kit.get(m.building!.idx) }); }
  for (const idx of photo?.photoOnly ?? []) if (buildingsByIdx) items.push({ b: buildingsByIdx(idx), kind: 'photo-only', photo: photo!.kit.get(idx) });
  for (const { m, b, kind, photo: pe } of items) {
    const g = geom.get(b.idx); if (!g) continue;
    const l = m?.landmark;
    const baseHints: FacadeParams = kind === 'photo-only' ? {} : kind === 'landmark-hints' ? (l!.facadeHints ?? {}) : { ...facadePresets.academic.params };
    // Photo-matched parameters (data/landmarks/photo-match.json) override the landmark hints / generic preset.
    const hints: FacadeParams = { ...baseHints, ...(pe?.params ?? {}) };
    if (pe?.params && 'cupola' in pe.params && pe.params.cupola === false) hints.cupola = false;
    const lid = l?.id ?? pe?.id ?? '';
    // McKeldin's OSM height (7 levels) covers the whole complex; the Mall elevation uses the preset's eave height. Other buildings follow their own heights.
    const preset = lid === 'mckeldin-library' ? PRESET_BY_ID[lid] : undefined;
    const poly = b.polys.slice().sort((p, q) => Math.abs(area2(q.outer)) - Math.abs(area2(p.outer)))[0];
    const wings = splitWings(poly);
    // The portico, cupola or steeple go on the largest wing, unless the photos give a front bearing: then on the wing that
    // reaches furthest that way (the Chapel's east nave end, not its larger transept).
    const fb = hints.frontBearing;
    const entranceWing = fb === undefined || wings.length < 2 ? wings[0] : wings.filter((w) => w.area >= wings[0].area * .5).reduce((best, w) => {
      const dx = Math.sin(fb * Math.PI / 180), dz = -Math.cos(fb * Math.PI / 180);
      return w.cx * dx + w.cz * dz > best.cx * dx + best.cz * dz ? w : best;
    });
    // One window rhythm for the whole building: the entrance wing's front divided into the photo/hint bays (otherwise a short
    // wing divides its own short front into the same number of bays and packs its windows).
    if (!hints.windowSpacing && hints.bays) {
      let longest = 0; const r = entranceWing.ring;
      for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length; longest = Math.max(longest, Math.hypot(r[j] - r[i], r[j + 1] - r[i + 1])); }
      hints.windowSpacing = Math.min(3.8, Math.max(2.6, longest / hints.bays));
    }
    const ggroup = new THREE.Group(); ggroup.name = `facade:${lid}`;
    const highWings = new THREE.Group(), midWings = new THREE.Group();
    let eave = 0, fallback = false;
    wings.forEach(w => {
      const span = Math.min(...[0, 1].map((k) => { let a = Infinity, z = -Infinity; for (let i = 0; i < w.ring.length; i += 2) { a = Math.min(a, w.ring[i + k]); z = Math.max(z, w.ring[i + k]); } return z - a; }));
      const rise = Math.min(6.5, span * 0.34); // about 34 degrees: a slate roof that reads from the ground
      // OSM `height` includes the roof; `levels`/inferred heights describe the walls. Named presets carry their own documented eave height.
      const totalTagged = b.heightSource === 'osm:height' || b.heightSource.startsWith('landmark:');
      const photoFloors = pe?.params?.floors && !pe.params.height && !totalTagged ? pe.params.floors * (hints.floorHeight ?? 3.6) : undefined;
      const wall = hints.height ?? preset?.params.height ?? photoFloors ?? (totalTagged ? b.height - rise : b.height);
      const h = Math.max(4, wall);
      const floorsHint = hints.floors && h / hints.floors >= 3 && h / hints.floors <= (hints.arched ? 12 : 4.6) ? hints.floors : Math.max(1, Math.round(h / 3.5)); // arched: one tall storey (a chapel nave)
      const params: FacadeParams = { ...hints, height: h, floors: floorsHint };
      if ((kind === 'generic-academic' && !pe) || (kind === 'photo-only' && params.frontBearing === undefined)) params.frontBearing = bearingTo(w.cx, w.cz, Math.max(-244, Math.min(216, w.cx)), 0); // face the Mall axis (z = 0 between McKeldin and Main Admin)
      if (w !== entranceWing) { params.portico = false; params.cupola = false; params.chimneys = 0; params.dormers = 0; }
      const ring: THREE.Vector2[] = [];
      for (let i = 0; i < w.ring.length; i += 2) ring.push(new THREE.Vector2(w.ring[i], w.ring[i + 1]));
      const highWing = georgianPieces(ring, { ...params, lod: 'high' });
      const midWing = georgianPieces(ring, { ...params, lod: 'mid' });
      highWing.position.set(w.cx, g.baseY, w.cz);
      midWing.position.copy(highWing.position);
      highWings.add(highWing);
      midWings.add(midWing);
      fallback ||= Boolean(highWing.userData.kitFallback);
      eave = Math.max(eave, h);
    });
    const bounds = new THREE.Box3().setFromObject(highWings);
    const highTris = triangles(highWings), midTris = triangles(midWings);
    const high = new THREE.Group();
    high.visible = false;
    const opts = shader && { ...shader, baseY: g.baseY, seed: b.idx % 997 };
    high.add(batchFacade(highWings, true, piece => instances.add(piece, high), opts));
    const mid = batchFacade(midWings, false, undefined, opts);
    mid.traverse(object => { object.userData.bid = b.idx; });
    // The simplified shell stays raycastable at every LOD, including between render frames.
    pickables.push(mid);
    ggroup.add(high, mid);
    root.add(ggroup);
    facades.push({ high, mid, bounds });
    g.topY = bounds.max.y;
    infos.push({ idx: b.idx, kind, wings: wings.length, fallback, baseY: g.baseY, topY: g.topY, eave, highTris, midTris, photo: pe?.id });
  }
  const updateInstances = instances.build(root);
  function update(position: THREE.Vector3, frustum: THREE.Frustum) {
    let instancesChanged = false;
    for (const facade of facades) {
      const d2 = distanceToChunkSquared(facade.bounds, position);
      facade.near = withinDistance(d2, quality.facadeDetail, facade.near);
      facade.within = withinDistance(d2, quality.far, facade.within);
      const visible = facade.within && frustum.intersectsBox(facade.bounds);
      const showHigh = visible && facade.near;
      instancesChanged ||= facade.high.visible !== showHigh;
      facade.high.visible = showHigh;
      facade.mid.visible = visible && !facade.near;
    }
    if (instancesChanged) updateInstances();
  }
  return { root, pickables, infos, update };
}
