import * as THREE from 'three';
import type { LayoutObject } from './layout';

type Activity = {
  time: number; craneBusy: boolean; armBusy: boolean; boxing: boolean;
  boxed: number; sorted: number; shipped: number; robotTransfers: number; exited: number;
  left: number; right: number; armPhase: string; gripperOpening: number;
  // Every item in the factory, boxes and loose props alike.
  boxes: { id: string; kind: string; x: number; y: number; z: number; stage: string }[];
};
// A scanner that saw something other than a box: it flashes red and its screen says what it was.
type Alarm = { until: number; kind: string };
type Emitter = { asset: string; role: string; material?: THREE.MeshStandardMaterial; power: number; spill?: THREE.PointLight };
type Face = { u: number; y: number; normal: THREE.Vector3 };
type Channel = 'OUTPUT' | 'SORT' | 'SIGNAL' | 'LINE' | 'ARM' | 'DISPATCH';
type Display = { material: THREE.MeshStandardMaterial; texture: THREE.CanvasTexture; context: CanvasRenderingContext2D; channel: Channel; stamp: string };

// Only the actual lenses and display faces emit. The shared asset atlas and
// housings keep their original shading, and the authored layout is untouched.
export class FactoryLights {
  private emitters: Emitter[] = [];
  private displays: Display[] = [];
  private dark = false;
  private activity?: Activity;
  private scannerPositions: THREE.Vector3[] = [];
  private alarm: Record<'sorter' | 'exit', Alarm> = { sorter: { until: -1, kind: '' }, exit: { until: -1, kind: '' } };
  private flagged = 0;
  private seen = new Map<string, number>();
  private lastTime = 0;

  constructor(definitions: LayoutObject[], placed: Map<string, THREE.Object3D>, palette: THREE.MeshStandardMaterial) {
    for (const definition of definitions) {
      const root = placed.get(definition.id); if (!root) continue;
      const asset = definition.asset;
      if (asset.startsWith('structure-')) {
        this.lens(root, asset, 'wall', palette, face => Math.abs(face.u - .53125) < .001, 0xffe4bd);
      } else if (asset === 'warning-orange') {
        this.lens(root, asset, definition.position[0] < 0 ? 'crane' : 'launcher', palette, face => face.y > 1.04 && Math.abs(face.u - .46875) < .001, 0xffa34f);
      } else if (asset === 'warning-traffic') {
        const channel = definition.position[2] < 0 ? 'sorter' : 'exit';
        for (const [color, u, hue] of [['green', .96875, 0x83e4bf], ['amber', .84375, 0xffbe65], ['red', .59375, 0xff7662]] as const) {
          this.lens(root, asset, `${channel}-${color}`, palette, face => Math.abs(face.u - u) < .001, hue);
        }
      } else if (asset.startsWith('scanner-')) {
        this.scannerPositions.push(root.getWorldPosition(new THREE.Vector3()));
        // Keep the stock scanner surfaces intact: only the light beneath the
        // arch pulses, illuminating passing cargo and the conveyor.
        const spill = new THREE.PointLight(0x7be8e0, 0, 1.7, 2);
        spill.position.set(0, asset === 'scanner-high' ? .86 : .65, 0); root.add(spill);
        this.emitters.push({ asset, role: asset === 'scanner-high' ? 'scan-sorter' : 'scan-exit', power: 0, spill });
      } else if (asset.startsWith('screen-')) {
        const channel = asset === 'screen-small' ? 'ARM' : asset === 'screen-wide' ? 'DISPATCH' : asset === 'screen-hanging-wide' ? (definition.position[0] < 0 ? 'OUTPUT' : 'SORT') : asset === 'screen-panel-flat' ? 'SIGNAL' : 'LINE';
        this.display(root, channel, palette);
      }
    }
  }

