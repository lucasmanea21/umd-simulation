import { TIMEOUT, type PeerEvent, type PoseSource, type Transport } from './transport';

const RTC_PREFERENCE = 2_000;

interface Peer {
  lastSeen: number;
  lastRtc: number;
}

export function compositeTransport(rtc?: Transport, relay?: Transport): Transport {
  const peers = new Map<string, Peer>();
  const departed = new Map<string, number>();
  const running: Transport[] = [];
  let notify: (event: PeerEvent) => void = () => {};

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
    },
  };
}
