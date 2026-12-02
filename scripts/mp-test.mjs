import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { schnorr } from '@noble/secp256k1';
import { createServer } from 'vite';
import { WebSocketServer } from 'ws';
import { startRelay } from '../server/mp.mjs';
import { testApp, waitFor } from './browser-test.mjs';

const verifyPublicPairing = process.env.UMD_VERIFY_PUBLIC_PAIRING === '1';
const relay = startRelay({ port: 0 });
const mock = mockNostr();
await Promise.all([once(relay, 'listening'), once(mock.server, 'listening')]);
const mp = `ws://127.0.0.1:${relay.address().port}`;
const nostr = `ws://127.0.0.1:${mock.server.address().port}`;
const room = `test-${randomUUID()}`;

function mockNostr() {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0, maxPayload: 4096 });
  const subscriptions = new Map();
  const events = [];
  server.on('connection', socket => {
    const filters = new Map();
    subscriptions.set(socket, filters);
    socket.on('close', () => subscriptions.delete(socket));
    socket.on('message', data => { void receive(socket, filters, data).catch(() => socket.close(1007)); });
  });
  async function receive(socket, filters, data) {
    const [type, arg, filter] = JSON.parse(data);
    if (type === 'REQ') {
      filters.set(arg, filter);
      socket.send(JSON.stringify(['EOSE', arg]));
    } else if (type === 'CLOSE') {
      filters.delete(arg);
    } else if (type === 'EVENT') {
      const { pubkey, created_at, kind, tags, content, id, sig } = arg;
      const hash = createHash('sha256').update(JSON.stringify([0, pubkey, created_at, kind, tags, content])).digest();
      const ok = kind === 24317 && hash.toString('hex') === id &&
        await schnorr.verifyAsync(Buffer.from(sig, 'hex'), hash, Buffer.from(pubkey, 'hex'));
      socket.send(JSON.stringify(['OK', id, ok, ok ? '' : 'invalid: bad event']));
      if (!ok) return;
      events.push(JSON.parse(content));
      for (const [subscriber, requests] of subscriptions) {
        for (const [subscription, req] of requests) {
          if (created_at >= req.since && req.kinds.includes(kind) &&
              tags.some(([tag, value]) => tag === 'x' && req['#x'].includes(value))) {
            subscriber.send(JSON.stringify(['EVENT', subscription, arg]));
          }
        }
      }
    }
  }
  return { server, events };
}

async function waitForNamedAvatar(page, other) {
  await waitFor(other, () => !!window.__mp?.name);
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

async function walkAndObserve(observer, walker) {
  const initial = await observer.evaluate(() => window.__mp.peers[0]);
  await walker.keyboard.down('KeyW');
  await waitFor(observer, before => window.__mp.peers[0]?.position[0] < before.position[0] - 0.4 &&
    window.__mp.peers[0].walkPhase !== before.walkPhase, initial);
  await walker.keyboard.up('KeyW');
  await waitFor(observer, x => window.__umdDebug.scene.children.some(object =>
    object.name === 'Remote player' && object.position.x < x - 0.3), initial.position[0]);
}

async function testComposite(check) {
  const vite = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    const { compositeTransport } = await vite.ssrLoadModule('/src/net/composite.ts');
    const fakeTransport = () => ({
      join() {}, close() {},
      onPeer(listener) { this.emit = listener; },
    });
    const rtc = fakeTransport();
    const relay = fakeTransport();
    const composite = compositeTransport(rtc, relay);
    const events = [];
    composite.onPeer(event => events.push(event));
    composite.join('test', 'Test Terp');
    const id = randomUUID();
    const update = { type: 'update', id, state: [0, 0, 0, 0, 'Test Terp'] };
    relay.emit(update);
    rtc.emit(update);
    relay.emit(update);
    check('one session on both paths joins once and recent RTC poses take precedence',
      events.map(event => event.via ?? event.type).join(',') === 'join,relay,rtc');
    await new Promise(resolve => setTimeout(resolve, 2050));
    relay.emit(update);
    check('relay takes over when RTC has been quiet for two seconds', events.at(-1).via === 'relay');
    rtc.emit(update);
    const before = events.length;
    rtc.emit({ type: 'leave', id });
    relay.emit(update);
    check('RTC disconnect keeps the same peer present on a recent relay path',
      events.length === before + 1 && events.at(-1).via === 'relay');
    relay.emit({ type: 'leave', id });
    rtc.emit(update);
    check('relay bye leaves once and late RTC updates do not resurrect that session',
      events.length === before + 2 && events.at(-1).type === 'leave');
    const quiet = randomUUID();
    relay.emit({ ...update, id: quiet });
    composite.tick(performance.now() + 15_001);
    check('a session expires when neither path reports activity for 15 seconds',
      events.at(-1).type === 'leave' && events.at(-1).id === quiet);
    composite.close();
  } finally {
    await vite.close();
  }
}

