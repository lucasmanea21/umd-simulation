import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';

export function startRelay({ host = '127.0.0.1', port = 8787 } = {}) {
  const server = new WebSocketServer({ host, port, maxPayload: 512 });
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