  private split(root: THREE.Object3D, select: (face: Face) => boolean, material: THREE.MeshStandardMaterial) {
    const meshes: THREE.Mesh[] = [];
    root.traverse(object => { if (object instanceof THREE.Mesh && !Array.isArray(object.material) && !object.material.transparent) meshes.push(object); });
    for (const mesh of meshes) {
      const source = mesh.geometry; const position = source.getAttribute('position'); const uv = source.getAttribute('uv'); const normals = source.getAttribute('normal');
      if (!uv || !normals) continue;
      const indices = source.index?.array ?? Array.from({ length: position.count }, (_, i) => i);
      const housing: number[] = []; const lens: number[] = [];
      for (let i = 0; i < indices.length; i += 3) {
        const a = indices[i], b = indices[i + 1], c = indices[i + 2];
        const face = { u: (uv.getX(a) + uv.getX(b) + uv.getX(c)) / 3, y: (position.getY(a) + position.getY(b) + position.getY(c)) / 3, normal: new THREE.Vector3().fromBufferAttribute(normals, a) };
        (select(face) ? lens : housing).push(a, b, c);
      }
      if (!lens.length) continue;
      mesh.geometry = source.clone(); mesh.geometry.setIndex(housing);
      const indexed = source.clone(); indexed.setIndex(lens); const geometry = indexed.toNonIndexed(); indexed.dispose();
      geometry.computeBoundingBox(); geometry.computeBoundingSphere();
      const emitter = new THREE.Mesh(geometry, material); emitter.name = `${mesh.name}-light`;
      emitter.position.copy(mesh.position); emitter.quaternion.copy(mesh.quaternion); emitter.scale.copy(mesh.scale);
      emitter.userData.factoryLight = true; mesh.parent!.add(emitter);
      return emitter;
    }
    material.dispose(); return undefined;
  }

  private lens(root: THREE.Object3D, asset: string, role: string, palette: THREE.MeshStandardMaterial, select: (face: Face) => boolean, color: number) {
    const material = palette.clone(); material.emissive.set(color); material.emissiveIntensity = 0;
    const mesh = this.split(root, select, material); if (!mesh) return;
    this.emitters.push({ asset, role, material, power: 0 });
  }

  private display(root: THREE.Object3D, channel: Channel, palette: THREE.MeshStandardMaterial) {
    const canvas = document.createElement('canvas'); canvas.width = channel === 'ARM' ? 128 : 256; canvas.height = 128;
    const context = canvas.getContext('2d')!; const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
    const material = palette.clone(); material.map = texture; material.emissiveMap = texture; material.emissive.set(0xffffff); material.emissiveIntensity = 1.1; material.roughness = .35;
    const mesh = this.split(root, face => Math.abs(face.u - .46875) < .001 && Math.abs(face.normal.x) < .01 && face.normal.z < -.5, material);
    if (!mesh) { texture.dispose(); return; }
    const positions = mesh.geometry.getAttribute('position'), normals = mesh.geometry.getAttribute('normal'), uv = mesh.geometry.getAttribute('uv');
    const up = new THREE.Vector3(0, -normals.getZ(0), normals.getY(0)).normalize();
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    const heights: number[] = [];
    for (let i = 0; i < positions.count; i++) {
      const height = positions.getY(i) * up.y + positions.getZ(i) * up.z; heights.push(height);
      minX = Math.min(minX, positions.getX(i)); maxX = Math.max(maxX, positions.getX(i)); minY = Math.min(minY, height); maxY = Math.max(maxY, height);
    }
    for (let i = 0; i < positions.count; i++) uv.setXY(i, (positions.getX(i) - minX) / (maxX - minX), (heights[i] - minY) / (maxY - minY));
    uv.needsUpdate = true; this.displays.push({ material, texture, context, channel, stamp: '' });
  }

  setTheme(dark: boolean, tint: THREE.Color) {
    this.dark = dark;
    for (const emitter of this.emitters) emitter.material?.color.copy(tint);
    for (const display of this.displays) { display.material.color.copy(tint); display.material.emissiveIntensity = dark ? 1.6 : 1.1; display.stamp = ''; }
    if (this.activity) this.update(this.activity, 0);
  }

  reset() { this.alarm.sorter.until = this.alarm.exit.until = -1; this.flagged = 0; this.seen.clear(); this.lastTime = 0; }

