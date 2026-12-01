// Triangle soup for building chunks: the TriSoup layout (position, normal, color, uv, bid, aFacA, aFacB) plus
//   - per-vertex colours (`triV`), used for vertex-level shading such as darker eave soffits
//   - `aGround` (float): local ground height above the wall base at that vertex, interpolated along the wall, so the
//     facade shader can darken the wall where it meets the terrain (contact ambient occlusion). -1000 = no ground contact.
import * as THREE from 'three';

export type V3 = readonly number[];
const PLAIN_FAC = [1, 3, 3, 9, -1, 0, 0];
export const NO_GROUND = -1000;

export class BSoup {
  pos: number[] = []; nor: number[] = []; col: number[] = []; uv: number[] = []; bid: number[] = [];
  facA: number[] = []; facB: number[] = []; ground: number[] = [];
  readonly withFacade = true;
  get tris() { return this.pos.length / 9; }

  /** TriSoup-compatible: one colour for the triangle; forces the normal up when `forceUp`. */
  tri(a: V3, b: V3, c: V3, r: number, g: number, bl: number, bid = -1, uvs?: number[], forceUp = false, fac?: readonly number[], grounds?: readonly number[]) {
    this.triV(a, b, c, [r, g, bl], [r, g, bl], [r, g, bl], bid, uvs, forceUp, fac, grounds);
  }

  triV(a: V3, b: V3, c: V3, ca: V3, cb: V3, cc: V3, bid = -1, uvs?: number[], forceUp = false, fac?: readonly number[], grounds?: readonly number[]) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    let gr = grounds;
    if (forceUp && ny < 0) {
      [b, c] = [c, b]; [cb, cc] = [cc, cb]; nx = -nx; ny = -ny; nz = -nz;
      if (uvs) uvs = [uvs[0], uvs[1], uvs[4], uvs[5], uvs[2], uvs[3]];
      if (gr) gr = [gr[0], gr[2], gr[1]];
    }
    const l = Math.hypot(nx, ny, nz); if (l < 1e-12) return;
    nx /= l; ny /= l; nz /= l;
    const P = [a, b, c], C = [ca, cb, cc], f = fac ?? PLAIN_FAC;
    for (let k = 0; k < 3; k++) {
      this.pos.push(P[k][0], P[k][1], P[k][2]); this.nor.push(nx, ny, nz); this.col.push(C[k][0], C[k][1], C[k][2]); this.bid.push(bid);
      this.uv.push(uvs ? uvs[k * 2] : 0.04, uvs ? uvs[k * 2 + 1] : 0.04);
      this.facA.push(f[0], f[1], f[2], f[3]); this.facB.push(f[4], f[5], f[6]);
      this.ground.push(gr ? gr[k] : NO_GROUND);
    }
  }

  /** Quad a-b-c-d (counter-clockwise seen from the side it faces), with optional uv per corner and ground per corner. */
  quad(a: V3, b: V3, c: V3, d: V3, rgb: V3, bid: number, fac: readonly number[], uvs?: number[], grounds?: readonly number[], forceUp = false) {
    this.tri(a, b, c, rgb[0], rgb[1], rgb[2], bid, uvs && [uvs[0], uvs[1], uvs[2], uvs[3], uvs[4], uvs[5]], forceUp, fac, grounds && [grounds[0], grounds[1], grounds[2]]);
    this.tri(a, c, d, rgb[0], rgb[1], rgb[2], bid, uvs && [uvs[0], uvs[1], uvs[4], uvs[5], uvs[6], uvs[7]], forceUp, fac, grounds && [grounds[0], grounds[2], grounds[3]]);
  }

  /** Quad a-b-c-d oriented so its normal points along `facing`, whatever the corner order. uvs/grounds follow a, b, c, d. */
  quadF(a: V3, b: V3, c: V3, d: V3, rgb: V3, bid: number, fac: readonly number[], facing: V3, uvs?: number[], grounds?: readonly number[], rgbTop?: V3) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (Math.abs(nx) + Math.abs(ny) + Math.abs(nz) < 1e-12) { // degenerate first triangle: use a-c-d
      const wx = d[0] - a[0], wy = d[1] - a[1], wz = d[2] - a[2];
      nx = vy * wz - vz * wy; ny = vz * wx - vx * wz; nz = vx * wy - vy * wx;
    }
    const top = rgbTop ?? rgb;
    const cs = [rgb, rgb, top, top];
    if (nx * facing[0] + ny * facing[1] + nz * facing[2] >= 0) {
      this.triV(a, b, c, cs[0], cs[1], cs[2], bid, uvs && [uvs[0], uvs[1], uvs[2], uvs[3], uvs[4], uvs[5]], false, fac, grounds && [grounds[0], grounds[1], grounds[2]]);
      this.triV(a, c, d, cs[0], cs[2], cs[3], bid, uvs && [uvs[0], uvs[1], uvs[4], uvs[5], uvs[6], uvs[7]], false, fac, grounds && [grounds[0], grounds[2], grounds[3]]);
    } else {
      this.triV(a, c, b, cs[0], cs[2], cs[1], bid, uvs && [uvs[0], uvs[1], uvs[4], uvs[5], uvs[2], uvs[3]], false, fac, grounds && [grounds[0], grounds[2], grounds[1]]);
      this.triV(a, d, c, cs[0], cs[3], cs[2], bid, uvs && [uvs[0], uvs[1], uvs[6], uvs[7], uvs[4], uvs[5]], false, fac, grounds && [grounds[0], grounds[3], grounds[2]]);
    }
  }

  /** Triangle oriented along `facing`. */
  triF(a: V3, b: V3, c: V3, rgb: V3, bid: number, fac: readonly number[], facing: V3, uvs?: number[]) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * facing[0] + ny * facing[1] + nz * facing[2] >= 0) this.triV(a, b, c, rgb, rgb, rgb, bid, uvs, false, fac);
    else this.triV(a, c, b, rgb, rgb, rgb, bid, uvs && [uvs[0], uvs[1], uvs[4], uvs[5], uvs[2], uvs[3]], false, fac);
  }

  build(withBid = false): THREE.BufferGeometry | null {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aFacA', new THREE.Float32BufferAttribute(this.facA, 4));
    g.setAttribute('aFacB', new THREE.Float32BufferAttribute(this.facB, 3));
    g.setAttribute('aGround', new THREE.Float32BufferAttribute(this.ground, 1));
    if (withBid) g.setAttribute('bid', new THREE.Float32BufferAttribute(this.bid, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}
