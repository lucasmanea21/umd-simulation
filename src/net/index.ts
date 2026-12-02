import type * as THREE from 'three';
import type { Player } from '../player';
import { Avatar, sample, type Sample } from './avatars';
import { makePresence } from './hud';
import type { State, Transport } from './transport';

const SEND_INTERVAL = 80;
const HEARTBEAT = 1500;
const TIMEOUT = 15_000;
const FADE = 350;
const BUFFER = 125;
const MAX_AVATARS = 50;
const quantize = (value: number, scale: number) => Math.round(value * scale) / scale;

interface Peer {
  name: string;
  samples: Sample[];
  lastSeen: number;
  left?: number;
  avatar?: Avatar;
}

declare global {
  interface Window {
    __mp?: {
      transport: 'ws' | 'rtc' | 'solo';
      count: number;
      name: string;
      peers: { id: string; name: string; position: number[] | null; avatar: boolean; walkPhase: number }[];
    };
  }
}

export function initNet(params: URLSearchParams, scene: THREE.Scene, player: Player) {
  const hud = makePresence(player);
  const peers = new Map<string, Peer>();
  const room = params.get('room')?.trim().slice(0, 64) || 'main';
  let transport: Transport | undefined;
  let mode: 'ws' | 'rtc' | 'solo' = 'solo';
  let closed = false;
  let lastCheck = -Infinity;
  let lastSend = -Infinity;
  let previous: State | undefined;

  const active = () => [...peers.entries()].filter(([, peer]) => peer.left === undefined);
  Object.defineProperty(window, '__mp', {
    configurable: true,
    get: () => ({
      transport: mode,
      count: active().length + 1,
      name: hud.name(),
      peers: active().map(([id, peer]) => ({
        id, name: peer.name,
        position: peer.samples.at(-1)?.pos.toArray() ?? null,
        avatar: !!peer.avatar,
        walkPhase: peer.avatar?.student.phase ?? 0,
      })),
    }),
  });
  hud.count(1);

  async function connect() {
    if (!window.Worker) return;
    const override = params.get('mp') || import.meta.env.VITE_MP_WS_URL;
    let next: Transport;
    let kind: 'ws' | 'rtc';
    if (override) {
      const url = new URL(override);
      if (!['ws:', 'wss:'].includes(url.protocol)) return;
      if (location.protocol === 'https:' && url.protocol === 'ws:' &&
          !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return;
      next = (await import('./ws')).wsTransport(url);
      kind = 'ws';
    } else {
      if (!window.RTCPeerConnection || !globalThis.crypto?.subtle || !('withResolvers' in Promise)) return;
      next = (await import('./rtc')).rtcTransport();
      kind = 'rtc';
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
      const peer: Peer = existing ?? { name: '', samples: [], lastSeen: now };
      if (peer.left !== undefined) peer.samples = [];
      peer.left = undefined;
      peer.lastSeen = now;
      if (event.type === 'update') {
        peer.name = event.state[4];
        peer.samples.push(sample(event.state, now));
        if (peer.samples.length > 8) peer.samples.shift();
      }
      peers.set(event.id, peer);
    });
    try { next.join(room, hud.name()); } catch { next.close(); return; }
    transport = next;
    mode = kind;
  }

  void connect().catch(() => {});
  addEventListener('pagehide', event => {
    if (event.persisted) return;
    closed = true;
    transport?.close();
  });

  return (now: number) => {
    if (transport && now - lastCheck >= SEND_INTERVAL) {
      lastCheck = now;
      const { x, y, z } = player.pos;
      const yaw = Math.atan2(Math.sin(player.facing), Math.cos(player.facing));
      const state: State = [quantize(x, 100), quantize(y, 100), quantize(z, 100), quantize(yaw, 1000), hud.name()];
      if (now - lastSend >= HEARTBEAT || state.some((value, i) => value !== previous?.[i])) {
        transport.send(state);
        lastSend = now;
        previous = state;
      }
    }

    let count = 1;
    const candidates: { peer: Peer; distance: number }[] = [];
    for (const [id, peer] of peers) {
      if (now - peer.lastSeen > TIMEOUT) peer.left ??= now;
      if (peer.left === undefined) count++;
      else if (now - peer.left >= FADE) {
        peer.avatar?.dispose();
        peers.delete(id);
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
    for (const { peer } of candidates.slice(0, MAX_AVATARS)) {
      if (!peer.avatar) {
        if (peer.left !== undefined) continue;
        peer.avatar = new Avatar();
        scene.add(peer.avatar.root);
      }
      peer.avatar.update(peer.name, peer.samples, now - BUFFER, peer.left === undefined ? 1 : 1 - (now - peer.left) / FADE);
    }
  };
}