  alarms() { const time = this.activity?.time ?? 0; return { sorter: this.alarm.sorter.until > time, exit: this.alarm.exit.until > time, flagged: this.flagged }; }

  /** `draw`: false only keeps count of what the scanners saw, for the prewarm, which nobody sees. Lamps and screens catch up
   *  on the next update that draws them; with `dt` 0 they jump straight to where they should be. */
  update(activity: Activity, dt: number, draw = true) {
    if (activity.time < this.lastTime) this.reset(); this.lastTime = activity.time;
    this.activity = activity;
    const boxes = activity.boxes.filter(box => box.kind === 'box');
    const near = (x: number, z: number, radius: number) => boxes.reduce((closest, box) => box.y < 1.8 ? Math.max(closest, Math.exp(-((box.x - x) ** 2 + (box.z - z) ** 2) / radius ** 2)) : closest, 0);
    const sorter = this.scannerPositions[0], exit = this.scannerPositions[1];
    // Anything else passing under a scanner trips its alarm for a moment; each visit is counted once.
    for (const [key, scanner] of [['sorter', sorter], ['exit', exit]] as const) {
      const stranger = scanner && activity.boxes.find(box => box.kind !== 'box' && box.y < 1.8 && (box.x - scanner.x) ** 2 + (box.z - scanner.z) ** 2 < .55 ** 2);
      if (!stranger) continue;
      const last = this.seen.get(stranger.id); if (last === undefined || activity.time - last > 4) this.flagged++;
      this.seen.set(stranger.id, activity.time); this.alarm[key] = { until: activity.time + 2.4, kind: stranger.kind };
    }
    const sorterAlarm = this.alarm.sorter.until > activity.time, exitAlarm = this.alarm.exit.until > activity.time;
    if (!draw) return;
    const blink = Math.sin(activity.time * Math.PI * 5) > 0 ? 1 : .1;
    const scanSorter = sorter ? near(sorter.x, sorter.z, .5) : 0;
    const scanExit = exit ? near(exit.x, exit.z, .5) : 0;
    const junction = near(2.5, -.5, .48);
    const pulse = (offset: number) => .5 + .5 * Math.sin(activity.time * Math.PI * 1.2 + offset);
    const powers: Record<string, number> = {
      wall: .85,
      crane: .12 + (activity.craneBusy ? 1.9 * pulse(0) : 0),
      launcher: .12 + (activity.armBusy || activity.boxes.some(box => box.stage === 'launcher') ? 1.9 * pulse(1.4) : 0),
      'scan-sorter': sorterAlarm ? 2.8 * blink : .12 + scanSorter * 2.2, 'scan-exit': exitAlarm ? 2.8 * blink : .12 + scanExit * 2.2,
      'sorter-green': sorterAlarm ? 0 : .8 * (1 - Math.max(scanSorter, junction)), 'sorter-amber': sorterAlarm ? 0 : 1.2 * scanSorter * (1 - junction), 'sorter-red': sorterAlarm ? 1.9 * blink : 1.2 * junction,
      'exit-green': exitAlarm ? 0 : .8 * (1 - scanExit), 'exit-amber': exitAlarm ? 0 : .95 * scanExit, 'exit-red': exitAlarm ? 1.9 * blink : .04,
    };
    const blend = dt === 0 ? 1 : 1 - Math.exp(-dt * 9);
    for (const emitter of this.emitters) {
      emitter.power = THREE.MathUtils.lerp(emitter.power, powers[emitter.role] ?? 0, blend);
      if (emitter.material) emitter.material.emissiveIntensity = emitter.power * (this.dark ? 1.35 : 1);
      if (emitter.spill) {
        emitter.spill.intensity = emitter.power * (this.dark ? 1.2 : .55);
        emitter.spill.color.setHex((emitter.role === 'scan-sorter' ? sorterAlarm : exitAlarm) ? 0xff4d3d : 0x7be8e0);
      }
    }
    for (const display of this.displays) {
      // Screens redraw twice a second, and four times while an alarm flashes.
      const alarmed = sorterAlarm || exitAlarm;
      const stamp = `${this.dark}:${Math.floor(activity.time * (alarmed ? 4 : 2))}:${sorterAlarm}:${exitAlarm}:${this.flagged}`; if (stamp === display.stamp) continue; display.stamp = stamp;
      this.drawDisplay(display, activity, scanSorter, sorterAlarm, exitAlarm);
      display.texture.needsUpdate = true;
    }
  }

