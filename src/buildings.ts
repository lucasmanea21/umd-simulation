// Extruded building footprints, merged per chunk with a per-vertex building index (`bid`) for picking.
import * as THREE from 'three';
import type { Building, Poly, Ring, World } from './world';
import { Heightfield } from './heightfield';
import { NearestLine } from './detail/layout';
import { chunkKey, mulberry32, pip, triangulate } from './geo';
import type { BSoup } from './buildings/soup';
import { BuildingChunk } from './buildings/chunk';
import { offsetVertices, sweepBand, type RingEdge } from './buildings/trim';
import { pitchedRoof, type RoofWing } from './buildings/roofs';
import { wallGrade } from './buildings/grade';
import { entrySteps } from './buildings/entry';
import { addPavilion } from './buildings/pavilion';
import { addGarageBay, addSash, RECESSED_WALL, sashSize } from './buildings/windows';
import { ASPHALT_SHINGLE, BUFF_BRICK, FLAT_ROOF, SLATE, TRIM_WHITE, UMD_BRICK, clampColour, pickWeighted } from './buildings/palette';
import { SUN_SHADOW_RADIUS, type Quality } from './perf/quality';

const BRICKS = [0x8e3b2f, 0x9b4637, 0x80352a, 0xa1503b, 0x8a4033];
const NAMED: Record<string, number> = { red: 0xa0453a, white: 0xeeeeee, grey: 0x9a9a9a, gray: 0x9a9a9a, black: 0x333333, brown: 0x7a5a42, beige: 0xd8c9a8, yellow: 0xd9c46a, tan: 0xc8ad85, cream: 0xefe6cc, blue: 0x6f8fb0, green: 0x6f9a70, orange: 0xc77b42, silver: 0xc0c4c8, maroon: 0x7a2a2a, brick: 0x9b4637, stone: 0xb9b2a2 };
function parseColour(s?: string): number | null {
  if (!s) return null; const v = s.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(v)) return parseInt(v.slice(1), 16);
  if (/^#[0-9a-f]{3}$/.test(v)) return parseInt(v.slice(1).replace(/./g, (c) => c + c), 16);
  return NAMED[v] ?? null;
}
const MATERIAL_COL: Record<string, number> = { brick: 0x944437, concrete: 0xb5b2aa, glass: 0x8fb0c4, stone: 0xb9b2a2, wood: 0x9a7b55, metal: 0xaab0b6, plaster: 0xd9d0c0, sandstone: 0xc9b48a };
const LIGHT_TYPES: Record<string, number> = {
  parking: 0xb7b4ac, garage: 0xa9a59c, garages: 0xa9a59c, carport: 0xa9a59c, shed: 0xa89a82, stadium: 0xc9c5bc, sports_hall: 0xc2beb4, sports_centre: 0xc2beb4, grandstand: 0xbdb9b0,
  commercial: 0xd9d0c0, retail: 0xd9d0c0, supermarket: 0xd9d0c0, industrial: 0xb8b6b0, warehouse: 0xb8b6b0, house: 0xd6c9b0, detached: 0xd6c9b0, semidetached_house: 0xd6c9b0, terrace: 0xc9b99a,
  greenhouse: 0xb5d1cc, roof: 0xb0aaa0, hut: 0xa89a82, service: 0xb0aaa0, kiosk: 0xc4b89f,
};
export function buildingColour(b: Building, rnd: () => number): { wall: number; roof: number } {
  const own = parseColour(b.colour) ?? (b.material ? MATERIAL_COL[b.material] : undefined) ?? null;
  const wall = own ?? LIGHT_TYPES[b.type] ?? BRICKS[Math.floor(rnd() * BRICKS.length)];
  const rc = parseColour(b.roof?.colour) ?? (b.roof?.material ? ({ metal: 0x8d9298, tile: 0x8a4b3a, roof_tiles: 0x8a4b3a, slate: 0x4f5359, concrete: 0xa7a59f, tar_paper: 0x4b4b4e, asphalt: 0x55565a } as Record<string, number>)[b.roof.material] : undefined) ?? null;
  return { wall, roof: rc ?? 0x66666a };
}

/** Min-area oriented bounding rectangle of a ring (brute force over edge directions). */
function obb(r: number[]) {
  let best: { a: number; area: number; minU: number; maxU: number; minV: number; maxV: number } | null = null;
  for (let i = 0; i < r.length; i += 2) {
    const j = (i + 2) % r.length, a = Math.atan2(r[j + 1] - r[i + 1], r[j] - r[i]), c = Math.cos(a), s = Math.sin(a);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (let k = 0; k < r.length; k += 2) { const u = r[k] * c + r[k + 1] * s, v = -r[k] * s + r[k + 1] * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const area = (u1 - u0) * (v1 - v0);
    if (!best || area < best.area) best = { a, area, minU: u0, maxU: u1, minV: v0, maxV: v1 };
  }
  return best!;
}
const ringArea = (r: number[]) => { let a = 0; for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length; a += r[i] * r[j + 1] - r[j] * r[i + 1]; } return Math.abs(a) / 2; };

/** Per-building facade override (photo-matched shader entries, campus style presets). Values are estimates. */
export interface BuildingOverride { style: number; wallHex: number; floors: number | null; bayTarget: number; noDoors?: boolean; roof?: 'hip' | 'gable' | 'shed' | 'gambrel' | 'flat';
  height?: number;
  roofRise?: number;
  roofWings?: RoofWing[];
  roofHex?: number;
  gableHex?: number;
  parapet?: number;
  dormerSpacing?: number;
  /** Leave short return walls unfenestrated when they are blank in the reference. */
  blankEndsBelow?: number;
  pattern?: FacadePattern;
  /** Paint a frontage with a different wall module, using an outward unit normal in world x/z. */
  sides?: WallFinish[];
  /** Direction toward the field for a mapped stand. */
  seatsToward?: [number, number];
  /** Distance-limited details such as entrances are specified separately. */
  photoDetails?: boolean;
  /** No generic door within r metres of (x, z), e.g. behind a portico attachment. */
  avoidDoors?: [number, number, number][];
  /** Force dormers on (true) or off (false) on a pitched roof. */
  dormers?: boolean;
  /** Cut nearby openings with physical reveals when the tier allows it. */
  recessedWindows?: boolean }

export interface WallFinish {
  normal: [number, number]; style: number; wallHex: number; bayTarget: number; pattern?: FacadePattern;
  /** Optional world x/z rectangle for buildings with different finishes along one frontage. */
  within?: [number, number, number, number];
}

// Packed above the door bay and corner flags in aFacB.x. Keep in sync with the facade shader.
export const FACADE_PATTERNS = { 'small-sash': 1, 'limestone-base': 2, 'arched-base': 3, 'paired-sash': 4,
  'vertical-glass': 5, 'cream-attic': 6, 'panel-slots': 7, 'stone-bands': 8, 'tall-sash': 9, 'glass-fins': 10,
  'precast-piers': 11, 'brick-podium': 12, 'brick-deck': 13, 'dark-shutters': 14, 'sparse-openings': 15 } as const;
export type FacadePattern = keyof typeof FACADE_PATTERNS;

export interface BuildingIndex { list: Building[]; byIdx: Building[] }
export interface Collider { b: Building; poly: Poly; x0: number; x1: number; z0: number; z1: number; baseY: number; topY: number; walkUnder?: boolean }

/** Facade style ids understood by src/materials/facade.ts. */
const S = { trad: 0, modern: 1, precast: 2, glass: 3, garage: 4, flat: 5, shingle: 6, equip: 7, brick: 8, plain: 9, hedge: 10, copperGlass: 11, creamBrick: 12, dorm: 13, trimStone: 14, siding: 15 } as const;
const SMALL = /^(shed|hut|service|kiosk|roof|carport|greenhouse|garage|garages|barn|cabin|toilets|transformer_tower)$/;
const HOUSE = /^(house|detached|semidetached_house|terrace|bungalow|residential)$/;

