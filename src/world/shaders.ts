// "Shader pack" lighting for the voxel world: a low golden-hour sun with soft
// shadows, sky light and lantern light, foliage that glows when backlit and
// sways in the wind, aerial haze that fades into the sky, reflective water, and
// a sky with a square sun and drifting clouds. Everything renders in linear HDR;
// the post-processing chain tone-maps it at the end.

import * as THREE from "three";

// ---------- the time of day ----------

const deg = THREE.MathUtils.degToRad;
/** Golden hour: the sun low over the far end of the valley, a little left of centre. */
const SUN_AZIMUTH = deg(-35); // negative = left of straight ahead (−z)
const SUN_ELEVATION = deg(9);

export const SUN_DIR = new THREE.Vector3(
  Math.sin(SUN_AZIMUTH) * Math.cos(SUN_ELEVATION),
  Math.sin(SUN_ELEVATION),
  -Math.cos(SUN_AZIMUTH) * Math.cos(SUN_ELEVATION),
).normalize();

const lin = (r: number, g: number, b: number, k = 1) => new THREE.Vector3(r * k, g * k, b * k);

/** Shared by every material, so changing one value relights the whole scene. */
export const shared = {
  uTime: { value: 0 },
  uSunDir: { value: SUN_DIR },
  uSunColor: { value: lin(1.0, 0.52, 0.22, 4.2) },
  uSkyAmbient: { value: lin(0.36, 0.42, 0.62, 0.85) },
  uGroundAmbient: { value: lin(0.34, 0.24, 0.17, 0.5) },
  uBlockColor: { value: lin(1.0, 0.62, 0.3, 2.4) },
  uZenith: { value: lin(0.035, 0.075, 0.24) },
  uHorizon: { value: lin(0.34, 0.27, 0.4) },
  uHorizonSun: { value: lin(0.95, 0.42, 0.14) },
  uFogDensity: { value: 0.0019 },
  uFogFalloff: { value: 0.018 },
  uFogBase: { value: -36 },
  uFar: { value: 1500 },
  uShadowMap: { value: null as THREE.Texture | null },
  uShadowMatrix: { value: new THREE.Matrix4() },
  uShadowTexel: { value: 1 / 4096 },
};

// ---------- GLSL ----------

const ATMOSPHERE = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uHorizonSun;
uniform float uFogDensity;
uniform float uFogFalloff;
uniform float uFogBase;
uniform float uFar;

// The sky's colour in a direction (no sun disc or clouds): deep blue overhead,
// a warm glow toward the sun on the horizon, dusty pink away from it.
vec3 skyColor(vec3 dir, float glow) {
  float mu = dot(dir, uSunDir);
  vec2 flat_ = normalize(dir.xz + vec2(1e-5));
  float toward = dot(flat_, normalize(uSunDir.xz)) * 0.5 + 0.5;
  vec3 horizon = mix(uHorizon, uHorizonSun, pow(toward, 3.0));
  float y = max(dir.y, 0.0);
  vec3 col = mix(horizon, uZenith, pow(y, 0.45));
  // Below the horizon the haze keeps its horizon colour, a little darker.
  col = mix(col, horizon * 0.8, smoothstep(0.0, -0.25, dir.y));
  float m = max(mu, 0.0);
  col += uSunColor * glow * (0.025 * pow(m, 6.0) + 0.07 * pow(m, 40.0) + 0.4 * pow(m, 600.0));
  return col;
}
vec3 skyColor(vec3 dir) { return skyColor(dir, 1.0); }

// Height fog integrated along the view ray: thick in the valley, thin up high.
// The fog takes the sky's colour in the same direction, so far hills melt into it.
vec3 applyFog(vec3 col, vec3 worldPos) {
  vec3 v = worldPos - cameraPosition;
  float dist = length(v);
  vec3 dir = v / max(dist, 1e-4);
  float a = uFogDensity * exp(-(cameraPosition.y - uFogBase) * uFogFalloff);
  float b = max(abs(dir.y * uFogFalloff), 1e-4) * sign(dir.y + 1e-6);
  float amount = a * (1.0 - exp(-dist * b)) / b;
  float f = 1.0 - exp(-max(amount, 0.0));
  f = max(f, smoothstep(uFar * 0.55, uFar, dist));
  // Haze glows toward the sun, but softer than the sky itself so hills stay readable.
  vec3 fogCol = skyColor(normalize(vec3(dir.x, max(dir.y, -0.05) * 0.6, dir.z)), 0.45);
  return mix(col, fogCol, clamp(f, 0.0, 1.0));
}
`;

const SHADOW = /* glsl */ `
uniform sampler2D uShadowMap;
uniform float uShadowTexel;

