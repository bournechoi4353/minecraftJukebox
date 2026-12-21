import { useEffect, useRef } from "react";
import * as THREE from "three";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isPassable } from "./blocks";
import { BOUNDS, generateWorld, LAYOUT, World } from "./world";
import { meshFaces, meshWorld, type MeshBuffers, type MeshData } from "./mesher";
import { loadBlockTextures, pixelTexture, WaterTexture } from "./textures";
import { createOpenWater, createSky, SKY_RADIUS } from "./sky";
import { applyDaylight, blockMaterial, distantMaterial, shadowCasterMaterial, shared, waterMaterial } from "./shaders";
import { daylightAt, skyClock, type Daylight } from "./daylight";
import { buildDistantTerrain } from "./distant";
import { HeadMotion, HoleView, slantFor, type PanelGeometry } from "./hole";
import { createPost } from "./post";

export type ShelfSlot = { look: "bookshelf" | "empty"; glint?: boolean };
export type Target = { kind: "jukebox" } | { kind: "shelf"; index: number };
export type HoverInfo = { target: Target; x: number; y: number } | null;

type Props = {
  active: boolean;
  playing: boolean;
  artworkUrl: string;
  shelves: ShelfSlot[];
  onHover: (info: HoverInfo) => void;
  onClick: (target: Target) => void;
};

const REACH = 32;
const SHADOW_SIZE = 4096;
/** Redraw the shadow map once the sun (or moon) has moved this far (radians; ~0.15°, about 40 s). */
const SHADOW_STEP = 0.0026;
/**
 * Most pixels we render per frame. The normal panel at 2x fits; full screen on
 * a 2x display doesn't (it would run at ~27 fps), so it renders at 1x and is
 * doubled up pixel for pixel, like playing at 1080p on a 4K screen.
 */
const PIXEL_BUDGET = 3_000_000;

/** Minecraft's note particle colour for a pitch 0–24. */
function noteColor(pitch: number): THREE.Color {
  const f = pitch / 24;
  const ch = (o: number) => Math.max(0, Math.sin((f + o) * Math.PI * 2) * 0.65 + 0.35);
  return new THREE.Color().setRGB(ch(0), ch(1 / 3), ch(2 / 3), THREE.SRGBColorSpace).multiplyScalar(1.6);
}

type Engine = Awaited<ReturnType<typeof createEngine>>;

function geometryOf(b: MeshBuffers): THREE.BufferGeometry {
  const n = b.count;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(b.pos.slice(0, n * 3), 3));
  g.setAttribute("uv", new THREE.BufferAttribute(b.uv.slice(0, n * 2), 2));
  g.setAttribute("normal", new THREE.BufferAttribute(b.normal.slice(0, n * 3), 3, true));
  g.setAttribute("light", new THREE.BufferAttribute(b.light.slice(0, n * 4), 4, true));
  g.setIndex(b.idx);
  g.computeBoundingSphere();
  return g;
}

