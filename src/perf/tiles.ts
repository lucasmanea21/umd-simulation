import type { Heightfield } from '../heightfield';

const CELLS = 48; // A multiple of both coarser terrain strides.

export function makeTiles(hf: Heightfield) {
  const size = hf.res * CELLS;
  const columns = Math.ceil((hf.nx - 1) / CELLS), rows = Math.ceil((hf.nz - 1) / CELLS);
  const colAt = (x: number) => Math.min(columns - 1, Math.max(0, Math.floor((x - hf.x0) / size)));
  const rowAt = (z: number) => Math.min(rows - 1, Math.max(0, Math.floor((z - hf.z0) / size)));
  const key = (col: number, row: number) => row * columns + col;
  return { size, columns, rows, colAt, rowAt, key, cells: CELLS };
}

/** Clip in XZ and interpolate Y to retain the original drape and bridge deck. */
export function clipEdge(vertices: number[][], axis: 0 | 2, edge: number, sign: -1 | 1) {
  const clipped: number[][] = [];
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const a = vertices[j], b = vertices[i];
    const da = sign * (a[axis] - edge), db = sign * (b[axis] - edge);
    if (da * db < 0) {
      const fraction = da / (da - db);
      const intersection = a.map((value, k) => value + (b[k] - value) * fraction);
      intersection[axis] = edge;
      clipped.push(intersection);
    }
    if (db >= 0) clipped.push(b);
  }
  return clipped;
}
