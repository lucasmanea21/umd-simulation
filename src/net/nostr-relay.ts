import { etc, schnorr } from '@noble/secp256k1';
import { RelaySocket } from './socket';
import { isSessionId, JET_HEARTBEAT, JET_TIMEOUT, readState, type PeerEvent, type State, type Transport } from './transport';

const PUBLIC_RELAYS = [
  'wss://relay.ditto.pub',
  'wss://relay.snort.social',
  'wss://relay.primal.net',
  'wss://nos.lol',
  'wss://yabu.me',
  'wss://nostr.data.haus',
];
const KIND = 24317;
const SUBSCRIPTION = 'campus-poses';
const OPEN_LIMIT = 4;
const PUBLISH_LIMIT = 3;
const SEND_INTERVAL = 250;
const HEARTBEAT = 2_000;
const CONNECT_TIMEOUT = 5_000;
const EVENT_WINDOW = 30;
const BYE_REFRESH = 10_000;

interface NostrPayload {
  pubkey: string;
  created_at: number;
  kind: number;
  tags: string[][];
  content: string;
}

interface Link {
  url: string;
  socket?: RelaySocket;
  openedAt: number;
  retryAt: number;
  retryDelay: number;
  publishAt: number;
  publishDelay: number;
}

const encoder = new TextEncoder();
const nowSeconds = () => Math.floor(Date.now() / 1000);
const hex32 = /^[a-f0-9]{64}$/;
const hex64 = /^[a-f0-9]{128}$/;

function digest({ pubkey, created_at, kind, tags, content }: NostrPayload) {
  const bytes = encoder.encode(JSON.stringify([0, pubkey, created_at, kind, tags, content]));
  return crypto.subtle.digest('SHA-256', bytes).then(hash => new Uint8Array(hash));
}

function relayUrls(override: string | null) {
  if (override === null) return PUBLIC_RELAYS;
  try {
    const url = new URL(override);
    if (url.protocol === 'wss:' || (url.protocol === 'ws:' &&
        ['localhost', '127.0.0.1'].includes(url.hostname))) return [url.href];
  } catch { /* malformed override */ }
  return [];
}

