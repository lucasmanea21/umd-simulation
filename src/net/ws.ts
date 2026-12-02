import { RelaySocket } from './socket';
import { newMsgId, readChat } from '../chat/rules';
import { readState, type ChatEvent, type PeerEvent, type State, type Transport } from './transport';

export function wsTransport(url: URL): Transport {
  let socket: RelaySocket | undefined;
  let latest: State | undefined;
  let notify: (event: PeerEvent) => void = () => {};
  let onChat: (event: ChatEvent) => void = () => {};
  let name = '';
  const peers = new Set<string>();

  function send(message: unknown) {
    if (socket?.readyState === 1 && socket.bufferedAmount < 4096) {
      try { socket.send(JSON.stringify(message)); } catch { /* disconnected */ }
    }
  }

  return {
    join(room, playerName) {
      name = playerName;
      const connection = new RelaySocket(url);
      socket = connection;
      connection.onopen = () => {
        if (socket !== connection) return;
        send(['j', room, name]);
        if (latest) send(['s', latest]);
      };
      connection.onmessage = ({ data }) => {
        if (socket !== connection || typeof data !== 'string' || data.length > 2048) return;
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
        } else if (type === 'c' && peers.has(id) && message.length === 3) {
          const chat = readChat(payload);
          if (chat) onChat({ id, msgId: chat.id, name: chat.name, text: chat.text, at: Date.now() });
        }
      };
      connection.onclose = () => {
        if (socket !== connection) return;
        socket = undefined;
        for (const id of peers) notify({ type: 'leave', id });
        peers.clear();
      };
    },
    send(state) { latest = state; send(['s', state]); },
    sendChat(text, msgId = newMsgId()) { send(['c', { t: 'chat', id: msgId, text, name: latest?.[4] ?? name }]); },
    onChat(listener) { onChat = listener; },
    onPeer(listener) { notify = listener; },
    close() { socket?.close(); socket = undefined; peers.clear(); },
  };
}
