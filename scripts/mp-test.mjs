import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { schnorr } from '@noble/secp256k1';
import { createServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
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
  const mutedPoses = new Set();
  const tagged = [];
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
      const ok = (kind === 24317 || kind === 24318) && hash.toString('hex') === id &&
        await schnorr.verifyAsync(Buffer.from(sig, 'hex'), hash, Buffer.from(pubkey, 'hex'));
      socket.send(JSON.stringify(['OK', id, ok, ok ? '' : 'invalid: bad event']));
      if (!ok) return;
      const event = JSON.parse(content);
      events.push(event);
      tagged.push({ kind, tag: tags[0]?.[1], chat: 'c' in event });
      if (event.s && mutedPoses.has(event.sid)) return;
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
  return { server, events, mutedPoses, tagged };
}

const ESCAPE = '<img src=x onerror=window.__pwned=1><b>hi</b>';
const pause = (page, ms) => page.evaluate(ms => new Promise(resolve => setTimeout(resolve, ms)), ms);

/** Wait until `page` has a received (not self) chat line equal to `text`. */
function waitForChat(page, text) {
  return waitFor(page, text => window.__umdDebug.chat.log.some(entry => !entry.self && entry.text === text), text);
}

/** Wait for a rendered frame to show the bubble carrying `text` (remote or own avatar). */
function waitForBubble(page, text) {
  return waitFor(page, text => {
    let shown = false;
    window.__umdDebug.scene.traverse(object => { shown ||= object.name === 'Chat bubble' && object.visible && object.userData.text === text; });
    return shown;
  }, text);
}

function chatState(page, text) {
  return page.evaluate(text => {
    const { chat, scene } = window.__umdDebug;
    const log = document.querySelector('[data-chat-log]');
    const bubbles = [];
    scene.traverse(object => { if (object.name === 'Chat bubble') bubbles.push(object); });
    const bubble = bubbles.find(object => object.userData.text === text);
    return {
      entries: chat.log.filter(entry => entry.text === text).length,
      self: chat.log.filter(entry => entry.text === text && entry.self).length,
      lines: [...log.querySelectorAll('.chat-text')].filter(line => line.textContent === text).length,
      logElements: log.querySelectorAll('img, b, script').length,
      onlySpans: [...log.querySelectorAll('.chat-line *')].every(element => element.tagName === 'SPAN' && !element.children.length),
      pwned: window.__pwned,
      bubble: !!bubble && bubble.visible && bubble.material.map.image instanceof HTMLCanvasElement,
      remoteBubble: !!bubble && bubble.parent?.name === 'Remote player',
      received: window.__mp?.chat,
    };
  }, text);
}


/** Type a line on desktop (Enter, text, Enter) and wait for the other client to receive it. */
async function testDesktopChat(check, sender, receiver, label) {
  await sender.evaluate(() => { if (window.__umdDebug.chat.open) window.__umdDebug.chat.close(false); });
  await sender.waitForTimeout(800); // stay clear of the sender rate limit from earlier rule tests
  await sender.keyboard.press('Enter');
  await waitFor(sender, () => window.__umdDebug.chat.open && document.activeElement?.getAttribute('aria-label') === 'Chat message');
  const text = `desktop ${label} ${Date.now().toString(36)}`;
  await sender.keyboard.type(text);
  await sender.keyboard.press('Enter');
  await waitForChat(receiver, text);
  const sent = await chatState(sender, text);
  const got = await chatState(receiver, text);
  check(`${label}: typing Enter on desktop sends a line the other client receives`,
    sent.self === 1 && got.entries >= 1 && got.self === 0 &&
    !await sender.evaluate(() => window.__umdDebug.chat.open), JSON.stringify({ sent, got }));
}

