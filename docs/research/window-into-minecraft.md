# A window into Minecraft: research notes

Goal: when the oak button opens the panel (a borderless, transparent window of about 480x400 pt), it should look like a hole cut through the monitor into a Minecraft world. The world is a house or deck on a cliff over the ocean, with the jukebox inside, and it should look like Minecraft 1:1.

Status: research only. Nothing here has been implemented. Numbers marked **(src)** come from the decompiled Java Edition client. I recalled them from memory of the 1.18 to 1.21 sources and could not re-verify them online, so check them against a decompiled jar before treating them as exact. Numbers marked **(measured)** were computed from the textures in `assets/minecraft/textures`.

---

## 1. Recommendation summary

The core problem: a physically exact "hole" this small mostly looks like a keyhole. On a MacBook Pro 14" at the default scaling, 1 pt is about 0.2 mm, so the panel is about 96 x 80 mm. Seen from 55 cm, that window spans about **10° x 8°**. Minecraft's default view is **70° vertical**. A 1:1 physical hole shows a sliver of the world through a long lens. This matches the "room feels cramped" feedback.

So the plan is a hole that is consistent in its geometry but **angularly exaggerated**. It uses a real off-axis projection driven by the panel's real position on the screen, plus a "virtual eye distance" factor `k` that widens the field of view without losing the off-axis behaviour. Setting `k = 1` gives the physically exact result.

| # | Build | Why | Effort |
|---|---|---|---|
| 1 | **Make it look like Minecraft (Section B).** Use unlit `MeshBasicMaterial` with vertex colours = face shade x AO x lightmap. Treat colours and textures as raw sRGB with no colour management. Use nearest filtering, a fog-blended sky disc, the exact fog and sky colours, 4-block-thick clouds made of 12x12 cells, and water as `water_still` x `#3F76E4` at alpha 0.706 with 32 frames at 10 fps. | Most of "1:1" comes from these numbers. The sRGB detail alone decides whether it looks like Minecraft or like a generic voxel demo. | 1.5–2 days |
| 2 | **Hole cues that need no tracking.** Use square corners and no drop shadow. Render the hole's inner walls (a 1-block-thick wall reveal), stack the scene in depth (sill at the glass, jukebox 2–4 blocks back, ocean horizon at 150+ blocks), and keep UI chrome out of the hole by making controls part of the world. | Without these the panel reads as "a picture on a card". Cheap, and it compounds with everything else. | 0.5–1 day |
| 3 | **Off-axis projection from the panel's real screen position.** A Rust command returns the window rect plus the display size in mm (`CGDisplayScreenSize`). The eye defaults to 55 cm in front of the display centre. Build a Kooima / `frameCorners` frustum with the `k` widening. Re-run it on move. | Dragging the button now pans the view like a real hole, and with `k < 1` it also gives motion parallax between near and far layers during the drag. No camera needed. | 1 day |
| 4 | **Eye fallbacks without a camera.** Use the cursor position, clamped and smoothed, as a stand-in for small head moves, plus a very slow idle sway of about 1 cm. | Gives continuous parallax so the depth reads even when nothing is being dragged. | 0.5 day |
| 5 | **Opt-in webcam head tracking.** MediaPipe Face Landmarker in the webview, iris/IPD-based eye position, One Euro filter, about 50 ms prediction. Runs only while the panel is open. Needs `NSCameraUsageDescription`. | The real "Johnny Lee" effect. The strongest cue, and the most fragile (permissions, latency, needs calibration). | 2–3 days incl. calibration UI |

Do steps 1–2 now with the scene work, step 3 next, and treat step 5 as an experiment behind a toggle.

---

## 2. Section A: the "hole through the monitor" illusion

### A.1 Off-axis (asymmetric-frustum) projection

**Source:** Robert Kooima, *Generalized Perspective Projection* (2008), https://csc.lsu.edu/~kooima/articles/genperspective/index.html (PDF: https://csc.lsu.edu/~kooima/pdfs/gen-perspective.pdf).

Given the screen rectangle's corners `pa` (lower-left), `pb` (lower-right) and `pc` (upper-left), and an eye position `pe`, all in one physical frame:

```
vr = normalize(pb - pa)   vu = normalize(pc - pa)   vn = normalize(cross(vr, vu))
va = pa - pe   vb = pb - pe   vc = pc - pe
d  = -dot(va, vn)                     // eye to screen-plane distance
l = dot(vr, va) * n / d   r = dot(vr, vb) * n / d
b = dot(vu, va) * n / d   t = dot(vu, vc) * n / d
P = frustum(l, r, b, t, n, f);  then rotate into screen basis and translate by -pe
```