async function createEngine(canvas: HTMLCanvasElement) {
  THREE.ColorManagement.enabled = true;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: "high-performance" });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  const camera = new THREE.PerspectiveCamera(LAYOUT.hole.vfov, 16 / 9, 1, SKY_RADIUS * 1.5);

  const [{ textures, averages }, water, { sky, moons }, noteTexture] = await Promise.all([
    loadBlockTextures(),
    WaterTexture.load(),
    createSky(),
    noteParticleTexture(),
  ]);
  const world = generateWorld();
  scene.add(sky);

  // ---------- materials ----------

  const water3d = waterMaterial(water.texture);
  const materials = new Map<string, THREE.Material>();
  const casters = new Map<THREE.Material, THREE.Material>();
  const materialFor = (key: string): THREE.Material => {
    let m = materials.get(key);
    if (m) return m;
    const [tex, kind] = key.split("|");
    if (kind === "water") return water3d;
    const map = textures.get(tex) ?? null;
    // Leaves cut out below 0.5 alpha, other see-through blocks below 0.1.
    const alphaTest = kind === "opaque" ? 0 : tex.includes("leaves") ? 0.5 : 0.1;
    m = blockMaterial({ map, alphaTest, doubleSided: kind === "double", plant: kind === "double" && tex !== "lantern", smoothCutout: alphaTest > 0 });
    materials.set(key, m);
    casters.set(m, shadowCasterMaterial(map, alphaTest));
    return m;
  };

  const toGroup = (data: MeshData) => {
    const group = new THREE.Group();
    for (const [key, b] of data) {
      if (b.count === 0) continue;
      const mesh = new THREE.Mesh(geometryOf(b), materialFor(key));
      if (key.endsWith("|water")) mesh.renderOrder = 2;
      group.add(mesh);
    }
    return group;
  };

  // ---------- the world ----------

  const shelfKeys = new Set(LAYOUT.shelves.map((s) => `${s.x},${s.y},${s.z}`));
  const terrain = toGroup(
    meshWorld(world, {
      skip: (x, y, z) => shelfKeys.has(`${x},${y},${z}`),
      hangingLanterns: LAYOUT.hangingLanterns,
      standingLanterns: LAYOUT.standingLanterns,
    }),
  );
  scene.add(terrain);
  // Out past the voxel world, to the horizon (in chunks, so what's out of view isn't drawn).
  scene.add(buildDistantTerrain(averages, distantMaterial()));
  scene.add(createOpenWater(water3d));

  // ---------- shadows from the sun or moon ----------
  // The world never changes, so the shadow map is only redrawn when the light has moved.

  const shadowTarget = new THREE.WebGLRenderTarget(SHADOW_SIZE, SHADOW_SIZE);
  shadowTarget.depthTexture = new THREE.DepthTexture(SHADOW_SIZE, SHADOW_SIZE, THREE.FloatType);
  const lightCam = new THREE.OrthographicCamera();
  const shadowDir = new THREE.Vector3();
  const shadowBias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  const renderShadows = (dir: THREE.Vector3) => {
    shadowDir.copy(dir);
    // Cover the part of the voxel world you can see.
    const min = new THREE.Vector3(BOUNDS.minX, BOUNDS.minY, BOUNDS.minZ);
    const max = new THREE.Vector3(BOUNDS.maxX + 1, BOUNDS.maxY + 1, BOUNDS.maxZ + 1);
    const centre = min.clone().add(max).multiplyScalar(0.5);
    lightCam.position.copy(centre).addScaledVector(dir, 2000);
    // Straight overhead, "up" can't be +y.
    lightCam.up.set(0, 1, 0);
    if (Math.abs(dir.y) > 0.99) lightCam.up.set(0, 0, -1);
    lightCam.lookAt(centre);
    lightCam.updateMatrixWorld();
    const box = new THREE.Box3();
    for (let i = 0; i < 8; i++) {
      const p = new THREE.Vector3(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z);
      box.expandByPoint(p.applyMatrix4(lightCam.matrixWorldInverse));
    }
    lightCam.left = box.min.x;
    lightCam.right = box.max.x;
    lightCam.bottom = box.min.y;
    lightCam.top = box.max.y;
    lightCam.near = -box.max.z - 1;
    lightCam.far = -box.min.z + 1;
    lightCam.updateProjectionMatrix();

    const swapped: [THREE.Mesh, THREE.Material][] = [];
    terrain.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const caster = casters.get(o.material as THREE.Material);
      if (!caster) return;
      swapped.push([o, o.material as THREE.Material]);
      o.material = caster;
    });
    const shadowScene = new THREE.Scene();
    const parent = terrain.parent!;
    shadowScene.add(terrain);
    renderer.setRenderTarget(shadowTarget);
    renderer.render(shadowScene, lightCam);
    renderer.setRenderTarget(null);
    parent.add(terrain);
    for (const [mesh, mat] of swapped) mesh.material = mat;

    shared.uShadowMatrix.value.copy(shadowBias).multiply(lightCam.projectionMatrix).multiply(lightCam.matrixWorldInverse);
    shared.uShadowMap.value = shadowTarget.depthTexture;
    shared.uShadowTexel.value = 1 / SHADOW_SIZE;
  };

  // ---------- the time of day ----------

  const clock = skyClock();
  let daylight: Daylight = daylightAt(clock());
  let sinceDaylight = 0;
  // The very first shadow map, drawn while the GPU is still setting up, sometimes
  // comes out missing the trees' shadows, so it's drawn again once frames are flowing.
  let shadowsSettled = false;
  const updateDaylight = () => {
    daylight = daylightAt(clock());
    applyDaylight(daylight, moons);
    if (!shadowsSettled || shadowDir.angleTo(daylight.lightDir) > SHADOW_STEP) renderShadows(daylight.lightDir);
  };
  updateDaylight();

  // ---------- the hole ----------

  const frameTex = textures.get("dark_oak_planks")!.clone();
  frameTex.wrapS = frameTex.wrapT = THREE.RepeatWrapping;
  frameTex.needsUpdate = true;
  // The walls catch the light of every lantern (the flame sits about a third of the way up the block).
  const lamps = [
    ...LAYOUT.standingLanterns.map(([x, y, z]) => new THREE.Vector3(x + 0.5, y + 0.3, z + 0.5)),
    ...LAYOUT.hangingLanterns.map(([x, y, z]) => new THREE.Vector3(x + 0.5, y + 0.3, z + 0.5)),
  ];
  const hole = new HoleView(blockMaterial({ map: frameTex, fill: true, lamps }));
  scene.add(hole.frame);

  // ---------- the bookshelves (meshed separately so they can change with the library) ----------

  let shelfGroup = new THREE.Group();
  scene.add(shelfGroup);
  const glintMaterial = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.5, 0.2, 1.4),
    transparent: true,
    opacity: 0.25,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const setShelves = (slots: ShelfSlot[]) => {
    scene.remove(shelfGroup);
    shelfGroup = toGroup(
      meshFaces(
        world,
        LAYOUT.shelves.map((s, i) => ({
          ...s,
          texture: slots[i]?.look === "empty" ? "chiseled_bookshelf_empty" : "bookshelf",
        })),
      ),
    );
    LAYOUT.shelves.forEach((s, i) => {
      if (!slots[i]?.glint) return;
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), glintMaterial);
      plane.position.set(s.x + 0.5, s.y + 0.5, s.z + 1.003);
      shelfGroup.add(plane);
    });
    scene.add(shelfGroup);
  };

  // ---------- album art as a painting ----------

  const artCanvas = document.createElement("canvas");
  artCanvas.width = artCanvas.height = 32;
  const artTexture = pixelTexture(artCanvas, false);
  const p = LAYOUT.painting;
  const painting = new THREE.Mesh(new THREE.PlaneGeometry(p?.w ?? 1, p?.h ?? 1), blockMaterial({ map: artTexture }));
  {
    const g = painting.geometry;
    const n = g.attributes.position.count;
    g.setAttribute("light", new THREE.Uint8BufferAttribute(new Array(n * 4).fill(0).map((_, i) => (i % 4 === 0 ? 255 : i % 4 === 1 ? 200 : i % 4 === 2 ? 120 : 0)), 4, true));
  }
  painting.visible = false;
  if (p) {
    painting.position.set(p.x + p.w / 2, p.y + p.h / 2, p.z + 1.02);
    scene.add(painting);
  }
  let artUrl = "";
  const setArtwork = (url: string) => {
    if (url === artUrl || !p) return;
    artUrl = url;
    if (!url) {
      painting.visible = false;
      return;
    }
    const img = new Image();
    // Spotify's image CDN allows CORS; without this the canvas is "tainted" and
    // WebGL refuses to upload it (which aborts the whole frame).
    img.crossOrigin = "anonymous";
    img.onerror = () => (painting.visible = false);
    img.onload = () => {
      if (url !== artUrl) return;
      const ctx = artCanvas.getContext("2d")!;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(img, 0, 0, 32, 32);
      artTexture.needsUpdate = true;
      painting.visible = true;
    };
    img.src = url;
  };

  // ---------- block outline and note particles ----------

  const outline = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(1.004, 1.004, 1.004)),
    new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.5 }),
  );
  outline.visible = false;
  scene.add(outline);

  type Particle = { sprite: THREE.Sprite; age: number; vx: number; vz: number };
  const particles: Particle[] = [];
  let noteTimer = 0;
  const spawnNote = () => {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: noteTexture, color: noteColor(Math.floor(Math.random() * 25)) }));
    const j = LAYOUT.jukebox;
    sprite.position.set(j.x + 0.5 + (Math.random() - 0.5) * 0.4, j.y + 1.2, j.z + 0.5 + (Math.random() - 0.5) * 0.4);
    sprite.scale.setScalar(0.3);
    scene.add(sprite);
    particles.push({ sprite, age: 0, vx: (Math.random() - 0.5) * 0.1, vz: (Math.random() - 0.5) * 0.1 });
  };

  // ---------- frame loop ----------

  const post = createPost(renderer, scene, camera);

  const resize = (w: number, h: number) => {
    if (w === 0 || h === 0) return;
    const dpr = Math.min(2, window.devicePixelRatio);
    const ratio = w * h * dpr * dpr <= PIXEL_BUDGET ? dpr : Math.max(1, Math.floor(Math.sqrt(PIXEL_BUDGET / (w * h))));
    renderer.setPixelRatio(ratio);
    canvas.style.imageRendering = ratio < dpr ? "pixelated" : "";
    renderer.setSize(w, h, false);
    post.setSize(w, h);
    camera.aspect = w / h;
    hole.setAspect(w / h);
  };

  let elapsed = 0;
  const step = (dt: number, playing: boolean) => {
    elapsed += dt;
    shared.uTime.value = elapsed;
    // The sky moves slowly; a few updates a second is plenty.
    sinceDaylight += dt;
    if (sinceDaylight > 0.25) {
      sinceDaylight = 0;
      updateDaylight();
      shadowsSettled = true;
    }
    water.update(elapsed);
    hole.update(camera, dt);
    post.opening.copy(hole.opening);
    sky.position.copy(camera.position);
    glintMaterial.opacity = 0.2 + Math.sin(elapsed * 3) * 0.1;

    if (playing) {
      noteTimer -= dt;
      if (noteTimer <= 0) {
        spawnNote();
        noteTimer = 0.9;
      }
    }
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.age += dt;
      pt.sprite.position.y += dt * 0.7;
      pt.sprite.position.x += pt.vx * dt;
      pt.sprite.position.z += pt.vz * dt;
      if (pt.age > 1.3) {
        scene.remove(pt.sprite);
        pt.sprite.material.dispose();
        particles.splice(i, 1);
      }
    }
    post.render(dt, daylight);
  };

  return { renderer, camera, world, hole, step, resize, setShelves, setArtwork, outline };
}