async function testChatRules(check, sender, receivers, label) {
  const [receiver] = receivers;
  const before = await receiver.evaluate(() => window.__mp.chat);
  check(`${label}: sending returns true and echoes locally once`,
    await sender.evaluate(() => window.__umdDebug.chat.send('  hello\n  campus  ')));
  await waitForChat(receiver, 'hello campus');
  await Promise.all([waitForBubble(sender, 'hello campus'), waitForBubble(receiver, 'hello campus')]);
  const sent = await chatState(sender, 'hello campus');
  const got = await chatState(receiver, 'hello campus');
  check(`${label}: a line is delivered once, trimmed with newlines collapsed, and not echoed back`,
    sent.entries === 1 && sent.self === 1 && got.entries === 1 && got.self === 0 && got.received === before + 1 &&
    got.lines === 1 && sent.bubble && !sent.remoteBubble && got.bubble && got.remoteBubble);
  check(`${label}: the remote line carries the sender’s name`, await receiver.evaluate(async name =>
    window.__umdDebug.chat.log.find(entry => entry.text === 'hello campus').name === name,
  await sender.evaluate(() => window.__mp.name)));

  const limited = await sender.evaluate(() => window.__umdDebug.chat.send('too fast'));
  check(`${label}: a second line within 700 ms is refused with a local “slow down”`, !limited &&
    await sender.evaluate(() => window.__umdDebug.chat.log.at(-1).system && /slow down/i.test(window.__umdDebug.chat.log.at(-1).text)));
  await pause(sender, 750);
  check(`${label}: empty and whitespace-only lines are rejected`, await sender.evaluate(() =>
    !window.__umdDebug.chat.send('  \n\t ') && !window.__umdDebug.chat.send('')));
  await sender.evaluate(() => window.__umdDebug.chat.send('x'.repeat(300)));
  const clamped = 'x'.repeat(200);
  await waitForChat(receiver, clamped);
  check(`${label}: a 300-character line is clamped to 200 and its bubble to 60 with an ellipsis`,
    (await chatState(sender, clamped)).self === 1 &&
    await sender.evaluate(() => window.__umdDebug.chat.bubble.userData.text === 'x'.repeat(59) + '…'));
  await pause(sender, 750);
  await sender.evaluate(text => window.__umdDebug.chat.send(text), ESCAPE);
  await waitForChat(receiver, ESCAPE);
  await Promise.all([waitForBubble(sender, ESCAPE), waitForBubble(receiver, ESCAPE)]);
  const [mine, theirs] = await Promise.all([chatState(sender, ESCAPE), chatState(receiver, ESCAPE)]);
  check(`${label}: markup is shown as literal text in the log and bubble and never runs`,
    [mine, theirs].every(state => state.lines === 1 && state.logElements === 0 && state.onlySpans &&
      state.pwned === undefined && state.bubble) && theirs.remoteBubble);
  check(`${label}: receivers cap a flooding sender at 10 lines per 10 s`, await receiver.evaluate(() => {
    const id = crypto.randomUUID();
    let accepted = 0;
    for (let i = 0; i < 15; i++) accepted += Number(window.__umdDebug.chat.receive(id, 'Flood', `flood ${i}`));
    return accepted === 10 && !window.__umdDebug.chat.receive(crypto.randomUUID(), 'X', 'y'.repeat(201));
  }));
  await pause(receiver, 300);
  check(`${label}: the rate-limited line never arrived`,
    await receiver.evaluate(() => !window.__umdDebug.chat.log.some(entry => entry.text === 'too fast')));
}

