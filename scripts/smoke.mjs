// Behavioural smoke test in headless Chrome (no screenshots): spawn, picking, collision, terrain following.
//   npm run smoke      (expects dist/ from `npm run build`)
import { chromium } from 'playwright-core';
import { preview, transformWithEsbuild } from 'vite';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkDoors } from './doors-test.mjs';
import { checkTerrain, terrainFailures, dataAudit } from './terrain-test.mjs';
import { checkTrees } from './trees-test.mjs';
import { campusFailures } from '../pipeline/campus.mjs';
import { loadWorld } from '../pipeline/terrain-audit.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = [process.env.CHROME, '/usr/bin/google-chrome', '/usr/local/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && existsSync(p));
const server = await preview({ root: ROOT, configFile: join(ROOT, 'vite.config.ts'), preview: { port: 5298, strictPort: false }, logLevel: 'warn' });
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
let ok = true;
const check = (name, cond, info = '') => { console.log(cond ? 'PASS' : 'FAIL', name, info); if (!cond) ok = false; };
async function testModule(file, search = '') {
  const source = `const location = { search: ${JSON.stringify(search)} };\n` + readFileSync(join(ROOT, 'src', file), 'utf8');
  const { code } = await transformWithEsbuild(source, file, { loader: 'ts' });
  return import('data:text/javascript,' + encodeURIComponent(code));
}

async function checkAstroAndClock() {
  const { solarPosition } = await testModule('astro.ts');
  const equinox = solarPosition(new Date('2026-03-20T17:15:00Z'));
  const solstice = solarPosition(new Date('2026-06-21T17:10:00Z'));
  check('solar noon altitude matches equinox and summer-solstice geometry',
    Math.abs(equinox.altitude - 51.01) < 0.2 && Math.abs(solstice.altitude - 74.45) < 0.2);
  const midnight = Date.parse('2026-06-21T00:00:00Z');
  const events = [];
  // Local June 21 begins at 04:00 UTC and ends at 04:00 UTC the following day.
  let previous = solarPosition(new Date(midnight + 240 * 60_000));
  for (let minute = 241; minute <= 1680; minute++) {
    const next = solarPosition(new Date(midnight + minute * 60_000));
    if ((next.altitude > -0.833) !== (previous.altitude > -0.833)) events.push({ minute, east: next.direction[0] });
    previous = next;
  }
  // NOAA's fractional-year rise/set reference at 38.986 N, 76.943 W (SOURCES.md).
  check('sun rises in the east and sets in the west within three minutes of NOAA',
    events.length === 2 && Math.abs(events[0].minute - 582) <= 3 && events[0].east > 0 &&
    Math.abs(events[1].minute - 1476) <= 3 && events[1].east < 0, JSON.stringify(events));

  const now = Date.parse('2026-07-01T04:30:00Z');
  const real = (await testModule('clock.ts')).simTime(now);
  const { simTime: frozen } = await testModule('clock.ts', '?t=12:00&day=wed');
  const { simTime: ticking } = await testModule('clock.ts', '?t=23:59&day=wed&tick=1');
  const { simTime: dstGap } = await testModule('clock.ts', '?t=02:30&day=sun');
  const start = ticking(now), later = ticking(now + 120_000);
  check('New York clock uses DST, freezes and ticks across local midnight',
    !real.override && real.weekday === 3 && real.hours === 0.5 &&
    frozen(now).date.toISOString() === '2026-07-01T16:00:00.000Z' && frozen(now + 60_000).minutesOfDay === 720 &&
    start.override && start.weekday === 3 && start.minutesOfDay === 1439 && later.weekday === 4 && later.minutesOfDay === 1 &&
    dstGap(Date.parse('2026-03-08T18:00:00Z')).hours === 3.5);
}

