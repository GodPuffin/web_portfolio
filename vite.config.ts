import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseLayout } from './web/layout.ts';

export default defineConfig({ plugins: [react(), {
  name: 'factory-layout-workspace',
  configureServer(server) {
    const directory = resolve(server.config.root, 'layouts');
    const file = resolve(directory, 'factory-layout.json');
    let saving = Promise.resolve();
    server.middlewares.use('/__layout', async (request, response) => {
      response.setHeader('Content-Type', 'application/json'); response.setHeader('Cache-Control', 'no-store');
      const reply = (status: number, value: unknown) => { response.statusCode = status; response.end(JSON.stringify(value)); };
      if (request.method === 'GET') {
        try { reply(200, JSON.parse(await readFile(file, 'utf8'))); } catch { reply(404, { error: 'No project layout saved yet.' }); }
        return;
      }
      if (request.method !== 'POST') { reply(405, { error: 'Use GET or POST.' }); return; }
      if (request.headers['sec-fetch-site'] === 'cross-site' || !request.headers['content-type']?.startsWith('application/json')) { reply(403, { error: 'Save layouts from the editor.' }); return; }
      try {
        const chunks: Buffer[] = []; let bytes = 0;
        for await (const chunk of request) { bytes += chunk.length; if (bytes > 5 * 1024 * 1024) throw new Error('Layout files must be smaller than 5 MB.'); chunks.push(chunk); }
        const layout = parseLayout(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        const operation = saving.then(async () => { await mkdir(directory, { recursive: true }); await writeFile(`${file}.tmp`, JSON.stringify(layout, null, 2) + '\n'); await rename(`${file}.tmp`, file); });
        saving = operation.catch(() => {}); await operation;
        reply(200, { saved: true, path: 'layouts/factory-layout.json' });
      } catch (error) { reply(400, { error: error instanceof Error ? error.message : 'Invalid layout.' }); }
    });
  },
}], server: { host: '0.0.0.0', port: 5173 }, build: { chunkSizeWarningLimit: 900, rollupOptions: { output: { manualChunks(id) { if (id.includes('@dimforge/rapier')) return 'physics'; if (id.includes('/three/')) return 'three'; } } } } });
