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
