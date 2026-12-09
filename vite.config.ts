import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  root: resolve(import.meta.dirname, 'client'),
  // Allow access through Tailscale Serve (https://<machine>.<tailnet>.ts.net).
  server: { allowedHosts: ['.ts.net'] },
  build: {
    outDir: resolve(import.meta.dirname, 'dist'),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        player: resolve(import.meta.dirname, 'client/index.html'),
        conductor: resolve(import.meta.dirname, 'client/conductor.html'),
        band: resolve(import.meta.dirname, 'client/band.html'),
        editor: resolve(import.meta.dirname, 'client/editor.html'),
      },
    },
  },
});
