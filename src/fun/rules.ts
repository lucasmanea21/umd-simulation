// Shared rules for the multiplayer "fun pack" (emotes, snowballs, tag, colours): wire shapes,
// receiver-side validation and rate limits. Mirrored by server/mp.mjs for the WebSocket relay.
import { RateLimit } from '../chat/rules';
import { isSessionId } from '../net/transport';

export const EMOTES = ['wave', 'dance', 'cheer', 'point'] as const;
export const EMOTE_EMOJI = ['👋', '💃', '🎉', '👉'] as const;

/** Jacket palette; look colour index 1..12 (0 = the default UMD red). */
export const PALETTE = [
  0xb7243f, // 0 default red
  0xe0b020, 0x1f4fa8, 0x2e8b57, 0x6b3fa0, 0xe06a1b, 0x1c1c22,
  0xefefea, 0x27aab8, 0xe3629b, 0x7a4a2a, 0x8a9099, 0x9acd32,
] as const;
export const COLOURS = PALETTE.length - 1;

/** look bits 0-3 = colour index (0..12), bit 4 = "it" flag. */
export const LOOK_IT = 16;
export const packLook = (colour: number, it: boolean) => (colour & 15) | (it ? LOOK_IT : 0);
export const lookColour = (look: number) => ((look & 15) <= COLOURS ? look & 15 : 0);
export const lookIt = (look: number) => (look & LOOK_IT) !== 0;

export type EmoteEvent = { t: 'emote'; id: string; e: number };
export type SnowEvent = { t: 'snow'; id: string; o: [number, number, number]; v: [number, number, number] };
export type HitEvent = { t: 'hit'; id: string; by: string };
export type FunEvent = EmoteEvent | SnowEvent | HitEvent;

export const EVENT_MAX = 256;
export const MAX_COORD = 100_000;
export const MAX_SPEED = 40;
const MSG_ID = /^[0-9a-z]{4,16}$/;

const finite = (value: unknown, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= max;
const vector = (value: unknown, max: number): value is [number, number, number] =>
  Array.isArray(value) && value.length === 3 && value.every(n => finite(n, max));
const exactKeys = (value: object, keys: string[]) => {
  const own = Object.keys(value);
  return own.length === keys.length && own.every(key => keys.includes(key));
};

/** Receiver-side validation: anything malformed, oversized or out of range is dropped (never clamped). */
export function readEvent(value: unknown): FunEvent | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const event = value as Record<string, unknown>;
  const { t, id } = event;
  if (typeof id !== 'string' || !MSG_ID.test(id)) return;
  if (t === 'emote') {
    const { e } = event;
    if (exactKeys(event, ['t', 'id', 'e']) && Number.isInteger(e) && (e as number) >= 0 && (e as number) < EMOTES.length) {
      return { t, id, e: e as number };
    }
  } else if (t === 'snow') {
    const { o, v } = event;
    if (exactKeys(event, ['t', 'id', 'o', 'v']) && vector(o, MAX_COORD) && vector(v, MAX_SPEED)) {
      return { t, id, o: [o[0], o[1], o[2]], v: [v[0], v[1], v[2]] };
    }
  } else if (t === 'hit') {
    const { by } = event;
    if (exactKeys(event, ['t', 'id', 'by']) && isSessionId(by)) return { t, id, by };
  }
}

/** Serialised size guard used by every transport before sending and after receiving. */
export const eventSize = (event: FunEvent) => JSON.stringify(event).length;

/** Per-type limits. Sender limits sit inside receiver limits so honest clients are never dropped. */
export const senderLimits = () => ({
  emote: new RateLimit(500, 2, 1000),
  snow: new RateLimit(550, 2, 1000),
  hit: new RateLimit(0, 4, 1000),
});
export const receiverLimits = () => ({
  emote: new RateLimit(0, 3, 1500),
  snow: new RateLimit(0, 3, 1000),
  hit: new RateLimit(0, 6, 1000),
});
export type Limits = ReturnType<typeof senderLimits>;
