import type { BSoup, V3 } from './soup';

// The facade shader uses the same sash dimensions for walls without cut openings.
export const WINDOW = {
  georgianWidthFactor: 0.41, georgianWidthMin: 1.10, georgianWidthMax: 1.30,
  georgianHeightFactor: 0.60, georgianHeightMin: 2.04, georgianHeightMax: 2.36,
  dormWidthFactor: 0.38, dormWidthMin: 0.94, dormWidthMax: 1.15,
  dormHeightFactor: 0.44, dormHeightMin: 1.16, dormHeightMax: 1.52,
};

export const RECESSED_WALL = 20;
export const WINDOW_SASH = 40;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(value, min));

export function sashSize(bay: number, floor: number, dorm: boolean) {
  return dorm ? {
    w: clamp(bay * WINDOW.dormWidthFactor, WINDOW.dormWidthMin, WINDOW.dormWidthMax),
    h: clamp(floor * WINDOW.dormHeightFactor, WINDOW.dormHeightMin, WINDOW.dormHeightMax),
  } : {
    w: clamp(bay * WINDOW.georgianWidthFactor, WINDOW.georgianWidthMin, WINDOW.georgianWidthMax),
    h: clamp(floor * WINDOW.georgianHeightFactor, WINDOW.georgianHeightMin, WINDOW.georgianHeightMax),
  };
}

export function addSash(
  soup: BSoup, at: (u: number, y: number, depth?: number) => V3,
  u0: number, u1: number, y0: number, y1: number, dorm: boolean, wallNormal: V3, tangent: V3,
  rgb: V3, sill: V3, bid: number, facade: readonly number[],
) {
  const depth = dorm ? 0.12 : 0.18;
  const a = at(u0, y0), b = at(u1, y0), c = at(u1, y1), d = at(u0, y1);
  const e = at(u0, y0, depth), f = at(u1, y0, depth), g = at(u1, y1, depth), h = at(u0, y1, depth);
  const sash = [...facade];
  sash[3] += WINDOW_SASH;
  soup.quadF(e, f, g, h, rgb, bid, sash, wallNormal, [u0, y0, u1, y0, u1, y1, u0, y1]);

  const brick = [1, 3, 3, 8, -1, facade[5], 0];
  const trim = [1, 3, 3, 14, -1, facade[5], 0];
  const left = tangent, right = tangent.map((v) => -v);
  const shade = (gain: number) => rgb.map((v) => v * gain);
  soup.quadF(a, e, h, d, shade(0.60), bid, brick, left, [u0, y0, u0 + depth, y0, u0 + depth, y1, u0, y1]);
  soup.quadF(b, f, g, c, shade(0.58), bid, brick, right, [u1, y0, u1 - depth, y0, u1 - depth, y1, u1, y1]);
  soup.quadF(d, c, g, h, shade(0.47), bid, brick, [0, -1, 0], [u0, y1, u1, y1, u1, y1 + depth, u0, y1 + depth]);

  const sillTop = y0 - 0.01, sillBottom = y0 - 0.105, edge = 0.105, projection = -0.10;
  const l = at(u0 - edge, sillTop, projection), r = at(u1 + edge, sillTop, projection);
  const ll = at(u0 - edge, sillBottom, projection), rr = at(u1 + edge, sillBottom, projection);
  soup.quadF(l, r, at(u1 + edge, sillTop), at(u0 - edge, sillTop), sill, bid, trim, [0, 1, 0]);
  soup.quadF(a, b, f, e, sill, bid, trim, [0, 1, 0]);
  // Close the seam between the projecting slab and the window recess.
  soup.quadF(at(u0, sillTop), at(u1, sillTop), b, a, sill, bid, trim, wallNormal);
  soup.quadF(ll, rr, r, l, sill, bid, trim, wallNormal);
  soup.quadF(ll, l, at(u0 - edge, sillTop), at(u0 - edge, sillBottom), sill, bid, trim, right);
  soup.quadF(rr, r, at(u1 + edge, sillTop), at(u1 + edge, sillBottom), sill, bid, trim, left);
}

/** Recessed, shaded parking bay with concrete jambs, a guard wall below and a deck overhead. */
export function addGarageBay(
  soup: BSoup, at: (u: number, y: number, depth?: number) => V3, u0: number, u1: number,
  y0: number, y1: number, facing: V3, tangent: V3, rgb: V3, bid: number, seed: number,
) {
  const depth = 0.62, stone = [1, 3, 3, 14, -1, seed, 0];
  const a = at(u0, y0), b = at(u1, y0), c = at(u1, y1), d = at(u0, y1);
  const e = at(u0, y0, depth), f = at(u1, y0, depth), g = at(u1, y1, depth), h = at(u0, y1, depth);
  const shade = (ratio: number) => rgb.map(v => v * ratio);
  soup.quadF(e, f, g, h, shade(0.19), bid, stone, facing, undefined, undefined, shade(0.07));
  soup.quadF(a, e, h, d, shade(0.62), bid, stone, tangent);
  soup.quadF(b, f, g, c, shade(0.62), bid, stone, tangent.map(v => -v));
  soup.quadF(a, b, f, e, shade(0.80), bid, stone, [0, 1, 0]);
  soup.quadF(d, c, g, h, shade(0.37), bid, stone, [0, -1, 0]);
}
