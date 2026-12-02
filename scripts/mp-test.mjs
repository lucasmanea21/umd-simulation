import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { startRelay } from '../server/mp.mjs';
import { testApp, waitFor } from './browser-test.mjs';

const verifyPublicPairing = process.env.UMD_VERIFY_PUBLIC_PAIRING === '1';
const relay = startRelay({ port: 0 });
await once(relay, 'listening');
const mp = `ws://127.0.0.1:${relay.address().port}`;
const room = `test-${randomUUID()}`;

try {
  await testApp(async ({ newClient, load, check }) => {
    const a = await newClient('A');
    const b = await newClient('B');
    await load(a, { room, mp, q: 'low' });
    await load(b, { room, mp, q: 'low', pos: '0,5,90d' });
    await Promise.all([a, b].map(page => waitFor(page, () => window.__mp?.transport === 'ws')));
    for (const [page, other] of [[a, b], [b, a]]) {
      const name = await other.evaluate(() => window.__mp.name);
      await waitFor(page, expected => {
        const mp = window.__mp;
        const avatar = window.__umdDebug.scene.children.find(object =>
          object.name === 'Remote player' && object.userData.playerName === expected);
        return mp?.count === 2 && mp.peers[0].name === expected && mp.peers[0].avatar &&
          document.querySelector('[data-mp-count]').textContent === '2 online' &&
          avatar?.children.some(object => object.isSprite && object.material.map) &&
          avatar.children.some(object => object.geometry?.hasAttribute('studentLimb'));
      }, name);
    }
    check('both WS clients show 2 online and the other player’s named avatar', true);

    const initial = await a.evaluate(() => window.__mp.peers[0]);
    await b.keyboard.down('KeyW');
    await waitFor(a, before => window.__mp.peers[0]?.position[0] < before.position[0] - 0.4 &&
      window.__mp.peers[0].walkPhase !== before.walkPhase, initial);
    await b.keyboard.up('KeyW');
    await waitFor(a, x => window.__umdDebug.scene.children.some(object =>
      object.name === 'Remote player' && object.position.x < x - 0.3), initial.position[0]);
    check('walking updates the remote pose and advances the shared student gait', true);

    const name = 'Test Terp';
    await b.locator('.mp-hud button').click();
    await b.getByRole('textbox', { name: 'Player name' }).fill(name);
    await b.keyboard.press('Enter');
    await waitFor(a, expected => window.__mp.peers[0]?.name === expected, name);
    await b.reload();
    await waitFor(b, expected => window.__mp?.name === expected && window.__mp.count === 2, name);
    await waitFor(a, expected => window.__mp.count === 2 && window.__mp.peers[0]?.name === expected, name);
    check('inline name edits broadcast and persist on reload', true);

    const otherRoom = await newClient('other room');
    await load(otherRoom, { room: room + '-isolated', mp, q: 'low' });
    await waitFor(otherRoom, () => window.__mp?.transport === 'ws');
    // A real WebSocket handshake followed by time for presence to be exchanged.
    await otherRoom.evaluate(() => window.__umd.sampleFps(800));
    check('a different room has only the local player', await otherRoom.evaluate(() => window.__mp.count === 1) &&
      await a.evaluate(() => window.__mp.count === 2));
    await otherRoom.close();

    await b.close();
    await waitFor(a, () => window.__mp.count === 1 &&
      !window.__umdDebug.scene.children.some(object => object.name === 'Remote player'));
    check('leaving updates presence and removes the faded avatar', true);
    await a.close();

    const unavailable = await newClient('WebRTC unavailable');
    await unavailable.addInitScript(() => { window.RTCPeerConnection = undefined; });
    await load(unavailable, { q: 'low' });
    await waitFor(unavailable, () => window.__mp?.transport === 'solo' && window.__mp.count === 1);
    check('the campus loads with WebRTC unavailable', true);
    await unavailable.close();

    const stopped = startRelay({ port: 0 });
    await once(stopped, 'listening');
    const closedPort = stopped.address().port;
    await new Promise(resolve => stopped.close(resolve));
    const refused = await newClient('unreachable relay');
    await load(refused, { mp: `ws://127.0.0.1:${closedPort}`, q: 'low' });
    await waitFor(refused, () => window.__mp?.transport === 'ws');
    await refused.evaluate(() => window.__umd.sampleFps(800));
    check('an unreachable WebSocket relay leaves the campus playable alone',
      await refused.evaluate(() => window.__mp.count === 1 && window.__umd.ready));
    await refused.close();

    const production = await newClient('default Trystero');
    await load(production, { room: room + '-rtc', q: 'low' });
    await waitFor(production, () => window.__mp?.transport === 'rtc');
    check('the default Trystero transport loads', true);
    if (!verifyPublicPairing) {
      await production.close();
      return;
    }

    // End-to-end public discovery depends on the external relays and is opt-in.
    const rtcPeer = await newClient('second Trystero client');
    await load(rtcPeer, { room: room + '-rtc', q: 'low', pos: '0,5,90d' });
    await waitFor(rtcPeer, () => window.__mp?.transport === 'rtc');
    let paired = false;
    try {
      await Promise.all([production, rtcPeer].map(page => page.waitForFunction(() =>
        window.__mp?.count === 2 && window.__mp.peers[0]?.avatar, null, { timeout: 15_000, polling: 250 })));
      paired = true;
    } catch (error) {
      if (error.name !== 'TimeoutError') throw error;
    }
    console.log(`Public Nostr pairing (optional): ${paired ? 'connected' : 'no connection within 15 seconds'}`);
    await rtcPeer.close();
    await production.close();
  });
} finally {
  for (const client of relay.clients) client.terminate();
  await new Promise(resolve => relay.close(resolve));
}
