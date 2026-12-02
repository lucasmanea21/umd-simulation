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
        '.touch-controls button, .mp-hud, [data-walk-location], [data-inspect-panel], .chat-button, .chat-form'
      )].filter(element => element.checkVisibility()).map(element => element.getBoundingClientRect());
      return bounds.every((a, i) => a.top >= 0 && a.left >= 0 && a.right <= innerWidth && a.bottom <= innerHeight &&
        bounds.slice(i + 1).every(b => a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom));
    });
  }
  check('phone location and time are visible without overlapping controls or presence', await controlsFit() && await page.evaluate(() => {
    const location = document.querySelector('[data-walk-location]');
    return location.checkVisibility() && /McKeldin Mall/.test(location.textContent) && /12:00\s+PM/.test(location.textContent);
  }));
  const chatButton = page.getByRole('button', { name: 'Chat', exact: true });
  async function chatFits() {
    const box = await chatButton.boundingBox();
    return box && box.width >= 40 && box.height >= 40 && await controlsFit() && await page.evaluate(() => {
      // The non-interactive log never sits on top of a control.
      const controls = [...document.querySelectorAll('.touch-controls button, .chat-button, .mp-hud')]
        .filter(element => element.checkVisibility()).map(element => element.getBoundingClientRect());
      return [...document.querySelectorAll('.chat-line')].map(line => line.getBoundingClientRect()).every(a =>
        a.bottom <= innerHeight && controls.every(b => a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom));
    });
  }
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
  const fly = page.getByRole('button', { name: 'Fly', exact: true });
  const up = page.locator('.touch-altitude-button[aria-label="Fly up"]');
  const down = page.locator('.touch-altitude-button[aria-label="Fly down"]');
  const [flyBox, viewBox] = await Promise.all([fly.boundingBox(), view.boundingBox()]);
  check('Fly is visible next to View and starts unpressed with altitude controls hidden',
    flyBox && viewBox && viewBox.x - flyBox.x - flyBox.width >= 0 && viewBox.x - flyBox.x - flyBox.width <= 8 &&
    flyBox.y === viewBox.y && await fly.getAttribute('aria-pressed') === 'false' &&
    await up.isHidden() && await down.isHidden() && await page.evaluate(() => !window.__umdDebug.player.fly));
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
  await tapControl(fly);
  await waitFor(page, () => window.__umdDebug.player.fly);
  check('tapping Fly enters first-person flight and shows the pressed toggle and altitude controls',
    await page.evaluate(() => window.__umdDebug.player.cameraMode === 'fp') &&
    await fly.getAttribute('aria-pressed') === 'true' && await up.isVisible() && await down.isVisible());
  check('the desktop fly hint is hidden on mobile', await page.locator('[data-nav-fly-hint]').isHidden());

  const flightHeight = () => page.evaluate(() => {
    const { player, hf } = window.__umdDebug;
    return { y: player.pos.y, floor: hf.heightAt(player.pos.x, player.pos.z) + 0.5, up: player.touchUp };
  });
  for (const [control, direction] of [[up, 1], [down, -1]]) {
    const before = await flightHeight();
    await finger('touchStart', ...await controlCenter(control));
    await page.waitForTimeout(1000);
    const held = await flightHeight();
    const label = direction === 1 ? 'Fly up' : 'Fly down';
    check(`holding ${label} for one second changes altitude and respects the terrain floor`,
      held.up === direction && (held.y - before.y) * direction > 0.5 && held.y >= held.floor);
    await finger('touchEnd');
    const released = await flightHeight();
    await page.waitForTimeout(300);
    const settled = await flightHeight();
    check(`releasing ${label} stops vertical motion`, released.up === 0 && settled.up === 0 && settled.y === released.y);
  }
  await tapControl(up);
  check('a quick tap on Fly up leaves no vertical input', (await flightHeight()).up === 0);
  await finger('touchStart', ...await controlCenter(up));
  check('window blur clears a held altitude control', await page.evaluate(() => {
    const { player } = window.__umdDebug;
    const held = player.touchUp === 1;
    window.dispatchEvent(new Event('blur'));
    return held && player.touchUp === 0;
  }));
  await finger('touchEnd');

  await finger('touchStart', ...await controlCenter(up));
  await waitFor(page, () => window.__umdDebug.player.touchUp === 1);
  await page.keyboard.press('KeyF');
  check('turning flight off with F clears a held altitude control and updates Fly',
    (await flightHeight()).up === 0 && await up.isHidden() && await fly.getAttribute('aria-pressed') === 'false');
  await finger('touchEnd');
  await tapControl(fly);
  await waitFor(page, () => window.__umdDebug.player.fly);

  const flyLook = await page.evaluate(() => {
    const { yaw, pitch } = window.__umdDebug.player;
    return { yaw, pitch };
  });
  await finger('touchStart', 285, 515);
  await finger('touchMove', 345, 475);
  await finger('touchEnd');
  check('right-side drag still changes look in flight', await page.evaluate(before => {
    const { yaw, pitch } = window.__umdDebug.player;
    return Math.abs(yaw - before.yaw + 0.27) < 0.02 && Math.abs(pitch - before.pitch - 0.18) < 0.01;
  }, flyLook));

  const position = () => page.evaluate(() => window.__umdDebug.player.pos.toArray());
  const flyStart = await position();
  await finger('touchStart', 90, 610);
  await finger('touchMove', 90, 550);
  await waitFor(page, ([x, y, z]) => {
    const { pos } = window.__umdDebug.player;
    return Math.hypot(pos.x - x, pos.z - z) > 1 && pos.y > y + 0.1;
  }, flyStart);
  await finger('touchEnd');
  check('the left joystick moves horizontally and follows camera pitch in flight', true);

  await tapControl(fly);
  await waitFor(page, () => !window.__umdDebug.player.fly);
  check('tapping Fly again restores the preferred camera and hides the altitude controls',
    await page.evaluate(() => {
      const { player } = window.__umdDebug;
      return player.cameraMode === 'tp' && player.cameraMode === player.preferredCamera && player.touchUp === 0;
    }) && await fly.getAttribute('aria-pressed') === 'false' && await up.isHidden() && await down.isHidden());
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

  await tapControl(page.locator('.touch-map'));
  const minimap = page.locator('canvas[aria-label=minimap]');
  await minimap.waitFor({ state: 'visible' });
  check('Map opens the minimap', true);
  await tapControl(page.locator('.touch-map'));
  await minimap.waitFor({ state: 'hidden' });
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
  await tapControl(fly);
  await up.waitFor({ state: 'visible' });
  check('flight controls fit in portrait with the location, presence, and inspect panel visible',
    await panel.isVisible() && await controlsFit());
  await page.setViewportSize({ width: 844, height: 390 });
  await waitFor(page, () => Math.abs(window.__umdDebug.camera.aspect - 844 / 390) < 0.01);
  check('rotation resizes the view and keeps flight controls visible without overlap',
    await run.isVisible() && await up.isVisible() && await down.isVisible() && await panel.isVisible() && await controlsFit());
  await tapControl(fly);
  await up.waitFor({ state: 'hidden' });
  check('leaving flight also restores a first-person preference', await page.evaluate(() => {
    const { player } = window.__umdDebug;
    return !player.fly && player.cameraMode === 'fp';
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