const vec2 POISSON[12] = vec2[](
  vec2(-0.326, -0.406), vec2(-0.840, -0.074), vec2(-0.696, 0.457), vec2(-0.203, 0.621),
  vec2(0.962, -0.195), vec2(0.473, -0.480), vec2(0.519, 0.767), vec2(0.185, -0.893),
  vec2(0.507, 0.064), vec2(0.896, 0.412), vec2(-0.322, -0.933), vec2(-0.792, -0.598)
);

// 1 = in sunlight, 0 = in shadow, softened with a Poisson-disc filter.
float sunlight(vec4 sc) {
  vec3 p = sc.xyz / sc.w;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
  float lit = 0.0;
  for (int i = 0; i < 12; i++) {
    float d = texture2D(uShadowMap, p.xy + POISSON[i] * uShadowTexel * 1.6).r;
    lit += step(p.z - 0.0008, d);
  }
  return lit / 12.0;
}
`;

const BLOCK_VERTEX = /* glsl */ `
attribute vec4 light; // ao, sky, block, sway
#ifdef USE_VCOLOR
attribute vec3 color;
varying vec3 vColor;
#endif
uniform float uTime;
uniform mat4 uShadowMatrix;
varying vec2 vUv;
varying vec3 vNormal;
varying vec4 vLight;
varying vec3 vWorld;
varying vec4 vShadow;

