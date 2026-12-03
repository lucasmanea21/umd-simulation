import { joinRoom, type Room } from 'trystero';
import { newMsgId, readChat, type ChatMessage } from '../chat/rules';
import { readEvent, eventSize, EVENT_MAX, type FunEvent } from '../fun/rules';
import { isSessionId, readState, wireState, type ChatEvent, type GameEvent, type PeerEvent, type State, type Transport } from './transport';

// Community development TURN service. Availability and terms can change. https://freeturn.net/
const FREE_TURN: RTCIceServer = {
  urls: [
    'turn:freeturn.net:3478?transport=udp',
    'turn:freeturn.net:3478?transport=tcp',
    'turns:freeturn.net:5349',
  ],
  username: 'free',
  credential: 'free',
};
const STUN_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export function rtcTransport(sid: string): Transport {
  let room: Room | undefined;
  let publish: ((state: State, peer?: string) => void) | undefined;
  let latest: State | undefined;
  let notify: (event: PeerEvent) => void = () => {};
  let chat: ((message: ChatMessage) => void) | undefined;
  let onChat: (event: ChatEvent) => void = () => {};
  let game: ((event: FunEvent) => void) | undefined;
  let onEvent: (event: GameEvent) => void = () => {};
  let name = '';
  const sessions = new Map<string, string>();

  return {
    join(id, playerName) {
      name = playerName;
      room = joinRoom({
        appId: 'umd-campus-sim',
        relayConfig: { redundancy: 4, warnOnRelayFailure: false },
        rtcConfig: { iceServers: [...STUN_SERVERS, FREE_TURN] },
      }, id);
      room.onError(() => {});
      void room.ready.catch(() => {});
      const action = room.makeAction<[string, (string | number)[]]>('pose-v2');
      publish = (state, peer) => {
        void action.send([sid, wireState(state) as (string | number)[]], peer ? { target: peer } : undefined).catch(() => {});
      };
      room.onPeerJoin(({ peerId }) => {
        if (latest) publish?.(latest, peerId);
      });
      room.onPeerLeave(({ peerId }) => {
        const id = sessions.get(peerId);
        sessions.delete(peerId);
        if (id) notify({ type: 'leave', id });
      });
      action.onMessage((data, { peerId }) => {
        if (!Array.isArray(data) || data.length !== 2) return;
        const [id, pose] = data;
        if (!isSessionId(id) || id === sid) return;
        const previous = sessions.get(peerId);
        if (previous && previous !== id) return;
        const state = readState(pose);
        if (!state) return;
        sessions.set(peerId, id);
        notify({ type: 'update', id, state });
      });
      // Chat is its own action so poses and chat never share a channel.
      const chatAction = room.makeAction<[string, ChatMessage]>('chat-v1');
      chat = message => { void chatAction.send([sid, message]).catch(() => {}); };
      chatAction.onMessage((data, { peerId }) => {
        if (!Array.isArray(data) || data.length !== 2) return;
        const [id, value] = data;
        if (!isSessionId(id) || id === sid) return;
        const previous = sessions.get(peerId);
        if (previous && previous !== id) return;
        const message = readChat(value);
        if (!message) return;
        sessions.set(peerId, id);
        onChat({ id, msgId: message.id, name: message.name, text: message.text, at: Date.now() });
      });
      // Fun-pack events (emote / snowball / hit) get their own action as well.
      const eventAction = room.makeAction<[string, FunEvent]>('event-v1');
      game = event => { void eventAction.send([sid, event]).catch(() => {}); };
      eventAction.onMessage((data, { peerId }) => {
        if (!Array.isArray(data) || data.length !== 2) return;
        const [id, value] = data;
        if (!isSessionId(id) || id === sid || sessions.get(peerId) !== id) return; // pose binds the session first
        const event = readEvent(value);
        if (event && eventSize(event) <= EVENT_MAX) onEvent({ id, event });
      });
    },
    sendEvent(event) { game?.(event); },
    onEvent(listener) { onEvent = listener; },
    self: () => sid,
    sendChat(text, msgId = newMsgId()) {
      chat?.({ t: 'chat', id: msgId, text, name: latest?.[4] ?? name });
    },
    onChat(listener) { onChat = listener; },
    send(state) {
      latest = state;
      publish?.(state);
    },
    onPeer(listener) { notify = listener; },
    close() {
      publish = undefined;
      chat = undefined;
      game = undefined;
      sessions.clear();
      void room?.leave().catch(() => {});
      room = undefined;
    },
  };
}