  private drawDisplay(display: Display, activity: Activity, scanning: number, sorterAlarm = false, exitAlarm = false) {
    const ctx = display.context, width = ctx.canvas.width;
    const alarm = display.channel === 'SORT' && sorterAlarm ? this.alarm.sorter : display.channel === 'DISPATCH' && exitAlarm ? this.alarm.exit : null;
    if (alarm) { this.drawAlarm(ctx, width, display.channel, alarm, activity.time); return; }
    const accents: Record<Channel, string> = { OUTPUT: '#f4ce90', SORT: '#98dcca', SIGNAL: '#9bbde8', LINE: '#8bcbd3', ARM: '#c4aedc', DISPATCH: '#e8bc9c' };
    const accent = accents[display.channel];
    ctx.fillStyle = '#142831'; ctx.fillRect(0, 0, width, 128);
    ctx.fillStyle = accent; ctx.font = '16px monospace'; ctx.fillText(display.channel, 12, 24);
    const line = (points: number[][], color = accent, thickness = 3) => {
      ctx.strokeStyle = color; ctx.lineWidth = thickness; ctx.beginPath();
      points.forEach(([x, y], index) => index ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke();
    };
    const dot = (x: number, y: number, radius: number, color = accent) => { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.fill(); };
    const text = (value: string, x: number, y: number, size = 14, color = accent) => { ctx.fillStyle = color; ctx.font = `${size}px monospace`; ctx.fillText(value, x, y); };
    const box = (x: number, y: number, size = 10, color = accent) => { ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.strokeRect(x - size / 2, y - size / 2, size, size); };
    switch (display.channel) {
      case 'OUTPUT': {
        text(String(activity.boxed).padStart(3, '0'), 12, 77, 42);
        text('BOXED', 13, 110, 14, '#739493');
        // An alien arrives at the boxing station; the box exits on the other side.
        const progress = activity.time % 4 / 4;
        line([[120, 75], [240, 75]], '#36505a', 2);
        ctx.fillStyle = '#36505a'; ctx.fillRect(170, 48, 32, 40);
        if (progress < .5) { dot(122 + progress * 96, 66, 10); dot(122 + progress * 96, 65, 3, '#142831'); }
        else box(202 + (progress - .5) * 64, 65, 17);
        dot(238, 20, 4, activity.boxing ? accent : '#36505a');
        break;
      }
      case 'SORT': {
        line([[25, 66], [108, 66], [153, 42], [230, 42]], '#36505a');
        line([[108, 66], [153, 94], [230, 94]], '#36505a');
        const toLeft = activity.sorted % 2 === 1;
        line([[25, 66], [108, 66], [153, toLeft ? 42 : 94], [230, toLeft ? 42 : 94]]);
        dot(108, 66, 5, scanning > .1 ? '#ffe0a6' : accent);
        text(`L ${activity.left}`, 165, 32); text(`R ${activity.right}`, 165, 119);
        box(25 + activity.time % 2 / 2 * 70, 66, 10);
        break;
      }
      case 'SIGNAL': {
        for (let x = 16; x <= 240; x += 28) line([[x, 39], [x, 109]], '#263f4d', 1);
        for (let y = 39; y <= 109; y += 18) line([[16, y], [240, y]], '#263f4d', 1);
        const amplitude = activity.craneBusy || activity.armBusy || activity.boxing ? 22 : 8;
        const wave = Array.from({ length: 113 }, (_, i) => [16 + i * 2, 74 + Math.sin(i * .15 - activity.time * 2) * amplitude + Math.sin(i * .33 + activity.time) * 4]);
        line(wave, accent, 2); text('MOTOR SIGNAL', 122, 22, 12);
        break;
      }
      case 'LINE': {
        const stages = [activity.boxing, activity.boxes.some(box => box.stage === 'input'), activity.craneBusy, activity.boxes.some(box => box.stage === 'main'), activity.armBusy, activity.boxes.some(box => ['right', 'hopper_flight', 'hopper', 'outlet', 'exit'].includes(box.stage))];
        line([[25, 70], [72, 70], [119, 70], [166, 70], [215, 48]], '#36505a');
        line([[166, 70], [215, 97]], '#36505a');
        [[25, 70], [72, 70], [119, 70], [166, 70], [215, 48], [215, 97]].forEach(([x, y], i) => {
          box(x, y, stages[i] ? 18 : 12, stages[i] ? accent : '#55717b');
          if (stages[i]) dot(x, y, 3);
        });
        text('IN', 17, 105, 12); text('CRANE', 99, 105, 12); text('LIVE', 207, 22, 12);
        break;
      }
      case 'ARM': {
        const center = 64, y = 67, spread = 14 + activity.gripperOpening * 10;
        ctx.strokeStyle = '#36505a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(center, y, 27, 0, Math.PI * 2); ctx.stroke();
        box(center, y, 17);
        for (let i = 0; i < 3; i++) {
          const angle = -Math.PI / 2 + i * Math.PI * 2 / 3;
          const x = center + Math.cos(angle) * spread, jawY = y + Math.sin(angle) * spread;
          line([[center + Math.cos(angle) * 32, y + Math.sin(angle) * 32], [x, jawY]], accent, 5);
        }
        text(activity.armPhase.toUpperCase(), 12, 111, 12);
        dot(112, 20, 4, activity.armBusy ? accent : '#36505a');
        break;
      }
      case 'DISPATCH': {
        text('OUT', 12, 57, 12, '#739493'); text(String(activity.exited).padStart(3, '0'), 12, 93, 32);
        line([[111, 47], [234, 47], [234, 88], [111, 88]], '#36505a', 2);
        for (let i = 0; i < 4; i++) box(113 + ((activity.time * 20 + i * 32) % 122), 67, 13);
        text(`AIR ${activity.shipped}`, 111, 114, 14);
        break;
      }
    }
  }

  // The sorting and dispatch screens name what tripped their scanner.
  private drawAlarm(ctx: CanvasRenderingContext2D, width: number, channel: Channel, alarm: Alarm, time: number) {
    const on = Math.floor(time * 4) % 2 === 0;
    ctx.fillStyle = on ? '#4a1519' : '#2c1216'; ctx.fillRect(0, 0, width, 128);
    ctx.strokeStyle = '#ff7662'; ctx.lineWidth = 4; ctx.strokeRect(4, 4, width - 8, 120);
    ctx.fillStyle = '#ff9d8a'; ctx.font = '14px monospace'; ctx.fillText(`${channel} SCAN`, 14, 26);
    ctx.fillStyle = on ? '#ffe0d6' : '#ff9d8a'; ctx.font = 'bold 30px monospace'; ctx.fillText('NOT A BOX', 14, 70);
    const label = { cone: 'CONE', cog: 'COG', alien: 'ALIEN?!' }[alarm.kind] ?? alarm.kind.toUpperCase();
    ctx.fillStyle = '#ffb09c'; ctx.font = '16px monospace'; ctx.fillText(`ITEM: ${label}`, 14, 104);
    ctx.fillText(`#${String(this.flagged).padStart(2, '0')}`, width - 52, 26);
  }

  inspect() {
    return { alarms: this.alarms(), emitters: this.emitters.map(({ asset, role, material, power, spill }) => ({ asset, role, power, intensity: material?.emissiveIntensity ?? 0, color: (material?.emissive ?? spill!.color).getHexString(), spill: spill?.intensity ?? 0 })), screens: this.displays.map(({ channel, material }) => ({ channel, intensity: material.emissiveIntensity })), spillLights: this.emitters.filter(emitter => emitter.spill).length };
  }
}