/** Generic façade style for a building without a landmark/kit model. The choice is a seeded estimate, not surveyed. */
export function genericStyle(b: Building, area: number, rnd: () => number): number {
  if (/^(parking|garage|garages)$/.test(b.type) || /parking garage|parking deck/i.test(b.name ?? '')) {
    return area > 400 && b.height > 4.8 ? S.garage : S.siding;
  }
  if (b.material === 'glass') return S.glass;
  if (SMALL.test(b.type) || area < 45 || b.height < 2.8) {
    if (b.material === 'brick') return S.brick;
    return b.material === 'concrete' || b.type === 'roof' || b.part || b.name ? S.trimStone : S.siding;
  }
  if (b.type === 'dormitory' || (b.type === 'residential' && / hall$/i.test(b.name ?? ''))) return S.dorm;
  if (HOUSE.test(b.type)) return b.material === 'wood' || b.material === 'plaster' ? S.siding : S.trad;
  if (b.material === 'concrete' || b.material === 'stone' || b.material === 'plaster') return S.precast;
  if (/warehouse|industrial|metal|steel/.test(b.type + ' ' + (b.material ?? ''))) return S.precast;
  if (/south campus commons|pyon.chen|johnson.whittle|yahentamitsi|prince frederick/i.test(b.name ?? '')) return S.modern;
  const r = rnd();
  // A curtain-wall (glass) look needs a reason: an explicit glass material, or an office/commercial type of tower scale. Untagged `building=yes`/
  // `university` outlines (e.g. Cole Field House, a 41 m, 23,700 m2 arena outline) used to get it from a coin flip and read as a phantom glass tower.
  if (/^(office|commercial|hotel|retail)$/.test(b.type) && area > 1500 && area < 9000 && b.height >= 12 && r < 0.5) return S.glass;
  if (area > 9000 || /arena|field ?house|stadium|coliseum|gym/i.test(b.name ?? '')) return S.precast;
  if (r < 0.5) return S.trad;
  if (r < 0.8) return S.modern;
  return S.precast;
}

/** Add an oriented box to the soup. `style` selects the shader branch; side faces get metre UVs for brick. */
function addBox(s: BSoup, cx: number, y0: number, cz: number, sx: number, sy: number, sz: number, ang: number, rgb: number[], bid: number, style: number, seed = 0) {
  const c = Math.cos(ang), n = Math.sin(ang);
  const P = (lx: number, ly: number, lz: number) => [cx + lx * c - lz * n, y0 + ly, cz + lx * n + lz * c];
  const hx = sx / 2, hz = sz / 2;
  const fac = [1, 3, sy, style, -1, seed, 0];
  const quad = (a: number[], b: number[], c2: number[], d: number[], w: number) => {
    s.tri(a, b, c2, rgb[0], rgb[1], rgb[2], bid, [0, 0, w, 0, w, sy], false, fac); s.tri(a, c2, d, rgb[0], rgb[1], rgb[2], bid, [0, 0, w, sy, 0, sy], false, fac);
  };
  quad(P(-hx, 0, hz), P(hx, 0, hz), P(hx, sy, hz), P(-hx, sy, hz), sx);
  quad(P(hx, 0, -hz), P(-hx, 0, -hz), P(-hx, sy, -hz), P(hx, sy, -hz), sx);
  quad(P(hx, 0, hz), P(hx, 0, -hz), P(hx, sy, -hz), P(hx, sy, hz), sz);
  quad(P(-hx, 0, -hz), P(-hx, 0, hz), P(-hx, sy, hz), P(-hx, sy, -hz), sz);
  const t = [P(-hx, sy, hz), P(hx, sy, hz), P(hx, sy, -hz), P(-hx, sy, -hz)];
  s.tri(t[0], t[1], t[2], rgb[0], rgb[1], rgb[2], bid, undefined, true, fac); s.tri(t[0], t[2], t[3], rgb[0], rgb[1], rgb[2], bid, undefined, true, fac);
}


// ---------------------------------------------------------------------------------------------------------------------------------------
// Doors. One door per wall at most, centred in a window bay of the ground floor (so windows stay clear), sitting on the terrain at that wall
// (not at the lowest ground under the building), on a footprint edge, facing out. Positions come from OSM entrance nodes snapped to the nearest
// wall; a building without any mapped entrance gets one inferred door on its street/path-facing wall. Doors are real geometry: the wall is cut
// around the opening and reveals + a framed leaf sit DOOR_DEPTH behind the facade plane, so nothing protrudes and nothing z-fights.
const DOOR_DEPTH = 0.28;
interface Wall { ri: number; i: number; px: number; pz: number; qx: number; qz: number; len: number; ux: number; uz: number; nx: number; nz: number; nBays: number; bayW: number; finish?: WallFinish }
interface Door { u: number; w: number; h: number; y0: number; bay: number; double: boolean; kind: 'osm' | 'inferred'; osmId?: number; rank: number }
export interface DoorRecord { src: 'shader'; bi: number; x: number; z: number; nx: number; nz: number; w: number; h: number; y0: number; bayW: number; wallTop: number; protrusion: number; recess: number; kind: string; osmId: number | null; double: boolean; ground: number }
export interface DoorMarker { id: number; kind: number; bi: number; x: number; z: number; nx: number; nz: number; y0: number; w: number; h: number }
const REJ = { sameWall: 0, fit: 0, short: 0, narrow: 0, corner: 0, lowFloor: 0, ground: 0, top: 0 };
export const doorRejects = REJ;
const KIND_RANK = [3, 5, 2, 1, 1.5, 0]; // entrance kinds: yes, main, service, emergency, exit, staircase

function snapEntrance(walls: Wall[][], e: { x: number; z: number }) {
  let best: { wl: Wall; u: number; d: number; x: number; z: number } | null = null;
  for (const r of walls) for (const wl of r) {
    const t = (e.x - wl.px) * wl.ux + (e.z - wl.pz) * wl.uz, u = Math.max(0, Math.min(wl.len, t)), x = wl.px + wl.ux * u, z = wl.pz + wl.uz * u, d = Math.hypot(e.x - x, e.z - z);
    if (!best || d < best.d) best = { wl, u, d, x, z };
  }
  return best && best.d <= 1.6 ? best : null;
}

function planDoors(walls: Wall[][], ents: { id: number; x: number; z: number; kind: number }[], o: { hf: Heightfield; bottom: number; wallH0: number; floorH: number; campus: boolean; polyArea: number; big: boolean; house: boolean; roads: NearestLine; isPart: boolean; avoid?: [number, number, number][] }) {
  const doors = new Map<Wall, Door>(), handled: number[] = []; let rejected = 0;
  const make = (wl: Wall, u: number, kind: number, osmId?: number): Door | null => {
    if (wl.len < 3.2) { REJ.short++; return null; }
    if (o.avoid?.some(([x, z, r]) => Math.hypot(wl.px + wl.ux * u - x, wl.pz + wl.uz * u - z) < r)) { REJ.fit++; return null; }
    const bay = Math.max(0, Math.min(wl.nBays - 1, Math.floor(u / wl.bayW))), uc = (bay + 0.5) * wl.bayW;
    const wantDouble = (o.big || kind === 1) && !o.house && wl.bayW - 0.4 >= 2.0;
    const w = Math.min(wantDouble ? 2.2 : o.house ? 1.0 : 1.2, wl.bayW - 0.4); if (w < 1.0) { REJ.narrow++; return null; }
    if (uc - w / 2 < 0.3 || uc + w / 2 > wl.len - 0.3) { REJ.corner++; return null; }
    const g = o.hf.heightAt(wl.px + wl.ux * uc, wl.pz + wl.uz * uc), vo = g - o.bottom + (o.isPart ? 0 : 0.10);
    const h = Math.min(wantDouble && w > 1.5 ? 2.6 : 2.5, Math.max(0, o.floorH - 0.45));
    if (h < 2.2) { REJ.lowFloor++; return null; } if (vo < -0.045) { REJ.ground++; return null; } if (Math.max(vo, 0) + h > o.wallH0 - 0.4) { REJ.top++; return null; }
    return { u: uc, w, h, y0: o.bottom + Math.max(0, vo), bay, double: w > 1.5, kind: osmId != null ? 'osm' : 'inferred', osmId, rank: osmId != null ? KIND_RANK[kind] ?? 1 : 0 };
  };
  for (const e of ents) {
    if (e.kind === 5) continue; // stairs are not doors
    const m = snapEntrance(walls, e); if (!m) continue;
    handled.push(e.id);
    const d = make(m.wl, m.u, e.kind, e.id); if (!d) { rejected++; REJ.fit++; continue; }
    const cur = doors.get(m.wl); if (!cur || d.rank > cur.rank) { doors.set(m.wl, d); if (cur) { rejected++; REJ.sameWall++; } } else { rejected++; REJ.sameWall++; }
  }
  if ((!doors.size || o.campus) && !o.isPart && o.polyArea >= 150) {
    const cands: { wl: Wall; u: number; score: number }[] = [];
    for (const wl of walls[0] ?? []) {
      if (wl.len < 6 || doors.has(wl)) continue;
      const samples = o.campus ? [0.25, 0.5, 0.75] : [0.5];
      for (const f of samples) {
        const u = (Math.floor(f * wl.nBays) + 0.5) * wl.bayW;
        const x = wl.px + wl.ux * u, z = wl.pz + wl.uz * u;
        const q = o.roads.query(x + wl.nx * 2, z + wl.nz * 2, 24);
        if (!q || (q.px - x) * wl.nx + (q.pz - z) * wl.nz < -0.6) continue;
        const towardWall = Math.abs(q.tx * wl.nx + q.tz * wl.nz);
        const approach = towardWall > 0.56 && q.d < 5;
        if (doors.size && !approach) continue;
        if ([...doors].some(([w, d]) => Math.hypot(w.px + w.ux * d.u - x, w.pz + w.uz * d.u - z) < 6)) continue;
        cands.push({ wl, u, score: q.d - Math.min(wl.len, 30) * 0.045 - (approach ? 4 : 0) });
      }
    }
    cands.sort((a, b) => a.score - b.score);
    let placed = false;
    for (const { wl, u } of cands.slice(0, 6)) {
      const d = make(wl, u, 1);
      if (d) { doors.set(wl, d); placed = true; break; }
    }
    if (!placed && cands.length) rejected++;
  }
  return { doors, handled, rejected };
}

