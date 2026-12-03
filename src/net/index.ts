import type * as THREE from 'three';
import type { Player } from '../player';
import type { Chat } from '../chat';
import type { Fun, FunPeer } from '../fun';
import { Avatar, sample, type Sample } from './avatars';
import { makePresence } from './hud';
import { trackMultiplayerJoin } from '../analytics';
import { JET_HEARTBEAT, JET_TIMEOUT, TIMEOUT, type PoseSource, type State, type Transport } from './transport';

const SEND_INTERVAL = 80;
const HEARTBEAT = 1500;
const FADE = 350;
const MIN_BUFFER = 125;
const MAX_BUFFER = 500;
const MAX_AVATARS = 50;
const quantize = (value: number, scale: number) => Math.round(value * scale) / scale;

interface Peer {
  name: string;
  /** Latest pose `look` (colour + it flag). */
  look: number;
  samples: Sample[];
  gaps: number[];
  buffer: number;
  via?: PoseSource;
  lastSeen: number;
  left?: number;
  avatar?: Avatar;
}

function peerJet(peer: Peer, now: number): 0 | 1 {
  const pose = peer.samples.at(-1);
  return peer.left === undefined && pose?.jet === 1 && now - pose.at < JET_TIMEOUT ? 1 : 0;
}

type Mode = 'ws' | 'rtc' | 'relay' | 'rtc+relay' | 'solo';
type RelayDiagnostics = { relayOpenCount: number; lastRelayError: string | null };

declare global {
  interface Window {
    __mp?: {
      transport: Mode;
      count: number;
      name: string;
      /** Chat lines received from other sessions (after dedupe and flood checks). */
      chat: number;
      peers: { id: string; name: string; position: number[] | null; avatar: boolean; walkPhase: number; via: PoseSource; jet: 0 | 1; look: number }[];
      /** This session's id as peers see it (undefined until known). */
      self?: string;
    } & RelayDiagnostics;
  }
}