async function checkJetpack(page) {
  const flight = await page.evaluate(() => {
    const { player } = window.__umdDebug;
    const step = 1 / 60;
    const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code }));
    const tick = (frames) => { for (let i = 0; i < frames; i++) player.update(step); };
    const flame = player.avatarRoot.getObjectByName('Jet flame');
    const noMeter = !document.querySelector('[data-jet-fuel], [role="meter"][aria-label="Jet fuel"]');
    player.spawn(0, 0, 0);
    tick(121);
    player.preferredCamera = 'tp';
    key('keydown', 'Space');
    tick(40);
    const thrust = { ...player.jet, flame: flame.visible, mode: player.cameraMode, meter: !noMeter };
    key('keyup', 'Space');
    tick(12);
    const coast = { ...player.jet, flame: flame.visible, grounded: player.grounded };
    tick(400);

    player.spawn(0, 0, 0);
    player.preferredCamera = 'fp';
    key('keydown', 'Space');
    key('keyup', 'Space');
    tick(1);
    const tap = { alt: player.jet.alt, mode: player.cameraMode, fuel: player.jet.fuel };

    player.spawn(0, 0, 0);
    tick(240);
    key('keydown', 'Space');
    let peak = 0;
    for (let i = 0; i < 30 * 60; i++) {
      tick(1);
      peak = Math.max(peak, player.jet.alt);
    }
    const stillHeld = { ...player.jet, grounded: player.grounded };
    key('keyup', 'Space');
    for (let i = 0; i < 600; i++) {
      tick(1);
      if (player.grounded) break;
    }
    const afterHold = { ...player.jet, grounded: player.grounded };

    player.spawn(0, 0, 0);
    player.pos.y += 72;
    let descent = 0;
    for (let i = 0; i < 600; i++) {
      tick(1);
      descent = Math.min(descent, player.jet.vy);
      if (player.grounded) break;
    }
    const landed = { ...player.jet, x: player.pos.x, y: player.pos.y, z: player.pos.z, grounded: player.grounded };
    key('keydown', 'KeyW');
    tick(6);
    const earlySpeed = (landed.z - player.pos.z) / 0.1;
    tick(10);
    const mid = player.pos.z;
    tick(6);
    const recoveredSpeed = (mid - player.pos.z) / 0.1;
    key('keyup', 'KeyW');
    return { noMeter, thrust, coast, tap, peak, stillHeld, afterHold,
      descent, landed, earlySpeed, recoveredSpeed };
  });
  const { thrust, coast, tap, peak, stillHeld, afterHold } = flight;
  check('Space lifts the player, shows the third-person flame, and leaves the fuel meter hidden',
    flight.noMeter && !thrust.meter && thrust.fuel === 1 && thrust.alt > 5 && thrust.vy > 0 &&
    thrust.jetting && thrust.flame && thrust.mode === 'tp', JSON.stringify(thrust));
  check('releasing Space clears the flame and preserves upward momentum with full fuel',
    !coast.jetting && !coast.flame && !coast.grounded && coast.alt > thrust.alt &&
    coast.vy < thrust.vy && coast.fuel === 1, JSON.stringify(coast));
  check('a quick Space tap hops in first person without draining fuel',
    tap.alt > 0 && tap.mode === 'fp' && tap.fuel === 1, JSON.stringify(tap));
  check('holding thrust for 30 s stays within the 80 m ceiling with unlimited fuel',
    peak >= 69 && peak <= 80.001 && !stillHeld.grounded && stillHeld.alt >= 60 && stillHeld.fuel === 1,
    JSON.stringify({ peak, stillHeld }));
  check('releasing after a long hold returns to the ground',
    afterHold.grounded && afterHold.alt === 0 && afterHold.fuel === 1,
    JSON.stringify(afterHold));
  const { descent, landed, earlySpeed, recoveredSpeed } = flight;
  check('a terminal-speed landing stops on the terrain and briefly slows walking',
    descent <= -40 && descent >= -42 && landed.grounded && landed.vy === 0 && landed.alt === 0 && landed.y === 1.7 &&
    Math.hypot(landed.x, landed.z) < 0.001 && earlySpeed >= 3 && earlySpeed < 5.5 &&
    Math.abs(recoveredSpeed - 5.5) < 0.001, JSON.stringify({ descent, landed, earlySpeed, recoveredSpeed }));

  const collision = await page.evaluate(() => {
    const { player, camera, grid, nav } = window.__umdDebug;
    const footprint = (minX, maxX, baseY, topY) => ({
      b: {}, poly: { outer: [minX, -10, maxX, -10, maxX, 10, minX, 10], holes: [] },
      x0: minX - 0.43, x1: maxX + 0.43, z0: -10.43, z1: 10.43, baseY, topY, walkUnder: baseY > 0,
    });
    const buildings = new grid.constructor([footprint(-10, 10, 0, 11), footprint(40, 60, 9, 12)]);
    const jet = new player.constructor(camera.clone(), document.createElement('canvas'), { heightAt: () => 0 },
      buildings, () => {}, 'fp', false);
    const eye = 1.7, radius = 0.4;
    function penetrates() {
      const { x, y, z } = jet.pos;
      return !!buildings.hit(x, z, radius, y - eye, y);
    }
    const approaches = [];
    for (const fps of [5, 60]) {
      for (const [x, z] of [[-12, 0], [12, 0], [0, -12], [0, 12]]) {
        jet.spawn(x, z, Math.atan2(x, z));
        jet.jet.fuel = 1;
        jet.touchRun = jet.touchJet = true;
        jet.touchFwd = 1;
        jet.requestJet();
        let wall = false, crossed = false, inside = false;
        for (let i = 0; i < 2 * fps; i++) {
          jet.update(1 / fps);
          const edge = Math.max(Math.abs(jet.pos.x), Math.abs(jet.pos.z));
          wall ||= jet.jet.alt < 11 && edge >= 10.4 - 1e-6 && edge < 11;
          crossed ||= jet.jet.alt >= 11 && edge < 10;
          inside ||= penetrates();
        }
        approaches.push({ x, z, fps, wall, crossed, inside });
      }
    }
    jet.touchJet = false;
    jet.touchFwd = 0;
    jet.spawn(0, 0, 0);
    jet.pos.set(0, 65, 0);
    let roofInside = false;
    for (let i = 0; i < 25; i++) { jet.update(0.2); roofInside ||= penetrates(); }
    const roof = { y: jet.pos.y, grounded: jet.grounded, inside: roofInside };
    jet.spawn(50, 0, 0);
    jet.touchJet = true;
    jet.requestJet();
    let underside = 0, underInside = false;
    for (let i = 0; i < 120; i++) {
      jet.update(1 / 60);
      underside = Math.max(underside, jet.pos.y);
      underInside ||= penetrates();
    }
    const { cx, cz } = nav.spot('mckeldin-library');
    const mappedRoof = grid.verticalSurface(cx, cz, radius, 80, -30);
    player.spawn(0, 0, 0);
    player.pos.set(cx, mappedRoof + 25 + eye, cz);
    let mappedInside = false;
    for (let i = 0; i < 15; i++) {
      player.update(0.2);
      mappedInside ||= !!grid.hit(cx, cz, radius, player.pos.y - eye, player.pos.y);
    }
    return { approaches, roof, underside, underInside, mappedRoof, mappedInside,
      mappedFeet: player.pos.y - eye, mappedGrounded: player.grounded };
  });
  check('jetting toward all four walls at 5 and 60 fps blocks at the wall and clears above the roof',
    collision.approaches.every(({ wall, crossed, inside }) => wall && crossed && !inside),
    JSON.stringify(collision.approaches));
  check('a high-speed roof landing stays outside the building',
    collision.roof.grounded && collision.roof.y === 12.7 && !collision.roof.inside,
    JSON.stringify(collision.roof));
  check('thrust from below stops at the underside of an elevated building',
    Math.abs(collision.underside - 9) < 0.001 && !collision.underInside, JSON.stringify(collision.underside));
  check('descending above McKeldin Library lands on the mapped roof without penetration',
    collision.mappedGrounded && !collision.mappedInside && Math.abs(collision.mappedFeet - collision.mappedRoof) < 0.001,
    JSON.stringify({ roof: collision.mappedRoof, feet: collision.mappedFeet, inside: collision.mappedInside }));
}

