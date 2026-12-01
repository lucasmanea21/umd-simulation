import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  // Trystero 0.27 hardcodes its signaling socket constructor. Scope the worker
  // socket adapter to that module and leave WebRTC and native WebSockets alone.
  optimizeDeps: { exclude: ['trystero', '@trystero-p2p/nostr', '@trystero-p2p/core'] },
  plugins: [{
    name: 'trystero-signaling-worker',
    enforce: 'pre',
    transform(code, id) {
      if (id.endsWith('/@trystero-p2p/core/dist/relay-manager.mjs')) {
        return `import { RelaySocket as WebSocket } from '/src/net/socket.ts';\n${code}`;
      }
    },
  }],
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
  server: { host: true },
});