async function noteParticleTexture(): Promise<THREE.Texture> {
  const img = await new Promise<HTMLImageElement>((resolve) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.src = "/textures/particle/note.png";
  });
  const c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height;
  c.getContext("2d")!.drawImage(img, 0, 0);
  const tex = pixelTexture(c, false);
  tex.magFilter = tex.minFilter = THREE.NearestFilter;
  return tex;
}

/** Voxel ray cast (Amanatides & Woo): the first solid block along a ray. */
function pickBlock(world: World, origin: THREE.Vector3, dir: THREE.Vector3) {
  let x = Math.floor(origin.x);
  let y = Math.floor(origin.y);
  let z = Math.floor(origin.z);
  const stepX = Math.sign(dir.x);
  const stepY = Math.sign(dir.y);
  const stepZ = Math.sign(dir.z);
  const tDeltaX = Math.abs(1 / dir.x);
  const tDeltaY = Math.abs(1 / dir.y);
  const tDeltaZ = Math.abs(1 / dir.z);
  let tMaxX = (stepX > 0 ? x + 1 - origin.x : origin.x - x) * tDeltaX;
  let tMaxY = (stepY > 0 ? y + 1 - origin.y : origin.y - y) * tDeltaY;
  let tMaxZ = (stepZ > 0 ? z + 1 - origin.z : origin.z - z) * tDeltaZ;
  let t = 0;
  while (t < REACH) {
    const id = world.get(x, y, z);
    if (!isPassable(id)) return { x, y, z, id };
    if (tMaxX < tMaxY && tMaxX < tMaxZ) {
      x += stepX;
      t = tMaxX;
      tMaxX += tDeltaX;
    } else if (tMaxY < tMaxZ) {
      y += stepY;
      t = tMaxY;
      tMaxY += tDeltaY;
    } else {
      z += stepZ;
      t = tMaxZ;
      tMaxZ += tDeltaZ;
    }
  }
  return null;
}

