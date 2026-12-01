import { testApp, waitFor } from './browser-test.mjs';

await testApp(async ({ newClient, load, check }) => {
  const page = await newClient('iPhone emulation', {
    viewport: { width: 390, height: 844 },
    isMobile: true, hasTouch: true, deviceScaleFactor: 3,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  });
  await page.addInitScript(() => {
    window.lockAttempts = 0;
    Element.prototype.requestPointerLock = () => { window.lockAttempts++; };
  });
  await load(page, { mp: 'off' });
  check('mobile defaults to low quality', await page.evaluate(() => window.__umd.extra().quality === 'low'));
  const session = await page.context().newCDPSession(page);
  const finger = (type, x, y) => session.send('Input.dispatchTouchEvent', {
    type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }],
  });

  async function tap(x, y) {
    await finger('touchStart', x, y);
    await finger('touchEnd');
  }
  async function tapControl(locator) {
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    await tap(box.x + box.width / 2, box.y + box.height / 2);
  }

  const run = page.locator('.touch-run');
  await tapControl(run);
  await waitFor(page, () => document.querySelector('.touch-run').getAttribute('aria-pressed') === 'true');
  check('Run is visible and toggles', await run.isVisible());
  await tapControl(run);

  const initialX = await page.evaluate(() => window.__umdDebug.player.pos.x);
  await finger('touchStart', 90, 610);
  check('the joystick appears under the left thumb', await page.locator('.touch-stick[data-active]').isVisible() &&
    await page.locator('.touch-stick').evaluate(el => {
      const bounds = el.getBoundingClientRect();
      return Math.abs(bounds.x + bounds.width / 2 - 90) < 1 && Math.abs(bounds.y + bounds.height / 2 - 610) < 1;
    }));
  await finger('touchMove', 90, 550);
  await waitFor(page, x => window.__umdDebug.player.pos.x < x - 0.35, initialX);
  await finger('touchEnd');
  check('a left drag moves the player and release resets the joystick', await page.evaluate(() =>
    window.__umdDebug.player.touchFwd === 0 && !document.querySelector('.touch-stick').hasAttribute('data-active')));

  const yaw = await page.evaluate(() => window.__umdDebug.player.yaw);
  await finger('touchStart', 285, 515);
  await finger('touchMove', 345, 525);
  await finger('touchEnd');
  check('a right drag turns the player without opening inspection', await page.evaluate(yaw =>
    Math.abs(window.__umdDebug.player.yaw - yaw) > 0.2 && !document.querySelector('[data-inspect-panel]').checkVisibility(), yaw));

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

  await tap(167, 410);
  const panel = page.locator('[data-inspect-panel]');
  await panel.getByText('McKeldin Library', { exact: true }).waitFor({ timeout: 10_000 });
  check('an off-center building tap opens the existing inspect panel', await panel.isVisible());
  await tapControl(panel.getByRole('button', { name: 'Close inspection' }));
  await panel.waitFor({ state: 'hidden' });
  check('the inspect panel closes on touch', !await panel.isVisible());
  check('touch never requests pointer lock', await page.evaluate(() => window.lockAttempts === 0));

  await page.setViewportSize({ width: 844, height: 390 });
  await waitFor(page, () => Math.abs(window.__umdDebug.camera.aspect - 844 / 390) < 0.01);
  check('rotation resizes the view and keeps touch controls visible', await page.locator('.touch-run').isVisible());

  await load(page, { mp: 'off', q: 'high' });
  check('explicit high quality keeps the mobile DPR capped at 1.5', await page.evaluate(() =>
    window.__umd.extra().quality === 'high' && Math.abs(document.querySelector('#app canvas').width / innerWidth - 1.5) < 0.01));
});
