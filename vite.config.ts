import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import wasm from 'vite-plugin-wasm';
import { factoryModelsPlugin } from './scripts/factory-models-plugin.ts';

// The share tags in index.html name the production site. A preview deployment on Vercel points its
// image tags at its own copy instead, so Vercel's preview tools show the card before it reaches
// production. Vercel sets VERCEL_ENV and VERCEL_URL while building.
const previewHost = process.env.VERCEL_ENV === 'preview' ? process.env.VERCEL_URL : undefined;
const shareImageOrigin = {
  name: 'share-image-origin',
  transformIndexHtml: (html: string) => previewHost ? html.replace(/(<meta (?:property="og:image"|name="twitter:image") content=")https:\/\/www\.marcus-lee\.net\//g, `$1https://${previewHost}/`) : html,
};

export default defineConfig({
  plugins: [react(), wasm(), shareImageOrigin, factoryModelsPlugin()],
  // The footer shows this as the site's last update, in the visitor's timezone.
  define: { __BUILD_TIME__: JSON.stringify(new Date().toISOString()) },
  server: { host: '0.0.0.0', port: 5173 },
  build: { chunkSizeWarningLimit: 900, rollupOptions: { output: { manualChunks(id) { if (id.includes('@dimforge/rapier')) return 'physics'; if (id.includes('/three/')) return 'three'; } } } },
});
