import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import wasm from 'vite-plugin-wasm';

export default defineConfig({
  plugins: [react(), wasm()],
  // The footer shows this as the site's last update, in the visitor's timezone.
  define: { __BUILD_TIME__: JSON.stringify(new Date().toISOString()) },
  server: { host: '0.0.0.0', port: 5173 },
  build: { chunkSizeWarningLimit: 900, rollupOptions: { output: { manualChunks(id) { if (id.includes('@dimforge/rapier')) return 'physics'; if (id.includes('/three/')) return 'three'; } } } },
});
