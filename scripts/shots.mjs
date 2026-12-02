// Visual audit shots: renders named viewpoints across campus to PNG for eyeballing (art review, before/after).
// Images go OUTSIDE the repo (default /home/box/agent-work/umd-shots/before) and must never be committed.
//
//   node scripts/shots.mjs                       build, preview, render every view
//   node scripts/shots.mjs --out /tmp/after      output directory
//   node scripts/shots.mjs --tier high           desktop tier (low|med|high, default med); phone views always use phone defaults
//   node scripts/shots.mjs --views mall,phone-   comma-separated substrings of view names
//   node scripts/shots.mjs --skip-build          reuse dist/ (or set UMD_URL to use a running server)
//   node scripts/shots.mjs --drs 0               freeze dynamic resolution (default: on, i.e. the real path)
//   node scripts/shots.mjs --photo-batch 1       use the Batch 1 building reference poses
//
// Desktop: 1600x900 CSS px, DPR 1. Phone: 390x844 CSS px, DPR 3, iPhone UA, touch, no ?q= (so the app picks its
// own mobile tier, pixel-ratio cap and DRS floor exactly as on a real phone). Rendering is SwiftShader (same flags as
// eval/smoke), so DRS will drop towards its floor: the manifest records the render scale of every shot.
// Each view is placed through window.__umdDebug (player, nav, world, grid), then settles ~2 s for DRS/LOD/tree tiles.
import { chromium } from 'playwright-core';
import { build, preview } from 'vite';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf('--' + name); return i >= 0 ? argv[i + 1] : def; };
const flag = (name) => argv.includes('--' + name);
const photoBatch = opt('photo-batch');
if (photoBatch !== undefined && photoBatch !== '1') throw new Error('--photo-batch must be 1');
const OUT = resolve(opt('out', photoBatch ? '/home/box/agent-work/umd-shots/photo-batch1' : '/home/box/agent-work/umd-shots/before'));
const TIER = opt('tier', 'med');
const FILTER = opt('views', '')?.split(',').filter(Boolean) ?? [];
const DRS = opt('drs', '1');
const SETTLE = Number(opt('settle', '2200'));
if (!['low', 'med', 'high'].includes(TIER)) throw new Error('--tier must be low|med|high');
if (OUT.startsWith(ROOT)) throw new Error('--out must be outside the repo (never commit images)');