async function checkLiveWorld(base, errors) {
  const options = { viewport: { width: 800, height: 450 } };
  const average = grid => grid.flat().reduce((sum, rgb) => sum + (rgb[0] + rgb[1] + rgb[2]) / 3, 0) / grid.flat().length;
  async function load(t, ticking = false) {
    const page = await browser.newPage(options);
    page.on('console', m => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', e => errors.push(e.message));
    // Keep both probes on a Wednesday with a nearly full moon above College Park at 11 PM.
    await page.clock.setFixedTime(new Date('2026-12-23T12:00:00Z'));
    await page.goto(`${base}?t=${t}&day=wed&mp=off${ticking ? '&tick=1' : ''}`);
    await page.waitForFunction(() => window.__umd?.ready === true, null, { timeout: 120000 });
    return page;
  }
  const noon = await load('12:00', true);
  check('F and C leave the plain-load player grounded in the default camera', await noon.evaluate(() => {
    const { player, nav } = window.__umdDebug;
    const y = player.pos.y;
    for (const code of ['KeyF', 'KeyC']) window.dispatchEvent(new KeyboardEvent('keydown', { code }));
    player.update(0.2);
    for (const code of ['KeyF', 'KeyC']) window.dispatchEvent(new KeyboardEvent('keyup', { code }));
    return !player.fly && !nav.toggleFly() && player.grounded && player.pos.y === y && player.cameraMode === 'tp';
  }));
  const initial = await noon.evaluate(() => {
    const { player, camera, sampleGrid } = window.__umdDebug;
    return {
      distance: camera.position.distanceTo(player.pos),
      height: camera.position.y - player.pos.y,
      visible: player.avatarRoot.visible && player.avatar.mesh.geometry.hasAttribute('studentLimb'),
      mode: player.cameraMode,
      sky: window.__umd.extra().lighting,
      grid: sampleGrid(20, 12),
      location: window.__umd.extra().location,
      time: document.querySelector('[data-walk-location] time').textContent,
    };
  });
  check('third person defaults to a visible student and a 4 m orbit', initial.mode === 'tp' &&
    initial.visible && Math.abs(initial.distance - Math.hypot(4, 1.2)) < 0.1 && Math.abs(initial.height - 1.2) < 0.1);
  check('spawn location is McKeldin Mall and clock shows noon', /McKeldin (Mall|Library)/.test(initial.location) &&
    /^12:00\s+PM$/.test(initial.time), initial.location + ' / ' + initial.time);
  check('location chip is centred, large, and includes College Park, MD',
    await noon.evaluate(() => {
      const el = document.querySelector('[data-walk-location]');
      const r = el.getBoundingClientRect();
      const mid = (r.left + r.right) / 2;
      return /College Park, MD/.test(el.textContent) &&
        parseFloat(getComputedStyle(el).fontSize) >= 28 &&
        parseFloat(getComputedStyle(el.querySelector('time')).fontSize) >= 18 &&
        Math.abs(mid - innerWidth / 2) < 24 && r.top < 24;
    }));
  check('desktop shows a bottom-center controls hint that stays clear of the minimap',
    await noon.evaluate(() => {
      const hint = document.querySelector('[data-walk-hint]');
      const map = document.querySelector('canvas[aria-label=minimap]');
      if (!hint.checkVisibility() || !/WASD move/.test(hint.textContent) || !/Enter chat/.test(hint.textContent)) return false;
      const a = hint.getBoundingClientRect(), b = map.getBoundingClientRect();
      const clear = a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom;
      return clear && Math.abs((a.left + a.right) / 2 - innerWidth / 2) < 24 && a.bottom <= innerHeight && a.bottom > innerHeight - 48;
    }));
  check('noon has direct daylight and no stars, lamp glow or glowing windows',
    initial.sky.sunAltitude > 20 && initial.sky.stars === 0 && initial.sky.lampGlow === 0 && initial.sky.litWindows === 0);

  await noon.keyboard.press('KeyV');
  check('V switches to first person, hides the student and saves the mode', await noon.evaluate(() => {
    const { player, camera } = window.__umdDebug;
    return player.cameraMode === 'fp' && !player.avatarRoot.visible && camera.position.distanceTo(player.pos) < 0.01 &&
      localStorage.getItem('umd.camera') === 'fp';
  }));
  await noon.keyboard.press('KeyV');
  check('local gait advances with actual walking', await noon.evaluate(() => {
    const { player } = window.__umdDebug;
    const before = player.avatar.phase;
    const x = player.pos.x;
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
    player.update(0.12);
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }));
    return player.cameraMode === 'tp' && player.avatar.phase !== before && player.pos.x < x - 0.5;
  }));

  await noon.evaluate(() => {
    const { nav, player } = window.__umdDebug;
    nav.teleport('mckeldin-library');
    player.look(0, 0.32);
    player.update(0);
  });
  await noon.waitForFunction(() => /^Near .*McKeldin Library/.test(window.__umd.extra().location));
  check('teleporting next to McKeldin Library updates the label', /McKeldin Library/.test(
    await noon.locator('[data-walk-name]').textContent()));
  await noon.keyboard.press('KeyE');
  check('E inspects McKeldin through the third-person crosshair', await noon.locator('[data-inspect-panel] a[href="https://www.openstreetmap.org/way/23408799"]').count() > 0);

  const collision = await noon.evaluate(() => {
    const { world, player, grid, camera, hf } = window.__umdDebug;
    const building = world.buildings.find(b => b.id === 23408799 && b.osm === 'way');
    const ring = building.polys[0].outer;
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length;
      const dx = ring[j] - ring[i], dz = ring[j + 1] - ring[i];
      const length = Math.hypot(dx, dz);
      if (length < 5) continue;
      const x = (ring[i] + ring[j]) / 2, z = (ring[i + 1] + ring[j + 1]) / 2;
      for (const sign of [-1, 1]) {
        const nx = sign * dz / length, nz = -sign * dx / length;
        if (grid.hit(x + 2 * nx, z + 2 * nz, 0.5) || grid.hit(x - 2 * nx, z - 2 * nz, 0)?.b !== building) continue;
        player.spawn(x + 2 * nx, z + 2 * nz, Math.atan2(-nx, -nz));
        const firstDistance = camera.position.distanceTo(player.pos);
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyS' }));
        let clear = true;
        for (let frame = 0; frame < 8; frame++) {
          player.update(0.12);
          clear &&= !grid.hit(camera.position.x, camera.position.z, 0);
        }
        window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyS' }));
        const endDistance = camera.position.distanceTo(player.pos);
        player.spawn(0, 0, Math.PI / 2);
        player.look(0, 1.3);
        player.update(0);
        const terrainClear = camera.position.y - hf.heightAt(camera.position.x, camera.position.z) > 0.40;
        return { firstDistance, endDistance, clear, terrainClear };
      }
    }
    return {};
  });
  check('third-person camera pulls in outside the wall and above terrain',
    collision.clear && collision.terrainClear && collision.firstDistance < 2.2 &&
    collision.endDistance < collision.firstDistance, JSON.stringify(collision));
  await noon.clock.setFixedTime(new Date('2026-12-23T23:00:00Z'));
  await noon.waitForFunction(() => window.__umd.extra().lighting.lampGlow === 1);
  check('a running clock enables the night shaders without reloading', await noon.evaluate(() => {
    const { scene, bld, sampleGrid, player } = window.__umdDebug;
    player.spawn(0, 0, Math.PI / 2);
    sampleGrid(2, 2);
    return scene.children.find(object => object.name === 'terrain').material.defines.CAMPUS_NIGHT === 1 &&
      bld.meshes[0].material.defines.CAMPUS_NIGHT === 1;
  }));
  await noon.close();

  const night = await load('23:00');
  const dark = await night.evaluate(() => {
    const { camera, sky, sampleGrid } = window.__umdDebug;
    const { lighting, lampPools, litKitMaterials } = window.__umd.extra();
    const grid = sampleGrid(20, 12);
    camera.lookAt(camera.position.clone().add(sky.material.uniforms.moon.value));
    const moon = sampleGrid(121, 81);
    const moonCenter = moon.slice(39, 42).flatMap(row => row.slice(59, 62))
      .reduce((a, b) => a[1] > b[1] ? a : b);
    const stars = sky.material.uniforms.stars;
    const strength = stars.value;
    stars.value = 0;
    const withoutStars = sampleGrid(121, 81);
    stars.value = strength;
    const starCells = moon.reduce((total, row, r) =>
      total + row.filter((pixel, c) => pixel[2] > withoutStars[r][c][2] + 3).length, 0);
    return {
      grid, lighting, lampPools, litKitMaterials, starCells,
      moonCenter, moonSky: moon[40][53],
      time: document.querySelector('[data-walk-location] time').textContent,
    };
  });
  const ratio = average(dark.grid) / average(initial.grid);
  check('11 PM is below the horizon and the displayed scene is darker', dark.lighting.sunAltitude < 0 &&
    /^11:00\s+PM$/.test(dark.time) && ratio > 0.12 && ratio < 0.68, `night/noon brightness = ${ratio.toFixed(2)}`);
  check('night enables stars, a rendered moon disc, lamp pools and lit facade windows',
    dark.lighting.stars > 0 && dark.starCells > 10 && dark.lighting.moonVisible && dark.moonCenter[1] > dark.moonSky[1] + 35 &&
    dark.lighting.lampGlow > 0 && dark.lampPools > 0 && dark.lighting.litWindows > 0 && dark.litKitMaterials > 0,
    `moon pixel ${dark.moonCenter} / sky ${dark.moonSky}, ${dark.starCells} star cells`);
  await night.close();
}

