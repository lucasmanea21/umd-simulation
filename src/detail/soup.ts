// Small triangle-soup builder for detail geometry (non-indexed, vertex colours, per-vertex feature id for picking).
import * as THREE from 'three';

export type RGB = [number, number, number];
export const rgb = (hex: number): RGB => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };

export class Soup {
  pos: number[] = []; col: number[] = []; fid: number[] = []; surface: number[] = []; surfaceKind = 0;
  get tris() { return this.pos.length / 9; }
  tri(a: number[], b: number[], c: number[], k: RGB, id = 0) {
    this.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    for (let i = 0; i < 3; i++) { this.col.push(k[0], k[1], k[2]); this.fid.push(id); this.surface.push(this.surfaceKind); }
  }
  quad(a: number[], b: number[], c: number[], d: number[], k: RGB, id = 0) { this.tri(a, b, c, k, id); this.tri(a, c, d, k, id); }
  box(cx: number, y0: number, cz: number, sx: number, sy: number, sz: number, k: RGB, id = 0) {
    const x0 = cx - sx / 2, x1 = cx + sx / 2, z0 = cz - sz / 2, z1 = cz + sz / 2, y1 = y0 + sy;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], k, id);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], k, id);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], k, id);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], k, id);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], k, id);
  }
  cyl(cx: number, y0: number, cz: number, r: number, h: number, seg: number, k: RGB, id = 0) {
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      const p0 = [cx + Math.cos(a0) * r, 0, cz + Math.sin(a0) * r], p1 = [cx + Math.cos(a1) * r, 0, cz + Math.sin(a1) * r];
      this.quad([p0[0], y0, p0[2]], [p1[0], y0, p1[2]], [p1[0], y0 + h, p1[2]], [p0[0], y0 + h, p0[2]], k, id);
      this.tri([cx, y0 + h, cz], [p0[0], y0 + h, p0[2]], [p1[0], y0 + h, p1[2]], k, id);
    }
  }
  build(normals = true): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('fid', new THREE.Float32BufferAttribute(this.fid, 1));
    g.setAttribute('detailSurface', new THREE.Float32BufferAttribute(this.surface, 1));
    if (normals) g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}
