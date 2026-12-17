// Makes the panel behave like a hole cut through the monitor.
//
// The panel is a window in a wall, and the world sits behind it. Your eye is
// assumed to be centred in front of the display, so a panel off to the side is
// seen at an angle: you look *through* it sideways, up or down, exactly as you
// would through a real hole (an off-axis or "Kooima" projection). Dragging the
// panel across the screen swings the view and slides near things against far
// ones. The hole's edges have depth, so its inner walls show at an angle too.
//
// The mouse stands in for your head: point somewhere and the eye leans the
// other way, so you peek toward the pointer. Leave the mouse alone and the eye
// drifts slowly, like someone breathing, so the scene never looks like a photo.

import * as THREE from "three";
import { LAYOUT } from "./world";

/** The panel's place on its display, from the `panel_geometry` command (points and millimetres). */
export type PanelGeometry = {
  winX: number;
  winY: number;
  winW: number;
  winH: number;
  dispW: number;
  dispH: number;
  mmW: number;
  mmH: number;
};

/** Where we assume your eye is, in mm from the display's centre: level with its upper middle, 60 cm away. */
const EYE_MM = { x: 0, y: 40, z: 600 };
/** How deep the hole's walls are, in blocks. */
const REVEAL_DEPTH = 0.35;
/** Light left where the hole's walls meet the glass (1 = none taken away). */
const LIP_AO = 0.4;
const MAX_SLANT = 0.6;
/** How quickly the view catches up with the eye (per second). */
const EASE = 6;

/** How far the eye leans for the pointer: up to LOOK_MM, LOOK_GAIN mm per mm of pointer offset near the centre. */
const LOOK_MM = 55;
const LOOK_GAIN = 0.35;
/** The idle drift (mm, seconds), and how long the mouse rests before it starts. */
const SWAY = { x: 18, y: 8, px: 19, py: 27 };
const SWAY_AFTER_MS = 2000;
/** How far (points) the pointer can stray outside the hole before the view lets go of it. */
const RELEASE_PT = 160;

type Rect = { left: number; top: number; width: number; height: number };

/**
 * Tangent of the angle from your eye to the centre of the hole, per axis. x > 0
 * means your eye is to the right of the hole (so you look leftward through it);
 * y > 0 means your eye is above it (you look down through it).
 */
export function slantFor(g: PanelGeometry, canvas: Rect, eyeShift = { x: 0, y: 0 }) {
  const mmX = g.mmW / g.dispW;
  const mmY = g.mmH / g.dispH;
  const cx = (g.winX + canvas.left + canvas.width / 2 - g.dispW / 2) * mmX;
  const cy = (g.dispH / 2 - (g.winY + canvas.top + canvas.height / 2)) * mmY;
  const clamp = (v: number) => Math.max(-MAX_SLANT, Math.min(MAX_SLANT, v));
  return {
    x: clamp((EYE_MM.x + eyeShift.x - cx) / EYE_MM.z),
    y: clamp((EYE_MM.y + eyeShift.y - cy) / EYE_MM.z),
  };
}

/**
 * Leans the eye for the pointer and adds the idle drift. Feed it the pointer
 * (window points, or null when unknown) every frame; it returns the eye shift
 * in mm for `slantFor`.
 */
export class HeadMotion {
  private cursor: { x: number; y: number } | null = null;
  private lastMove = -Infinity;
  private time = 0;
  private sway = 0;

  setCursor(x: number, y: number, now: number) {
    if (!this.cursor || Math.abs(x - this.cursor.x) + Math.abs(y - this.cursor.y) > 0.5) this.lastMove = now;
    this.cursor = { x, y };
  }

  update(g: PanelGeometry, canvas: Rect, dt: number, now: number) {
    this.time += dt;
    // A pointer that's off the hole (say, on another display) lets go of the
    // view, and the view drifts as if the mouse were resting.
    let hold = 0;
    if (this.cursor) {
      const dx = Math.max(canvas.left - this.cursor.x, 0, this.cursor.x - (canvas.left + canvas.width));
      const dy = Math.max(canvas.top - this.cursor.y, 0, this.cursor.y - (canvas.top + canvas.height));
      hold = 1 - THREE.MathUtils.smoothstep(Math.hypot(dx, dy), 0, RELEASE_PT);
    }
    const idle = hold < 0.5 || now - this.lastMove > SWAY_AFTER_MS;
    // Drift fades in gently and gets out of the way quickly once the mouse moves.
    this.sway += ((idle ? 1 : 0) - this.sway) * (1 - Math.exp(-dt * (idle ? 0.6 : 4)));

    let x = 0;
    let y = 0;
    if (this.cursor) {
      // Pointer offset from the hole's centre, in mm (right and up are positive).
      const ox = (this.cursor.x - (canvas.left + canvas.width / 2)) * (g.mmW / g.dispW);
      const oy = (canvas.top + canvas.height / 2 - this.cursor.y) * (g.mmH / g.dispH);
      // Lean away from the pointer, which turns the view toward it.
      x = -LOOK_MM * Math.tanh((ox * LOOK_GAIN) / LOOK_MM) * hold;
      y = -LOOK_MM * Math.tanh((oy * LOOK_GAIN) / LOOK_MM) * hold;
    }
    const t = this.time;
    x += this.sway * SWAY.x * Math.sin((2 * Math.PI * t) / SWAY.px);
    y += this.sway * SWAY.y * Math.sin((2 * Math.PI * t) / SWAY.py + 1.3);
    return { x, y };
  }
}