export function initNet(params: URLSearchParams, scene: THREE.Scene, player: Player, chat?: Chat, fun?: Fun) {
  const hud = makePresence(player);
  const peers = new Map<string, Peer>();
  const room = params.get('room')?.trim().slice(0, 64) || 'main';
  let transport: Transport | undefined;
  let mode: Mode = 'solo';
  let relayDiagnostics: (() => RelayDiagnostics) | undefined;
  let closed = false;
  let lastCheck = -Infinity;
  let lastSend = -Infinity;
  let previous: State | undefined;
  let chatCount = 0;
  chat?.attach((text, msgId) => transport?.sendChat(text, msgId), () => hud.name());

  const active = () => [...peers.entries()].filter(([, peer]) => peer.left === undefined);
  fun?.attach({
    send: event => transport?.sendEvent(event),
    self: () => transport?.self(),
    peers: () => {
      const list: FunPeer[] = [];
      for (const [id, peer] of peers) {
        if (peer.left !== undefined || !peer.samples.length) continue;
        list.push({ id, name: peer.name, look: peer.look, avatar: peer.avatar });
      }
      return list;
    },
  });
  Object.defineProperty(window, '__mp', {
    configurable: true,
    get: () => ({
      transport: mode,
      ...(relayDiagnostics?.() ?? { relayOpenCount: 0, lastRelayError: null }),
      count: active().length + 1,
      chat: chatCount,
      name: hud.name(),
      self: transport?.self(),
      peers: active().map(([id, peer]) => ({
        id, name: peer.name,
        position: peer.samples.at(-1)?.pos.toArray() ?? null,
        avatar: !!peer.avatar,
        walkPhase: peer.avatar?.student.phase ?? 0,
        via: peer.via ?? 'relay',
        jet: peerJet(peer, performance.now()),
        look: peer.look,
      })),
    }),
  });
  hud.count(1);

  async function connect() {
    if (!window.Worker) return;
    const override = params.get('mp') || import.meta.env.VITE_MP_WS_URL;
    let next: Transport;
    let kind: Mode;
    if (override && override !== 'rtc' && override !== 'relay') {
      const url = new URL(override);
      if (!['ws:', 'wss:'].includes(url.protocol)) return;
      if (location.protocol === 'https:' && url.protocol === 'ws:' &&
          !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return;
      next = (await import('./ws')).wsTransport(url);
      kind = 'ws';
    } else {
      if (!globalThis.crypto?.subtle) return;
      const wantRtc = override !== 'relay' && window.RTCPeerConnection && 'withResolvers' in Promise;
      const [rtcModule, relayModule, { compositeTransport }] = await Promise.all([
        wantRtc ? import('./rtc').catch(() => undefined) : undefined,
        override !== 'rtc' ? import('./nostr-relay').catch(() => undefined) : undefined,
        import('./composite'),
      ]);
      if (closed || (!rtcModule && !relayModule)) return;
      const sid = crypto.randomUUID();
      const rtc = rtcModule?.rtcTransport(sid);
      const relay = relayModule?.nostrRelayTransport(sid, params.get('nostr'));
      relayDiagnostics = relay?.diagnostics;
      next = compositeTransport(rtc, relay);
      kind = rtc && relay ? 'rtc+relay' : rtc ? 'rtc' : 'relay';
    }
    if (closed) return;
    next.onPeer(event => {
      if (closed) return;
      const now = performance.now();
      const existing = peers.get(event.id);
      if (event.type === 'leave') {
        if (existing) existing.left ??= now;
        return;
      }
      const peer: Peer = existing ?? { name: '', look: 0, samples: [], gaps: [], buffer: MIN_BUFFER, lastSeen: now };
      if (peer.left !== undefined) {
        peer.samples = [];
        peer.gaps = [];
        peer.buffer = MIN_BUFFER;
      }
      peer.left = undefined;
      peer.lastSeen = now;
      if (event.type === 'update') {
        const gap = now - (peer.samples.at(-1)?.at ?? now);
        if (event.via !== peer.via || !peer.samples.length) {
          peer.gaps = [];
          peer.buffer = event.via === 'relay' ? 375 : MIN_BUFFER;
        } else if (gap >= 12 && gap <= MAX_BUFFER) {
          peer.gaps.push(gap);
          if (peer.gaps.length > 7) peer.gaps.shift();
          const sorted = [...peer.gaps].sort((a, b) => a - b);
          const median = (sorted[(sorted.length - 1) >> 1] + sorted[sorted.length >> 1]) / 2;
          peer.buffer = Math.max(MIN_BUFFER, Math.min(MAX_BUFFER, 1.5 * median));
        }
        peer.via = event.via;
        peer.name = event.state[4];
        peer.look = event.state[6] ?? 0;
        peer.samples.push(sample(event.state, now));
        if (peer.samples.length > 8) peer.samples.shift();
      }
      peers.set(event.id, peer);
    });
    next.onChat(event => {
      if (closed) return;
      const peer = peers.get(event.id);
      if (!chat?.receive(event.id, event.name || peer?.name || 'Terp', event.text)) return;
      chatCount++;
      if (peer?.left === undefined) peer?.avatar?.say(event.text, performance.now());
    });
    next.onEvent(({ id, event }) => {
      const peer = peers.get(id);
      if (closed || !peer || peer.left !== undefined) return; // unknown or departed session
      fun?.receive(id, event);
    });
    try { next.join(room, hud.name()); } catch { next.close(); return; }
    transport = next;
    mode = kind;
    trackMultiplayerJoin();
  }

  void connect().catch(() => {});
  addEventListener('pagehide', event => {
    if (event.persisted) return;
    closed = true;
    transport?.close();
  });

  return (now: number) => {
    transport?.tick?.(now);
    if (transport && now - lastCheck >= SEND_INTERVAL) {
      lastCheck = now;
      const { x, y, z } = player.pos;
      const yaw = Math.atan2(Math.sin(player.facing), Math.cos(player.facing));
      const jet = player.jet.jetting ? 1 : 0;
      const state: State = [quantize(x, 100), quantize(y, 100), quantize(z, 100), quantize(yaw, 1000), hud.name(), jet, fun?.look() ?? 0];
      if (now - lastSend >= (jet ? JET_HEARTBEAT : HEARTBEAT) || state.some((value, i) => value !== previous?.[i])) {
        transport.send(state);
        lastSend = now;
        previous = state;
      }
    }

    let count = 1;
    const candidates: { peer: Peer; distance: number }[] = [];
    for (const [id, peer] of peers) {
      if (mode === 'ws' && now - peer.lastSeen > TIMEOUT) peer.left ??= now;
      if (peer.left === undefined) count++;
      else if (now - peer.left >= FADE) {
        peer.avatar?.dispose();
        peers.delete(id);
        fun?.peerGone(id);
        continue;
      }
      const latest = peer.samples.at(-1);
      if (latest) candidates.push({ peer, distance: latest.pos.distanceToSquared(player.pos) });
    }
    hud.count(count);
    candidates.sort((a, b) => a.distance - b.distance);
    for (const { peer } of candidates.slice(MAX_AVATARS)) {
      peer.avatar?.dispose();
      peer.avatar = undefined;
    }
    for (const { peer, distance } of candidates.slice(0, MAX_AVATARS)) {
      if (!peer.avatar) {
        if (peer.left !== undefined) continue;
        peer.avatar = new Avatar();
        scene.add(peer.avatar.root);
      }
      const opacity = peer.left === undefined ? 1 : 1 - (now - peer.left) / FADE;
      peer.avatar.update(peer.name, peer.samples, now - peer.buffer, opacity, peerJet(peer, now) === 1, now, peer.look);
      peer.avatar.updateBubble(now, distance, opacity);
    }
  };
}
