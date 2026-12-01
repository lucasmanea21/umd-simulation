import type { BSoup, V3 } from './soup';

/** Project the upper centre bays, then cap them with a shallow slate pediment. */
export function addPavilion(
  soup: BSoup, at: (u: number, y: number, depth?: number) => V3, u0: number, u1: number,
  base: number, eave: number, rgb: V3, stone: V3, slate: V3, facing: V3, tangent: V3,
  facade: readonly number[], bid: number,
) {
  const projection = -0.42, width = u1 - u0, yTop = eave - 0.21;
  const brick = [1, 3, 3, 8, -1, facade[5], 0], trim = [1, 3, 3, 14, -1, facade[5], 0];
  const roof = [1, 3, 3, 6, -1, facade[5], 0];
  const a = at(u0, base, projection), b = at(u1, base, projection);
  const c = at(u1, yTop, projection), d = at(u0, yTop, projection);
  soup.quadF(a, b, c, d, rgb, bid, facade, facing, [u0, base, u1, base, u1, yTop, u0, yTop]);
  for (const side of [-1, 1]) {
    const u = side < 0 ? u0 : u1;
    // The return reaches into the parent shell to avoid a hairline at the cornice.
    soup.quadF(at(u, base, projection), at(u, base, 0.01), at(u, yTop, 0.01), at(u, yTop, projection),
      rgb, bid, brick, tangent.map(v => v * side),
      [0, base, -projection, base, -projection, yTop, 0, yTop]);
  }
  soup.quadF(a, b, at(u1, base), at(u0, base), stone, bid, trim, [0, -1, 0]);
  const margin = 0.12, front = projection - 0.12;
  const left = u0 - margin, right = u1 + margin, mid = (left + right) / 2;
  const crown = eave + Math.min(1.85, width * 0.19);
  const l = at(left, eave, front), r = at(right, eave, front), m = at(mid, crown, front);
  soup.quadF(at(left, yTop - 0.04, front), at(right, yTop - 0.04, front), r, l, stone, bid, trim, facing);
  soup.triF(l, r, m, rgb, bid, brick, facing, [0, eave, width, eave, width / 2, crown]);
  const back = 2.1;
  for (const end of [left, right]) {
    const a = at(end, eave, front), b = at(end, eave, back), c = at(mid, crown, back);
    soup.quadF(a, b, c, m, slate, bid, roof, [0, 1, 0],
      [0, 0, back - front, 0, back - front, width / 2, 0, width / 2]);
    soup.quadF(a, m, at(mid, crown - 0.09, front), at(end, eave - 0.09, front),
      stone, bid, trim, facing);
  }
  soup.triF(at(left, eave, back), at(right, eave, back), at(mid, crown, back),
    rgb, bid, brick, facing.map(v => -v), [0, eave, width, eave, width / 2, crown]);
}
