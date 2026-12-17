// Post-processing: light shafts from the sun, bloom, then filmic tone mapping.

import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { SUN_DIR } from "./shaders";

const RAY_SAMPLES = 40;

/** Radial blur of the bright sky toward the sun: crepuscular rays through trees and between hills. */
const GodRays = {
  uniforms: {
    tDiffuse: { value: null },
    uSun: { value: new THREE.Vector2(0.5, 0.5) },
    uStrength: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uSun;
    uniform float uStrength;
    varying vec2 vUv;
    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      vec2 delta = (uSun - vUv) / float(${RAY_SAMPLES}) * 0.92;
      vec2 p = vUv;
      float w = 1.0;
      vec3 acc = vec3(0.0);
      for (int i = 0; i < ${RAY_SAMPLES}; i++) {
        p += delta;
        vec3 s = texture2D(tDiffuse, clamp(p, 0.001, 0.999)).rgb;
        float l = dot(s, vec3(0.2126, 0.7152, 0.0722));
        acc += s * smoothstep(1.1, 3.0, l) * w;
        w *= 0.955;
      }
      acc /= float(${RAY_SAMPLES});
      gl_FragColor = vec4(base.rgb + acc * uStrength, base.a);
    }`,
};

export type Post = ReturnType<typeof createPost>;

export function createPost(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const rays = new ShaderPass(GodRays);
  composer.addPass(rays);
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.28, 0.5, 1.5);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const sunPoint = new THREE.Vector3();
  return {
    composer,
    setSize(w: number, h: number) {
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(w, h);
    },
    render(dt: number) {
      // Where the sun is on screen; rays fade out as it leaves the view.
      sunPoint.copy(camera.position).addScaledVector(SUN_DIR, 1000).project(camera);
      const onScreen = sunPoint.z < 1 ? 1 - THREE.MathUtils.smoothstep(Math.max(Math.abs(sunPoint.x), Math.abs(sunPoint.y)), 1.0, 1.8) : 0;
      rays.uniforms.uSun.value.set(sunPoint.x * 0.5 + 0.5, sunPoint.y * 0.5 + 0.5);
      rays.uniforms.uStrength.value = 0.4 * onScreen;
      composer.render(dt);
    },
  };
}
