// Multiplayer fun pack: emotes (1-4), snowballs (F), snowball tag and jacket colours (C).
// Works solo; `attach()` connects the network (see ARCHITECTURE.md "Multiplayer fun pack").
import * as THREE from 'three';
import { EYE, type Player } from '../player';
import type { Heightfield } from '../heightfield';
import type { CollisionGrid } from '../buildings';
import { newMsgId } from '../chat/rules';
import { EmoteView } from './emote';
import { BALL_RADIUS, Snowballs, SNOW_COOLDOWN, SNOW_SPEED, type Ball } from './snow';
import {
  COLOURS, EMOTES, EMOTE_EMOJI, PALETTE, lookColour, lookIt, packLook, receiverLimits, senderLimits,
  type FunEvent, type Limits,
} from './rules';
import { installFunControls } from './controls';

const COLOUR_KEY = 'umd.colour';
/** Tag timings (ms). */
export const TAG = { immunity: 3000, election: 5000, duplicate: 3000, handoff: 3000 } as const;
const HIT_RADIUS = 0.4 + BALL_RADIUS;

/** What the network layer exposes about one remote session. */
export interface FunPeer {
  id: string;
  name: string;
  look: number;
  /** Rendered avatar (when within the nearest-avatar budget). */
  avatar?: { root: THREE.Object3D; emote: EmoteView };
}

export interface FunNet {
  send(event: FunEvent): void;
  self(): string | undefined;
  /** Active (not departed) peers that have sent at least one pose. */
  peers(): FunPeer[];
}

const direction = new THREE.Vector3();
const toBall = new THREE.Vector3();

/** True when the point is within `radius` of the vertical body segment standing on `feet`. */
function touchesBody(point: THREE.Vector3, x: number, feet: number, z: number, radius = HIT_RADIUS) {
  const y = THREE.MathUtils.clamp(point.y, feet + 0.3, feet + 1.5);
  toBall.set(point.x - x, point.y - y, point.z - z);
  return toBall.lengthSq() <= radius * radius;
}