type V3 = [number, number, number];
const DOOR_COLOURS = [0x2f4a3b, 0x33395a, 0x6a2c2c, 0x3d3a36, 0x6f5233, 0x24404f];
/** Reveals (jambs, head, sill) and a framed leaf (painted wood with panels, or dark-framed glass with a transom) behind the facade plane. */
function addDoor(s: BSoup, wl: Wall, d: Door, vo: number, bottom: number, bid: number, style: number, seed: number) {
  const fac = [1, 3, 3, S.plain, -1, 0, 0];
  const at = (u: number, v: number, depth: number): V3 => [wl.px + wl.ux * u - wl.nx * depth, bottom + v, wl.pz + wl.uz * u - wl.nz * depth];
  // quad with a guaranteed facing direction (dx,dy,dz)
  const quad = (a: V3, b: V3, c: V3, e: V3, rgb: number[], fx: number, fy: number, fz: number) => {
    const nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (nx * fx + ny * fy + nz * fz < 0) { [b, e] = [e, b]; }
    s.tri(a, b, c, rgb[0], rgb[1], rgb[2], bid, undefined, false, fac); s.tri(a, c, e, rgb[0], rgb[1], rgb[2], bid, undefined, false, fac);
  };
  const uL = d.u - d.w / 2, uR = d.u + d.w / 2, v0 = vo, v1 = vo + d.h, D = DOOR_DEPTH;
  const stone = style === S.trad ? [0.78, 0.74, 0.66] : [0.62, 0.61, 0.58];
  const ux = wl.ux, uz = wl.uz, nx = wl.nx, nz = wl.nz;
  quad(at(uL, v0, 0), at(uL, v0, D), at(uL, v1, D), at(uL, v1, 0), stone, ux, 0, uz);       // left reveal faces into the opening (+u)
  quad(at(uR, v0, 0), at(uR, v0, D), at(uR, v1, D), at(uR, v1, 0), stone, -ux, 0, -uz);      // right reveal
  quad(at(uL, v1, 0), at(uR, v1, 0), at(uR, v1, D), at(uL, v1, D), stone, 0, -1, 0);         // head
  quad(at(uL, v0, 0), at(uR, v0, 0), at(uR, v0, D), at(uL, v0, D), [0.5, 0.49, 0.47], 0, 1, 0); // threshold / sill
  // leaf plane sits at depth D; every layer faces outward
  const L = (u0: number, u1: number, w0: number, w1: number, depth: number, rgb: number[]) => quad(at(u0, v0 + w0, depth), at(u1, v0 + w0, depth), at(u1, v0 + w1, depth), at(u0, v0 + w1, depth), rgb, nx, 0, nz);
  const glassy = style !== S.trad;
  const hex = glassy ? 0x2b2f33 : DOOR_COLOURS[Math.floor((((seed * 2654435761) >>> 0) % 997) / 997 * DOOR_COLOURS.length)];
  const frame = new THREE.Color(hex).toArray();
  const light = frame.map((c) => Math.min(1, c * 1.45 + 0.05)), glass = [0.16, 0.22, 0.27], sky = [0.34, 0.45, 0.53];
  const dep = D - 0.02, th = d.h * 0.2;                       // transom height
  L(uL, uR, 0, d.h, D, frame);                                // whole leaf in the frame colour
  const m = 0.09, bar = 0.05, leaves = d.double ? 2 : 1, lw = d.w / leaves;
  L(uL + m, uR - m, d.h - th + bar, d.h - m, dep, glass);      // transom glass
  for (let k = 0; k < leaves; k++) {
    const a = uL + k * lw + m, b2 = uL + (k + 1) * lw - m, top = d.h - th - m;
    if (glassy) { L(a, b2, 0.95, top, dep, glass); L(a + 0.05, b2 - 0.05, top - 0.1, top - 0.02, dep, sky); L(a, b2, 0.12, 0.8, dep, light); }
    else { const mid = 0.9 + (top - 0.9) * 0.5; L(a + 0.05, b2 - 0.05, 0.14, 0.78, dep, light); L(a + 0.05, b2 - 0.05, 0.92, mid - 0.03, dep, light); L(a + 0.05, b2 - 0.05, mid + 0.03, top - 0.06, dep, light); }
  }
  if (leaves === 2) L(d.u - 0.02, d.u + 0.02, 0.0, d.h - th, dep - 0.005, frame);
}

const buildingDetail = {
  low:    { windows: 0,  rows: 0, garage: 0,  roof: 40,  dormers: 3, chimneys: 1, units: 1, steps: 22, risers: 2, hedge: 34 },
  mobile: { windows: 0,  rows: 0, garage: 0,  roof: 45,  dormers: 3, chimneys: 1, units: 1, steps: 25, risers: 2, hedge: 38 },
  med:    { windows: 35, rows: 1, garage: 45, roof: 70,  dormers: 6, chimneys: 2, units: 2, steps: 38, risers: 4, hedge: 55 },
  high:   { windows: 65, rows: 2, garage: 75, roof: 115, dormers: 9, chimneys: 2, units: 4, steps: 65, risers: 4, hedge: 90 },
} as const;

