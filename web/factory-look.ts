import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// A separable blur that leaves a horizontal band fully sharp and ramps toward
// the top and bottom edges, so the factory reads like a miniature.
function tiltShift(axis: 'x' | 'y') {
  return {
    name: `FactoryTiltShift${axis.toUpperCase()}`,
    uniforms: { tDiffuse: { value: null }, spacing: { value: 1 / 512 }, focus: { value: .46 }, band: { value: .2 }, ramp: { value: .32 } },
    vertexShader: /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`
      uniform sampler2D tDiffuse; uniform float spacing; uniform float focus; uniform float band; uniform float ramp; varying vec2 vUv;
      void main() {
        float amount = spacing * smoothstep(band, band + ramp, abs(focus - vUv.y));
        vec4 center = texture2D(tDiffuse, vUv);
        if (amount < 1e-6) { gl_FragColor = center; return; }
        vec2 offset = ${axis === 'x' ? 'vec2(amount, 0.0)' : 'vec2(0.0, amount)'};
        vec4 sum = center * .1633;
        sum += (texture2D(tDiffuse, vUv - offset) + texture2D(tDiffuse, vUv + offset)) * .1531;
        sum += (texture2D(tDiffuse, vUv - 2.0 * offset) + texture2D(tDiffuse, vUv + 2.0 * offset)) * .12245;
        sum += (texture2D(tDiffuse, vUv - 3.0 * offset) + texture2D(tDiffuse, vUv + 3.0 * offset)) * .0918;
        sum += (texture2D(tDiffuse, vUv - 4.0 * offset) + texture2D(tDiffuse, vUv + 4.0 * offset)) * .051;
        gl_FragColor = sum;
      }`,
  };
}

/**
 * low: a direct render, for software renderers and devices that cannot keep up.
 * medium: ambient occlusion at reduced resolution, plus dark-mode glow.
 * high: medium with full-resolution occlusion on standard displays and a tilt-shift finish.
 */
export type Quality = 'low' | 'medium' | 'high';
export const qualities: Quality[] = ['low', 'medium', 'high'];

// Screen-space effects for the factory. Every pass keeps the canvas's alpha, so
// the page shows through around the floor exactly as with a direct render.
export class FactoryPost {
  quality: Quality;
  private composer: EffectComposer;
  private occlusion: GTAOPass;
  private bloom: UnrealBloomPass;
  private tiltX: ShaderPass;
  private tiltY: ShaderPass;
  private passes: { dispose(): void }[];
  private dark = false;
  private width = 1;
  private height = 1;

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene, private camera: THREE.Camera, quality: Quality) {
    this.quality = quality;
    // Multisampling the scene keeps the antialiased edges the canvas had before post-processing.
    this.composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
    const scenePass = new RenderPass(scene, camera);
    this.occlusion = new GTAOPass(scene, camera, 1, 1);
    this.occlusion.output = GTAOPass.OUTPUT.Default; this.occlusion.blendIntensity = .9;
    this.occlusion.updateGtaoMaterial({ radius: .6, distanceExponent: 1.6, thickness: 1.4, scale: 1.15, samples: 16, distanceFallOff: 1, screenSpaceRadius: false });
    this.occlusion.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, rings: 2, samples: 16 });
    this.ignoreTransparentOccluders(this.occlusion);
    const occlusionSize = this.occlusion.setSize.bind(this.occlusion);
    this.occlusion.setSize = (width: number, height: number) => { const scale = this.occlusionScale(); occlusionSize(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))); };
    // Lit surfaces stay below the threshold in dark mode; lamps, screens and the magnet rise above it.
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), .3, .1, 1.05);
    // A gentle miniature-style blur toward the top and bottom edges, in focus across the line.
    this.tiltX = new ShaderPass(tiltShift('x')); this.tiltY = new ShaderPass(tiltShift('y'));
    const output = new OutputPass();
    for (const pass of [scenePass, this.occlusion, this.bloom, this.tiltX, this.tiltY, output]) this.composer.addPass(pass);
    this.passes = [scenePass, this.occlusion, this.bloom, this.tiltX, this.tiltY, output];
    this.setQuality(quality);
  }

  // Glass, the page shadow and the contact shadow are not solid: they must not darken what lies behind them.
  private ignoreTransparentOccluders(pass: GTAOPass) {
    const internals = pass as unknown as { _overrideVisibility(): void; _restoreVisibility(): void };
    const hide = internals._overrideVisibility.bind(pass), restore = internals._restoreVisibility.bind(pass);
    const hidden: THREE.Object3D[] = [];
    internals._overrideVisibility = () => {
      hide();
      this.scene.traverseVisible(object => { if (object instanceof THREE.Mesh && !Array.isArray(object.material) && object.material.transparent) hidden.push(object); });
      for (const object of hidden) object.visible = false;
    };
    internals._restoreVisibility = () => { restore(); for (const object of hidden) object.visible = true; hidden.length = 0; };
  }

  private occlusionScale() { return this.quality === 'high' && this.renderer.getPixelRatio() < 1.5 ? 1 : .5; }

  render() { if (this.quality === 'low') this.renderer.render(this.scene, this.camera); else this.composer.render(); }

  setSize(width: number, height: number) {
    this.width = width; this.height = height;
    this.composer.setPixelRatio(this.renderer.getPixelRatio()); this.composer.setSize(width, height);
    // Tap spacing in CSS pixels at full blur: the outermost taps reach about five pixels.
    const spacing = 1.25; this.tiltX.uniforms.spacing.value = spacing / width; this.tiltY.uniforms.spacing.value = spacing / height;
  }

  setDark(dark: boolean) { this.dark = dark; this.bloom.enabled = dark && this.quality !== 'low'; }

  setQuality(quality: Quality) {
    this.quality = quality;
    this.occlusion.enabled = quality !== 'low';
    this.tiltX.enabled = this.tiltY.enabled = quality === 'high';
    this.setDark(this.dark); this.setSize(this.width, this.height);
  }

  inspect() { const on = this.quality !== 'low'; return { quality: this.quality, occlusion: on && this.occlusion.enabled, bloom: on && this.bloom.enabled, tiltShift: on && this.tiltX.enabled }; }

  dispose() { for (const pass of this.passes) pass.dispose(); this.composer.dispose(); }
}

