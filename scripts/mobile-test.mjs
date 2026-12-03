import { testApp, waitFor } from './browser-test.mjs';

await testApp(async ({ newClient, load, check }) => {
  const page = await newClient('iPhone emulation', {
    viewport: { width: 390, height: 844 },
    isMobile: true, hasTouch: true, deviceScaleFactor: 3,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  });
  await page.addInitScript(() => {
    window.lockAttempts = 0;
    window.RTCPeerConnection = undefined;
    Element.prototype.requestPointerLock = () => { window.lockAttempts++; };
  });
  await load(page, { t: '12:00', day: 'wed' });
  await page.locator('.mp-hud').waitFor({ state: 'visible' });
  check('phone starts in third person with a visible avatar', await page.evaluate(() => {
    const { player, camera } = window.__umdDebug;
    return player.cameraMode === 'tp' && player.avatarRoot.visible && camera.position.distanceTo(player.pos) > 3.7;
  }));
  function controlsFit() {
    return page.evaluate(() => {
      const bounds = [...document.querySelectorAll(
        '.touch-controls button, .mp-hud, [data-walk-location], [data-inspect-panel], .chat-button, .chat-form, #attribution, canvas[aria-label=minimap], .fun-emote-button, .fun-snow-button, .fun-tray-button, .fun-tag'
      )].filter(element => element.checkVisibility()).map(element => element.getBoundingClientRect());
      return bounds.every((a, i) => a.top >= 0 && a.left >= 0 && a.right <= innerWidth && a.bottom <= innerHeight &&
        bounds.slice(i + 1).every(b => a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom));
    });
  }
  check('phone location and time are visible without overlapping controls or presence', await controlsFit() && await page.evaluate(() => {
    const location = document.querySelector('[data-walk-location]');
    const size = parseFloat(getComputedStyle(location).fontSize);
    const hint = document.querySelector('[data-walk-hint]');
    const map = document.querySelector('canvas[aria-label=minimap]');
    const loc = location.getBoundingClientRect();
    const mid = (loc.left + loc.right) / 2;
    const column = map.getBoundingClientRect().left;
    const chat = document.querySelector('.chat-button').getBoundingClientRect();
    return location.checkVisibility() && /McKeldin Mall/.test(location.textContent) && /12:00\s+PM/.test(location.textContent) &&
      /College Park, MD/.test(location.textContent) && size >= 20 &&
      loc.top > 50 && loc.right <= column + 1 && loc.left >= chat.right - 1 &&
      Math.abs(loc.top - chat.top) < 2 && Math.abs(loc.top - map.getBoundingClientRect().top) < 2 &&
      Math.abs(mid - (chat.right + column) / 2) < 40 &&
      (!hint || getComputedStyle(hint).display === 'none' || !hint.checkVisibility());
  }));
  const chatButton = page.getByRole('button', { name: 'Chat', exact: true });
  async function chatFits() {
    const box = await chatButton.boundingBox();
    return box && box.width >= 40 && box.height >= 40 && await controlsFit() && await page.evaluate(() => {
      // The non-interactive log never sits on top of a control.
      const controls = [...document.querySelectorAll('.touch-controls button, .chat-button, .mp-hud, [data-walk-location], canvas[aria-label=minimap], [data-inspect-panel], .fun-emote-button, .fun-snow-button')]
        .filter(element => element.checkVisibility()).map(element => element.getBoundingClientRect());
      return [...document.querySelectorAll('.chat-line')].map(line => line.getBoundingClientRect()).every(a =>
        a.bottom <= innerHeight && controls.every(b => a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom));
    });
  }
  check('the presence name control is at least 44 px tall', await page.evaluate(() => {
    const box = document.querySelector('.mp-hud button').getBoundingClientRect();
    return box.height >= 44 && box.width >= 44;
  }));
  check('the chat button is visible, at least 40 px and clear of every other control', await chatButton.isVisible() && await chatFits());
  check('mobile defaults to the mobile profile with MSAA', await page.evaluate(() =>
    window.__umd.extra().quality === 'mobile' && window.__umd.extra().msaa));
  check('mobile uses discrete CSS-or-higher resolution with FXAA below 1.5×', await page.evaluate(() => {
    const { adapt, useFxaa } = window.__umdDebug;
    return [1, 1.25, 1.5, 2].includes(adapt.ratio)
      && document.querySelector('#app canvas').width >= innerWidth
      && useFxaa() === (adapt.ratio < 1.5);
  }));
  const session = await page.context().newCDPSession(page);
  const finger = (type, x, y, timestamp) => session.send('Input.dispatchTouchEvent', {
    type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }], timestamp,
  });

  async function tap(x, y) {
    // CDP calls can span several software-rendered frames. Send the actual
    // gesture duration so a tap stays short even when the renderer is busy.
    const time = Date.now() / 1000;
    await finger('touchStart', x, y, time);
    await finger('touchEnd', undefined, undefined, time + 0.075);
  }
  async function controlCenter(locator) {
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    return [box.x + box.width / 2, box.y + box.height / 2];
  }
  async function tapControl(locator) {
    await tap(...await controlCenter(locator));
  }

  const view = page.getByRole('button', { name: 'Third-person camera' });
  const jet = page.getByRole('button', { name: 'Jet', exact: true });
  const meter = page.getByRole('meter', { name: 'Jet fuel' });
  const [jetBox, viewBox] = await Promise.all([jet.boundingBox(), view.boundingBox()]);
  check('unpressed Jet replaces Fly and the altitude controls beside View',
    jetBox && viewBox && viewBox.x - jetBox.x - jetBox.width >= 0 && viewBox.x - jetBox.x - jetBox.width <= 8 &&
    jetBox.y === viewBox.y && await jet.getAttribute('aria-pressed') === 'false' &&
    await page.getByRole('button', { name: 'Fly', exact: true, includeHidden: true }).count() === 0 &&
    await page.locator('.touch-altitude-button, [aria-label="Fly up"], [aria-label="Fly down"]').count() === 0);
  await tapControl(view);
  await waitFor(page, () => window.__umdDebug.player.cameraMode === 'fp');
  check('the View button switches to first person and hides the avatar', await page.evaluate(() =>
    !window.__umdDebug.player.avatarRoot.visible));
  await tapControl(view);
  await waitFor(page, () => window.__umdDebug.player.cameraMode === 'tp');

  const run = page.locator('.touch-run');
  await tapControl(run);
  await waitFor(page, () => document.querySelector('.touch-run').getAttribute('aria-pressed') === 'true');
  check('Run is visible and toggles', await run.isVisible());
  await tapControl(run);

  async function checkJoystickSpeed(label, speed) {
    for (const fps of [5, 60]) {
      const distance = await page.evaluate(fps => {
        const { player } = window.__umdDebug;
        player.spawn(0, 0, Math.PI / 2);
        const start = player.pos.clone();
        for (let frame = 0; frame < 2 * fps; frame++) player.update(1 / fps);
        return Math.hypot(player.pos.x - start.x, player.pos.z - start.z);
      }, fps);
      check(`${label} at ${fps} fps covers ${distance.toFixed(2)} m in 2 s`,
        Math.abs(distance / (speed * 2) - 1) <= 0.15);
    }
  }

  const initialX = await page.evaluate(() => window.__umdDebug.player.pos.x);
  await finger('touchStart', 90, 610);
  check('the joystick appears under the left thumb', await page.locator('.touch-stick[data-active]').isVisible() &&
    await page.locator('.touch-stick').evaluate(el => {
      const bounds = el.getBoundingClientRect();
      return Math.abs(bounds.x + bounds.width / 2 - 90) < 1 && Math.abs(bounds.y + bounds.height / 2 - 610) < 1;
    }));
  await finger('touchMove', 90, 584); // midpoint between the 8 px dead zone and 44 px rim
  await checkJoystickSpeed('half-deflected joystick walking', 5.5 / 2);
  await finger('touchMove', 90, 550);
  await checkJoystickSpeed('fully deflected joystick walking', 5.5);
  await waitFor(page, x => window.__umdDebug.player.pos.x < x - 0.35, initialX);
  await finger('touchEnd');
  check('a left drag moves the player and release resets the joystick', await page.evaluate(() =>
    window.__umdDebug.player.touchFwd === 0 && !document.querySelector('.touch-stick').hasAttribute('data-active')));

  await tapControl(run);
  await finger('touchStart', 90, 610);
  await finger('touchMove', 90, 550);
  await checkJoystickSpeed('fully deflected joystick with Run on', 14);
  await finger('touchEnd');
  await tapControl(run);

  const look = await page.evaluate(() => {
    const { player, camera } = window.__umdDebug;
    const { yaw, pitch } = player;
    return { yaw, pitch, offset: camera.position.clone().sub(player.pos).toArray() };
  });
  await finger('touchStart', 285, 515);
  await finger('touchMove', 345, 525);
  await finger('touchEnd');
  await waitFor(page, before => {
    const { player, camera } = window.__umdDebug;
    const offset = camera.position.clone().sub(player.pos);
    return Math.hypot(offset.x - before[0], offset.z - before[2]) > 0.55;
  }, look.offset);
  check('a 60 px right drag orbits about 15 degrees without opening inspection', await page.evaluate(before => {
    const { yaw, pitch } = window.__umdDebug.player;
    return Math.abs(yaw - before.yaw + 0.27) < 0.02 && Math.abs(pitch - before.pitch + 0.045) < 0.01 &&
      !document.querySelector('[data-inspect-panel]').checkVisibility();
  }, look));

  await page.evaluate(() => window.__umdDebug.player.spawn(0, 0, Math.PI / 2));
  const flight = () => page.evaluate(() => {
    const { player } = window.__umdDebug;
    return { y: player.pos.y, ...player.jet, held: player.touchJet, camera: player.cameraMode };
  });
  const start = await flight();
  await finger('touchStart', ...await controlCenter(jet));
  await waitFor(page, before => {
    const { player } = window.__umdDebug;
    return player.pos.y > before.y + 0.5 && player.jet.fuel === 1;
  }, start);
  const held = await flight();
  check('holding Jet raises the player with full fuel and keeps third person',
    held.held && held.jetting && held.fuel === 1 && held.camera === 'tp' &&
    await jet.getAttribute('aria-pressed') === 'true' &&
    await meter.count() === 0 && await controlsFit());
  await finger('touchMove', 265, 530); // release away from the captured button
  await finger('touchEnd');
  await waitFor(page, () => !window.__umdDebug.player.jet.jetting);
  check('release clears Jet even after dragging off the button',
    !(await flight()).held && await jet.getAttribute('aria-pressed') === 'false');

  await finger('touchStart', ...await controlCenter(jet));
  check('window blur clears a held Jet control', await page.evaluate(() => {
    const { player } = window.__umdDebug;
    const held = player.touchJet;
    window.dispatchEvent(new Event('blur'));
    return held && !player.touchJet;
  }));
  await finger('touchEnd');
  await waitFor(page, () => window.__umdDebug.player.grounded);
  const position = () => page.evaluate(() => window.__umdDebug.player.pos.toArray());
  const walkStart = await position();
  await finger('touchStart', 90, 610);
  await finger('touchMove', 90, 550);
  await waitFor(page, ([x, , z]) => {
    const { player, hf } = window.__umdDebug;
    const { pos } = player;
    const eyeHeight = hf.heightAt(pos.x, pos.z) + 1.7;
    return Math.hypot(pos.x - x, pos.z - z) > 1 && Math.abs(pos.y - eyeHeight) < 0.1;
  }, walkStart);
  await finger('touchEnd');
  check('walking after flight follows the terrain at eye height', true);

  // Fun pack: 🙂 tray (4 emotes + colour) next to 💬, and a ❄ snowball button beside the movement row.
  const emotes = page.getByRole('button', { name: 'Emotes', exact: true });
  const snowButton = page.getByRole('button', { name: 'Throw snowball', exact: true });
  const tray = page.getByRole('toolbar', { name: 'Emotes and colour' });
  async function funFits() {
    return page.evaluate(() => {
      const shown = element => element.checkVisibility({ visibilityProperty: true });
      const mine = [...document.querySelectorAll('.fun-emote-button, .fun-snow-button, .fun-tray-button')].filter(shown);
      const others = [...document.querySelectorAll('.touch-controls button, .chat-button, .mp-hud, canvas[aria-label=minimap], [data-walk-location], #attribution')]
        .filter(shown);
      const boxes = mine.map(element => element.getBoundingClientRect());
      const clear = (a, b) => a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom;
      return boxes.every((a, i) => a.width >= 40 && a.height >= 40 && a.top >= 0 && a.left >= 0 && a.right <= innerWidth && a.bottom <= innerHeight &&
        others.every(other => clear(a, other.getBoundingClientRect())) && boxes.slice(i + 1).every(b => clear(a, b)));
    });
  }
  check('the emote and snowball buttons are on screen, at least 40 px and clear of every other control',
    await emotes.isVisible() && await snowButton.isVisible() && !await tray.isVisible() && await funFits() && await controlsFit());
  await finger('touchStart', 90, 610);
  check('the joystick does not overlap the emote or snowball buttons', await page.evaluate(() => {
    const stick = document.querySelector('.touch-stick').getBoundingClientRect();
    return [...document.querySelectorAll('.fun-emote-button, .fun-snow-button')].map(element => element.getBoundingClientRect())
      .every(a => a.right <= stick.left || a.left >= stick.right || a.bottom <= stick.top || a.top >= stick.bottom);
  }));
  await finger('touchEnd');
  await tapControl(emotes);
  await tray.waitFor({ state: 'visible' });
  check('tapping 🙂 opens a tray of 4 emotes and a colour button that fits without overlap',
    await tray.getByRole('button').count() === 5 && await emotes.getAttribute('aria-pressed') === 'true' && await funFits());
  await tapControl(tray.getByRole('button', { name: 'Wave' }));
  await waitFor(page, () => window.__umdDebug.fun.emoteIndex === 0);
  check('tapping Wave plays the wave on the local avatar and closes the tray', !await tray.isVisible());
  const colourBefore = await page.evaluate(() => window.__umdDebug.fun.colour);
  await tapControl(emotes);
  await tray.waitFor({ state: 'visible' });
  await tapControl(tray.getByRole('button', { name: 'Change colour' }));
  await waitFor(page, before => window.__umdDebug.fun.colour !== before, colourBefore);
  check('the tray colour button cycles the jacket colour and keeps the tray open', await tray.isVisible());
  await tap(300, 450);
  await tray.waitFor({ state: 'hidden' });
  check('tapping elsewhere closes the tray', true);
  const thrown = await page.evaluate(() => window.__umdDebug.fun.snow.stats.thrown);
  await page.waitForTimeout(650);
  await tapControl(snowButton);
  await waitFor(page, before => window.__umdDebug.fun.snow.stats.thrown === before + 1, thrown);
  check('tapping ❄ throws a snowball without moving the joystick or opening inspection', await page.evaluate(() =>
    window.__umdDebug.player.touchFwd === 0 && !document.querySelector('[data-inspect-panel]').checkVisibility()));

  const minimap = page.locator('canvas[aria-label=minimap]');
  check('minimap is on by default without overlapping the joystick, Jet, or chat controls', await minimap.isVisible() && await controlsFit());
  await tapControl(page.locator('.touch-map'));
  await minimap.waitFor({ state: 'hidden' });
  check('Map hides the minimap', !await minimap.isVisible());
  await tapControl(page.locator('.touch-map'));
  await minimap.waitFor({ state: 'visible' });
  check('Map shows the minimap again without overlapping the controls', await controlsFit());
  await tapControl(page.locator('.touch-places'));
  await page.locator('[data-nav-list]').waitFor({ state: 'visible' });
  check('Places opens the teleport list', true);
  await tapControl(page.locator('[data-nav-rows]').getByText('McKeldin Library', { exact: true }));
  await page.locator('[data-nav-list]').waitFor({ state: 'hidden' });
  check('tapping a place teleports and closes the list', !await page.locator('[data-nav-list]').isVisible() &&
    new URL(page.url()).searchParams.get('at') === 'mckeldin-library');

  // Preserve the established eye-height off-center picking check.
  await tapControl(view);
  await waitFor(page, () => window.__umdDebug.player.cameraMode === 'fp');
  await tap(167, 410);
  const panel = page.locator('[data-inspect-panel]');
  await panel.getByText('McKeldin Library', { exact: true }).waitFor({ timeout: 10_000 });
  check('an off-center building tap opens the existing inspect panel', await panel.isVisible());
  await finger('touchStart', ...await controlCenter(jet));
  await waitFor(page, () => window.__umdDebug.player.jet.jetting);
  check('Jet stays in first person and fits with the location, presence, and inspect panel',
    (await flight()).camera === 'fp' && await panel.isVisible() && await meter.count() === 0 && await controlsFit());
  await finger('touchEnd');
  await page.setViewportSize({ width: 844, height: 390 });
  await waitFor(page, () => Math.abs(window.__umdDebug.camera.aspect - 844 / 390) < 0.01);
  check('rotation resizes the view and keeps Jet visible without overlap',
    await run.isVisible() && await jet.isVisible() && await meter.count() === 0 &&
    await panel.isVisible() && await controlsFit());
  check('landscape keeps the location in the top bar, clear of Places and presence', await page.evaluate(() => {
    const loc = document.querySelector('[data-walk-location]').getBoundingClientRect();
    const tools = document.querySelector('.touch-tools').getBoundingClientRect();
    const hud = document.querySelector('.mp-hud').getBoundingClientRect();
    return loc.top < 50 && loc.bottom <= 72 && loc.left >= tools.right - 1 && loc.right <= hud.left + 1;
  }));
  await tapControl(panel.getByRole('button', { name: 'Close inspection' }));
  await panel.waitFor({ state: 'hidden' });
  check('the inspect panel closes on touch', !await panel.isVisible());
  for (const [width, height] of [[844, 390], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await tapControl(chatButton);
    await waitFor(page, () => window.__umdDebug.chat.open && document.activeElement?.getAttribute('aria-label') === 'Chat message');
    check(`${width}×${height}: the chat button opens a focused text input that fits without overlap`,
      await page.locator('.chat-form input').isVisible() && await chatFits() &&
      await page.evaluate(() => window.__umdDebug.player.blocked));
    await page.keyboard.type(`hi from ${width}`);
    await page.keyboard.press('Enter');
    await waitFor(page, () => !window.__umdDebug.chat.open);
    await page.evaluate(() => window.__umdDebug.chat.receive(crypto.randomUUID(), 'Remote Terp', 'hello <i>phone</i>'));
    check(`${width}×${height}: a typed line sends and a received line shows in the log, both as text`, await page.evaluate(width => {
      const lines = [...document.querySelectorAll('[data-chat-log] .chat-line')].map(line => line.textContent);
      return lines.includes(window.__mp.name + `hi from ${width}`) && lines.includes('Remote Terphello <i>phone</i>') &&
        !document.querySelector('[data-chat-log] i') && !window.__umdDebug.player.blocked;
    }, width) && await chatFits());
    await page.waitForTimeout(800); // sender rate limit
  }
  check('touch never requests pointer lock', await page.evaluate(() => window.lockAttempts === 0));

  await load(page, { mp: 'off', drs: '0' });
  check('the selected first-person camera persists across reload', await page.evaluate(() =>
    window.__umdDebug.player.cameraMode === 'fp' && !window.__umdDebug.player.avatarRoot.visible));
  check('mobile supports 2× CSS rendering with MSAA at full resolution', await page.evaluate(() =>
    window.__umd.extra().quality === 'mobile' && window.__umd.extra().msaa
    && !window.__umdDebug.useFxaa()
    && document.querySelector('#app canvas').width === innerWidth * 2));
  await load(page, { mp: 'off', q: 'high', drs: '0', cam: 'tp' });
  check('cam=tp takes precedence over the stored first-person camera', await page.evaluate(() =>
    window.__umdDebug.player.cameraMode === 'tp' && window.__umdDebug.player.avatarRoot.visible));
  check('explicit high quality keeps the mobile DPR capped at 1.5', await page.evaluate(() =>
    window.__umd.extra().quality === 'high' && Math.abs(document.querySelector('#app canvas').width / innerWidth - 1.5) < 0.01));
});
