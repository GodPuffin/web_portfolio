import assets from './assets.json' with { type: 'json' };

export const ASSETS = assets;
export const CATEGORIES = ['All assets', ...new Set(assets.map(asset => asset.category))];
export const ROLES = ['Decoration', 'Alien entry', 'Conveyor', 'Boxing station', 'Robot arm', 'Crane', 'Sorter', 'Launcher'] as const;
export type Vec3 = [number, number, number];
export type LayoutObject = {
  id: string; asset: string; name: string;
  position: Vec3; rotation: Vec3; scale: Vec3;
  visible: boolean; locked: boolean; role: typeof ROLES[number]; notes: string;
};
export type Layout = {
  version: 1; assetPack: 'kenney-factory-kit-3.0'; name: string; notes: string;
  floor: { width: number; depth: number; color: string };
  objects: LayoutObject[];
};
export const STORAGE_KEY = 'marcus.factory.layout.v1';
export function emptyLayout(): Layout {
  return { version: 1, assetPack: 'kenney-factory-kit-3.0', name: 'My factory', notes: '', floor: { width: 20, depth: 16, color: '#d4c8e5' }, objects: [] };
}
export function newObject(asset: string, position: Vec3 = [0, .18, 0]): LayoutObject {
  return { id: crypto.randomUUID(), asset, name: assets.find(a => a.id === asset)?.label ?? asset, position, rotation: [0, 0, 0], scale: [1, 1, 1], visible: true, locked: false, role: 'Decoration', notes: '' };
}
export function cloneLayout(layout: Layout): Layout { return structuredClone(layout); }
export function parseLayout(value: unknown): Layout {
  if (!value || typeof value !== 'object') throw new Error('Choose a factory layout JSON file.');
  const data = value as Record<string, unknown>;
  if (data.version !== 1 || data.assetPack !== 'kenney-factory-kit-3.0') throw new Error('This file uses an unsupported layout format.');
  if (typeof data.name !== 'string' || data.name.length > 120 || typeof data.notes !== 'string' || data.notes.length > 10000) throw new Error('Invalid layout name or notes.');
  const floor = data.floor as Layout['floor'] | undefined;
  if (!floor || ![floor.width, floor.depth].every(n => Number.isFinite(n) && n >= 4 && n <= 100) || typeof floor.color !== 'string' || !/^#[\da-f]{6}$/i.test(floor.color)) throw new Error('Invalid floor dimensions or color.');
  if (!Array.isArray(data.objects) || data.objects.length > 1000) throw new Error('A layout can contain up to 1,000 objects.');
  const ids = new Set<string>();
  const vector = (v: unknown, min: number, max: number): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every(n => typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max);
  const objects: LayoutObject[] = data.objects.map((item: unknown) => {
    if (!item || typeof item !== 'object') throw new Error('Invalid object in layout.');
    const o = item as LayoutObject;
    if (typeof o.id !== 'string' || o.id.length > 100 || ids.has(o.id)) throw new Error('Object IDs must be unique.');
    ids.add(o.id);
    if (!assets.some(a => a.id === o.asset)) throw new Error(`Unknown factory asset: ${String(o.asset).slice(0, 80)}`);
    if (typeof o.name !== 'string' || o.name.length > 120 || typeof o.notes !== 'string' || o.notes.length > 10000) throw new Error('Invalid object name or notes.');
    if (!vector(o.position, -1000, 1000) || !vector(o.rotation, -360000, 360000) || !vector(o.scale, .01, 100)) throw new Error('Invalid object position, rotation, or scale.');
    if (typeof o.visible !== 'boolean' || typeof o.locked !== 'boolean' || !ROLES.includes(o.role)) throw new Error('Invalid object settings.');
    return { id: o.id, asset: o.asset, name: o.name, position: [...o.position], rotation: [...o.rotation], scale: [...o.scale], visible: o.visible, locked: o.locked, role: o.role, notes: o.notes };
  });
  return { version: 1, assetPack: 'kenney-factory-kit-3.0', name: data.name, notes: data.notes, floor: { width: floor.width, depth: floor.depth, color: floor.color }, objects };
}
