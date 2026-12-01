// Behavioural smoke test in headless Chrome (no screenshots): spawn, picking, collision, terrain following.
//   npm run smoke      (expects dist/ from `npm run build`)
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = [process.env.CHROME, '/usr/bin/google-chrome', '/usr/local/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && existsSync(p));
const server = await preview({ root: ROOT, configFile: join(ROOT, 'vite.config.ts'), preview: { port: 5298, strictPort: false }, logLevel: 'warn' });
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
let ok = true;
const check = (name, cond, info = '') => { console.log(cond ? 'PASS' : 'FAIL', name, info); if (!cond) ok = false; };
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
  const errors = []; page.on('console', (m) => m.type() === 'error' && errors.push(m.text())); page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${server.resolvedUrls.local[0]}?fps=1`);
  await page.waitForFunction(() => window.__umd?.ready === true, null, { timeout: 120000 });
  check('walk view opens directly', await page.getByText('Click to start', { exact: false }).isHidden());
  const spawn = await page.evaluate(() => { const d = window.__umdDebug; return { x: d.player.pos.x, y: d.player.pos.y, z: d.player.pos.z, yaw: d.player.yaw }; });
  check('spawn at Mall centre', Math.hypot(spawn.x, spawn.z) < 15, JSON.stringify(spawn));
  // facing west: pick towards McKeldin Library (240 m west) -> raycast should hit something or nothing within 400 m; walk west
  const classify = ([r, g, b]) => (b > r + 25 && b > g ? 'S' : g > r + 8 && g > b + 15 ? 'g' : r > g + 25 && r > b + 25 ? 'R' : Math.max(r, g, b) - Math.min(r, g, b) < 18 ? (r > 170 ? 'W' : r > 100 ? 'c' : 'D') : 'o');
  const grid = await page.evaluate(() => window.__umdDebug.sampleGrid(40, 12));
  console.log('  coarse look at spawn (S sky, g grass, R brick, c/W/D grey tones, o other):');
  grid.forEach((row) => console.log('   ' + row.map(classify).join('')));
  const flat = grid.flat(); const kinds = new Set(flat.map(classify));
  check('framebuffer has sky and ground variety', kinds.has('S') && kinds.size >= 3, [...kinds].join(''));
  const perf = await page.evaluate(() => {
    const { scene, camera, hf } = window.__umdDebug;
    const meshes = scene.children;
    const terrain = meshes.filter((m) => m.name === 'terrain');
    const visible = terrain.filter((m) => m.visible);
    const near = visible.find(({ geometry }) => {
      geometry.computeBoundingBox();
      const { min, max } = geometry.boundingBox;
      return camera.position.x >= min.x && camera.position.x <= max.x
        && camera.position.z >= min.z && camera.position.z <= max.z;
    });
    const { position } = near?.geometry.attributes ?? {};
    const fullGrid = position && position.getX(1) - position.getX(0) === hf.res;
    const skirted = visible.every(({ geometry: { attributes: { position: p } } }) => {
      const k = p.count - 1, x = p.getX(k), z = p.getZ(k);
      return p.getY(k) < hf.heightAt(x, z);
    });
    return {
      tier: window.__umd.extra().quality,
      drawCalls: window.__umd.stats().drawCalls,
      fullGrid,
      skirted,
      coarse: visible.some(({ geometry: { attributes: { position } } }) =>
        position.getX(1) - position.getX(0) > hf.res),
      culls: ['terrain', 'ground overlay', 'trees'].every((name) =>
        meshes.some((m) => m.name === name && !m.visible)),
    };
  });
  check('default medium tier meets spawn draw budget', perf.tier === 'med' && perf.drawCalls <= 300, JSON.stringify(perf));
  check('spawn renders full-resolution and skirted coarse terrain tiles', perf.fullGrid && perf.skirted && perf.coarse);
  check('terrain, overlay and tree chunks are culled', perf.culls);
  const pick = await page.evaluate(() => { const d = window.__umdDebug; const i = d.inspect(); return i == null ? null : d.world.buildings[i].name ?? '(unnamed)'; });
  console.log('  pick at spawn ->', pick);
  // deterministic walk: hold W + Shift and step the player 0.05 s at a time (independent of render fps)
  const p2 = await page.evaluate(() => {
    const d = window.__umdDebug; const P = d.player;
    P.pos.set(-100, 40, -7); P.yaw = Math.PI / 2;
    addEventListener('keydown', () => {}); window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' })); window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ShiftLeft' }));
    let t = 0; const xs = [];
    for (let i = 0; i < 1600; i++) { P.update(0.05); t += 0.05; if (i % 400 === 0) xs.push(+P.pos.x.toFixed(1)); }
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' })); window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ShiftLeft' }));
    const i = d.inspect();
    return { x: P.pos.x, y: P.pos.y, z: P.pos.z, xs, picked: i == null ? null : d.world.buildings[i].name, inside: !!d.grid.hit(P.pos.x, P.pos.z, 0) };
  });
  console.log('  after 80 s running west from x=-100:', JSON.stringify(p2));
  check('collision: stopped outside the library footprint', !p2.inside && p2.x > -260 && p2.x < -100, `x=${p2.x.toFixed(1)}`);
  const expectedEye = await page.evaluate(({ x, z }) => window.__umdDebug.hf.heightAt(x, z) + 1.7, p2);
  check('eye height follows full-resolution terrain', Math.abs(p2.y - expectedEye) < 0.1);
  check('picks McKeldin Library when facing it', /McKeldin/i.test(p2.picked ?? ''), String(p2.picked));
  // landmark integration: matching count, kit facade in use, McKeldin pick shows landmark metadata + sources + photo credits
  const lmx = await page.evaluate(() => {
    const d = window.__umdDebug, x = window.__umd.extra();
    const el = [...document.querySelectorAll('div')].find((e) => e.innerHTML.includes('Height source'));
    const mck = d.world.buildings.find((b) => b.id === 23408799);
    return { counts: x.landmarks, kit: x.kitFacades, wings: x.kitWings, venues: x.venues, props: x.props, overrides: x.landmarkHeightOverrides, text: el?.innerText ?? '', links: [...(el?.querySelectorAll('a') ?? [])].map((a) => a.href), mckKit: d.lm.facades.some((f) => f.idx === mck.idx), pickables: d.lm.pickables.length };
  });
  console.log('  landmarks:', JSON.stringify(lmx.counts), 'kit facades', lmx.kit, 'wings', lmx.wings, 'venues', lmx.venues, 'props', lmx.props, 'height overrides', lmx.overrides);
  check('landmark matching count (>= 28 of 32 landmarks, >= 25 buildings)', lmx.counts.matchedLandmarks >= 28 && lmx.counts.buildings >= 25, JSON.stringify(lmx.counts));
  check('kit facades instantiated incl. McKeldin; props placed', lmx.kit >= 8 && lmx.mckKit && lmx.props === 2, `kit=${lmx.kit} props=${lmx.props}`);
  check('McKeldin pick shows landmark metadata', /1958/.test(lmx.text) && /Hopkins/.test(lmx.text) && /Sources \(\d+\)/.test(lmx.text) && /Photo credits/.test(lmx.text) && /estimate/i.test(lmx.text), lmx.text.slice(0, 120).replace(/\n/g, ' | '));
  check('landmark panel links to sources over https', lmx.links.filter((l) => /^https:/.test(l)).length >= 3, String(lmx.links.length));
  const prop = await page.evaluate(() => { const d = window.__umdDebug, t = d.lm.props.find((p) => p.id === 'testudo-mckeldin'); const m = d.lm.match.matches.find((m) => m.landmark.id === 'testudo-mckeldin'); d.ui.showProp(m, t.label, { distance: 5 }); return document.body.innerText.includes('stylised placeholder'); });
  check('Testudo labelled as stylised placeholder', prop);
  const panel = await page.evaluate(() => {
    const d = window.__umdDebug; const inf = d.world.buildings.find((b) => b.heightSource === 'inferred:default' && b.name && !b.hidden);
    d.ui.showInspect(inf, { distance: 10 }); const el = [...document.querySelectorAll('div')].find((e) => e.innerHTML.includes('Height source'));
    return { name: inf.name, text: el.innerText, link: el.querySelector('a')?.href };
  });
  console.log('  inspect panel for an inferred building:', JSON.stringify(panel.text.slice(0, 200)));
  check('panel labels inferred height + OSM link', /inferred/i.test(panel.text) && /openstreetmap\.org\/(way|relation)\/\d+/.test(panel.link ?? ''), panel.link);
  // slice 6: street furniture / detail
  const dx = await page.evaluate(() => {
    const d = window.__umdDebug, x = window.__umd.extra(), s = x.detail;
    const P = d.player; P.pos.set(0, 40, 0);
    // pick a mapped lamp and a scatter lamp from the item lists via raycast straight at them
    const out = { counts: s.counts, brick: x.brickPaths, meshes: s.meshes, chunks: s.chunks, mergedTris: s.mergedTris, picks: {} };
    const items = [];
    d.detail.root.traverse((o) => { if (o.userData.items) items.push(...o.userData.items); });
    const find = (f) => items.find(f);
    const osmLamp = find((i) => i.kind === 'lamp' && i.prov === 'osm'), scat = find((i) => i.kind === 'lamp' && i.prov === 'inferred:scatter');
    const show = (it) => { d.ui.showDetail(it, 5); const el = [...document.querySelectorAll('div')].find((e) => e.innerHTML.includes('Provenance')); return { text: el?.innerText ?? '', link: el?.querySelector('a')?.href }; };
    if (osmLamp) out.picks.osm = show(osmLamp);
    if (scat) out.picks.scatter = show(scat);
    return out;
  });
  const need = { lamp: 200, bench: 250, bin: 30, bikeRack: 150, flagpole: 10, entrance: 600, crossing: 200, fence: 80, wall: 100, hedge: 5, pitchMarkings: 20, parkingLots: 15, lampScatter: 20 };
  const lowCounts = Object.entries(need).filter(([k, n]) => (dx.counts[k] ?? 0) < n).map(([k, n]) => `${k} ${dx.counts[k] ?? 0}<${n}`);
  console.log('  detail counts:', JSON.stringify(dx.counts), 'brickPaths', dx.brick);
  check('detail counts present for every type', lowCounts.length === 0, lowCounts.join(', '));
  check('brick-coloured Mall paths', dx.brick >= 5, String(dx.brick));
  check('detail inspect: OSM lamp shows OSM id link', /node\/\d+/.test(dx.picks.osm?.text ?? '') && /openstreetmap\.org\/node\/\d+/.test(dx.picks.osm?.link ?? ''), dx.picks.osm?.text?.slice(0, 80));
  check('detail inspect: scatter lamp labelled inferred, no OSM id', /inferred:scatter/.test(dx.picks.scatter?.text ?? '') && /none/.test(dx.picks.scatter?.text ?? ''), dx.picks.scatter?.text?.slice(0, 80));
  const rayHit = await page.evaluate(() => {
    const d = window.__umdDebug, items = [];
    d.detail.root.traverse((o) => { if (o.userData.items) items.push(...o.userData.items.filter((i) => i.kind === 'bench')); });
    const b = items[0], cam = d.camera, y = d.hf.heightAt(b.x, b.z) + 0.4;
    cam.position.set(b.x + 3, y + 1.2, b.z + 3); cam.lookAt(b.x, y, b.z); cam.updateMatrixWorld(); d.detail.update(cam);
    const hit = d.pickDetail(); return hit ? { kind: hit.kind, id: hit.id } : null;
  });
  check('detail raycast hits a bench', rayHit?.kind === 'bench', JSON.stringify(rayHit));
  check('zero console errors', errors.length === 0, errors.join(' | '));
} finally { await browser.close(); await new Promise((r) => server.httpServer.close(r)); }
process.exit(ok ? 0 : 1);
