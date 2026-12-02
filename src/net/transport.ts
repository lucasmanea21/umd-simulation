export type State = [x: number, y: number, z: number, yaw: number, name: string];
export type PoseSource = 'rtc' | 'relay';

export type PeerEvent =
  | { type: 'join' | 'leave'; id: string }
  | { type: 'update'; id: string; state: State; via?: PoseSource };

export const TIMEOUT = 15_000;

/** A chat line from another session. `id` is the sender session id, `msgId` the sender's message id. */
export type ChatEvent = { id: string; msgId: string; name: string; text: string; at: number };

export interface Transport {
  join(room: string, name: string): void;
  send(state: State): void;
  onPeer(listener: (event: PeerEvent) => void): void;
  close(): void;
  tick?(now: number): void;
  /** Deliver a cleaned chat line to the current room (never echoed back to this session). */
  sendChat(text: string, msgId?: string): void;
  onChat(listener: (event: ChatEvent) => void): void;
}

export function isSessionId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
}

export const cleanName = (name: string) => name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 24);

export function readState(value: unknown): State | undefined {
  if (!Array.isArray(value) || value.length !== 5) return;
  const [x, y, z, yaw, name] = value;
  if (![x, y, z, yaw].every(n => typeof n === 'number' && Math.abs(n) <= 100_000)
    || typeof name !== 'string' || name.length > 24) return;
  const cleaned = cleanName(name);
  if (cleaned) return [x, y, z, yaw, cleaned];
}
