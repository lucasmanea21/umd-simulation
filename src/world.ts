// World file loading + decoding. Format: see pipeline/build.mjs (gzip JSON, integer decimetres, delta-encoded rings).
import worldUrl from '../data/world/world.json.gz?url';

export type Ring = number[]; // flat [x0,z0,x1,z1,...] metres, local frame
export interface Poly { outer: Ring; holes: Ring[] }
export interface Building {
  idx: number; id: number; osm: 'way' | 'relation'; name?: string; ref?: string; addr?: string; type: string; part?: boolean; parent?: number;
  hidden?: boolean; height: number;
  /** 'osm:height' | 'osm:levels' | 'inferred:default' | 'landmark:<source url>' */
  heightSource: string; defaultNote?: string; levels?: number;
  roofLevels?: number; minHeight?: number; colour?: string; material?: string; roof?: { shape?: string; colour?: string; material?: string; height?: number };
  wikidata?: string; inherited?: string[]; polys: Poly[];
  /** Height before a landmark override (set by src/landmarks/match.ts). */
  heightBeforeLandmark?: { height: number; source: string };
}
export interface Road { id: number; hw: string; name?: string; w: number; ws: string; lanes?: number; surface?: string; bridge?: boolean; pts: Ring }
export interface AreaFeat { id: number; kind: string; name?: string; o?: 'r'; lei?: string; sport?: string; surface?: string; parking?: string; cap?: number; access?: string; poly: Poly }
/** Slice 6 detail. Points: id, local metres, way = OSM way/relation centroid (else node), selected OSM tags. */
export interface DPoint { id: number; x: number; z: number; way: boolean; tags?: Record<string, string> }
export interface DEntrance { id: number; x: number; z: number; angle: number; kind: number; building: number }
export interface DCrossing { id: number; c?: string; mk?: string; pts: Ring }
export interface DLine { id: number; k: string; h?: number; m?: string; pts: Ring }
export interface Detail {
  lamps: DPoint[]; benches: DPoint[]; bins: DPoint[]; bikeRacks: DPoint[]; fountains: DPoint[]; artworks: DPoint[]; flagpoles: DPoint[]; picnic: DPoint[]; bollards: DPoint[];
  entrances: DEntrance[]; crossings: DCrossing[]; crossingNodes: DPoint[]; lines: DLine[];
}
export interface Waterway { id: number; type: string; name?: string; w: number; pts: Ring }
export interface World {
  origin: { lat: number; lon: number }; bbox: { south: number; west: number; north: number; east: number }; rect: [number, number, number, number];
  campus?: { buffered: Poly[] };
  terrain: { res: number; nx: number; nz: number; x0: number; z0: number; originElev: number; h: Float32Array };
  detail: Detail;
  buildings: Building[]; roads: Road[]; areas: AreaFeat[]; waterways: Waterway[]; rails: { pts: Ring }[]; treeRows: Ring[];
  trees: { x: number; z: number; conifer: boolean; h: number }[];
  bytes: number; bytesUncompressed: number;
}

function ring(flat: number[]): Ring {
  const o = new Array<number>(flat.length); let x = 0, z = 0;
  for (let i = 0; i < flat.length; i += 2) { x += flat[i]; z += flat[i + 1]; o[i] = x / 10; o[i + 1] = z / 10; }
  return o;
}
const poly = (p: number[][]): Poly => ({ outer: ring(p[0]), holes: p.slice(1).map(ring) });

async function gunzip(buf: ArrayBuffer): Promise<string> {
  const b = new Uint8Array(buf);
  if (b[0] === 0x1f && b[1] === 0x8b) {
    const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
    return await new Response(stream).text();
  }
  return new TextDecoder().decode(b); // server already decompressed
}

const dpts = (a: any[] | undefined): DPoint[] => (a ?? []).map((r) => ({ id: r[0], x: r[1] / 10, z: r[2] / 10, way: r[3] === 1, tags: r[4] }));
function decodeDetail(d: any): Detail {
  d ??= {};
  return {
    lamps: dpts(d.lamps), benches: dpts(d.benches), bins: dpts(d.bins), bikeRacks: dpts(d.bikeRacks), fountains: dpts(d.fountains), artworks: dpts(d.artworks),
    flagpoles: dpts(d.flagpoles), picnic: dpts(d.picnic), bollards: dpts(d.bollards),
    entrances: (d.entrances ?? []).map((r: number[]): DEntrance => ({ id: r[0], x: r[1] / 10, z: r[2] / 10, angle: r[3], kind: r[4], building: r[5] })),
    crossingNodes: dpts(d.crossingNodes),
    crossings: (d.crossings ?? []).map((c: any): DCrossing => ({ id: c.id, c: c.c, mk: c.mk, pts: ring(c.pts) })),
    lines: (d.lines ?? []).map((l: any): DLine => ({ id: l.id, k: l.k, h: l.h, m: l.m, pts: ring(l.pts) })),
  };
}

export async function loadWorld(): Promise<World> {
  const res = await fetch(worldUrl);
  if (!res.ok) throw new Error(`world fetch failed: ${res.status}`);
  const buf = await res.arrayBuffer();
  const wire = Number(res.headers.get('content-length')) || buf.byteLength; // compressed size on the wire / on disk
  const text = await gunzip(buf);
  const j = JSON.parse(text);
  const T = j.terrain;
  const h = new Float32Array(T.nx * T.nz);
  let acc = 0;
  for (let i = 0; i < h.length; i++) { acc += T.h[i]; h[i] = acc / 10; }
  const trees: World['trees'] = [];
  for (let i = 0; i < j.trees.length; i += 4) trees.push({ x: j.trees[i] / 10, z: j.trees[i + 1] / 10, conifer: j.trees[i + 2] === 1, h: j.trees[i + 3] });
  return {
    origin: j.origin, bbox: j.bbox, rect: j.localRect,
    campus: j.campus && { buffered: j.campus.buffered.map(poly) },
    terrain: { res: T.res, nx: T.nx, nz: T.nz, x0: T.x0, z0: T.z0, originElev: T.originElev, h },
    buildings: j.buildings.map((b: any, idx: number): Building => ({ ...b, idx, polys: b.fp.map(poly) })),
    roads: j.roads.map((r: any): Road => ({ ...r, bridge: !!r.bridge, pts: ring(r.pts) })),
    areas: j.areas.map((a: any): AreaFeat => ({ id: a.id, kind: a.kind, name: a.name, o: a.o, lei: a.lei, sport: a.sport, surface: a.surface, parking: a.parking, cap: a.cap, access: a.access, poly: poly(a.poly) })),
    detail: decodeDetail(j.detail),
    waterways: j.waterways.map((w: any): Waterway => ({ ...w, pts: ring(w.pts) })),
    rails: j.rails.map((r: any) => ({ pts: ring(r.pts) })),
    treeRows: j.treeRows.map((r: any) => ring(r.pts)),
    trees, bytes: wire, bytesUncompressed: text.length,
  };
}