const CHROME = [process.env.CHROME, '/usr/bin/google-chrome', '/usr/local/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && existsSync(p));
if (!CHROME) throw new Error('Set CHROME to a Chrome or Chromium executable.');
const ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--no-sandbox'];
const PHONE = {
  viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
};
const DESKTOP = { viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 };

// View specs (local metres, x east, z south; origin = McKeldin Mall centre):
//   at:      landmark id → its nav standing point, facing the footprint centre
//   close:   metres; walk from the standing point toward the centre until this far from the first wall hit
//   building: OSM name → stand `close` m from its wall, approaching from `from` [x,z]
//   pos/look: explicit position and look-at point; road: name + near → stand on the verge looking along the road
//   area: { kind, near } → stand `standOff` m outside the polygon vertex nearest `near`, looking at the area
//   fly: eye height above terrain (m), pitch (rad)
//   turn: extra yaw (rad), pitch: camera pitch (rad)
const VIEWS = [
  { name: 'mall-west-to-mckeldin', pos: [0, 0], look: [-244, 0] },
  { name: 'mall-east-to-admin', pos: [-170, 8], look: [216, 0] },
  { name: 'mall-cross-north-side', pos: [20, 45], look: [-60, -80] },
  { name: 'mckeldin-library', at: 'mckeldin-library' },
  { name: 'main-admin', at: 'main-administration' },
  { name: 'memorial-chapel', at: 'memorial-chapel' },
  { name: 'testudo-closeup', pos: [-189, 3], look: [-197, -1], pitch: -0.08 },
  { name: 'stamp', at: 'stamp-student-union' },
  { name: 'iribe', at: 'brendan-iribe-center' },
  { name: 'lefrak', at: 'lefrak-hall' },
  { name: 'hornbake', at: 'hornbake-library' },
  { name: 'clarice-smith', at: 'clarice-smith-performing-arts-center' },
  { name: 'dorms-north-denton-ellicott', pos: [-560, -640], look: [-664, -706] },
  { name: 'dorms-south-campus-commons', pos: [-120, 280], look: [-193, 360] },
  { name: 'xfinity-center', at: 'xfinity-center' },
  { name: 'secu-stadium', at: 'secu-stadium' },
  { name: 'road-regents-drive', road: 'Regents Drive', near: [184, -110] },
  { name: 'road-campus-drive', road: 'Campus Drive', near: [100, -188] },
  { name: 'route1-baltimore-ave', road: 'Baltimore Avenue', near: [680, -200] },
  { name: 'parking-lot-1c', pos: [-700, 30], look: [-780, -10] },
  { name: 'wooded-edge', area: { kind: 'wood', near: [-617, 468] }, standOff: 18 },
  { name: 'campus-edge-east-pond', area: { kind: 'water', near: [1015, -86] }, standOff: 25 },
  { name: 'vista-campus-drive-long', pos: [-400, -100], look: [600, -190] },
  // building close-ups at 15-30 m (owner: buildings are priority #1)
  { name: 'close-mall-ring-tydings', pos: [-150, 72], look: [-150, 116] },
  { name: 'close-mall-ring-francis-scott-key', pos: [-60, 50], look: [-75, 93] },
  { name: 'close-mall-ring-marie-mount', pos: [130, 45], look: [130, 100] },
  { name: 'close-mckeldin-library', pos: [-180, -7], look: [-244, -7] },
  { name: 'close-memorial-chapel', pos: [120, 155], look: [120, 195] },
  { name: 'close-stamp', pos: [-207, -182], look: [-207, -250] },
  { name: 'close-iribe', pos: [530, -318], look: [530, -380] },
  { name: 'close-dorm-ellicott', pos: [-378, -628], look: [-378, -662] },
  { name: 'close-generic-academic', building: 'Woods Hall', from: [37, 40], close: 20 },
  // high fly views
  { name: 'fly-mall-overview', fly: 110, pos: [380, 60], look: [-200, 0], pitch: -0.32 },
  { name: 'fly-north-campus', fly: 160, pos: [-100, -150], look: [-500, -750], pitch: -0.35 },
  // landmark checks (Workstream A, added 2026-12-01)
  { name: 'fly-low-mall-south-ring', fly: 35, pos: [60, 20], look: [100, 110], pitch: -0.28 },
  { name: 'close-chapel-front', pos: [190, 194], look: [150, 194] },
  { name: 'close-stamp-portico', pos: [-205, -165], look: [-205, -215] },
  { name: 'close-xfinity-entrance', pos: [-48, -1072], look: [0, -1072] },
  { name: 'close-testudo-statue', pos: [-190, -3], look: [-196.4, -7.9], pitch: -0.14 },
  { name: 'fly-secu-stadium', fly: 70, pos: [-480, -420], look: [-700, -560], pitch: -0.3 },
  // phone (390x844 @3x, mobile defaults)
  { name: 'phone-mall-west', phone: true, pos: [0, 0], look: [-244, 0] },
  { name: 'phone-stamp', phone: true, at: 'stamp-student-union' },
  { name: 'phone-mckeldin-library', phone: true, at: 'mckeldin-library' },
  { name: 'phone-regents-drive', phone: true, road: 'Regents Drive', near: [184, -110] },
  { name: 'close-mall-ring-symons', building: 'Symons Hall', from: [130, -48], close: 24, pitch: 0.13 },
  { name: 'close-generic-parking', pos: [16, -405], look: [74, -408], pitch: 0.10 },
  { name: 'close-generic-modern', pos: [-137, 320], look: [-185, 360], pitch: 0.08 },
  { name: 'close-generic-glass', pos: [802, -756], look: [847, -803], pitch: 0.14 },
  { name: 'close-generic-woods-entry', pos: [37, 60], look: [37, 71], pitch: 0.15 },
  { name: 'phone-generic-academic', phone: true, building: 'Woods Hall', from: [37, 40], close: 20 },
];
const photoRefs = photoBatch ? JSON.parse(readFileSync(join(ROOT, 'data/buildings/refs/photo-batch1.json'), 'utf8')) : [];
const photoViews = photoRefs.flatMap(({ osmId, shot }) => shot
  ? [{ ...shot, name: String(osmId) }, ...(shot.extraViews ?? [])]
  : []);

function checkPhotoModels(refs) {
  const { world, lm, bld } = window.__umdDebug;
  return refs.flatMap(({ osmId, osmType, name, model, status }) => {
    if (osmType === 'node') return lm.props.some(p => p.id === model) ? [] : [name + ' has no rendered prop'];
    const b = world.buildings.find(b => b.id === osmId && b.osm === osmType);
    if (!b) return [name + ' has no mapped footprint'];
    const photo = lm.photoFor(b);
    if (status === 'no-photo') return photo ? [name + ' has photo provenance'] : [];
    if (photo?.id !== model) return [name + ' has no matching reference spec'];
    const parts = b.hidden ? world.buildings.filter(part => part.parent === b.id && !part.hidden) : [b];
    if (!parts.length) return [name + ' has no rendered parts'];
    const rendered = p => bld.info.has(p.idx) && lm.facadeOverrides.has(p.id)
      || lm.facades.some(f => f.idx === p.idx && f.photo === model)
      || lm.venues.some(v => v.idx === p.idx);
    return parts.some(rendered) ? [] : [name + ' has no rendered photo model'];
  });
}

const log = (...a) => console.log('[shots]', ...a);

async function startServer() {
  if (process.env.UMD_URL) return { url: process.env.UMD_URL, close: async () => {} };
  const configFile = join(ROOT, 'vite.config.ts');
  if (!flag('skip-build') || !existsSync(join(ROOT, 'dist/index.html'))) await build({ root: ROOT, configFile, logLevel: 'warn' });
  const server = await preview({ root: ROOT, configFile, preview: { host: '127.0.0.1', port: 5311, strictPort: false }, logLevel: 'warn' });
  return { url: server.resolvedUrls.local[0], close: () => new Promise((r) => server.httpServer.close(r)) };
}

// Runs in the page: resolves a view spec to a pose and applies it. Returns the pose for the manifest.
function place(v) {
  const { player, nav, world, grid, hf, camera } = window.__umdDebug;
  const yawTo = (fx, fz, tx, tz) => Math.atan2(-(tx - fx), -(tz - fz));
  let x, z, yaw, note = '';
  // walk from (x,z) along yaw until a building is hit, then back off to `dist` metres from it
  // (`stopAt`: also stop at this distance, e.g. a statue centre with no collider)
  const approach = (sx, sz, y, dist, stopAt = 400) => {
    const fx = -Math.sin(y), fz = -Math.cos(y);
    for (let d = 0; d < 400; d += 0.5) if (d >= stopAt || grid.hit(sx + fx * d, sz + fz * d, 0)) {
      const back = Math.max(0, d - dist); return [sx + fx * back, sz + fz * back, d];
    }
    return [sx, sz, -1];
  };
  if (v.at) {
    const s = nav.spot(v.at); if (!s) throw new Error('unknown landmark ' + v.at);
    x = s.x; z = s.z; yaw = s.yaw;
    if (v.close) { const r = approach(x, z, yaw, v.close, Math.hypot(s.cx - x, s.cz - z)); x = r[0]; z = r[1]; note = `wall at ${r[2].toFixed(1)} m from spot`; }
  } else if (v.building) {
    const b = world.buildings.find((b) => b.name === v.building); if (!b) throw new Error('no building ' + v.building);
    const r0 = b.polys[0].outer; let cx = 0, cz = 0; for (let i = 0; i < r0.length; i += 2) { cx += r0[i]; cz += r0[i + 1]; } cx /= r0.length / 2; cz /= r0.length / 2;
    const [fx, fz] = v.from, d0 = Math.hypot(cx - fx, cz - fz);
    // start 80 m out from the centre on the `from` side
    const sx = cx + (fx - cx) / d0 * 80, sz = cz + (fz - cz) / d0 * 80;
    yaw = yawTo(sx, sz, cx, cz); const r = approach(sx, sz, yaw, v.close ?? 20); x = r[0]; z = r[1];
  } else if (v.road) {
    let best = null;
    for (const r of world.roads) if (r.name === v.road) for (let i = 0; i + 3 < r.pts.length; i += 2) {
      const mx = (r.pts[i] + r.pts[i + 2]) / 2, mz = (r.pts[i + 1] + r.pts[i + 3]) / 2, d = Math.hypot(mx - v.near[0], mz - v.near[1]);
      if (!best || d < best.d) best = { d, mx, mz, dx: r.pts[i + 2] - r.pts[i], dz: r.pts[i + 3] - r.pts[i + 1], w: r.w };
    }
    if (!best) throw new Error('no road ' + v.road);
    const L = Math.hypot(best.dx, best.dz), ux = best.dx / L, uz = best.dz / L;
    x = best.mx - uz * (best.w / 2 + 1.5); z = best.mz + ux * (best.w / 2 + 1.5);
    yaw = yawTo(x, z, x + ux * 100, z + uz * 100);
  } else if (v.area) {
    const cands = world.areas.filter((a) => a.kind === v.area.kind);
    let best = null;
    for (const a of cands) { const r = a.poly.outer; let cx = 0, cz = 0; for (let i = 0; i < r.length; i += 2) { cx += r[i]; cz += r[i + 1]; } cx /= r.length / 2; cz /= r.length / 2;
      const d = Math.hypot(cx - v.area.near[0], cz - v.area.near[1]); if (!best || d < best.d) best = { d, a, cx, cz }; }
    const r = best.a.poly.outer; let vi = 0, vd = 1e9;
    for (let i = 0; i < r.length; i += 2) { const d = Math.hypot(r[i], r[i + 1]); if (d < vd) { vd = d; vi = i; } } // vertex nearest campus centre
    const vx = r[vi], vz = r[vi + 1], ox = vx - best.cx, oz = vz - best.cz, ol = Math.hypot(ox, oz);
    x = vx + ox / ol * (v.standOff ?? 15); z = vz + oz / ol * (v.standOff ?? 15); yaw = yawTo(x, z, best.cx, best.cz);
  } else { [x, z] = v.pos; yaw = yawTo(x, z, v.look[0], v.look[1]); }
  yaw += v.turn ?? 0;
  player.fly = !!v.fly;
  player.spawn(x, z, yaw);
  if (v.look && Math.hypot(player.pos.x - x, player.pos.z - z) > 0.1) {
    player.yaw = yawTo(player.pos.x, player.pos.z, ...v.look) + (v.turn ?? 0);
    note = 'standing point moved out of a mapped footprint';
  }
  if (v.fly) {
    player.pos.set(x, hf.heightAt(x, z) + v.fly, z);
    player.yaw = yaw;
    note = '';
  }
  if (v.pitch) player.pitch = v.pitch;
  if (v.fov) { camera.fov = v.fov; camera.updateProjectionMatrix(); }
  player.update(0);
  return { x: +player.pos.x.toFixed(1), y: +player.pos.y.toFixed(1), z: +player.pos.z.toFixed(1), yaw: +player.yaw.toFixed(3), pitch: player.pitch, note };
}

mkdirSync(OUT, { recursive: true });
const views = (photoBatch ? photoViews : VIEWS).filter((v) => !FILTER.length || FILTER.some((f) => v.name.includes(f)));
const server = await startServer();
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ARGS });
const manifest = { date: new Date().toISOString(), tier: TIER, drs: DRS, renderer: 'Chrome headless / SwiftShader', shots: [] };
const errors = [];
try {
  for (const phone of [false, true]) {
    const group = views.filter((v) => !!v.phone === phone);
    if (!group.length) continue;
    const page = await browser.newPage(phone ? PHONE : DESKTOP);
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    const url = new URL(server.url);
    url.search = new URLSearchParams({ autostart: '1', mp: 'off', ...(phone ? {} : { q: TIER }), ...(DRS === '0' ? { drs: '0' } : {}) });
    await page.goto(url.href, { waitUntil: 'load', timeout: 60000 });
    await page.waitForFunction(() => window.__umd?.ready || window.__umd?.error, null, { timeout: 120000 });
    const err = await page.evaluate(() => window.__umd.error);
    if (err) throw new Error(err);
    const quality = await page.evaluate(() => window.__umd.extra().quality);
    if (photoBatch) {
      const failures = await page.evaluate(checkPhotoModels, photoRefs);
      if (failures.length) errors.push(...failures);
      log('photo model coverage', photoRefs.length - failures.length, '/', photoRefs.length);
    }
    log(phone ? 'phone' : 'desktop', 'quality', quality);
    await page.waitForTimeout(1500);
    for (const v of group) {
      try {
        const pose = await page.evaluate(place, v);
        await page.waitForTimeout(SETTLE);
        const info = await page.evaluate(() => ({ ...window.__umd.stats(), renderScale: +window.__umdDebug.adapt.ratio.toFixed(2),
          buffer: `${window.__umdDebug.scene && document.querySelector('canvas').width}x${document.querySelector('canvas').height}` }));
        const file = join(OUT, v.name + '.png');
        await page.screenshot({ path: file });
        manifest.shots.push({ name: v.name, phone, quality, pose, ...info });
        log(v.name, JSON.stringify(pose), `scale ${info.renderScale} buffer ${info.buffer} calls ${info.drawCalls}`);
      } catch (e) { errors.push(`${v.name}: ${e.message}`); log('FAILED', v.name, e.message); }
    }
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
manifest.errors = errors;
const rendered = manifest.shots.length;
// A --views run updates its entries in an existing manifest instead of dropping the others.
const manifestPath = join(OUT, 'manifest.json');
if (FILTER.length && existsSync(manifestPath)) {
  const done = new Set(manifest.shots.map((s) => s.name));
  manifest.shots = [...JSON.parse(readFileSync(manifestPath, 'utf8')).shots.filter((s) => !done.has(s.name)), ...manifest.shots];
}
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
log(`${rendered}/${views.length} shots → ${OUT}`, errors.length ? `errors: ${errors.length}` : '');
if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
