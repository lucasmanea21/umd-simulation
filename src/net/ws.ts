import { readState, type PeerEvent, type State, type Transport } from './transport';

export function wsTransport(url: URL): Transport {
  let socket: WebSocket | undefined;
  let latest: State | undefined;
  let notify: (event: PeerEvent) => void = () => {};
  const peers = new Set<string>();

  function send(message: unknown) {
    if (socket?.readyState === WebSocket.OPEN && socket.bufferedAmount < 4096) {
      try { socket.send(JSON.stringify(message)); } catch { /* disconnected */ }
    }
  }

  return {
    join(room, name) {
      const connection = new WebSocket(url);
      socket = connection;
      connection.addEventListener('open', () => {
        if (socket !== connection) return;
        send(['j', room, name]);
        if (latest) send(['s', latest]);
      });
      connection.addEventListener('message', ({ data }) => {
        if (socket !== connection || typeof data !== 'string' || data.length > 512) return;
        let message: unknown;
        try { message = JSON.parse(data); } catch { return; }
        if (!Array.isArray(message)) return;
        const [type, id, payload] = message;
        if (typeof id !== 'string' || id.length > 64) return;
        if (type === 'j') {
          peers.add(id);
          notify({ type: 'join', id });
        } else if (type === 'l') {
          peers.delete(id);
          notify({ type: 'leave', id });
        } else if (type === 's' && peers.has(id)) {
          const state = readState(payload);
          if (state) notify({ type: 'update', id, state });
        }
      });
      connection.addEventListener('close', () => {
        if (socket !== connection) return;
        socket = undefined;
        for (const id of peers) notify({ type: 'leave', id });
        peers.clear();
      });
    },
    send(state) { latest = state; send(['s', state]); },
    onPeer(listener) { notify = listener; },
    close() { socket?.close(); socket = undefined; peers.clear(); },
  };
}