function targetAt(x: number, y: number, z: number): Target | null {
  const j = LAYOUT.jukebox;
  if (x === j.x && y === j.y && z === j.z) return { kind: "jukebox" };
  const index = LAYOUT.shelves.findIndex((s) => s.x === x && s.y === y && s.z === z);
  return index >= 0 ? { kind: "shelf", index } : null;
}

/** The Minecraft world inside the panel. */
export function WorldView({ active, playing, artworkUrl, shelves, onHover, onClick }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const refreshGeometryRef = useRef<(immediate?: boolean) => Promise<void>>(async () => {});
  const props = useRef({ active, playing, shelves, artworkUrl, onHover, onClick });
  props.current = { active, playing, shelves, artworkUrl, onHover, onClick };

  // Build the world once.
  useEffect(() => {
    const canvas = canvasRef.current!;
    let disposed = false;
    let raf = 0;
    let last = performance.now();
    let observer: ResizeObserver | null = null;

    // Where the panel is on screen, and where the mouse is, decide the angle you see the world at.
    let geometry: PanelGeometry | null = null;
    let rect = canvas.getBoundingClientRect();
    const head = new HeadMotion();
    let polling = false;
    let lastPoll = 0;
    let snap = true;

    const refreshGeometry = async (immediate = false) => {
      const g = await invoke<PanelGeometry | null>("panel_geometry").catch(() => null);
      if (!g) return;
      geometry = g;
      rect = canvas.getBoundingClientRect();
      if (immediate) snap = true;
    };
    refreshGeometryRef.current = refreshGeometry;

    /** The mouse anywhere on screen, relative to this window (one request at a time, ~30 Hz). */
    const pollCursor = (now: number) => {
      if (polling || now - lastPoll < 33) return;
      polling = true;
      lastPoll = now;
      void invoke<[number, number] | null>("cursor_in_panel")
        .then((c) => c && head.setCursor(c[0], c[1], performance.now()))
        .catch(() => {})
        .finally(() => (polling = false));
    };

    createEngine(canvas)
      .then((engine) => {
        if (disposed) return;
        engineRef.current = engine;
        engine.setShelves(props.current.shelves);
        engine.setArtwork(props.current.artworkUrl);
        observer = new ResizeObserver(() => {
          engine.resize(canvas.clientWidth, canvas.clientHeight);
          void refreshGeometry();
        });
        observer.observe(canvas);
        engine.resize(canvas.clientWidth, canvas.clientHeight);
        void refreshGeometry(true);
        let dpr = window.devicePixelRatio;
        const loop = (now: number) => {
          raf = requestAnimationFrame(loop);
          const dt = Math.min(0.1, (now - last) / 1000);
          last = now;
          if (!props.current.active) return;
          // Moved to a display with different scaling (its size in points didn't change).
          if (window.devicePixelRatio !== dpr) {
            dpr = window.devicePixelRatio;
            engine.resize(canvas.clientWidth, canvas.clientHeight);
          }
          pollCursor(now);
          if (geometry) {
            const s = slantFor(geometry, rect, head.update(geometry, rect, dt, now));
            engine.hole.setTarget(s.x, s.y, snap);
            snap = false;
          }
          engine.step(dt, props.current.playing);
        };
        raf = requestAnimationFrame(loop);
      })
      .catch((e) => console.error("[world] failed to start", e));

    const win = getCurrentWindow();
    const unMoved = win.onMoved(() => void refreshGeometry());
    const unResized = win.onResized(() => void refreshGeometry());

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      observer?.disconnect();
      void unMoved.then((f) => f());
      void unResized.then((f) => f());
      // Switching to the standard player (or leaving full screen for it) unmounts
      // the world: give its GPU memory back right away.
      engineRef.current?.renderer.dispose();
      engineRef.current?.renderer.forceContextLoss();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => engineRef.current?.setShelves(shelves), [shelves]);
  useEffect(() => engineRef.current?.setArtwork(artworkUrl), [artworkUrl]);
  // The panel may have moved (or gone full screen) while it was hidden.
  useEffect(() => {
    if (active) void refreshGeometryRef.current(true);
  }, [active]);

  const pick = (e: React.PointerEvent | React.MouseEvent): Target | null => {
    const engine = engineRef.current;
    const canvas = canvasRef.current;
    if (!engine || !canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    );
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, engine.camera);
    const hit = pickBlock(engine.world, ray.ray.origin, ray.ray.direction);
    const target = hit ? targetAt(hit.x, hit.y, hit.z) : null;
    engine.outline.visible = !!target && !!hit;
    if (hit && target) engine.outline.position.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
    return target;
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const target = pick(e);
    const rect = canvasRef.current!.getBoundingClientRect();
    props.current.onHover(target ? { target, x: e.clientX - rect.left, y: e.clientY - rect.top } : null);
    canvasRef.current!.style.cursor = target ? "pointer" : "default";
  };

  return (
    <canvas
      ref={canvasRef}
      className="world-canvas"
      onPointerMove={onPointerMove}
      onPointerLeave={() => {
        if (engineRef.current) engineRef.current.outline.visible = false;
        props.current.onHover(null);
      }}
      onClick={(e) => {
        const target = pick(e);
        if (target) props.current.onClick(target);
      }}
    />
  );
}