try {
  await testApp(async ({ newClient, load, check }) => {
    const a = await newClient('A');
    const b = await newClient('B');
    await load(a, { room, mp, q: 'low' });
    await load(b, { room, mp, q: 'low', pos: '0,5,90d' });
    await Promise.all([a, b].map(page => waitFor(page, () => window.__mp?.transport === 'ws')));
    await Promise.all([waitForNamedAvatar(a, b), waitForNamedAvatar(b, a)]);
    check('both WS clients show 2 online and the other player’s named avatar', true);

    await walkAndObserve(a, b);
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
    await load(unavailable, { mp: 'rtc', q: 'low' });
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

    await testComposite(check);

    const relayRoom = room + '-nostr';
    const options = { mp: 'relay', nostr, room: relayRoom, q: 'low' };
    const relayA = await newClient('Nostr A');
    const relayB = await newClient('Nostr B');
    await relayB.addInitScript(() => { window.RTCPeerConnection = undefined; });
    await load(relayA, options);
    await load(relayB, { ...options, pos: '0,5,90d' });
    await Promise.all([waitForNamedAvatar(relayA, relayB), waitForNamedAvatar(relayB, relayA)]);
    check('both relay-only clients show the other named avatar through the signature-checking Nostr mock',
      (await Promise.all([relayA, relayB].map(page => page.evaluate(() =>
        window.__mp.transport === 'relay' && window.__mp.relayOpenCount === 1 &&
        window.__mp.lastRelayError === null && window.__mp.peers[0].via === 'relay')))).every(Boolean));
    await walkAndObserve(relayA, relayB);
    check('relay-only walking updates the remote pose and student gait', true);

    const isolated = await newClient('isolated Nostr room');
    await load(isolated, { ...options, room: relayRoom + '-isolated' });
    await waitFor(isolated, () => window.__mp?.relayOpenCount === 1);
    await isolated.evaluate(() => window.__umd.sampleFps(2200));
    check('the Nostr topic isolates rooms',
      await isolated.evaluate(() => window.__mp.count === 1) &&
      await relayA.evaluate(() => window.__mp.count === 2));
    await isolated.close();

    const leavingSid = await relayA.evaluate(() => window.__mp.peers[0].id);
    await relayB.goto('about:blank');
    await relayA.waitForFunction(() => window.__mp.count === 1 &&
      !window.__umdDebug.scene.children.some(object => object.name === 'Remote player'),
    null, { polling: 100, timeout: 5000 });
    check('a signed Nostr bye removes the peer and fades its avatar before the idle timeout',
      mock.events.some(event => event.sid === leavingSid && event.bye === 1));
    await relayB.close();

    const production = await newClient('default composite');
    await load(production, { room: relayRoom, nostr, q: 'low' });
    await waitFor(production, () => window.__mp?.transport === 'rtc+relay' && window.__mp.peers[0]?.via === 'relay');
    await Promise.all([waitForNamedAvatar(relayA, production), waitForNamedAvatar(production, relayA)]);
    check('the default composite pairs with a relay-only client as a single peer', true);
    await production.close();
    await relayA.close();

    if (!verifyPublicPairing) return;

    // Test WebRTC end to end on a network that permits ICE.
    const rtcA = await newClient('first Trystero client');
    const rtcPeer = await newClient('second Trystero client');
    const rtcOptions = { mp: 'rtc', room: room + '-rtc', q: 'low' };
    await load(rtcA, rtcOptions);
    await load(rtcPeer, { ...rtcOptions, pos: '0,5,90d' });
    await Promise.all([rtcA, rtcPeer].map(page => waitFor(page, () => window.__mp?.transport === 'rtc')));
    let paired = false;
    try {
      await Promise.all([rtcA, rtcPeer].map(page => page.waitForFunction(() =>
        window.__mp?.count === 2 && window.__mp.peers[0]?.avatar, null, { timeout: 15_000, polling: 250 })));
      paired = true;
    } catch (error) {
      if (error.name !== 'TimeoutError') throw error;
    }
    console.log(`Public Nostr pairing (optional): ${paired ? 'connected' : 'no connection within 15 seconds'}`);
    await rtcPeer.close();
    await rtcA.close();
  });
} finally {
  await Promise.all([relay, mock.server].map(server => {
    for (const client of server.clients) client.terminate();
    return new Promise(resolve => server.close(resolve));
  }));
}