three.js ships this as `frameCorners` in `three/addons/utils/CameraUtils.js`. It is in this repo's `node_modules/three/examples/jsm/utils/CameraUtils.js` (r181, MIT). Docs: https://threejs.org/docs/pages/module-CameraUtils.html. The live example is `webgl_portal`: https://threejs.org/examples/#webgl_portal. It sets `projectionMatrix` and `projectionMatrixInverse` directly, so **never call `camera.updateProjectionMatrix()` afterwards**. Frustum culling is fine because the renderer culls with `camera.projectionMatrix`.

For this app the screen plane is the display itself, so the camera can stay axis-aligned. Put the "screen frame" at the display centre with `+x` right, `+y` up and `+z` toward the viewer. Then `vr, vu, vn` are just the axes, and the whole projection reduces to `makePerspective` with asymmetric bounds (sketch below).

#### What "the panel's on-screen position as the viewpoint input" does

- **Fixed eye (`k = 1`):** with the eye fixed at, say, 55 cm in front of the display centre, a world point always lands on the same screen pixel wherever the panel is. The panel becomes a **stencil over one fixed image**. Dragging it reveals other parts of the world, which is exactly "a hole fixed in the screen". There is no parallax from dragging, because the eye isn't moving, and the field of view is about 10° (a keyhole). Equivalent and simpler: a symmetric full-display camera plus `camera.setViewOffset(dispW, dispH, x, y, w, h)` (https://threejs.org/docs/#api/en/cameras/PerspectiveCamera.setViewOffset).
- **Widened (`k < 1`, recommended):** move the virtual eye toward the panel centre `c` along the real eye ray: `eyeV = c + k (eyeReal - c)`. This keeps the **direction** from the hole to the eye physically correct, so a panel high on the screen still looks slightly upward into the room. The hole's **angular size**, though, grows by about `1/k`. Pick `k` from a target vertical FOV: `k = (holeH/2) / (tan(vfov/2) * eyeReal.z)`. For an 80 mm hole at 55 cm with vfov 50°, `k ≈ 0.156`. Side effect: dragging the panel now moves the virtual eye, so near layers slide against far ones (motion parallax). That is a strong depth cue, and it comes free.
- Expose `k` as a slider: "Exact window" (`k = 1`) to "Minecraft view" (70° vertical). Default to about 45–55° vertical. Minecraft's 70° on a 10 cm hole looks fish-eyed.

#### Physical screen size and position on macOS

