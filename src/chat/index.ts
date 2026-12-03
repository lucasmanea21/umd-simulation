// Text chat UI: Enter (desktop) or the 💬 button (touch) opens a one-line input; lines fade from a
// small bottom-left log and show as a speech bubble over the sender. All text goes through
// textContent / canvas fillText — never markup.
import type { Player } from '../player';
import { Bubble } from './bubble';
import { cleanChat, newMsgId, receiverLimit, senderLimit, type RateLimit } from './rules';
import { trackChatMessage } from '../analytics';
import './chat.css';

const MAX_LINES = 6;
const LINE_LIFE = 9_000;
const DEBUG_LOG = 50;

export type ChatEntry = { name: string; text: string; self: boolean; system?: boolean };
export type ChatSender = (text: string, msgId: string) => void;

export function installChat(player: Player, onOpen: () => void = () => {}) {
  const log = document.createElement('div');
  log.className = 'chat-log';
  log.dataset.chatLog = '';
  log.setAttribute('aria-live', 'polite');

  const form = document.createElement('form');
  form.className = 'chat-form';
  form.hidden = true;
  const input = document.createElement('input');
  input.type = 'text';
  input.maxLength = 200;
  input.autocomplete = 'off';
  input.enterKeyHint = 'send';
  input.placeholder = 'Say something…';
  input.setAttribute('aria-label', 'Chat message');
  form.append(input);

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'chat-button';
  button.textContent = '💬';
  button.setAttribute('aria-label', 'Chat');
  button.setAttribute('aria-pressed', 'false');
  document.body.append(log, form, button);

  const entries: ChatEntry[] = [];
  const limit = senderLimit();
  const floods = new Map<string, RateLimit>();
  let bubble: Bubble | undefined; // created on the first line sent
  let sender: ChatSender | undefined;
  let selfName = () => 'You';
  let open = false;
  let relock = false;
  let ignoreBlur = false;

  function addLine(entry: ChatEntry) {
    entries.push(entry);
    if (entries.length > DEBUG_LOG) entries.shift();
    const line = document.createElement('div');
    line.className = 'chat-line' + (entry.self ? ' self' : '') + (entry.system ? ' sys' : '');
    line.dataset.at = String(performance.now());
    if (entry.name) {
      const name = document.createElement('span');
      name.className = 'chat-name';
      name.textContent = entry.name;
      line.append(name);
    }
    const text = document.createElement('span');
    text.className = 'chat-text';
    text.textContent = entry.text;
    line.append(text);
    log.append(line);
    while (log.childElementCount > MAX_LINES) log.firstElementChild!.remove();
  }

  /** Send from this client: clean, rate-limit, echo locally once, then hand to the transport. */
  function send(raw: string): boolean {
    const text = cleanChat(raw);
    if (!text) return false;
    if (!limit.allow(performance.now())) {
      addLine({ name: '', text: 'Slow down…', self: true, system: true });
      return false;
    }
    addLine({ name: selfName(), text, self: true });
    if (!bubble) {
      bubble = new Bubble(2.05);
      player.avatarRoot.add(bubble.sprite);
    }
    bubble.show(text, performance.now());
    sender?.(text, newMsgId());
    trackChatMessage();
    return true;
  }

  function placeAboveKeyboard() {
    const viewport = visualViewport;
    const keyboard = viewport ? Math.max(0, innerHeight - viewport.height - viewport.offsetTop) : 0;
    if (open && keyboard > 80) {
      form.style.bottom = `${keyboard + 8}px`;
      log.style.bottom = `${keyboard + 60}px`;
    } else {
      form.style.bottom = log.style.bottom = '';
    }
  }
  visualViewport?.addEventListener('resize', placeAboveKeyboard);
  visualViewport?.addEventListener('scroll', placeAboveKeyboard);

  function focusInput() {
    input.focus();
    // Pointer-lock exit is async and often steals focus; keep putting it back until it sticks.
    requestAnimationFrame(() => {
      if (open && document.activeElement !== input) input.focus();
    });
  }
  function show() {
    if (open || player.blocked) return;
    open = true;
    player.setBlocked(true);
    // Free the cursor while typing; it is re-captured on close if it was captured before.
    // Ignore blur during the unlock handshake — browsers move focus when pointer lock ends,
    // which used to close the input immediately on desktop (so Enter looked like a no-op).
    relock = player.locked;
    ignoreBlur = true;
    const finishOpen = () => {
      document.removeEventListener('pointerlockchange', finishOpen);
      if (!open) return;
      focusInput();
      requestAnimationFrame(() => { if (open) { focusInput(); ignoreBlur = false; } });
    };
    onOpen();
    log.classList.add('open');
    form.hidden = false;
    button.setAttribute('aria-pressed', 'true');
    input.value = '';
    placeAboveKeyboard();
    if (relock && document.pointerLockElement) {
      document.addEventListener('pointerlockchange', finishOpen);
      try { document.exitPointerLock(); } catch { /* already unlocked */ }
      // Headless and already-unlocked cases never fire the change event.
      setTimeout(finishOpen, 0);
    } else {
      finishOpen();
    }
  }

  function close(submit: boolean) {
    if (!open) return;
    ignoreBlur = false;
    if (submit && input.value.trim() && !send(input.value)) {
      if (cleanChat(input.value)) return; // rate limited: keep the text so it can be retried
    }
    open = false;
    form.hidden = true;
    input.value = '';
    if (document.activeElement === input) input.blur();
    button.setAttribute('aria-pressed', 'false');
    log.classList.remove('open');
    const now = performance.now();
    for (const line of log.children as HTMLCollectionOf<HTMLElement>) {
      // Resume each line's fade where it would have been without the pause.
      const age = now - Number(line.dataset.at);
      if (age >= LINE_LIFE) line.classList.add('gone');
      else line.style.animationDelay = `-${Math.round(age)}ms`;
    }
    player.setBlocked(false); // show() only opens when nothing else holds the keyboard
    placeAboveKeyboard();
    if (relock) player.lock(); // may be refused without a user gesture (Escape); a click re-captures
    relock = false;
  }

  form.addEventListener('submit', event => { event.preventDefault(); close(true); });
  input.addEventListener('keydown', event => {
    event.stopPropagation(); // game shortcuts never see chat typing
    if (event.isComposing) return;
    if (event.key === 'Enter') { event.preventDefault(); close(true); }
    else if (event.key === 'Escape') { event.preventDefault(); close(false); }
  });
  input.addEventListener('keyup', event => event.stopPropagation());
  input.addEventListener('blur', () => {
    if (!open) return;
    if (ignoreBlur) {
      focusInput();
      return;
    }
    close(false);
  });
  // pointerdown keeps focus in the input when the button is tapped while open.
  button.addEventListener('pointerdown', event => { if (open) event.preventDefault(); });
  button.addEventListener('click', () => (open ? close(true) : show()));
  addEventListener('keydown', event => {
    if ((event.code !== 'Enter' && event.code !== 'NumpadEnter') || event.repeat || event.isComposing ||
        event.ctrlKey || event.metaKey || event.altKey || open) return;
    const target = event.target as HTMLElement | null;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement || target?.isContentEditable) return;
    if (player.blocked) return;
    event.preventDefault();
    show();
  });

  const chat = {
    /** Connect the network: `send` publishes a cleaned line; `name` is the current name chip. */
    attach(send: ChatSender, name: () => string) { sender = send; selfName = name; },
    /** A line from another session. Returns false when dropped (bad text or that sender is flooding). */
    receive(id: string, name: string, raw: string) {
      const text = cleanChat(raw);
      if (!text || raw.length > 200) return false;
      let flood = floods.get(id);
      if (!flood) {
        if (floods.size > 256) floods.delete(floods.keys().next().value!);
        floods.set(id, flood = receiverLimit());
      }
      if (!flood.allow(performance.now())) return false;
      addLine({ name, text, self: false });
      return true;
    },
    update(now: number) { bubble?.update(now, 0); },
    debug: {
      log: entries,
      send,
      get open() { return open; },
      openInput: show,
      receive: (id: string, name: string, text: string) => chat.receive(id, name, text),
      close,
      get bubble() { return bubble?.sprite; },
    },
  };
  return chat;
}

export type Chat = ReturnType<typeof installChat>;
