import { joinRoom, type Room } from 'trystero';
import { readState, type PeerEvent, type State, type Transport } from './transport';

export function rtcTransport(): Transport {
  let room: Room | undefined;
  let publish: ((state: State, peer?: string) => void) | undefined;
  let latest: State | undefined;
  let notify: (event: PeerEvent) => void = () => {};

  return {
    join(id) {
      room = joinRoom({
        appId: 'umd-campus-sim',
        relayConfig: { redundancy: 4, warnOnRelayFailure: false },
      }, id);
      room.onError(() => {});
      void room.ready.catch(() => {});
      const action = room.makeAction<State>('pose-v1');
      publish = (state, peer) => {
        void action.send(state, peer ? { target: peer } : undefined).catch(() => {});
      };
      room.onPeerJoin(({ peerId }) => {
        notify({ type: 'join', id: peerId });
        if (latest) publish?.(latest, peerId);
      });
      room.onPeerLeave(({ peerId }) => notify({ type: 'leave', id: peerId }));
      action.onMessage((data, { peerId }) => {
        const state = readState(data);
        if (state) notify({ type: 'update', id: peerId, state });
      });
    },
    send(state) {
      latest = state;
      publish?.(state);
    },
    onPeer(listener) { notify = listener; },
    close() {
      publish = undefined;
      void room?.leave().catch(() => {});
      room = undefined;
    },
  };
}