- Tauri positions on macOS are `PhysicalPosition` = points x the window's backing scale factor. Divide by `scale_factor()` to get **points** (top-left origin, global across displays). Points are what matters. In scaled modes ("More Space"), physical pixels are not panel pixels, so never convert pixels to mm directly.
- `CGGetDisplaysWithPoint(pt)` finds the display under the panel. `CGDisplayBounds(id)` gives its rect in global points (same top-left origin as Tauri's logical coordinates). `CGDisplayScreenSize(id)` gives its size in **millimetres** from EDID. So `mmPerPoint = mm.width / bounds.width`. https://developer.apple.com/documentation/coregraphics/1456599-cgdisplayscreensize
  - If EDID is missing, Apple says the size is *estimated* at 72 dpi (2.835 px/mm). Some external monitors also report garbage. Sanity-check: if `mmPerPoint` falls outside 0.12–0.45, fall back to 0.22 mm/pt, and allow a manual "screen diagonal" override.
  - Typical values: MBP 14" default ≈ 302 mm / 1512 pt ≈ 0.20 mm/pt. 27" 4K at "looks like 2560" ≈ 0.233 mm/pt.
- All of these are plain C CoreGraphics calls, so no Objective-C is needed. The project already depends on `objc2-app-kit` if NSScreen is preferred.

Rust sketch (untested; `src-tauri/src/display.rs`, registered as a command):

```rust
use serde::Serialize;

#[repr(C)] #[derive(Clone, Copy)] struct CGPoint { x: f64, y: f64 }
#[repr(C)] #[derive(Clone, Copy)] struct CGSize  { width: f64, height: f64 }
#[repr(C)] #[derive(Clone, Copy)] struct CGRect  { origin: CGPoint, size: CGSize }

#[link(name = "CoreGraphics", kind = "framework")]
unsafe extern "C" {
    fn CGGetDisplaysWithPoint(p: CGPoint, max: u32, out: *mut u32, count: *mut u32) -> i32;
    fn CGDisplayBounds(id: u32) -> CGRect;      // global points, top-left origin
    fn CGDisplayScreenSize(id: u32) -> CGSize;  // millimetres (EDID)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PanelGeometry {
    win_x: f64, win_y: f64, win_w: f64, win_h: f64, // points, relative to its display's top-left
    disp_w: f64, disp_h: f64,                       // points
    mm_w: f64, mm_h: f64,                           // millimetres
}

#[tauri::command]
pub fn panel_geometry(window: tauri::WebviewWindow) -> Option<PanelGeometry> {
    let scale = window.scale_factor().ok()?;
    let pos = window.outer_position().ok()?.to_logical::<f64>(scale);
    let size = window.inner_size().ok()?.to_logical::<f64>(scale);
    let centre = CGPoint { x: pos.x + size.width / 2.0, y: pos.y + size.height / 2.0 };
    let (mut id, mut n) = (0u32, 0u32);
    if unsafe { CGGetDisplaysWithPoint(centre, 1, &mut id, &mut n) } != 0 || n == 0 { return None; }
    let b = unsafe { CGDisplayBounds(id) };
    let mut mm = unsafe { CGDisplayScreenSize(id) };
    let mpp = mm.width / b.size.width;
    if !(0.12..=0.45).contains(&mpp) { mm = CGSize { width: b.size.width * 0.22, height: b.size.height * 0.22 }; }
    Some(PanelGeometry {
        win_x: pos.x - b.origin.x, win_y: pos.y - b.origin.y, win_w: size.width, win_h: size.height,
        disp_w: b.size.width, disp_h: b.size.height, mm_w: mm.width, mm_h: mm.height,
    })
}
```

Emit it again from the existing `WindowEvent::Moved` handler in `lib.rs`, which already calls `position_panel`, or have the panel call it whenever the panel opens. Use the **canvas's** DOM rect inside the window (window rect + `canvas.getBoundingClientRect()` offsets), not the whole 480x400 window, so any transparent margin is excluded.

TypeScript sketch (three r181; the world unit is **one block**):

```ts
import * as THREE from 'three';

type Geo = { winX: number; winY: number; winW: number; winH: number;
             dispW: number; dispH: number; mmW: number; mmH: number };

const BLOCK_M = 0.03;           // 1 block = 3 cm of "screen-world" (tunable "dollhouse" scale)
const DEFAULT_EYE_M = new THREE.Vector3(0, 0.02, 0.55); // centred, 55 cm away, a little above centre

/** Hole rect in metres, screen frame: origin = display centre, +x right, +y up, z = 0 on the glass. */
function holeRect(g: Geo, canvas: DOMRect) {
  const mx = g.mmW / g.dispW / 1000, my = g.mmH / g.dispH / 1000;
  const left = (g.winX + canvas.left - g.dispW / 2) * mx;
  const top  = (g.dispH / 2 - (g.winY + canvas.top)) * my;
  return { left, right: left + canvas.width * mx, top, bottom: top - canvas.height * my };
}

/** Off-axis camera. eyeReal is in metres in the screen frame. vfovDeg is the target "widened" FOV. */
export function updateHoleCamera(cam: THREE.PerspectiveCamera, g: Geo, canvas: DOMRect,
                                 eyeReal = DEFAULT_EYE_M, vfovDeg = 50) {
  const r = holeRect(g, canvas);
  const c = new THREE.Vector3((r.left + r.right) / 2, (r.top + r.bottom) / 2, 0);
  const halfH = (r.top - r.bottom) / 2;
  const k = Math.min(1, halfH / (Math.tan(THREE.MathUtils.degToRad(vfovDeg) / 2) * eyeReal.z));
  const eye = c.clone().lerp(eyeReal, k);                 // eyeV = c + k (eyeReal - c)

  // metres -> blocks
  const s = 1 / BLOCK_M;
  const L = r.left * s, R = r.right * s, T = r.top * s, B = r.bottom * s;
  const ex = eye.x * s, ey = eye.y * s, ez = eye.z * s;   // ez = distance to the glass (blocks)

  const near = ez * 0.98;      // near plane just in front of the glass: nothing pokes out of the hole
  const far = 512;             // blocks; fog hides the end (see B)
  const f = near / ez;
  cam.position.set(ex, ey, ez);
  cam.quaternion.identity();   // screen-aligned, looking down -z into the world
  cam.near = near; cam.far = far;
  cam.projectionMatrix.makePerspective((L - ex) * f, (R - ex) * f, (T - ey) * f, (B - ey) * f, near, far);
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  cam.updateMatrixWorld();
}
```

The Minecraft scene then lives at `z < 0`, built so that its "fourth wall" sits at `z = 0` and covers the whole display area the panel can reach. At 3 cm per block a 30x20 cm display is about 10x7 blocks, so the room's open wall should be about 12x8 blocks. Two anchoring modes are worth offering:

- **Screen-anchored (true hole):** the world is fixed to the display. Put the jukebox behind the panel's default drop-down spot (top centre, under the button). Dragging elsewhere reveals the rest of the room, the deck and the view.
- **Panel-anchored (portable portal):** offset the world by the panel centre so the jukebox is always framed. Off-axis skew and parallax still work. This is the safer default while the room is small.

**Scene height tip:** set the floor so that the eye's virtual height above it is about **1.62 blocks**, Minecraft's standing eye height. Then the horizon sits at eye level and the room feels "stood in" rather than "looked down on".

**Move events:** whether Tauri/tao emits `Moved` continuously during a macOS drag or only at mouse-up needs testing. The panel already follows the button on `Moved`. If updates are coarse, poll `getCurrentWindow().outerPosition()` on `requestAnimationFrame` while a drag is in progress (one IPC per frame is cheap) and smooth it.

### A.2 Head-coupled perspective with the webcam

- **Origin:** Johnny Chung Lee, "Head Tracking for Desktop VR Displays using the Wii Remote" (2007), http://johnnylee.net/projects/wii/ (video: https://www.youtube.com/watch?v=Jd3-eiid-Uw). **Research basis:** Ware, Arthur & Booth, *Fish Tank Virtual Reality* (CHI '93), https://dl.acm.org/doi/10.1145/169059.169066. They found head-coupled perspective contributed more to perceived 3D than stereo did.
- **Honest caveat:** Lee's demo is filmed through *one* camera lens. With two eyes, binocular disparity and focus both tell you the image is flat at about 55 cm, so the effect is weaker in person than on video. It works best for small, fast head moves and with near and far layers both on screen.

**Tracking in the webview:** MediaPipe Face Landmarker (`@mediapipe/tasks-vision`, Apache-2.0). Docs: https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker/web_js.
- Use `runningMode: 'VIDEO'`, `delegate: 'GPU'`, `numFaces: 1`, with blendshapes and matrices off. Bundle the `wasm/` folder and `face_landmarker.task` (a few MB) locally rather than using a CDN, so it works offline.
- Landmarks 468 and 473 are the iris centres; 469–472 and 474–477 are the iris rims.
- **Distance:** MediaPipe Iris uses the near-constant human iris diameter of about 11.7 mm. Google reports <10% depth error, and 4.3% mean on Pixel 2 (https://research.google/blog/mediapipe-iris-real-time-iris-tracking-depth-estimation/). At 640x480 an iris is only about 10 px wide at 55 cm, so ±1 px means about ±10% depth jitter. **IPD** (iris centre to iris centre) is more stable: about 52 px. Use `Z = f_px * IPD_mm / ipd_px` with IPD around 63 mm, after a one-time calibration where the user sits at a known distance or types their IPD.
- **Lateral:** `X = (u - W/2) * Z / f_px` and `Y = -(v - H/2) * Z / f_px`. **Negate X**, because the raw front camera image is mirrored relative to the user. Then add the camera's offset from the display centre: on MacBooks the camera is horizontally centred, just above the top of the active area, so `y_cam ≈ +dispH_mm/2 + ~5 mm`. For external displays, let the user choose "camera above this display".
- `f_px = (W/2) / tan(hfov/2)`. The FaceTime camera HFOV isn't published reliably, so calibrate. Getting Z wrong mostly scales the parallax; X and Y matter more for the illusion.

**Smoothing and latency:**
- **One Euro filter** (Casiez, Roussel & Vogel, CHI 2012), https://gery.casiez.net/1euro/ (reference implementations are BSD-3-Clause). It cuts jitter when still and lag when moving. Start values for metres at 30 Hz: `minCutoff ≈ 1.0 Hz`, `beta ≈ 0.5–2` (tune), `dCutoff = 1.0`.
- End-to-end latency is estimated at about 60–100 ms: 30 fps capture (about 33 ms) + inference + one vsync. These are estimates, not benchmarks; Google publishes no web latency numbers. Extrapolate with the filter's velocity by about 40–60 ms to hide some of it. Drive detection from `video.requestVideoFrameCallback` and render from `requestAnimationFrame`.
- **CPU/GPU:** expected to be modest on Apple Silicon with the GPU delegate, but measure it. Only run while the panel is visible, and call `track.stop()` on close so the green camera light turns off.

**Tauri 2 on macOS (verified against wry 0.58.2 in `~/.cargo/registry`):**
- wry implements `webView:requestMediaCapturePermissionForOrigin:...` (`wry/src/wkwebview/class/wry_web_view_ui_delegate.rs`). With no custom permission handler it returns **Grant**, so there is no second WebKit-level prompt. Only the macOS (TCC) camera prompt appears. An older double-prompt bug affected macOS 14.0–14.1: https://github.com/tauri-apps/wry/issues/1195.
- Add `NSCameraUsageDescription` to `src-tauri/Info.plist`, next to the existing `NSAppleEventsUsageDescription`. Tauri merges that file into the bundle. Without the key, the process is killed on camera access.
- For signed or notarized builds with the hardened runtime, add the entitlement `com.apple.security.device.camera` (https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.security.device.camera) via `bundle.macOS.entitlements`.
- **Dev gotcha:** in `tauri dev` the binary is launched from your terminal, and macOS may attribute the camera permission to the terminal app (Terminal, iTerm or VS Code) rather than to "Minecraft Jukebox". Test permissions in a built `.app`.
- `getUserMedia` needs a secure context. `http://localhost:1420` (dev) qualifies. The production `tauri://localhost` scheme should too, but verify in a release build.

**Privacy and opt-in:** off by default. Use a clear toggle ("Head tracking: uses your camera, processed on-device, never stored"), turn it on only while the panel is open, and never send frames anywhere.

**Fallback chain:** webcam, then **cursor** (Tauri `cursorPosition()` from `@tauri-apps/api/window`, global, polled; map the offset from the hole centre to ±3 cm of eye motion, clamped and smoothed), then **window position only** plus **idle sway** (eye x ± 1 cm with a 10–20 s period, like iOS's parallax wallpaper).

### A.3 Other depth cues: "hole" versus "picture"

**Sells a hole:**
1. **Occlusion by the frame and visible inner walls.** Model the fourth wall of the room as a real wall at `z = 0` to `z = -1 block`, with the hole cut where the panel is: four quads, rebuilt when the rect changes. Use world-aligned UVs (e.g. oak planks or stripped oak log) so the cut looks like it goes through the same wall wherever the panel goes. Off-axis projection then automatically shows the far-side inner wall (panel right of centre shows the right inner wall), and the sides change as the panel moves. This is the single most convincing cue after head tracking.
2. **Contact shading at the cut.** Vanilla AO already darkens where the reveal meets the wall, at values 0.8, 0.6 and 0.4 (Section B). Avoid a CSS `box-shadow: inset`; a Minecraft-style AO gradient on the reveal faces looks native.
3. **Depth layering for parallax.** Put something almost at the glass (window sill, flower pot, lantern, trapdoor frame at 0–1 block depth). Put the jukebox and interior at 2–5 blocks, the deck rail and trees at 6–15, and the ocean and fog horizon at 150+. Parallax is proportional to depth differences, so a scene with everything at one depth looks like a painting.
4. **Atmospheric perspective:** use Minecraft's own fog (B.3). Far terrain fades to `#B6D1FF`-ish, the sky to near `#78A7FF`.
5. **Lighting continuity:** light comes from the sky outside and falls off indoors by sky-light level (B.2). Optionally tie in-game time of day to the real clock (keep the noon numbers by day).

**Breaks the illusion (avoid):**
- Rounded corners, drop shadows or outer glows. These say "floating card". The window already has `shadow: false`; keep the canvas square and opaque (`alpha: false`).
- HUD or chrome inside the hole: track title bars, buttons over the scene, scroll bars. Make controls diegetic instead: click the jukebox to play or pause, show the track on a sign or in an item frame, emit note particles while playing, and put hover controls on the button rather than in the hole.
- A camera that moves on its own (cinematic pans). A hole doesn't move; only the eye does.
- Anti-aliased blur, soft UI fonts, or non-Minecraft lighting (shadows, specular, bloom).
- A frame rate that hitches during drags.

### A.4 Existing projects to borrow from

| Project | What | Licence |
|---|---|---|
| three.js `CameraUtils.frameCorners` + `webgl_portal` example | Kooima projection in three.js | MIT |
| MindDock off-axis-demo, https://cnb.cool/MindDockAI/off-axis-demo | three.js + MediaPipe FaceMesh, `makePerspective` per frame, lerp smoothing, hard-coded 30x20 cm screen | README says MIT; repo sidebar says "Other", so check |
| True3DLabs WindowMode, https://github.com/True3DLabs/WindowMode | MediaPipe Face Landmarker in a worker, eye size + webcam FOV for distance, off-axis matrix (voxel scenes, WebGPU) | MIT (per repo) |
| IvRogoz Portal, https://github.com/IvRogoz/Portal | Vite + TS + three.js + Face Landmarker "virtual window" | No licence found: read only, don't copy |
| headtrackr (auduno), https://github.com/auduno/headtrackr | 2012 classic webcam head tracking + three.js | MIT; tracking is outdated, ideas only |
| World Labs off-axis demo, https://www.worldlabs.ai/off-axis | MediaPipe + splats off-axis viewer | Product demo, reference only |
| three.js forum "Hello World and Portal Rendering", https://discourse.threejs.org/t/hello-world-and-portal-rendering/87465 | Kooima for WebGL portal cameras | Discussion |

---

## 3. Section B: rendering Minecraft "1:1" in three.js

### B.0 The single most important three.js setting

Minecraft does all of its colour maths (texture x tint x shade x AO x lightmap, and fog mixing) on **gamma-encoded sRGB values, with no linearisation**. three.js by default decodes sRGB textures to linear, multiplies, and re-encodes. That makes a 0.6 face shade look like about 0.8, so every side face looks too bright and the result looks "not Minecraft". For 1:1:

```ts
THREE.ColorManagement.enabled = false;                  // hex colours used as-is
renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // no output encoding
renderer.toneMapping = THREE.NoToneMapping;
tex.colorSpace = THREE.NoColorSpace;                    // raw texel values
tex.magFilter = THREE.NearestFilter;
tex.minFilter = THREE.NearestMipmapLinearFilter;        // vanilla mipmapping (see B.6)
tex.generateMipmaps = true;                             // per-block textures, NOT an atlas (avoids bleed)
// materials: MeshBasicMaterial({ map, vertexColors: true, fog: true }), no lights in the scene
```

Per-vertex colour = `biomeTint (if tinted face) x faceShade x AO x lightmap(skyLight, blockLight)`. All of this is precomputed on the CPU when building the mesh.

### B.1 Camera

| Quantity | Value | Source |
|---|---|---|
| Default FOV | **70**, *vertical* degrees (range 30–110) | https://minecraft.wiki/w/Options ("degrees of vertical vision") |
| three.js mapping | `PerspectiveCamera.fov` is also vertical, so 70 maps directly (off-axis mode overrides this, see A.1) | three.js docs |
| Sprint / fly FOV | about x1.15 while sprinting (FOV effects 100%) | Options page, **(src)** |
| Eye height | **1.62** blocks standing; 1.27 sneaking (1.14+) | https://minecraft.wiki/w/Player |
| Near plane | **0.05** blocks | **(src)** `GameRenderer` |
| Far plane | about `renderDistanceChunks x 16 x 4` | **(src)** `getDepthFar` |
| Default render distance | 8 (Fast), 16 (Fancy), 32 (Fabulous) chunks; use **12 chunks = 192 blocks** as a typical value | https://minecraft.wiki/w/Options |

### B.2 Shading, ambient occlusion and light

| Quantity | Value | Source |
|---|---|---|
| Face shade: top | **1.0** | https://minecraft.wiki/w/Light ("Up 100%, Down 50%, East/West 60%, South/North 80%") |
| Face shade: bottom | **0.5** | same |
| Face shade: north / south (±Z) | **0.8** | same |
| Face shade: east / west (±X) | **0.6** | same |
| Entities (dynamic) | `min(1, light*0.6 + 0.4)`: up 1.0, down 0.4, E/W ≈ 0.497, N/S ≈ 0.740 | same |
| AO occluder weight | a full-cube neighbour counts as **0.2**, anything else **1.0** (`getShadeBrightness`) | **(src)** |
| AO per vertex | `(side1 + side2 + corner + centre) / 4`. If side1 and side2 are both solid, the corner counts as solid. So vertex AO ∈ **{1.0, 0.8, 0.6, 0.4}** for 0–3 occluders | **(src)**; algorithm overview: https://0fps.net/2013/07/03/ambient-occlusion-for-minecraft-like-worlds/ |
| AO interpolation | bilinear across the quad; flip the quad diagonal when `ao0 + ao3 < ao1 + ao2` to avoid the anisotropy artefact (vanilla has the artefact; flipping is optional) | 0fps |
| Smooth light | the same four samples average the light levels too (unlit or solid samples are skipped) | **(src)** |
| Light level to brightness | `f = L/15; b = f / (4 - 3f)` (overworld ambient = 0) | **(src)** `LightTexture.getBrightness` |
| Brightness option | `b' = lerp(b, 1 - (1-b)^4, gamma)`, gamma: Moody = 0, **default = 0.5** (since 1.19-ish; wiki: "changed from Moody to 50"), Bright = 1; then `lerp(b', 0.75, 0.04)` | **(src)**; default: https://minecraft.wiki/w/Options; the 4%-of-75%-grey step is described in https://bugs-legacy.mojang.com/browse/MC-233461 |
| Noon sky factor | 1.0 (no darkening), lightmap is neutral white | **(src)** |

Lightmap table, sky light 0–15, no block light, noon (computed from the formulas above):

| L | 15 | 14 | 13 | 12 | 11 | 10 | 9 | 8 | 7 | 6 | 5 | 0 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Moody | .99 | .78 | .62 | .51 | .42 | .35 | .29 | .24 | .20 | .17 | .14 | .03 |
| **Default (0.5)** | **.99** | **.88** | **.80** | **.72** | **.65** | **.58** | **.51** | **.44** | **.38** | **.32** | **.26** | **.03** |
| Bright | .99 | .99 | .97 | .93 | .87 | .80 | .72 | .64 | .56 | .47 | .39 | .03 |

(For a sanity check against observation, the wiki says Moody full daylight is about 98%.) Sky light is 15 under open sky. It does not drop going straight down, and drops by 1 per block sideways under a roof. So a room with an open side is mostly at 14–12: noticeably dimmer than the deck. This contrast helps the "looking from inside out" feel. Block light (lantern = 15) adds a warm tint: block-light rgb ≈ `(f, f*((f*0.6+0.4)*0.6+0.4), f*(f*f*0.6+0.4))` per **(src)**, with a little flicker.

### B.3 Sky, fog, horizon (plains or ocean, noon)

| Quantity | Value | Source |
|---|---|---|
| Sky colour, plains / beach | **#78A7FF** (biome temperature 0.8) | https://minecraft.wiki/w/Sky (table) |
| Sky colour, ocean | **#7BA4FF** (temperature 0.5) | same |
| Biome base fog colour (overworld) | **#C0D8FF** | https://minecraft.wiki/w/Fog |
| Noon brightness factor | `clamp(cos(angle·2π)·2 + 0.5, 0, 1)` = 1.0 at noon, so the colours above are exact at noon | **(src)** |
| Fog colour vs render distance | `fog += (sky - fog) * (1 - (0.25 + 0.75·rd/32)^0.25)`, rd in chunks; at rd = 32 fog is unaffected (matches the wiki) | **(src)** `FogRenderer.setupColor`; wiki confirms the rd = 32 behaviour |
| Rendered fog, plains | **#B6D1FF** at 12 chunks; **#B3CFFF** at 8 chunks | computed |
| Terrain fog | linear, `start = rd - clamp(rd/10, 4, 64)`, `end = rd` (rd in blocks). At 192: **172.8 to 192**. The wiki says "begins at 92%", so newer versions may differ slightly | **(src)**; https://minecraft.wiki/w/Fog |
| Fog shape | **cylindrical** since 1.18.1: `dist = max(length(xz), abs(y))` | https://minecraft.wiki/w/Fog (history) |
| Sky "disc" | flat plane **16 blocks above the eye**, radius about 512, coloured with the sky colour and fogged with **sky fog start 0, end = rd** (spherical). Result: the zenith is ~92% sky colour, 30° elevation ~83%, 15° ~68%, and the horizon is pure fog colour | **(src)** |
| Below horizon / void | dark lower disc only when the camera is below horizon height (Y ≈ 63). On a cliff above the sea it isn't visible; the ocean runs into fog colour | **(src)**; https://minecraft.wiki/w/Sky |
| three.js | `scene.fog = new THREE.Fog(0xB6D1FF, 172.8, 192)` is close (it uses planar view depth, not cylindrical; patch `fog_vertex` via `onBeforeCompile` for exactness). Draw the sky as a full-screen shader: for a ray with `dir.y > 0`, `t = 16/dir.y`, `col = mix(sky, fog, clamp(t/192, 0, 1))`; otherwise `fog` | |

Scale note: the ocean needs to reach about 200 blocks for the horizon to sit in fog like vanilla. A single large water plane is fine.

### B.4 Clouds

| Quantity | Value | Source |
|---|---|---|
| Height | **Y = 192.33**, **4 blocks** thick (Java 1.18+) | https://minecraft.wiki/w/Cloud |
| Texture | `textures/environment/clouds.png`, **256x256** (measured), 1 bit per cell (opaque = cloud) | measured, wiki |
| Cell size | **12x12 blocks per texel**, so the pattern repeats every 3072 blocks | **(src)** |
| Movement | always **westward (-X)**, about **0.03 blocks/tick = 0.6 blocks/s**; since 25w41a, tied to world time | wiki (direction); **(src)** (speed) |
| Fancy | translucent 3D prisms, white with face shading about top 1.0 / bottom 0.7 / sides 0.9 and 0.8, alpha about 0.8, faded by fog | wiki; shading and alpha **(src)** |
| Fast | flat, opaque 2D layer coloured like the Fancy top | wiki |
| Default | the wiki lists Fast as the current default; Fancy is the classic look and better for this view | https://minecraft.wiki/w/Options |
| Visibility | not rendered at render distance ≤ 3 chunks | wiki |

From a cliff deck at, say, Y ≈ 90 the clouds sit about 100 blocks overhead and are mostly visible looking up or toward the horizon. In a near-horizontal view through the hole they appear as a band at roughly 10–30° elevation. That is a nice depth layer.

### B.5 Sun, water, biome tints

| Quantity | Value | Source |
|---|---|---|
| Sun texture | `environment/sun.png`, **32x32** (measured), drawn additively | measured; **(src)** |
| Sun size | quad half-size **30** at distance **100**, so about **33° across including the glow**, with a smaller visible core. Moon half-size 20 | **(src)** (unverified online; modders note vanilla sun and moon are "several times larger than IRL") |
| Sun path | rises east, sets west, straight overhead at noon (tick 6000). A horizontal view through the hole won't show the noon sun; use about tick 9000–11000 if the sun should be in frame | wiki, **(src)** |
| Water texture | `block/water_still.png` is **16x512, 32 frames** (measured), palette with alpha **180/255 = 0.706** (measured), grey ~0.8–1.0 | measured |
| Water animation | **frametime 2 ticks**, so **10 fps, 3.2 s loop** (vanilla `.mcmeta`; no `.mcmeta` is bundled here, so hard-code it) | **(src)** |
| Water tint, plains and ocean | **#3F76E4** (default for unlisted biomes). Warm ocean #43D5EE, lukewarm #45ADF2, cold #3D57D6, frozen #3938C9 | https://minecraft.wiki/w/Water |
| Water surface height | source block surface at **8/9 ≈ 0.889** block (full only if water is above) | **(src)** |
| Grass tint, plains / beach | **#91BD59** | measured from `colormap/grass.png` at T = 0.8, D = 0.4 |
| Foliage tint, plains / beach | **#77AB2F** | measured from `colormap/foliage.png` |
| Grass / foliage, ocean | **#8EB971 / #71A74D** (T = 0.5, D = 0.5) | measured |
| Grass / foliage, forest | #79C05A / #59AE30 | measured |
| Colormap lookup | `t = clamp(T,0,1); d = clamp(D,0,1)·t; px = (int)((1-t)·255), py = (int)((1-d)·255)` | **(src)**; reproduces the known values above |
| Fixed foliage | birch #80A755, spruce #619961 (not biome-tinted in Java) | **(src)** |
| How tinting works | multiply the greyscale texel by the tint. `grass_block_top` is tinted. The grass side = `grass_block_side` (untinted) + `grass_block_side_overlay` tinted, drawn as a second, coplanar cutout quad (or composite them on the CPU into one texture per biome). Oak leaves, short grass and water are tinted. https://minecraft.wiki/w/Tint ("multiplying it with the given tint") | |

### B.6 Textures and "flat but shaded"

| Quantity | Value | Source |
|---|---|---|
| Block texture size | 16x16 px | assets |
| Magnification | nearest (`GL_NEAREST`), never linear | **(src)** |
| Mipmaps | levels 0–4 (default 4). Minification `NEAREST_MIPMAP_LINEAR`. Atlas tiles are power-of-two aligned so 4 levels don't bleed; in three.js use **per-block textures** or a `DataArrayTexture` instead of one atlas | **(src)**; options page lists 2/4 |
| Alpha cutout | `discard if a < 0.1` (cutout: glass, flowers); `a < 0.5` for cutout-mipped (leaves) | **(src)** core shaders `rendertype_cutout(_mipped).fsh` |
| Translucent | water, stained glass: sorted, depth-write off | |
| No | specular, normal maps, shadows, bloom, MSAA (vanilla has none; keep `antialias: false`, `setPixelRatio(devicePixelRatio)` for crisp Retina pixels) | |
| Animated textures in our set | water (32 frames), lantern (`lantern.png` is a strip) | assets |

"Flat but shaded" in practice: every face is a single texture with no lighting gradient except the AO corners and the per-direction constant. The look comes from that 1.0 / 0.8 / 0.6 / 0.5 face contrast in raw sRGB, plus hard pixel edges.

---

## 4. Risks and open questions

1. **Keyhole versus FOV.** Physical correctness (`k = 1`) gives about 10° through this panel. Most users will prefer `k` around 0.15–0.25. Decide the default by eye. Also consider making the panel bigger for the "world" mode; "room cramped" feedback suggests 560x420 or more.
2. **Accuracy of the decompiled constants.** The **(src)** values (AO weights, lightmap curve, fog-to-sky blend, cloud cell size and speed, sun size, cutout thresholds) are from memory of 1.18–1.21 sources and could not be re-checked online here. Verify them against a decompiled jar (e.g. Mojang mappings via https://mappings.dev) before calling it 1:1. Recent Java versions (2025–26 "26.x", the shader-based lightmap, Vibrant Visuals work) may change details.
3. **Move-event granularity during drags** on macOS (tao) is untested. Polling may be needed.
4. **Mixed-DPI multi-monitor setups.** Tauri's physical-to-logical conversion uses the window's current scale. Verify that CG global points and Tauri logical points line up when a 1x external monitor is attached.
5. **`CGDisplayScreenSize` can be wrong** for some external displays or EDID-less adapters. Keep the sanity clamp and a manual override.
6. **Head tracking.** Permission attribution in dev, latency of about 60–100 ms (perceptible), lighting and glasses robustness, the camera indicator light while the panel is open, and that binocular viewing weakens the effect. Keep it opt-in and experimental.
7. **Performance and battery.** An always-on-top WebGL panel shouldn't render at 60 fps forever. Render on change (eye moved, window moved) plus at the animation clock: water at 10 fps, clouds slowly. Stop entirely when hidden.
8. **Transparent-window edges.** Keep the canvas opaque and square. Any transparent margin in the 480x400 window must be subtracted from the hole rect (use the canvas rect, as in the sketch).
9. **Assets and licensing.** Minecraft textures are Mojang's. Fine for this private repo, but not redistributable if the app is ever shared.
