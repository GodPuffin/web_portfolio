import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
// The physics WebAssembly ships as its own file and is ready once this import resolves. The SIMD build steps the
// physics faster and needs WebAssembly SIMD: Chrome 91, Firefox 89, Safari 16.4 or later.
import RAPIER from '@dimforge/rapier3d-simd';
import approved from './approved-layout.json';
import { parseLayout } from './layout';
import { atlas, claimFactoryModels, factoryModels, garageProps, modelPath } from './factory-assets';
import { CraneRope } from './crane-rope';
import { FactoryLights } from './factory-lights';
import { FactoryPost, contactShadow, floorTexture, glassMaterial, qualities, tileSlabSides, type Quality } from './factory-look';

export interface FactoryOptions { paused: boolean; speed: number; theme: 'light' | 'dark' }
export interface FactoryAPI {
  dispose(): void;
  /** Starts the assembly intro. Until then the first frame holds still, so the page can reveal the canvas first. */
  play(): void;
}
/** Called with overall startup progress from 0 to 1. */
export type FactoryProgress = (fraction: number) => void;
type Stage = 'input' | 'main' | 'left' | 'left_machine' | 'arm_wait' | 'launcher' | 'right' | 'hopper_flight' | 'hopper' | 'outlet' | 'drop' | 'exit' | 'flying' | 'free';
type Kind = 'box' | 'cone' | 'cog' | 'alien';
// `dragged`: a visitor holds it. `spawned`: it rolled out of the garage. `gone`: swallowed or lost, hidden until it returns.
// `pop` scales the visible model in or out, for arrivals and departures; the collider keeps its size.
// `toward`: a swallowed item also sinks there as it shrinks.
type Pop = { from: number; to: number; time: number; duration: number; done?: () => void; start?: THREE.Vector3; toward?: THREE.Vector3 };
type Cargo = { id: string; asset: string; kind: Kind; mesh: THREE.Group; body: RAPIER.RigidBody; collider: RAPIER.Collider; stage: Stage; held: boolean; age: number; authored: boolean; spawned: boolean; dragged: boolean; gone: boolean; pop?: Pop; returnAt?: number; initial: THREE.Vector3; initialRotation: THREE.Quaternion; halfHeight: number; angularDamping: number; beltContact: boolean; beltImpulse: THREE.Vector3; stuck: number };
const kindOf = (asset: string): Kind => asset.startsWith('box-') ? 'box' : asset.startsWith('cog-') ? 'cog' : asset === 'oopi' ? 'alien' : 'cone';
// Collision groups: the magnet and gripper jaws pass into the item they carry, and only that item.
const interactionGroups = (membership: number, filter: number) => ((membership << 16) | filter) >>> 0;
const GRIPPER = 0x0002;
const solidGroups = interactionGroups(0xffff, 0xffff), gripperGroups = interactionGroups(GRIPPER, 0xffff), heldGroups = interactionGroups(0xffff, 0xffff & ~GRIPPER);
type Alien = { mesh: THREE.Group; body: RAPIER.RigidBody; phase: 'tube' | 'fall' | 'boxing' | 'waiting'; progress: number; elapsed: number };
type DoorPhase = 'closed' | 'opening' | 'open' | 'closing';
type FactoryState = () => { boxes: { id: string; x: number; y: number; z: number; dynamic: boolean; stage: Stage }[]; props: { id: string; asset: string; x: number; y: number; z: number; dynamic: boolean; stage: Stage; gone: boolean }[]; spawned: { id: string; asset: string; x: number; y: number; z: number; dynamic: boolean; stage: Stage; gone: boolean }[]; door: DoorPhase; alarms: { sorter: boolean; exit: boolean; flagged: number }; intake: number; processed: number; time: number; dragging: boolean; held: string | null; robotTransfers: number; craneTransfers: number; boxed: number; sorted: number; left: number; right: number; hopperCaught: number; drops: number; exited: number; aliens: number; craneBase: number[]; craneHead: number; placedObjects: number };
const layout = parseLayout(approved);
const radians = THREE.MathUtils.degToRad;
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const floorY = .155; // Wall modules start at .18: keep the main floor below their built-in slabs.

// Hand the main thread back between chunks of startup work so loading UI keeps animating.
function yieldToPage() {
  const scheduler = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  if (scheduler?.yield) return scheduler.yield();
  return new Promise<void>(resolve => { const channel = new MessageChannel(); channel.port1.onmessage = () => resolve(); channel.port2.postMessage(null); });
}
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;
const easeInOutCubic = (t: number) => t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
const easeOutBack = (t: number, overshoot: number) => 1 + (overshoot + 1) * (t - 1) ** 3 + overshoot * (t - 1) ** 2;