async function testServerChat(check) {
  const join = async (roomName, name) => {
    const socket = new WebSocket(mp);
    const inbox = [];
    socket.on('message', data => inbox.push(JSON.parse(data.toString())));
    await once(socket, 'open');
    socket.send(JSON.stringify(['j', roomName, name]));
    return { socket, inbox };
  };
  const roomName = `server-${randomUUID()}`;
  const a = await join(roomName, 'A');
  const b = await join(roomName, 'B');
  const c = await join(roomName + '-other', 'C');
  await new Promise(resolve => setTimeout(resolve, 150));
  const chat = (id, text, name = 'A') => a.socket.send(JSON.stringify(['c', { t: 'chat', id, text, name }]));
  chat('long0001', 'y'.repeat(300));
  for (let i = 0; i < 4; i++) chat(`burst00${i}`, `burst ${i}`);
  await new Promise(resolve => setTimeout(resolve, 600));
  chat('ctrl0001', 'a\u0000\u202e\nb', 'A\u0007');
  chat('bad', 'bad id');
  await new Promise(resolve => setTimeout(resolve, 300));
  const lines = b.inbox.filter(([type]) => type === 'c').map(([, , message]) => message);
  check('the WS server clamps chat to 200 characters, rate-limits bursts and strips control characters',
    lines.length === 2 && lines[0].text === 'y'.repeat(200) && lines[1].text === 'a b' && lines[1].name === 'A' &&
    !a.inbox.some(([type]) => type === 'c'));
  check('the WS server delivers chat to the current room only', !c.inbox.some(([type]) => type === 'c'));
  for (const { socket } of [a, b, c]) socket.close();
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

async function jetAndObserve(observer, pilot, suspend, check, transport) {
  // Hold the quantized pose still so a jet transition has to invalidate the send dedupe on its own.
  const position = await pilot.evaluate(() => {
    const { player } = window.__umdDebug;
    player.clearKeys();
    const update = player.update.bind(player);
    player.update = () => {};
    window.testJetStep = () => {
      const { x, y, z } = player.pos;
      const facing = player.facing;
      update(1 / 60);
      player.pos.set(x, y, z);
      player.facing = facing;
    };
    window.restoreJetStep = () => { player.update = update; };
    const { x, y, z } = player.pos;
    return [x, y - 1.7, z];
  });
  await waitFor(observer, pos => window.__mp.peers[0]?.position.every((value, i) => Math.abs(pos[i] - value) < 0.006), position);
  const initial = await observer.evaluate(() => window.__mp.peers[0]);
  const expectFlame = (jet) => waitFor(observer, ({ id, jet }) => {
    const peer = window.__mp.peers.find(peer => peer.id === id);
    const avatar = window.__umdDebug.scene.children.find(object =>
      object.name === 'Remote player' && object.userData.playerName === peer?.name);
    return peer?.jet === jet && avatar?.getObjectByName('Jet flame')?.visible === Boolean(jet);
  }, { id: initial.id, jet });
  async function setSpace(down) {
    if (down) await pilot.keyboard.down('Space');
    else await pilot.keyboard.up('Space');
    await pilot.evaluate(() => window.testJetStep());
  }
  try {
    await setSpace(true);
    await expectFlame(1);
    check(`${transport} transmits jet-on without a change in position and shows the remote flame`,
      await observer.evaluate(before => window.__mp.peers[0].position.every((value, i) => value === before[i]), initial.position));
    await setSpace(false);
    await expectFlame(0);
    check(`${transport} clears the remote flame on release`, true);

    await setSpace(true);
    await expectFlame(1);
    await observer.waitForTimeout(1250);
    check(`${transport} refreshes the jet flag while the pose is stationary`,
      await observer.evaluate(() => window.__mp.peers[0].jet === 1));
    const resume = suspend(initial.id);
    try {
      const mutedAt = performance.now();
      await expectFlame(0);
      check(`${transport} expires the jet flag and flame while the silent peer stays online`,
        performance.now() - mutedAt < 1750 && await observer.evaluate(() => window.__mp.count === 2));
      await setSpace(false);
    } finally { resume(); }
  } finally {
    await pilot.keyboard.up('Space');
    await pilot.evaluate(() => {
      window.restoreJetStep();
      delete window.restoreJetStep;
      delete window.testJetStep;
    });
  }
}

async function testComposite(check) {
  const vite = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    const { compositeTransport } = await vite.ssrLoadModule('/src/net/composite.ts');
    const { readState } = await vite.ssrLoadModule('/src/net/transport.ts');
    const pose = [0, 0, 0, 0, 'Test Terp'];
    check('pose validation accepts five components or a sixth binary jet flag',
      readState(pose)?.[5] === 0 && readState([...pose, 0])?.[5] === 0 && readState([...pose, 1])?.[5] === 1 &&
      [undefined, null, true, '1', 2, -1].every(jet => readState([...pose, jet]) === undefined) &&
      readState(pose.slice(1)) === undefined && readState([...pose, 1, 0]) === undefined);
    const fakeTransport = () => ({
      join() {}, close() {}, sent: [],
      onPeer(listener) { this.emit = listener; },
      onChat(listener) { this.chat = listener; },
      sendChat(text, msgId) { this.sent.push([text, msgId]); },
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
    const chats = [];
    composite.onChat(event => chats.push(event));
    const sender = randomUUID();
    const line = { id: sender, msgId: 'abcd1234', name: 'Test Terp', text: 'hi', at: Date.now() };
    rtc.chat(line);
    relay.chat({ ...line });
    rtc.chat({ ...line });
    relay.chat({ ...line, msgId: 'abcd1235' });
    relay.chat({ ...line, id: randomUUID() });
    check('a chat line arriving over RTC and the relay is shown once per sender and message id',
      chats.length === 3 && chats[0].msgId === 'abcd1234' && chats[1].msgId === 'abcd1235');
    composite.sendChat('both');
    check('the composite sends one chat line to both paths with a shared message id',
      rtc.sent.length === 1 && relay.sent.length === 1 && rtc.sent[0][0] === 'both' &&
      /^[0-9a-z]{4,16}$/.test(rtc.sent[0][1]) && rtc.sent[0][1] === relay.sent[0][1]);
    const { readChat, cleanChat } = await vite.ssrLoadModule('/src/chat/rules.ts');
    check('receivers drop over-long, malformed or nameless chat messages',
      !readChat({ t: 'chat', id: 'abcd1234', text: 'z'.repeat(201), name: 'A' }) &&
      !readChat({ t: 'chat', id: '<b>', text: 'hi', name: 'A' }) &&
      !readChat({ t: 'pose', id: 'abcd1234', text: 'hi', name: 'A' }) &&
      !readChat(['chat', 'abcd1234', 'hi']) && !readChat({ t: 'chat', id: 'abcd1234', text: ' ', name: 'A' }) &&
      !readChat({ t: 'chat', id: 'abcd1234', text: 'hi', name: '\u0000' }) &&
      readChat({ t: 'chat', id: 'abcd1234', text: 'hi\nthere', name: 'A' })?.text === 'hi there' &&
      cleanChat('\u{1F600}'.repeat(150)).length === 200);
    composite.close();
  } finally {
    await vite.close();
  }
}

try {
  await testApp(async ({ newClient, load, check }) => {
    const a = await newClient('A');
    const b = await newClient('B');
    let pilotSocket;
    relay.on('connection', (socket, request) => {
      if (request.url === '/?pilot=1') pilotSocket = socket;
    });
    await load(a, { room, mp, q: 'low' });
    await load(b, { room, mp: mp + '/?pilot=1', q: 'low', pos: '0,5,90d' });
    await Promise.all([a, b].map(page => waitFor(page, () => window.__mp?.transport === 'ws')));
    await Promise.all([waitForNamedAvatar(a, b), waitForNamedAvatar(b, a)]);
    check('both WS clients show 2 online and the other player’s named avatar', true);

    await walkAndObserve(a, b);
    check('walking updates the remote pose and advances the shared student gait', true);
    await jetAndObserve(a, b, () => {
      pilotSocket.pause();
      return () => pilotSocket.resume();
    }, check, 'WS');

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
    await testChatRules(check, a, [b], 'WS chat');
    check('WS chat never reaches a different room', await otherRoom.evaluate(() =>
      window.__mp.chat === 0 && window.__umdDebug.chat.log.length === 0));
    await testDesktopChat(check, a, b, 'WS');
    await testServerChat(check);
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
    await jetAndObserve(relayA, relayB, id => {
      mock.mutedPoses.add(id);
      return () => mock.mutedPoses.delete(id);
    }, check, 'Nostr relay');

    const isolated = await newClient('isolated Nostr room');
    await load(isolated, { ...options, room: relayRoom + '-isolated' });
    await waitFor(isolated, () => window.__mp?.relayOpenCount === 1);
    await testChatRules(check, relayA, [relayB], 'relay chat');
    await testDesktopChat(check, relayA, relayB, 'relay');
    check('relay chat uses its own event kind and topic tag, separate from poses',
      mock.tagged.filter(event => event.chat).every(event => event.kind === 24318 && event.tag === `umd-campus-sim/chat/${relayRoom}`) &&
      mock.tagged.filter(event => !event.chat).every(event => event.kind === 24317 && event.tag.startsWith('umd-campus-sim/pose/')) &&
      mock.tagged.some(event => event.chat));
    await isolated.evaluate(() => window.__umd.sampleFps(2200));
    check('relay chat never reaches a different room', await isolated.evaluate(() =>
      window.__mp.chat === 0 && window.__umdDebug.chat.log.length === 0));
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
    await pause(relayA, 750);
    await production.evaluate(() => window.__umdDebug.chat.send('composite hello'));
    await waitForChat(relayA, 'composite hello');
    await relayA.evaluate(() => window.__umdDebug.chat.send('relay reply'));
    await waitForChat(production, 'relay reply');
    await pause(production, 500);
    check('chat crosses between the default composite and a relay-only client exactly once each way',
      (await chatState(relayA, 'composite hello')).entries === 1 && (await chatState(production, 'relay reply')).entries === 1);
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
    if (paired) await testDesktopChat(check, rtcA, rtcPeer, 'rtc');
    else console.log('  skipping rtc desktop chat; the optional public ICE pair did not connect');
    await rtcPeer.close();
    await rtcA.close();
  });
} finally {
  await Promise.all([relay, mock.server].map(server => {
    for (const client of server.clients) client.terminate();
    return new Promise(resolve => server.close(resolve));
  }));
}
