// Post-processing: soft light shafts from the sun, bloom, then filmic tone mapping.

import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { FullScreenQuad, Pass } from "three/examples/jsm/postprocessing/Pass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import type { Daylight } from "./daylight";

const QUAD_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

/** The bright sky near the sun, at quarter resolution: what the light shafts are made of. */
const SHAFT_SOURCE = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec2 uTexel;
  uniform vec2 uSun;
  uniform float uAspect;
  varying vec2 vUv;
  void main() {
    // Four bilinear taps average a 4x4 block, so single bright pixels (a sunlit
    // leaf edge) can't start a ray of their own.
    vec3 c = 0.25 * (
      texture2D(tDiffuse, vUv + uTexel * vec2(-1.0, -1.0)).rgb +
      texture2D(tDiffuse, vUv + uTexel * vec2(1.0, -1.0)).rgb +
      texture2D(tDiffuse, vUv + uTexel * vec2(-1.0, 1.0)).rgb +
      texture2D(tDiffuse, vUv + uTexel * vec2(1.0, 1.0)).rgb);
    c = min(c, vec3(6.0));
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    vec2 d = (vUv - uSun) * vec2(uAspect, 1.0);
    float nearSun = exp(-dot(d, d) * 2.2);
    gl_FragColor = vec4(c * smoothstep(0.35, 1.8, l) * nearSun, 1.0);
  }`;

const SHAFT_STEPS = 24;

/**
 * Smears the source toward the sun. Each pixel starts its walk at a random
 * fraction of a step (hiding the steps as fine noise), and a second, short
 * pass smooths that noise away: soft, wide shafts instead of hard streaks.
 */
const SHAFT_BLUR = /* glsl */ `
  uniform sampler2D tInput;
  uniform vec2 uSun;
  uniform float uSpan;
  uniform float uDecay;
  varying vec2 vUv;
  void main() {
    vec2 stepv = (uSun - vUv) * uSpan / float(${SHAFT_STEPS});
    float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    vec2 p = vUv + stepv * jitter;
    vec3 acc = vec3(0.0);
    float w = 1.0;
    float total = 0.0;
    for (int i = 0; i < ${SHAFT_STEPS}; i++) {
      acc += texture2D(tInput, p).rgb * w;
      total += w;
      w *= uDecay;
      p += stepv;
    }
    gl_FragColor = vec4(acc / total, 1.0);
  }`;

/**
 * Smears the shafts sideways, around the sun. Gaps between trees on a ridge
 * each throw their own narrow ray; turning the light a few degrees either way
 * merges them into one broad, even fan, so it reads as a warm span of light.
 */
const SHAFT_SPIN = /* glsl */ `
  uniform sampler2D tInput;
  uniform vec2 uSun;
  uniform float uAspect;
  uniform float uAngle;
  varying vec2 vUv;
  void main() {
    vec2 d = (vUv - uSun) * vec2(uAspect, 1.0);
    float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    vec3 acc = vec3(0.0);
    float total = 0.0;
    for (int i = 0; i < ${SHAFT_STEPS}; i++) {
      float f = (float(i) + jitter) / float(${SHAFT_STEPS}) * 2.0 - 1.0;
      float a = f * uAngle;
      float w = 1.0 - 0.5 * f * f;
      vec2 r = vec2(cos(a) * d.x - sin(a) * d.y, sin(a) * d.x + cos(a) * d.y);
      acc += texture2D(tInput, uSun + r / vec2(uAspect, 1.0)).rgb * w;
      total += w;
    }
    gl_FragColor = vec4(acc / total, 1.0);
  }`;

const SHAFT_COMPOSITE = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform sampler2D tShafts;
  uniform vec3 uTint;
  uniform float uStrength;
  uniform vec4 uOpening;
  varying vec2 vUv;
  void main() {
    vec4 base = texture2D(tDiffuse, vUv);
    // Nothing but the sun itself needs to be brighter than this; capping it (hue
    // kept) stops a stray glint pixel from blooming into a glowing dot.
    base.rgb *= min(1.0, 16.0 / max(max(base.r, base.g), max(base.b, 1e-4)));
    // The shafts are in the world's air, so the hole's walls (on our side) stay clear of them.
    vec2 inside = step(uOpening.xy, vUv) * step(vUv, uOpening.zw);
    gl_FragColor = vec4(base.rgb + texture2D(tShafts, vUv).rgb * uTint * uStrength * inside.x * inside.y, base.a);
  }`;