/** `skip`: building indices drawn elsewhere (landmark facades). They keep their collider, ground/top heights and picking id. */
export function buildBuildings(world: World, hf: Heightfield, material: THREE.Material, quality: Quality, skip: ReadonlySet<number> = new Set(), avoid: (x: number, z: number) => boolean = () => false, overrides: ReadonlyMap<number, BuildingOverride> = new Map()) {
  const detail = buildingDetail[quality.name];
  const soups = new Map<string, BuildingChunk>();
  const soup = (x: number, z: number) => { const k = chunkKey(x, z); return soups.get(k) ?? soups.set(k, new BuildingChunk()).get(k)!; };
  const colliders: Collider[] = [];
  const geom = new Map<number, { baseY: number; topY: number }>();
  const C = (hex: number, k = 1) => { const c = new THREE.Color(hex); return [c.r * k, c.g * k, c.b * k]; };
  let rendered = 0, inferred = 0;
  const info = new Map<number, { style: number; roof: string; parapet: boolean; hedge: boolean }>();
  const stats = { styles: Array<number>(16).fill(0), recessedWindows: 0, doorLandings: 0, garageBays: 0, dormers: 0, pavilions: 0, hedges: 0, parapets: 0, rooftopUnits: 0, chimneys: 0, doors: 0, doorsOsm: 0, doorsInferred: 0, doorsRejected: 0, doorsRejectedSameWall: 0, doorsRejectedFit: 0, pitchedInferred: 0 };
  const doorsOut: DoorRecord[] = [], doorsHandled = new Set<number>(), markers: DoorMarker[] = [];
  const crowns = new Map<number, { x: number; y: number; z: number; ax: number; az: number }>();
  const roads = new NearestLine(); for (const r of world.roads) if (r.hw !== 'steps') for (let i = 0; i + 3 < r.pts.length; i += 2) roads.add(r.pts[i], r.pts[i + 1], r.pts[i + 2], r.pts[i + 3]);
  const entrancesByBuilding = new Map<number, { id: number; x: number; z: number; kind: number }[]>();
  for (const e of world.detail?.entrances ?? []) (entrancesByBuilding.get(e.building) ?? entrancesByBuilding.set(e.building, []).get(e.building)!).push(e);

  for (const b of world.buildings) {
    if (b.hidden) continue;
    rendered++; if (b.heightSource === 'inferred:default') inferred++;
    const rnd = mulberry32(b.id >>> 0);
    const col = buildingColour(b, rnd);
    const bigArea = b.polys.reduce((a, p) => a + ringArea(p.outer), 0);
    const ov = overrides.get(b.id);
    const style = skip.has(b.idx) ? S.plain : ov ? ov.style : genericStyle(b, bigArea, rnd);
    // Brick palette applies where no explicit colour/material tag exists; concrete/glass styles use their own light/tinted base.
    const brickStyle = style === S.trad || style === S.modern || style === S.dorm || style === S.creamBrick;
    const tagged = !!ov || parseColour(b.colour) != null || (b.material && MATERIAL_COL[b.material] != null) || LIGHT_TYPES[b.type] != null;
    let wallHex = ov ? ov.wallHex : col.wall;
    if (!tagged) {
      if (style === S.glass) wallHex = [0x6f8fa3, 0x7d97a0, 0x5d7c93, 0x8aa4a8][Math.floor(rnd() * 4)];
      else if (style === S.precast) wallHex = [0xb9b4a6, 0xc2baa6, 0xaaa89f, 0xcdc6b4][Math.floor(rnd() * 4)];
      else if (style === S.garage) wallHex = 0x9d9a92;
      else if (style === S.siding && (b.type === 'parking' || /garage|parking/.test(b.type))) wallHex = 0x9d9a92;
      else if (style === S.siding && HOUSE.test(b.type)) wallHex = [0xd6ccb8, 0xc9bfa9, 0xe2dccd, 0xb8b2a4, 0x9a4532][Math.floor(rnd() * 5)];
      else if (style === S.siding || style === S.trimStone) wallHex = [0xbeb5a6, 0xa29e91, 0xbebbad, 0xcbc1ae][Math.floor(rnd() * 4)];
      else wallHex = rnd() < 0.04 ? BUFF_BRICK[Math.floor(rnd() * BUFF_BRICK.length)] : pickWeighted(UMD_BRICK, rnd);
    } else if (!ov) {
      // OSM colour/material tags are kept as a hint, pulled into the plausible range of the drawn material
      wallHex = clampColour(wallHex, brickStyle || style === S.brick ? 'brick' : style === S.glass ? 'glass' : (style === S.precast || style === S.siding || style === S.trimStone || style === S.garage) ? 'stone' : 'any');
    }
    const jitter = 0.92 + rnd() * 0.16;
    const [wr, wg, wb] = C(wallHex, jitter);
    const seed = Math.floor(rnd() * 997);
    for (const poly of b.polys) {
      const inside = (x: number, z: number) => pip(x, z, poly.outer) && !poly.holes.some((h) => pip(x, z, h));
      let ground = hf.minUnder(poly.outer, inside);
      {
        // Also look 1.2 m outside every wall vertex/midpoint: on a slope the ground beside the downhill wall is lower than any point under the
        // footprint, which left the wall base floating above it (and doors above the street). The base follows the lowest ground touching the walls.
        const r = poly.outer; let low = ground;
        for (let i = 0; i < r.length; i += 2) {
          const j = (i + 2) % r.length;
          for (const [x, z] of [[r[i], r[i + 1]], [(r[i] + r[j]) / 2, (r[i + 1] + r[j + 1]) / 2]]) for (const [dx, dz] of [[1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2]]) if (!inside(x + dx, z + dz)) low = Math.min(low, hf.heightAt(x + dx, z + dz));
        }
        if (ground - low <= 2.5) ground = low;
      }
      const grade = wallGrade(hf, [poly.outer, ...poly.holes]);
      ground = Math.min(ground, grade.low);
      const bottom = ground + (b.minHeight ?? 0);
      // A building cut into a hillside keeps at least 60% of its height above the uphill grade (otherwise the uphill side
      // is a blank 1-2 m strip of wall). Landmark heights are documented and stay as they are.
      const height = ov?.height ?? b.height;
      const hillside = !b.minHeight && !b.part && !b.heightSource.startsWith('landmark:') ? grade.high + height * 0.6 : -Infinity;
      const top = Math.max(ground + Math.max(height, (b.minHeight ?? 0) + 0.5), hillside);
      const s = soup(poly.outer[0], poly.outer[1]);
      const bid = b.idx;
      if (skip.has(b.idx)) {
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (let i = 0; i < poly.outer.length; i += 2) { x0 = Math.min(x0, poly.outer[i]); x1 = Math.max(x1, poly.outer[i]); z0 = Math.min(z0, poly.outer[i + 1]); z1 = Math.max(z1, poly.outer[i + 1]); }
        if (!geom.has(b.idx)) geom.set(b.idx, { baseY: ground, topY: top });
        colliders.push({ b, poly, x0, x1, z0, z1, baseY: bottom, topY: top, walkUnder: (b.minHeight ?? 0) >= 2.5 });
        continue;
      }
      stats.styles[style]++;
      const polyArea = ringArea(poly.outer) - poly.holes.reduce((a, h) => a + ringArea(h), 0);
      let o: ReturnType<typeof obb> | null = null;
      if (!poly.holes.length && !b.part) o = obb(poly.outer);
      const georgian = style === S.trad || (style === S.dorm && height <= 17);
      const house = HOUSE.test(b.type);
      // ---- roof plan: tagged shape, a photo-matched override, or an estimate (labelled "(inferred)") ----
      let shape = b.roof?.shape, inferredRoof = false;
      if (ov?.roof) shape = ov.roof === 'gable' ? 'gabled' : ov.roof === 'hip' ? 'hipped' : ov.roof;
      else if (!shape && !b.minHeight && !b.part) {
        if (georgian && top - bottom > 5 && top - bottom <= 30 && polyArea <= 9000) { shape = rnd() < 0.83 ? 'hipped' : 'gabled'; inferredRoof = true; }
        else if (house && polyArea >= 30) { shape = rnd() < 0.7 ? 'gabled' : 'hipped'; inferredRoof = true; }
        else if (style === S.siding && /^(shed|garage|garages|hut|barn|cabin)$/.test(b.type) && polyArea >= 12 && polyArea <= 300) { shape = 'gabled'; inferredRoof = true; }
      }
      const section = ov?.roof === 'shed' || ov?.roof === 'gambrel' ? ov.roof : undefined;
      let pitched = (!!section || /^(gabled|hipped|pyramidal|half-hipped|gambrel|mansard|saltbox)$/.test(shape ?? '')) && !b.minHeight;
      const span = o ? Math.min(o.maxU - o.minU, o.maxV - o.minV) : 20;
      const pitch = house ? 0.58 : style === S.siding ? 0.42 : 0.62;
      const maxRise = ov?.roofRise ?? Math.min(house ? 4.5 : style === S.siding ? 2.5 : 5.2, b.roof?.height ?? Infinity);
      if (maxRise < 0.12) pitched = false;
      // a tagged / landmark height is the total height, so the roof fits under it; levels and defaults describe the walls
      const totalH = ov?.height != null || b.heightSource === 'osm:height' || b.heightSource.startsWith('landmark:');
      const smallSingleStorey = ov?.photoDetails && ov.floors === 1 && polyArea < 50;
      const minEaves = house || smallSingleStorey ? 2.55 : 4.0;
      const roofWallTop = pitched && totalH ? top - Math.max(0, Math.min(maxRise, span / 2 * pitch, top - Math.max(bottom, grade.high) - minEaves)) : top;
      const roofRiseLimit = totalH ? top - roofWallTop : maxRise;
      if (roofRiseLimit < 0.12) pitched = false;
      const G = (x: number, z: number) => hf.heightAt(x, z) - bottom;
      let roofRes: ReturnType<typeof pitchedRoof> | null = null;
      if (pitched) {
        const roofHex = ov?.roofHex ?? (b.roof?.colour || b.roof?.material ? col.roof : house || style === S.siding ? ASPHALT_SHINGLE[Math.floor(rnd() * ASPHALT_SHINGLE.length)] : SLATE[Math.floor(rnd() * SLATE.length)]);
        roofRes = pitchedRoof(s, poly, {
          type: shape === 'gabled' || shape === 'saltbox' ? 'gable' : 'hip', pitch, wallTop: roofWallTop, bottom, overhang: house ? 0.31 : style === S.siding ? 0.25 : 0.34, maxRise: roofRiseLimit,
          roofRgb: C(roofHex, 0.94 + rnd() * 0.12), trimRgb: C(house ? 0xe8e4da : TRIM_WHITE), wallRgb: [wr, wg, wb],
          gableRgb: ov?.gableHex != null ? C(ov.gableHex) : undefined, bid, seed,
          dormers: (ov?.dormers ?? (georgian && roofWallTop - bottom >= 7 && !b.part && rnd() < 0.55)) ? detail.dormers : 0,
          chimneys: georgian ? (rnd() < 0.85 ? detail.chimneys : 0) : house ? 1 : 0,
          dormerSpacing: ov?.dormerSpacing ?? 6.6,
          wings: ov?.roofWings,
          section,
          addDetail: add => s.detail(detail.roof, add),
        });
        if (!roofRes.ok) pitched = false;
        else { stats.chimneys += roofRes.chimneys; stats.dormers += roofRes.dormers; if (inferredRoof || ov?.roof) stats.pitchedInferred++; }
      }
      const wallTop = pitched ? roofWallTop : top;
      const wallH0 = wallTop - bottom;
      // ---- plinth: the floor grid starts above the highest ground along the walls, so no window sits below grade ----
      const masonry = brickStyle || style === S.precast || style === S.garage;
      const clearance = masonry && wallH0 > 3.8 ? 0.63 : 0.19;
      // On a hillside the grade can rise several metres along the walls; capping the plinth keeps the floor grid on the
      // downhill elevations, and the shader (aGround) and the sash pass below drop only the windows that would be buried.
      const plinth = Math.min(Math.floor(wallH0 * 10) / 10, Math.max(0, Math.ceil((Math.min(grade.high - bottom, 0.9) + clearance) * 10) / 10));
      const seating = ov?.seatsToward;
      const parapet = !seating && !pitched && polyArea >= 100 && wallH0 >= 4.5 && style !== S.siding ? (ov?.parapet ?? (wallH0 > 14 ? 0.9 : 0.7)) : 0;
      if (parapet) stats.parapets++;
      const usable = Math.max(0, wallH0 - plinth);
      const floorTarget = ov?.floors ? Math.max(2.4, usable / ov.floors) : house ? 2.95 : style === S.trad ? 3.7 : style === S.dorm ? 3.05 : style === S.garage ? 3.0 : 4.0;
      const levelsOk = b.levels && usable / b.levels >= 2.6 && usable / b.levels <= 5.5;
      const floors = ov?.floors ? Math.max(1, Math.min(ov.floors, Math.floor(usable / 2.4))) : Math.max(1, levelsOk ? b.levels! : Math.round(usable / floorTarget));
      const floorH = usable / floors;
      const baySize = ov ? ov.bayTarget : style === S.glass ? 1.6 : style === S.trad ? 3.3 : style === S.dorm ? 2.9 : style === S.modern ? 3.6 : style === S.precast ? 4.0 : style === S.garage ? 5.5 : 3.6;
      const ents = entrancesByBuilding.get(b.id) ?? [];
      // ---- walls, with doors planned per wall first (see planDoors) ----
      const rings = [poly.outer, ...poly.holes];
      const doorStyle = style !== S.siding && style !== S.garage && style !== S.hedge && style !== S.trimStone && !ov?.noDoors && polyArea >= 40;
      const wallsOf = rings.map((r, ri) => {
        const out: Wall[] = [];
        for (let i = 0; i < r.length; i += 2) {
          const j = (i + 2) % r.length, px = r[i], pz = r[i + 1], qx = r[j], qz = r[j + 1], len = Math.hypot(qx - px, qz - pz); if (len < 0.05) continue;
          const ux = (qx - px) / len, uz = (qz - pz) / len; let nx = uz, nz = -ux;
          if (inside(px + ux * len / 2 + nx * 0.3, pz + uz * len / 2 + nz * 0.3)) { nx = -nx; nz = -nz; }
          const mx = (px + qx) / 2, mz = (pz + qz) / 2;
          const finish = ri === 0 ? ov?.sides?.find(f => {
            if (nx * f.normal[0] + nz * f.normal[1] <= .8) return false;
            if (!f.within) return true;
            const [x0, z0, x1, z1] = f.within;
            return mx >= x0 && mx <= x1 && mz >= z0 && mz <= z1;
          }) : undefined;
          const ideal = len / (finish?.bayTarget ?? baySize);
          const nBays = style === S.trad && ideal > 7 ? 2 * Math.round((ideal - 1) / 2) + 1 : Math.max(1, Math.round(ideal));
          out.push({ ri, i, px, pz, qx, qz, len, ux, uz, nx, nz, nBays, bayW: len / nBays, finish });
        }
        return out;
      });
      const planned = doorStyle ? planDoors(wallsOf, ents, { hf, bottom, wallH0, floorH, campus: !!ov?.recessedWindows || (style === S.trad && !!b.name && b.type === 'university'), polyArea, big: polyArea > 1500 || (!!b.name && polyArea > 700 && (b.type === 'university' || b.type === 'college')), house, roads, isPart: !!b.part || !!b.minHeight, avoid: ov?.avoidDoors }) : { doors: new Map<Wall, Door>(), handled: [] as number[], rejected: 0 };
      for (const id of planned.handled) doorsHandled.add(id);
      stats.doorsRejected += planned.rejected; stats.doorsRejectedSameWall = doorRejects.sameWall; stats.doorsRejectedFit = doorRejects.fit; (stats as any).rej = { ...doorRejects };
      const packed = seed + 1000 * Math.round(plinth * 10);
      const gaps = wallsOf.map(() => new Map<number, [number, number][]>()), doorSpans: { ri: number; k: number; u0: number; u1: number; y0: number; y1: number }[] = [];
      wallsOf.forEach((r, ri) => r.forEach((wl, k) => {
        const dr = planned.doors.get(wl);
        if (dr) doorSpans.push({ ri, k, u0: dr.u - dr.w / 2 - 0.12, u1: dr.u + dr.w / 2 + 0.12, y0: dr.y0, y1: dr.y0 + dr.h });
      }));
      const gapsFor = (y0: number, y1: number) => {
        for (const g of gaps) g.clear();
        for (const d of doorSpans) if (d.y1 > y0 && d.y0 < y1) { const m = gaps[d.ri]; (m.get(d.k) ?? m.set(d.k, []).get(d.k)!).push([d.u0, d.u1]); }
        return gaps;
      };
      const stoneSill = C(0xd0c4ae);
      const pavilionWall = !ov?.photoDetails && !b.part && pitched && style === S.trad && !house && floors > 1
        ? wallsOf[0].filter(w => w.len >= 39 && w.nBays >= 9)
          .sort((a, b) => (b.len + (planned.doors.has(b) ? 15 : 0)) - (a.len + (planned.doors.has(a) ? 15 : 0)))[0]
        : undefined;
      const standProjection = seating && ((x: number, z: number) => x * seating[0] + z * seating[1]);
      const standValues = standProjection ? wallsOf[0].map(w => standProjection(w.px, w.pz)) : [];
      const standFront = Math.max(...standValues), standBack = Math.min(...standValues);
      const standHeight = (x: number, z: number) => !standProjection ? wallTop : wallTop -
        Math.max(0, wallH0 - 0.8) * (standProjection(x, z) - standBack) / Math.max(0.5, standFront - standBack);
      for (const r of wallsOf) for (const [index, wl] of r.entries()) {
        const { px, pz, len, bayW } = wl;
        const isCorner = (neighbour: Wall) => wl.ux * neighbour.ux + wl.uz * neighbour.uz < 0.96;
        const cornerFlags = Number(isCorner(r[(index + r.length - 1) % r.length]))
          + 2 * Number(isCorner(r[(index + 1) % r.length]));
        const signedLength = len * Math.sign(wl.nz * wl.ux - wl.nx * wl.uz);
        const dr = planned.doors.get(wl);
        const profile = wl.finish ? wl.finish.pattern : ov?.pattern;
        const pattern = profile ? FACADE_PATTERNS[profile] : 0;
        const blankEnd = len < (ov?.blankEndsBelow ?? 0);
        const facadeFlags = cornerFlags + 4 * pattern + (blankEnd ? 64 : 0);
        const fac = [bayW, floorH, wallH0, wl.finish?.style ?? style, (dr?.bay ?? -1) + 1000 * facadeFlags, packed, signedLength];
        const P = (u: number, v: number, depth = 0): V3 => [px + wl.ux * u - wl.nx * depth, bottom + v, pz + wl.uz * u - wl.nz * depth];
        const facing = [wl.nx, 0, wl.nz], tangent = [wl.ux, 0, wl.uz];
        const rgb = wl.finish ? C(wl.finish.wallHex, jitter) : [wr, wg, wb];
        const Gu = (u: number) => G(px + wl.ux * u, pz + wl.uz * u);
        // wall quads split every <= 9 m so the local ground (aGround) follows the terrain along the wall
        const piece = (u0: number, u1: number, v0: number, v1: number, face = fac, followGrade = true) => {
          if (u1 - u0 < 1e-3 || v1 - v0 < 1e-3) return;
          if (v0 === 0 && !b.minHeight) v0 = -0.08;
          const n = followGrade ? Math.max(1, Math.ceil((u1 - u0) / 9)) : 1;
          for (let k = 0; k < n; k++) {
            const ua = u0 + (u1 - u0) * k / n, ub = u0 + (u1 - u0) * (k + 1) / n;
            const ga = Gu(ua), gb = Gu(ub);
            s.quadF(P(ua, v0), P(ub, v0), P(ub, v1), P(ua, v1), rgb, bid, face, facing,
              [ua, v0, ub, v0, ub, v1, ua, v1], [ga, gb, gb, ga]);
          }
        };
        const dorm = style === S.dorm;
        const sash = sashSize(bayW, floorH, dorm);
        const physical = detail.rows > 0 && ov?.recessedWindows && !wl.finish && !blankEnd && !pattern && !b.minHeight
          && wl.ri === 0 && (style === S.trad || dorm) && bayW >= 2.05 && len >= 10
          && floorH >= sash.h + 0.46 && plinth + floors * floorH <= wallH0 + 0.002;
        const vDoor = dr ? dr.y0 - bottom : 0;
        const uDoor0 = dr ? dr.u - dr.w / 2 : 0, uDoor1 = dr ? dr.u + dr.w / 2 : 0;
        const aroundDoor = (u0: number, u1: number, v0: number, v1: number, face = fac, followGrade = true) => {
          if (!dr || v0 >= vDoor + dr.h || v1 <= vDoor || u0 >= uDoor1 || u1 <= uDoor0) {
            piece(u0, u1, v0, v1, face, followGrade);
            return;
          }
          const left = Math.max(u0, uDoor0), right = Math.min(u1, uDoor1);
          piece(u0, left, v0, v1, face, followGrade);
          piece(right, u1, v0, v1, face, followGrade);
          piece(left, right, v0, vDoor, face, followGrade);
          piece(left, right, vDoor + dr.h, v1, face, followGrade);
        };
        const shaderWall = () => aroundDoor(0, len, 0, wallH0);
        if (seating) {
          const a = standHeight(px, pz) - bottom, b = standHeight(wl.qx, wl.qz) - bottom;
          s.quadF(P(0, -.08), P(len, -.08), P(len, b), P(0, a), rgb, bid, fac, facing,
            [0, 0, len, 0, len, b, 0, a], [Gu(0), Gu(len), Gu(len), Gu(0)]);
        } else if (physical) s.detail(detail.windows, () => {
          const cut = [...fac];
          cut[3] += RECESSED_WALL;
          let yBottom = 0;
          // Keep the geometry close to eye level. Upper floors retain the same module with shader recesses.
          const rows = Math.min(floors, dorm ? 1 : detail.rows);
          for (let row = 0; row < rows; row++) {
            const y0 = plinth + row * floorH + (floorH - sash.h) * (row === 0 ? 0.48 : 0.53);
            const y1 = y0 + sash.h;
            aroundDoor(0, len, yBottom, y0, cut, row === 0);
            let left = 0;
            for (let bay = 0; bay < wl.nBays; bay++) {
              // A door on a tall downhill foundation can reach the second row.
              const u0 = (bay + 0.5) * bayW - sash.w / 2, u1 = u0 + sash.w;
              if (dr && dr.bay === bay && (row === 0 || vDoor + dr.h + 0.12 > y0)) continue;
              if (Math.max(Gu(u0), Gu(u1)) > y0 - 0.2) continue;      // buried by the slope: plain wall
              aroundDoor(left, u0, y0, y1, cut, false);
              addSash(s, P, u0, u1, y0, y1, dorm, facing, tangent, rgb, stoneSill, bid, fac);
              stats.recessedWindows++;
              left = u1;
            }
            aroundDoor(left, len, y0, y1, cut, false);
            yBottom = y1;
          }
          const shaderFrom = plinth + rows * floorH;
          aroundDoor(0, len, yBottom, shaderFrom, cut, false);
          aroundDoor(0, len, shaderFrom, wallH0, fac, false);
        }, shaderWall);
        else if (!pattern && detail.garage > 0 && style === S.garage && wl.ri === 0 && floorH >= 2.5 && bayW >= 2.9) s.detail(detail.garage, () => {
          const concrete = [1, 3, 3, S.trimStone, -1, seed, 0];
          let yBottom = 0;
          for (let row = 0; row < floors; row++) {
            const y0 = plinth + row * floorH + 0.84, y1 = plinth + (row + 1) * floorH - 0.39;
            piece(0, len, yBottom, y0, concrete, row === 0);
            let left = 0;
            for (let bay = 0; bay < wl.nBays; bay++) {
              const u0 = bay * bayW + 0.27, u1 = (bay + 1) * bayW - 0.27;
              piece(left, u0, y0, y1, concrete, false);
              addGarageBay(s, P, u0, u1, y0, y1, facing, tangent, rgb, bid, seed);
              left = u1;
              stats.garageBays++;
            }
            piece(left, len, y0, y1, concrete, false);
            yBottom = y1;
          }
          piece(0, len, yBottom, wallH0, concrete, false);
        }, shaderWall);
        else shaderWall();
        if (wl === pavilionWall) {
          const center = Math.floor(wl.nBays / 2);
          addPavilion(s, P, (center - 1) * bayW, (center + 2) * bayW, plinth + floorH - 0.065,
            wallH0, rgb, stoneSill, C(SLATE[1]), facing, tangent, fac, bid);
          stats.pavilions++;
        }
        if (dr) {
          addDoor(s, wl, dr, vDoor, bottom, bid, style, seed);
          if (georgian && wl.ri === 0 && polyArea > 140 && dr.y0 + dr.h + 0.22 < wallTop - 0.25) {
            const trim = [1, 3, 3, S.trimStone, -1, seed, 0];
            const L = dr.u - dr.w / 2, R = dr.u + dr.w / 2, y = vDoor + dr.h;
            const surround = (a: number, c: number, y0: number, y1: number, depth: number) => {
              s.quadF(P(a, y0, -depth), P(c, y0, -depth), P(c, y1, -depth), P(a, y1, -depth),
                stoneSill, bid, trim, facing);
              s.quadF(P(a, y1), P(c, y1), P(c, y1, -depth), P(a, y1, -depth),
                stoneSill, bid, trim, [0, 1, 0]);
            };
            surround(L - 0.16, L, vDoor, y, 0.065);
            surround(R, R + 0.16, vDoor, y, 0.065);
            surround(L - 0.22, R + 0.22, y, y + 0.19, 0.10);
          }
          if (dorm && !georgian && dr.w > 1.4 && dr.y0 + dr.h + 0.28 < wallTop) {
            const L = dr.u - dr.w / 2 - 0.36, R = dr.u + dr.w / 2 + 0.36;
            const y = vDoor + dr.h + 0.24, front = -1.10;
            const trim = [1, 3, 3, S.trimStone, -1, seed, 0];
            s.quadF(P(L, y, front), P(R, y, front), P(R, y + 0.18, front), P(L, y + 0.18, front), stoneSill, bid, trim, facing);
            s.quadF(P(L, y, front), P(R, y, front), P(R, y), P(L, y), stoneSill, bid, trim, [0, -1, 0]);
            s.quadF(P(L, y + 0.18, front), P(R, y + 0.18, front), P(R, y + 0.18), P(L, y + 0.18),
              stoneSill, bid, trim, [0, 1, 0]);
            for (const [u, side] of [[L, -1], [R, 1]]) {
              s.quadF(P(u, y, front), P(u, y), P(u, y + 0.18), P(u, y + 0.18),
                stoneSill, bid, trim, tangent.map(v => v * side));
            }
          }
          if (!b.minHeight && !b.part) {
            s.detail(detail.steps, () => entrySteps(s, hf, (u, y, outward) => P(dr.u + u, y - bottom, -outward),
              dr.w, dr.y0, facing, tangent, bid, detail.risers));
            stats.doorLandings++;
          }
          doorsOut.push({ src: 'shader', bi: b.idx, x: px + wl.ux * dr.u, z: pz + wl.uz * dr.u, nx: wl.nx, nz: wl.nz, w: dr.w, h: dr.h, y0: dr.y0, bayW, wallTop, protrusion: 0, recess: DOOR_DEPTH, kind: dr.kind, osmId: dr.osmId ?? null, double: dr.double, ground: hf.heightAt(px + wl.ux * dr.u, pz + wl.uz * dr.u) });
          if (dr.osmId != null) stats.doorsOsm++; else stats.doorsInferred++;
          stats.doors++;
        }
      }
      // ---- swept mouldings (estimates): plinth + stone water table, cornice or eave bed moulding, parapet coping ----
      {
        const trimFac = [1, 3, 3, S.trimStone, -1, seed, 0];
        const white = C(TRIM_WHITE), stone = C(style === S.trad || style === S.dorm ? 0xd5cdbd : 0xb4b0a6);
        wallsOf.forEach((r, ri) => {
          const ed: RingEdge[] = r.map((w) => ({ px: w.px, pz: w.pz, qx: w.qx, qz: w.qz, nx: w.nx, nz: w.nz, len: w.len }));
          if (ed.length < 3) return;
          const band = (y0: number, y1: number, depth: number, rgb: number[], fac: readonly number[], soffit: boolean, ground?: (x: number, z: number) => number, top = true) =>
            sweepBand(s, ed, { y0, y1, depth, rgb, fac, soffit, top, bottomRef: bottom, ground, gaps: gapsFor(y0, y1)[ri] }, bid);
          if (masonry && plinth > 0.26 && usable >= 2.4 && wallH0 > 3.8) {
            band(bottom + plinth - 0.10, bottom + plinth + 0.085, 0.12, stone, trimFac, true, G);
          }
          if (georgian && floors > 1 && usable > 4.9) {
            band(bottom + plinth + floorH - 0.085, bottom + plinth + floorH + 0.025, 0.085, stone, trimFac, true);
          }
          if (georgian || (pitched && ov?.roofWings)) {
            band(wallTop - 0.57, wallTop - 0.37, 0.12, stone, trimFac, true, undefined, false);
            band(wallTop - 0.37, wallTop - 0.03, pitched ? 0.20 : 0.30, white, trimFac, true, undefined, !pitched);
          } else if (parapet && style !== S.garage) {
            band(wallTop - 0.20, wallTop - 0.06, 0.09, stone, trimFac, true, undefined, false);
          }
          if (style === S.garage && !ov?.photoDetails) {
            for (let level = 1; level < floors; level++) {
              const slab = bottom + plinth + level * floorH;
              band(slab - 0.055, slab + 0.30, 0.16, stone, trimFac, true);
            }
          }
          if (parapet) {
            const inner = offsetVertices(ed, -0.27), outer = offsetVertices(ed, 0.055);
            const cap = C(georgian ? TRIM_WHITE : 0xa3a198);
            const shell = brickStyle ? [1, 3, 3, S.brick, -1, seed, 0] : trimFac;
            const roofY = wallTop + parapet;
            ed.forEach((e, i) => {
              const j = (i + 1) % ed.length;
              const at = (v: readonly number[], y: number): V3 => [v[0], y, v[1]];
              const p = [e.px, e.pz], q = [e.qx, e.qz], h = wallTop - bottom;
              s.quadF(at(p, wallTop), at(q, wallTop), at(q, roofY), at(p, roofY), [wr, wg, wb], bid, shell,
                [e.nx, 0, e.nz], [0, h, e.len, h, e.len, h + parapet, 0, h + parapet]);
              s.quadF(at(inner[i], wallTop), at(inner[j], wallTop), at(inner[j], roofY + 0.09), at(inner[i], roofY + 0.09),
                stone, bid, trimFac, [-e.nx, 0, -e.nz]);
              s.quadF(at(outer[i], roofY + 0.09), at(outer[j], roofY + 0.09), at(inner[j], roofY + 0.09),
                at(inner[i], roofY + 0.09), cap, bid, trimFac, [0, 1, 0]);
              s.quadF(at(outer[i], roofY - 0.045), at(outer[j], roofY - 0.045), at(outer[j], roofY + 0.09),
                at(outer[i], roofY + 0.09), cap, bid, trimFac, [e.nx, 0, e.nz]);
            });
          }
        });
      }
      const placedDoors = doorsOut.filter((d) => d.bi === b.idx);
      // entrances of plain-style buildings (sheds, small utility buildings, garages) carry a framed door marker instead of a facade door
      if (!doorStyle && !ov?.noDoors) for (const e of ents) {
        if (planned.handled.includes(e.id) || e.kind === 5) continue;
        const m = snapEntrance(wallsOf, e); if (!m || m.u < 0.7 || m.u > m.wl.len - 0.7) continue;
        const g = hf.heightAt(m.x, m.z); markers.push({ id: e.id, kind: e.kind, bi: b.idx, x: m.x, z: m.z, nx: m.wl.nx, nz: m.wl.nz, y0: g, w: 1.0, h: 2.2 });
      }
      // foundation hedge along long street-side walls of traditional/modern brick buildings (procedural estimate, not mapped)
      let hedged = false;
      if (!ov?.photoDetails && (style === S.trad || style === S.modern) && wallH0 > 6 && polyArea > 250 && rnd() < 0.55) {
        const hedgeCol = C([0x2f5a2c, 0x35602f, 0x2a5230, 0x3b6733][Math.floor(rnd() * 4)]);
        const r = poly.outer;
        for (let i = 0; i < r.length; i += 2) {
          const j = (i + 2) % r.length, px = r[i], pz = r[i + 1], qx = r[j], qz = r[j + 1], len = Math.hypot(qx - px, qz - pz);
          if (len < 12) continue;
          const ux = (qx - px) / len, uz = (qz - pz) / len;
          let nx = uz, nz = -ux; if (inside((px + qx) / 2 + nx * 0.5, (pz + qz) / 2 + nz * 0.5)) { nx = -nx; nz = -nz; }
          const off = 1.0, hw = 0.45, hh = 0.95;
          s.detail(detail.hedge, () => {
            for (let a0 = 1.8; a0 < len - 1.8; a0 += 3.2) {
              const a1 = Math.min(len - 1.8, a0 + 3.2), mx = px + ux * (a0 + a1) / 2 + nx * off, mz = pz + uz * (a0 + a1) / 2 + nz * off;
              if (avoid(mx, mz) || avoid(mx + nx * 1.2, mz + nz * 1.2)) continue;
              if (ents.some((e) => Math.hypot(e.x - mx, e.z - mz) < 3.2) || placedDoors.some((d) => Math.hypot(d.x - mx, d.z - mz) < 3.2)) continue;
              const P0 = [px + ux * a0 + nx * off, 0, pz + uz * a0 + nz * off], P1 = [px + ux * a1 + nx * off, 0, pz + uz * a1 + nz * off];
              const y0 = Math.min(hf.heightAt(P0[0], P0[2]), hf.heightAt(P1[0], P1[2])) - 0.15, y1 = Math.max(hf.heightAt(P0[0], P0[2]), hf.heightAt(P1[0], P1[2])) + hh;
              const k = [hedgeCol[0], hedgeCol[1], hedgeCol[2]], fac = [1, 3, 1, S.hedge, -1, 0, 0];
              const V = (P: number[], s2: number, y: number) => [P[0] + nx * hw * s2, y, P[2] + nz * hw * s2];
              const mid = [(a2: number[], b2: number[], c2: number[], d: number[]) => [(a2[0] + b2[0] + c2[0] + d[0]) / 4, (a2[1] + b2[1] + c2[1] + d[1]) / 4, (a2[2] + b2[2] + c2[2] + d[2]) / 4]][0];
              // faces are emitted facing away from the hedge centre line
              const cx0 = (P0[0] + P1[0]) / 2, cz0 = (P0[2] + P1[2]) / 2, cy0 = (y0 + y1) / 2;
              const q = (a: number[], b2: number[], c2: number[], d: number[]) => {
                const m = mid(a, b2, c2, d), ox = m[0] - cx0, oy = m[1] - cy0, oz = m[2] - cz0;
                const nrm = [(b2[1] - a[1]) * (c2[2] - a[2]) - (b2[2] - a[2]) * (c2[1] - a[1]), (b2[2] - a[2]) * (c2[0] - a[0]) - (b2[0] - a[0]) * (c2[2] - a[2]), (b2[0] - a[0]) * (c2[1] - a[1]) - (b2[1] - a[1]) * (c2[0] - a[0])];
                if (nrm[0] * ox + nrm[1] * oy + nrm[2] * oz < 0) { s.tri(a, c2, b2, k[0], k[1], k[2], bid, undefined, false, fac); s.tri(a, d, c2, k[0], k[1], k[2], bid, undefined, false, fac); }
                else { s.tri(a, b2, c2, k[0], k[1], k[2], bid, undefined, false, fac); s.tri(a, c2, d, k[0], k[1], k[2], bid, undefined, false, fac); }
              };
              // outer face (away from wall), inner face, top, end caps; faces tilt in slightly toward the top
              q(V(P0, 1.15, y0), V(P1, 1.15, y0), V(P1, 0.8, y1), V(P0, 0.8, y1));
              q(V(P1, -1.15, y0), V(P0, -1.15, y0), V(P0, -0.8, y1), V(P1, -0.8, y1));
              q(V(P0, 0.8, y1), V(P1, 0.8, y1), V(P1, -0.8, y1), V(P0, -0.8, y1));
              q(V(P0, -1.15, y0), V(P0, 1.15, y0), V(P0, 0.8, y1), V(P0, -0.8, y1));
              q(V(P1, 1.15, y0), V(P1, -1.15, y0), V(P1, -0.8, y1), V(P1, 0.8, y1));
              stats.hedges++; hedged = true;
            }
          });
        }
      }
      info.set(b.idx, { style, roof: seating ? 'open seating' : pitched ? (shape ?? 'pitched') + (inferredRoof || ov?.roof ? ' (inferred)' : '') : parapet ? 'flat + parapet' : 'flat', parapet: parapet > 0, hedge: hedged });
      // flat roof (under a pitched roof it only fills the parts of the plan the roof wings do not cover)
      {
        const roofHex = pitched ? 0x6d6d6a : ov?.roofHex ?? ((b.roof?.colour || b.roof?.material) ? col.roof : FLAT_ROOF[Math.floor(rnd() * FLAT_ROOF.length)]);
        const [rr, rg, rb] = C(roofHex, 0.95 + rnd() * 0.1);
        const { verts, idx } = triangulate(poly.outer, poly.holes);
        const rf = [1, 3, 3, seating ? 16 : S.flat, -1, seed, 0], y = pitched ? wallTop - 0.03 : top;
        for (let t = 0; t < idx.length; t += 3) {
          const [a, b, c] = idx.slice(t, t + 3).map(i => {
            const [x, z] = verts[i];
            return [x, seating ? standHeight(x, z) : y, z];
          });
          const uv = standProjection && [a, b, c].flatMap(([x, , z]) => [standProjection(x, z), x * seating![1] - z * seating![0]]);
          s.tri(a, b, c, rr, rg, rb, bid, uv || undefined, true, rf);
        }
      }
      if (!pitched && !seating) {
        // rooftop equipment and a stair/elevator penthouse (positions are a deterministic estimate)
        if (polyArea >= 280 && style !== S.siding && o) {
          const n = Math.min(4, 1 + Math.floor(polyArea / 600)), c = Math.cos(o.a), sn = Math.sin(o.a);
          let units = 0;
          s.detail(detail.roof, () => {
            for (let k = 0; k < n; k++) {
              const sx = 1.6 + rnd() * 2.4, sz = 1.4 + rnd() * 1.8, sy = 0.9 + rnd() * 1.3;
              const pu = o.minU + (0.15 + 0.7 * rnd()) * (o.maxU - o.minU), pv = o.minV + (0.15 + 0.7 * rnd()) * (o.maxV - o.minV);
              const x = pu * c - pv * sn, z = pu * sn + pv * c, h = Math.max(sx, sz) / 2 + 0.6;
              if (units >= detail.units) continue;
              if (![[h, h], [-h, h], [h, -h], [-h, -h]].every(([dx, dz]) => inside(x + dx * c - dz * sn, z + dx * sn + dz * c))) continue;
              if (k === 0 && polyArea > 700 && b.height > 8) addBox(s, x, top, z, 4.2, 2.8, 3.6, o.a, [wr * 0.9, wg * 0.9, wb * 0.9], bid, brickStyle ? S.brick : S.trimStone, seed);
              else addBox(s, x, top, z, sx, sy, sz, o.a, [0.62, 0.64, 0.66], bid, S.equip, seed);
              units++;
            }
          });
          stats.rooftopUnits += units;
        }
      }
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let i = 0; i < poly.outer.length; i += 2) { x0 = Math.min(x0, poly.outer[i]); x1 = Math.max(x1, poly.outer[i]); z0 = Math.min(z0, poly.outer[i + 1]); z1 = Math.max(z1, poly.outer[i + 1]); }
      const topY = Math.max(top, roofRes?.ok ? roofRes.ridge : top);
      geom.set(b.idx, { baseY: ground, topY });
      if (roofRes?.crown && !crowns.has(b.idx)) crowns.set(b.idx, roofRes.crown);
      const walkUnder = (b.minHeight ?? 0) >= 2.5 || b.type === 'roof' || b.type === 'carport';
      const baseY = walkUnder && !b.minHeight ? Math.min(topY, Math.max(bottom + 2.5, top - 0.4)) : bottom;
      colliders.push({ b, poly, x0, x1, z0, z1, baseY, topY, walkUnder });
      s.endFootprint();
    }
  }

  const chunks: NonNullable<ReturnType<BuildingChunk['finish']>>[] = [];
  let tris = 0;
  for (const s of soups.values()) {
    const chunk = s.finish(material);
    if (!chunk) continue;
    chunks.push(chunk);
    tris += s.tris;
  }
  const meshes = chunks.map(chunk => chunk.mesh);
  const frustum = new THREE.Frustum();
  const viewProjection = new THREE.Matrix4();
  const lastViewProjection = new THREE.Matrix4();
  const shadowRange = quality.shadows ? SUN_SHADOW_RADIUS : 0;
  function update(camera: THREE.Camera) {
    viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (lastViewProjection.equals(viewProjection)) return;
    lastViewProjection.copy(viewProjection);
    frustum.setFromProjectionMatrix(viewProjection);
    for (const chunk of chunks) chunk.update(camera.position, frustum, quality.fog[1], shadowRange);
  }
  return { doors: doorsOut, doorsHandled, markers, meshes, colliders, geom, crowns, rendered, inferred, tris, update, stats, info };
}

