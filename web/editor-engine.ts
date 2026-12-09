import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { Layout, LayoutObject, Vec3 } from './layout';

export type Tool = 'translate' | 'rotate' | 'scale';
export type EditorSettings = { tool: Tool; snap: boolean; step: number; angleSnap: boolean; angle: number; grid: boolean; bounds: boolean; space: 'world' | 'local' };
export type Placement = { asset: string; yaw: number; scale: number; height: number };
type Transform = Pick<LayoutObject, 'position' | 'rotation' | 'scale'>;
export type TransformChange = { id: string } & Partial<Transform>;
type MoveState = { positions: Map<string, Vec3>; origin: THREE.Vector3 };
type Callbacks = {
  select(ids: string[]): void; begin(): void; change(changes: TransformChange[]): void; end(): void;
  place(asset: string, transform: Transform): void; info(size: Vec3 | null): void;
  placementReady(ready: boolean): void; error(message: string): void;
};
export type EditorAPI = {
  sync(layout: Layout): Promise<void>; select(ids: string[]): void; settings(settings: EditorSettings): void;
  placement(placement: Placement | null): Promise<void>; placeAtCenter(): void; ground(): void;
  view(view: 'isometric' | 'top' | 'front'): void; fit(): void; focus(): void; capture(): string; dispose(): void;
};
const FLOOR_Y = .18;
const degrees = (value: number) => THREE.MathUtils.radToDeg(value);
const radians = (value: number) => THREE.MathUtils.degToRad(value);
const tuple = (v: THREE.Vector3): Vec3 => [v.x, v.y, v.z];

