import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
// The physics WebAssembly ships as its own file and is ready once this import resolves.
import RAPIER from '@dimforge/rapier3d';
import approved from './approved-layout.json';
import { parseLayout } from './layout';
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
type Cargo = { id: string; asset: string; mesh: THREE.Group; body: RAPIER.RigidBody; collider: RAPIER.Collider; stage: Stage; held: boolean; age: number; authored: boolean; initial: THREE.Vector3; halfHeight: number; beltContact: boolean; beltImpulse: THREE.Vector3 };
type Alien = { mesh: THREE.Group; body: RAPIER.RigidBody; phase: 'tube' | 'fall' | 'boxing' | 'waiting'; progress: number; elapsed: number };
type FactoryState = () => { boxes: { id: string; x: number; y: number; z: number; dynamic: boolean; stage: Stage }[]; props: { id: string; asset: string; x: number; y: number; z: number; dynamic: boolean }[]; processed: number; time: number; dragging: boolean; robotTransfers: number; craneTransfers: number; boxed: number; sorted: number; left: number; right: number; hopperCaught: number; drops: number; exited: number; aliens: number; craneBase: number[]; craneHead: number; placedObjects: number };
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
  const pmrem = new THREE.PMREMGenerator(renderer); const room = new RoomEnvironment(); const environment = pmrem.fromScene(room, .04); scene.environment = environment.texture; scene.environmentIntensity = .4; room.dispose(); pmrem.dispose();
  const models = new Map<string, THREE.Object3D>(); const manager = new THREE.LoadingManager(); const errors: string[] = []; manager.onError = url => errors.push(url);
  manager.onProgress = (_url, loaded, total) => report(.04 + .66 * loaded / Math.max(total, 1));
  const loader = new GLTFLoader(manager); let palette: THREE.MeshStandardMaterial | undefined; let physics: RAPIER.World; let glass: ReturnType<typeof glassMaterial> | undefined;
  try {
    await Promise.all([...[...new Set([...layout.objects.map(o => o.asset), 'box-small', 'oopi'])].map(async asset => {
      const model = (await loader.loadAsync(`/models/${asset}.glb`)).scene;
      model.traverse(o => { if (o instanceof THREE.Mesh) { o.castShadow = true; o.receiveShadow = true;
        const materials = Array.isArray(o.material) ? o.material : [o.material];
        for (const material of materials) if (material instanceof THREE.MeshStandardMaterial) {
          material.roughness = material.transparent ? .12 : .65;
          if (material.transparent) { glass ??= glassMaterial(material); o.material = glass.material; o.castShadow = false; }
          else if (material.name === 'colormap') { palette ??= material; o.material = palette; }
        }
      }}); models.set(asset, model);
    })]);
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
  const loose = /^(box-|cog-|cone$|oopi$)/;
  function meshVertices(root: THREE.Object3D, origin = v3(0, 0, 0)) {
    const vertices: number[] = []; root.updateMatrixWorld(true);
    root.traverse(o => { if (!(o instanceof THREE.Mesh) || (o.material as THREE.Material).transparent) return;
      const attribute = o.geometry.getAttribute('position'); const p = new THREE.Vector3();
      for (let i = 0; i < attribute.count; i++) { p.fromBufferAttribute(attribute, i).applyMatrix4(o.matrixWorld).sub(origin); vertices.push(p.x, p.y, p.z); }
    }); return new Float32Array(vertices);
  }
  const transportPorts = new Map<string, THREE.Box3[]>();
  const port = (index: number, min: number[], max: number[]) => transportPorts.set(layout.objects[index].id, [new THREE.Box3(v3(...min as [number, number, number]), v3(...max as [number, number, number]))]);
  port(41, [-6.2, .46, -3.40], [-4.75, 1.08, -2.60]);
  port(55, [2.08, .46, -3.91], [4.56, 1.08, -1.50]);
  port(90, [2.08, .46, 3.60], [2.92, 1.08, 4.85]);
  port(93, [2.04, .48, 3.23], [2.96, 2.60, 4.75]);
  for (const index of [117, 118, 119]) port(index, [layout.objects[index].position[0] - .8, .46, .59], [layout.objects[index].position[0] + .8, 1.08, 1.41]);
  // Subtract a rectangular conveyor passage from each triangle, preserving the exterior,
  // roof and side walls. The visible asset and its authored transform stay unchanged.
  function subtractPort(polygon: THREE.Vector3[], box: THREE.Box3) {
    const outside: THREE.Vector3[][] = []; let inside = polygon;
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
    return outside;
  }
  function stationaryCollision(root: THREE.Object3D, names?: string[]) {
    root.updateMatrixWorld(true); root.traverse(o => {
      if (!(o instanceof THREE.Mesh) || (o.material as THREE.Material).transparent) return;
      if (names && !names.includes(o.name)) return;
      const geometry = o.geometry.clone().applyMatrix4(o.matrixWorld); const positions = geometry.getAttribute('position');
      const indices = geometry.index ? new Uint32Array(geometry.index.array) : Uint32Array.from({ length: positions.count }, (_, i) => i);
      let vertices = new Float32Array(positions.array); let triangles = indices;
      for (const passage of transportPorts.get(root.name) ?? []) {
        const carved: number[] = [];
        for (let i = 0; i < triangles.length; i += 3) {
          const polygon = [0, 1, 2].map(j => v3(vertices[triangles[i + j] * 3], vertices[triangles[i + j] * 3 + 1], vertices[triangles[i + j] * 3 + 2]));
          for (const remainder of subtractPort(polygon, passage)) for (let j = 1; j < remainder.length - 1; j++) carved.push(...remainder[0].toArray(), ...remainder[j].toArray(), ...remainder[j + 1].toArray());
        }
        vertices = new Float32Array(carved); triangles = Uint32Array.from({ length: carved.length / 3 }, (_, i) => i);
      }
      if (triangles.length) { const collider = physics.createCollider(RAPIER.ColliderDesc.trimesh(vertices, triangles).setFriction(.55).setRestitution(.08), fixed); colliderOwners.set(collider.handle, root.name); } geometry.dispose();
    });
  }
  function makeCargo(object: THREE.Object3D, asset: string, id: string, stage: Stage, authored = false) {
    object.updateMatrixWorld(true); const bounds = new THREE.Box3().setFromObject(object); const center = bounds.getCenter(new THREE.Vector3()); const size = bounds.getSize(new THREE.Vector3());
    const vertices = meshVertices(object, center); object.removeFromParent(); object.position.sub(center);
    const mesh = new THREE.Group(); mesh.position.copy(center); mesh.add(object); moving.add(mesh);
    const restingAlien = authored && asset === 'oopi';
    // The decorative alien's rounded toes need flat soles. The head and body
    // keep their convex collision shape, with a stable support polygon below.
    if (restingAlien) for (let i = 0; i < vertices.length; i += 3) {
      if (vertices[i + 1] < -size.y / 2 + .035) vertices[i + 1] = -size.y / 2;
    }
    const body = physics.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(center.x, center.y, center.z).setLinearDamping(.12).setAngularDamping(restingAlien ? 3 : authored ? .7 : 4).setCcdEnabled(true));
    const shape = RAPIER.ColliderDesc.convexHull(vertices) ?? RAPIER.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2);
    const collider = physics.createCollider(shape.setDensity(.7).setFriction(restingAlien ? 1.1 : .65).setRestitution(restingAlien ? 0 : authored ? .16 : .015).setContactSkin(authored ? 0 : .005), body);
    colliderOwners.set(collider.handle, id);
    const item: Cargo = { id, asset, mesh, body, collider, stage, held: false, age: 0, authored, initial: center.clone(), halfHeight: size.y / 2, beltContact: false, beltImpulse: v3(0, 0, 0) }; cargo.push(item); return item;
  }
  for (const definition of layout.objects) {
    if (!definition.visible) continue;
    const object = models.get(definition.asset)!.clone(true); object.position.fromArray(definition.position); object.rotation.set(...definition.rotation.map(radians) as [number, number, number]); object.scale.fromArray(definition.scale);
    object.name = definition.id; objects.add(object); placed.set(definition.id, object);
    if (loose.test(definition.asset)) makeCargo(object, definition.asset, definition.id, 'free', true);
    else if (['crane', 'crane-lift', 'robot-arm-b'].includes(definition.asset)) { rigs.attach(object); }
    else if (!definition.asset.startsWith('pipe') && !definition.asset.startsWith('indicator') && !definition.asset.startsWith('conveyor')) stationaryCollision(object);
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
  function beltSupport(a: THREE.Vector3, b: THREE.Vector3, width = .72) {
    const direction = b.clone().sub(a); const side = v3(-direction.z, 0, direction.x).normalize().multiplyScalar(width / 2);
    const start = a.clone().add(v3(0, -.275, 0)); const end = b.clone().add(v3(0, -.275, 0));
    const vertices = [start.clone().sub(side), start.clone().add(side), end.clone().add(side), end.clone().sub(side)].flatMap(p => p.toArray());
    const collider = physics.createCollider(RAPIER.ColliderDesc.trimesh(new Float32Array(vertices), new Uint32Array([0, 1, 2, 0, 2, 3]), RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES | RAPIER.TriMeshFlags.ORIENTED).setFriction(.03).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min).setRestitution(0), fixed); colliderOwners.set(collider.handle, `belt ${a.toArray()} -> ${b.toArray()}`);
    beltSurfaces.set(collider.handle, new THREE.Plane().setFromNormalAndCoplanarPoint(side.clone().cross(direction).normalize(), start));
  }
  for (const key of ['input', 'main', 'left', 'launcher', 'right', 'outlet', 'exit'] as const) {
    const path = paths[key]; for (let i = 1; i < path.length; i++) beltSupport(path[i - 1], path[i]);
  }
  for (let i = 1; i < coveredTurn.length; i++) beltSupport(coveredTurn[i - 1], coveredTurn[i]);
  beltSupport(center(41), inputOutput);
  beltSupport(center(41).add(v3(-.7, 0, 0)), center(41));
  beltSupport(pickup, center(47).add(v3(.5, 0, 0)));
  beltSupport(center(54).add(v3(-.25, 0, 0)), craneDrop);
  beltSupport(armDrop.clone().add(v3(-1, 0, 0)), armDrop);
  beltSupport(armPickup, center(67).add(v3(.25, 0, 0)));
  beltSupport(v3(2.5, .78, 4), hopperOutlet);
  // Both receiving modules are real belt surfaces, including the half behind
  // the landing point. Leaving that half out made crates fall off an invisible edge.
  beltSupport(center(106).add(v3(0, 0, .5)), paths.exit[0]);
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
    if (cargo.filter(item => !item.authored).length >= 24) {
      const oldest = cargo.find(item => !item.authored && !item.held && item.stage === 'free'); if (oldest) removeCargo(oldest); else return null;
    }
    const object = models.get('box-small')!.clone(true); object.scale.setScalar(.7); const localCenter = new THREE.Box3().setFromObject(object).getCenter(new THREE.Vector3()); object.position.copy(position).sub(localCenter); objects.add(object);
    return makeCargo(object, 'box-small', `production-${serial++}`, stage);
  }
  function removeCargo(item: Cargo) { colliderOwners.delete(item.collider.handle); physics.removeRigidBody(item.body); item.mesh.removeFromParent(); cargo.splice(cargo.indexOf(item), 1); }
  function release(item: Cargo, stage: Stage) { item.held = false; item.collider.setSensor(false); item.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true); setStage(item, stage); }
  function grip(item: Cargo) { item.held = true; item.body.wakeUp(); }
  function attract(item: Cargo, goal: THREE.Vector3, velocity: THREE.Vector3, dt: number, strength = 1) {
    const p = item.body.translation(); const current = item.body.linvel();
    const acceleration = v3((goal.x - p.x) * 160 + (velocity.x - current.x) * 24, (goal.y - p.y) * 160 + (velocity.y - current.y) * 24 + 12, (goal.z - p.z) * 160 + (velocity.z - current.z) * 24).clampLength(0, 110);
    item.body.applyImpulse(acceleration.multiplyScalar(item.body.mass() * dt * strength), true);
  }
  function drive(item: Cargo, velocity: THREE.Vector3, dt: number, powered = false) {
    let normal: THREE.Vector3 | undefined; let load = -Infinity;
    physics.contactPairsWith(item.collider, collider => {
      const surface = beltSurfaces.get(collider.handle); if (!surface || surface.distanceToPoint(new THREE.Vector3().copy(item.body.translation())) <= 0) return;
      physics.contactPair(item.collider, collider, manifold => {
        for (let i = 0; i < manifold.numContacts(); i++) if (manifold.contactDist(i) < .012 && manifold.contactImpulse(i) > load) {
          normal = surface.normal; load = manifold.contactImpulse(i);
        }
      });
    });
    if (!normal) return;
    item.beltContact = true;
    // Conveyor traction acts along the contacted deck. Its normal reaction,
    // gravity and collisions determine height and rotation, including landings.
    const target = velocity.clone().projectOnPlane(normal);
    if (target.lengthSq() > .00001) target.setLength(velocity.length());
    const current = new THREE.Vector3().copy(item.body.linvel()).projectOnPlane(normal);
    const impulse = target.sub(current).multiplyScalar(Math.min(1, dt * (powered ? 60 : 16))).clampLength(0, dt * (powered ? 120 : 20)).multiplyScalar(item.body.mass());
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
  const craneHome = pickup.clone().setY(deckCenterY + .32);
  const armHome = armPickup.clone().setY(deckCenterY + .1925 + .35);
  const armGripInset = .12; // Reach into the box instead of gripping at its top edge.
  const craneState = { carried: null as Cargo | null, state: 'idle' as 'idle' | 'approach' | 'magnetize' | 'carry' | 'return', elapsed: 0, goal: craneHome.clone(), from: craneHome.clone(), velocity: v3(0, 0, 0) };
  const armState = { carried: null as Cargo | null, state: 'idle' as 'idle' | 'approach' | 'carry' | 'return', elapsed: 0, goal: armHome.clone(), from: armHome.clone(), velocity: v3(0, 0, 0), opening: 1 };
  const smooth = THREE.MathUtils.smoothstep;
  const magnetLight = new THREE.PointLight(0x9cfff1, 0, 1.5); magnetLight.position.y = -.87; magnet.add(magnetLight);
  function poseCrane(goal: THREE.Vector3, angle: number, dt: number) {
    craneArm.rotation.y = angle;
    lift.position.set(goal.x, 3.5, goal.z); lift.rotation.y = angle;
    const length = Math.max(.12, 3.5 - .25 - .90 - goal.y - .1925);
    lift.updateMatrixWorld(true);
    rope.step(chain.getWorldPosition(new THREE.Vector3()), length, dt, !!craneState.carried, craneState.state !== 'carry' && craneState.state !== 'return' || craneState.state === 'carry' && craneState.elapsed > 2.3);
    const localPoints = rope.points.map(p => chain.worldToLocal(p.clone()));
    const down = v3(0, -1, 0); const point = new THREE.Vector3(); const normal = new THREE.Vector3();
    const rotations = localPoints.slice(1).map((p, i) => new THREE.Quaternion().setFromUnitVectors(down, p.clone().sub(localPoints[i]).normalize()));
    for (let i = 0; i < cablePositions.count; i++) {
      const along = THREE.MathUtils.clamp(-originalCablePositions[i * 3 + 1] / 1.1, 0, 1) * (localPoints.length - 1);
      const segment = Math.min(localPoints.length - 2, Math.floor(along));
      point.set(originalCablePositions[i * 3], 0, originalCablePositions[i * 3 + 2]).applyQuaternion(rotations[segment]).add(localPoints[segment].clone().lerp(localPoints[segment + 1], along - segment));
      cablePositions.setXYZ(i, point.x, point.y, point.z);
      normal.fromArray(originalCableNormals, i * 3).applyQuaternion(rotations[segment]); cableNormals.setXYZ(i, normal.x, normal.y, normal.z);
    }
    cablePositions.needsUpdate = cableNormals.needsUpdate = true; cable.geometry.computeBoundingSphere();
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
      const item = !occupied && cargo.find(c => c.stage === 'input' && !c.held && new THREE.Vector3().copy(c.body.translation()).distanceTo(pickup) < .24);
      if (item) { grip(item); craneState.carried = item; craneState.state = 'approach'; craneState.elapsed = 0; craneState.from.copy(goal); }
    } else if (craneState.state === 'approach') {
      const p = craneState.carried!.body.translation(); goal.copy(craneState.from).lerp(pickup.clone().setY(p.y + .13), smooth(t, 0, .45));
      if (t >= .45) { craneState.state = 'magnetize'; craneState.elapsed = 0; }
    } else if (craneState.state === 'magnetize') {
      if (t >= .5) { craneState.state = 'carry'; craneState.elapsed = 0; craneState.from.copy(goal); }
    } else if (craneState.state === 'carry') {
      const swing = smooth(t, .65, 2.30); angle = -Math.PI / 2 * swing;
      goal.set(craneBase.x - radius * Math.sin(angle), t < .65 ? THREE.MathUtils.lerp(craneState.from.y, 1.6, smooth(t, 0, .65)) : t < 2.30 ? 1.6 : THREE.MathUtils.lerp(1.6, deckCenterY, smooth(t, 2.30, 2.95)), craneBase.z - radius * Math.cos(angle));
    } else if (craneState.state === 'return') {
      angle = -Math.PI / 2 * (1 - smooth(t, .45, 1.85));
      goal.set(craneBase.x - radius * Math.sin(angle), t < .45 ? THREE.MathUtils.lerp(craneState.from.y, 1.6, smooth(t, 0, .45)) : t < 1.85 ? 1.6 : THREE.MathUtils.lerp(1.6, craneHome.y, smooth(t, 1.85, 2.35)), craneBase.z - radius * Math.cos(angle));
      if (t >= 2.35) { craneState.state = 'idle'; craneState.elapsed = 0; }
    }
    craneState.velocity.copy(goal).sub(previous).divideScalar(dt || 1).clampLength(0, 8);
    const energized = craneState.state === 'magnetize' || craneState.state === 'carry'; magnetLight.intensity = THREE.MathUtils.lerp(magnetLight.intensity, energized ? 2 : 0, Math.min(1, dt * 8));
    poseCrane(goal, angle, dt);
    if (energized && craneState.carried) attract(craneState.carried, magnetTarget, magnetVelocity, dt, craneState.state === 'magnetize' ? smooth(craneState.elapsed, 0, .22) : 1);
    if (craneState.state === 'carry' && t >= 3.10 && Math.hypot(magnetTarget.x - craneDrop.x, magnetTarget.z - craneDrop.z) < .10 && Math.hypot(magnetVelocity.x, magnetVelocity.z) < .45) {
      release(craneState.carried!, 'main'); craneState.carried = null; craneState.state = 'return'; craneState.elapsed = 0; craneState.from.copy(goal); craneTransfers++;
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
  function updateArm(dt: number) {
    armState.elapsed += dt; const previous = armState.goal.clone(); const goal = armState.goal; const t = armState.elapsed;
    if (armState.state === 'idle') {
      armState.opening = 1;
      const item = cargo.find(c => c.stage === 'arm_wait' && !c.held && new THREE.Vector3().copy(c.body.translation()).distanceTo(armPickup) < .3);
      if (item) { grip(item); armState.carried = item; armState.state = 'approach'; armState.elapsed = 0; armState.from.copy(goal); }
    } else if (armState.state === 'approach') {
      armState.opening = 1 - smooth(t, .28, .5);
      const item = armState.carried!; const grasp = new THREE.Vector3().copy(item.body.translation()).add(v3(0, item.halfHeight + .015 - armGripInset, 0));
      goal.copy(armState.from).lerp(grasp, smooth(t, 0, .5));
      if (t >= .5) { armState.state = 'carry'; armState.elapsed = 0; armState.from.copy(goal); }
    } else if (armState.state === 'carry') {
      armState.opening = smooth(t, 2.25, 2.4);
      const end = armDrop.clone().setY(deckCenterY + .1925 - armGripInset); const across = smooth(t, .45, 1.80); armSwing(goal, armState.from, end, across);
      goal.y = t < .45 ? THREE.MathUtils.lerp(armState.from.y, 1.65, smooth(t, 0, .45)) : t < 1.80 ? 1.65 + .1 * Math.sin(across * Math.PI) : THREE.MathUtils.lerp(1.65, end.y, smooth(t, 1.80, 2.25));
      if (t >= 2.4) { release(armState.carried!, 'launcher'); armState.carried = null; armState.state = 'return'; armState.elapsed = 0; armState.from.copy(goal); robotTransfers++; }
    } else if (armState.state === 'return') {
      armState.opening = 1;
      const across = smooth(t, .35, 1.70); armSwing(goal, armState.from, armHome, across);
      goal.y = t < .35 ? THREE.MathUtils.lerp(armState.from.y, 1.65, smooth(t, 0, .35)) : t < 1.70 ? 1.65 : THREE.MathUtils.lerp(1.65, armHome.y, smooth(t, 1.70, 2.05));
      if (t >= 2.05) { armState.state = 'idle'; armState.elapsed = 0; }
    }
    armState.velocity.copy(goal).sub(previous).divideScalar(dt || 1).clampLength(0, 8);
    for (const finger of fingers) finger.pivot.quaternion.setFromAxisAngle(finger.axis, THREE.MathUtils.lerp(.12, .75, armState.opening));
    poseArm(goal);
    if (armState.state === 'carry' && armState.carried) attract(armState.carried, goal.clone().add(v3(0, armGripInset - armState.carried.halfHeight, 0)), armState.velocity, dt);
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
        if (alien.elapsed > .8 && !blocked && createBox(center(41).setY(deckCenterY))) { boxed++; alien.phase = 'waiting'; alien.elapsed = 0; }
      } else if (alien.elapsed > 6) { alien.phase = 'tube'; alien.progress = 0; alien.elapsed = 0; alien.mesh.visible = true; alien.body.setNextKinematicTranslation(tube.getPointAt(0)); }
      alien.mesh.rotation.y = simTime * .45;
    }
  }
  function updateCargo(dt: number) {
    for (const item of [...cargo]) {
      item.beltContact = false; item.beltImpulse.set(0, 0, 0);
      if (item.held) {
        // Stop the pickup belt while its gripper approaches. Cargo remains
        // physically supported and can move freely once the grip lifts it.
        if ((craneState.carried === item && craneState.state === 'approach') || (armState.carried === item && armState.state === 'approach')) drive(item, v3(0, 0, 0), dt);
        continue;
      }
      item.age += dt; const p = new THREE.Vector3().copy(item.body.translation());
      if (p.y < -8 || Math.abs(p.x) > 35 || Math.abs(p.z) > 35) {
        if (item.authored) { item.body.setTranslation(item.initial, true); item.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true); item.body.setLinvel({ x: 0, y: 0, z: 0 }, true); item.body.setAngvel({ x: 0, y: 0, z: 0 }, true); }
        else removeCargo(item); continue;
      }
      switch (item.stage) {
        case 'input': {
          const ahead = cargo.find(c => c !== item && c.stage === 'input' && Math.abs(c.body.translation().z - p.z) < .4 && c.body.translation().x > p.x && c.body.translation().x - p.x < .78);
          if (ahead) drive(item, v3(0, 0, (-3 - p.z) * 5), dt); else follow(item, paths.input, 1.1, dt);
          break;
        }
        case 'main': if (follow(item, paths.main, 1, dt)) { const rear = sorted++ % 2 === 0; rear ? left++ : right++; setStage(item, rear ? 'left' : 'right'); } break;
        case 'left':
          if (p.z < -1.8 && p.z > -2.2 && p.x < 2.85) setStage(item, 'left_machine');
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
    factoryLights.update({ time: simTime, craneBusy: craneState.state !== 'idle', armBusy: armState.state !== 'idle', armPhase: armState.state, gripperOpening: armState.opening, boxing: aliens.some(alien => alien.phase === 'boxing'), boxed, sorted, shipped, robotTransfers, exited, left, right,
      boxes: cargo.filter(item => !item.authored).map(item => ({ ...item.body.translation(), stage: item.stage })),
    }, dt);
  }
  function step(dt: number) {
    simTime += dt; updateAliens(dt); updateCrane(dt); updateArm(dt); updateCargo(dt); physics.timestep = dt; physics.step();
    for (const item of cargo) { item.mesh.position.copy(item.body.translation()); item.mesh.quaternion.copy(item.body.rotation()); }
    for (const alien of aliens) alien.mesh.position.copy(alien.body.translation());
    updateLights(dt);
  }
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
  let intro: { time: number; playing: boolean; end: number; floorY: number; pieces: IntroPiece[] } | null = null;
  function introTier(asset: string) {
    if (/^(structure-|door|catwalk)/.test(asset)) return 0;
    if (/^(conveyor|machine|scanner|hopper|pipe|crane|robot)/.test(asset)) return 1;
    if (/^(screen|lever|warning|indicator|button)/.test(asset)) return 2;
    return 3;
  }
  function prepareIntro() {
    const assets = new Map(layout.objects.map(definition => [definition.id, definition.asset]));
    const carried = new Map(cargo.map(item => [item.mesh as THREE.Object3D, item]));
    const view = v3(cameraBase.x - target.x, 0, cameraBase.z - target.z).normalize();
    scene.updateMatrixWorld(true);
    const entries = [...objects.children, ...rigs.children, ...moving.children].filter(object => object !== floor && object !== lift).flatMap(object => {
      const bounds = new THREE.Box3().setFromObject(object); if (bounds.isEmpty()) return [];
      const item = carried.get(object); const asset = assets.get(object.name) ?? item?.asset ?? 'oopi';
      const pivot = bounds.getCenter(new THREE.Vector3()); pivot.y = bounds.min.y;
      // Production cargo and the tube's aliens follow the props, after their belts and pipes.
      return [{ object, tier: introTier(asset), late: !item?.authored && !assets.has(object.name), pivot, depth: pivot.x * view.x + pivot.z * view.z }];
    });
    const nearest = Math.max(...entries.map(entry => entry.depth)); const farthest = Math.min(...entries.map(entry => entry.depth));
    const pieces = entries.map(({ object, tier, late, pivot, depth }, index): IntroPiece => {
      const timing = introTiming[tier]; const wave = (depth - farthest) / Math.max(nearest - farthest, 1e-3);
      const jitter = ((Math.sin(index * 12.9898 + 4.1) * 43758.5453) % 1 + 1) % 1;
      return { object, position: object.position.clone(), scale: object.scale.clone(), pivot, ...introParts(object), delay: .24 + timing.offset + wave * .8 + jitter * .06 + (late ? .06 : 0), duration: timing.duration, drop: timing.drop, overshoot: timing.overshoot };
    });
    // The lift hangs from the crane's arm: it shares the crane's pivot and timing.
    const cranePiece = pieces.find(piece => piece.object === crane);
    if (cranePiece) pieces.push({ ...cranePiece, object: lift, position: lift.position.clone(), scale: lift.scale.clone(), ...introParts(lift) });
    intro = { time: 0, playing: false, end: Math.max(...pieces.map(piece => piece.delay + piece.duration)), floorY: floor.position.y, pieces };
    poseIntro(0); camera.position.copy(cameraIdeal()); camera.lookAt(target);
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
    const settle = 1 - (1 - THREE.MathUtils.clamp(time / intro.end, 0, 1)) ** 4;
    cameraIntro.theta = -.26 * (1 - settle); cameraIntro.phi = -.05 * (1 - settle); cameraIntro.zoom = .9 + .1 * settle;
    if (camera.zoom !== cameraIntro.zoom) { camera.zoom = cameraIntro.zoom; camera.updateProjectionMatrix(); }
  }
  function completeIntro(snapCamera = false) {
    if (!intro) return;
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
  function pointerBlur() { tilt.set(0, 0); mouse.present = false; }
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
  function motionChanged() { reduced = motionQuery.matches; if (reduced) { completeIntro(true); tilt.set(0, 0); camera.position.copy(cameraBase); camera.lookAt(target); } dirty = true; }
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
  const observer = new ResizeObserver(resize); observer.observe(host); resize();
  let currentTheme: FactoryOptions['theme'] | undefined;
  function applyTheme(theme: FactoryOptions['theme']) {
    if (currentTheme === theme) return;
    currentTheme = theme; const dark = theme === 'dark';
    palette?.color.set(dark ? 0xb4b4bd : 0xffffff);
    factoryLights.setTheme(dark, palette!.color);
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
  function animate(now: number) {
    if (disposed) return; animation = requestAnimationFrame(animate); const dt = Math.min((now - last) / 1000, .25); last = now;
    const state = options(); applyTheme(state.theme); if (!visible || !inView || lost) return;
    const assembling = !!intro?.playing;
    if (intro?.playing) {
      // Cap the step so a slow first frame cannot skip the start of the intro.
      intro.time += Math.min(dt, 1 / 20);
      if (intro.time >= intro.end) completeIntro(); else poseIntro(intro.time);
    }
    const running = !state.paused && !reduced && !developmentPaused && !intro;
    if (running) { accumulator += dt * state.speed; let iterations = 0; while (accumulator >= 1 / 60 && iterations++ < 15) { step(1 / 60); accumulator -= 1 / 60; } } else accumulator = 0;
    let cameraChanged = false;
    if (!reduced) {
      const ideal = cameraIdeal();
      cameraChanged = camera.position.distanceTo(ideal) > .003; camera.position.lerp(ideal, 1 - Math.exp(-dt * 4.5)); camera.lookAt(target);
    }
    const lit = updateCursorLight(dt);
    if (running || assembling || cameraChanged || lit || dirty) { draw(); dirty = false; }
    if (running) governQuality(dt);
  }
  const getState: FactoryState = () => ({
    boxes: cargo.filter(c => !c.authored).map(c => { const p = c.body.translation(); return { id: c.id, x: p.x, y: p.y, z: p.z, dynamic: c.body.isDynamic(), stage: c.stage }; }),
    props: cargo.filter(c => c.authored).map(c => { const p = c.body.translation(); return { id: c.id, asset: c.asset, x: p.x, y: p.y, z: p.z, dynamic: c.body.isDynamic() }; }),
    processed: shipped, time: simTime, dragging: false, robotTransfers, craneTransfers, boxed, sorted, left, right, hopperCaught, drops, exited, aliens: aliens.filter(a => a.phase === 'tube' || a.phase === 'fall').length, craneBase: [crane.position.x, crane.position.y, crane.position.z, crane.rotation.y], craneHead: craneArm.rotation.y, placedObjects: placed.size,
  });
  function resetFactory() {
      craneState.carried = null; craneState.state = 'idle'; craneState.elapsed = 0; armState.carried = null; armState.state = 'idle'; armState.elapsed = 0; craneState.goal.copy(craneHome); craneState.from.copy(craneHome); armState.goal.copy(armHome); armState.from.copy(armHome); magnetLight.intensity = 0;
      for (const item of [...cargo]) { if (!item.authored) removeCargo(item); else { release(item, 'free'); item.body.setTranslation(item.initial, true); item.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true); item.body.setLinvel({ x: 0, y: 0, z: 0 }, true); item.body.setAngvel({ x: 0, y: 0, z: 0 }, true); item.mesh.position.copy(item.initial); item.mesh.quaternion.identity(); item.mesh.visible = true; } }
      simTime = shipped = boxed = craneTransfers = robotTransfers = sorted = left = right = hopperCaught = drops = exited = serial = accumulator = 0;
      for (const [i, alien] of aliens.entries()) { alien.phase = 'tube'; alien.progress = .04 + i * .33; alien.elapsed = 0; alien.mesh.visible = true; alien.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true); alien.body.setTranslation(tube.getPointAt(alien.progress), true); alien.body.setNextKinematicTranslation(tube.getPointAt(alien.progress)); alien.mesh.position.copy(alien.body.translation()); }
      tilt.set(0, 0); camera.position.copy(cameraBase); camera.lookAt(target); updateCrane(0); updateArm(0); updateLights(0); dirty = true;
  }
  const api: FactoryAPI = {
    play() { if (intro && !intro.playing) { intro.playing = true; last = performance.now(); } },
    dispose() {
      disposed = true; cancelAnimationFrame(animation); observer.disconnect(); intersection.disconnect();
      window.removeEventListener('pointermove', pointerMove); window.removeEventListener('pointerout', pointerLeave); window.removeEventListener('blur', pointerBlur); motionQuery.removeEventListener('change', motionChanged);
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
    // Prepare an operating factory before its first visible frame. Running the
    // real simulation preserves belt contacts, suspended cargo, and rig poses.
    // The work is split into short chunks so the page stays responsive meanwhile.
    const prewarmFrames = 35 * 60; let chunkStart = performance.now();
    for (let frame = 0; frame < prewarmFrames; frame++) {
      step(1 / 60);
      if (performance.now() - chunkStart > 12) { report(.72 + .24 * frame / prewarmFrames); await yieldToPage(); chunkStart = performance.now(); }
    }
    batches = planBatches();
    applyTheme(options().theme);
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
    if (reduced) batchOnce(); else { prepareIntro(); draw(); }
  } catch (error) { try { api.dispose(); } catch { /* Keep the startup error. */ } throw error; }
  report(1);
  last = performance.now(); animation = requestAnimationFrame(animate);
  if (import.meta.env.DEV) {
    const cargoContacts = (item: Cargo) => { let count = 0; physics.contactPairsWith(item.collider, collider => physics.contactPair(item.collider, collider, manifold => { count += manifold.numContacts(); })); return count; };
    (window as unknown as { __factory: unknown }).__factory = {
    state: getState, reset() { completeIntro(true); resetFactory(); }, pause(paused = true) { completeIntro(true); developmentPaused = paused; }, appearance: () => ({ theme: currentTheme, floorColor: floorMaterial.color.getHexString(), wallFloorColor: wallFloorColor.clone().multiply(palette!.color).getHexString(), materialColor: palette!.color.getHexString(), sunlight: sun.intensity, cursorLight: { intensity: cursorLight.intensity, position: cursorLight.position.toArray() }, camera: camera.position.toArray(), reduced, post: post.inspect() }), advance(seconds: number) { completeIntro(true); for (let i = 0; i < seconds * 60; i++) step(1 / 60); draw(); dirty = true; },
    project(x: number, y: number, z: number) { const p = v3(x, y, z).project(camera); const rect = canvas.getBoundingClientRect(); return { x: rect.left + (p.x + 1) * rect.width / 2, y: rect.top + (1 - p.y) * rect.height / 2 }; },
    rig: () => ({ tip: joints[3].localToWorld(v3(0, .8, 0)).toArray(), crane: lift.position.toArray(), paths, tubePoints: tubePoints.map(p => p.toArray()), aliens: aliens.map(a => ({ phase: a.phase, position: a.body.translation() })) }),
    introFrame(time: number) { if (!intro) return null; intro.playing = false; poseIntro(time); camera.position.copy(cameraIdeal()); camera.lookAt(target); draw(); return { end: intro.end, pieces: intro.pieces.length, shown: intro.pieces.filter(introShown).length, floor: floor.scale.x }; },
    motion: () => ({ crane: { phase: craneState.state, goal: craneState.goal.toArray(), magnet: magnet.localToWorld(v3(0, -.9, 0)).toArray(), rope: { points: rope.points.map(p => p.toArray()), length: rope.length, attachment: magnet.getWorldPosition(new THREE.Vector3()).toArray(), velocity: magnetVelocity.toArray() }, item: craneState.carried?.id }, arm: { phase: armState.state, goal: armState.goal.toArray(), tip: joints[3].localToWorld(v3(0, .8, 0)).toArray(), angles: [joints[0].rotation.y, joints[1].rotation.z, joints[2].rotation.z], opening: armState.opening, fingers: fingers.map(({ pivot }) => ({ rotation: pivot.quaternion.toArray(), tip: pivot.localToWorld(v3(0, .3, 0)).toArray() })), item: armState.carried?.id }, boxes: cargo.filter(c => !c.authored).map(c => ({ id: c.id, stage: c.stage, held: c.held, position: Object.values(c.body.translation()), velocity: Object.values(c.body.linvel()), rotation: Object.values(c.body.rotation()), angularVelocity: Object.values(c.body.angvel()), contacts: cargoContacts(c), bottom: new THREE.Box3().setFromObject(c.mesh).min.y, beltContact: c.beltContact, beltImpulse: c.beltImpulse.toArray(), visible: c.mesh.visible, dynamic: c.body.isDynamic() })) }),
    probeCargo(position: [number, number, number], velocity: [number, number, number], rotation: [number, number, number, number], stage: Stage = 'outlet') { completeIntro(true); const item = createBox(v3(...position), stage); if (!item) throw Error('Cargo limit reached'); item.body.setLinvel(v3(...velocity), true); item.body.setRotation({ x: rotation[0], y: rotation[1], z: rotation[2], w: rotation[3] }, true); item.mesh.quaternion.copy(item.body.rotation()); return item.id; },
    trace(seconds: number) { completeIntro(true); const frames = []; for (let i = 0; i < Math.round(seconds * 60); i++) { step(1 / 60); frames.push((window as unknown as { __factory: { motion(): unknown } }).__factory.motion()); } draw(); return frames; },
    contacts(id: string) { const item = cargo.find(c => c.id === id); if (!item) return []; const contacts: unknown[] = []; physics.contactPairsWith(item.collider, collider => physics.contactPair(item.collider, collider, manifold => { if(manifold.numContacts()) contacts.push({owner: colliderOwners.get(collider.handle), normal: manifold.normal(), count: manifold.numContacts()}); })); return contacts; },
    propPose(id: string) { const item = cargo.find(c => c.authored && c.id === id); if (!item) return null; const bounds = new THREE.Box3().setFromObject(item.mesh); return { position: Object.values(item.body.translation()), rotation: Object.values(item.body.rotation()), velocity: Object.values(item.body.linvel()), bottom: bounds.min.y, bounds: { min: bounds.min.toArray(), max: bounds.max.toArray() }, dynamic: item.body.isDynamic() }; },
  };
  }
  return api;
}
