import * as THREE from 'three';

const PLAIN_FAC = [1, 3, 3, 9, -1, 0, 0] as const;
/** Growable non-indexed triangle soup with position/normal/colour/uv/bid attributes -> one BufferGeometry. */
export class TriSoup {
  pos: number[] = []; nor: number[] = []; col: number[] = []; uv: number[] = []; bid: number[] = [];
  /** Optional facade attributes (aFacA vec4 + aFacB vec3), enabled by `new TriSoup(true)`. */
  facA: number[] = []; facB: number[] = [];
  constructor(public withFacade = false) {}
  get tris() { return this.pos.length / 9; }
  /** Add triangle; forces the face normal to point toward `up` hint if given (+1 / -1 for y), else keeps winding. */
  tri(a: number[], b: number[], c: number[], r: number, g: number, bl: number, bid = -1, uvs?: number[], forceUp = false, fac?: readonly number[]) {
    let ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (forceUp && ny < 0) { [b, c] = [c, b]; nx = -nx; ny = -ny; nz = -nz; if (uvs) uvs = [uvs[0], uvs[1], uvs[4], uvs[5], uvs[2], uvs[3]]; }
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const P = [a, b, c];
    for (let k = 0; k < 3; k++) {
      this.pos.push(P[k][0], P[k][1], P[k][2]); this.nor.push(nx, ny, nz); this.col.push(r, g, bl); this.bid.push(bid);
      this.uv.push(uvs ? uvs[k * 2] : 0.04, uvs ? uvs[k * 2 + 1] : 0.04);
      if (this.withFacade) { const f = fac ?? PLAIN_FAC, o = fac && fac.length === 21 ? k * 7 : 0; this.facA.push(f[o], f[o + 1], f[o + 2], f[o + 3]); this.facB.push(f[o + 4], f[o + 5], f[o + 6]); }
    }
  }
  build(withBid = false): THREE.BufferGeometry | null {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.withFacade) { g.setAttribute('aFacA', new THREE.Float32BufferAttribute(this.facA, 4)); g.setAttribute('aFacB', new THREE.Float32BufferAttribute(this.facB, 3)); }
    if (withBid) g.setAttribute('bid', new THREE.Float32BufferAttribute(this.bid, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

export const CHUNK = 256;
export const chunkKey = (x: number, z: number) => `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;

/** Deterministic PRNG. */
export function mulberry32(a: number) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function pip(x: number, z: number, r: number[]): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const xi = r[i], zi = r[i + 1], xj = r[j], zj = r[j + 1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Triangulate polygon with holes -> triangles as index triples into the combined vertex list [outer..., holes...]. */
export function triangulate(outer: number[], holes: number[][]): { verts: number[][]; idx: number[] } {
  const toV = (r: number[]) => { const o: THREE.Vector2[] = []; for (let i = 0; i < r.length; i += 2) o.push(new THREE.Vector2(r[i], r[i + 1])); return o; };
  const c = toV(outer), hs = holes.map(toV);
  const faces = THREE.ShapeUtils.triangulateShape(c, hs);
  const verts = [...c, ...hs.flat()].map((v) => [v.x, v.y]);
  return { verts, idx: faces.flat() };
}