void main() {
  vUv = uv;
  vNormal = normalize(mat3(modelMatrix) * normal);
  vLight = light;
  #ifdef USE_VCOLOR
  vColor = color;
  #endif
  vec4 world = modelMatrix * vec4(position, 1.0);
  // Wind: a slow swell plus a quick flutter, varying across the world.
  float sway = light.w;
  if (sway > 0.0) {
    float t = uTime;
    vec3 p = world.xyz;
    float wave = sin(t * 1.6 + p.x * 0.35 + p.z * 0.22) * 0.6 + sin(t * 3.7 + p.x * 1.3 - p.z * 0.9) * 0.4;
    world.x += wave * 0.055 * sway;
    world.z += cos(t * 1.9 + p.z * 0.4 + p.x * 0.17) * 0.04 * sway;
    world.y += sin(t * 2.3 + p.x + p.z) * 0.012 * sway;
  }
  vWorld = world.xyz;
  vShadow = uShadowMatrix * vec4(world.xyz + vNormal * 0.06, 1.0);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const BLOCK_FRAGMENT = /* glsl */ `
#ifdef USE_MAP
uniform sampler2D map;

// Minecraft's sharp texels, without the crawl. Plain nearest-neighbour
// sampling snaps each texel edge to whole screen pixels, so when the view
// drifts the edges jump a pixel at a time and the whole picture shimmers.
// Here each texel is flat and only its edge is blended across one screen
// pixel, so edges glide. Far away (texels smaller than pixels) it's ordinary
// mipmapped filtering. Mip selection uses the real UV gradients.
vec4 sampleTexels(sampler2D tex, vec2 uv) {
  vec2 size = vec2(textureSize(tex, 0));
  vec2 p = uv * size;
  vec2 box = clamp(fwidth(p), 1e-5, 1.0);
  vec2 tx = p - 0.5 * box;
  vec2 off = clamp((fract(tx) - (1.0 - box)) / box, 0.0, 1.0);
  return textureGrad(tex, (floor(tx) + 0.5 + off) / size, dFdx(uv), dFdy(uv));
}
#endif
#ifdef USE_VCOLOR
varying vec3 vColor;
#endif
uniform float alphaTest;
uniform vec3 uSkyAmbient;
uniform vec3 uGroundAmbient;
uniform vec3 uBlockColor;
varying vec2 vUv;
varying vec3 vNormal;
varying vec4 vLight;
varying vec3 vWorld;
varying vec4 vShadow;
${ATMOSPHERE}
${SHADOW}

void main() {
  vec4 albedo = vec4(1.0);
  float coverage = 1.0;
  #ifdef USE_MAP
  albedo = sampleTexels(map, vUv);
  #ifdef SMOOTH_CUTOUT
  // Leaf and plant edges: alpha sharpened to about a pixel wide and turned
  // into MSAA coverage, so cut-outs are smooth instead of stair-stepped.
  coverage = (albedo.a - alphaTest) / max(fwidth(albedo.a), 1e-4) + 0.5;
  if (coverage <= 0.0) discard;
  coverage = clamp(coverage, 0.0, 1.0);
  #else
  if (albedo.a < alphaTest) discard;
  #endif
  #endif
  #ifdef USE_VCOLOR
  albedo.rgb *= vColor;
  #endif

  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;
  float ao = vLight.x * vLight.x;
  float sky = vLight.y;
  float blk = vLight.z;
  bool foliage = vLight.w > 0.0;
  vec3 V = normalize(vWorld - cameraPosition);

  float ndl = dot(N, uSunDir);
  #ifdef PLANT
  // Plants are lit as if facing up and a little toward the light.
  ndl = 0.45 + 0.55 * max(uSunDir.y, 0.0);
  #endif
  // Sunlight that reaches a block must also come from the open sky.
  float sun = (ndl > 0.0 || foliage) ? sunlight(vShadow) * smoothstep(0.3, 0.8, sky) : 0.0;
  vec3 direct = uSunColor * max(ndl, 0.0) * sun * mix(1.0, ao, 0.4);

  float up = N.y * 0.5 + 0.5;
  vec3 ambient = mix(uGroundAmbient, uSkyAmbient, up) * (sky * sky) * ao;
  float b = blk * blk * blk;
  vec3 lantern = uBlockColor * b * mix(0.6, 1.0, ao);

  vec3 col = albedo.rgb * (direct + ambient + lantern + vec3(0.012));

  // Light shining through leaves and grass when you look toward the sun.
  if (foliage) {
    float through = pow(max(dot(V, uSunDir), 0.0), 5.0);
    col += albedo.rgb * uSunColor * through * 0.55 * sun;
  }

  gl_FragColor = vec4(applyFog(col, vWorld), coverage);
}
`;

// ---------- block materials ----------

export type BlockMaterialOptions = {
  map?: THREE.Texture | null;
  alphaTest?: number;
  doubleSided?: boolean;
  plant?: boolean;
  vertexColors?: boolean;
  /** Anti-aliased cut-out edges via alpha-to-coverage (needs an MSAA target). */
  smoothCutout?: boolean;
};

export function blockMaterial(o: BlockMaterialOptions): THREE.ShaderMaterial {
  const defines: Record<string, string> = {};
  if (o.map) defines.USE_MAP = "";
  if (o.plant) defines.PLANT = "";
  if (o.vertexColors) defines.USE_VCOLOR = "";
  if (o.smoothCutout) defines.SMOOTH_CUTOUT = "";
  const m = new THREE.ShaderMaterial({
    defines,
    uniforms: {
      ...shared,
      map: { value: o.map ?? null },
      alphaTest: { value: o.alphaTest ?? 0 },
    },
    vertexShader: BLOCK_VERTEX,
    fragmentShader: BLOCK_FRAGMENT,
    side: o.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    alphaToCoverage: !!o.smoothCutout,
  });
  return m;
}

/** Depth-only twin of a block material, for rendering the sun's shadow map. */
export function shadowCasterMaterial(map: THREE.Texture | null, alphaTest: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    defines: map && alphaTest > 0 ? { USE_MAP: "" } : {},
    uniforms: { map: { value: map }, alphaTest: { value: alphaTest } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      uniform float alphaTest;
      varying vec2 vUv;
      void main() {
        #ifdef USE_MAP
        if (texture2D(map, vUv).a < alphaTest) discard;
        #endif
        gl_FragColor = vec4(1.0);
      }`,
    side: THREE.DoubleSide,
  });
}

// ---------- water ----------

export function waterMaterial(texture: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared, map: { value: texture }, uTint: { value: lin(0.25, 0.45, 0.62) } },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec4 light;
      uniform mat4 uShadowMatrix;
      varying vec3 vWorld;
      varying vec2 vUv;
      varying float vSky;
      varying vec4 vShadow;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vUv = uv;
        vSky = light.y;
        vShadow = uShadowMatrix * world;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      uniform vec3 uTint;
      uniform float uTime;
      uniform vec3 uSkyAmbient;
      varying vec3 vWorld;
      varying vec2 vUv;
      varying float vSky;
      varying vec4 vShadow;
      ${ATMOSPHERE}
      ${SHADOW}

      // Small moving waves, flattened with distance so the far lake doesn't shimmer.
      vec3 waveNormal(vec2 p, float dist) {
        float t = uTime;
        float k = 1.0 / (1.0 + dist * 0.02);
        vec2 g = vec2(0.0);
        g += vec2(0.9, 0.3) * cos(dot(p, vec2(0.9, 0.3)) * 1.1 + t * 1.4) * 0.05;
        g += vec2(-0.4, 1.0) * cos(dot(p, vec2(-0.4, 1.0)) * 1.7 + t * 1.9) * 0.035;
        g += vec2(0.6, -0.8) * cos(dot(p, vec2(0.6, -0.8)) * 3.1 + t * 2.7) * 0.02;
        g += vec2(-0.95, -0.2) * cos(dot(p, vec2(-0.95, -0.2)) * 0.45 + t * 0.8) * 0.06;
        return normalize(vec3(-g.x * k, 1.0, -g.y * k));
      }

      void main() {
        vec3 v = vWorld - cameraPosition;
        float dist = length(v);
        vec3 V = v / dist;
        vec3 N = waveNormal(vWorld.xz, dist);
        vec3 R = reflect(V, N);
        R.y = abs(R.y);
        float cosT = max(dot(-V, N), 0.0);
        float fresnel = 0.02 + 0.98 * pow(1.0 - cosT, 5.0);

        float sun = sunlight(vShadow);
        vec3 refl = skyColor(R);
        refl += uSunColor * 30.0 * pow(max(dot(R, uSunDir), 0.0), 900.0) * sun;
        refl += uSunColor * 0.6 * pow(max(dot(R, uSunDir), 0.0), 40.0) * sun;

        // The game's water texture, faint, so it still reads as Minecraft water.
        float tex = dot(texture2D(map, vUv).rgb, vec3(0.333));
        vec3 body = uTint * (0.35 + tex * 0.9) * (uSkyAmbient * vSky * vSky + uSunColor * 0.12 * sun);

        vec3 col = mix(body, refl, clamp(fresnel * 0.92 + 0.06, 0.0, 1.0));
        float alpha = mix(0.72, 1.0, fresnel);
        gl_FragColor = vec4(applyFog(col, vWorld), alpha);
      }`,
  });
}

