import pack from 'virtual:factory-models';

export { atlas, factoryModels, garageProps } from './factory-models';
/** Where the models live: the path each one resolves its texture atlas against. */
export const modelPath = '/models/';

/** The packed models on their way: `files` maps each file name to its bytes, `progress` follows the download. */
export type FactoryModels = { files: Promise<Map<string, ArrayBuffer>>; progress: number; onProgress?: (fraction: number) => void };

// The packed file is gzipped by the build (see scripts/factory-models-plugin.ts), so it arrives as small whatever
// the host compresses. Its bytes are counted as they arrive: `pack.size` is how many there are.
function download(): FactoryModels {
  const models: FactoryModels = { progress: 0, files: Promise.resolve(new Map()) };
  models.files = fetch(pack.url).then(async response => {
    if (!response.ok || !response.body) throw Error(`Factory models: HTTP ${response.status}`);
    const reader = response.body.getReader(); const chunks: Uint8Array<ArrayBuffer>[] = []; let received = 0;
    for (let read = await reader.read(); !read.done; read = await reader.read()) {
      chunks.push(read.value); received += read.value.byteLength; models.progress = Math.min(1, received / pack.size); models.onProgress?.(models.progress);
    }
    // Unzipped here, unless a host already undid the gzip on the way.
    const packed = new Blob(chunks); const head = new Uint8Array(await packed.slice(0, 2).arrayBuffer());
    const bytes = head[0] === 0x1f && head[1] === 0x8b ? await new Response(packed.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : await packed.arrayBuffer();
    const indexLength = new DataView(bytes).getUint32(0, true); const start = 4 + indexLength;
    const index = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, indexLength))) as Record<string, [number, number]>;
    return new Map(Object.entries(index).map(([name, [offset, length]]) => [name, bytes.slice(start + offset, start + offset + length)]));
  });
  // A failure is reported where the engine waits for the models, not as an unhandled rejection here.
  models.files.catch(() => {});
  return models;
}

let started: FactoryModels | undefined;
/**
 * Starts downloading the factory's models, once. The page calls this as soon as the factory mounts, so the models
 * arrive while the engine, three.js and the physics WebAssembly are still on their way.
 */
export function downloadFactoryModels() { return started ??= download(); }
/** The download, started now if it was not yet. It is handed over once: a later start downloads afresh. */
export function claimFactoryModels() { const claimed = downloadFactoryModels(); started = undefined; return claimed; }
