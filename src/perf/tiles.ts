import type { Heightfield } from '../heightfield';

const CELLS = 48; // A multiple of both coarser terrain strides.
// Keep interior batches in the same positions when the heightfield bounds change.
const ANCHOR_X = -120, ANCHOR_Z = 35;

export function makeTiles(hf: Heightfield) {
  const size = hf.res * CELLS;
  const startX = ANCHOR_X + Math.floor((hf.x0 - ANCHOR_X) / size) * size;
  const startZ = ANCHOR_Z + Math.floor((hf.z0 - ANCHOR_Z) / size) * size;
  const columns = Math.ceil((hf.x0 + (hf.nx - 1) * hf.res - startX) / size);
  const rows = Math.ceil((hf.z0 + (hf.nz - 1) * hf.res - startZ) / size);
  const colAt = (x: number) => Math.min(columns - 1, Math.max(0, Math.floor((x - startX) / size)));
  const rowAt = (z: number) => Math.min(rows - 1, Math.max(0, Math.floor((z - startZ) / size)));
  const xAt = (col: number) => startX + col * size;
  const zAt = (row: number) => startZ + row * size;
  const key = (col: number, row: number) => row * columns + col;
  return { size, columns, rows, colAt, rowAt, xAt, zAt, key, cells: CELLS };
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
