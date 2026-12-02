import { joinRoom, type Room } from 'trystero';
import { isSessionId, readState, type PeerEvent, type State, type Transport } from './transport';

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
  const sessions = new Map<string, string>();

  return {
    join(id) {
      room = joinRoom({
        appId: 'umd-campus-sim',
        relayConfig: { redundancy: 4, warnOnRelayFailure: false },
        rtcConfig: { iceServers: [...STUN_SERVERS, FREE_TURN] },
      }, id);
      room.onError(() => {});
      void room.ready.catch(() => {});
      const action = room.makeAction<[string, Required<State>]>('pose-v2');
      publish = (state, peer) => {
        const [x, y, z, yaw, name, jet = 0] = state;
        void action.send([sid, [x, y, z, yaw, name, jet]], peer ? { target: peer } : undefined).catch(() => {});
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
    },
    send(state) {
      latest = state;
      publish?.(state);
    },
    onPeer(listener) { notify = listener; },
    close() {
      publish = undefined;
      sessions.clear();
      void room?.leave().catch(() => {});
      room = undefined;
    },
  };
}
