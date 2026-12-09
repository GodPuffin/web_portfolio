import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Box, Check, ChevronDown, Copy, Download, Eye, EyeOff, Focus, Grid3X3, HelpCircle, Image, Layers, LoaderCircle, Lock, Magnet, Maximize, MousePointer2, Move, Redo2, Rotate3D, RotateCcw, Save, Scaling, Search, SlidersHorizontal, Trash2, Undo2, Unlock, Upload, X } from 'lucide-react';
import { ASSETS, CATEGORIES, ROLES, STORAGE_KEY, cloneLayout, emptyLayout, newObject, parseLayout } from './layout';
import type { Layout, LayoutObject, Vec3 } from './layout';
import type { EditorAPI, EditorSettings, Placement, Tool, TransformChange } from './editor-engine';
import { factoryReference } from './factory-reference';
import './editor.css';

function initialLayout() {
  try { const saved = localStorage.getItem(STORAGE_KEY); return { layout: saved ? parseLayout(JSON.parse(saved)) : emptyLayout(), saved: !!saved, error: '' }; }
  catch { return { layout: emptyLayout(), saved: false, error: 'The saved browser layout could not be read. You can import a backup.' }; }
}
const initialSettings: EditorSettings = { tool: 'translate', snap: false, step: .5, angleSnap: false, angle: 90, grid: true, bounds: false, space: 'world' };
function download(blob: Blob, filename: string) { const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
function filename(name: string) { return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'factory-layout'; }

export default function LayoutEditor() {
  const [initial] = useState(initialLayout);
  const [layout, setLayout] = useState(initial.layout); const layoutRef = useRef(layout); layoutRef.current = layout;
  const [selected, setSelected] = useState<string[]>([]); const selectedRef = useRef(selected); selectedRef.current = selected;
  const selectionAnchor = useRef<string | null>(null);
  const [settings, setSettings] = useState(initialSettings); const settingsRef = useRef(settings); settingsRef.current = settings;
  const [placement, setPlacement] = useState<Placement | null>(null); const placementRef = useRef(placement); placementRef.current = placement;
  const [placementReady, setPlacementReady] = useState(false); const [repeat, setRepeat] = useState(true); const repeatRef = useRef(repeat); repeatRef.current = repeat;
  const [dimensions, setDimensions] = useState<Vec3 | null>(null);
  const [tab, setTab] = useState<'assets' | 'scene'>('assets'); const [mobilePanel, setMobilePanel] = useState<'assets' | 'inspector' | null>(null);
  const [query, setQuery] = useState(''); const [category, setCategory] = useState('All assets');
  const [uniform, setUniform] = useState(true); const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading'); const [attempt, setAttempt] = useState(0);
  const [saveStatus, setSaveStatus] = useState(''); const [savingProject, setSavingProject] = useState(false); const [savedProject, setSavedProject] = useState('');
  const [notice, setNotice] = useState(initial.error); const [help, setHelp] = useState(false);
  const [historyCount, setHistoryCount] = useState({ undo: 0, redo: 0 });
  const history = useRef<{ past: Layout[]; future: Layout[]; baseline: Layout | null }>({ past: [], future: [], baseline: null });
  const api = useRef<EditorAPI | null>(null); const host = useRef<HTMLDivElement>(null); const fileInput = useRef<HTMLInputElement>(null);
  const helpDialog = useRef<HTMLElement>(null);
  const helpFocus = useRef<HTMLElement | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  function notify(message: string) { setNotice(message); clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setNotice(''), 6000); }
  function counts() { setHistoryCount({ undo: history.current.past.length, redo: history.current.future.length }); }
  function remember(previous: Layout) { history.current.past.push(cloneLayout(previous)); if (history.current.past.length > 100) history.current.past.shift(); history.current.future = []; counts(); }
  function change(next: Layout, record = true) {
    if (record && !history.current.baseline) remember(layoutRef.current);
    layoutRef.current = next; setLayout(next); setSaveStatus('Saving in browser…');
  }
  function begin() { if (!history.current.baseline) history.current.baseline = cloneLayout(layoutRef.current); }
  function end() {
    const previous = history.current.baseline; history.current.baseline = null;
    if (previous && JSON.stringify(previous) !== JSON.stringify(layoutRef.current)) remember(previous);
  }
  function updateObject(id: string, patch: Partial<LayoutObject>) { change({ ...layoutRef.current, objects: layoutRef.current.objects.map(o => o.id === id ? { ...o, ...patch } : o) }); }
  function updateTransforms(transforms: TransformChange[]) {
    const patches = new Map(transforms.map(({ id, ...transform }) => [id, transform]));
    change({ ...layoutRef.current, objects: layoutRef.current.objects.map(o => patches.has(o.id) ? { ...o, ...patches.get(o.id) } : o) });
  }
  function selectIds(ids: string[]) {
    end(); setSelected(ids);
    if (ids.length > 1) setSettings(s => s.tool === 'translate' ? s : { ...s, tool: 'translate' });
  }
  function selectScene(id: string, modifiers: { shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean } = {}) {
    setPlacement(null);
    const ids = layoutRef.current.objects.map(o => o.id);
    const anchor = selectionAnchor.current ?? selectedRef.current[0] ?? id;
    if (modifiers.shiftKey && ids.includes(anchor)) {
      const from = ids.indexOf(anchor); const to = ids.indexOf(id); const range = ids.slice(Math.min(from,to),Math.max(from,to)+1);
      selectIds(modifiers.ctrlKey || modifiers.metaKey ? [...new Set([...selectedRef.current,...range])] : range);
    } else {
      selectIds(modifiers.ctrlKey || modifiers.metaKey ? selectedRef.current.includes(id) ? selectedRef.current.filter(value => value !== id) : [...selectedRef.current,id] : [id]);
      selectionAnchor.current = id;
    }
  }
  function undo() {
    end(); const previous = history.current.past.pop(); if (!previous) return;
    history.current.future.push(cloneLayout(layoutRef.current)); change(previous, false); counts(); setPlacement(null);
    setSelected(ids => ids.filter(id => previous.objects.some(o => o.id === id)));
  }
  function redo() {
    end(); const next = history.current.future.pop(); if (!next) return;
    history.current.past.push(cloneLayout(layoutRef.current)); change(next, false); counts(); setPlacement(null);
    setSelected(ids => ids.filter(id => next.objects.some(o => o.id === id)));
  }
  function remove() {
    if (selectedRef.current.length !== 1) return;
    const current = layoutRef.current.objects.find(o => o.id === selectedRef.current[0]); if (!current || current.locked) return;
    end(); change({ ...layoutRef.current, objects: layoutRef.current.objects.filter(o => o.id !== current.id) }); setSelected([]);
  }
  function duplicate() {
    if (selectedRef.current.length !== 1) return;
    const current = layoutRef.current.objects.find(o => o.id === selectedRef.current[0]); if (!current) return;
    end(); const copy = structuredClone(current); copy.id = crypto.randomUUID(); copy.name += ' copy'; copy.locked = false;
    copy.position[0] += settingsRef.current.snap ? settingsRef.current.step : 1;
    change({ ...layoutRef.current, objects: [...layoutRef.current.objects, copy] }); setSelected([copy.id]); setPlacement(null);
  }
  function tool(value: Tool) { if(selectedRef.current.length > 1 && value !== 'translate') return; end(); setPlacement(null); setSettings(s => ({ ...s, tool: value })); }
  function replace(next: Layout) { end(); change(next); setSelected([]); setPlacement(null); api.current?.sync(next).then(() => api.current?.fit()); }
  const handlers = useRef({ begin, end, notify, updateTransforms, selectIds }); handlers.current = { begin, end, notify, updateTransforms, selectIds };
  const placeHandler = useRef((asset: string, transform: Pick<LayoutObject, 'position' | 'rotation' | 'scale'>) => { void asset; void transform; });
  placeHandler.current = (asset, transform) => {
    if (layoutRef.current.objects.length >= 1000) { notify('This layout has reached 1,000 objects.'); return; }
    const object = { ...newObject(asset), ...transform };
    if (asset.startsWith('conveyor')) object.role = 'Conveyor';
    change({ ...layoutRef.current, objects: [...layoutRef.current.objects, object] }); setSelected([object.id]);
    if (!repeatRef.current) setPlacement(null);
  };
  useEffect(() => {
    let cancelled = false; let engine: EditorAPI | undefined;
    setStatus('loading');
    import('./editor-engine').then(({ createEditor }) => {
      if (cancelled) return;
      engine = createEditor(host.current!, {
        select: ids => handlers.current.selectIds(ids), begin: () => handlers.current.begin(), end: () => handlers.current.end(),
        change: transforms => handlers.current.updateTransforms(transforms),
        place: (asset, transform) => placeHandler.current(asset, transform), info: setDimensions,
        placementReady: setPlacementReady, error: message => handlers.current.notify(message),
      });
      api.current = engine; engine.settings(settingsRef.current);
      return engine.sync(layoutRef.current);
    }).then(() => { if (!cancelled && engine) { setStatus('ready'); engine.fit(); } }).catch(error => { console.error(error); if (!cancelled) { setStatus('error'); notify('The editor needs a browser with WebGL enabled.'); } });
    return () => { cancelled = true; api.current = null; engine?.dispose(); };
  }, [attempt]);
  useEffect(() => { if (status === 'ready') void api.current?.sync(layout); }, [layout, status]);
  useEffect(() => { if (status === 'ready') api.current?.select(selected); }, [selected, status]);
  useEffect(() => { if (status === 'ready') api.current?.settings(settings); }, [settings, status]);
  useEffect(() => { if (status === 'ready') void api.current?.placement(placement); }, [placement, status]);
  useEffect(() => {
    const timer = setTimeout(() => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(layout)); setSaveStatus('Saved in this browser'); } catch { setSaveStatus('Browser storage full — export a backup'); } }, 400);
    return () => clearTimeout(timer);
  }, [layout]);
  useEffect(() => {
    if (initial.saved || !import.meta.env.DEV) return;
    let cancelled = false;
    void fetch('/__layout').then(async response => response.ok ? parseLayout(await response.json()) : null).then(project => {
      if (!cancelled && project && !history.current.past.length && !layoutRef.current.objects.length) { layoutRef.current = project; setLayout(project); setSavedProject(JSON.stringify(project)); }
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [initial.saved]);
  const shortcutHandlers = useRef({ undo, redo, remove, duplicate, tool }); shortcutHandlers.current = { undo, redo, remove, duplicate, tool };
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.target instanceof HTMLElement && (event.target.matches('input, textarea, select') || event.target.isContentEditable)) return;
      if (event.key === 'Escape') { setPlacement(null); setHelp(false); setMobilePanel(null); return; }
      if (help) return;
      const h = shortcutHandlers.current; const command = event.ctrlKey || event.metaKey;
      if (command && event.key.toLowerCase() === 'z') { event.preventDefault(); if(event.shiftKey) h.redo(); else h.undo(); }
      else if (command && event.key.toLowerCase() === 'y') { event.preventDefault(); h.redo(); }
      else if (command && event.key.toLowerCase() === 'd') { event.preventDefault(); h.duplicate(); }
      else if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); h.remove(); }
      else if (event.key.toLowerCase() === 'd') h.duplicate();
      else if (event.key.toLowerCase() === 'w') h.tool('translate');
      else if (event.key.toLowerCase() === 'e') h.tool('rotate');
      else if (event.key.toLowerCase() === 'r') { if (placementRef.current) setPlacement(p => p ? { ...p, yaw: p.yaw + 90 } : null); else h.tool('scale'); }
      else if (event.key.toLowerCase() === 'g') setSettings(s => ({ ...s, snap: !s.snap }));
      else if (event.key.toLowerCase() === 'f') api.current?.focus();
    }
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, [help]);
  useEffect(() => () => clearTimeout(toastTimer.current), []);
  useEffect(() => {
    const save = () => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(layoutRef.current)); } catch {} };
    window.addEventListener('pagehide', save); return () => window.removeEventListener('pagehide', save);
  }, []);
  useEffect(() => {
    if (!help) return; const previous = helpFocus.current;
    helpDialog.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const trap = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return; const buttons = helpDialog.current?.querySelectorAll<HTMLButtonElement>('button'); if (!buttons?.length) return;
      if (event.shiftKey && document.activeElement === buttons[0]) { event.preventDefault(); buttons[buttons.length-1].focus(); }
      else if (!event.shiftKey && document.activeElement === buttons[buttons.length-1]) { event.preventDefault(); buttons[0].focus(); }
    };
    window.addEventListener('keydown', trap); return () => { window.removeEventListener('keydown', trap); previous?.focus(); };
  }, [help]);
  async function importFile(file?: File) {
    if (!file) return;
    try { if (file.size > 5 * 1024 * 1024) throw new Error('Choose a layout file smaller than 5 MB.'); const next = parseLayout(JSON.parse(await file.text())); replace(next); notify(`Loaded ${next.objects.length} objects. Undo restores your previous layout.`); }
    catch (error) { notify(error instanceof Error ? error.message : 'Couldn’t read this layout.'); }
    if (fileInput.current) fileInput.current.value = '';
  }
  async function saveProject() {
    setSavingProject(true); const snapshot = cloneLayout(layoutRef.current);
    try {
      const response = await fetch('/__layout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(snapshot) });
      const result = await response.json(); if (!response.ok) throw new Error(result.error || 'Couldn’t save to the project.');
      setSavedProject(JSON.stringify(snapshot)); notify('Saved to layouts/factory-layout.json. I can use this file to build the factory.');
    } catch (error) { notify(error instanceof Error ? error.message : 'Save failed. Export JSON to keep a backup.'); }
    finally { setSavingProject(false); }
  }
  const primary = layout.objects.find(o => o.id === selected[0]);
  const multiple = selected.length > 1;
  const active = multiple ? undefined : primary;
  const selectionLocked = layout.objects.some(o => selected.includes(o.id) && o.locked);
  function moveGroup(axis: number, value: number) {
    const current = layoutRef.current; const ids = new Set(selectedRef.current); const origin = current.objects.find(o => o.id === selectedRef.current[0]);
    if (!origin || current.objects.some(o => ids.has(o.id) && o.locked)) return;
    let delta = value - origin.position[axis];
    for (const o of current.objects) if (ids.has(o.id)) delta = Math.max(-1000-o.position[axis],Math.min(1000-o.position[axis],delta));
    change({ ...current, objects: current.objects.map(o => { if (!ids.has(o.id)) return o; const position = [...o.position] as Vec3; position[axis] += delta; return { ...o, position }; }) });
  }
  const filtered = ASSETS.filter(a => (category === 'All assets' || a.category === category) && `${a.label} ${a.category}`.toLowerCase().includes(query.toLowerCase()));
  const ready = status === 'ready'; const projectCurrent = savedProject === JSON.stringify(layout);
  const fieldEvents = { onBegin: begin, onEnd: end };
  function patchVector(property: 'position' | 'rotation' | 'scale', axis: number, value: number) {
    if (!active) return; const vector = [...active[property]] as Vec3; vector[axis] = value;
    if (property === 'scale' && uniform) vector.fill(value); updateObject(active.id, { [property]: vector });
  }
  return <div className={`layout-editor ${mobilePanel ? `panel-${mobilePanel}` : ''}`}>
    <header className="editor-header" inert={help}>
      <a className="editor-back" href="/" aria-label="Back to portfolio"><ArrowLeft size={17} /></a>
      <div className="editor-logo"><Box size={20} /><div><strong>Factory workshop</strong><span>LAYOUT EDITOR</span></div></div>
      <input className="layout-name" aria-label="Layout name" value={layout.name} maxLength={120} onFocus={begin} onBlur={end} onChange={e => change({ ...layoutRef.current, name: e.target.value })} />
      <span className="editor-save-status" role="status"><Check size={12} />{saveStatus}</span>
      <div className="editor-file-actions">
        <button title="Import a layout JSON file" onClick={() => fileInput.current?.click()}><Upload size={15} /><span>Import</span></button>
        <button title="Export the full editable layout" onClick={() => download(new Blob([JSON.stringify(layout, null, 2)], { type: 'application/json' }), `${filename(layout.name)}.json`)}><Download size={15} /><span>Export JSON</span></button>
        {import.meta.env.DEV && <button className="editor-primary" disabled={savingProject} onClick={() => void saveProject()}><Save size={15} /><span>{savingProject ? 'Saving…' : projectCurrent ? 'Saved to project' : 'Save to project'}</span></button>}
      </div>
      <input type="file" accept=".json,application/json" ref={fileInput} hidden onChange={e => void importFile(e.target.files?.[0])} />
    </header>
    <div className="editor-toolbar" aria-label="Layout tools" inert={help}>
      <div className="editor-tool-group">
        <button title="Undo (Ctrl/Cmd Z)" aria-label="Undo" disabled={!historyCount.undo} onClick={undo}><Undo2 size={17} /></button>
        <button title="Redo (Ctrl/Cmd Shift Z)" aria-label="Redo" disabled={!historyCount.redo} onClick={redo}><Redo2 size={17} /></button>
      </div>
      <div className="editor-tool-group" role="group" aria-label="Transform tools">
        {([['translate', Move, 'Move', 'W'], ['rotate', Rotate3D, 'Rotate', 'E'], ['scale', Scaling, 'Scale', 'R']] as const).map(([value, Icon, label, key]) => <button key={value} aria-pressed={!placement && settings.tool === value} disabled={!ready || (multiple && value !== 'translate')} title={`${label} (${key})`} onClick={() => tool(value)}><Icon size={16} /><span>{label}</span></button>)}
        <select aria-label="Transform space" disabled={multiple} value={multiple ? 'world' : settings.space} onChange={e => setSettings(s => ({ ...s, space: e.target.value as 'world' | 'local' }))}><option value="world">World</option><option value="local">Local</option></select>
      </div>
      <div className="editor-tool-group editor-snapping">
        <button aria-pressed={settings.snap} title="Toggle grid snapping (G)" onClick={() => setSettings(s => ({ ...s, snap: !s.snap }))}><Magnet size={16} /><span>Snap</span></button>
        <select aria-label="Grid snap size" value={settings.step} onChange={e => setSettings(s => ({ ...s, step: Number(e.target.value) }))}>{[.1,.25,.5,1,2].map(step => <option key={step} value={step}>{step} m</option>)}</select>
        <button aria-pressed={settings.angleSnap} title="Toggle rotation snapping" aria-label="Rotation snapping" onClick={() => setSettings(s => ({ ...s, angleSnap: !s.angleSnap }))}><RotateCcw size={15} /></button>
        <select aria-label="Rotation snap angle" value={settings.angle} onChange={e => setSettings(s => ({ ...s, angle: Number(e.target.value) }))}>{[15,30,45,90].map(angle => <option key={angle} value={angle}>{angle}°</option>)}</select>
      </div>
      <div className="editor-tool-group">
        <button aria-pressed={settings.grid} aria-label="Show grid" title="Show grid" onClick={() => setSettings(s => ({ ...s, grid: !s.grid }))}><Grid3X3 size={16} /></button>
        <button aria-pressed={settings.bounds} aria-label="Show object bounds" title="Show object bounds to check spacing" onClick={() => setSettings(s => ({ ...s, bounds: !s.bounds }))}><Box size={16} /></button>
      </div>
      <div className="editor-tool-group editor-mobile-panels"><button aria-label="Toggle asset panel" onClick={() => setMobilePanel(p => p === 'assets' ? null : 'assets')}><Layers size={17} />Assets</button><button aria-label="Toggle properties panel" onClick={() => setMobilePanel(p => p === 'inspector' ? null : 'inspector')}><SlidersHorizontal size={17} />Properties</button></div>
      <button className="editor-help-button" aria-label="Editor help" onClick={() => { helpFocus.current = document.activeElement as HTMLElement; setHelp(true); }}><HelpCircle size={17} /></button>
    </div>
    <div className="editor-workspace" inert={help}>
      <aside className="editor-library" aria-label="Asset library and scene objects">
        <div className="editor-panel-tabs"><button aria-pressed={tab === 'assets'} onClick={() => setTab('assets')}><Box size={15} />Assets <small>{ASSETS.length}</small></button><button aria-pressed={tab === 'scene'} onClick={() => setTab('scene')}><Layers size={15} />Scene <small>{layout.objects.length}</small></button><button className="editor-panel-close" aria-label="Close asset panel" onClick={() => setMobilePanel(null)}><X size={17} /></button></div>
        {tab === 'assets' ? <>
          <label className="asset-search"><Search size={15} /><input aria-label="Search assets" placeholder="Search the whole kit…" value={query} onChange={e => setQuery(e.target.value)} />{query && <button aria-label="Clear search" onClick={() => setQuery('')}><X size={13} /></button>}</label>
          <div className="asset-category"><select aria-label="Asset category" value={category} onChange={e => setCategory(e.target.value)}>{CATEGORIES.map(c => <option key={c}>{c}</option>)}</select><ChevronDown size={13} /><span>{filtered.length}</span></div>
          <div className="asset-grid">{filtered.map(asset => <button className={`asset-tile ${placement?.asset === asset.id ? 'active' : ''}`} key={asset.id} disabled={!ready} aria-label={`Place ${asset.label}`} title={asset.label} onClick={() => { setPlacement({ asset: asset.id, yaw: 0, scale: 1, height: 0 }); setMobilePanel(null); }}><img src={`/asset-previews/${asset.id}.png`} alt="" loading="lazy" draggable={false} /><span>{asset.label}</span></button>)}{!filtered.length && <p className="editor-empty-search">No matching assets.</p>}</div>
          <div className="library-credit">Kenney Factory Kit 3.0 <span>CC0</span></div>
        </> : <div className="scene-tree"><div className="scene-selection-summary"><span>{selected.length} selected</span><button disabled={!selected.length} onClick={() => selectIds([])}>Clear selection</button></div><p className="scene-selection-hint">Shift-click a range. Ctrl/⌘-click toggles.</p>{!layout.objects.length ? <div className="editor-empty"><Layers size={26} /><p>A clean slate.</p><small>Choose an asset to start your factory.</small></div> : layout.objects.map(object => <div key={object.id} className={`scene-row ${selected.includes(object.id) ? 'active' : ''} ${object.visible ? '' : 'hidden-object'}`}><label className="scene-checkbox"><input type="checkbox" aria-label={`Select ${object.name}`} checked={selected.includes(object.id)} onChange={() => selectScene(object.id,{ctrlKey:true})} /></label><button className="scene-select" aria-pressed={selected.includes(object.id)} onClick={e => selectScene(object.id,e)}><img src={`/asset-previews/${object.asset}.png`} alt="" loading="lazy" /><span>{object.name}</span></button><button aria-label={`${object.visible ? 'Hide' : 'Show'} ${object.name}`} title={object.visible ? 'Hide object' : 'Show object'} onClick={() => updateObject(object.id, { visible: !object.visible })}>{object.visible ? <Eye size={13} /> : <EyeOff size={13} />}</button><button aria-label={`${object.locked ? 'Unlock' : 'Lock'} ${object.name}`} title={object.locked ? 'Unlock object' : 'Lock object'} onClick={() => updateObject(object.id, { locked: !object.locked })}>{object.locked ? <Lock size={13} /> : <Unlock size={13} />}</button></div>)}</div>}
      </aside>
      <section className="editor-scene" aria-label="Factory layout workspace">
        <div className="editor-canvas" ref={host} />
        {status !== 'ready' && <div className="editor-loading" role="status">{status === 'loading' ? <><LoaderCircle size={25} className="spin" />Opening the workshop…</> : <>The 3D editor couldn’t start.<button onClick={() => setAttempt(n => n+1)}>Try again</button></>}</div>}
        <div className="editor-view-tools" aria-label="Camera views"><button disabled={!ready} onClick={() => api.current?.view('isometric')}>3D</button><button disabled={!ready} onClick={() => api.current?.view('top')}>Top</button><button disabled={!ready} onClick={() => api.current?.view('front')}>Front</button><span /><button disabled={!ready} title="Fit the whole layout" aria-label="Fit layout" onClick={() => api.current?.fit()}><Maximize size={15} /></button><button disabled={!selected.length || !ready} title="Focus selection (F)" aria-label="Focus selection" onClick={() => api.current?.focus()}><Focus size={15} /></button><button disabled={!ready} title="Save an image of this view" aria-label="Export view as PNG" onClick={() => { const url = api.current?.capture(); if (url) { const a = document.createElement('a'); a.href = url; a.download = `${filename(layout.name)}.png`; a.click(); } }}><Image size={15} /></button></div>
        {placement ? <div className="placement-bar"><MousePointer2 size={16} /><div><strong>{ASSETS.find(a => a.id === placement.asset)?.label}</strong><span>{placementReady ? 'Click the floor to place. R rotates. Esc finishes.' : 'Loading asset…'}</span></div><button aria-label="Finish placing" onClick={() => setPlacement(null)}><X size={17} /></button></div> : !layout.objects.length && ready && <div className="editor-welcome"><Box size={28} /><h1>Your factory.<br /><span>Your layout.</span></h1><p>Pick something from the asset library.<br />Place it, move it, make it yours.</p><button onClick={() => { replace(factoryReference()); notify('Loaded the factory’s editable asset placements. Undo returns to your blank floor.'); }}>Use current factory as a starting point</button></div>}
        {notice && <div className="editor-notice" role="status">{notice}<button aria-label="Dismiss notice" onClick={() => setNotice('')}><X size={14} /></button></div>}
      </section>
      <aside className="editor-inspector" aria-label="Layout properties">
        <div className="inspector-heading"><span>{placement ? 'PLACEMENT' : multiple ? 'MULTIPLE SELECTION' : active ? 'SELECTED OBJECT' : 'LAYOUT SETTINGS'}</span><button className="editor-panel-close" aria-label="Close properties panel" onClick={() => setMobilePanel(null)}><X size={17} /></button></div>
        <div className="inspector-scroll">
          {placement && <section className="inspector-section placement-settings"><img src={`/asset-previews/${placement.asset}.png`} alt="" /><strong>{ASSETS.find(a => a.id === placement.asset)?.label}</strong><p>Click the floor to stamp this asset.</p><NumericField label="Placement rotation" value={placement.yaw} step={settings.angleSnap ? settings.angle : 15} onChange={yaw => setPlacement(p => p ? { ...p, yaw } : null)} /><NumericField label="Placement scale" value={placement.scale} min={.01} max={100} step={.1} onChange={scale => setPlacement(p => p ? { ...p, scale } : null)} /><NumericField label="Placement elevation" value={placement.height} min={-1000} max={1000} step={settings.step} onChange={height => setPlacement(p => p ? { ...p, height } : null)} /><label className="editor-check"><input type="checkbox" checked={repeat} onChange={e => setRepeat(e.target.checked)} />Keep placing copies</label><button className="editor-primary inspector-wide" disabled={!placementReady} onClick={() => api.current?.placeAtCenter()}>Place at center</button><button className="inspector-wide editor-secondary" onClick={() => setPlacement(null)}>Finish placing <small>Esc</small></button></section>}
          {!placement && multiple && primary && <section className="inspector-section group-selection">
            <h2><Layers size={16} />{selected.length} objects selected</h2>
            <p className="inspector-tip">Drag any selected object or use the Move gizmo. The selection keeps its spacing.</p>
            {selectionLocked && <p className="inspector-tip">Unlock the selected objects to move them together.</p>}
            <div className="transform-fields"><div className="transform-label">Position<span>first selected object · meters</span></div><div className="axis-fields">{['X','Y','Z'].map((axis,i) => <NumericField key={`${selected.join(':')}-${axis}`} label={`Group position ${axis}`} compact axis={axis} value={primary.position[i]} disabled={selectionLocked} min={-1000} max={1000} step={settings.step} onChange={value => moveGroup(i,value)} {...fieldEvents} />)}</div></div>
            {dimensions && <p className="object-size">Bounds: {dimensions.map(v => v.toFixed(2)).join(' × ')} m</p>}
            <button className="inspector-wide editor-secondary" onClick={() => selectIds([])}>Clear selection</button>
          </section>}
          {!placement && active ? <>
            <section className="inspector-section object-details"><div className="selected-asset"><img src={`/asset-previews/${active.asset}.png`} alt="" /><div><small>{ASSETS.find(a => a.id === active.asset)?.category}</small><code>{active.asset}</code></div></div><label className="editor-field">Object name<input aria-label="Object name" value={active.name} maxLength={120} onFocus={begin} onBlur={end} onChange={e => updateObject(active.id, { name: e.target.value })} /></label><div className="object-actions"><button aria-label="Duplicate selected object" title="Duplicate (D)" onClick={duplicate}><Copy size={15} /></button><button aria-pressed={active.locked} aria-label="Lock selected object" onClick={() => updateObject(active.id, { locked: !active.locked })}>{active.locked ? <Lock size={15} /> : <Unlock size={15} />}</button><button aria-pressed={!active.visible} aria-label="Hide selected object" onClick={() => updateObject(active.id, { visible: !active.visible })}>{active.visible ? <Eye size={15} /> : <EyeOff size={15} />}</button><button disabled={active.locked} aria-label="Delete selected object" onClick={remove}><Trash2 size={15} /></button></div></section>
            <section className="inspector-section"><h2>Transform {active.locked && <Lock size={12} />}</h2>{(['position','rotation','scale'] as const).map(property => <div className="transform-fields" key={property}><div className="transform-label">{property}<span>{property === 'rotation' ? 'degrees' : property === 'position' ? 'meters' : <button aria-pressed={uniform} aria-label="Uniform scale" title="Link all three scale axes" onClick={() => setUniform(v => !v)}><Lock size={11} />Link axes</button>}</span></div><div className="axis-fields">{['X','Y','Z'].map((axis,i) => <NumericField key={`${active.id}-${property}-${axis}`} label={`${property[0].toUpperCase()+property.slice(1)} ${axis}`} compact axis={axis} value={active[property][i]} min={property === 'scale' ? .01 : -1000} max={property === 'scale' ? 100 : property === 'rotation' ? 360000 : 1000} disabled={active.locked} step={property === 'rotation' ? settings.angle : property === 'scale' ? .1 : settings.step} onChange={value => patchVector(property,i,value)} {...fieldEvents} />)}</div></div>)}<button className="inspector-wide editor-secondary" disabled={active.locked || !active.visible || !ready} onClick={() => api.current?.ground()}><Download size={13} />Rest on floor</button>{dimensions && <p className="object-size">Bounds: {dimensions.map(v => v.toFixed(2)).join(' × ')} m</p>}</section>
            <section className="inspector-section"><h2>How it should work</h2><label className="editor-field">Station role<select aria-label="Station role" value={active.role} onChange={e => updateObject(active.id, { role: e.target.value as LayoutObject['role'] })}>{ROLES.map(role => <option key={role}>{role}</option>)}</select></label><label className="editor-field">Notes<textarea aria-label="Object behavior notes" value={active.notes} maxLength={10000} placeholder="e.g. Pick boxes up here, drop them on the next belt." onFocus={begin} onBlur={end} onChange={e => updateObject(active.id, { notes: e.target.value })} /></label><p className="inspector-tip">Roles and notes are saved with the layout so I can wire up your intended flow.</p></section>
          </> : !placement && !multiple && <div className="inspector-empty"><MousePointer2 size={22} /><p>Select an object to edit it.</p><small>Click in the scene or use the Scene list.</small></div>}
          <section className="inspector-section floor-settings"><h2>The room</h2><div className="floor-dimensions"><NumericField label="Floor width" value={layout.floor.width} min={4} max={100} step={1} onChange={width => change({ ...layoutRef.current, floor: { ...layoutRef.current.floor, width } })} {...fieldEvents} /><NumericField label="Floor depth" value={layout.floor.depth} min={4} max={100} step={1} onChange={depth => change({ ...layoutRef.current, floor: { ...layoutRef.current.floor, depth } })} {...fieldEvents} /></div><label className="floor-color">Floor color<input type="color" aria-label="Floor color" value={layout.floor.color} onFocus={begin} onBlur={end} onChange={e => change({ ...layoutRef.current, floor: { ...layoutRef.current.floor, color: e.target.value } })} /></label><label className="editor-field">Layout notes<textarea aria-label="Layout notes" value={layout.notes} maxLength={10000} placeholder="Describe the route and what you want to happen." onFocus={begin} onBlur={end} onChange={e => change({ ...layoutRef.current, notes: e.target.value })} /></label><button className="inspector-wide editor-secondary" onClick={() => { replace(factoryReference()); notify('Reference layout loaded. Undo restores your work.'); }}><Layers size={14} />Load factory reference</button><button className="inspector-wide editor-secondary" onClick={() => { replace({ ...emptyLayout(), floor: layout.floor }); notify('Floor cleared. Undo restores your layout.'); }}><Trash2 size={14} />Clear floor</button></section>
        </div>
      </aside>
    </div>
    <footer className="editor-footer" inert={help}><span><i />{layout.objects.length} objects{selected.length > 1 ? ` · ${selected.length} selected` : ''}<span className="editor-footer-extra"> · {layout.floor.width} × {layout.floor.depth} m floor</span></span><span>{placement ? 'Click to place · R rotate · Esc finish' : 'Drag to move · Right-drag orbit · Shift + right-drag pan · Scroll zoom'}</span><span className="editor-footer-extra">{settings.snap ? `Snapping ${settings.step} m` : 'Free placement'}</span></footer>
    {help && <div className="editor-help-backdrop" onClick={() => setHelp(false)}><section className="editor-help" ref={helpDialog} role="dialog" aria-modal="true" aria-labelledby="editor-help-title" onClick={e => e.stopPropagation()}><button autoFocus className="editor-help-close" aria-label="Close help" onClick={() => setHelp(false)}><X size={19} /></button><h2 id="editor-help-title">Make room for your ideas.</h2><p>All 143 assets are here at their original proportions.</p><dl><dt>Place</dt><dd>Pick an asset, then click the floor. Keep placing copies is ideal for belts and walls. <kbd>R</kbd> turns the preview; <kbd>Esc</kbd> finishes.</dd><dt>Arrange</dt><dd>Click or drag an object. Use Move <kbd>W</kbd>, Rotate <kbd>E</kbd>, Scale <kbd>R</kbd>, or type exact values in Properties. Use Top view and optional snapping to align modules.</dd><dt>Look around</dt><dd>Right-drag to orbit, Shift + right-drag to pan, scroll to zoom. Touch: drag empty space to orbit, use two fingers to pan and zoom. <kbd>F</kbd> focuses the selection.</dd><dt>Repeat & revise</dt><dd><kbd>D</kbd> duplicates; Delete removes. Ctrl/Cmd + Z undoes; Shift + Ctrl/Cmd + Z redoes. Scene lets you select, hide, and lock objects. Check multiple entries, Shift-click a range, or Ctrl/Cmd-click to toggle entries. Drag any selected object or use Move to move the selection together, keeping its spacing.</dd><dt>Hand it back</dt><dd>The browser autosaves. {import.meta.env.DEV ? <>Use <strong>Save to project</strong> to save a layout I can read, or export JSON for a portable backup.</> : <>Use <strong>Export JSON</strong>, then attach the file in this chat so I can build the factory around your layout.</>} Add station roles and behavior notes where helpful. Export PNG saves the current view.</dd></dl><button className="editor-primary" onClick={() => setHelp(false)}>Start arranging</button></section></div>}
  </div>;
}

function NumericField({ label, value, onChange, onBegin, onEnd, step = .5, min = -1000, max = 1000, disabled, compact, axis }: { label: string; value: number; onChange(value: number): void; onBegin?(): void; onEnd?(): void; step?: number; min?: number; max?: number; disabled?: boolean; compact?: boolean; axis?: string }) {
  const [draft, setDraft] = useState(String(Number(value.toFixed(4)))); const editing = useRef(false);
  useEffect(() => { if (!editing.current) setDraft(String(Number(value.toFixed(4)))); }, [value]);
  return <label className={`editor-number ${compact ? 'compact' : ''} ${axis ? `axis-${axis.toLowerCase()}` : ''}`}><span>{axis || label}</span><input type="number" aria-label={label} value={draft} min={min} max={max} step={step} disabled={disabled} onFocus={() => { editing.current = true; onBegin?.(); }} onBlur={() => { editing.current = false; setDraft(String(Number(value.toFixed(4)))); onEnd?.(); }} onKeyDown={e => { if(e.key === 'Enter') e.currentTarget.blur(); }} onChange={e => { setDraft(e.target.value); const next = e.target.valueAsNumber; if (Number.isFinite(next) && next >= min && next <= max) onChange(next); }} /></label>;
}