export class HoleView {
  /** The slant the view is easing toward, and where it is now. */
  readonly target = new THREE.Vector2();
  readonly slant = new THREE.Vector2();
  /** The far end of the hole on screen (u0, v0, u1, v1 in 0..1 UV): inside it is the world, outside is the frame. */
  readonly opening = new THREE.Vector4(0, 0, 1, 1);
  readonly frame: THREE.Mesh;
  private readonly rotation: THREE.Quaternion;
  private readonly centre: THREE.Vector3;
  private aspect = 16 / 9;
  private settled = false;

  constructor(frameMaterial: THREE.Material) {
    const e = LAYOUT.eye;
    this.rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(e.pitch, e.yaw, 0, "YXZ"));
    // The hole sits straight ahead of the resting eye.
    this.centre = new THREE.Vector3(e.x, e.y, e.z).add(
      new THREE.Vector3(0, 0, -LAYOUT.hole.distance).applyQuaternion(this.rotation),
    );
    this.frame = new THREE.Mesh(new THREE.BufferGeometry(), frameMaterial);
    this.frame.position.copy(this.centre);
    this.frame.quaternion.copy(this.rotation);
    this.frame.frustumCulled = false;
    this.buildFrame();
  }

  private halfSize() {
    const hh = LAYOUT.hole.distance * Math.tan(THREE.MathUtils.degToRad(LAYOUT.hole.vfov) / 2);
    return { hw: hh * this.aspect, hh };
  }

  setAspect(aspect: number) {
    if (Math.abs(aspect - this.aspect) < 1e-3) return;
    this.aspect = aspect;
    this.buildFrame();
  }

  setTarget(x: number, y: number, immediate = false) {
    this.target.set(x, y);
    if (immediate || !this.settled) {
      this.slant.copy(this.target);
      this.settled = true;
    }
  }

  /** The hole's four inner walls (a window reveal), in the hole's own frame. */
  private buildFrame() {
    const { hw, hh } = this.halfSize();
    const t = REVEAL_DEPTH;
    const pos: number[] = [];
    const nor: number[] = [];
    const uv: number[] = [];
    const light: number[] = [];
    const idx: number[] = [];
    const quad = (v: number[][], n: number[], uvs: number[][], ao: number[]) => {
      const base = pos.length / 3;
      v.forEach((p, i) => {
        pos.push(...p);
        nor.push(n[0] * 127, n[1] * 127, n[2] * 127);
        uv.push(...uvs[i]);
        light.push(ao[i] * 255, 0.8 * 255, 0, 0);
      });
      idx.push(base, base + 1, base + 2, base + 2, base + 3, base);
    };
    // Darker where the wall meets the glass, like the game's corner shading.
    const a = LIP_AO;
    const lip = [a, 1, 1, a];
    quad([[-hw, -hh, 0], [-hw, -hh, -t], [-hw, hh, -t], [-hw, hh, 0]], [1, 0, 0], [[0, 0], [t, 0], [t, 2 * hh], [0, 2 * hh]], lip);
    quad([[hw, -hh, -t], [hw, -hh, 0], [hw, hh, 0], [hw, hh, -t]], [-1, 0, 0], [[t, 0], [0, 0], [0, 2 * hh], [t, 2 * hh]], [1, a, a, 1]);
    quad([[-hw, -hh, 0], [hw, -hh, 0], [hw, -hh, -t], [-hw, -hh, -t]], [0, 1, 0], [[0, 0], [2 * hw, 0], [2 * hw, t], [0, t]], [a, a, 1, 1]);
    quad([[-hw, hh, -t], [hw, hh, -t], [hw, hh, 0], [-hw, hh, 0]], [0, -1, 0], [[0, t], [2 * hw, t], [2 * hw, 0], [0, 0]], [1, 1, a, a]);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.Int8BufferAttribute(nor, 3, true));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute("light", new THREE.Uint8BufferAttribute(light, 4, true));
    g.setIndex(idx);
    this.frame.geometry.dispose();
    this.frame.geometry = g;
  }

  /** Ease toward the target slant and point the camera through the hole. */
  update(camera: THREE.PerspectiveCamera, dt: number) {
    const k = 1 - Math.exp(-dt * EASE);
    this.slant.lerp(this.target, k);

    const D = LAYOUT.hole.distance;
    const { hw, hh } = this.halfSize();
    // Eye position relative to the hole centre, in the hole's frame.
    const ex = this.slant.x * D;
    const ey = this.slant.y * D;
    camera.position.set(ex, ey, D).applyQuaternion(this.rotation).add(this.centre);
    camera.quaternion.copy(this.rotation);
    camera.updateMatrixWorld();

    // Nothing pokes out in front of the glass: the near plane sits just in front of it.
    const near = D * 0.98;
    const f = near / D;
    camera.near = near;
    camera.projectionMatrix.makePerspective((-hw - ex) * f, (hw - ex) * f, (hh - ey) * f, (-hh - ey) * f, near, camera.far);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

    // The far end of the walls, projected onto the glass.
    const s = D / (D + REVEAL_DEPTH);
    const u = (x: number) => (ex + (x - ex) * s + hw) / (2 * hw);
    const v = (y: number) => (ey + (y - ey) * s + hh) / (2 * hh);
    this.opening.set(u(-hw), v(-hh), u(hw), v(hh));
  }
}
