type Command =
  | { id: number; type: 'open'; url: string }
  | { id: number; type: 'send'; data: string }
  | { id: number; type: 'close' };
const sockets = new Map<number, WebSocket>();

self.addEventListener('message', ({ data }: MessageEvent<Command>) => {
  const { id } = data;
  if (data.type === 'open') {
    try {
      const socket = new WebSocket(data.url);
      sockets.set(id, socket);
      socket.onopen = () => postMessage({ id, type: 'open' });
      socket.onmessage = event => {
        if (typeof event.data === 'string') postMessage({ id, type: 'message', data: event.data });
      };
      socket.onclose = () => {
        sockets.delete(id);
        postMessage({ id, type: 'close' });
      };
    } catch {
      postMessage({ id, type: 'close' });
    }
  } else if (data.type === 'send') {
    const socket = sockets.get(id);
    if (socket?.readyState === WebSocket.OPEN && socket.bufferedAmount < 65_536) {
      socket.send(data.data);
    }
    postMessage({ id, type: 'sent', bytes: data.data.length });
  } else {
    sockets.get(id)?.close();
  }
});