// Two-unit floor tiles with faint seams and slight tone variation. The map
// multiplies the floor's own color, which stays authoritative for theming.
export function floorTexture(renderer: THREE.WebGLRenderer, size: number, tile = 2) {
  const pixels = 1024, tiles = Math.round(size / tile), step = pixels / tiles;
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = pixels;
  const context = canvas.getContext('2d')!;
  let seed = 11; const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let x = 0; x < tiles; x++) for (let y = 0; y < tiles; y++) {
    const shade = Math.round(246 + random() * 9); context.fillStyle = `rgb(${shade},${shade},${shade})`;
    context.fillRect(x * step, y * step, step, step);
  }
  context.fillStyle = 'rgb(224,224,231)';
  for (let i = 0; i <= tiles; i++) { context.fillRect(i * step - 1.5, 0, 3, pixels); context.fillRect(0, i * step - 1.5, pixels, 3); }
  context.fillStyle = 'rgba(255,255,255,.55)';
  for (let i = 0; i < tiles; i++) { context.fillRect(i * step + 1.5, 0, 1.5, pixels); context.fillRect(0, i * step + 1.5, pixels, 1.5); }
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return texture;
}

/** Keeps the box's side faces on a tile's interior, so only vertical seams continue down the slab's edge. */
export function tileSlabSides(geometry: THREE.BoxGeometry, size: number, tile = 2) {
  const uv = geometry.getAttribute('uv'); const interior = tile / 2 / size;
  for (const group of geometry.groups) {
    if (group.materialIndex === 2 || group.materialIndex === 3) continue; // top and bottom
    const index = geometry.index!;
    for (let i = group.start; i < group.start + group.count; i++) uv.setY(index.getX(i), interior);
  }
  uv.needsUpdate = true;
}

// A soft shadow that seats the slab on the page, like a diorama on a table.
export function contactShadow(width: number, depth: number) {
  const margin = 2.4, falloff = .7, pixels = 256, spanX = width + margin * 2, spanZ = depth + margin * 2;
  const data = new Uint8ClampedArray(pixels * pixels * 4);
  for (let row = 0; row < pixels; row++) for (let column = 0; column < pixels; column++) {
    const x = ((column + .5) / pixels - .5) * spanX, z = ((row + .5) / pixels - .5) * spanZ;
    const outside = Math.hypot(Math.max(0, Math.abs(x) - width / 2), Math.max(0, Math.abs(z) - depth / 2));
    const offset = (row * pixels + column) * 4; data[offset] = data[offset + 1] = data[offset + 2] = 255;
    data[offset + 3] = Math.round(255 * Math.exp(-((outside / falloff) ** 2)));
  }
  const texture = new THREE.DataTexture(data, pixels, pixels); texture.needsUpdate = true; texture.magFilter = texture.minFilter = THREE.LinearFilter;
  const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false });
  // The slab's corners reach the canvas edges, which would slice the halo into
  // a hard line; fade the shadow out in screen space before it gets there.
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vScreen;').replace('#include <project_vertex>', '#include <project_vertex>\nvScreen = gl_Position.xy / gl_Position.w;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vScreen;').replace('#include <opaque_fragment>', /* glsl */`
      diffuseColor.a *= smoothstep(1.0, .8, abs(vScreen.x)) * smoothstep(1.0, .8, abs(vScreen.y));
      #include <opaque_fragment>`);
  };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(spanX, spanZ), material);
  mesh.rotation.x = -Math.PI / 2; mesh.renderOrder = -2;
  return {
    mesh,
    setDark(dark: boolean) { material.color.set(dark ? 0x000000 : 0x29243f); material.opacity = dark ? .55 : .15; material.userData.opacity = material.opacity; },
  };
}

// Kenney's glass becomes a clear physical material whose silhouette catches
// light: alpha and brightness rise where the surface turns away from view.
export function glassMaterial(source: THREE.MeshStandardMaterial) {
  const rimColor = { value: new THREE.Color(0xffffff) }, rimStrength = { value: .4 };
  const material = new THREE.MeshPhysicalMaterial({ color: source.color, roughness: .05, metalness: 0, transparent: true, opacity: .1, depthWrite: false, ior: 1.45, specularIntensity: 1, clearcoat: .8, clearcoatRoughness: .08, envMapIntensity: 1.8 });
  material.onBeforeCompile = shader => {
    shader.uniforms.rimColor = rimColor; shader.uniforms.rimStrength = rimStrength;
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 rimColor;\nuniform float rimStrength;').replace('#include <opaque_fragment>', /* glsl */`
      float glassRim = pow(1.0 - saturate(abs(dot(normal, geometryViewDir))), 2.2);
      diffuseColor.a = mix(diffuseColor.a, .6, glassRim);
      outgoingLight = mix(outgoingLight, rimColor, glassRim * rimStrength);
      #include <opaque_fragment>`);
  };
  return { material, setDark(dark: boolean) { rimColor.value.set(dark ? 0x7f8cc4 : 0xffffff); rimStrength.value = dark ? .12 : .4; } };
}