// ---------- sky ----------

export function skyMaterial(sunTexture: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared, uSunTex: { value: sunTexture } },
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vDir = world.xyz - cameraPosition;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uSunTex;
      uniform float uTime;
      varying vec3 vDir;
      ${ATMOSPHERE}

      float hash12(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash12(i), hash12(i + vec2(1, 0)), u.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), u.x), u.y);
      }
      float fbm(vec2 p) {
        float s = 0.0, a = 0.5;
        for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5; }
        return s;
      }

      // A layer of clouds high above, lit from the low sun: bright rims, dusky bellies.
      vec4 clouds(vec3 dir) {
        if (dir.y < 0.01) return vec4(0.0);
        float h = 260.0 - cameraPosition.y;
        float t = h / dir.y;
        vec2 wind = vec2(uTime * 1.4, uTime * 0.35);
        vec2 p = (cameraPosition.xz + dir.xz * t + wind) * 0.0016;
        float n = fbm(p);
        float d = smoothstep(0.46, 0.78, n);
        if (d <= 0.0) return vec4(0.0);
        vec2 toSun = normalize(uSunDir.xz) * 0.035;
        float n2 = fbm(p + toSun);
        float lit = clamp(0.55 + (n - n2) * 6.0, 0.0, 1.0);
        float mu = max(dot(dir, uSunDir), 0.0);
        vec3 shade = uHorizon * 0.55 + uZenith * 0.4;
        vec3 bright = uSunColor * 0.42 + uHorizonSun * 0.25;
        vec3 col = mix(shade, bright, lit);
        col += uSunColor * pow(mu, 10.0) * 1.2 * (1.0 - d * 0.6);
        // Far clouds sink into the horizon haze.
        float haze = 1.0 - exp(-t / 5200.0);
        col = mix(col, skyColor(dir), haze);
        float a = d * smoothstep(0.01, 0.12, dir.y) * 0.92;
        return vec4(col, a);
      }

      void main() {
        vec3 dir = normalize(vDir);
        vec3 col = skyColor(dir);

        // The square Minecraft sun, much brighter than the sky so it blooms.
        vec3 s = uSunDir;
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), s));
        vec3 up = cross(s, right);
        float facing = dot(dir, s);
        if (facing > 0.0) {
          vec2 q = vec2(dot(dir, right), dot(dir, up)) / facing;
          vec2 uv = q / 0.17 + 0.5;
          if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) {
            vec3 sunTex = texture2D(uSunTex, uv).rgb;
            col += sunTex * uSunColor * 6.0;
          }
        }

        vec4 c = clouds(dir);
        col = mix(col, c.rgb, c.a);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

// ---------- distant terrain ----------

/** Untextured, vertex-coloured blocks for the far-off low-detail terrain. */
export function distantMaterial(): THREE.ShaderMaterial {
  return blockMaterial({ vertexColors: true });
}
