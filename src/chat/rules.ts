// Shared chat rules: used by the UI, every transport and (mirrored) by server/mp.mjs.
import { cleanName } from '../net/transport';

export const CHAT_MAX = 200;
export const BUBBLE_MAX = 60;

/** Wire shape carried by every transport. `name` is the sender's current name chip. */
export interface ChatMessage { t: 'chat'; id: string; text: string; name: string }

const MSG_ID = /^[0-9a-z]{4,16}$/;
// C0/C1 controls, line/paragraph separators and bidi overrides become a single space.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]+/g;

/** Trim, collapse control characters and newlines, clamp to 200 UTF-16 units. Empty -> undefined. */
export function cleanChat(text: string): string | undefined {
  let value = text.replace(CONTROL, ' ').replace(/\s{2,}/g, ' ').trim();
  if (value.length > CHAT_MAX) value = value.slice(0, CHAT_MAX).replace(/[\ud800-\udbff]$/, '').trimEnd();
  return value || undefined;
}

export const newMsgId = () => Math.random().toString(36).slice(2, 10).padEnd(6, '0');

/** Receiver-side validation: drop anything malformed or longer than the cap instead of clamping it. */
export function readChat(value: unknown): ChatMessage | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const { t, id, text, name } = value as Record<string, unknown>;
  if (t !== 'chat' || typeof id !== 'string' || !MSG_ID.test(id) || typeof text !== 'string' ||
      text.length > CHAT_MAX || typeof name !== 'string' || name.length > 24) return;
  const cleaned = cleanChat(text);
  const sender = cleanName(name);
  if (cleaned && sender) return { t: 'chat', id, text: cleaned, name: sender };
}

/** Sliding window: at most `max` events per `window` ms and at least `gap` ms apart. */
export class RateLimit {
  private times: number[] = [];
  constructor(private gap: number, private max: number, private window: number) {}
  allow(now: number) {
    while (this.times.length && now - this.times[0] >= this.window) this.times.shift();
    if (this.times.length >= this.max || now - (this.times.at(-1) ?? -Infinity) < this.gap) return false;
    this.times.push(now);
    return true;
  }
}

/** Sender limit: one message per 700 ms and eight per 10 s. */
export const senderLimit = () => new RateLimit(700, 8, 10_000);
/** Receiver flood defence per remote session (looser, relays may batch deliveries). */
export const receiverLimit = () => new RateLimit(0, 10, 10_000);
