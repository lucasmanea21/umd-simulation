import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';

const CHAT_MAX = 200;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]+/g;
const clean = (text, max) => {
  let value = text.replace(CONTROL, ' ').replace(/\s{2,}/g, ' ').trim();
  if (value.length > max) value = value.slice(0, max).replace(/[\ud800-\udbff]$/, '').trimEnd();
  return value;
};

/** Chat flood limit per connection (a little looser than the client's 700 ms / 8 per 10 s for jitter). */
function chatAllowed(times, now) {
  while (times.length && now - times[0] >= 10_000) times.shift();
  if (times.length >= 10 || now - (times.at(-1) ?? -Infinity) < 500) return false;
  times.push(now);
  return true;
}

// Fun-pack events (mirrors src/fun/rules.ts): emote / snowball throw / hit. Room-only, no echo, no history.
const MSG_ID = /^[0-9a-z]{4,16}$/;
const SESSION = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const finite = (n, max) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= max;
const vector = (v, max) => Array.isArray(v) && v.length === 3 && v.every(n => finite(n, max));
const keys = (value, expected) => {
  const own = Object.keys(value);
  return own.length === expected.length && own.every(key => expected.includes(key));
};
export function readEvent(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const { t, id } = value;
  if (typeof id !== 'string' || !MSG_ID.test(id)) return;
  if (t === 'emote' && keys(value, ['t', 'id', 'e']) && Number.isInteger(value.e) && value.e >= 0 && value.e <= 3) {
    return { t, id, e: value.e };
  }
  if (t === 'snow' && keys(value, ['t', 'id', 'o', 'v']) && vector(value.o, 100_000) && vector(value.v, 40)) {
    return { t, id, o: [...value.o], v: [...value.v] };
  }
  if (t === 'hit' && keys(value, ['t', 'id', 'by']) && typeof value.by === 'string' && SESSION.test(value.by)) {
    return { t, id, by: value.by };
  }
}
/** Per-connection event limits (a little looser than the clients' receiver limits). */
const EVENT_LIMITS = { emote: [3, 1500], snow: [3, 1000], hit: [6, 1000] };
function eventAllowed(times, type, now) {
  const [max, window] = EVENT_LIMITS[type];
  const list = times[type];
  while (list.length && now - list[0] >= window) list.shift();
  if (list.length >= max) return false;
  list.push(now);
  return true;
}

export function startRelay({ host = '127.0.0.1', port = 8787 } = {}) {
  const server = new WebSocketServer({ host, port, maxPayload: 2048 });
  const rooms = new Map();

  function send(client, message) {
    if (client.readyState === WebSocket.OPEN && client.bufferedAmount < 16_384) {
      client.send(JSON.stringify(message));
    }
  }

  server.on('connection', socket => {
    const id = randomUUID();
    let members, room, profile;
    let last = -Infinity;
    const chatTimes = [];
    const eventTimes = { emote: [], snow: [], hit: [] };
    socket.on('error', () => socket.terminate());
    socket.on('close', () => {
      if (!members) return;
      members.delete(socket);
      for (const peer of members.keys()) send(peer, ['l', id]);
      if (!members.size) rooms.delete(room);
    });
    socket.on('message', (data, binary) => {
      if (binary) return;
      let message;
      try { message = JSON.parse(data.toString()); } catch { return; }
      if (!Array.isArray(message)) return;
      const [type, value, name] = message;

      if (type === 'j' && !members && typeof value === 'string' && value.length > 0
        && value.length <= 64 && typeof name === 'string' && name.length <= 24) {
        room = value;
        const existing = rooms.get(room) ?? new Map();
        if (existing.size >= 100) { socket.close(1013, 'Room full'); return; }
        members = existing;
        rooms.set(room, members);
        for (const [peer, info] of members) {
          send(socket, ['j', info.id]);
          if (info.state) send(socket, ['s', info.id, info.state]);
          send(peer, ['j', id]);
        }
        profile = { id, state: null };
        members.set(socket, profile);
        send(socket, ['i', id]); // tell the client its own id (hit acks, tag election)
      } else if (type === 's' && members && Array.isArray(value) && value.length >= 5 && value.length <= 7) {
        const now = performance.now();
        if (now - last < 40) return;
        const [x, y, z, yaw, playerName, jet, look] = value;
        if (![x, y, z, yaw].every(n => typeof n === 'number' && Math.abs(n) <= 100_000)
          || typeof playerName !== 'string' || !playerName.trim() || playerName.length > 24
          || (value.length >= 6 && jet !== 0 && jet !== 1)
          || (value.length === 7 && !(Number.isInteger(look) && look >= 0 && look <= 31))) return;
        last = now;
        profile.state = value;
        for (const peer of members.keys()) if (peer !== socket) send(peer, ['s', id, value]);
      } else if (type === 'c' && members && value && typeof value === 'object' && !Array.isArray(value)) {
        // Chat: room-only broadcast, never echoed to the sender, no history kept.
        const { t, id: msgId, text, name: sender } = value;
        if (t !== 'chat' || typeof msgId !== 'string' || !/^[0-9a-z]{4,16}$/.test(msgId)
          || typeof text !== 'string' || text.length > 4 * CHAT_MAX
          || typeof sender !== 'string' || sender.length > 64) return;
        const body = clean(text, CHAT_MAX);
        const from = clean(sender, 24);
        if (!body || !from || !chatAllowed(chatTimes, performance.now())) return;
        const chat = { t: 'chat', id: msgId, text: body, name: from };
        for (const peer of members.keys()) if (peer !== socket) send(peer, ['c', id, chat]);
      } else if (type === 'e' && members && message.length === 2 && data.length <= 320) {
        const event = readEvent(value);
        if (!event || !eventAllowed(eventTimes, event.t, performance.now())) return;
        for (const peer of members.keys()) if (peer !== socket) send(peer, ['e', id, event]);
      }
    });
    socket.alive = true;
    socket.on('pong', () => { socket.alive = true; });
  });
  const ping = setInterval(() => {
    for (const client of server.clients) {
      if (!client.alive) { client.terminate(); continue; }
      client.alive = false;
      client.ping();
    }
  }, 15_000);
  ping.unref();
  server.on('close', () => clearInterval(ping));
  return server;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const relay = startRelay({ host: process.env.MP_HOST, port: Number(process.env.MP_PORT ?? 8787) });
  relay.on('listening', () => {
    const { address, port } = relay.address();
    console.log(`Multiplayer relay on ws://${address}:${port}`);
  });
  relay.on('error', error => { console.error(error.message); process.exitCode = 1; });
}