export async function createFactory(host: HTMLElement, options: () => FactoryOptions, onProgress: FactoryProgress = () => {}): Promise<FactoryAPI> {
  let reported = 0; const report = (fraction: number) => { if (fraction > reported) { reported = Math.min(1, fraction); onProgress(reported); } };
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  const gl = renderer.getContext(); const info = gl.getExtension('WEBGL_debug_renderer_info');
  const software = info ? /SwiftShader|llvmpipe|Software/i.test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : false;
  // ?quality=low|medium|high overrides the automatic choice, for comparison on any device.
  const requested = new URLSearchParams(location.search).get('quality') as Quality | null;
  const forced = requested !== null && qualities.includes(requested);
  let quality: Quality = forced ? requested : software ? 'low' : matchMedia('(pointer: coarse)').matches ? 'medium' : 'high';
  const constrained = software && !forced;
  renderer.setPixelRatio(constrained ? 1 : Math.min(devicePixelRatio, 2));
  // PCF shadows soften with the light's radius. Neutral tone mapping keeps the
  // model colors close to their authored values instead of shifting hues.
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1;
  const canvas = renderer.domElement; canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Animated factory: aliens are boxed, sorted, and carried through two production lines.'); host.prepend(canvas);
  const scene = new THREE.Scene(); const objects = new THREE.Group(); const moving = new THREE.Group(); const rigs = new THREE.Group(); scene.add(objects, moving, rigs);
  const camera = new THREE.OrthographicCamera(-14, 14, 11, -11, .1, 200);
  const target = v3(-.8, .8, -.2); const cameraBase = v3(20, 21, 29); camera.position.copy(cameraBase); camera.lookAt(target);
  const hemisphere = new THREE.HemisphereLight(0xffffff, 0xc3b1d9, 1.8); scene.add(hemisphere);
  const sun = new THREE.DirectionalLight(0xfff5ea, 3); sun.position.set(-8, 20, 12); sun.castShadow = true; sun.shadow.radius = 3;
  sun.shadow.mapSize.set(constrained ? 1024 : 2048, constrained ? 1024 : 2048); sun.shadow.camera.left = -18; sun.shadow.camera.right = 18; sun.shadow.camera.top = 18; sun.shadow.camera.bottom = -18; sun.shadow.normalBias = .025; sun.shadow.bias = -.00015; scene.add(sun);
  const rim = new THREE.DirectionalLight(0xd8ecff, 1.4); rim.position.set(8, 9, -12); scene.add(rim);
  // In dark mode a small warm light follows the mouse over the factory. It stays in the scene,
  // dark while unused, so the light count every shader was compiled for never changes.
  const cursorLight = new THREE.PointLight(0xffd3a1, 0, 7.5, 1.6); scene.add(cursorLight);
  const models = new Map<string, THREE.Object3D>(); const manager = new THREE.LoadingManager(); const errors: string[] = []; manager.onError = url => errors.push(url);
  const loader = new GLTFLoader(manager); let palette: THREE.MeshStandardMaterial | undefined; let physics: RAPIER.World; let glass: ReturnType<typeof glassMaterial> | undefined;
  // The page started downloading the packed models when the factory mounted. Each model is parsed from its own bytes
  // exactly as if it had been fetched alone. Every model names the same texture atlas, only as its base colour and with
  // the same sampler: it is read from the pack and decoded once, and all of them share that one texture.
  const download = claimFactoryModels(); let parsed = 0; let atlasUrl: string | undefined; let atlasTexture: Promise<THREE.Texture> | undefined;
  download.onProgress = fraction => report(.04 + .56 * fraction); download.onProgress(download.progress);
  loader.register(parser => ({ name: 'factory-atlas', loadTexture(index: number) {
    const source: number = parser.json.textures[index].source;
    return parser.json.images[source].uri === atlas ? atlasTexture ??= parser.loadTextureImage(index, source, parser.textureLoader) : null;
  } }));
  const loading = download.files.then(files => {
    atlasUrl = URL.createObjectURL(new Blob([files.get(atlas)!], { type: 'image/png' }));
    manager.setURLModifier(url => url === modelPath + atlas ? atlasUrl! : url);
    return Promise.all(factoryModels.map(async asset => {
      const bytes = files.get(`${asset}.glb`); if (!bytes) throw Error(`The model pack has no ${asset}.glb.`);
      const model = (await loader.parseAsync(bytes, modelPath)).scene; report(.6 + .1 * ++parsed / factoryModels.length);
      return { asset, model };
    }));
  }).then(loaded => loaded.forEach(({ asset, model }) => {
    model.traverse(o => { if (o instanceof THREE.Mesh) { o.castShadow = true; o.receiveShadow = true;
      const materials = Array.isArray(o.material) ? o.material : [o.material];
      for (const material of materials) if (material instanceof THREE.MeshStandardMaterial) {
        material.roughness = material.transparent ? .12 : .65;
        if (material.transparent) { glass ??= glassMaterial(material); o.material = glass.material; o.castShadow = false; }
        else if (material.name === 'colormap') { palette ??= material; o.material = palette; }
      }
    }}); models.set(asset, model);
  })).finally(() => { manager.setURLModifier(undefined); if (atlasUrl) URL.revokeObjectURL(atlasUrl); });
  loading.catch(() => { /* Reported where it is awaited, below. */ });
  // The environment map renders while the models are still arriving.
  const pmrem = new THREE.PMREMGenerator(renderer); const room = new RoomEnvironment(); const environment = pmrem.fromScene(room, .04); scene.environment = environment.texture; scene.environmentIntensity = .4; room.dispose(); pmrem.dispose();
  try {
    await loading;
    if (errors.length) throw Error('A factory asset failed to load.');
    physics = new RAPIER.World({ x: 0, y: -12, z: 0 });
  } catch (error) { renderer.dispose(); canvas.remove(); environment.dispose(); throw error; }
  // The stock floor tiles and the wall modules' base slabs share this atlas color.
  const wallFloorColor = new THREE.Color(0x61618a);
  const floorTiles = floorTexture(renderer, layout.floor.width);
  const floorMaterial = new THREE.MeshStandardMaterial({ color: wallFloorColor, roughness: .65, map: floorTiles });
  const floorGeometry = new THREE.BoxGeometry(layout.floor.width, .35, layout.floor.depth); tileSlabSides(floorGeometry, layout.floor.width);
  const floor = new THREE.Mesh(floorGeometry, floorMaterial); floor.position.y = floorY - .175; floor.receiveShadow = true; objects.add(floor);
  const seat = contactShadow(layout.floor.width, layout.floor.depth); seat.mesh.position.set(.35, -.215, -.25); scene.add(seat.mesh);
  const ground = physics.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, floorY - .175, 0));
  physics.createCollider(RAPIER.ColliderDesc.cuboid(layout.floor.width / 2, .175, layout.floor.depth / 2).setFriction(.7).setRestitution(.12), ground);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(45, 45), new THREE.ShadowMaterial({ color: 0x5f4c79, opacity: .10, depthWrite: false })); shadow.rotation.x = -Math.PI / 2; shadow.position.y = -.205; shadow.receiveShadow = true; shadow.renderOrder = -1; scene.add(shadow);
  const post = new FactoryPost(renderer, scene, camera, quality);
  function draw() { post.render(); }
  const fixed = physics.createRigidBody(RAPIER.RigidBodyDesc.fixed()); const colliderOwners = new Map<number, string>();
  const placed = new Map<string, THREE.Object3D>(); const cargo: Cargo[] = [];
  let serial = 0; let simTime = 0; let shipped = 0; let boxed = 0; let craneTransfers = 0; let robotTransfers = 0; let sorted = 0; let left = 0; let right = 0; let hopperCaught = 0; let drops = 0; let exited = 0;
  let dirty = true; let disposed = false;
  // Set while the simulation runs ahead before the first frame: work that only changes how things look waits until it ends.
  let prewarming = false;
  const loose = /^(box-|cog-|cone$|oopi$)/;
  function meshVertices(root: THREE.Object3D, origin = v3(0, 0, 0)) {
    const vertices: number[] = []; root.updateMatrixWorld(true);
    root.traverse(o => { if (!(o instanceof THREE.Mesh) || (o.material as THREE.Material).transparent) return;
      const attribute = o.geometry.getAttribute('position'); const p = new THREE.Vector3();
      for (let i = 0; i < attribute.count; i++) { p.fromBufferAttribute(attribute, i).applyMatrix4(o.matrixWorld).sub(origin); vertices.push(p.x, p.y, p.z); }
    }); return new Float32Array(vertices);
  }
  // A passage is a box cut out of a piece's collision. `frame` places the box in the world;
  // machine ports are axis-aligned, belt decks follow their belt's heading and slope.
  type Passage = { box: THREE.Box3; frame?: THREE.Matrix4; inverse?: THREE.Matrix4; bounds: THREE.Box3 };
  const passage = (box: THREE.Box3, frame?: THREE.Matrix4): Passage => ({ box, frame, inverse: frame?.clone().invert(), bounds: frame ? box.clone().applyMatrix4(frame) : box });
  const transportPorts = new Map<string, Passage[]>();
  const port = (index: number, min: number[], max: number[]) => transportPorts.set(layout.objects[index].id, [passage(new THREE.Box3(v3(...min as [number, number, number]), v3(...max as [number, number, number])))]);
  port(41, [-6.2, .46, -3.40], [-4.75, 1.08, -2.60]);
  port(55, [2.08, .46, -3.91], [4.56, 1.08, -1.50]);
  port(90, [2.08, .46, 3.60], [2.92, 1.08, 4.85]);
  port(93, [2.04, .48, 3.23], [2.96, 2.60, 4.75]);
  for (const index of [117, 118, 119]) port(index, [layout.objects[index].position[0] - .8, .46, .59], [layout.objects[index].position[0] + .8, 1.08, 1.41]);
  // Subtract a rectangular conveyor passage from each triangle, preserving the exterior,
  // roof and side walls. The visible asset and its authored transform stay unchanged.
  function subtractPort(polygon: THREE.Vector3[], { box, frame, inverse }: Passage) {
    const outside: THREE.Vector3[][] = []; let inside = inverse ? polygon.map(p => p.clone().applyMatrix4(inverse)) : polygon;
    for (const [axis, edge, sign] of [['x', box.min.x, 1], ['x', box.max.x, -1], ['y', box.min.y, 1], ['y', box.max.y, -1], ['z', box.min.z, 1], ['z', box.max.z, -1]] as const) {
      if (!inside.length) break;
      const keep: THREE.Vector3[] = []; const cut: THREE.Vector3[] = [];
      for (let i = 0; i < inside.length; i++) {
        const a = inside[i]; const b = inside[(i + 1) % inside.length]; const da = (a[axis] - edge) * sign; const db = (b[axis] - edge) * sign;
        (da >= 0 ? keep : cut).push(a);
        if ((da >= 0) !== (db >= 0)) { const intersection = a.clone().lerp(b, da / (da - db)); keep.push(intersection); cut.push(intersection); }
      }
      if (cut.length >= 3) outside.push(cut); inside = keep;
    }
    // Clip points are shared between neighbouring fragments: transform copies, never a point twice.
    return frame ? outside.map(fragment => fragment.map(p => p.clone().applyMatrix4(frame))) : outside;
  }
  // Glass colliders: the pointer sees through them to grab what is behind.
  const seeThrough = new Set<number>();
  // Where passages are cut out of a piece's collision, the pointer still cannot see through its shell. The whole shell
  // is kept as a query-only sensor that collides with nothing, and only the pointer's pick looks at it.
  const shells: { vertices: Float32Array; triangles: Uint32Array }[] = []; const occluders = new Set<number>();
  // GLTFLoader names a mesh `crane_1` when its scene is also called `crane`, so match names without that suffix.
  // Glass is solid too, unless `glass` is false.
  function stationaryCollision(root: THREE.Object3D, names?: string[], passages = transportPorts.get(root.name) ?? [], glass = false) {
    const handles: number[] = [];
    root.updateMatrixWorld(true); root.traverse(o => {
      if (!(o instanceof THREE.Mesh) || (!glass && (o.material as THREE.Material).transparent)) return;
      if (names && !names.includes(o.name.replace(/_\d+$/, ''))) return;
      const geometry = o.geometry.clone().applyMatrix4(o.matrixWorld); const positions = geometry.getAttribute('position');
      const indices = geometry.index ? new Uint32Array(geometry.index.array) : Uint32Array.from({ length: positions.count }, (_, i) => i);
      let vertices = new Float32Array(positions.array); let triangles = indices;
      geometry.computeBoundingBox(); const extent = geometry.boundingBox!.expandByScalar(.01);
      const cuts = passages.filter(p => p.bounds.intersectsBox(extent));
      if (cuts.length && !(o.material as THREE.Material).transparent) shells.push({ vertices, triangles });
      for (const passage of cuts) {
        const carved: number[] = []; const low = passage.bounds.min.toArray(), high = passage.bounds.max.toArray();
        for (let i = 0; i < triangles.length; i += 3) {
          const a = triangles[i] * 3, b = triangles[i + 1] * 3, c = triangles[i + 2] * 3;
          // A triangle clear of the passage's bounds keeps its vertices as they are; only those near it are clipped.
          let clear = false;
          for (let axis = 0; axis < 3 && !clear; axis++) clear = Math.max(vertices[a + axis], vertices[b + axis], vertices[c + axis]) < low[axis] || Math.min(vertices[a + axis], vertices[b + axis], vertices[c + axis]) > high[axis];
          if (clear) { for (const k of [a, b, c]) carved.push(vertices[k], vertices[k + 1], vertices[k + 2]); continue; }
          const polygon = [a, b, c].map(k => v3(vertices[k], vertices[k + 1], vertices[k + 2]));
          for (const remainder of subtractPort(polygon, passage)) for (let j = 1; j < remainder.length - 1; j++) for (const p of [remainder[0], remainder[j], remainder[j + 1]]) carved.push(p.x, p.y, p.z);
        }
        vertices = new Float32Array(carved); triangles = Uint32Array.from({ length: carved.length / 3 }, (_, i) => i);
      }
      if (triangles.length) {
        const collider = physics.createCollider(RAPIER.ColliderDesc.trimesh(vertices, triangles).setFriction(.55).setRestitution(.08), fixed); colliderOwners.set(collider.handle, root.name); handles.push(collider.handle);
        if ((o.material as THREE.Material).transparent) seeThrough.add(collider.handle);
      } geometry.dispose();
    });
    return handles;
  }
  const cargoByCollider = new Map<number, Cargo>();
  // `prop`: a loose prop, placed in the layout or rolled out of the garage, rather than a box from the line.
  function makeCargo(object: THREE.Object3D, asset: string, id: string, stage: Stage, authored = false, prop = authored) {
    object.updateMatrixWorld(true); const bounds = new THREE.Box3().setFromObject(object); const center = bounds.getCenter(new THREE.Vector3()); const size = bounds.getSize(new THREE.Vector3());
    const vertices = meshVertices(object, center); object.removeFromParent(); object.position.sub(center);
    const mesh = new THREE.Group(); mesh.position.copy(center); mesh.add(object); moving.add(mesh);
    const restingAlien = prop && asset === 'oopi';
    // The decorative alien's rounded toes need flat soles. The head and body
    // keep their convex collision shape, with a stable support polygon below.
    if (restingAlien) for (let i = 0; i < vertices.length; i += 3) {
      if (vertices[i + 1] < -size.y / 2 + .035) vertices[i + 1] = -size.y / 2;
    }
    const angularDamping = restingAlien ? 3 : prop ? .7 : 4;
    const body = physics.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(center.x, center.y, center.z).setLinearDamping(.12).setAngularDamping(angularDamping).setCcdEnabled(true));
    const shape = RAPIER.ColliderDesc.convexHull(vertices) ?? RAPIER.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2);
    const collider = physics.createCollider(shape.setDensity(.7).setFriction(restingAlien ? 1.1 : .65).setRestitution(restingAlien ? 0 : prop ? .16 : .015).setContactSkin(prop ? 0 : .005), body);
    colliderOwners.set(collider.handle, id);
    const item: Cargo = { id, asset, kind: kindOf(asset), mesh, body, collider, stage, held: false, age: 0, authored, spawned: prop && !authored, dragged: false, gone: false, initial: center.clone(), initialRotation: new THREE.Quaternion(), halfHeight: size.y / 2, angularDamping, beltContact: false, beltImpulse: v3(0, 0, 0), stuck: 0 };
    cargo.push(item); cargoByCollider.set(collider.handle, item); return item;
  }
  const conveyors: THREE.Object3D[] = [];
  for (const definition of layout.objects) {
    if (!definition.visible) continue;
    const object = models.get(definition.asset)!.clone(true); object.position.fromArray(definition.position); object.rotation.set(...definition.rotation.map(radians) as [number, number, number]); object.scale.fromArray(definition.scale);
    object.name = definition.id; objects.add(object); placed.set(definition.id, object);
    if (loose.test(definition.asset)) makeCargo(object, definition.asset, definition.id, 'free', true);
    // Moving pieces stay out of the static batches; their colliders follow them each step.
    else if (['crane', 'crane-lift', 'robot-arm-b', 'door-wide-closed'].includes(definition.asset)) { rigs.attach(object); }
    // Conveyors get collision once the belt decks they carry are known, below.
    else if (definition.asset.startsWith('conveyor')) conveyors.push(object);
    // Floor markings are painted on and have no collision. Glass is solid, in pipes and machine windows alike.
    else if (!definition.asset.startsWith('indicator')) stationaryCollision(object, undefined, undefined, true);
  }
  // Clear the initial overlap with the box below before gravity settles the
  // pile. Preserve the authored horizontal position and orientation.
  for (const alien of cargo.filter(item => item.authored && item.asset === 'oopi')) {
    const bounds = new THREE.Box3().setFromObject(alien.mesh);
    const support = cargo.filter(item => item.authored && item.asset.startsWith('box-'))
      .map(item => new THREE.Box3().setFromObject(item.mesh))
      .filter(box => alien.initial.x > box.min.x && alien.initial.x < box.max.x && alien.initial.z > box.min.z && alien.initial.z < box.max.z && Math.abs(box.max.y - bounds.min.y) < .1)
      .sort((a, b) => b.max.y - a.max.y)[0];
    if (!support) continue;
    alien.initial.y += Math.max(0, support.max.y + .005 - bounds.min.y);
    alien.body.setTranslation(alien.initial, true); alien.mesh.position.copy(alien.initial);
  }
  // Anchors are resolved from the approved objects, so their authored transforms stay intact.
  const objectAt = (index: number) => placed.get(layout.objects[index].id)!;
  const point = (index: number, x: number, y: number, z: number) => objectAt(index).localToWorld(v3(x, y, z));
  const center = (index: number, y = .78) => { const p = objectAt(index).getWorldPosition(new THREE.Vector3()); p.y = y; return p; };
  const crane = objectAt(45); const craneArm = crane.getObjectByName('arm')!; const lift = objectAt(46); const chain = lift.getObjectByName('chain')!; const magnet = lift.getObjectByName('magnet')!;
  const rope = new CraneRope(); const cable = chain as THREE.Mesh;
  cable.geometry = cable.geometry.clone();
  const cablePositions = cable.geometry.getAttribute('position'); const cableNormals = cable.geometry.getAttribute('normal');
  const originalCablePositions = cablePositions.array.slice(); const originalCableNormals = cableNormals.array.slice();
  const magnetTarget = new THREE.Vector3(); const magnetVelocity = new THREE.Vector3();
  const craneBase = crane.position.clone(); const pickup = center(48); const radius = Math.abs(pickup.z - craneBase.z); const craneDrop = v3(craneBase.x + radius, .78, craneBase.z);
  const robot = objectAt(78); const robotBase = robot.position.clone(); const joints = ['element-a', 'element-b', 'element-d', 'element-f'].map(name => robot.getObjectByName(name)!);
  // Kenney's three jaws share one mesh with the wrist. Split only the faces
  // above the mounting plate; the original atlas, shape and wrist stay intact.
  const gripper = joints[3] as THREE.Mesh; const gripperSource = gripper.geometry;
  const gripperPositions = gripperSource.getAttribute('position');
  const gripperIndices = gripperSource.index?.array ?? Array.from({ length: gripperPositions.count }, (_, i) => i);
  const fingerDirections = [v3(0, 0, -1), v3(Math.sqrt(3) / 2, 0, .5), v3(-Math.sqrt(3) / 2, 0, .5)];
  const wristFaces: number[] = []; const fingerFaces: number[][] = [[], [], []];
  for (let i = 0; i < gripperIndices.length; i += 3) {
    const triangle = Array.from(gripperIndices.slice(i, i + 3));
    const vertices = triangle.map(index => new THREE.Vector3().fromBufferAttribute(gripperPositions, index));
    if (vertices.every(p => p.y >= .4999) && vertices.some(p => p.y > .5001)) {
      const midpoint = vertices.reduce((sum, p) => sum.add(p), v3(0, 0, 0));
      const scores = fingerDirections.map(direction => direction.dot(midpoint));
      fingerFaces[scores.indexOf(Math.max(...scores))].push(...triangle);
    } else wristFaces.push(...triangle);
  }
  function gripperPart(indices: number[], cap = false) {
    const faces = [...indices];
    if (cap) {
      const roots = new Map<string, number>();
      for (const index of indices) {
        const p = new THREE.Vector3().fromBufferAttribute(gripperPositions, index);
        if (Math.abs(p.y - .5) < .0001) roots.set(p.toArray().map(n => n.toFixed(5)).join(','), index);
      }
      const corners = [...roots.values()];
      const midpoint = corners.reduce((sum, index) => sum.add(new THREE.Vector3().fromBufferAttribute(gripperPositions, index)), v3(0, 0, 0)).divideScalar(corners.length);
      corners.sort((a, b) => Math.atan2(gripperPositions.getZ(a) - midpoint.z, gripperPositions.getX(a) - midpoint.x) - Math.atan2(gripperPositions.getZ(b) - midpoint.z, gripperPositions.getX(b) - midpoint.x));
      for (let i = 1; i < corners.length - 1; i++) faces.push(corners[0], corners[i], corners[i + 1]);
    }
    const indexed = gripperSource.clone(); indexed.setIndex(faces);
    const geometry = indexed.toNonIndexed(); indexed.dispose();
    // The previously hidden jaw roots need bottom faces once they hinge open.
    if (cap) for (let i = indices.length; i < faces.length; i++) geometry.getAttribute('normal').setXYZ(i, 0, -1, 0);
    return geometry;
  }
  gripper.geometry = gripperPart(wristFaces);
  const fingers = fingerDirections.map((direction, index) => {
    const pivot = new THREE.Group(); pivot.name = `gripper-finger-${index + 1}`;
    pivot.position.copy(direction).multiplyScalar(.25).setY(.5);
    const finger = new THREE.Mesh(gripperPart(fingerFaces[index], true).translate(-pivot.position.x, -pivot.position.y, -pivot.position.z), gripper.material);
    finger.castShadow = gripper.castShadow; finger.receiveShadow = gripper.receiveShadow;
    pivot.add(finger); gripper.add(pivot);
    return { pivot, axis: v3(0, 1, 0).cross(direction).normalize() };
  });
  stationaryCollision(crane, ['crane']); stationaryCollision(robot, ['robot-arm-b']);
  // Moving rig parts carry kinematic hulls that follow their pose every step, so they knock aside whatever they meet.
  // The magnet and the gripper jaws belong to the gripper group and pass into the item they hold.
  const rigParts: { object: THREE.Object3D; body: RAPIER.RigidBody }[] = [];
  const rigPosition = new THREE.Vector3(), rigQuaternion = new THREE.Quaternion(), rigScale = new THREE.Vector3();
  function rigCollider(mesh: THREE.Mesh, owner: string, gripper = false) {
    mesh.updateWorldMatrix(true, false); mesh.matrixWorld.decompose(rigPosition, rigQuaternion, rigScale);
    const body = physics.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(rigPosition.x, rigPosition.y, rigPosition.z).setRotation(rigQuaternion));
    const positions = mesh.geometry.getAttribute('position'); const vertices = new Float32Array(positions.count * 3);
    for (let i = 0; i < positions.count; i++) { vertices[i * 3] = positions.getX(i) * rigScale.x; vertices[i * 3 + 1] = positions.getY(i) * rigScale.y; vertices[i * 3 + 2] = positions.getZ(i) * rigScale.z; }
    const collider = physics.createCollider(RAPIER.ColliderDesc.convexHull(vertices)!.setFriction(.6).setRestitution(.05).setCollisionGroups(gripper ? gripperGroups : solidGroups), body);
    colliderOwners.set(collider.handle, owner); rigParts.push({ object: mesh, body });
  }
  rigCollider(craneArm as THREE.Mesh, crane.name);
  lift.traverse(o => { if (o instanceof THREE.Mesh && o !== chain) rigCollider(o, lift.name, o === magnet); });
  robot.traverse(o => { if (o instanceof THREE.Mesh && /^element-/.test(o.name)) rigCollider(o, robot.name, /^element-[ef]/.test(o.name)); });
  for (const { pivot } of fingers) rigCollider(pivot.children[0] as THREE.Mesh, robot.name, true);
  function poseRigColliders() {
    crane.updateMatrixWorld(true); lift.updateMatrixWorld(true); robot.updateMatrixWorld(true);
    for (const { object, body } of rigParts) { object.matrixWorld.decompose(rigPosition, rigQuaternion, rigScale); body.setNextKinematicTranslation(rigPosition); body.setNextKinematicRotation(rigQuaternion); }
  }
  // The garage door at the back rolls up into the wall above it when clicked, lets a random prop out and closes again.
  // Its panel rises just behind the wall's face, so the wall hides it as it goes.
  const garage = objectAt(18); let garagePanel!: THREE.Mesh; garage.traverse(o => { if (o instanceof THREE.Mesh) garagePanel = o; });
  const garageRest = garagePanel.position.clone(); const doorRise = 1.38;
  const doorBody = physics.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(...garagePanel.localToWorld(v3(0, .8, .4)).toArray()));
  const doorCollider = physics.createCollider(RAPIER.ColliderDesc.cuboid(.9, .8, .03).setTranslation(0, 0, -.03).setFriction(.5), doorBody); colliderOwners.set(doorCollider.handle, garage.name);
  const door = { phase: 'closed' as DoorPhase, open: 0, elapsed: 0, prop: null as Cargo | null, launched: false, busy: 0, blocked: 0, serial: 0 };
  // The strip of doorway the panel comes down through.
  const doorway = { center: garage.localToWorld(v3(0, .8, .39)), half: new RAPIER.Cuboid(.86, .76, .15) };
  // Only when the door has moved: the assembly intro carries the garage in while the simulation warms up.
  let doorPosed = door.open;
  function poseDoor() {
    if (door.open === doorPosed) return; doorPosed = door.open;
    garagePanel.position.copy(garageRest); garagePanel.position.y += doorRise * easeInOutCubic(door.open); if (door.open > 0) garagePanel.position.z -= .012;
    garage.updateMatrixWorld(true); doorBody.setNextKinematicTranslation(garagePanel.localToWorld(v3(0, .8, .4)));
  }
  function doorwayItems() {
    const items: Cargo[] = [];
    physics.intersectionsWithShape(doorway.center, { x: 0, y: 0, z: 0, w: 1 }, doorway.half, collider => { const item = cargoByCollider.get(collider.handle); if (item && !item.gone && item !== (door.launched ? null : door.prop)) items.push(item); return true; }, RAPIER.QueryFilterFlags.EXCLUDE_FIXED | RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC | RAPIER.QueryFilterFlags.EXCLUDE_SENSORS);
    return items;
  }
  function openDoor() {
    if (door.phase !== 'closed') return false;
    door.phase = 'opening'; door.elapsed = 0; door.launched = false; door.prop = garageProp(); return true;
  }
  // A random prop waits behind the closed panel, held still until the door is high enough to let it out.
  function garageProp() {
    const asset = garageProps[Math.floor(Math.random() * garageProps.length)]; const kind = kindOf(asset);
    const object = models.get(asset)!.clone(true);
    if (kind === 'cog') object.rotation.z = Math.PI / 2; // On its edge, to roll out like a wheel.
    else if (kind === 'cone') object.rotation.set(0, 0, Math.PI / 2); // Tipped over, to roll in an arc.
    else object.rotation.y = asset === 'box-wide' ? Math.PI / 2 : kind === 'alien' ? Math.PI : (Math.random() - .5) * .3;
    objects.add(object); object.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(object); const size = bounds.getSize(new THREE.Vector3()); const middle = bounds.getCenter(new THREE.Vector3());
    const room = Math.max(0, .86 - size.x / 2); const spot = garage.localToWorld(v3((Math.random() * 2 - 1) * room * .6, 0, .4 - .06 - size.z / 2 - .02));
    object.position.add(v3(spot.x - middle.x, spot.y + .006 + size.y / 2 - middle.y, spot.z - middle.z));
    const item = makeCargo(object, asset, `garage-${++door.serial}`, 'free', false, true);
    item.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
    return item;
  }
  function launchGarageProp(item: Cargo) {
    // Keep the floor tidy: the oldest of many visitors from the garage shrinks away.
    const others = cargo.filter(c => c.spawned && c !== item && !c.gone);
    if (others.length >= 6) { const oldest = others.find(c => !c.dragged && !c.held); if (oldest) { oldest.gone = true; popTo(oldest, 0, .4, () => removeCargo(oldest)); } }
    item.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    const speed = item.kind === 'cog' ? 3.2 + Math.random() * .8 : item.kind === 'cone' ? 3.6 + Math.random() * .8 : 4.4 + Math.random() * 1;
    const drift = (Math.random() - .5) * .5;
    if (item.kind === 'cog') { item.body.setLinvel({ x: drift * .3, y: 0, z: speed }, true); item.body.setAngvel({ x: speed / .5, y: 0, z: 0 }, true); }
    else if (item.kind === 'cone') { item.body.setLinvel({ x: drift, y: .8, z: speed }, true); item.body.setAngvel({ x: speed / .14, y: 0, z: 0 }, true); }
    else { item.body.setLinvel({ x: drift, y: 2.6, z: speed }, true); item.body.setAngvel({ x: 3 + Math.random() * 2, y: (Math.random() - .5) * 2, z: 0 }, true); }
  }
  function updateDoor(dt: number) {
    door.elapsed += dt;
    if (door.prop && (!cargo.includes(door.prop) || door.prop.gone)) door.prop = null;
    if (door.phase === 'opening') {
      door.open = Math.min(1, door.open + dt / 1.25);
      if (door.prop && !door.launched && door.open > .72) { door.launched = true; launchGarageProp(door.prop); }
      if (door.open === 1) { door.phase = 'open'; door.elapsed = 0; door.busy = 0; door.blocked = 0; }
    } else if (door.phase === 'open') {
      if (door.elapsed > 1.1) {
        const blockers = doorwayItems(); door.blocked = blockers.length ? door.blocked + dt : 0;
        if (!blockers.length) { door.phase = 'closing'; door.elapsed = 0; door.prop = null; }
        // Something keeps sitting under the door: it gets a nudge forward, out of the way. Something wedged there
        // for good is tidied away, unless a visitor is holding it.
        else if (door.blocked > 4.5) { for (const item of blockers) if (!item.dragged && !item.held && (item.authored || item.spawned)) { item.gone = true; popTo(item, 0, .35, () => { if (item.authored) { item.mesh.scale.setScalar(1); park(item, 1); } else removeCargo(item); }); } door.blocked = 0; }
        else if ((door.busy += dt) > 1.5) { for (const { body } of blockers) body.applyImpulse({ x: 0, y: body.mass() * 1.5, z: body.mass() * 3 }, true); door.busy = 0; }
      }
    } else if (door.phase === 'closing') {
      // Like a real garage door, it backs off rather than closing on anything.
      if (doorwayItems().length) { door.phase = 'opening'; door.elapsed = 0; door.launched = true; }
      else { door.open = Math.max(0, door.open - dt / 1.4); if (door.open === 0) { door.phase = 'closed'; door.elapsed = 0; } }
    }
    poseDoor();
  }
  // Behind the walls, where nobody can see or reach it: a thrown prop or one that rolled back into the garage.
  function outside(p: RAPIER.Vector) { return (p.x > -4.6 && p.z < -7.3) || (p.x <= -4.6 && p.z < -6.1) || (p.x < -8.95 && p.z < 3.9); }
  function updateStrays() {
    for (const item of cargo) {
      if (item.gone || item.dragged || item.held || item.pop || !(item.authored || item.spawned) || !item.body.isDynamic()) continue;
      if (!outside(item.body.translation())) { item.returnAt = undefined; continue; }
      // Out of sight for a moment: a layout prop goes home, a garage prop is gone.
      item.returnAt ??= simTime + 2;
      if (simTime >= item.returnAt) { item.returnAt = undefined; if (item.authored) park(item, .5); else { item.gone = true; popTo(item, 0, .3, () => removeCargo(item)); } }
    }
  }
  const armPickup = center(66); armPickup.x = 6.4; const armDrop = center(79);
  const hopperMouth = point(93, 0, .92, 0); const hopperOutlet = center(98); hopperOutlet.z += .25;
  const inputOutput = center(43); inputOutput.x -= .2;
  const launcherEnd = point(80, .88, .31, 0).add(v3(0, .275, 0));
  const hopperRampEnd = point(91, -.85, .31, 0).add(v3(0, .275, 0));
  const paths = {
    input: [inputOutput, pickup],
    main: [craneDrop, center(50)],
    left: [center(50), center(57), center(59), v3(2.5, .78, -3), center(60), armPickup],
    launcher: [armDrop, v3(7, .78, -.5), launcherEnd],
    right: [center(50), v3(2.5, .78, .1), hopperRampEnd],
    outlet: [hopperOutlet, center(94), center(96), v3(0, .78, 5.5), v3(-1, 1.18, 5.5), v3(-2, 1.18, 5.5)],
    drop: [v3(-2, 1.18, 5.5), v3(-2.75, .78, 5.5)],
    exit: [v3(-2.75, .78, 5.5), center(105), center(120), center(116), center(109), center(115).add(v3(-1, 0, 0))],
  };
  const coveredTurn = new THREE.CatmullRomCurve3([v3(2.5, .78, -1.6), v3(2.5, .78, -2.7), v3(3.1, .78, -3.5), v3(4.45, .78, -3.5)]).getSpacedPoints(24);
  // Extra support stays inside the existing rollers. No new visible layout pieces are introduced.
  const beltSurfaces = new Map<number, THREE.Plane>();
  // The line stage that picks up anything set down on each belt, so a prop dropped on a conveyor rides it like a box.
  const beltStages = new Map<number, Stage>();
  // Each belt's deck, cut out of its conveyor's collision: rollers and deck plates sit at or just under the belt,
  // and touching them would brake the cargo. Rails, fences, frames and legs stay solid.
  const beltDecks: Passage[] = [];
  // Each belt's run, for items too wide for the belt that rest on its conveyor's rails instead.
  const beltRuns: { start: THREE.Vector3; end: THREE.Vector3; normal: THREE.Vector3; stage: Stage }[] = [];
  // `runOff`: cargo leaves the far end at speed, over the belt's bevelled lip, so the cut runs past it.
  function beltSupport(a: THREE.Vector3, b: THREE.Vector3, stage: Stage, runOff = false, width = .72) {
    const direction = b.clone().sub(a); const side = v3(-direction.z, 0, direction.x).normalize().multiplyScalar(width / 2);
    const start = a.clone().add(v3(0, -.275, 0)); const end = b.clone().add(v3(0, -.275, 0));
    const vertices = [start.clone().sub(side), start.clone().add(side), end.clone().add(side), end.clone().sub(side)].flatMap(p => p.toArray());
    const collider = physics.createCollider(RAPIER.ColliderDesc.trimesh(new Float32Array(vertices), new Uint32Array([0, 1, 2, 0, 2, 3]), RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES | RAPIER.TriMeshFlags.ORIENTED).setFriction(.03).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min).setRestitution(0), fixed); colliderOwners.set(collider.handle, `belt ${a.toArray()} -> ${b.toArray()}`);
    const normal = side.clone().cross(direction).normalize();
    beltSurfaces.set(collider.handle, new THREE.Plane().setFromNormalAndCoplanarPoint(normal, start)); beltStages.set(collider.handle, stage); beltRuns.push({ start, end, normal, stage });
    const along = end.clone().sub(start); const length = along.length(); along.normalize();
    const frame = new THREE.Matrix4().makeBasis(along, normal, along.clone().cross(normal)).setPosition(start);
    beltDecks.push(passage(new THREE.Box3(v3(-.06, -.035, -.37), v3(length + .06, .75, .37)), frame));
    // Cargo tumbles as it leaves at speed and can swing below the belt past the end: clear the whole end there.
    if (runOff) beltDecks.push(passage(new THREE.Box3(v3(length - .15, -.4, -.52), v3(length + .4, .75, .52)), frame));
  }
  for (const key of ['input', 'main', 'left', 'launcher', 'right', 'outlet', 'exit'] as const) {
    const path = paths[key]; for (let i = 1; i < path.length; i++) beltSupport(path[i - 1], path[i], key, i === path.length - 1 && ['launcher', 'right', 'outlet', 'exit'].includes(key));
  }
  for (let i = 1; i < coveredTurn.length; i++) beltSupport(coveredTurn[i - 1], coveredTurn[i], 'left_machine');
  beltSupport(center(41), inputOutput, 'input');
  beltSupport(center(41).add(v3(-.7, 0, 0)), center(41), 'input');
  beltSupport(pickup, center(47).add(v3(.5, 0, 0)), 'input');
  beltSupport(center(54).add(v3(-.25, 0, 0)), craneDrop, 'main');
  beltSupport(armDrop.clone().add(v3(-1, 0, 0)), armDrop, 'launcher');
  beltSupport(armPickup, center(67).add(v3(.25, 0, 0)), 'arm_wait');
  beltSupport(v3(2.5, .78, 4), hopperOutlet, 'outlet');
  // Both receiving modules are real belt surfaces, including the half behind
  // the landing point. Leaving that half out made crates fall off an invisible edge.
  beltSupport(center(106).add(v3(0, 0, .5)), paths.exit[0], 'exit');
  const railColliders = new Set(conveyors.flatMap(conveyor => stationaryCollision(conveyor, undefined, beltDecks)));
  for (const { vertices, triangles } of shells.splice(0)) occluders.add(physics.createCollider(RAPIER.ColliderDesc.trimesh(vertices, triangles).setSensor(true).setCollisionGroups(interactionGroups(0, 0)), fixed).handle);
  // The pipe's local centerlines follow the supplied straight, 45°, and 90° modules.
  function pipeCenterline(index: number) {
    const asset = layout.objects[index].asset; const points: THREE.Vector3[] = [];
    if (asset.endsWith('long') || asset.endsWith('valve')) { const r = asset.endsWith('long') ? 1 : .5; points.push(v3(-r, .5, 0), v3(r, .5, 0)); }
    else {
      const bend = asset.endsWith('bend'); const cx = bend ? .7 : .2;
      points.push(v3(bend ? 1 : .5, .5, 0), v3(cx, .5, 0));
      const end = bend ? Math.PI : Math.PI * .75;
      for (let i = 1; i <= 12; i++) { const angle = Math.PI / 2 + (end - Math.PI / 2) * i / 12; points.push(v3(cx + Math.cos(angle) * 1.1, .5, -1.1 + Math.sin(angle) * 1.1)); }
      points.push(bend ? v3(-.4, .5, -1.4) : v3(-.6485, .5, -.392));
    }
    return points.map(p => objectAt(index).localToWorld(p));
  }
  const tubePoints: THREE.Vector3[] = [];
  for (const index of [40, 39, 38, 37, 35, 36]) {
    const points = pipeCenterline(index); const previous = tubePoints.at(-1);
    if (previous ? previous.distanceTo(points[0]) > previous.distanceTo(points.at(-1)!) : points[0].y > points.at(-1)!.y) points.reverse();
    tubePoints.push(...points);
  }
  const tube = new THREE.CurvePath<THREE.Vector3>(); for (let i = 1; i < tubePoints.length; i++) tube.add(new THREE.LineCurve3(tubePoints[i - 1], tubePoints[i]));
  const aliens: Alien[] = [];
  for (const progress of [.04, .37, .7]) {
    const model = models.get('oopi')!.clone(true); const bounds = new THREE.Box3().setFromObject(model); model.position.sub(bounds.getCenter(new THREE.Vector3()));
    const mesh = new THREE.Group(); mesh.scale.setScalar(.65); mesh.add(model); moving.add(mesh); const p = tube.getPointAt(progress); mesh.position.copy(p);
    const body = physics.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(p.x, p.y, p.z));
    physics.createCollider(RAPIER.ColliderDesc.ball(.18).setSensor(true), body); aliens.push({ mesh, body, phase: 'tube', progress, elapsed: 0 });
  }
  function setStage(item: Cargo, stage: Stage) { item.stage = stage; item.age = 0; }
  function createBox(position = inputOutput, stage: Stage = 'input') {
    if (cargo.filter(item => !item.authored && !item.spawned).length >= 24) {
      const oldest = cargo.find(item => !item.authored && !item.spawned && !item.held && !item.dragged && item.stage === 'free'); if (oldest) removeCargo(oldest); else return null;
    }
    const object = models.get('box-small')!.clone(true); object.scale.setScalar(.7); const localCenter = new THREE.Box3().setFromObject(object).getCenter(new THREE.Vector3()); object.position.copy(position).sub(localCenter); objects.add(object);
    return makeCargo(object, 'box-small', `production-${serial++}`, stage);
  }
  function removeCargo(item: Cargo) {
    if (drag?.item === item) endDrag(); if (lit === item) highlight(null); dropFromRigs(item);
    colliderOwners.delete(item.collider.handle); cargoByCollider.delete(item.collider.handle); physics.removeRigidBody(item.body); item.mesh.removeFromParent(); cargo.splice(cargo.indexOf(item), 1);
  }
  // Scales the visible model in or out. The collider keeps its size, so arrivals fall and land as usual.
  function popTo(item: Cargo, to: number, duration: number, done?: () => void, toward?: THREE.Vector3) {
    item.pop = { from: item.mesh.scale.x, to, time: 0, duration, done, start: toward && new THREE.Vector3().copy(item.body.translation()), toward };
  }
  function updatePops(dt: number) {
    for (const item of cargo.filter(c => c.pop)) {
      const pop = item.pop!; pop.time += dt; const k = Math.min(1, pop.time / pop.duration);
      const eased = pop.to > pop.from ? easeOutBack(k, 1.7) : easeInOutCubic(k);
      item.mesh.scale.setScalar(Math.max(.001, THREE.MathUtils.lerp(pop.from, pop.to, eased)));
      if (pop.toward && pop.start) item.body.setNextKinematicTranslation(pop.start.clone().lerp(pop.toward, easeInOutCubic(k)));
      if (k === 1) { item.pop = undefined; pop.done?.(); }
    }
  }
  // A lost or swallowed layout prop leaves the simulation until it returns to its authored place.
  function park(item: Cargo, delay: number) {
    if (drag?.item === item) endDrag(); dropFromRigs(item);
    item.gone = true; item.pop = undefined; item.stuck = 0; item.mesh.visible = false; item.body.setEnabled(false); item.returnAt = simTime + delay;
  }
  function returnHome(item: Cargo) {
    // Something may sit in its place by now: it then drops back in from a little higher.
    const at = item.initial.clone(); const shape = item.collider.shape;
    for (let tries = 0; tries < 4; tries++) {
      let blocked = false;
      physics.intersectionsWithShape(at, item.initialRotation, shape, () => { blocked = true; return false; }, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, item.collider);
      if (!blocked) break; at.y += .7;
    }
    item.body.setEnabled(true); item.collider.setSensor(false); item.collider.setCollisionGroups(solidGroups); item.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    item.body.setTranslation(at, true); item.body.setRotation(item.initialRotation, true); item.body.setLinvel({ x: 0, y: 0, z: 0 }, true); item.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    item.mesh.position.copy(at); item.mesh.quaternion.copy(item.initialRotation);
    item.gone = false; item.returnAt = undefined; item.stuck = 0; item.mesh.visible = true; item.mesh.scale.setScalar(.001); popTo(item, 1, .55); setStage(item, 'free');
  }
  // The boxing machine takes in whatever lands on top of it and sends a box out instead.
  const intake = { queue: 0, elapsed: 0 };
  function swallow(item: Cargo, mouth: THREE.Vector3) {
    dropFromRigs(item); item.gone = true; item.collider.setSensor(true); item.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true); setStage(item, 'free');
    popTo(item, 0, .5, () => { intake.queue++; if (item.authored) { item.mesh.scale.setScalar(1); park(item, 7); } else removeCargo(item); }, mouth);
  }
  function release(item: Cargo, stage: Stage) { item.held = false; item.collider.setSensor(false); item.collider.setCollisionGroups(solidGroups); item.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true); setStage(item, stage); }
  // A production box keeps its known height; any other item is measured as it lies now, on its side or upright.
  const measured = new THREE.Box3(), measuredSize = new THREE.Vector3();
  const restingHalfHeight = (item: Cargo) => item.authored || item.spawned ? measured.setFromObject(item.mesh).getSize(measuredSize).y / 2 : item.halfHeight;
  function grip(item: Cargo) {
    item.held = true; item.stuck = 0; item.collider.setCollisionGroups(heldGroups); item.body.wakeUp();
    item.halfHeight = restingHalfHeight(item);
  }
  function attract(item: Cargo, goal: THREE.Vector3, velocity: THREE.Vector3, dt: number, strength = 1) {
    const p = item.body.translation(); const current = item.body.linvel();
    const acceleration = v3((goal.x - p.x) * 160 + (velocity.x - current.x) * 24, (goal.y - p.y) * 160 + (velocity.y - current.y) * 24 + 12, (goal.z - p.z) * 160 + (velocity.z - current.z) * 24).clampLength(0, 110);
    item.body.applyImpulse(acceleration.multiplyScalar(item.body.mass() * dt * strength), true);
  }
  // The belt an item rests on: its deck, or for an item too wide for the deck, the rails of its conveyor.
  function deckContact(item: Cargo): { normal: THREE.Vector3; stage: Stage } | null {
    let found: { normal: THREE.Vector3; stage: Stage } | null = null; let load = -Infinity; let onRails = false;
    const p = new THREE.Vector3().copy(item.body.translation());
    physics.contactPairsWith(item.collider, collider => {
      const surface = beltSurfaces.get(collider.handle);
      if (!surface) { if (railColliders.has(collider.handle) && !onRails) physics.contactPair(item.collider, collider, manifold => { if (Math.abs(manifold.normal().y) > .6) for (let i = 0; i < manifold.numContacts(); i++) if (manifold.contactDist(i) < .012) onRails = true; }); return; }
      if (surface.distanceToPoint(p) <= 0) return;
      physics.contactPair(item.collider, collider, manifold => {
        for (let i = 0; i < manifold.numContacts(); i++) if (manifold.contactDist(i) < .012 && manifold.contactImpulse(i) > load) {
          found = { normal: surface.normal, stage: beltStages.get(collider.handle)! }; load = manifold.contactImpulse(i);
        }
      });
    });
    if (found || !onRails) return found;
    // Resting on rails: the run passing closest beneath it.
    let nearest = .75; const along = new THREE.Vector3(); const closest = new THREE.Vector3();
    for (const run of beltRuns) {
      along.subVectors(run.end, run.start); const t = THREE.MathUtils.clamp(along.dot(closest.subVectors(p, run.start)) / along.lengthSq(), 0, 1);
      closest.copy(run.start).addScaledVector(along, t); const distance = Math.hypot(p.x - closest.x, p.z - closest.z);
      if (distance < nearest && p.y > closest.y && p.y < closest.y + 1.3) { nearest = distance; found = { normal: run.normal, stage: run.stage }; }
    }
    return found;
  }
  // Whether the item presses against another one ahead of it, along the way its belt pushes it.
  function queued(item: Cargo, velocity: THREE.Vector3) {
    const p = item.body.translation(); let waiting = false;
    physics.contactPairsWith(item.collider, collider => {
      const other = cargoByCollider.get(collider.handle); if (waiting || !other || other.gone) return;
      const q = other.body.translation(); if ((q.x - p.x) * velocity.x + (q.z - p.z) * velocity.z <= 0) return;
      physics.contactPair(item.collider, collider, manifold => { for (let i = 0; i < manifold.numContacts(); i++) if (manifold.contactDist(i) < .02) waiting = true; });
    });
    return waiting;
  }
  function drive(item: Cargo, velocity: THREE.Vector3, dt: number, powered = false) {
    const normal = deckContact(item)?.normal;
    // A belt that keeps pushing an item that will not move has jammed on it, unless the item is only waiting behind another.
    const current = item.body.linvel();
    if (normal && Math.hypot(velocity.x, velocity.z) > .4 && Math.hypot(current.x, current.z) < .08 && !queued(item, velocity)) item.stuck += dt; else item.stuck = Math.max(0, item.stuck - dt);
    if (!normal) return;
    item.beltContact = true;
    // Conveyor traction acts along the contacted deck. Its normal reaction,
    // gravity and collisions determine height and rotation, including landings.
    const target = velocity.clone().projectOnPlane(normal);
    if (target.lengthSq() > .00001) target.setLength(velocity.length());
    const moving = new THREE.Vector3().copy(current).projectOnPlane(normal);
    const impulse = target.sub(moving).multiplyScalar(Math.min(1, dt * (powered ? 60 : 16))).clampLength(0, dt * (powered ? 120 : 20)).multiplyScalar(item.body.mass());
    item.body.applyImpulse(impulse, true); item.beltImpulse.add(impulse);
  }
  function guideChute(item: Cargo, velocity: THREE.Vector3, dt: number) {
    const current = item.body.linvel(); const gain = Math.min(1, dt * 16); const mass = item.body.mass();
    item.body.applyImpulse({ x: (velocity.x - current.x) * mass * gain, y: 0, z: (velocity.z - current.z) * mass * gain }, true);
  }
  function follow(item: Cargo, path: THREE.Vector3[], speed: number, dt: number, climb = false, runOff = false) {
    const p = new THREE.Vector3().copy(item.body.translation()); let distance = Infinity; let segment = 0; let fraction = 0;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1]; const b = path[i]; const dx = b.x - a.x; const dz = b.z - a.z;
      const t = THREE.MathUtils.clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      const d = Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t);
      if (d < distance) { distance = d; segment = i; fraction = t; }
    }
    if (distance > 1.2 || p.y < -.4) { setStage(item, 'free'); return false; }
    const a = path[segment - 1]; const b = path[segment]; const projected = a.clone().lerp(b, fraction);
    const direction = b.clone().sub(a); direction.y = 0; direction.normalize();
    let goal = projected.clone().addScaledVector(direction, .32);
    const remaining = Math.hypot(projected.x - b.x, projected.z - b.z);
    if (remaining < .32) { goal = b.clone(); if (segment < path.length - 1) { const next = path[segment + 1].clone().sub(b); next.y = 0; goal.addScaledVector(next.normalize(), .32 - remaining); } }
    const last = path.at(-1)!; const atEnd = segment === path.length - 1 && Math.hypot(p.x - last.x, p.z - last.z) < .20;
    if (runOff && segment === path.length - 1 && remaining < .32) goal.copy(projected).addScaledVector(direction, .32);
    const velocity = goal.sub(p); velocity.y = 0;
    if (velocity.length() > .03) velocity.normalize().multiplyScalar(atEnd && !runOff ? 0 : speed);
    velocity.add(v3((projected.x - p.x) * 5, 0, (projected.z - p.z) * 5));
    drive(item, velocity, dt, runOff && climb);
    return runOff ? segment === path.length - 1 && fraction >= 1 : atEnd;
  }
  const deckCenterY = .78 - .275 + .1925 + .005;
  // Found once, not each time a box is made: the assembly intro may be carrying the machine while the simulation warms up.
  const boxingDeck = center(41, deckCenterY);
  const craneHome = pickup.clone().setY(deckCenterY + .32);
  const armHome = armPickup.clone().setY(deckCenterY + .1925 + .35);
  const armGripInset = .12; // Reach into the box instead of gripping at its top edge.
  const craneState = { carried: null as Cargo | null, state: 'idle' as 'idle' | 'approach' | 'magnetize' | 'carry' | 'return', elapsed: 0, goal: craneHome.clone(), from: craneHome.clone(), velocity: v3(0, 0, 0), angle: 0, fromAngle: 0 };
  const armState = { carried: null as Cargo | null, state: 'idle' as 'idle' | 'approach' | 'carry' | 'return', elapsed: 0, goal: armHome.clone(), from: armHome.clone(), velocity: v3(0, 0, 0), opening: 1, hold: null as { rotation: THREE.Quaternion; turn: number; turned: number } | null };
  const smooth = THREE.MathUtils.smoothstep;
  // The rigs were tuned for a production box. Anything taller or flatter is held and set down by its own height.
  const heightOffset = (item: Cargo) => item.halfHeight - .1925;
  // How far an item is from a pickup point, measured from where a production box's centre would be: the same test the rigs always used for boxes.
  // A prop is measured as it lies now, since it may have tipped over since it was last held.
  const fromPickup = (item: Cargo, point: THREE.Vector3) => { const p = item.body.translation(); return Math.hypot(p.x - point.x, p.y - (restingHalfHeight(item) - .1925) - point.y, p.z - point.z); };
  const pickable = (item: Cargo) => !item.held && !item.dragged && !item.gone && item.body.isDynamic();
  // A visitor took the load: the rig lets go and heads home from wherever it is.
  function dropFromRigs(item: Cargo) {
    if (craneState.carried === item) { craneState.carried = null; craneState.state = 'return'; craneState.elapsed = 0; craneState.from.copy(craneState.goal); craneState.fromAngle = craneState.angle; }
    if (armState.carried === item) { armState.carried = null; armState.state = 'return'; armState.elapsed = 0; armState.from.copy(armState.goal); }
    if (item.held) release(item, 'free');
  }
  const magnetLight = new THREE.PointLight(0x9cfff1, 0, 1.5); magnetLight.position.y = -.87; magnet.add(magnetLight);
  // The cable's mesh follows the rope. Nothing but its look depends on that, so the prewarm bends it only once, at the end.
  let cableShape: { points: THREE.Vector3[]; rotations: THREE.Quaternion[] } | null = null;
  const cablePoint = new THREE.Vector3(), cableNormal = new THREE.Vector3(), cableBlend = new THREE.Vector3();
  function bendCable() {
    if (!cableShape) return; const { points, rotations } = cableShape; cableShape = null;
    for (let i = 0; i < cablePositions.count; i++) {
      const along = THREE.MathUtils.clamp(-originalCablePositions[i * 3 + 1] / 1.1, 0, 1) * (points.length - 1);
      const segment = Math.min(points.length - 2, Math.floor(along));
      cablePoint.set(originalCablePositions[i * 3], 0, originalCablePositions[i * 3 + 2]).applyQuaternion(rotations[segment]).add(cableBlend.lerpVectors(points[segment], points[segment + 1], along - segment));
      cablePositions.setXYZ(i, cablePoint.x, cablePoint.y, cablePoint.z);
      cableNormal.fromArray(originalCableNormals, i * 3).applyQuaternion(rotations[segment]); cableNormals.setXYZ(i, cableNormal.x, cableNormal.y, cableNormal.z);
    }
    cablePositions.needsUpdate = cableNormals.needsUpdate = true; cable.geometry.computeBoundingSphere();
  }
  function poseCrane(goal: THREE.Vector3, angle: number, dt: number) {
    craneArm.rotation.y = angle;
    lift.position.set(goal.x, 3.5, goal.z); lift.rotation.y = angle;
    const length = Math.max(.12, 3.5 - .25 - .90 - goal.y - .1925);
    lift.updateMatrixWorld(true);
    rope.step(chain.getWorldPosition(new THREE.Vector3()), length, dt, !!craneState.carried, craneState.state !== 'carry' && craneState.state !== 'return' || craneState.state === 'carry' && craneState.elapsed > 2.3);
    const localPoints = rope.points.map(p => chain.worldToLocal(p.clone()));
    const down = v3(0, -1, 0);
    const rotations = localPoints.slice(1).map((p, i) => new THREE.Quaternion().setFromUnitVectors(down, p.clone().sub(localPoints[i]).normalize()));
    cableShape = { points: localPoints, rotations }; if (!prewarming) bendCable();
    magnet.position.copy(lift.worldToLocal(rope.end.clone()));
    const hang = rotations.at(-1)!.clone().slerp(new THREE.Quaternion(), .65);
    if (dt === 0) magnet.quaternion.copy(hang); else magnet.quaternion.slerp(hang, 1 - Math.exp(-dt * 10));
    const previous = magnetTarget.clone();
    magnetTarget.copy(magnet.localToWorld(v3(0, -.9, 0))).add(v3(0, -.1925, 0));
    magnetVelocity.copy(magnetTarget).sub(previous).divideScalar(dt || 1); if (dt === 0) magnetVelocity.set(0, 0, 0);
  }
  function updateCrane(dt: number) {
    craneState.elapsed += dt; const previous = craneState.goal.clone(); const goal = craneState.goal; const t = craneState.elapsed; let angle = 0;
    if (craneState.state === 'idle') {
      const occupied = cargo.some(c => c.stage === 'main' && new THREE.Vector3().copy(c.body.translation()).distanceTo(craneDrop) < 1);
      const item = !occupied && cargo.find(c => c.stage === 'input' && pickable(c) && fromPickup(c, pickup) < .24);
      if (item) { grip(item); craneState.carried = item; craneState.state = 'approach'; craneState.elapsed = 0; craneState.from.copy(goal); }
    } else if (craneState.state === 'approach') {
      const item = craneState.carried!; const p = item.body.translation(); goal.copy(craneState.from).lerp(pickup.clone().setY(p.y + .13 + heightOffset(item)), smooth(t, 0, .45));
      if (t >= .45) { craneState.state = 'magnetize'; craneState.elapsed = 0; }
    } else if (craneState.state === 'magnetize') {
      if (t >= .5) { craneState.state = 'carry'; craneState.elapsed = 0; craneState.from.copy(goal); }
    } else if (craneState.state === 'carry') {
      const swing = smooth(t, .65, 2.30); angle = -Math.PI / 2 * swing; const set = deckCenterY + 2 * heightOffset(craneState.carried!);
      goal.set(craneBase.x - radius * Math.sin(angle), t < .65 ? THREE.MathUtils.lerp(craneState.from.y, 1.6, smooth(t, 0, .65)) : t < 2.30 ? 1.6 : THREE.MathUtils.lerp(1.6, set, smooth(t, 2.30, 2.95)), craneBase.z - radius * Math.cos(angle));
    } else if (craneState.state === 'return') {
      angle = craneState.fromAngle * (1 - smooth(t, .45, 1.85));
      goal.set(craneBase.x - radius * Math.sin(angle), t < .45 ? THREE.MathUtils.lerp(craneState.from.y, 1.6, smooth(t, 0, .45)) : t < 1.85 ? 1.6 : THREE.MathUtils.lerp(1.6, craneHome.y, smooth(t, 1.85, 2.35)), craneBase.z - radius * Math.cos(angle));
      if (t >= 2.35) { craneState.state = 'idle'; craneState.elapsed = 0; }
    }
    craneState.angle = angle; craneState.velocity.copy(goal).sub(previous).divideScalar(dt || 1).clampLength(0, 8);
    const energized = craneState.state === 'magnetize' || craneState.state === 'carry'; magnetLight.intensity = THREE.MathUtils.lerp(magnetLight.intensity, energized ? 2 : 0, Math.min(1, dt * 8));
    poseCrane(goal, angle, dt);
    if (energized && craneState.carried) attract(craneState.carried, magnetTarget.clone().setY(magnetTarget.y - heightOffset(craneState.carried)), magnetVelocity, dt, craneState.state === 'magnetize' ? smooth(craneState.elapsed, 0, .22) : 1);
    if (craneState.state === 'carry' && t >= 3.10 && Math.hypot(magnetTarget.x - craneDrop.x, magnetTarget.z - craneDrop.z) < .10 && Math.hypot(magnetVelocity.x, magnetVelocity.z) < .45) {
      release(craneState.carried!, 'main'); craneState.carried = null; craneState.state = 'return'; craneState.elapsed = 0; craneState.from.copy(goal); craneState.fromAngle = angle; craneTransfers++;
    }
  }
  function poseArm(goal: THREE.Vector3) {
    const dx = goal.x - robotBase.x; const dz = goal.z - robotBase.z; const horizontal = Math.hypot(dx, dz); const vertical = goal.y - robotBase.y - .6;
    const l1 = .9; const l2 = 1.5; // The B arm's lower link and tool together are 1.5 units long.
    const distance = THREE.MathUtils.clamp(Math.hypot(horizontal, vertical), .605, 2.39);
    const elbow = Math.acos(THREE.MathUtils.clamp((distance * distance - l1 * l1 - l2 * l2) / (2 * l1 * l2), -1, 1));
    const shoulder = Math.atan2(horizontal, vertical) - Math.atan2(l2 * Math.sin(elbow), l1 + l2 * Math.cos(elbow));
    joints[0].rotation.y = -Math.atan2(dz, dx); joints[1].rotation.z = -shoulder; joints[2].rotation.z = -elbow; joints[3].rotation.z = 0;
  }
  function armSwing(goal: THREE.Vector3, from: THREE.Vector3, to: THREE.Vector3, progress: number) {
    const start = from.clone().sub(robotBase); const end = to.clone().sub(robotBase);
    const angle = THREE.MathUtils.lerp(Math.atan2(start.z, start.x), Math.atan2(end.z, end.x), progress);
    const reach = THREE.MathUtils.lerp(Math.hypot(start.x, start.z), Math.hypot(end.x, end.z), progress);
    goal.set(robotBase.x + Math.cos(angle) * reach, goal.y, robotBase.z + Math.sin(angle) * reach);
  }
  // The jaws clamp what they carry: it keeps the pose it was gripped in and turns with the arm, spun rather than
  // set so it stays a physical body. Over the swing the wrist adds the few degrees that set it down square.
  const turned = new THREE.Quaternion(), turning = new THREE.Quaternion(), up = v3(0, 1, 0);
  function turnWithArm(item: Cargo, hold: NonNullable<typeof armState.hold>, turn: number, dt: number) {
    const r = item.body.rotation(); turning.setFromAxisAngle(up, turn).multiply(hold.rotation).multiply(turned.set(r.x, r.y, r.z, r.w).invert());
    if (turning.w < 0) turning.set(-turning.x, -turning.y, -turning.z, -turning.w);
    const sine = Math.hypot(turning.x, turning.y, turning.z); const gain = sine > 1e-6 ? 2 * Math.atan2(sine, turning.w) / sine * 12 : 0;
    const spin = dt > 0 ? (turn - hold.turned) / dt : 0; hold.turned = turn;
    item.body.setAngvel({ x: turning.x * gain, y: turning.y * gain + spin, z: turning.z * gain }, true);
  }
  function updateArm(dt: number) {
    armState.elapsed += dt; const previous = armState.goal.clone(); const goal = armState.goal; const t = armState.elapsed;
    if (armState.state === 'idle') {
      armState.opening = 1;
      const item = cargo.find(c => c.stage === 'arm_wait' && pickable(c) && fromPickup(c, armPickup) < .3);
      if (item) { grip(item); armState.carried = item; armState.state = 'approach'; armState.elapsed = 0; armState.from.copy(goal); }
    } else if (armState.state === 'approach') {
      armState.opening = 1 - smooth(t, .28, .5);
      const item = armState.carried!; const grasp = new THREE.Vector3().copy(item.body.translation()).add(v3(0, item.halfHeight + .015 - armGripInset, 0));
      goal.copy(armState.from).lerp(grasp, smooth(t, 0, .5));
      if (t >= .5) { armState.state = 'carry'; armState.elapsed = 0; armState.from.copy(goal); }
    } else if (armState.state === 'carry') {
      armState.opening = smooth(t, 2.25, 2.4);
      const end = armDrop.clone().setY(deckCenterY + .1925 - armGripInset + 2 * heightOffset(armState.carried!)); const swing = smooth(t, .45, 1.80); armSwing(goal, armState.from, end, swing);
      if (!armState.hold) {
        // The base turns from where it gripped to where it sets down; the item turns as far, to the nearest quarter turn.
        const sweep = Math.atan2(armState.from.z - robotBase.z, armState.from.x - robotBase.x) - Math.atan2(end.z - robotBase.z, end.x - robotBase.x);
        const r = armState.carried!.body.rotation(); armState.hold = { rotation: new THREE.Quaternion(r.x, r.y, r.z, r.w), turn: Math.round(sweep / (Math.PI / 2)) * Math.PI / 2, turned: 0 };
      }
      goal.y = t < .45 ? THREE.MathUtils.lerp(armState.from.y, 1.65, smooth(t, 0, .45)) : t < 1.80 ? 1.65 + .1 * Math.sin(swing * Math.PI) : THREE.MathUtils.lerp(1.65, end.y, smooth(t, 1.80, 2.25));
      if (t >= 2.4) { release(armState.carried!, 'launcher'); armState.carried = null; armState.state = 'return'; armState.elapsed = 0; armState.from.copy(goal); robotTransfers++; }
    } else if (armState.state === 'return') {
      armState.opening = 1;
      const swing = smooth(t, .35, 1.70); armSwing(goal, armState.from, armHome, swing);
      goal.y = t < .35 ? THREE.MathUtils.lerp(armState.from.y, 1.65, smooth(t, 0, .35)) : t < 1.70 ? 1.65 : THREE.MathUtils.lerp(1.65, armHome.y, smooth(t, 1.70, 2.05));
      if (t >= 2.05) { armState.state = 'idle'; armState.elapsed = 0; }
    }
    armState.velocity.copy(goal).sub(previous).divideScalar(dt || 1).clampLength(0, 8);
    for (const finger of fingers) finger.pivot.quaternion.setFromAxisAngle(finger.axis, THREE.MathUtils.lerp(.12, .75, armState.opening));
    poseArm(goal);
    if (armState.state === 'carry' && armState.carried && armState.hold) {
      attract(armState.carried, goal.clone().add(v3(0, armGripInset - armState.carried.halfHeight, 0)), armState.velocity, dt);
      turnWithArm(armState.carried, armState.hold, armState.hold.turn * smooth(t, .45, 1.80), dt);
    } else armState.hold = null;
  }
  function updateAliens(dt: number) {
    for (const alien of aliens) {
      alien.elapsed += dt;
      if (alien.phase === 'tube') {
        alien.progress = Math.min(1, alien.progress + dt * .10); const p = tube.getPointAt(alien.progress); alien.body.setNextKinematicTranslation(p);
        if (alien.progress === 1) { alien.phase = 'fall'; alien.elapsed = 0; alien.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true); }
      } else if (alien.phase === 'fall') {
        if (alien.body.translation().y < 1.70) { alien.phase = 'boxing'; alien.elapsed = 0; alien.mesh.visible = false; alien.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true); }
      } else if (alien.phase === 'boxing') {
        const blocked = cargo.some(c => !c.authored && new THREE.Vector3().copy(c.body.translation()).distanceTo(inputOutput) < .9);
        if (alien.elapsed > .8 && !blocked && createBox(boxingDeck)) { boxed++; alien.phase = 'waiting'; alien.elapsed = 0; }
      } else if (alien.elapsed > 6) { alien.phase = 'tube'; alien.progress = 0; alien.elapsed = 0; alien.mesh.visible = true; alien.body.setNextKinematicTranslation(tube.getPointAt(0)); }
      alien.mesh.rotation.y = simTime * .45;
    }
  }
  // Whatever the boxing machine swallowed leaves it as a box, between the aliens' own.
  const boxingMouth = point(41, 0, 1.75, 0); const boxingInside = point(41, 0, 1.2, 0);
  function updateIntake(dt: number) {
    for (const item of cargo) {
      if (item.gone || item.held || item.dragged || !item.body.isDynamic()) continue; const p = item.body.translation();
      if (Math.abs(p.x - boxingMouth.x) < .62 && Math.abs(p.z - boxingMouth.z) < .78 && p.y > boxingMouth.y - .15 && p.y < boxingMouth.y + 1.1) swallow(item, boxingInside);
    }
    if (!intake.queue) { intake.elapsed = 0; return; }
    intake.elapsed += dt; const blocked = cargo.some(c => !c.authored && !c.spawned && new THREE.Vector3().copy(c.body.translation()).distanceTo(inputOutput) < .9);
    if (intake.elapsed > 1.4 && !blocked && !aliens.some(alien => alien.phase === 'boxing') && createBox(boxingDeck)) { boxed++; intake.queue--; intake.elapsed = 0; }
  }
  // The line stage of the belt an item rests on, if any.
  const beltUnder = (item: Cargo) => deckContact(item)?.stage;
  function updateCargo(dt: number) {
    for (const item of [...cargo]) {
      item.beltContact = false; item.beltImpulse.set(0, 0, 0);
      if (item.gone) { if (item.returnAt !== undefined && simTime >= item.returnAt) returnHome(item); continue; }
      if (item.dragged) continue;
      if (item.held) {
        // Stop the pickup belt while its gripper approaches. Cargo remains
        // physically supported and can move freely once the grip lifts it.
        if ((craneState.carried === item && craneState.state === 'approach') || (armState.carried === item && armState.state === 'approach')) drive(item, v3(0, 0, 0), dt);
        continue;
      }
      item.age += dt; const p = new THREE.Vector3().copy(item.body.translation());
      if (p.y < -8 || Math.abs(p.x) > 35 || Math.abs(p.z) > 35) { if (item.authored) park(item, 1.2); else removeCargo(item); continue; }
      // A prop jammed on the line (too big for a machine, wedged in a turn) is cleared away and returns home.
      if (item.stuck > 5 && !item.pop && (item.authored || item.spawned)) { item.stuck = 0; item.gone = true; popTo(item, 0, .45, () => { if (item.authored) { item.mesh.scale.setScalar(1); park(item, 1.5); } else removeCargo(item); }); continue; }
      // Anything set down on a belt rides it like a box, and anything dropped in the hopper slides down its chute.
      // A body at rest is asleep until something touches it, so it has not newly landed anywhere: it is not looked at.
      if (((item.stage === 'free' && item.age > .4) || (item.stage === 'flying' && item.age > 2)) && !item.body.isSleeping()) {
        const stage = beltUnder(item); const velocity = item.body.linvel();
        if (stage) setStage(item, stage);
        else if (Math.hypot(p.x - hopperMouth.x, p.z - hopperMouth.z) < .46 && p.y < hopperMouth.y + .34 && p.y > hopperMouth.y - .6 && velocity.y < 0) setStage(item, 'hopper');
      }
      switch (item.stage) {
        case 'input': {
          const ahead = cargo.find(c => c !== item && c.stage === 'input' && Math.abs(c.body.translation().z - p.z) < .4 && c.body.translation().x > p.x && c.body.translation().x - p.x < .78);
          if (ahead) drive(item, v3(0, 0, (-3 - p.z) * 5), dt); else follow(item, paths.input, 1.1, dt);
          break;
        }
        case 'main': if (follow(item, paths.main, 1, dt)) { const rear = sorted++ % 2 === 0; rear ? left++ : right++; setStage(item, rear ? 'left' : 'right'); } break;
        case 'left':
          if (p.z < -1.8 && p.z > -2.2 && p.x < 2.85 && p.x > 2.15) setStage(item, 'left_machine');
          else if (follow(item, paths.left, 1.25, dt)) setStage(item, 'arm_wait'); break;
        case 'left_machine':
          if (follow(item, coveredTurn, 1.25, dt, false, true)) setStage(item, 'left'); break;
        case 'arm_wait': drive(item, v3((armPickup.x - p.x) * 4, 0, (armPickup.z - p.z) * 4), dt); break;
        case 'launcher': if (follow(item, paths.launcher, 10, dt, true, true) && !item.beltContact) { setStage(item, 'flying'); shipped++; } break;
        case 'right': if (follow(item, paths.right, 7, dt, true, true) && !item.beltContact) setStage(item, 'hopper_flight'); break;
        case 'hopper_flight': {
          const delta = hopperMouth.clone().sub(p); const velocity = item.body.linvel();
          // A soft attraction acts only near the mouth and while descending; it does not teleport a flying box.
          if (delta.length() < 1.3 && velocity.y < .5) {
            const mass = item.body.mass(); item.body.applyImpulse({ x: (delta.x * 18 - velocity.x * 3) * mass * dt, y: 0, z: (delta.z * 14 - velocity.z * 2) * mass * dt }, true);
          }
          if (Math.hypot(delta.x, delta.z) < .46 && p.y < hopperMouth.y + .34 && velocity.y < 0) { setStage(item, 'hopper'); hopperCaught++; }
          else if (item.age > 2.5) setStage(item, 'free');
          break;
        }
        case 'hopper': {
          // Gravity carries the box through the mouth; the guide only steers it
          // down the enclosed chute and onto its real conveyor deck.
          const low = p.y < 1.10; const aim = low ? hopperOutlet : v3(hopperMouth.x, p.y, 4);
          guideChute(item, v3((aim.x - p.x) * 5, 0, low ? 1.25 : (aim.z - p.z) * 3), dt);
          if (p.y < 1.05 && p.z > 4.55) setStage(item, 'outlet');
          break;
        }
        case 'outlet': if (follow(item, paths.outlet, 1.2, dt, true, true)) setStage(item, 'drop'); break;
        case 'drop':
          drive(item, v3(-1.3, 0, (5.5 - p.z) * 4), dt);
          if (p.x < -2.60 && item.beltContact) { drops++; setStage(item, 'exit'); }
          else if (item.age > 2.5) setStage(item, 'free'); break;
        case 'exit':
          if (follow(item, paths.exit, 1.3, dt, false, true)) { setStage(item, 'flying'); exited++; } break;
      }
    }
  }
  const factoryLights = new FactoryLights(layout.objects, placed, palette!);
  function updateLights(dt: number) {
    factoryLights.update({ time: simTime, craneBusy: craneState.state !== 'idle', armBusy: armState.state !== 'idle', armPhase: armState.state, gripperOpening: armState.opening, boxing: aliens.some(alien => alien.phase === 'boxing') || intake.queue > 0, boxed, sorted, shipped, robotTransfers, exited, left, right,
      // Every item counts: the scanners flag anything on the line that is not a box.
      boxes: cargo.filter(item => !item.gone).map(item => ({ ...item.body.translation(), id: item.id, kind: item.kind, stage: item.stage })),
    }, dt, !prewarming);
  }
  function step(dt: number) {
    simTime += dt; updateAliens(dt); updateIntake(dt); updateCrane(dt); updateArm(dt); updateDoor(dt); poseRigColliders(); updateCargo(dt); updateStrays(); updateDrag(dt); updatePops(dt); physics.timestep = dt; physics.step();
    for (const item of cargo) { item.mesh.position.copy(item.body.translation()); item.mesh.quaternion.copy(item.body.rotation()); }
    for (const alien of aliens) alien.mesh.position.copy(alien.body.translation());
    placeLanding(); updateLights(dt);
  }
  // The factory is shown already running: the real simulation runs this long first, which keeps belt contacts, suspended
  // cargo and rig poses true. By 26 s the line has settled into its loop, with boxes on the input belt, both branches and
  // the exit line, and the crane and arm have each made a transfer.
  const prewarmFrames = 26 * 60; let prewarmLeft = prewarmFrames;
  /** Runs the prewarm for about `budget` milliseconds, then hands back. */
  function prewarmFor(budget: number) {
    if (!prewarmLeft) return;
    // A light on a waiting rig keeps the value the simulation gives it; it is dark only on screen.
    const waiting = intro?.pieces.filter(piece => piece.delay === Infinity).flatMap(piece => piece.lights) ?? [];
    for (const entry of waiting) entry.light.intensity = entry.intensity;
    const until = performance.now() + budget; prewarming = true;
    try { do step(1 / 60); while (--prewarmLeft && performance.now() < until); } finally { prewarming = false; }
    for (const entry of waiting) { entry.intensity = entry.light.intensity; entry.light.intensity = 0; }
    if (prewarmLeft) return;
    // What the prewarm left for its end: the cable takes the rope's shape, and the lamps and screens catch up.
    bendCable(); updateLights(0); dirty = true;
    joinIntro();
  }
  const finishPrewarm = () => prewarmFor(Infinity);
  report(.72);
  // Batch only fixed geometry. The crane, arm, and every loose prop remain independently movable.
  // The merge is planned while loading, with every piece in place. The assembly intro moves each
  // placed piece on its own, so the merged meshes replace the pieces only once it lands.
  type Batch = { meshes: THREE.Mesh[]; merged: THREE.Mesh };
  function planBatches() {
    objects.updateMatrixWorld(true); const groups = new Map<string, { material: THREE.Material; meshes: THREE.Mesh[]; geometries: THREE.BufferGeometry[] }>();
    objects.traverse(o => {
      if (!(o instanceof THREE.Mesh) || Array.isArray(o.material) || o.material.transparent || o.userData.factoryLight) return;
      const signature = (Object.entries(o.geometry.attributes) as [string, THREE.BufferAttribute][]).map(([key, value]) => `${key}:${value.itemSize}:${value.normalized}`).join('|'); const key = o.material.uuid + signature;
      let group = groups.get(key); if (!group) { group = { material: o.material, meshes: [], geometries: [] }; groups.set(key, group); }
      group.meshes.push(o); group.geometries.push(o.geometry.clone().applyMatrix4(o.matrixWorld));
    });
    const plan: Batch[] = [];
    for (const group of groups.values()) {
      const geometry = group.meshes.length > 1 ? mergeGeometries(group.geometries, false) : null; group.geometries.forEach(g => g.dispose()); if (!geometry) continue;
      const merged = new THREE.Mesh(geometry, group.material); merged.castShadow = true; merged.receiveShadow = true; plan.push({ meshes: group.meshes, merged });
    }
    return plan;
  }
  let batches: Batch[] | null = null; let batched = false;
  function batchOnce() {
    if (batched) return; batched = true;
    for (const { meshes, merged } of batches ??= planBatches()) { meshes.forEach(mesh => mesh.removeFromParent()); objects.add(merged); }
  }
  const tilt = new THREE.Vector2();
  const motionQuery = matchMedia('(prefers-reduced-motion: reduce)'); let reduced = motionQuery.matches;
  let developmentPaused = false;
  const baseOrbit = new THREE.Spherical().setFromVector3(cameraBase.clone().sub(target));
  // Assembly intro: the floor rises, then each piece drops in from the back of
  // the room toward the viewer. Structures land first, then machines, fixtures
  // and finally the cargo. The simulation holds still until everything lands.
  // It plays while the prewarm finishes. Meanwhile what the prewarm moves waits out of sight: the crane, lift and arm
  // keep their place in the intro without landing, and everything loose stays hidden. They join the intro once the
  // prewarm is done, from wherever it left them (joinIntro).
  // A piece hides by clearing its meshes' layers, not their visibility. Layers are not inherited,
  // so a light inside a piece (the magnet's, a scanner's) stays in the scene and only dims. The
  // light count every lit shader was compiled for never changes, so nothing compiles mid-intro.
  type IntroPart = { object: THREE.Object3D; mask: number };
  type IntroLight = { light: THREE.Light; intensity: number };
  type IntroPiece = { object: THREE.Object3D; position: THREE.Vector3; scale: THREE.Vector3; pivot: THREE.Vector3; parts: IntroPart[]; lights: IntroLight[]; delay: number; duration: number; drop: number; overshoot: number };
  function introParts(object: THREE.Object3D) {
    const parts: IntroPart[] = []; const lights: IntroLight[] = [];
    object.traverse(o => { if (o instanceof THREE.Light) lights.push({ light: o, intensity: o.intensity }); else if (o instanceof THREE.Mesh) parts.push({ object: o, mask: o.layers.mask }); });
    return { parts, lights };
  }
  const introShown = (piece: IntroPiece) => piece.parts.some(part => part.object.layers.mask !== 0);
  const introTiming = [
    { offset: 0, duration: .62, drop: 2.6, overshoot: .7 }, // walls, doors, catwalks
    { offset: .12, duration: .56, drop: 2.2, overshoot: 1.2 }, // machines, belts, pipes, rigs
    { offset: .22, duration: .5, drop: 1.8, overshoot: 1.6 }, // screens, lamps, levers, markings
    { offset: .3, duration: .46, drop: 1.5, overshoot: 1.9 }, // loose props, cargo, aliens
  ];
  const cameraIntro = { theta: 0, phi: 0, zoom: 1 };
  // `end` is Infinity until the waiting pieces have joined; `landed` is when the rest are down, and `settle` the
  // usual length, which the camera keeps to whenever they join.
  type IntroDepth = { near: number; far: number };
  let intro: { time: number; playing: boolean; end: number; landed: number; settle: number; floorY: number; pieces: IntroPiece[]; depth: IntroDepth } | null = null;
  function introTier(asset: string) {
    if (/^(structure-|door|catwalk)/.test(asset)) return 0;
    if (/^(conveyor|machine|scanner|hopper|pipe|crane|robot)/.test(asset)) return 1;
    if (/^(screen|lever|warning|indicator|button)/.test(asset)) return 2;
    return 3;
  }
  // When each piece lands: by tier, then from the back of the room to the front. The first call measures the room's depth
  // for later ones; `first` keeps a later call's pieces from repeating the jitter of earlier ones.
  function introPieces(list: THREE.Object3D[], first = 0, room?: IntroDepth) {
    const assets = new Map(layout.objects.map(definition => [definition.id, definition.asset]));
    const carried = new Map(cargo.map(item => [item.mesh as THREE.Object3D, item]));
    const view = v3(cameraBase.x - target.x, 0, cameraBase.z - target.z).normalize();
    scene.updateMatrixWorld(true);
    const entries = list.filter(object => object !== lift).flatMap(object => {
      const bounds = new THREE.Box3().setFromObject(object); if (bounds.isEmpty()) return [];
      const item = carried.get(object); const asset = assets.get(object.name) ?? item?.asset ?? 'oopi';
      const pivot = bounds.getCenter(new THREE.Vector3()); pivot.y = bounds.min.y;
      // Production cargo and the tube's aliens follow the props, after their belts and pipes.
      return [{ object, tier: introTier(asset), late: !item?.authored && !assets.has(object.name), pivot, depth: pivot.x * view.x + pivot.z * view.z }];
    });
    const depth = room ?? { near: Math.max(...entries.map(entry => entry.depth)), far: Math.min(...entries.map(entry => entry.depth)) };
    const pieces = entries.map(({ object, tier, late, pivot, depth: at }, index): IntroPiece => {
      const timing = introTiming[tier]; const wave = THREE.MathUtils.clamp((at - depth.far) / Math.max(depth.near - depth.far, 1e-3), 0, 1);
      const jitter = ((Math.sin((first + index) * 12.9898 + 4.1) * 43758.5453) % 1 + 1) % 1;
      return { object, position: object.position.clone(), scale: object.scale.clone(), pivot, ...introParts(object), delay: .24 + timing.offset + wave * .8 + jitter * .06 + (late ? .06 : 0), duration: timing.duration, drop: timing.drop, overshoot: timing.overshoot };
    });
    // The lift hangs from the crane's arm: it shares the crane's pivot and timing.
    const cranePiece = pieces.find(piece => piece.object === crane);
    if (cranePiece) pieces.push({ ...cranePiece, object: lift, position: lift.position.clone(), scale: lift.scale.clone(), ...introParts(lift) });
    return { pieces, depth };
  }
  const warmedRigs: THREE.Object3D[] = [crane, lift, robot];
  function prepareIntro() {
    const { pieces, depth } = introPieces([...objects.children, ...rigs.children, ...moving.children].filter(object => object !== floor));
    const settle = Math.max(...pieces.map(piece => piece.delay + piece.duration)); const waiting = prewarmLeft > 0;
    const kept = waiting ? pieces.filter(piece => piece.object.parent !== moving) : pieces;
    if (waiting) { moving.visible = false; for (const piece of kept) if (warmedRigs.includes(piece.object)) piece.delay = Infinity; }
    const landed = Math.max(...kept.filter(piece => piece.delay !== Infinity).map(piece => piece.delay + piece.duration));
    intro = { time: 0, playing: false, end: waiting ? Infinity : settle, landed, settle, floorY: floor.position.y, pieces: kept, depth };
    poseIntro(0); camera.position.copy(cameraIdeal()); camera.lookAt(target);
  }
  // The prewarm is done: the rigs and everything loose join the intro where it left them, on their usual schedule if
  // there is still time for it, or else squeezed into a shorter one starting now, in the same order.
  function joinIntro() {
    if (!intro) return;
    const waiting = intro.pieces.filter(piece => piece.delay === Infinity);
    for (const piece of waiting) { for (const part of piece.parts) part.object.layers.mask = part.mask; for (const { light, intensity } of piece.lights) light.intensity = intensity; }
    moving.visible = true;
    const { pieces } = introPieces([...waiting.map(piece => piece.object), ...moving.children], intro.pieces.length, intro.depth);
    if (pieces.length) {
      const first = Math.min(...pieces.map(piece => piece.delay)); const last = Math.max(...pieces.map(piece => piece.delay));
      const start = Math.max(first, intro.time + .05); const squeeze = last > first ? THREE.MathUtils.clamp((last - start) / (last - first), .4, 1) : 1;
      for (const piece of pieces) piece.delay = start + (piece.delay - first) * squeeze;
    }
    intro.pieces = intro.pieces.filter(piece => piece.delay !== Infinity).concat(pieces);
    intro.end = Math.max(intro.landed, ...pieces.map(piece => piece.delay + piece.duration));
    poseIntro(intro.time);
  }
  function poseIntro(time: number) {
    if (!intro) return;
    const rise = easeOutCubic(THREE.MathUtils.clamp(time / .65, 0, 1));
    floor.scale.set(.86 + .14 * rise, 1, .86 + .14 * rise); floor.position.y = intro.floorY - .8 * (1 - rise);
    const seatMaterial = seat.mesh.material as THREE.MeshBasicMaterial; seat.mesh.scale.set(.86 + .14 * rise, .86 + .14 * rise, 1); seatMaterial.opacity = seatMaterial.userData.opacity * rise;
    for (const piece of intro.pieces) {
      const progress = THREE.MathUtils.clamp((time - piece.delay) / piece.duration, 0, 1);
      for (const part of piece.parts) part.object.layers.mask = progress > 0 ? part.mask : 0;
      for (const { light, intensity } of piece.lights) light.intensity = progress > 0 ? intensity : 0;
      if (!progress) continue;
      const grow = THREE.MathUtils.lerp(.4, 1, easeOutBack(progress, piece.overshoot));
      piece.object.scale.copy(piece.scale).multiplyScalar(grow);
      piece.object.position.copy(piece.position).sub(piece.pivot).multiplyScalar(grow).add(piece.pivot);
      piece.object.position.y += piece.drop * (1 - easeOutCubic(progress));
    }
    const settle = 1 - (1 - THREE.MathUtils.clamp(time / intro.settle, 0, 1)) ** 4;
    cameraIntro.theta = -.26 * (1 - settle); cameraIntro.phi = -.05 * (1 - settle); cameraIntro.zoom = .9 + .1 * settle;
    if (camera.zoom !== cameraIntro.zoom) { camera.zoom = cameraIntro.zoom; camera.updateProjectionMatrix(); }
  }
  function completeIntro(snapCamera = false) {
    finishPrewarm(); if (!intro) return;
    for (const piece of intro.pieces) {
      piece.object.position.copy(piece.position); piece.object.scale.copy(piece.scale);
      for (const part of piece.parts) part.object.layers.mask = part.mask;
      for (const { light, intensity } of piece.lights) light.intensity = intensity;
    }
    floor.scale.set(1, 1, 1); floor.position.y = intro.floorY; intro = null;
    const seatMaterial = seat.mesh.material as THREE.MeshBasicMaterial; seat.mesh.scale.set(1, 1, 1); seatMaterial.opacity = seatMaterial.userData.opacity;
    cameraIntro.theta = cameraIntro.phi = 0; cameraIntro.zoom = 1; camera.zoom = 1; camera.updateProjectionMatrix();
    if (snapCamera) { camera.position.copy(cameraIdeal()); camera.lookAt(target); }
    batchOnce(); accumulator = 0; dirty = true;
  }
  function cameraIdeal() {
    const orbit = baseOrbit.clone(); orbit.theta += tilt.x * .18 + cameraIntro.theta; orbit.phi += tilt.y * .12 + cameraIntro.phi;
    return new THREE.Vector3().setFromSpherical(orbit).add(target);
  }
  const mouse = { x: 0, y: 0, present: false };
  function pointerMove(event: PointerEvent) {
    if (event.pointerType !== 'mouse') return;
    tilt.set(THREE.MathUtils.clamp(event.clientX / innerWidth * 2 - 1, -1, 1), THREE.MathUtils.clamp(event.clientY / innerHeight * 2 - 1, -1, 1));
    mouse.x = event.clientX; mouse.y = event.clientY; mouse.present = true;
  }
  function pointerLeave(event: PointerEvent) { if (!event.relatedTarget) { tilt.set(0, 0); mouse.present = false; } }
  function pointerBlur() { tilt.set(0, 0); mouse.present = false; endDrag(); }
  // Grabbing: a prop under the pointer can be picked up, carried over the factory and set down or tossed.
  // It stays a physical body all the while, pulled toward a point that floats a little above whatever lies
  // under the pointer, so it knocks into things on the way and lands where the ring below it shows.
  const interactive = () => !intro && !reduced && !options().paused;
  const screenRay = new THREE.Raycaster(); const screenNdc = new THREE.Vector2();
  function rayAt(clientX: number, clientY: number) {
    const rect = canvas.getBoundingClientRect(); screenNdc.set((clientX - rect.left) / rect.width * 2 - 1, 1 - (clientY - rect.top) / rect.height * 2);
    camera.updateMatrixWorld(); screenRay.setFromCamera(screenNdc, camera); return screenRay.ray.clone();
  }
  const grabbable = (item: Cargo | undefined): item is Cargo => !!item && !item.gone && !item.pop && item.body.isDynamic() && item.mesh.visible;
  const identity = { x: 0, y: 0, z: 0, w: 1 };
  // What the pointer is over: the first surface along its ray that it cannot see through, glass excepted and machine
  // shells included. Small props are hard to hit exactly, so a thin ball (thicker for a finger) swept along the ray
  // also finds one just beside the pointer, as long as that one is in view.
  function pick(clientX: number, clientY: number, slack: number): Cargo | 'door' | null {
    const ray = rayAt(clientX, clientY); const solid = (collider: RAPIER.Collider) => !seeThrough.has(collider.handle);
    const opaque = (collider: RAPIER.Collider) => occluders.has(collider.handle) || (!collider.isSensor() && solid(collider));
    const hit = physics.castRay(new RAPIER.Ray(ray.origin, ray.direction), 500, true, undefined, undefined, undefined, undefined, opaque);
    const target = (collider: RAPIER.Collider) => { const item = cargoByCollider.get(collider.handle); return grabbable(item) ? item : collider === doorCollider && door.phase === 'closed' ? 'door' as const : null; };
    if (hit) { const found = target(hit.collider); if (found) return found; }
    const near = physics.castShape(ray.origin, identity, ray.direction, new RAPIER.Ball(slack), 0, 500, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, undefined, collider => solid(collider) && !!target(collider));
    if (!near) return null;
    // In view where the ball touched it, or at its centre: a ray parallel to the pointer's reaches it before anything else.
    const centre = new THREE.Vector3().copy(near.collider.translation()); const touch = new THREE.Vector3().copy(near.witness1).lerp(centre, .15);
    const seen = (point: THREE.Vector3) => physics.castRay(new RAPIER.Ray(point.clone().addScaledVector(ray.direction, -point.clone().sub(ray.origin).dot(ray.direction)), ray.direction), 500, true, undefined, undefined, undefined, undefined, opaque)?.collider.handle === near.collider.handle;
    return seen(touch) || seen(centre) ? target(near.collider) : null;
  }
  type Drag = { item: Cargo; pointerId: number; x: number; y: number; halfHeight: number; reach: number; probe: RAPIER.Ball; sweep: RAPIER.Cuboid; goal: THREE.Vector3; height: number };
  let drag: Drag | null = null; let doorPress: { pointerId: number; x: number; y: number } | null = null; let pressing = false;
  const hoverLift = .45;
  // The highest surface under a ball dropped at (x, z) from `top`, ignoring the dragged item and the moving rigs.
  function groundBelow(x: number, z: number, top: number, probe: RAPIER.Ball, item: Cargo) {
    const hit = physics.castShape({ x, y: top, z }, identity, { x: 0, y: -1, z: 0 }, probe, 0, top + 1, true, RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC | RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, item.body);
    return hit ? top - hit.time_of_impact - probe.radius : floorY;
  }
  // Props stay inside the walls and on the platform.
  function keepInside(p: THREE.Vector3, reach: number) {
    const margin = reach + .05;
    p.x = THREE.MathUtils.clamp(p.x, (p.z < 3.9 ? -8.8 : -10) + margin, 10 - margin);
    p.z = THREE.MathUtils.clamp(p.z, (p.x < -4.5 ? -4.8 : -6.8) + margin, 10 - margin);
    return p;
  }
  // Where the prop goes: a box of its size, reaching `hoverLift` further down, is swept along the pointer's ray from
  // the camera and stops at the first thing it meets. The prop floats there, over the floor, a belt or a machine.
  function aim(state: Drag) {
    const { origin, direction } = rayAt(state.x, state.y);
    const hit = physics.castShape(origin, identity, direction, state.sweep, 0, 500, true, RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC | RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, state.item.body);
    const toi = hit ? hit.time_of_impact : (floorY + state.sweep.halfExtents.y - origin.y) / Math.min(direction.y, -.05);
    const point = origin.clone().addScaledVector(direction, toi); point.y += hoverLift / 2;
    const inside = keepInside(point.clone(), state.reach);
    // Held against the walls, it settles at the height of whatever is below it there.
    if (inside.distanceToSquared(point) > 1e-4) inside.y = groundBelow(inside.x, inside.z, 12, state.probe, state.item) + state.halfHeight + hoverLift;
    state.goal.copy(inside);
  }
  function updateDrag(dt: number) {
    if (!drag) return;
    const { item } = drag; drag.height = THREE.MathUtils.lerp(drag.height, drag.goal.y, 1 - Math.exp(-dt * 16));
    const goal = drag.goal.clone().setY(drag.height); const p = item.body.translation(); const v = item.body.linvel(); const mass = item.body.mass();
    const pull = v3((goal.x - p.x) * 140 - v.x * 20, (goal.y - p.y) * 140 - v.y * 20 + 12, (goal.z - p.z) * 140 - v.z * 20).clampLength(0, 90);
    item.body.applyImpulse(pull.multiplyScalar(mass * dt), true);
    // A gentle torque turns it upright while it hangs from the pointer.
    const r = item.body.rotation(); const up = v3(0, 1, 0).applyQuaternion(new THREE.Quaternion(r.x, r.y, r.z, r.w)).cross(v3(0, 1, 0)); const w = item.body.angvel();
    const inertia = item.body.principalInertia(); const scale = (inertia.x + inertia.y + inertia.z) / 3 * dt;
    item.body.applyTorqueImpulse({ x: (up.x * 30 - w.x * 5) * scale, y: -w.y * 4 * scale, z: (up.z * 30 - w.z * 5) * scale }, true);
  }
  // A ring on the surface below the carried prop marks where it will land. It is hidden by its layers, not its
  // visibility, so the startup shader compile sees its material.
  const landing = new THREE.Mesh(new THREE.RingGeometry(.78, 1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x5f4c79, transparent: true, opacity: .55, depthWrite: false, side: THREE.DoubleSide }));
  landing.renderOrder = 2; landing.layers.disableAll(); scene.add(landing);
  function placeLanding() {
    if (!drag) { if (landing.layers.mask) { landing.layers.disableAll(); dirty = true; } return; }
    const p = drag.item.body.translation(); const ground = groundBelow(p.x, p.z, p.y, drag.probe, drag.item);
    landing.position.set(p.x, ground + .015, p.z); landing.scale.setScalar(drag.reach + .06); landing.layers.enable(0);
  }
  function startDrag(item: Cargo, event: PointerEvent) {
    dropFromRigs(item); setStage(item, 'free'); item.dragged = true; item.stuck = 0; item.collider.setCollisionGroups(solidGroups); item.body.setAngularDamping(5); item.body.wakeUp();
    const size = new THREE.Box3().setFromObject(item.mesh).getSize(new THREE.Vector3()); const reach = Math.max(size.x, size.z) / 2;
    const probe = new RAPIER.Ball(THREE.MathUtils.clamp(Math.min(size.x, size.z) * .4, .08, .3));
    const sweep = new RAPIER.Cuboid(Math.min(size.x / 2, .5) * .85, size.y / 2 + hoverLift / 2, Math.min(size.z / 2, .5) * .85);
    drag = { item, pointerId: event.pointerId, x: event.clientX, y: event.clientY, halfHeight: size.y / 2, reach, probe, sweep, goal: new THREE.Vector3(), height: item.body.translation().y };
    aim(drag); highlight(item); canvas.style.cursor = 'grabbing'; dirty = true;
  }
  function endDrag() {
    if (!drag) return; const { item } = drag; drag = null;
    item.dragged = false; item.body.setAngularDamping(item.angularDamping); setStage(item, 'free');
    // A flick tosses it, but not out of the building.
    const v = item.body.linvel(); const fast = Math.hypot(v.x, v.z); const keep = fast > 6 ? 6 / fast : 1;
    item.body.setLinvel({ x: v.x * keep, y: THREE.MathUtils.clamp(v.y, -6, 4), z: v.z * keep }, true);
    highlight(null); canvas.style.cursor = ''; placeLanding(); dirty = true;
  }
  // The prop under the mouse brightens a touch, along with the closed garage door.
  const lifted = palette!.clone(); lifted.emissive.set(0xffffff); lifted.emissiveIntensity = .14;
  let lit: Cargo | 'door' | null = null;
  function highlight(target: Cargo | 'door' | null) {
    if (lit === target) return;
    const paint = (root: THREE.Object3D | undefined, from: THREE.Material, to: THREE.Material) => root?.traverse(o => { if (o instanceof THREE.Mesh && o.material === from) o.material = to; });
    paint(lit === 'door' ? garage : lit?.mesh, lifted, palette!); lit = target; paint(target === 'door' ? garage : target?.mesh, palette!, lifted); dirty = true;
  }
  function hover() {
    if (drag) return;
    const rect = mouse.present && interactive() ? canvas.getBoundingClientRect() : null;
    const over = !!rect && mouse.x >= rect.left && mouse.x <= rect.right && mouse.y >= rect.top && mouse.y <= rect.bottom;
    const target = over ? pick(mouse.x, mouse.y, .1) : null;
    highlight(target); const cursor = target === 'door' ? 'pointer' : target ? 'grab' : ''; if (canvas.style.cursor !== cursor) canvas.style.cursor = cursor;
  }
  function pointerDown(event: PointerEvent) {
    pressing = false; if (drag || !interactive() || (event.pointerType === 'mouse' && event.button !== 0)) return;
    const target = pick(event.clientX, event.clientY, event.pointerType === 'mouse' ? .1 : .3); if (!target) return;
    pressing = true; event.preventDefault(); try { canvas.setPointerCapture(event.pointerId); } catch { /* A synthetic pointer cannot be captured. */ }
    if (target === 'door') doorPress = { pointerId: event.pointerId, x: event.clientX, y: event.clientY }; else startDrag(target, event);
  }
  function pointerDrag(event: PointerEvent) { if (drag && event.pointerId === drag.pointerId) { drag.x = event.clientX; drag.y = event.clientY; aim(drag); } }
  function pointerUp(event: PointerEvent) {
    if (drag && event.pointerId === drag.pointerId) endDrag();
    if (doorPress && event.pointerId === doorPress.pointerId) { if (Math.hypot(event.clientX - doorPress.x, event.clientY - doorPress.y) < 12 && interactive() && openDoor()) highlight(null); doorPress = null; }
    pressing = false;
  }
  function pointerCancel(event: PointerEvent) { if (drag && event.pointerId === drag.pointerId) endDrag(); if (doorPress?.pointerId === event.pointerId) doorPress = null; pressing = false; }
  // A touch that lands on a prop or the door holds still to drag or press it, instead of scrolling the page.
  function touchStart(event: TouchEvent) { if (pressing || drag) event.preventDefault(); }
  function touchMove(event: TouchEvent) { if (drag) event.preventDefault(); }
  // The light floats over the point under the cursor, found on a plane about knee height to the
  // machines. It keeps `clear` units from the walls, machines, glass tube and crane, rising over
  // them rather than brushing past, since a light that close makes the surface flare.
  const cursorRay = new THREE.Raycaster(); const cursorPlane = new THREE.Plane(v3(0, 1, 0), -(floorY + .45)); const cursorPoint = new THREE.Vector3(); const cursorNdc = new THREE.Vector2();
  const cursorGlow = { level: 0, peak: 44, height: 3.6, clear: 1.45, x: Infinity, z: Infinity, y: 0 };
  const cursorBall = new RAPIER.Ball(cursorGlow.clear); const cursorTop = 12; const tubeRadius = .45;
  const fixedOnly = RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC | RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC | RAPIER.QueryFilterFlags.EXCLUDE_SENSORS;
  const tubeSamples = tubePoints.slice(1).flatMap((end, i) => {
    const start = tubePoints[i]; const steps = Math.max(1, Math.ceil(start.distanceTo(end) / .15));
    return Array.from({ length: steps }, (_, j) => start.clone().lerp(end, (j + 1) / steps));
  });
  function cursorHeight(x: number, z: number) {
    // A ball dropped from above comes to rest `clear` above whatever is highest near this spot.
    const hit = physics.castShape({ x, y: cursorTop, z }, { x: 0, y: 0, z: 0, w: 1 }, { x: 0, y: -1, z: 0 }, cursorBall, 0, cursorTop, true, fixedOnly);
    let y = Math.max(floorY + cursorGlow.height, hit ? cursorTop - hit.time_of_impact : 0);
    const reach = cursorGlow.clear + tubeRadius;
    for (const point of tubeSamples) { const across = (point.x - x) ** 2 + (point.z - z) ** 2; if (across < reach * reach) y = Math.max(y, point.y + Math.sqrt(reach * reach - across)); }
    return y;
  }
  // The crane has no collider to find, and its arm and lift swing, so the light clears each of
  // their boxes where it stands this frame. The cable and magnet hang below the arm.
  const cranePieces: { mesh: THREE.Mesh; box: THREE.Box3 }[] = [];
  for (const root of [crane, lift]) root.traverse(o => { if (o instanceof THREE.Mesh && o !== chain && o !== magnet) { o.geometry.computeBoundingBox(); cranePieces.push({ mesh: o, box: o.geometry.boundingBox! }); } });
  const craneNear = new THREE.Vector3();
  function craneHeight(x: number, z: number) {
    let y = 0; const reach = cursorGlow.clear;
    for (const { mesh, box } of cranePieces) {
      mesh.worldToLocal(craneNear.set(x, 0, z));
      mesh.localToWorld(craneNear.set(THREE.MathUtils.clamp(craneNear.x, box.min.x, box.max.x), box.max.y, THREE.MathUtils.clamp(craneNear.z, box.min.z, box.max.z)));
      const across = (craneNear.x - x) ** 2 + (craneNear.z - z) ** 2;
      if (across < reach * reach) y = Math.max(y, craneNear.y + Math.sqrt(reach * reach - across));
    }
    return y;
  }
  function updateCursorLight(dt: number) {
    let over = false;
    if (mouse.present && currentTheme === 'dark') {
      const rect = canvas.getBoundingClientRect();
      over = mouse.x >= rect.left && mouse.x <= rect.right && mouse.y >= rect.top && mouse.y <= rect.bottom;
      if (over) {
        cursorNdc.set((mouse.x - rect.left) / rect.width * 2 - 1, 1 - (mouse.y - rect.top) / rect.height * 2); cursorRay.setFromCamera(cursorNdc, camera);
        if (cursorRay.ray.intersectPlane(cursorPlane, cursorPoint)) {
          if (Math.abs(cursorPoint.x - cursorGlow.x) + Math.abs(cursorPoint.z - cursorGlow.z) > 1e-4) { cursorGlow.x = cursorPoint.x; cursorGlow.z = cursorPoint.z; cursorGlow.y = cursorHeight(cursorPoint.x, cursorPoint.z); }
          cursorPoint.y = Math.max(cursorGlow.y, craneHeight(cursorPoint.x, cursorPoint.z));
          if (cursorGlow.level === 0) cursorLight.position.copy(cursorPoint); else cursorLight.position.lerp(cursorPoint, 1 - Math.exp(-dt * 16));
        }
      }
    }
    const goal = over ? 1 : 0; const before = cursorGlow.level;
    cursorGlow.level += (goal - cursorGlow.level) * (1 - Math.exp(-dt * 7)); if (Math.abs(goal - cursorGlow.level) < .004) cursorGlow.level = goal;
    cursorLight.intensity = cursorGlow.peak * cursorGlow.level;
    return cursorGlow.level !== before || (over && cursorLight.position.distanceToSquared(cursorPoint) > 1e-6);
  }
  function motionChanged() { reduced = motionQuery.matches; if (reduced) { endDrag(); highlight(null); canvas.style.cursor = ''; completeIntro(true); tilt.set(0, 0); camera.position.copy(cameraBase); camera.lookAt(target); } dirty = true; }
  // Where the slab and its shadow reach on screen at any mouse tilt, so the
  // frustum keeps the whole platform, halo included, inside the canvas.
  const platformBounds = (() => {
    const probe = camera.clone(); const bounds = { left: Infinity, right: -Infinity, height: 0 }; const point = new THREE.Vector3();
    const halfWidth = layout.floor.width / 2, halfDepth = layout.floor.depth / 2;
    const extents: [number, number, number][] = [];
    for (const x of [-1, 1]) for (const z of [-1, 1]) {
      extents.push([x * halfWidth, floorY, z * halfDepth], [x * halfWidth, floorY - .35, z * halfDepth]);
      extents.push([seat.mesh.position.x + x * (halfWidth + seat.reach), seat.mesh.position.y, seat.mesh.position.z + z * (halfDepth + seat.reach)]);
    }
    for (const theta of [-.18, 0, .18]) for (const phi of [-.12, 0, .12]) {
      const orbit = baseOrbit.clone(); orbit.theta += theta; orbit.phi += phi;
      probe.position.setFromSpherical(orbit).add(target); probe.lookAt(target); probe.updateMatrixWorld();
      for (const extent of extents) {
        point.set(...extent).applyMatrix4(probe.matrixWorldInverse);
        bounds.left = Math.min(bounds.left, point.x); bounds.right = Math.max(bounds.right, point.x); bounds.height = Math.max(bounds.height, Math.abs(point.y));
      }
    }
    return bounds;
  })();
  function resize() {
    const width = host.clientWidth; const height = host.clientHeight; if (!width || !height) return; renderer.setSize(width, height, false); post.setSize(width, height);
    // Centre the view on the platform and leave a small margin past its halo.
    const margin = .35; const span = Math.max(29, platformBounds.right - platformBounds.left + 2 * margin); const centre = (platformBounds.left + platformBounds.right) / 2;
    const aspect = width / height; const vertical = Math.max(23, 2 * (platformBounds.height + margin), span / aspect);
    camera.left = centre - vertical * aspect / 2; camera.right = centre + vertical * aspect / 2; camera.top = vertical / 2; camera.bottom = -vertical / 2; camera.updateProjectionMatrix(); dirty = true;
  }
  window.addEventListener('pointermove', pointerMove, { passive: true }); window.addEventListener('pointerout', pointerLeave, { passive: true }); window.addEventListener('blur', pointerBlur); motionQuery.addEventListener('change', motionChanged);
  canvas.addEventListener('pointerdown', pointerDown); canvas.addEventListener('pointermove', pointerDrag, { passive: true }); canvas.addEventListener('pointerup', pointerUp); canvas.addEventListener('pointercancel', pointerCancel); canvas.addEventListener('lostpointercapture', pointerCancel);
  canvas.addEventListener('touchstart', touchStart, { passive: false }); canvas.addEventListener('touchmove', touchMove, { passive: false });
  const observer = new ResizeObserver(resize); observer.observe(host); resize();
  let currentTheme: FactoryOptions['theme'] | undefined;
  function applyTheme(theme: FactoryOptions['theme']) {
    if (currentTheme === theme) return;
    currentTheme = theme; const dark = theme === 'dark';
    palette?.color.set(dark ? 0xb4b4bd : 0xffffff);
    factoryLights.setTheme(dark, palette!.color); lifted.color.copy(palette!.color); lifted.emissiveIntensity = dark ? .16 : .14;
    (landing.material as THREE.MeshBasicMaterial).color.set(dark ? 0xffe2b8 : 0x5f4c79);
    floorMaterial.color.copy(wallFloorColor).multiply(palette?.color ?? new THREE.Color(0xffffff));
    // Less sky fill and a stronger sun give the machines form and clearer shadows.
    hemisphere.color.set(dark ? 0xd8d6eb : 0xffffff); hemisphere.groundColor.set(dark ? 0x262038 : 0xc3b1d9); hemisphere.intensity = dark ? .8 : 1.25;
    sun.color.set(dark ? 0xf1e3d5 : 0xfff5ea); sun.intensity = dark ? 2.4 : 3.6;
    rim.color.set(dark ? 0xa6b5f5 : 0xd8ecff); rim.intensity = dark ? 1 : 1.1;
    scene.environmentIntensity = dark ? .25 : .35; renderer.toneMappingExposure = dark ? 1.1 : 1.45;
    post.setDark(dark); glass?.setDark(dark); seat.setDark(dark);
    (shadow.material as THREE.ShadowMaterial).color.set(dark ? 0x090b13 : 0x5f4c79); (shadow.material as THREE.ShadowMaterial).opacity = dark ? .25 : .10;
    dirty = true;
  }
  let visible = !document.hidden; let inView = true; let lost = false; let animation = 0; let last = performance.now(); let accumulator = 0;
  const intersection = new IntersectionObserver(entries => { inView = entries.at(-1)!.isIntersecting; last = performance.now(); accumulator = 0; dirty = true; }, { rootMargin: '100px' }); intersection.observe(host);
  function visibility() { visible = !document.hidden; last = performance.now(); accumulator = 0; }
  function contextLost(event: Event) { event.preventDefault(); lost = true; }
  function contextRestored() { lost = false; last = performance.now(); dirty = true; }
  document.addEventListener('visibilitychange', visibility); canvas.addEventListener('webglcontextlost', contextLost); canvas.addEventListener('webglcontextrestored', contextRestored);
  // Steps the effects down a tier when the page cannot hold about 25 fps, and
  // never back up, so quality does not oscillate. A forced tier is left alone.
  // Low-power modes cap frames at 30 fps; lower quality would not help, so that is not counted as slow.
  let slowFrames = 0; let settledFrames = 0;
  function governQuality(dt: number) {
    if (forced || quality === 'low' || ++settledFrames < 60) return;
    slowFrames = dt > 1 / 25 ? slowFrames + 1 : Math.max(0, slowFrames - 2);
    if (slowFrames < 90) return;
    quality = quality === 'high' ? 'medium' : 'low'; slowFrames = 0; settledFrames = 0;
    if (quality === 'low') renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    post.setQuality(quality); resize();
  }
  let frameWork = 0; // How long the last frame kept the main thread busy, its prewarm slice included.
  function animate(now: number) {
    if (disposed) return; animation = requestAnimationFrame(animate); const began = performance.now(); const interval = now - last; const dt = Math.min(interval / 1000, .25); last = now;
    const state = options(); applyTheme(state.theme);
    // The prewarm takes a slice of each frame until it is done. While pieces are landing that is 8 ms, or more if frames
    // leave the main thread idle (waiting on the GPU), since that costs no frames: a slice that fills the frame shrinks
    // the next one again. While nothing on screen moves it takes 40 ms.
    const animating = visible && inView && !lost && !!intro && intro.time < Math.max(intro.landed, intro.settle);
    if (prewarmLeft) prewarmFor(animating ? THREE.MathUtils.clamp(interval - frameWork - 4, 8, 24) : 40);
    if (!visible || !inView || lost) return;
    // Once the first pieces are down, the rest wait for the prewarm: there is nothing new to draw until they join.
    const assembling = !!intro?.playing && (intro.end !== Infinity || intro.time < Math.max(intro.landed, intro.settle) + .1);
    if (intro?.playing) {
      // Cap the step so a slow first frame cannot skip the start of the intro.
      intro.time += Math.min(dt, 1 / 20);
      if (intro.time >= intro.end) completeIntro(); else poseIntro(intro.time);
    }
    const running = !state.paused && !reduced && !developmentPaused && !intro && !prewarmLeft;
    // The camera drifts with the mouse, so the pointer's ray is found again each frame.
    if (drag) { if (!interactive()) endDrag(); else aim(drag); }
    hover();
    if (running) { accumulator += dt * state.speed; let iterations = 0; while (accumulator >= 1 / 60 && iterations++ < 15) { step(1 / 60); accumulator -= 1 / 60; } } else accumulator = 0;
    let cameraChanged = false;
    if (!reduced) {
      const ideal = cameraIdeal();
      cameraChanged = camera.position.distanceTo(ideal) > .003; camera.position.lerp(ideal, 1 - Math.exp(-dt * 4.5)); camera.lookAt(target);
    }
    const lit = updateCursorLight(dt);
    if (running || assembling || cameraChanged || lit || dirty) { draw(); dirty = false; }
    if (running) governQuality(dt);
    frameWork = performance.now() - began;
  }
  const propState = (c: Cargo) => { const p = c.body.translation(); return { id: c.id, asset: c.asset, x: p.x, y: p.y, z: p.z, dynamic: c.body.isDynamic(), stage: c.stage, gone: c.gone }; };
  const getState: FactoryState = () => ({
    boxes: cargo.filter(c => !c.authored && !c.spawned).map(c => { const p = c.body.translation(); return { id: c.id, x: p.x, y: p.y, z: p.z, dynamic: c.body.isDynamic(), stage: c.stage }; }),
    props: cargo.filter(c => c.authored).map(propState), spawned: cargo.filter(c => c.spawned).map(propState),
    door: door.phase, alarms: factoryLights.alarms(), intake: intake.queue,
    processed: shipped, time: simTime, dragging: !!drag, held: drag?.item.id ?? null, robotTransfers, craneTransfers, boxed, sorted, left, right, hopperCaught, drops, exited, aliens: aliens.filter(a => a.phase === 'tube' || a.phase === 'fall').length, craneBase: [crane.position.x, crane.position.y, crane.position.z, crane.rotation.y], craneHead: craneArm.rotation.y, placedObjects: placed.size,
  });
  function resetFactory() {
      craneState.carried = null; craneState.state = 'idle'; craneState.elapsed = 0; armState.carried = null; armState.state = 'idle'; armState.elapsed = 0; craneState.goal.copy(craneHome); craneState.from.copy(craneHome); armState.goal.copy(armHome); armState.from.copy(armHome); magnetLight.intensity = 0;
      endDrag(); highlight(null); doorPress = null; canvas.style.cursor = '';
      for (const item of [...cargo]) {
        if (!item.authored) { removeCargo(item); continue; }
        item.held = false; item.gone = false; item.pop = undefined; item.returnAt = undefined; item.stuck = 0; item.body.setEnabled(true); item.collider.setSensor(false); item.collider.setCollisionGroups(solidGroups); item.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true); setStage(item, 'free');
        item.body.setTranslation(item.initial, true); item.body.setRotation(item.initialRotation, true); item.body.setLinvel({ x: 0, y: 0, z: 0 }, true); item.body.setAngvel({ x: 0, y: 0, z: 0 }, true); item.mesh.position.copy(item.initial); item.mesh.quaternion.copy(item.initialRotation); item.mesh.scale.setScalar(1); item.mesh.visible = true;
      }
      door.phase = 'closed'; door.open = 0; door.elapsed = 0; door.prop = null; door.launched = false; door.busy = 0; door.blocked = 0; poseDoor(); intake.queue = 0; intake.elapsed = 0; factoryLights.reset();
      simTime = shipped = boxed = craneTransfers = robotTransfers = sorted = left = right = hopperCaught = drops = exited = serial = accumulator = 0;
      for (const [i, alien] of aliens.entries()) { alien.phase = 'tube'; alien.progress = .04 + i * .33; alien.elapsed = 0; alien.mesh.visible = true; alien.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true); alien.body.setTranslation(tube.getPointAt(alien.progress), true); alien.body.setNextKinematicTranslation(tube.getPointAt(alien.progress)); alien.mesh.position.copy(alien.body.translation()); }
      tilt.set(0, 0); camera.position.copy(cameraBase); camera.lookAt(target); updateCrane(0); updateArm(0); updateLights(0); dirty = true;
  }
  const api: FactoryAPI = {
    play() { if (intro && !intro.playing) { intro.playing = true; last = performance.now(); } },
    dispose() {
      disposed = true; cancelAnimationFrame(animation); observer.disconnect(); intersection.disconnect();
      window.removeEventListener('pointermove', pointerMove); window.removeEventListener('pointerout', pointerLeave); window.removeEventListener('blur', pointerBlur); motionQuery.removeEventListener('change', motionChanged);
      canvas.removeEventListener('pointerdown', pointerDown); canvas.removeEventListener('pointermove', pointerDrag); canvas.removeEventListener('pointerup', pointerUp); canvas.removeEventListener('pointercancel', pointerCancel); canvas.removeEventListener('lostpointercapture', pointerCancel);
      canvas.removeEventListener('touchstart', touchStart); canvas.removeEventListener('touchmove', touchMove);
      document.removeEventListener('visibilitychange', visibility); canvas.removeEventListener('webglcontextlost', contextLost); canvas.removeEventListener('webglcontextrestored', contextRestored);
      const geometries = new Set<THREE.BufferGeometry>(); const materials = new Set<THREE.Material>(); const textures = new Set<THREE.Texture>();
      [scene, ...models.values()].forEach(root => root.traverse(o => { if (o instanceof THREE.Mesh) { geometries.add(o.geometry); for (const material of Array.isArray(o.material) ? o.material : [o.material]) { materials.add(material); if (material instanceof THREE.MeshStandardMaterial && material.map) textures.add(material.map); } } }));
      batches?.forEach(({ merged }) => geometries.add(merged.geometry));
      geometries.forEach(g => g.dispose()); materials.forEach(m => m.dispose()); textures.forEach(t => t.dispose()); environment.dispose(); physics.free(); post.dispose(); seat.mesh.geometry.dispose(); (seat.mesh.material as THREE.MeshBasicMaterial).map?.dispose(); renderer.dispose(); canvas.remove();
      if (import.meta.env.DEV) delete (window as unknown as { __factory?: unknown }).__factory;
    },
  };
  // From here on a failure releases the canvas, context and listeners before it is reported.
  try {
    updateCrane(0); updateArm(0);
    if (reduced) {
      // Without the intro there is nothing to show while the prewarm runs, so it runs first, in short chunks that keep the
      // page responsive. Otherwise it runs while the intro plays (animate).
      while (prewarmLeft) { prewarmFor(12); report(.72 + .2 * (1 - prewarmLeft / prewarmFrames)); if (prewarmLeft) await yieldToPage(); }
    } else updateLights(0);
    batches = planBatches();
    applyTheme(options().theme); report(.94);
    // Compile shaders off the main thread where supported, then draw once with
    // every piece in place so shadow programs are ready before the reveal.
    try { await renderer.compileAsync(scene, camera); } catch { /* The first render compiles them instead. */ }
    draw();
    // Bloom runs only in dark mode. Draw once with it on, so the first switch to dark compiles nothing.
    if (currentTheme === 'light' && post.quality !== 'low') { post.setDark(true); draw(); post.setDark(false); }
    // Draw once more with the merged meshes standing in for the pieces they replace, so their
    // buffers upload now and the swap when the intro lands costs nothing.
    for (const { meshes, merged } of batches) { meshes.forEach(mesh => mesh.layers.disableAll()); objects.add(merged); }
    draw();
    for (const { meshes, merged } of batches) { meshes.forEach(mesh => mesh.layers.enable(0)); merged.removeFromParent(); }
    // The preference may have changed while loading.
    if (reduced) { finishPrewarm(); batchOnce(); } else { prepareIntro(); draw(); }
  } catch (error) { try { api.dispose(); } catch { /* Keep the startup error. */ } throw error; }
  report(1);
  last = performance.now(); animation = requestAnimationFrame(animate);
  if (import.meta.env.DEV) {
    const cargoContacts = (item: Cargo) => { let count = 0; physics.contactPairsWith(item.collider, collider => physics.contactPair(item.collider, collider, manifold => { count += manifold.numContacts(); })); return count; };
    const hooks: Record<string, (...args: never[]) => unknown> = {
    state: getState, reset() { completeIntro(true); resetFactory(); }, pause(paused = true) { completeIntro(true); developmentPaused = paused; }, appearance: () => ({ theme: currentTheme, floorColor: floorMaterial.color.getHexString(), wallFloorColor: wallFloorColor.clone().multiply(palette!.color).getHexString(), materialColor: palette!.color.getHexString(), sunlight: sun.intensity, cursorLight: { intensity: cursorLight.intensity, position: cursorLight.position.toArray() }, camera: camera.position.toArray(), reduced, post: post.inspect() }), advance(seconds: number) { completeIntro(true); for (let i = 0; i < seconds * 60; i++) step(1 / 60); draw(); dirty = true; },
    project(x: number, y: number, z: number) { const p = v3(x, y, z).project(camera); const rect = canvas.getBoundingClientRect(); return { x: rect.left + (p.x + 1) * rect.width / 2, y: rect.top + (1 - p.y) * rect.height / 2 }; },
    rig: () => ({ tip: joints[3].localToWorld(v3(0, .8, 0)).toArray(), crane: lift.position.toArray(), paths, tubePoints: tubePoints.map(p => p.toArray()), aliens: aliens.map(a => ({ phase: a.phase, position: a.body.translation() })) }),
    introFrame(time: number) { if (!intro) return null; intro.playing = false; poseIntro(time); camera.position.copy(cameraIdeal()); camera.lookAt(target); draw(); return { end: intro.end, pieces: intro.pieces.length, shown: intro.pieces.filter(introShown).length, floor: floor.scale.x }; },
    motion: () => ({ crane: { phase: craneState.state, goal: craneState.goal.toArray(), magnet: magnet.localToWorld(v3(0, -.9, 0)).toArray(), rope: { points: rope.points.map(p => p.toArray()), length: rope.length, attachment: magnet.getWorldPosition(new THREE.Vector3()).toArray(), velocity: magnetVelocity.toArray() }, item: craneState.carried?.id }, arm: { phase: armState.state, goal: armState.goal.toArray(), tip: joints[3].localToWorld(v3(0, .8, 0)).toArray(), angles: [joints[0].rotation.y, joints[1].rotation.z, joints[2].rotation.z], opening: armState.opening, fingers: fingers.map(({ pivot }) => ({ rotation: pivot.quaternion.toArray(), tip: pivot.localToWorld(v3(0, .3, 0)).toArray() })), item: armState.carried?.id }, boxes: cargo.filter(c => !c.authored).map(c => ({ id: c.id, stage: c.stage, held: c.held, position: Object.values(c.body.translation()), velocity: Object.values(c.body.linvel()), rotation: Object.values(c.body.rotation()), angularVelocity: Object.values(c.body.angvel()), contacts: cargoContacts(c), bottom: new THREE.Box3().setFromObject(c.mesh).min.y, beltContact: c.beltContact, beltImpulse: c.beltImpulse.toArray(), visible: c.mesh.visible, dynamic: c.body.isDynamic() })) }),
    probeCargo(position: [number, number, number], velocity: [number, number, number], rotation: [number, number, number, number], stage: Stage = 'outlet') { completeIntro(true); const item = createBox(v3(...position), stage); if (!item) throw Error('Cargo limit reached'); item.body.setLinvel(v3(...velocity), true); item.body.setRotation({ x: rotation[0], y: rotation[1], z: rotation[2], w: rotation[3] }, true); item.mesh.quaternion.copy(item.body.rotation()); return item.id; },
    trace(seconds: number) { completeIntro(true); const frames = []; for (let i = 0; i < Math.round(seconds * 60); i++) { step(1 / 60); frames.push((window as unknown as { __factory: { motion(): unknown } }).__factory.motion()); } draw(); return frames; },
    contacts(id: string) { const item = cargo.find(c => c.id === id); if (!item) return []; const contacts: unknown[] = []; physics.contactPairsWith(item.collider, collider => physics.contactPair(item.collider, collider, manifold => { if(manifold.numContacts()) contacts.push({owner: colliderOwners.get(collider.handle), normal: manifold.normal(), count: manifold.numContacts()}); })); return contacts; },
    // Draws every collider as lines over the scene, for checking collision shapes by eye.
    colliders(show = true) {
      scene.getObjectByName('collider-debug')?.removeFromParent();
      if (show) {
        const { vertices, colors } = physics.debugRender(); const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3)); geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4));
        const lines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: .55 })); lines.name = 'collider-debug'; lines.renderOrder = 10; scene.add(lines);
      }
      draw(); return physics.colliders.len();
    },
    // How many colliders each layout piece owns, by asset, so a piece without collision stands out.
    colliderReport() {
      const counts = new Map<string, number>(); physics.forEachCollider(collider => { const owner = colliderOwners.get(collider.handle); if (owner) counts.set(owner, (counts.get(owner) ?? 0) + 1); });
      return layout.objects.filter(o => o.visible).map((o, index) => ({ index, asset: o.asset, colliders: counts.get(o.id) ?? 0 }));
    },
    // Opens the garage door as a click would; false while it is not closed.
    openDoor: () => { completeIntro(true); return openDoor(); },
    door: () => ({ phase: door.phase, open: door.open, prop: door.prop?.id ?? null, panel: garagePanel.getWorldPosition(new THREE.Vector3()).toArray(), center: garage.localToWorld(v3(0, .8, .4)).toArray() }),
    // Where a prop is, and where on screen to point at it.
    item(id: string) { const item = cargo.find(c => c.id === id); if (!item) return null; const p = item.body.translation(); return { id, asset: item.asset, kind: item.kind, stage: item.stage, held: item.held, dragged: item.dragged, gone: item.gone, stuck: item.stuck, dynamic: item.body.isDynamic(), position: [p.x, p.y, p.z], scale: item.mesh.scale.x, visible: item.mesh.visible, cursor: canvas.style.cursor }; },
    cursor: () => canvas.style.cursor,
    hover() { hover(); return { cursor: canvas.style.cursor, target: lit === 'door' ? 'door' : lit?.id ?? null }; },
    // Puts any item down at a spot, at rest, as if a visitor had set it there.
    place(id: string, position: [number, number, number]) { completeIntro(true); const item = cargo.find(c => c.id === id); if (!item || item.gone) return false; if (drag?.item === item) endDrag(); dropFromRigs(item); setStage(item, 'free'); item.body.setTranslation(v3(...position), true); item.body.setLinvel({ x: 0, y: 0, z: 0 }, true); item.body.setAngvel({ x: 0, y: 0, z: 0 }, true); item.mesh.position.copy(item.body.translation()); return true; },
    landing: () => ({ shown: landing.layers.mask !== 0, position: landing.position.toArray() }),
    lights: () => factoryLights.inspect(),
    propPose(id: string) { const item = cargo.find(c => c.authored && c.id === id); if (!item) return null; const bounds = new THREE.Box3().setFromObject(item.mesh); return { position: Object.values(item.body.translation()), rotation: Object.values(item.body.rotation()), velocity: Object.values(item.body.linvel()), bottom: bounds.min.y, bounds: { min: bounds.min.toArray(), max: bounds.max.toArray() }, dynamic: item.body.isDynamic() }; },
  };
    // Each hook first finishes the prewarm, so it sees the factory as it is once loading has fully finished.
    (window as unknown as { __factory: unknown }).__factory = Object.fromEntries(Object.entries(hooks).map(([name, hook]) => [name, (...args: never[]) => { finishPrewarm(); return hook(...args); }]));
  }
  return api;
}
