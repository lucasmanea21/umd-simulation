import type { World } from './world';

/** Regular terrain grid. Triangulation (diagonal b–c) matches the terrain mesh so draped features sit exactly on it. */
export class Heightfield {
  readonly res: number; readonly nx: number; readonly nz: number; readonly x0: number; readonly z0: number; readonly h: Float32Array;
  constructor(t: World['terrain']) { this.res = t.res; this.nx = t.nx; this.nz = t.nz; this.x0 = t.x0; this.z0 = t.z0; this.h = t.h; }
  at(i: number, j: number): number { return this.h[Math.max(0, Math.min(this.nz - 1, j)) * this.nx + Math.max(0, Math.min(this.nx - 1, i))]; }
  heightAt(x: number, z: number): number {
    const u = (x - this.x0) / this.res, v = (z - this.z0) / this.res;
    const i = Math.max(0, Math.min(this.nx - 2, Math.floor(u))), j = Math.max(0, Math.min(this.nz - 2, Math.floor(v)));
    const fu = Math.max(0, Math.min(1, u - i)), fv = Math.max(0, Math.min(1, v - j));
    const a = this.at(i, j), b = this.at(i + 1, j), c = this.at(i, j + 1), d = this.at(i + 1, j + 1);
    return fu + fv <= 1 ? a + (b - a) * fu + (c - a) * fv : d + (c - d) * (1 - fu) + (b - d) * (1 - fv);
  }
  /** Minimum terrain height under a polygon (vertices + grid nodes inside its bbox that fall inside it). */
  minUnder(outer: number[], inside: (x: number, z: number) => boolean): number {
    let m = Infinity, x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < outer.length; i += 2) {
      m = Math.min(m, this.heightAt(outer[i], outer[i + 1]));
      x0 = Math.min(x0, outer[i]); x1 = Math.max(x1, outer[i]); z0 = Math.min(z0, outer[i + 1]); z1 = Math.max(z1, outer[i + 1]);
    }
    for (let x = Math.ceil((x0 - this.x0) / this.res) * this.res + this.x0; x <= x1; x += this.res)
      for (let z = Math.ceil((z0 - this.z0) / this.res) * this.res + this.z0; z <= z1; z += this.res)
        if (inside(x, z)) m = Math.min(m, this.heightAt(x, z));
    return m;
  }
}
