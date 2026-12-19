import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type { Plugin } from 'vite';
import { atlas, factoryModels } from '../web/factory-models.ts';

// Packs the factory's models and their texture atlas into one gzipped file, so the page fetches one file instead of
// seventy. The model files are packed unchanged, and the page parses each one just as it would have parsed it alone.
//
// Layout before compression: a little-endian uint32 giving the index's length, the index as JSON
// ({ "<file>": [offset, length] }, offsets counted from the end of the index), then the files one after another.
// `virtual:factory-models` gives the packed file's URL and its compressed size, for download progress.
const id = 'virtual:factory-models';
const resolved = '\0' + id;
const devPath = '/@factory-models.bin';

function pack(root: string) {
  const names = [...factoryModels.map(asset => `${asset}.glb`), atlas];
  const files = names.map(name => fs.readFileSync(path.join(root, 'public/models', name)));
  const index: Record<string, [number, number]> = {}; let offset = 0;
  names.forEach((name, i) => { index[name] = [offset, files[i].length]; offset += files[i].length; });
  const header = Buffer.from(JSON.stringify(index)); const length = Buffer.alloc(4); length.writeUInt32LE(header.length);
  return { source: zlib.gzipSync(Buffer.concat([length, header, ...files]), { level: 9 }), names };
}

export function factoryModelsPlugin(): Plugin {
  let root = process.cwd(); let command: 'build' | 'serve' = 'serve'; let packed: ReturnType<typeof pack> | undefined;
  const current = () => packed ??= pack(root);
  return {
    name: 'factory-models',
    configResolved(config) { root = config.root; command = config.command; },
    resolveId: source => source === id ? resolved : undefined,
    load(loading) {
      if (loading !== resolved) return;
      const { source, names } = current();
      for (const name of names) this.addWatchFile(path.join(root, 'public/models', name));
      if (command === 'serve') return `export default ${JSON.stringify({ url: devPath, size: source.length })};`;
      const reference = this.emitFile({ type: 'asset', name: 'factory-models.bin', source });
      return `export default { url: import.meta.ROLLUP_FILE_URL_${reference}, size: ${source.length} };`;
    },
    // A changed model is packed again on the next request.
    watchChange(file) { if (file.includes(`${path.sep}models${path.sep}`)) packed = undefined; },
    configureServer(server) {
      server.middlewares.use(devPath, (_request, response) => { response.setHeader('Content-Type', 'application/octet-stream'); response.setHeader('Cache-Control', 'no-cache'); response.end(current().source); });
    },
  };
}