export function nostrRelayTransport(sid: string, override: string | null) {
  const { secretKey, publicKey } = schnorr.keygen();
  const pubkey = etc.bytesToHex(publicKey);
  const links: Link[] = relayUrls(override).map(url => ({
    url, openedAt: 0, retryAt: 0, retryDelay: 0, publishAt: 0, publishDelay: 0,
  }));
  const seen = new Set<string>();
  const peers = new Map<string, { pubkey: string; createdAt: number; seenAt: number; left: boolean; seq?: number }>();
  let topic: string;
  let notify: (event: PeerEvent) => void = () => {};
  let timer: ReturnType<typeof setInterval> | undefined;
  let latest: State | undefined;
  let previous: State | undefined;
  let latestAt = -Infinity;
  let lastSend = -Infinity;
  let sequence = 0;
  let nextBye = -Infinity;
  let byeMessage: string | undefined;
  let cursor = 0;
  let signing = false;
  let closed = false;
  let lastError: string | null = links.length ? null : 'Invalid Nostr relay URL';

  async function signedMessage(content: string) {
    const event = { pubkey, created_at: nowSeconds(), kind: KIND, tags: [['x', topic]], content };
    const hash = await digest(event);
    const sig = await schnorr.signAsync(hash, secretKey);
    return JSON.stringify(['EVENT', { ...event, id: etc.bytesToHex(hash), sig: etc.bytesToHex(sig) }]);
  }

  async function receive(value: unknown) {
    if (!value || typeof value !== 'object') return;
    const { id, sig, pubkey, created_at, kind, tags, content } = value as Partial<NostrPayload> & { id?: unknown; sig?: unknown };
    const now = nowSeconds();
    if (typeof id !== 'string' || !hex32.test(id) || seen.has(id) ||
        typeof sig !== 'string' || !hex64.test(sig) || typeof pubkey !== 'string' || !hex32.test(pubkey) ||
        kind !== KIND || typeof created_at !== 'number' || !Number.isInteger(created_at) ||
        created_at < now - EVENT_WINDOW || created_at > now + EVENT_WINDOW ||
        !Array.isArray(tags) || tags.length !== 1 || !Array.isArray(tags[0]) ||
        tags[0].length !== 2 || tags[0][0] !== 'x' || tags[0][1] !== topic ||
        typeof content !== 'string' || content.length > 512) return;
    const payload = JSON.parse(content);
    if (!payload || payload.v !== 1 || !isSessionId(payload.sid) || payload.sid === sid) return;
    const left = payload.bye === 1 && !('s' in payload);
    const state = left ? undefined : readState(payload.s);
    if (!left && (!state || 'bye' in payload)) return;
    const seq = payload.seq;
    if (seq !== undefined && (!Number.isSafeInteger(seq) || seq < 1)) return;
    const hash = await digest({ pubkey, created_at, kind, tags, content });
    if (etc.bytesToHex(hash) !== id || !await schnorr.verifyAsync(etc.hexToBytes(sig), hash, etc.hexToBytes(pubkey))) return;
    if (closed || seen.has(id)) return;
    seen.add(id);
    if (seen.size > 2048) seen.delete(seen.values().next().value!);

    const peer = peers.get(payload.sid);
    if (peer && (peer.pubkey !== pubkey || peer.left || (!left &&
        (created_at < peer.createdAt || (peer.seq !== undefined && !(seq > peer.seq)))))) return;
    peers.set(payload.sid, { pubkey, createdAt: created_at, seenAt: now, left, seq });
    if (state) notify({ type: 'update', id: payload.sid, state });
    else notify({ type: 'leave', id: payload.sid });
  }

  function disconnect(link: Link, reason: string) {
    const socket = link.socket;
    link.socket = undefined;
    link.retryDelay = Math.min(60_000, Math.max(2_000, link.retryDelay * 2));
    link.retryAt = performance.now() + link.retryDelay;
    lastError = `${link.url} ${reason}`;
    socket?.close();
  }

  function backoff(link: Link, reason: string) {
    link.publishDelay = Math.min(120_000, Math.max(5_000, link.publishDelay * 2));
    link.publishAt = performance.now() + link.publishDelay;
    lastError = `${link.url} ${reason.slice(0, 160)}`;
  }

  function open(link: Link, now: number) {
    let socket: RelaySocket;
    try { socket = new RelaySocket(link.url); }
    catch { disconnect(link, 'connection failed'); return; }
    link.socket = socket;
    link.openedAt = now;
    socket.onopen = () => {
      socket.send(JSON.stringify(['REQ', SUBSCRIPTION, {
        kinds: [KIND], '#x': [topic], since: nowSeconds() - EVENT_WINDOW,
      }]));
    };
    socket.onclose = () => {
      if (link.socket === socket) disconnect(link, 'connection closed');
    };
    socket.onmessage = ({ data }) => {
      if (closed || link.socket !== socket || data.length > 4096) return;
      let frame: unknown;
      try { frame = JSON.parse(data); } catch { return; }
      if (!Array.isArray(frame)) return;
      const [type, arg, value, reason] = frame;
      if (type === 'EVENT' && arg === SUBSCRIPTION) void receive(value).catch(() => {});
      if (type === 'EOSE' && arg === SUBSCRIPTION) link.retryDelay = 0;
      if (type === 'CLOSED' && arg === SUBSCRIPTION) {
        disconnect(link, typeof value === 'string' ? value.slice(0, 160) : 'subscription closed');
      }
      if (type === 'OK') {
        if (value === false) backoff(link, typeof reason === 'string' ? reason : 'event rejected');
        if (value === true && performance.now() >= link.publishAt) link.publishDelay = 0;
      }
      if (type === 'NOTICE' && typeof arg === 'string' && /rate.limit|too many|throttl/i.test(arg)) backoff(link, arg);
    };
  }

  function nextSockets(now: number) {
    const sockets: RelaySocket[] = [];
    let nextCursor = cursor;
    for (let i = 0; i < links.length && sockets.length < PUBLISH_LIMIT; i++) {
      const link = links[(cursor + i) % links.length];
      if (link.socket?.readyState === 1 && now >= link.publishAt && link.socket.bufferedAmount < 4096) {
        if (!sockets.length) nextCursor = (cursor + i + 1) % links.length;
        sockets.push(link.socket);
      }
    }
    cursor = nextCursor;
    return sockets;
  }

  function tick() {
    const now = performance.now();
    for (const link of links) {
      if (link.socket?.readyState === 0 && now - link.openedAt >= CONNECT_TIMEOUT) {
        disconnect(link, 'connection timed out');
      }
    }
    let openCount = links.filter(link => link.socket).length;
    for (const link of links) {
      if (openCount >= OPEN_LIMIT) break;
      if (link.socket || now < link.retryAt) continue;
      open(link, now);
      if (link.socket) openCount++;
    }

    const seconds = nowSeconds();
    for (const [id, peer] of peers) {
      if (seconds - peer.seenAt > EVENT_WINDOW * 2) peers.delete(id);
    }
    if (now >= nextBye) {
      // Page teardown may end before Web Crypto can sign a new event.
      nextBye = now + BYE_REFRESH;
      void signedMessage(JSON.stringify({ v: 1, sid, bye: 1 })).then(message => {
        byeMessage = message;
      }).catch(() => {});
    }
    const state = latest;
    if (!state || signing) return;
    const jetting = state[5] === 1;
    if (jetting && now - latestAt >= JET_TIMEOUT) return;
    if (now - lastSend < (jetting ? JET_HEARTBEAT : HEARTBEAT) && !state.some((v, i) => v !== previous?.[i])) return;
    const sockets = nextSockets(now);
    if (!sockets.length) return;
    signing = true;
    lastSend = now;
    // The sequence distinguishes active jet heartbeats signed in the same Nostr second.
    void signedMessage(JSON.stringify({ v: 1, sid, s: state, seq: ++sequence })).then(message => {
      if (closed) return;
      for (const socket of sockets) socket.send(message);
      previous = state;
    }).catch(() => {}).finally(() => { signing = false; });
  }

  return {
    join(room) {
      topic = `umd-campus-sim/pose/${room}`;
      tick();
      if (links.length) timer = setInterval(tick, SEND_INTERVAL);
    },
    send(state) { latest = state; latestAt = performance.now(); },
    onPeer(listener) { notify = listener; },
    close() {
      closed = true;
      clearInterval(timer);
      if (byeMessage) {
        for (const socket of nextSockets(performance.now())) socket.send(byeMessage);
      }
      for (const link of links) {
        const socket = link.socket;
        link.socket = undefined;
        socket?.close();
      }
    },
    diagnostics() {
      return {
        relayOpenCount: links.filter(link => link.socket?.readyState === 1).length,
        lastRelayError: lastError,
      };
    },
  } satisfies Transport & { diagnostics(): { relayOpenCount: number; lastRelayError: string | null } };
}
