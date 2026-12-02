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
      } else if (type === 's' && members && Array.isArray(value) && (value.length === 5 || value.length === 6)) {
        const now = performance.now();
        if (now - last < 40) return;
        const [x, y, z, yaw, playerName, jet] = value;
        if (![x, y, z, yaw].every(n => typeof n === 'number' && Math.abs(n) <= 100_000)
          || typeof playerName !== 'string' || !playerName.trim() || playerName.length > 24
          || (value.length === 6 && jet !== 0 && jet !== 1)) return;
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
