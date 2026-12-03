// Vercel Web Analytics. Page views come from inject(); custom events are counts only.
// No player names or chat text are sent. Custom events need Pro to appear in the
// dashboard; the track() calls are harmless on the Hobby plan.
import { inject, track } from '@vercel/analytics';

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export function installAnalytics() {
  // The insights script is only served on a Vercel deployment after Web Analytics
  // is enabled. Skip local/preview hosts so smoke tests and `vite preview` do not 404.
  if (LOCAL.has(location.hostname)) return;
  inject();
}

export function trackMultiplayerJoin() {
  track('multiplayer_join');
}

export function trackChatMessage() {
  track('chat_message');
}

let jetpackUsed = false;
export function trackJetpackFirstUse() {
  if (jetpackUsed) return;
  jetpackUsed = true;
  track('jetpack_first_use');
}