export function installFun(scene: THREE.Scene, player: Player, camera: THREE.Camera, hf: Heightfield, coll: CollisionGrid, debugFly: boolean) {
  const snow = new Snowballs(hf, coll);
  scene.add(snow.mesh, snow.poofMesh);
  const self = new EmoteView(player.avatar, player.avatarRoot, 2.3);
  let colour = 0;
  try { colour = Math.min(COLOURS, Math.max(0, Number(localStorage.getItem(COLOUR_KEY)) | 0)); } catch { /* storage disabled */ }
  player.avatar.setJacket(PALETTE[colour]);

  let net: FunNet | undefined;
  let it = false;
  let itSince = 0;
  let lostItAt = -Infinity;
  let noItSince = performance.now();
  let handoff: { victim: string; until: number } | undefined;
  let lastThrow = -Infinity;
  const sent = senderLimits();
  const floods = new Map<string, Limits>();
  const itSeen = new Map<string, number>();
  const ballIt = new WeakMap<Ball, boolean>();
  const stats = { received: { emote: 0, snow: 0, hit: 0 }, dropped: 0, hits: 0, acks: 0, sent: { emote: 0, snow: 0, hit: 0 } };

  function send(event: FunEvent) {
    if (!net || !sent[event.t].allow(performance.now())) return false;
    net.send(event);
    stats.sent[event.t]++;
    return true;
  }

  function setIt(value: boolean, now = performance.now()) {
    if (it === value) return;
    it = value;
    if (value) itSince = now;
    else lostItAt = now;
    self.setIt(value);
  }

  function emote(index: number) {
    if (player.blocked || index < 0 || index >= EMOTES.length) return false;
    const now = performance.now();
    if (net && !sent.emote.allow(now)) return false;
    self.play(index, now);
    if (net) {
      net.send({ t: 'emote', id: newMsgId(), e: index });
      stats.sent.emote++;
    }
    return true;
  }

  function cycleColour() {
    colour = (colour + 1) % (COLOURS + 1);
    player.avatar.setJacket(PALETTE[colour]);
    try { localStorage.setItem(COLOUR_KEY, String(colour)); } catch { /* storage disabled */ }
    controls.setColour(PALETTE[colour]);
    return colour;
  }

  const quantize = (value: number) => Math.round(value * 100) / 100;
  /** `aim` (debug/tests) replaces the camera direction before the upward bias. */
  function throwBall(aim?: [number, number, number]) {
    const now = performance.now();
    if (player.blocked || now - lastThrow < SNOW_COOLDOWN) return false;
    if (net && !sent.snow.allow(now)) return false;
    lastThrow = now;
    if (aim) direction.fromArray(aim).normalize();
    else camera.getWorldDirection(direction);
    direction.y = THREE.MathUtils.clamp(direction.y, -0.6, 0.9) + 0.18; // slight upward bias
    direction.normalize();
    const flat = Math.hypot(direction.x, direction.z) || 1;
    if (player.cameraMode === 'tp') player.facing = Math.atan2(-direction.x, -direction.z);
    const feet = player.pos.y - EYE;
    const o: [number, number, number] = [
      quantize(player.pos.x + direction.x / flat * 0.5), quantize(feet + 1.55), quantize(player.pos.z + direction.z / flat * 0.5),
    ];
    const v: [number, number, number] = [quantize(direction.x * SNOW_SPEED), quantize(direction.y * SNOW_SPEED), quantize(direction.z * SNOW_SPEED)];
    const id = newMsgId();
    snow.spawn(id, '', o, v);
    self.throwArm(now);
    if (net) {
      net.send({ t: 'snow', id, o, v });
      stats.sent.snow++;
    }
    return true;
  }

  const controls = installFunControls({ emote, throwBall: () => throwBall(), cycleColour }, PALETTE[colour]);

  addEventListener('keydown', event => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || player.blocked) return;
    const target = event.target as HTMLElement | null;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target?.isContentEditable) return;
    const digit = /^(?:Digit|Numpad)([1-4])$/.exec(event.code);
    if (digit) emote(Number(digit[1]) - 1);
    // With the ?fly=1 debug shortcut, F stays fly/noclip and G throws.
    else if (event.code === (debugFly ? 'KeyG' : 'KeyF')) throwBall();
    else if (event.code === 'KeyC' && !player.fly) cycleColour();
  });

  /** One remote event, already validated by the transport. Returns false when dropped. */
  function receive(id: string, event: FunEvent) {
    const now = performance.now();
    const peer = net?.peers().find(p => p.id === id);
    if (!peer) { stats.dropped++; return false; } // unknown or departed session
    let limits = floods.get(id);
    if (!limits) {
      if (floods.size > 256) floods.delete(floods.keys().next().value!);
      floods.set(id, limits = receiverLimits());
    }
    if (!limits[event.t].allow(now)) { stats.dropped++; return false; }
    stats.received[event.t]++;
    if (event.t === 'emote') {
      peer.avatar?.emote.play(event.e, now);
    } else if (event.t === 'snow') {
      const ball = snow.spawn(event.id, id, event.o, event.v);
      ballIt.set(ball, lookIt(peer.look));
      peer.avatar?.emote.throwArm(now);
    } else if (event.by === net?.self()) {
      // Hit ack: our ball hit `id`. If we are "it", hand over once the victim shows the flag.
      stats.acks++;
      if (it) handoff = { victim: id, until: now + TAG.handoff };
    }
    return true;
  }

  function hitSelf(ball: Ball, now: number) {
    stats.hits++;
    player.knock(ball.vel.x, ball.vel.z);
    const thrower = net?.peers().find(p => p.id === ball.owner);
    send({ t: 'hit', id: newMsgId(), by: ball.owner });
    // Tag: a ball thrown by the current "it" passes it on, except straight back within the immunity window.
    if (thrower && (ballIt.get(ball) || lookIt(thrower.look)) && !it && now - lostItAt >= TAG.immunity) setIt(true, now);
  }

  function updateTag(now: number, peers: FunPeer[]) {
    const me = net?.self();
    for (const id of itSeen.keys()) if (!peers.some(p => p.id === id && lookIt(p.look))) itSeen.delete(id);
    for (const peer of peers) if (lookIt(peer.look) && !itSeen.has(peer.id)) itSeen.set(peer.id, now);
    if (!net || !me || !peers.length) { // solo: no game
      setIt(false, now);
      noItSince = now;
      handoff = undefined;
      return;
    }
    if (handoff) {
      const victim = peers.find(p => p.id === handoff!.victim);
      if (it && victim && lookIt(victim.look)) { setIt(false, now); handoff = undefined; }
      else if (now > handoff.until || !it) handoff = undefined;
    }
    if (it || itSeen.size) noItSince = now;
    else {
      // Election: the lowest session id takes "it" after 5 s; the next lowest after 10 s if the first
      // never does (e.g. an older client), and so on.
      const rank = peers.filter(p => p.id < me).length;
      if (now - noItSince >= TAG.election * (rank + 1)) setIt(true, now);
    }
    // Duplicates: two settled "it"s (both >= 3 s) resolve to the lowest session id.
    if (it && now - itSince >= TAG.duplicate) {
      for (const [id, since] of itSeen) {
        if (id < me && now - since >= TAG.duplicate) { setIt(false, now); break; }
      }
    }
  }

  function update(now: number, dt: number) {
    const peers = net?.peers() ?? [];
    updateTag(now, peers);
    const feet = player.pos.y - EYE;
    snow.update(dt, ball => {
      if (ball.owner && touchesBody(ball.pos, player.pos.x, feet, player.pos.z)) {
        hitSelf(ball, now);
        return true;
      }
      for (const peer of peers) {
        const root = peer.avatar?.root;
        if (root && peer.id !== ball.owner && touchesBody(ball.pos, root.position.x, root.position.y, root.position.z)) return true;
      }
      return false;
    });
    self.update(now, player.moving);
    player.avatar.mesh.rotation.z = player.stumbling ? 0.12 * Math.sin(now / 45) : 0;
    let line = '';
    if (net && peers.length) {
      const itPeer = peers.find(p => lookIt(p.look));
      line = it ? '❄ You’re IT — hit someone!' : itPeer ? `❄ ${itPeer.name} is IT` : '';
    }
    controls.setTagLine(line);
  }

  return {
    attach(next: FunNet) { net = next; },
    receive,
    /** Remote session gone: drop its balls and limiter. */
    peerGone(id: string) {
      snow.dropOwner(id);
      floods.delete(id);
      itSeen.delete(id);
    },
    look: () => packLook(colour, it),
    update,
    debug: {
      emote, throwBall, cycleColour, snow, stats, receive,
      get colour() { return colour; },
      get look() { return packLook(colour, it); },
      get it() { return it; },
      setIt: (value: boolean) => setIt(value),
      get emoteIndex() { return self.emote; },
      get line() { return controls.line(); },
      get knocked() { return player.stumbling; },
      lookColour, lookIt, emoji: EMOTE_EMOJI,
    },
  };
}

export type Fun = ReturnType<typeof installFun>;