export function createEditor(host: HTMLElement, callbacks: Callbacks): EditorAPI {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
  const gl = renderer.getContext(); const debug = gl.getExtension('WEBGL_debug_renderer_info');
  const software = debug ? /SwiftShader|llvmpipe|Software/i.test(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : false;
  renderer.setPixelRatio(software ? .75 : Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = !software; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1;
  renderer.setClearColor('#f1f2f6');
  const canvas = renderer.domElement; canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', 'Factory layout canvas. Click an asset, then click the floor to place it. Drag objects to move them.');
  host.append(canvas);
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-14, 14, 10, -10, .1, 500);
  camera.position.set(22, 26, 32);
  const orbit = new OrbitControls(camera, canvas);
  orbit.target.set(0, .5, 0); orbit.enableDamping = true; orbit.dampingFactor = .2;
  orbit.mouseButtons.LEFT = null; orbit.mouseButtons.RIGHT = THREE.MOUSE.ROTATE; orbit.mouseButtons.MIDDLE = THREE.MOUSE.PAN;
  orbit.minZoom = .15; orbit.maxZoom = 20; orbit.maxPolarAngle = Math.PI / 2 - .01; orbit.update();
  const gizmo = new TransformControls(camera, canvas); gizmo.setSize(.8);
  const gizmoHelper = gizmo.getHelper(); scene.add(gizmoHelper);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xb5a2cf, 2));
  const sun = new THREE.DirectionalLight(0xfff5ef, 2.8); sun.position.set(-8, 18, 10); sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024); sun.shadow.camera.left = -30; sun.shadow.camera.right = 30;
  sun.shadow.camera.top = 30; sun.shadow.camera.bottom = -30; sun.shadow.normalBias = .03; scene.add(sun);
  const rim = new THREE.DirectionalLight(0xd5eeff, 1); rim.position.set(6, 10, -10); scene.add(rim);
  const pmrem = new THREE.PMREMGenerator(renderer); const room = new RoomEnvironment();
  const environment = pmrem.fromScene(room, .04); scene.environment = environment.texture; scene.environmentIntensity = .45;
  room.dispose(); pmrem.dispose();
  const floorMaterial = new THREE.MeshStandardMaterial({ color: '#d4c8e5', roughness: .9 });
  const floor = new THREE.Mesh(new THREE.BoxGeometry(1, .35, 1), floorMaterial);
  floor.position.y = FLOOR_Y - .2; floor.receiveShadow = true; scene.add(floor);
  const objects = new THREE.Group(); scene.add(objects);
  const outlines = new THREE.Group(); scene.add(outlines);
  const selectionBounds = new THREE.Box3();
  const selectionBox = new THREE.Box3Helper(selectionBounds, 0x7953dd); selectionBox.visible = false; scene.add(selectionBox);
  const selectionOutlines = new THREE.Group(); scene.add(selectionOutlines);
  const selectionHelpers = new Map<string, THREE.BoxHelper>();
  const groupPivot = new THREE.Object3D(); scene.add(groupPivot);
  let grid: THREE.LineSegments | null = null;
  let gridKey = '';
  let settings: EditorSettings = { tool: 'translate', snap: false, step: .5, angleSnap: false, angle: 90, grid: true, bounds: false, space: 'world' };
  let document: Layout | null = null; let selected: string[] = []; let placement: Placement | null = null;
  let gizmoMove: MoveState | null = null;
  let ghost: THREE.Object3D | null = null; let ghostBottom = 0; let ghostVersion = 0;
  let disposed = false; let dirty = true; let frame = 0; let extent = 28; let syncVersion = 0;
  const meshes = new Map<string, THREE.Object3D>(); const definitions = new Map<string, LayoutObject>();
  const loader = new GLTFLoader(); const models = new Map<string, Promise<THREE.Object3D>>();
  async function load(asset: string) {
    let promise = models.get(asset);
    if (!promise) {
      promise = loader.loadAsync(`/models/${asset}.glb`).then(gltf => {
        gltf.scene.traverse(object => {
          if (object instanceof THREE.Mesh) {
            object.castShadow = true; object.receiveShadow = true;
            const materials = Array.isArray(object.material) ? object.material : [object.material];
            for (const material of materials) if (material instanceof THREE.MeshStandardMaterial) {
              material.roughness = material.transparent ? .16 : .65;
              if (material.transparent) { material.opacity = .28; material.depthWrite = false; }
            }
          }
        });
        if (disposed) disposeObject(gltf.scene);
        return gltf.scene;
      }).catch(error => { models.delete(asset); throw error; });
      models.set(asset, promise);
    }
    return promise;
  }
  function invalidate() { dirty = true; }
  function transformOf(object: THREE.Object3D): Transform {
    return { position: tuple(object.position), rotation: [degrees(object.rotation.x), degrees(object.rotation.y), degrees(object.rotation.z)], scale: tuple(object.scale) };
  }
  function applyTransform(object: THREE.Object3D, value: Transform) {
    object.position.fromArray(value.position); object.rotation.set(...value.rotation.map(radians) as Vec3); object.scale.fromArray(value.scale);
    object.updateMatrixWorld(true);
  }
  function updateOutline() {
    selectionBounds.makeEmpty();
    const highlighted = new Set(selected.length > 1 ? selected : []);
    for (const [id, helper] of selectionHelpers) if (!highlighted.has(id)) { helper.removeFromParent(); helper.geometry.dispose(); (helper.material as THREE.Material).dispose(); selectionHelpers.delete(id); }
    for (const id of selected) {
      const object = meshes.get(id); if (!object) continue;
      object.updateMatrixWorld(true);
      if (object.visible) selectionBounds.expandByObject(object);
      if (selected.length > 1) {
        let helper = selectionHelpers.get(id);
        if (!helper) { helper = new THREE.BoxHelper(object, 0x7953dd); selectionHelpers.set(id, helper); selectionOutlines.add(helper); }
        helper.setFromObject(object); helper.visible = object.visible;
      }
    }
    selectionBox.visible = !selectionBounds.isEmpty();
    callbacks.info(selectionBox.visible ? tuple(selectionBounds.getSize(new THREE.Vector3())) : null);
    if (settings.bounds) {
      clearOutlines();
      for (const mesh of meshes.values()) if (mesh.visible) outlines.add(new THREE.BoxHelper(mesh, 0xb3a2d5));
    }
    invalidate();
  }
  function refreshSelection() {
    const object = meshes.get(selected[0]);
    const complete = selected.every(id => meshes.has(id));
    const visible = selected.some(id => meshes.get(id)?.visible);
    const locked = selected.some(id => definitions.get(id)?.locked);
    const multiple = selected.length > 1;
    if (multiple && object && !gizmo.dragging && !drag) groupPivot.position.copy(object.position);
    gizmo.setMode(multiple ? 'translate' : settings.tool); gizmo.setSpace(multiple ? 'world' : settings.space);
    if (object && complete && visible && !locked && !placement) { gizmo.attach(multiple ? groupPivot : object); gizmoHelper.visible = true; }
    else { gizmo.detach(); gizmoHelper.visible = false; }
    updateOutline();
  }
  function beginMove(): MoveState | null {
    const object = meshes.get(selected[0]);
    if (!object || selected.some(id => !meshes.has(id) || definitions.get(id)?.locked)) return null;
    return { positions: new Map(selected.map(id => [id, tuple(meshes.get(id)!.position)])), origin: object.position.clone() };
  }
  function moveSelection(start: MoveState, delta: THREE.Vector3) {
    // Clamp the shared movement, rather than individual objects, to preserve every offset.
    for (const position of start.positions.values()) for (let axis=0;axis<3;axis++) delta.setComponent(axis, THREE.MathUtils.clamp(delta.getComponent(axis), -1000-position[axis], 1000-position[axis]));
    const changes: TransformChange[] = [];
    for (const [id, position] of start.positions) {
      const object = meshes.get(id); if (!object) continue;
      object.position.fromArray(position).add(delta); object.updateMatrixWorld(true);
      changes.push({ id, position: tuple(object.position) });
    }
    groupPivot.position.copy(start.origin).add(delta);
    callbacks.change(changes); updateOutline();
  }
  function rebuildGrid() {
    const key = `${document?.floor.width ?? 20}:${document?.floor.depth ?? 16}:${settings.step}`;
    if (key === gridKey) return; gridKey = key;
    if (grid) { grid.removeFromParent(); grid.geometry.dispose(); const materials = Array.isArray(grid.material) ? grid.material : [grid.material]; materials.forEach(m => m.dispose()); }
    const width = document?.floor.width ?? 20; const depth = document?.floor.depth ?? 16;
    const points: number[] = []; const colors: number[] = [];
    const major = new THREE.Color('#a397b7'); const minor = new THREE.Color('#b9aaca');
    const line = (a: Vec3, b: Vec3, central: boolean) => { points.push(...a, ...b); const color = central ? major : minor; colors.push(color.r,color.g,color.b,color.r,color.g,color.b); };
    for (let i = -Math.floor(width / 2 / settings.step); i <= Math.floor(width / 2 / settings.step); i++) line([i*settings.step,0,-depth/2],[i*settings.step,0,depth/2],i===0);
    for (let i = -Math.floor(depth / 2 / settings.step); i <= Math.floor(depth / 2 / settings.step); i++) line([-width/2,0,i*settings.step],[width/2,0,i*settings.step],i===0);
    const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3)); geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    grid = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ vertexColors: true }));
    grid.position.y = FLOOR_Y + .006; grid.visible = settings.grid; scene.add(grid); invalidate();
  }
  function clearOutlines() {
    for (const helper of [...outlines.children]) { (helper as THREE.BoxHelper).geometry.dispose(); ((helper as THREE.BoxHelper).material as THREE.Material).dispose(); }
    outlines.clear();
  }
  function resize() {
    if (!host.clientWidth || !host.clientHeight) return;
    renderer.setSize(host.clientWidth, host.clientHeight, false);
    const aspect = host.clientWidth / host.clientHeight;
    const vertical = Math.max(extent * .68, extent / aspect);
    camera.left = -vertical * aspect / 2; camera.right = vertical * aspect / 2; camera.top = vertical / 2; camera.bottom = -vertical / 2;
    camera.updateProjectionMatrix(); invalidate();
  }
  function clearGhost() {
    if (!ghost) return;
    ghost.removeFromParent(); ghost.traverse(o => { if (o instanceof THREE.Mesh) { const mats = Array.isArray(o.material) ? o.material : [o.material]; mats.forEach(m => m.dispose()); } }); ghost = null;
  }
  function snap(value: number) { return settings.snap ? Math.round(value / settings.step) * settings.step : value; }
  function prepareGhost() {
    if (!ghost || !placement) return;
    ghost.scale.setScalar(placement.scale); ghost.rotation.y = radians(placement.yaw);
    ghost.position.y = FLOOR_Y - ghostBottom * placement.scale + placement.height;
    ghost.position.clampScalar(-1000, 1000); invalidate();
  }
  const raycaster = new THREE.Raycaster(); const pointer = new THREE.Vector2();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -FLOOR_Y); const intersection = new THREE.Vector3();
  let down: { x: number; y: number } | null = null;
  let drag: { start: MoveState; offset: THREE.Vector3; pointerId: number } | null = null;
  function cast(event: PointerEvent) {
    const rect = canvas.getBoundingClientRect(); pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
    camera.updateMatrixWorld(); objects.updateMatrixWorld(true); raycaster.setFromCamera(pointer, camera);
  }
  function picked() {
    const hit = raycaster.intersectObjects([...meshes.values()].filter(m => m.visible), true)[0];
    if (!hit) return null;
    let object: THREE.Object3D | null = hit.object;
    while (object && !object.userData.layoutId) object = object.parent;
    return object?.userData.layoutId as string | null;
  }
  function pointerDown(event: PointerEvent) {
    if (event.button !== 0) return;
    canvas.focus({ preventScroll: true }); down = { x: event.clientX, y: event.clientY }; cast(event);
    if (placement || gizmo.axis !== null) return;
    const id = picked();
    if (event.shiftKey || event.ctrlKey || event.metaKey) {
      if (id) { selected = selected.includes(id) ? selected.filter(value => value !== id) : [...selected,id]; callbacks.select([...selected]); refreshSelection(); }
      event.stopImmediatePropagation(); return;
    }
    if (!id || !selected.includes(id)) { selected = id ? [id] : []; callbacks.select([...selected]); }
    refreshSelection();
    if (!id || (selected.length === 1 && settings.tool !== 'translate')) return;
    const start = beginMove(); if (!start || !raycaster.ray.intersectPlane(plane, intersection)) return;
    callbacks.begin();
    drag = { start, offset: start.origin.clone().sub(intersection), pointerId: event.pointerId };
    orbit.enabled = false; gizmo.enabled = false; canvas.setPointerCapture(event.pointerId); canvas.style.cursor = 'grabbing';
    event.stopImmediatePropagation(); event.preventDefault();
  }
  function pointerMove(event: PointerEvent) {
    cast(event);
    if (placement && ghost && raycaster.ray.intersectPlane(plane, intersection)) {
      ghost.position.x = snap(intersection.x); ghost.position.z = snap(intersection.z); prepareGhost(); return;
    }
    if (!drag || !raycaster.ray.intersectPlane(plane, intersection)) return;
    const next = new THREE.Vector3(snap(intersection.x + drag.offset.x), drag.start.origin.y, snap(intersection.z + drag.offset.z));
    moveSelection(drag.start, next.sub(drag.start.origin));
    event.stopImmediatePropagation(); event.preventDefault();
  }
  function finishDrag() {
    if (!drag) return;
    const pointerId = drag.pointerId; drag = null; orbit.enabled = true; gizmo.enabled = true;
    if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
    callbacks.end(); canvas.style.cursor = placement ? 'crosshair' : 'grab'; invalidate();
  }
  function placeGhost() {
    if (!ghost || !placement) return;
    callbacks.place(placement.asset, transformOf(ghost)); invalidate();
  }
  function pointerUp(event: PointerEvent) {
    if (drag) { finishDrag(); down = null; event.stopImmediatePropagation(); return; }
    if (event.button === 0 && placement && down && Math.hypot(event.clientX - down.x, event.clientY - down.y) < 6) {
      cast(event); if (ghost && raycaster.ray.intersectPlane(plane, intersection)) { ghost.position.x = snap(intersection.x); ghost.position.z = snap(intersection.z); prepareGhost(); placeGhost(); }
    }
    down = null;
  }
  function pointerCancel() { finishDrag(); if (gizmo.dragging) gizmo.pointerUp(null); down = null; }
  canvas.addEventListener('pointerdown', pointerDown, true); canvas.addEventListener('pointermove', pointerMove, true);
  canvas.addEventListener('pointerup', pointerUp, true); canvas.addEventListener('pointercancel', pointerCancel); canvas.addEventListener('lostpointercapture', pointerCancel);
  orbit.addEventListener('change', invalidate);
  gizmo.addEventListener('change', invalidate);
  gizmo.addEventListener('dragging-changed', event => {
    orbit.enabled = !event.value;
    if (event.value) { gizmoMove = selected.length > 1 ? beginMove() : null; callbacks.begin(); }
    else { callbacks.end(); gizmoMove = null; refreshSelection(); }
  });
  gizmo.addEventListener('objectChange', () => {
    if (!gizmo.object || !selected.length) return;
    if (gizmoMove) { moveSelection(gizmoMove, groupPivot.position.clone().sub(gizmoMove.origin)); return; }
    gizmo.object.scale.clampScalar(.01, 100); gizmo.object.position.clampScalar(-1000, 1000);
    callbacks.change([{ id: selected[0], ...transformOf(gizmo.object) }]); updateOutline();
  });
  const observer = new ResizeObserver(resize); observer.observe(host); resize(); rebuildGrid();
  function tick() { if (disposed) return; frame = requestAnimationFrame(tick); orbit.update(); if (dirty) { renderer.render(scene, camera); dirty = false; } }
  frame = requestAnimationFrame(tick);
  const api: EditorAPI = {
    async sync(layout) {
      const version = ++syncVersion; document = layout;
      floor.scale.set(layout.floor.width, 1, layout.floor.depth); floorMaterial.color.set(layout.floor.color); rebuildGrid();
      const ids = new Set(layout.objects.map(o => o.id));
      for (const [id, object] of meshes) if (!ids.has(id)) { object.removeFromParent(); meshes.delete(id); definitions.delete(id); }
      await Promise.all(layout.objects.map(async value => {
        definitions.set(value.id, value);
        let object = meshes.get(value.id);
        if (object && object.userData.asset !== value.asset) { object.removeFromParent(); meshes.delete(value.id); object = undefined; }
        if (!object) {
          try {
            const source = await load(value.asset);
            if (disposed || version !== syncVersion) return;
            object = source.clone(true); object.userData.layoutId = value.id; object.userData.asset = value.asset; meshes.set(value.id, object); objects.add(object);
          } catch { if (version === syncVersion) callbacks.error(`Couldn’t load ${value.asset}. Try choosing it again.`); return; }
        }
        if (version !== syncVersion) return;
        applyTransform(object, value); object.visible = value.visible; object.name = value.name;
      }));
      if (version === syncVersion && !disposed) refreshSelection();
    },
    select(ids) { selected = [...ids]; refreshSelection(); },
    settings(value) {
      const stepChanged = settings.step !== value.step; settings = value;
      gizmo.setMode(value.tool); gizmo.setSpace(value.space);
      gizmo.setTranslationSnap(value.snap ? value.step : null); gizmo.setRotationSnap(value.angleSnap ? radians(value.angle) : null); gizmo.setScaleSnap(value.snap ? .1 : null);
      if (stepChanged) rebuildGrid(); if (grid) grid.visible = value.grid;
      clearOutlines(); refreshSelection();
    },
    async placement(value) {
      if (value && ghost && placement?.asset === value.asset) { placement = value; prepareGhost(); callbacks.placementReady(true); return; }
      const version = ++ghostVersion; placement = value; callbacks.placementReady(false);
      clearGhost(); refreshSelection(); canvas.style.cursor = value ? 'crosshair' : 'grab';
      if (!value) { invalidate(); return; }
      try {
        const source = await load(value.asset); if (disposed || version !== ghostVersion) return;
        ghost = source.clone(true); ghostBottom = new THREE.Box3().setFromObject(ghost).min.y;
        ghost.traverse(o => {
          if (o instanceof THREE.Mesh) {
            const materials = Array.isArray(o.material) ? o.material : [o.material];
            const transparent = materials.map(m => { const copy = m.clone(); copy.transparent = true; copy.opacity = .5; copy.depthWrite = false; return copy; });
            o.material = Array.isArray(o.material) ? transparent : transparent[0]; o.castShadow = false;
          }
        });
        ghost.position.x = snap(orbit.target.x); ghost.position.z = snap(orbit.target.z); scene.add(ghost); prepareGhost(); callbacks.placementReady(true);
      } catch { if (version === ghostVersion) callbacks.error(`Couldn’t load ${value.asset}.`); }
    },
    placeAtCenter() { if (ghost) { ghost.position.x = snap(orbit.target.x); ghost.position.z = snap(orbit.target.z); prepareGhost(); placeGhost(); } },
    ground() {
      const object = selected.length === 1 ? meshes.get(selected[0]) : undefined; if (!object || definitions.get(selected[0])?.locked) return;
      callbacks.begin(); object.updateMatrixWorld(true); const bounds = new THREE.Box3().setFromObject(object);
      object.position.y += FLOOR_Y - bounds.min.y; callbacks.change([{ id: selected[0], ...transformOf(object) }]); callbacks.end(); updateOutline();
    },
    view(view) {
      const offset = view === 'top' ? new THREE.Vector3(0, 45, .001) : view === 'front' ? new THREE.Vector3(0, 6, 40) : new THREE.Vector3(22, 26, 32);
      camera.position.copy(orbit.target).add(offset); camera.up.set(0, 1, 0); orbit.update(); invalidate();
    },
    fit() {
      objects.updateMatrixWorld(true); const bounds = new THREE.Box3().setFromObject(floor);
      for (const mesh of meshes.values()) if (mesh.visible) bounds.expandByObject(mesh);
      const sphere = bounds.getBoundingSphere(new THREE.Sphere()); extent = Math.max(8, sphere.radius * 2.15);
      const direction = camera.position.clone().sub(orbit.target).normalize(); orbit.target.copy(sphere.center);
      camera.position.copy(sphere.center).addScaledVector(direction, 55); camera.zoom = 1; resize(); orbit.update();
    },
    focus() {
      const bounds = new THREE.Box3();
      for (const id of selected) { const object = meshes.get(id); if (object?.visible) { object.updateMatrixWorld(true); bounds.expandByObject(object); } }
      if (bounds.isEmpty()) return; const sphere = bounds.getBoundingSphere(new THREE.Sphere());
      const direction = camera.position.clone().sub(orbit.target).normalize(); orbit.target.copy(sphere.center); camera.position.copy(sphere.center).addScaledVector(direction, 45);
      camera.zoom = Math.min(8, extent * .2 / Math.max(sphere.radius, .5)); camera.updateProjectionMatrix(); orbit.update(); invalidate();
    },
    capture() {
      const selectedVisible = selectionBox.visible; const gizmoVisible = gizmoHelper.visible; const ghostVisible = ghost?.visible;
      selectionBox.visible = false; selectionOutlines.visible = false; gizmoHelper.visible = false; outlines.visible = false; if (ghost) ghost.visible = false;
      renderer.render(scene, camera); const url = canvas.toDataURL('image/png');
      selectionBox.visible = selectedVisible; selectionOutlines.visible = true; gizmoHelper.visible = gizmoVisible; outlines.visible = true; if (ghost) ghost.visible = ghostVisible!; invalidate(); return url;
    },
    dispose() {
      disposed = true; cancelAnimationFrame(frame); observer.disconnect(); finishDrag(); clearGhost(); orbit.dispose(); gizmo.dispose();
      canvas.removeEventListener('pointerdown', pointerDown, true); canvas.removeEventListener('pointermove', pointerMove, true); canvas.removeEventListener('pointerup', pointerUp, true);
      canvas.removeEventListener('pointercancel', pointerCancel); canvas.removeEventListener('lostpointercapture', pointerCancel);
      disposeObject(scene); models.forEach(promise => { void promise.then(disposeObject).catch(() => {}); }); environment.dispose(); renderer.dispose(); canvas.remove();
      if (import.meta.env.DEV) delete (window as any).__layoutEditor;
    },
  };
  if (import.meta.env.DEV) (window as any).__layoutEditor = {
    state: () => ({ objects: document?.objects ?? [], selected: selected[0] ?? null, selection: [...selected], placement, settings, loaded: meshes.size }),
    moveHandle(axis: 'X' | 'Y' | 'Z') {
      const factor = (camera.top-camera.bottom)/camera.zoom*.8/4;
      const point = gizmo.object?.position.clone() ?? new THREE.Vector3(); point.setComponent({X:0,Y:1,Z:2}[axis],point.getComponent({X:0,Y:1,Z:2}[axis])+factor*.5);
      camera.updateMatrixWorld(); point.project(camera); const rect=canvas.getBoundingClientRect();return {x:rect.left+(point.x+1)/2*rect.width,y:rect.top+(1-point.y)/2*rect.height};
    },
    project(x: number, y: number, z: number) { camera.updateMatrixWorld(); const v = new THREE.Vector3(x,y,z).project(camera); const rect = canvas.getBoundingClientRect(); return { x: rect.left + (v.x+1)/2*rect.width, y: rect.top + (1-v.y)/2*rect.height }; },
  };
  return api;
}

function disposeObject(object: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>(); const materials = new Set<THREE.Material>(); const textures = new Set<THREE.Texture>();
  object.traverse(o => { if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) { geometries.add(o.geometry); for (const mat of Array.isArray(o.material) ? o.material : [o.material]) { materials.add(mat); for (const value of Object.values(mat)) if (value instanceof THREE.Texture) textures.add(value); } } });
  geometries.forEach(g => g.dispose()); materials.forEach(m => m.dispose()); textures.forEach(t => t.dispose());
}
