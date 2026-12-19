import approved from './approved-layout.json';

// What the garage door can roll out, weighted toward boxes.
export const garageProps = ['box-small', 'box-small', 'box-long', 'box-wide', 'box-large', 'cone', 'cone', 'cog-a', 'cog-b', 'cog-e', 'oopi', 'oopi'];
/** Every model the factory can show: the layout's pieces, the line's boxes and aliens, and what the garage rolls out. */
export const factoryModels = [...new Set([...approved.objects.map(o => o.asset), 'box-small', 'oopi', ...garageProps])];
export const modelPath = '/models/';

let downloads: Map<string, Promise<ArrayBuffer>> | undefined;
/**
 * Starts downloading every factory model, once. The page calls this as soon as the factory mounts, so the models
 * arrive while the engine, three.js and the physics WebAssembly are still on their way.
 */
export function downloadFactoryModels() {
  downloads ??= new Map(factoryModels.map(asset => {
    const download = fetch(`${modelPath}${asset}.glb`).then(response => { if (!response.ok) throw Error(`${asset}.glb: HTTP ${response.status}`); return response.arrayBuffer(); });
    // A failure is reported where the engine waits for the model, not as an unhandled rejection here.
    download.catch(() => {});
    return [asset, download];
  }));
  return downloads;
}
/** The downloads, started now if they were not yet. They are handed over once: a later start downloads afresh. */
export function claimFactoryModels() { const claimed = downloadFactoryModels(); downloads = undefined; return claimed; }