/** Warm light shafts through the trees and between the hills, as a broad glow rather than thin rays. */
class SunShaftsPass extends Pass {
  readonly sun = new THREE.Vector2(0.5, 0.5);
  /** Where the world shows through the hole (see HoleView.opening). */
  readonly opening = new THREE.Vector4(0, 0, 1, 1);
  strength = 0;
  private readonly source = SunShaftsPass.target();
  private readonly blurA = SunShaftsPass.target();
  private readonly blurB = SunShaftsPass.target();
  private readonly quad = new FullScreenQuad();
  private readonly sourceMat = new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
      uTexel: { value: new THREE.Vector2() },
      uSun: { value: this.sun },
      uAspect: { value: 1 },
    },
    vertexShader: QUAD_VERTEX,
    fragmentShader: SHAFT_SOURCE,
  });
  private readonly blurMat = new THREE.ShaderMaterial({
    uniforms: { tInput: { value: null }, uSun: { value: this.sun }, uSpan: { value: 1 }, uDecay: { value: 1 } },
    vertexShader: QUAD_VERTEX,
    fragmentShader: SHAFT_BLUR,
  });
  private readonly spinMat = new THREE.ShaderMaterial({
    uniforms: { tInput: { value: null }, uSun: { value: this.sun }, uAspect: { value: 1 }, uAngle: { value: 0.2 } },
    vertexShader: QUAD_VERTEX,
    fragmentShader: SHAFT_SPIN,
  });
  private readonly compositeMat = new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
      tShafts: { value: null },
      uTint: { value: new THREE.Vector3(1.0, 0.78, 0.55) },
      uStrength: { value: 0 },
      uOpening: { value: this.opening },
    },
    vertexShader: QUAD_VERTEX,
    fragmentShader: SHAFT_COMPOSITE,
  });

  private static target() {
    return new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  }

  setSize(width: number, height: number) {
    const w = Math.max(1, Math.round(width / 4));
    const h = Math.max(1, Math.round(height / 4));
    for (const t of [this.source, this.blurA, this.blurB]) t.setSize(w, h);
    this.sourceMat.uniforms.uTexel.value.set(1 / width, 1 / height);
    this.sourceMat.uniforms.uAspect.value = width / height;
    this.spinMat.uniforms.uAspect.value = width / height;
  }

  private draw(renderer: THREE.WebGLRenderer, material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    this.quad.material = material;
    renderer.setRenderTarget(target);
    this.quad.render(renderer);
  }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    const shafts = this.strength > 0.001;
    if (shafts) {
      this.sourceMat.uniforms.tDiffuse.value = readBuffer.texture;
      this.draw(renderer, this.sourceMat, this.source);
      // Long smear toward the sun, then around it, then a short smear to settle the noise.
      const b = this.blurMat.uniforms;
      b.tInput.value = this.source.texture;
      b.uSpan.value = 0.85;
      b.uDecay.value = 0.965;
      this.draw(renderer, this.blurMat, this.blurA);
      this.spinMat.uniforms.tInput.value = this.blurA.texture;
      this.draw(renderer, this.spinMat, this.blurB);
      b.tInput.value = this.blurB.texture;
      b.uSpan.value = 0.09;
      b.uDecay.value = 1;
      this.draw(renderer, this.blurMat, this.blurA);
    }
    const c = this.compositeMat.uniforms;
    c.tDiffuse.value = readBuffer.texture;
    c.tShafts.value = this.blurA.texture;
    c.uStrength.value = shafts ? this.strength : 0;
    this.draw(renderer, this.compositeMat, this.renderToScreen ? null : writeBuffer);
  }

  dispose() {
    for (const t of [this.source, this.blurA, this.blurB]) t.dispose();
    for (const m of [this.sourceMat, this.blurMat, this.spinMat, this.compositeMat]) m.dispose();
    this.quad.dispose();
  }
}

const SHAFT_STRENGTH = 0.4;

export type Post = ReturnType<typeof createPost>;

export function createPost(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const rays = new SunShaftsPass();
  composer.addPass(rays);
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.28, 0.5, 1.5);
  // A soft knee: things ease into the glow instead of switching on at a hard
  // threshold, so tiny sunlit specks (a flower, a leaf edge) don't flicker into
  // glowing points as the leaves sway.
  (bloom.highPassUniforms as Record<string, THREE.IUniform>).smoothWidth.value = 1.2;
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const sunPoint = new THREE.Vector3();
  return {
    composer,
    /** Copy the hole's opening here each frame. */
    opening: rays.opening,
    setSize(w: number, h: number) {
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(w, h);
    },
    render(dt: number, daylight: Daylight) {
      // Brighter exposure at night (your eyes adjust), and only the brightest things bloom by day.
      renderer.toneMappingExposure = daylight.exposure;
      bloom.threshold = daylight.bloom;
      // Where the sun is on screen; shafts fade out as it leaves the view or climbs high.
      sunPoint.copy(camera.position).addScaledVector(daylight.sunPos, 1000).project(camera);
      const onScreen = sunPoint.z < 1 ? 1 - THREE.MathUtils.smoothstep(Math.max(Math.abs(sunPoint.x), Math.abs(sunPoint.y)), 1.0, 1.8) : 0;
      rays.sun.set(sunPoint.x * 0.5 + 0.5, sunPoint.y * 0.5 + 0.5);
      rays.strength = SHAFT_STRENGTH * onScreen * daylight.shafts;
      composer.render(dt);
    },
  };
}
