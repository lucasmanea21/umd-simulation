// Planar geometry helpers (local metres).
export const area2 = (r) => { let a = 0; for (let i = 0, n = r.length; i < n; i++) { const p = r[i], q = r[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1]; } return a; };
export const area = (r) => Math.abs(area2(r)) / 2;
export function pip(pt, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if (zi > pt[1] !== zj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
export function centroid(r) {
  let a = 0, cx = 0, cz = 0;
  for (let i = 0, n = r.length; i < n; i++) {
    const p = r[i], q = r[(i + 1) % n], c = p[0] * q[1] - q[0] * p[1];
    a += c; cx += (p[0] + q[0]) * c; cz += (p[1] + q[1]) * c;
  }
  if (Math.abs(a) < 1e-9) return [r[0][0], r[0][1]];
  return [cx / (3 * a), cz / (3 * a)];
}
/** Sutherland–Hodgman clip of a ring against an axis-aligned rect. */
export function clipRing(ring, [x0, z0, x1, z1]) {
  const edges = [
    [(p) => p[0] >= x0, (a, b) => [x0, a[1] + ((b[1] - a[1]) * (x0 - a[0])) / (b[0] - a[0])]],
    [(p) => p[0] <= x1, (a, b) => [x1, a[1] + ((b[1] - a[1]) * (x1 - a[0])) / (b[0] - a[0])]],
    [(p) => p[1] >= z0, (a, b) => [a[0] + ((b[0] - a[0]) * (z0 - a[1])) / (b[1] - a[1]), z0]],
    [(p) => p[1] <= z1, (a, b) => [a[0] + ((b[0] - a[0]) * (z1 - a[1])) / (b[1] - a[1]), z1]],
  ];
  let out = ring;
  for (const [inside, inter] of edges) {
    const inp = out; out = [];
    for (let i = 0; i < inp.length; i++) {
      const cur = inp[i], prev = inp[(i + inp.length - 1) % inp.length];
      if (inside(cur)) { if (!inside(prev)) out.push(inter(prev, cur)); out.push(cur); }
      else if (inside(prev)) out.push(inter(prev, cur));
    }
    if (!out.length) return [];
  }
  return out;
}
/** Clip a polyline to a rect (Liang–Barsky per segment); returns array of polylines. */
export function clipLine(pts, [x0, z0, x1, z1]) {
  const outs = []; let cur = null;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const dx = bx - ax, dz = bz - az; let t0 = 0, t1 = 1, ok = true;
    for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dz, az - z0], [dz, z1 - az]]) {
      if (p === 0) { if (q < 0) ok = false; } else { const r = q / p; if (p < 0) { if (r > t1) ok = false; else if (r > t0) t0 = r; } else { if (r < t0) ok = false; else if (r < t1) t1 = r; } }
    }
    if (!ok) { cur = null; continue; }
    const a = [ax + t0 * dx, az + t0 * dz], b = [ax + t1 * dx, az + t1 * dz];
    if (!cur || t0 > 0) { cur = [a]; outs.push(cur); }
    cur.push(b);
    if (t1 < 1) cur = null;
  }
  return outs.filter((l) => l.length >= 2);
}
/** Assemble closed rings from way segments (arrays of [lon,lat]) by matching endpoints. */
export function assembleRings(segs) {
  const key = (p) => p[0] + ',' + p[1];
  const rest = segs.filter((s) => s.length >= 2).map((s) => s.slice());
  const rings = [];
  while (rest.length) {
    let chain = rest.pop();
    for (;;) {
      if (key(chain[0]) === key(chain[chain.length - 1]) && chain.length >= 4) break;
      const end = key(chain[chain.length - 1]); const start = key(chain[0]);
      let idx = rest.findIndex((s) => key(s[0]) === end);
      if (idx >= 0) { chain = chain.concat(rest.splice(idx, 1)[0].slice(1)); continue; }
      idx = rest.findIndex((s) => key(s[s.length - 1]) === end);
      if (idx >= 0) { chain = chain.concat(rest.splice(idx, 1)[0].reverse().slice(1)); continue; }
      idx = rest.findIndex((s) => key(s[s.length - 1]) === start);
      if (idx >= 0) { chain = rest.splice(idx, 1)[0].concat(chain.slice(1)); continue; }
      idx = rest.findIndex((s) => key(s[0]) === start);
      if (idx >= 0) { chain = rest.splice(idx, 1)[0].reverse().concat(chain.slice(1)); continue; }
      break;
    }
    if (key(chain[0]) === key(chain[chain.length - 1]) && chain.length >= 4) rings.push(chain.slice(0, -1));
  }
  return rings;
}