/** 2D collision grid over building footprints. */
const VERTICAL_EPSILON = 1e-6;

export class CollisionGrid {
  private cell = 32; private map = new Map<string, Collider[]>();
  constructor(cols: Collider[]) {
    for (const c of cols) for (let gx = Math.floor(c.x0 / this.cell); gx <= Math.floor(c.x1 / this.cell); gx++) for (let gz = Math.floor(c.z0 / this.cell); gz <= Math.floor(c.z1 / this.cell); gz++) {
      const k = gx + ',' + gz; (this.map.get(k) ?? this.map.set(k, []).get(k)!).push(c);
    }
  }
  /** Footprint within r, optionally restricted to buildings intersecting a vertical span. */
  hit(x: number, z: number, r: number, feet?: number, head = Infinity): Collider | null {
    const colliders = this.at(x, z);
    if (!colliders) return null;
    for (const c of colliders) {
      if (feet === undefined ? c.walkUnder : c.topY <= feet + VERTICAL_EPSILON || c.baseY >= head - VERTICAL_EPSILON) continue;
      if (this.intersects(c, x, z, r)) return c;
    }
    return null;
  }
  /** Sweep down for the first roof or up for the first underside. */
  verticalSurface(x: number, z: number, r: number, from: number, to: number) {
    const down = from > to;
    const colliders = this.at(x, z);
    let hit: number | undefined;
    if (colliders) {
      for (const c of colliders) {
        const surface = down ? c.topY : c.baseY;
        if ((down ? surface <= from + VERTICAL_EPSILON && surface >= to : surface >= from - VERTICAL_EPSILON && surface <= to) &&
            this.intersects(c, x, z, r)) hit = to = surface;
      }
    }
    return hit;
  }
  private at(x: number, z: number) {
    const gx = Math.floor(x / this.cell), gz = Math.floor(z / this.cell);
    return this.map.get(gx + ',' + gz);
  }
  private intersects(c: Collider, x: number, z: number, r: number) {
    if (x < c.x0 - r || x > c.x1 + r || z < c.z0 - r || z > c.z1 + r) return false;
    const { outer, holes } = c.poly;
    if (pip(x, z, outer) && !holes.some(h => pip(x, z, h))) return true;
    if (r <= 0) return false;
    return this.nearRing(outer, x, z, r * r) || holes.some(h => this.nearRing(h, x, z, r * r));
  }
  private nearRing(ring: Ring, x: number, z: number, radiusSquared: number) {
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length, ax = ring[i], az = ring[i + 1];
      const dx = ring[j] - ax, dz = ring[j + 1] - az;
      const length = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / length));
      const ex = x - (ax + t * dx), ez = z - (az + t * dz);
      if (ex * ex + ez * ez < radiusSquared) return true;
    }
    return false;
  }
}
