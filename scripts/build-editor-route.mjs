import { mkdir, copyFile } from 'node:fs/promises';
// Export the editor route explicitly for static hosts as well as SPA fallbacks.
await mkdir('dist/editor', { recursive: true });
await copyFile('dist/index.html', 'dist/editor/index.html');
