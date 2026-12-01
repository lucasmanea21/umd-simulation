export type State = [x: number, y: number, z: number, yaw: number, name: string];

export type PeerEvent =
  | { type: 'join' | 'leave'; id: string }
  | { type: 'update'; id: string; state: State };

export interface Transport {
  join(room: string, name: string): void;
  send(state: State): void;
  onPeer(listener: (event: PeerEvent) => void): void;
  close(): void;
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
