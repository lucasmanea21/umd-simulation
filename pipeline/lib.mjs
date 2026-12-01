// Shared helpers for the pipeline: constants, cached HTTP, projection.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const CACHE = join(ROOT, 'pipeline/cache');
export const OUT = join(ROOT, 'data/world');
export const UA = 'umd-campus-pipeline/0.1 (open-data campus visualisation; cached, low volume)';

export const ORIGIN = { lat: 38.9859, lon: -76.9423 };
// Final bbox (see ARCHITECTURE.md / data/world/meta.json). Set by the bbox decision after inspecting the campus polygon.
export const BBOX = { south: 38.9795, west: -76.9575, north: 38.9985, east: -76.9245 };

export const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const R = 6378137;
const LAT0 = (ORIGIN.lat * Math.PI) / 180;
const KX = (R * Math.PI) / 180 * Math.cos(LAT0);
const KZ = (R * Math.PI) / 180;
/** lon/lat -> local metres (x east, z south). */
export const project = (lon, lat) => [(lon - ORIGIN.lon) * KX, -(lat - ORIGIN.lat) * KZ];
export const unproject = (x, z) => [ORIGIN.lon + x / KX, ORIGIN.lat - z / KZ];

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const log = (...a) => console.log('[pipeline]', ...a);

async function fetchTimeout(url, opts, ms) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try { return await fetch(url, { ...opts, signal: ac.signal }); } finally { clearTimeout(t); }
}

/** Run an Overpass query with mirror fallback + backoff. Cached by name under pipeline/cache/osm/. */
export async function overpass(name, query, { force = false } = {}) {
  const file = join(CACHE, 'osm', `${name}.json`);
  if (!force && existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  mkdirSync(dirname(file), { recursive: true });
  let lastErr;
  for (let round = 0; round < 4; round++) {
    for (const ep of OVERPASS) {
      try {
        log(`overpass ${name} via ${new URL(ep).host} (round ${round + 1})`);
        const res = await fetchTimeout(ep, {
          method: 'POST',
          headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'data=' + encodeURIComponent(query),
        }, 30000);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();
        const json = JSON.parse(text);
        if (json.remark && /error|timed out/i.test(json.remark)) throw new Error(json.remark);
        json._fetched = new Date().toISOString();
        json._endpoint = ep;
        writeFileSync(file, JSON.stringify(json));
        return json;
      } catch (e) {
        lastErr = e;
        log(`  failed: ${e.cause?.code ?? e.message}`);
      }
    }
    await sleep(5000 * (round + 1));
  }
  throw new Error(`overpass ${name} failed: ${lastErr?.message}`);
}

/** highway=crossing nodes -> DPoint-style records [id, x_dm, z_dm, 0, {crossing?, markings?}] inside `inRect`. Shared by build.mjs and patch-crossing-nodes.mjs. */
export function crossingNodeRecords(elements, inRect) {
  const out = [];
  for (const el of elements) {
    const t = el.tags ?? {};
    if (el.type !== 'node' || t.highway !== 'crossing') continue;
    const p = project(el.lon, el.lat); if (!inRect(p)) continue;
    const tg = {};
    if (t.crossing) tg.crossing = String(t.crossing).slice(0, 30);
    if (t['crossing:markings']) tg.markings = String(t['crossing:markings']).slice(0, 30);
    const rec = [el.id, Math.round(p[0] * 10), Math.round(p[1] * 10), 0];
    if (Object.keys(tg).length) rec.push(tg);
    out.push(rec);
  }
  return out.sort((a, b) => a[0] - b[0]);
}
