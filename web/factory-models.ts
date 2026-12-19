import approved from './approved-layout.json' with { type: 'json' };

// The models the factory needs. The build packs exactly these into one file (vite.config.ts), so keep this module
// free of browser APIs: it also runs in Node.

// What the garage door can roll out, weighted toward boxes.
export const garageProps = ['box-small', 'box-small', 'box-long', 'box-wide', 'box-large', 'cone', 'cone', 'cog-a', 'cog-b', 'cog-e', 'oopi', 'oopi'];
/** Every model the factory can show: the layout's pieces, the line's boxes and aliens, and what the garage rolls out. */
export const factoryModels = [...new Set([...approved.objects.map(o => o.asset), 'box-small', 'oopi', ...garageProps])];
/** Every model names this texture atlas, relative to its own file. */
export const atlas = 'Textures/colormap.png';
