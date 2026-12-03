import type { FunEvent } from '../fun/rules';

/** `look` (optional 7th element): bits 0-3 jacket colour index (0 = default, 1..12), bit 4 = snowball-tag "it". */
export type State = [x: number, y: number, z: number, yaw: number, name: string, jet?: 0 | 1, look?: number];
export type PoseSource = 'rtc' | 'relay';

export type PeerEvent =
  | { type: 'join' | 'leave'; id: string }
  | { type: 'update'; id: string; state: State; via?: PoseSource };

export const TIMEOUT = 15_000;
export const JET_TIMEOUT = 1000;
export const JET_HEARTBEAT = 500;

/** A chat line from another session. `id` is the sender session id, `msgId` the sender's message id. */
export type ChatEvent = { id: string; msgId: string; name: string; text: string; at: number };
/** A validated fun-pack event (emote, snowball throw, hit) from session `id`. */
export type GameEvent = { id: string; event: FunEvent };

export interface Transport {
  join(room: string, name: string): void;
  send(state: State): void;
  onPeer(listener: (event: PeerEvent) => void): void;
  close(): void;
  tick?(now: number): void;
  /** Deliver a cleaned chat line to the current room (never echoed back to this session). */
  sendChat(text: string, msgId?: string): void;
  onChat(listener: (event: ChatEvent) => void): void;
  /** Deliver a discrete event to the current room (never echoed back; no history). */
  sendEvent(event: FunEvent): void;
  onEvent(listener: (event: GameEvent) => void): void;
  /** This session's id as other peers see it (undefined until known, e.g. before the WS welcome). */
  self(): string | undefined;
}

export function isSessionId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
}

export const cleanName = (name: string) => name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 24);

export function readState(value: unknown): State | undefined {
  if (!Array.isArray(value) || value.length < 5 || value.length > 7) return;
  const [x, y, z, yaw, name, jet = 0, look = 0] = value;
  if (![x, y, z, yaw].every(n => typeof n === 'number' && Math.abs(n) <= 100_000)
    || typeof name !== 'string' || name.length > 24
    || (value.length >= 6 && value[5] !== 0 && value[5] !== 1)
    || (value.length === 7 && !(Number.isInteger(look) && look >= 0 && look <= 31))) return;
  const cleaned = cleanName(name);
  if (cleaned) return [x, y, z, yaw, cleaned, jet, look];
}

/** Wire form of a pose: the 7th `look` element is only sent when non-zero, so older 5/6-element readers keep working. */
export function wireState([x, y, z, yaw, name, jet = 0, look = 0]: State): State {
  return look ? [x, y, z, yaw, name, jet, look] : [x, y, z, yaw, name, jet];
}