try {
  await checkAstroAndClock();
  const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
  const errors = []; page.on('console', (m) => m.type() === 'error' && errors.push(m.text())); page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${server.resolvedUrls.local[0]}?fps=1&mp=off&cam=fp&fly=1&t=12:00&day=wed`);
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
      culls: ['terrain', 'ground overlay'].every((name) =>
        meshes.some((m) => m.name === name && !m.visible)) && window.__umdDebug.trees.stats().drawn < window.__umdDebug.trees.count / 4,
    };
  });
  check('default medium tier meets spawn draw budget', perf.tier === 'med' && perf.drawCalls <= 300, JSON.stringify(perf));
  check('spawn renders full-resolution and skirted coarse terrain tiles', perf.fullGrid && perf.skirted && perf.coarse);
  check('terrain, overlay and tree chunks are culled', perf.culls);
  const pick = await page.evaluate(() => { const d = window.__umdDebug; const i = d.inspect(); return i == null ? null : d.world.buildings[i].name ?? '(unnamed)'; });
  console.log('  pick at spawn ->', pick);
  // Inject frame deltas while the normal keyboard handlers hold the movement keys.
  const distances = await page.evaluate(() => {
    const { player } = window.__umdDebug;
    const cases = [];
    for (const fps of [5, 60]) {
      for (const [mode, fly, run, speed] of [
        ['walk', false, false, 5.5],
        ['run', false, true, 14],
        ['fly', true, false, 30],
        ['fast fly', true, true, 90],
      ]) {
        if (player.fly !== fly) player.toggleFly();
        player.spawn(0, 0, Math.PI / 2);
        const start = player.pos.clone();
        const keys = run ? ['KeyW', 'ShiftLeft'] : ['KeyW'];
        for (const code of keys) window.dispatchEvent(new KeyboardEvent('keydown', { code }));
        for (let frame = 0; frame < 2 * fps; frame++) player.update(1 / fps);
        for (const code of keys) window.dispatchEvent(new KeyboardEvent('keyup', { code }));
        const distance = Math.hypot(player.pos.x - start.x, player.pos.z - start.z);
        cases.push({ mode, fps, speed, distance });
      }
    }
    if (player.fly) player.toggleFly();
    return cases;
  });
  for (const { mode, fps, speed, distance } of distances) {
    check(`keyboard ${mode} speed at ${fps} fps`, Math.abs(distance / (speed * 2) - 1) <= 0.15,
      `${distance.toFixed(2)} m in 2 s`);
  }

  // Run into McKeldin Library using 5 fps frame deltas.
  const p2 = await page.evaluate(() => {
    const d = window.__umdDebug; const P = d.player;
    P.pos.set(-100, 40, -7); P.yaw = Math.PI / 2;
    addEventListener('keydown', () => {}); window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' })); window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ShiftLeft' }));
    const xs = [];
    for (let i = 0; i < 400; i++) { P.update(0.2); if (i % 100 === 0) xs.push(+P.pos.x.toFixed(1)); }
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
    const el = document.querySelector('[data-inspect-panel]');
    const mck = d.world.buildings.find((b) => b.id === 23408799);
    return { counts: x.landmarks, kit: x.kitFacades, wings: x.kitWings, venues: x.venues, props: x.props, overrides: x.landmarkHeightOverrides, text: el?.innerText ?? '', links: [...(el?.querySelectorAll('a') ?? [])].map((a) => a.href), mckKit: d.lm.facades.some((f) => f.idx === mck.idx), pickables: d.lm.pickables.length };
  });
  console.log('  landmarks:', JSON.stringify(lmx.counts), 'kit facades', lmx.kit, 'wings', lmx.wings, 'venues', lmx.venues, 'props', lmx.props, 'height overrides', lmx.overrides);
  check('landmark matching count (>= 28 of 32 landmarks, >= 25 buildings)', lmx.counts.matchedLandmarks >= 28 && lmx.counts.buildings >= 25, JSON.stringify(lmx.counts));
  check('kit facades instantiated incl. McKeldin; props placed', lmx.kit >= 8 && lmx.mckKit && lmx.props === 2, `kit=${lmx.kit} props=${lmx.props}`);
  check('McKeldin pick shows a sourced description and useful facts', /1958/.test(lmx.text) && /Hopkins/.test(lmx.text) && /Main library/.test(lmx.text) && /Sources/.test(lmx.text) && /openstreetmap\.org\/way\/23408799/.test(lmx.links.join(' ')) && /7649 Library Lane/.test(lmx.text), lmx.text.slice(0, 180).replace(/\n/g, ' | '));
  check('landmark panel links to sources over https', lmx.links.filter((l) => /^https:/.test(l)).length >= 3, String(lmx.links.length));
  const prop = await page.evaluate(() => { const d = window.__umdDebug, t = d.lm.props.find((p) => p.id === 'testudo-mckeldin'); const m = d.lm.match.matches.find((m) => m.landmark.id === 'testudo-mckeldin'); d.ui.showProp(m, t.label, { distance: 5 }, d.lm.photo.byLandmark.get('testudo-mckeldin')); const panel = document.querySelector('[data-inspect-panel]'); return /photo-matched/.test(panel.textContent) && /Testudo 2.jpg/.test(panel.textContent); });
  check('Testudo is a photo-matched terrapin with Commons photo credits', prop);
  const panel = await page.evaluate(() => {
    const d = window.__umdDebug; const inf = d.world.buildings.find((b) => b.heightSource === 'inferred:default' && b.name && !b.hidden);
    d.ui.showInspect(inf, { distance: 10 }); const el = document.querySelector('[data-inspect-panel]');
    const card = (el.innerText.split('Sources')[0] ?? el.innerText);
    const link = [...el.querySelectorAll('a')].map(a => a.href).find(h => /openstreetmap\.org\/(way|relation)\/\d+/.test(h)) ?? null;
    return { name: inf.name, text: el.textContent, card, link };
  });
  console.log('  inspect panel for an inferred building:', JSON.stringify(panel.text.slice(0, 200)));
  check('inferred-height building omits guessed height and keeps an OSM source link', !/inferred/i.test(panel.card) && /openstreetmap\.org\/(way|relation)\/\d+/.test(panel.link ?? ''), panel.link);
  // detail pass: photo-matched provenance, procedural materials, tree species, generic facade stats
  const dp = await page.evaluate(() => {
    const d = window.__umdDebug, x = window.__umd.extra(), entries = [...d.lm.photo.byBuilding.entries()];
    const tyd = d.world.buildings.find((b) => b.name === 'Millard and Joseph Tydings Hall' || /Tydings/.test(b.name ?? ''));
    d.ui.showInspect(tyd, { distance: 9 }, d.lm.info(tyd)); d.ui.showFacadeProvenance(tyd, undefined, d.lm.photoFor(tyd));
    const panel = document.querySelector('[data-inspect-panel]');
    const panelText = panel.textContent, links = [...panel.querySelectorAll('a')].map((a) => a.href).filter((h) => /commons\.wikimedia\.org/.test(h));
    const gen = d.world.buildings.find((b) => !b.hidden && !d.lm.skip.has(b.idx) && b.height > 8 && b.name);
    const info = d.bld?.info?.get(gen.idx);
    d.ui.showInspect(gen, { distance: 9 }); d.ui.showFacadeProvenance(gen, info, null);
    const genText = document.querySelector('[data-inspect-panel]').textContent;
    const hornbake = d.world.buildings.find((b) => b.name === 'Hornbake Library');
    const photos = new Set(entries.flatMap(([, e]) => e.photos.map((p) => p.title)));
    const credits = [...new Set(entries.map(([, e]) => e))].flatMap((e) => e.photos);
    const isCommons = p => /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/.test(p.pageUrl);
    const commons = new Set(credits.filter(isCommons).map(p => p.pageUrl));
    const badPhoto = credits.filter(p => !p.author || !p.license || !/^https:\/\/[^\s]+$/.test(p.pageUrl) ||
      (isCommons(p) ? !p.licenseUrl : p.license !== 'Copyright, visual reference only'));
    return { entries: entries.length, photos: photos.size, commons: commons.size, badPhoto: badPhoto.length, panelText, links: links.length, genText, species: x.species, stats: x.facadeStats, textures: x.textures, texMem: window.__umd.stats().textures, tex: d.scene.children.length,
      extras: d.lm.root.children.some((c) => c.name === 'photo-extras' && c.children.length > 0), hornbakePhoto: !!d.lm.photoFor(hornbake),
      porticoOutside: (() => { const ex = d.lm.root.children.find((c) => c.name === 'photo-extras')?.children.find((c) => c.name === 'extra:hornbake-library'); if (!ex) return false; ex.updateMatrixWorld(true); const g = ex.children[0]?.geometry ?? ex.geometry; g.computeBoundingBox(); const b = g.boundingBox, cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2; return !d.grid.hit(cx, cz, 0.5) && Math.hypot(cx, cz) < 700; })() };
  });
  check('photo-matched provenance has credited exterior references', dp.entries >= 54 && dp.commons >= 30 && dp.badPhoto === 0, `buildings=${dp.entries} photos=${dp.photos} Commons=${dp.commons} bad=${dp.badPhoto}`);
  check('inspect panel shows photo-matched chip, estimated items and Commons links', /photo-matched/.test(dp.panelText) && /Still estimated/.test(dp.panelText) && dp.links >= 2, `links=${dp.links}`);
  check('generic building inspect shows procedural provenance', /procedural \(generic estimate\)/.test(dp.genText), '');
  check('procedural textures loaded (>= 8) and bound to materials', dp.textures.length >= 8 && dp.texMem >= 8, `${dp.textures.length} textures, ${dp.texMem} on GPU`);
  check('tree species >= 6, each present', Object.keys(dp.species).length >= 6 && Object.values(dp.species).every((n) => n > 10), JSON.stringify(dp.species));
  check('generic facades: parapets, rooftop units, chimneys, doors, hedges generated', dp.stats.parapets >= 90 && dp.stats.rooftopUnits > 100 && dp.stats.chimneys > 50 && dp.stats.doors > 300 && dp.stats.hedges > 300, JSON.stringify(dp.stats));
  check('Hornbake photo-matched with portico attachment placed outside the footprint', dp.hornbakePhoto && dp.extras && dp.porticoOutside, '');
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
    const show = (it) => { d.ui.showDetail(it, 5); const el = document.querySelector('[data-inspect-panel]'); return { text: el?.textContent ?? '', link: el?.querySelector('a')?.href }; };
    if (osmLamp) out.picks.osm = show(osmLamp);
    if (scat) out.picks.scatter = show(scat);
    return out;
  });
  const need = { lamp: 150, bench: 250, bin: 20, bikeRack: 150, flagpole: 5, entrance: 0, crossing: 200, fence: 80, wall: 100, hedge: 5, pitchMarkings: 20, parkingLots: 15, lampScatter: 20 };
  const lowCounts = Object.entries(need).filter(([k, n]) => (dx.counts[k] ?? 0) < n).map(([k, n]) => `${k} ${dx.counts[k] ?? 0}<${n}`);
  console.log('  detail counts:', JSON.stringify(dx.counts), 'brickPaths', dx.brick);
  check('detail counts present for every type', lowCounts.length === 0, lowCounts.join(', '));
  check('no terracotta brick footways (Mall and campus default to gray concrete)', dx.brick === 0, String(dx.brick));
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

  // ---- doors, terrain, trees: geometric checks over everything the app draws ----
  {
    const r = await checkDoors(page); console.log('  doors:', JSON.stringify({ total: r.total, bySrc: r.bySrc, passed: r.passed, failed: r.failedDoors, fails: r.fails }));
    check('doors: on terrain, on a footprint edge, facing out, fit their bay, no overlaps, <= 5 cm protrusion, clear of porticos', r.total >= 300 && r.failedDoors === 0, r.detail.join('; '));
    const dd = dataAudit(); console.log('  terrain data audit:', JSON.stringify({ ...dd.result, worstSegments: undefined }));
    check('terrain data: slope <= 45 deg, no spikes, road/path grades within limits', dd.failures.length === 0, dd.failures.join('; '));
    const crop = campusFailures(loadWorld(join(ROOT, 'data/world/world.json.gz')));
    check('campus crop: campus buildings and vector features inside the 40 m margin', crop.length === 0, crop.slice(0, 8).join('; '));
    const t = await checkTerrain(page); console.log('  terrain/drape:', JSON.stringify({ ...t, examples: undefined }));
    const tf = terrainFailures(t); check('terrain mesh and draping: no road/path vertex floats or is buried > 0.3 m, no seam gaps', tf.length === 0, tf.join('; '));
    const tr = await checkTrees(page); console.log('  trees:', JSON.stringify(tr));
    check('trees: OSM + procedural provenance, clear of roads/buildings/water/pitches/parking and inside campus buffer', tr.failTotal === 0 && tr.prov.osm > 0 && tr.prov.procedural > 6000, JSON.stringify(tr.fails));
    const click = await page.evaluate(() => {
      const d = window.__umdDebug, cam = d.camera, out = {};
      for (const p of [0, 2]) {
        const t = d.trees.records.find((q) => q.prov === p && !d.grid.hit(q.x, q.z, 8)); if (!t) continue;
        const y = d.hf.heightAt(t.x, t.z), ey = y + 1.6;
        d.player.pos.set(t.x + 7, ey, t.z); cam.position.set(t.x + 7, ey, t.z); cam.lookAt(t.x, y + t.h * 0.5, t.z); cam.updateMatrixWorld(); d.trees.update(cam);
        d.inspect(); out[p] = document.body.innerText;
      }
      return out;
    });
    check('click a tree: inspect panel shows its provenance', /osm/i.test(click[0] ?? '') && /Tree/.test(click[0] ?? '') && /procedural/i.test(click[2] ?? '') && /not a surveyed tree/i.test(click[2] ?? ''), JSON.stringify([(click[0] ?? '').slice(0, 80), (click[2] ?? '').slice(0, 80)]));
  }

  // ---- slice 7: navigation (teleport, deep links, minimap, fly, crossing nodes) ----
  const nav = await page.evaluate(() => {
    const d = window.__umdDebug, n = d.nav, bad = [];
    const rect = d.world.rect;
    for (const s of n.spots) {
      d.nav.teleport(s.id); const P = d.player;
      const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw), dx = s.cx - P.pos.x, dz = s.cz - P.pos.z, l = Math.hypot(dx, dz) || 1;
      const facing = (fx * dx + fz * dz) / l, dist = l;
      const onRecord = Math.abs(P.pos.x - s.x) < 40 && Math.abs(P.pos.z - s.z) < 40;
      const inWorld = P.pos.x >= rect[0] && P.pos.x <= rect[2] && P.pos.z >= rect[1] && P.pos.z <= rect[3];
      const clear = !d.grid.hit(P.pos.x, P.pos.z, 0.4);
      if (!onRecord || facing < 0.98 || dist < s.radius * 0.5 || !clear || !inWorld) {
        bad.push(`${s.id} facing=${facing.toFixed(2)} dist=${dist.toFixed(0)} r=${s.radius.toFixed(0)} dSpawn=${Math.hypot(P.pos.x - s.x, P.pos.z - s.z).toFixed(1)} hit=${!clear}`);
      }
    }
    const named = d.world.buildings.filter((b) => b.name && b.polys.length);
    const covered = new Set(n.spots.flatMap((s) => s.osmIds));
    const missingBuildings = [...new Map(named.filter((b) => !covered.has(b.id)).map((b) => [b.name, b.id])).entries()];
    return {
      count: n.spots.length,
      bad,
      approx: n.spots.filter((s) => s.basis !== 'osm-footprint').map((s) => s.id),
      mck: n.spot('mckeldin-library'),
      missingNamed: n.missingNamed,
      missingBuildings,
      ids: n.spots.map((s) => s.id),
      names: n.spots.map((s) => ({ id: s.id, name: s.name, aliases: s.aliases, group: s.group, osmIds: s.osmIds })),
      groups: [...new Set(n.spots.map((s) => s.group))],
    };
  });
  console.log('  teleport spots:', nav.count, 'groups:', nav.groups.join(', '), 'approx-only:', nav.approx.join(',') || 'none');
  check('every named building with a footprint is in the Places list', nav.missingNamed.length === 0 && nav.missingBuildings.length === 0,
    JSON.stringify((nav.missingNamed.length ? nav.missingNamed : nav.missingBuildings).slice(0, 20)));
  const landmarkIds = JSON.parse(readFileSync(join(ROOT, 'data/landmarks/landmarks.json'), 'utf8')).map((l) => l.id);
  const missingLandmarks = landmarkIds.filter((id) => !nav.ids.includes(id));
  check('Places still includes every landmark id for deep links', missingLandmarks.length === 0, missingLandmarks.join(','));
  const factNames = [...new Set(JSON.parse(readFileSync(join(ROOT, 'data/buildings/facts.json'), 'utf8')).buildings.map((b) => b.name))];
  const norm = (s) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const missingFacts = factNames.filter((name) => !nav.names.some((s) => norm(s.name) === norm(name) || s.aliases.some((a) => norm(a) === norm(name) || a.toLowerCase() === name.toLowerCase())));
  check('every facts.json building name is in the Places list (name or alias)', missingFacts.length === 0, missingFacts.slice(0, 15).join('; '));
  check('every stand point is outside, in bounds, unblocked and faces the place', nav.bad.length === 0, nav.bad.slice(0, 12).join('; '));
  await page.evaluate(() => window.__umdDebug.player.spawn(0, 0, Math.PI / 2));
  await page.keyboard.press('KeyT');
  const opened = await page.evaluate(() => ({ open: window.__umdDebug.nav.open, input: document.activeElement?.tagName, rows: document.querySelectorAll('[data-nav-row]').length, groups: document.querySelectorAll('.nav-group').length }));
  check('T opens the Places list (all rows, grouped, filter focused)', opened.open && opened.input === 'INPUT' && opened.rows === nav.count && opened.groups >= 5, JSON.stringify(opened));
  await page.keyboard.type('stamp');
  const filtered = await page.evaluate(() => [...document.querySelectorAll('[data-nav-row]')].map((e) => e.textContent));
  check('typing filters the list', filtered.length >= 1 && filtered.every((t) => /stamp/i.test(t)), filtered.join('|'));
  await page.keyboard.press('Enter');
  const tp = await page.evaluate(() => { const d = window.__umdDebug, s = d.nav.spot('stamp-student-union'); return { open: d.nav.open, dx: d.player.pos.x - s.x, dz: d.player.pos.z - s.z, url: location.search, blocked: d.player.blocked }; });
  check('Enter teleports to the Stamp stand point, closes the list, updates ?at=', !tp.open && Math.hypot(tp.dx, tp.dz) < 1 && /at=stamp-student-union/.test(tp.url) && !tp.blocked, JSON.stringify(tp));
  await page.keyboard.press('KeyT'); await page.keyboard.press('Escape');
  check('Esc closes the list', await page.evaluate(() => !window.__umdDebug.nav.open));
  await page.keyboard.press('KeyT');
  await page.keyboard.type('irb');
  const irb = await page.evaluate(() => [...document.querySelectorAll('[data-nav-row]')].map((e) => e.textContent));
  check('IRB alias finds the Iribe Center', irb.length >= 1 && irb.some((t) => /iribe/i.test(t)), irb.join('|'));
  await page.keyboard.press('Escape');
  // chat: Enter opens a one-line input that swallows game keys; Escape cancels, Enter sends
  await page.evaluate(() => { window.__umdDebug.player.spawn(0, 0, Math.PI / 2); document.activeElement?.blur?.(); });
  await page.keyboard.press('Enter');
  const chatOpen = await page.evaluate(() => { const d = window.__umdDebug; return { open: d.chat.open, focused: document.activeElement?.getAttribute('aria-label'), blocked: d.player.blocked }; });
  check('Enter opens the chat input with focus and blocks game keys', chatOpen.open && chatOpen.focused === 'Chat message' && chatOpen.blocked, JSON.stringify(chatOpen));
  const before = await page.evaluate(() => { const P = window.__umdDebug.player; return { x: P.pos.x, z: P.pos.z, cam: P.cameraMode, fly: P.fly, nav: window.__umdDebug.nav.open }; });
  await page.keyboard.down('KeyW'); await page.waitForTimeout(400); await page.keyboard.up('KeyW');
  await page.keyboard.type('wasd fvtmhe ');
  await page.keyboard.down('Space'); await page.waitForTimeout(200); await page.keyboard.up('Space');
  const typed = await page.evaluate(() => { const d = window.__umdDebug, P = d.player; return { x: P.pos.x, z: P.pos.z, cam: P.cameraMode, fly: P.fly, nav: d.nav.open, value: document.activeElement?.value, help: [...document.querySelectorAll('[data-walk-help]')].some((e) => e.style.display === 'flex'), minimap: getComputedStyle(document.querySelector('canvas[aria-label=minimap]')).display }; });
  check('typing w/a/s/d/f/v/t/m/h/e/Space in chat does not move, fly, switch camera or open menus',
    Math.hypot(typed.x - before.x, typed.z - before.z) < 0.01 && typed.cam === before.cam && typed.fly === before.fly && !typed.nav && !typed.help && typed.minimap === 'block' && /^wwasd fvtmhe/.test(typed.value), JSON.stringify(typed));
  await page.keyboard.press('Escape');
  const cancelled = await page.evaluate(() => { const d = window.__umdDebug; return { open: d.chat.open, blocked: d.player.blocked, lines: d.chat.log.length, hidden: document.querySelector('.chat-form').hidden }; });
  check('Escape closes chat without sending and restores game keys', !cancelled.open && !cancelled.blocked && cancelled.lines === 0 && cancelled.hidden, JSON.stringify(cancelled));
  await page.keyboard.press('Enter'); await page.keyboard.type('hello <b>campus</b>'); await page.keyboard.press('Enter');
  const sent = await page.evaluate(() => { const d = window.__umdDebug; return { open: d.chat.open, log: d.chat.log, html: document.querySelector('[data-chat-log] .chat-text')?.innerHTML, bubble: d.chat.bubble.userData.text }; });
  check('Enter sends a chat line as plain text (solo local echo) and closes the input',
    !sent.open && sent.log.length === 1 && sent.log[0].self && sent.log[0].text === 'hello <b>campus</b>' && sent.html === 'hello &lt;b&gt;campus&lt;/b&gt;' && sent.bubble === 'hello <b>campus</b>', JSON.stringify(sent));
  await page.keyboard.down('KeyW'); await page.waitForTimeout(300); await page.keyboard.up('KeyW');
  check('movement works again after chat closes', await page.evaluate(([x, z]) => { const P = window.__umdDebug.player; return Math.hypot(P.pos.x - x, P.pos.z - z) > 0.1; }, [before.x, before.z]));
  // Desktop chat while pointer-locked: unlocking used to blur and immediately close the input.
  const unlock = await page.evaluate(() => {
    const restore = {
      exit: Document.prototype.exitPointerLock,
      // describe the current getter so we can delete our override later
    };
    let lockedEl = document.querySelector('#app canvas');
    Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => lockedEl });
    document.exitPointerLock = function() {
      lockedEl = null;
      queueMicrotask(() => document.activeElement?.blur());
      document.dispatchEvent(new Event('pointerlockchange'));
    };
    window.__umdDebug.player.locked = true;
    return true;
  });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(80);
  const lockedOpen = await page.evaluate(() => {
    const d = window.__umdDebug;
    return { open: d.chat.open, focused: document.activeElement?.getAttribute('aria-label'), blocked: d.player.blocked, locked: d.player.locked };
  });
  check('Enter opens chat and keeps focus after leaving pointer lock', unlock && lockedOpen.open && lockedOpen.focused === 'Chat message' && lockedOpen.blocked && !lockedOpen.locked, JSON.stringify(lockedOpen));
  const lockedPos = await page.evaluate(() => { const P = window.__umdDebug.player; return { x: P.pos.x, z: P.pos.z, fuel: P.jet.fuel }; });
  await page.keyboard.down('KeyW'); await page.waitForTimeout(250); await page.keyboard.up('KeyW');
  await page.keyboard.down('Space'); await page.waitForTimeout(150); await page.keyboard.up('Space');
  const lockedTyped = await page.evaluate(([x, z, fuel]) => {
    const P = window.__umdDebug.player;
    return { moved: Math.hypot(P.pos.x - x, P.pos.z - z), jetting: P.jet.jetting, fuel: P.jet.fuel, value: document.activeElement?.value, open: window.__umdDebug.chat.open };
  }, [lockedPos.x, lockedPos.z, lockedPos.fuel]);
  check('WASD and Space type into the chat input and do not move or jet the player',
    lockedTyped.open && lockedTyped.moved < 0.01 && !lockedTyped.jetting && lockedTyped.fuel === lockedPos.fuel && /^w ?$/.test(lockedTyped.value ?? ''), JSON.stringify(lockedTyped));
  await page.keyboard.press('Escape');
  check('Escape cancels pointer-lock chat without sending', await page.evaluate(() => {
    const d = window.__umdDebug;
    return !d.chat.open && !d.player.blocked && !d.chat.log.some(e => /^w ?$/.test(e.text));
  }));
  await page.keyboard.press('Enter');
  await page.keyboard.type('desktop lock ping');
  await page.keyboard.press('Enter');
  check('Enter sends the pointer-lock chat line and closes the input', await page.evaluate(() => {
    const d = window.__umdDebug;
    return !d.chat.open && d.chat.log.some(e => e.self && e.text === 'desktop lock ping');
  }));
  await page.evaluate(() => {
    delete document.pointerLockElement;
    // restore a configurable pointerLockElement if we overwrote it
    try { Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => null }); } catch { /* */ }
    Document.prototype.exitPointerLock = function() {};
    window.__umdDebug.player.locked = false;
  });
  // minimap (on by default; M toggles)
  const mmSample = () => page.evaluate(() => {
    const c = document.querySelector('canvas[aria-label=minimap]'), g = c.getContext('2d'), d = g.getImageData(0, 0, c.width, c.height).data, seen = new Set();
    for (let i = 0; i < d.length; i += 4 * 7) seen.add((d[i] >> 5) * 64 + (d[i + 1] >> 5) * 8 + (d[i + 2] >> 5));
    return { display: getComputedStyle(c).display, colours: seen.size };
  });
  const mm0 = await mmSample();
  check('minimap on by default with drawn content', mm0.display === 'block' && mm0.colours >= 5, JSON.stringify(mm0));
  await page.keyboard.press('KeyM');
  check('M hides the minimap', await page.evaluate(() => getComputedStyle(document.querySelector('canvas[aria-label=minimap]')).display) === 'none');
  await page.keyboard.press('KeyM');
  await page.waitForTimeout(400);
  const mm1 = await mmSample();
  check('M shows the minimap again with drawn content', mm1.display === 'block' && mm1.colours >= 5, JSON.stringify(mm1));
  // fly / noclip
  const fly = await page.evaluate(() => {
    const d = window.__umdDebug, P = d.player, mck = d.nav.spot('mckeldin-library');
    P.preferredCamera = 'tp';
    P.spawn(mck.cx, mck.cz - 100, 0); const ground = P.pos.y;
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF' })); const on = P.fly;
    const forced = P.cameraMode === 'fp';
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
    for (let i = 0; i < 40; i++) P.update(0.05);
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' }));
    const climbed = P.pos.y - ground;
    P.pos.set(mck.cx, d.hf.heightAt(mck.cx, mck.cz) + 1.7, mck.cz);
    P.update(0.05); // inside a building in debug noclip
    const over = { x: P.pos.x - mck.cx, z: P.pos.z - mck.cz };
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF' }));
    const restored = P.cameraMode === 'tp' && !d.grid.hit(P.pos.x, P.pos.z, 0);
    P.preferredCamera = 'fp';
    return { on, off: !P.fly, climbed, over, forced, restored };
  });
  check('debug F toggles noclip and first person, Space climbs and collision resumes on exit',
    fly.on && fly.off && fly.forced && fly.restored && fly.climbed > 20 && Math.hypot(fly.over.x, fly.over.z) < 1,
    JSON.stringify(fly));
  check('H help lists Space, teleport, minimap and debug fly', await page.evaluate(() =>
    /jetpack.*fly\/noclip/s.test(document.querySelector('[data-walk-help]').textContent)));
  await checkJetpack(page);
  // crossing nodes
  const cn = await page.evaluate(() => { const c = window.__umd.extra().detail.counts; return { nodes: window.__umdDebug.world.detail.crossingNodes.length, drawn: c.crossingNode, covered: c.crossingNodeCovered, noRoad: c.crossingNodeNoRoad, unmarked: c.crossingNodeUnmarked, ways: c.crossing }; });
  console.log('  crossing nodes:', JSON.stringify(cn));
  check('mapped crossing nodes loaded and every one accounted for', cn.nodes >= 100 && cn.drawn >= 25 && cn.drawn + cn.covered + cn.noRoad + cn.unmarked === cn.nodes, JSON.stringify(cn));
  // deep links on fresh loads
  const base = server.resolvedUrls.local[0];
  for (const [query, expect] of [['?at=testudo-alumni-center', 'at'], ['?pos=-150,-240,1.5708', 'pos'], ['?at=no-such-landmark&pos=100,50,90d', 'pos']]) {
    const p2 = await browser.newPage({ viewport: { width: 640, height: 360 } });
    const errs = []; p2.on('pageerror', (e) => errs.push(e.message)); p2.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
    await p2.goto(base + query + '&mp=off'); await p2.waitForFunction(() => window.__umd?.ready === true, null, { timeout: 120000 });
    const r = await p2.evaluate(() => { const d = window.__umdDebug, P = d.player; return { by: window.__umd.extra().spawnedBy, x: P.pos.x, z: P.pos.z, yaw: P.yaw, tc: d.nav.spot('testudo-alumni-center') }; });
    let good = r.by === expect;
    if (expect === 'at') good &&= Math.hypot(r.x - r.tc.x, r.z - r.tc.z) < 1 && Math.abs(r.yaw - r.tc.yaw) < 0.01;
    else if (query.includes('90d')) good &&= Math.hypot(r.x - 100, r.z - 50) < 20 && Math.abs(r.yaw - Math.PI / 2) < 0.01;
    else good &&= Math.hypot(r.x + 150, r.z + 240) < 20 && Math.abs(r.yaw - 1.5708) < 0.01;
    check(`deep link ${query} spawns correctly`, good && errs.length === 0, JSON.stringify(r) + errs.join('|'));
    await p2.close();
  }
  const edge = await page.evaluate(() => {
    const { player, hf, scene, sampleGrid } = window.__umdDebug;
    player.spawn(hf.x0 + 1, 0, Math.PI / 2);
    const insideY = player.pos.y;
    player.spawn(hf.x0 - 1, 0, Math.PI / 2);
    sampleGrid(2, 2);
    return { heightDifference: Math.abs(player.pos.y - insideY), backdrop: scene.getObjectByName('ground backdrop')?.visible };
  });
  check('the campus terrain joins level ground at the crop edge', edge.backdrop && edge.heightDifference < 0.05, JSON.stringify(edge));
  await page.close();
  await checkLiveWorld(base, errors);
  // WebGL unavailable -> clear text message, no crash
  {
    const p3 = await browser.newPage({ viewport: { width: 640, height: 360 } });
    const errs = []; p3.on('pageerror', (e) => errs.push(e.message)); p3.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
    await p3.addInitScript(() => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { return /webgl/i.test(t) ? null : g.call(this, t, ...a); }; });
    await p3.goto(base + '?mp=off'); await p3.waitForFunction(() => window.__umd?.error, null, { timeout: 30000 });
    const txt = await p3.evaluate(() => document.body.innerText);
    check('WebGL unavailable shows a clear message', /WebGL is not available/.test(txt) && !/Loading campus data/.test(txt), txt.slice(0, 80).replace(/\n/g, ' '));
    check('WebGL fallback path has no page errors', errs.length === 0, errs.join('|'));
    await p3.close();
  }
  check('zero console errors', errors.length === 0, errors.join(' | '));
} finally { await browser.close(); await new Promise((r) => server.httpServer.close(r)); }
process.exit(ok ? 0 : 1);
