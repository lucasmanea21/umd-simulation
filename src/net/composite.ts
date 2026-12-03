import { newMsgId } from '../chat/rules';
import { TIMEOUT, type ChatEvent, type GameEvent, type PeerEvent, type PoseSource, type Transport } from './transport';

const RTC_PREFERENCE = 2_000;
const CHAT_MEMORY = 60_000;

interface Peer {
  lastSeen: number;
  lastRtc: number;
}

export function compositeTransport(rtc?: Transport, relay?: Transport): Transport {
  const peers = new Map<string, Peer>();
  const departed = new Map<string, number>();
  const running: Transport[] = [];
  let notify: (event: PeerEvent) => void = () => {};
  let chat: (event: ChatEvent) => void = () => {};
  let game: (event: GameEvent) => void = () => {};
  // The same line can arrive over RTC and the relay: show it once per sender session + message id.
  const delivered = new Map<string, number>();

  function receiveChat(event: ChatEvent) {
    const now = performance.now();
    const key = `${event.id}:${event.msgId}`;
    if (delivered.has(key)) return;
    delivered.set(key, now);
    if (delivered.size > 512) {
      for (const [old, at] of delivered) if (now - at > CHAT_MEMORY || delivered.size > 512) delivered.delete(old);
    }
    chat(event);
  }

  /** Events use the same sender + message id dedupe as chat (an RTC copy and a relay copy show once). */
  function receiveEvent(event: GameEvent) {
    if (departed.has(event.id) || !peers.has(event.id)) return; // unknown or departed sessions
    const now = performance.now();
    const key = `e:${event.id}:${event.event.id}`;
    if (delivered.has(key)) return;
    delivered.set(key, now);
    if (delivered.size > 512) {
      for (const [old, at] of delivered) if (now - at > CHAT_MEMORY || delivered.size > 512) delivered.delete(old);
    }
    game(event);
  }

  function receive(via: PoseSource, event: PeerEvent) {
    const now = performance.now();
    const peer = peers.get(event.id);
    if (event.type === 'leave') {
      if (via === 'relay') departed.set(event.id, now);
      if (via === 'rtc' && relay) {
        // Keep presence until the relay says goodbye or both paths go silent.
        if (peer) peer.lastRtc = -Infinity;
      } else if (peers.delete(event.id)) {
        notify(event);
      }
      return;
    }
    if (event.type !== 'update' || departed.has(event.id)) return;
    const current = peer ?? { lastSeen: now, lastRtc: -Infinity };
    current.lastSeen = now;
    if (via === 'rtc') current.lastRtc = now;
    if (!peer) {
      peers.set(event.id, current);
      notify({ type: 'join', id: event.id });
    }
    if (via === 'rtc' || now - current.lastRtc >= RTC_PREFERENCE) {
      notify({ ...event, via });
    }
  }

  return {
    join(room, name) {
      const options = [['rtc', rtc], ['relay', relay]] as const;
      for (const [via, transport] of options) {
        if (!transport) continue;
        transport.onPeer(event => receive(via, event));
        transport.onChat(receiveChat);
        transport.onEvent(receiveEvent);
        try {
          transport.join(room, name);
          running.push(transport);
        } catch {
          transport.close();
        }
      }
      if (!running.length) throw new Error('Multiplayer transports unavailable');
    },
    send(state) {
      for (const transport of running) transport.send(state);
    },
    sendChat(text, msgId = newMsgId()) {
      for (const transport of running) transport.sendChat(text, msgId);
    },
    onChat(listener) { chat = listener; },
    sendEvent(event) {
      for (const transport of running) transport.sendEvent(event);
    },
    onEvent(listener) { game = listener; },
    self() {
      for (const transport of running) {
        const id = transport.self();
        if (id) return id;
      }
    },
    tick(now) {
      for (const [id, peer] of peers) {
        if (now - peer.lastSeen <= TIMEOUT) continue;
        peers.delete(id);
        notify({ type: 'leave', id });
      }
      for (const [id, at] of departed) {
        if (now - at > TIMEOUT) departed.delete(id);
      }
    },
    onPeer(listener) { notify = listener; },
    close() {
      for (const transport of running) transport.close();
      running.length = 0;
      peers.clear();
      departed.clear();
      delivered.clear();
    },
  };
}
