// Turns the voxel world into triangle meshes.
//
// Each vertex carries what the lighting shader needs: a normal, Minecraft-style
// smooth ambient occlusion, the sky- and block-light levels around it, and how
// much it sways in the wind. Faces you can never see from the deck (pointing
// away from the eye, or outside the view) are skipped.

import { B, BLOCKS } from "./blocks";
import { BOUNDS, LAYOUT, World } from "./world";

export type MaterialKind = "opaque" | "cutout" | "double" | "water";

type Vec3 = [number, number, number];

/** Growable typed vertex buffers for one material. */
export class MeshBuffers {
  count = 0;
  pos = new Float32Array(3 * 1024);
  uv = new Float32Array(2 * 1024);
  normal = new Int8Array(3 * 1024);
  /** AO, sky light, block light, wind sway (all 0–255). */
  light = new Uint8Array(4 * 1024);
  idx: number[] = [];

  private grow() {
    const cap = (this.pos.length / 3) * 2;
    const g = <T extends Float32Array | Int8Array | Uint8Array>(a: T, n: number): T => {
      const b = new (a.constructor as { new (n: number): T })(cap * n);
      b.set(a);
      return b;
    };
    this.pos = g(this.pos, 3);
    this.uv = g(this.uv, 2);
    this.normal = g(this.normal, 3);
    this.light = g(this.light, 4);
  }

  vertex(p: Vec3, uv: [number, number], n: Vec3, ao: number, sky: number, block: number, wave: number) {
    if (this.count * 3 >= this.pos.length) this.grow();
    const i = this.count++;
    this.pos[i * 3] = p[0];
    this.pos[i * 3 + 1] = p[1];
    this.pos[i * 3 + 2] = p[2];
    this.uv[i * 2] = uv[0];
    this.uv[i * 2 + 1] = uv[1];
    this.normal[i * 3] = n[0] * 127;
    this.normal[i * 3 + 1] = n[1] * 127;
    this.normal[i * 3 + 2] = n[2] * 127;
    this.light[i * 4] = ao * 255;
    this.light[i * 4 + 1] = sky * 255;
    this.light[i * 4 + 2] = block * 255;
    this.light[i * 4 + 3] = wave * 255;
  }
}

/** Keyed by `${texture}|${kind}`. */
export type MeshData = Map<string, MeshBuffers>;

type Dir = {
  n: Vec3;
  /** Corners BL, BR, TR, TL as seen from outside. */
  corners: Vec3[];
  /** UV for a point on the face, from its block-local coordinates. */
  uv: (p: Vec3) => [number, number];
  /** Which texture slot the face uses. */
  slot: "top" | "bottom" | "side";
  axis: "x" | "y" | "z";
};

export const DIRS: Dir[] = [
  { n: [1, 0, 0], slot: "side", axis: "x", corners: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], uv: (p) => [1 - p[2], p[1]] },
  { n: [-1, 0, 0], slot: "side", axis: "x", corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], uv: (p) => [p[2], p[1]] },
  { n: [0, 1, 0], slot: "top", axis: "y", corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], uv: (p) => [p[0], 1 - p[2]] },
  { n: [0, -1, 0], slot: "bottom", axis: "y", corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], uv: (p) => [p[0], p[2]] },
  { n: [0, 0, 1], slot: "side", axis: "z", corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], uv: (p) => [p[0], p[1]] },
  { n: [0, 0, -1], slot: "side", axis: "z", corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], uv: (p) => [1 - p[0], p[1]] },
];

const UP: Vec3 = [0, 1, 0];

// ---------- what the eye can see ----------

/** How far the eye can wander from its resting spot (off-axis view + head motion). */
const EYE_SLACK = 2.5;

/** Could a face with this normal, on this plane, ever face the eye? */
function facesEye(dirIndex: number, x: number, y: number, z: number): boolean {
  const e = LAYOUT.eye;
  switch (dirIndex) {
    case 0: return e.x + EYE_SLACK > x + 1;
    case 1: return e.x - EYE_SLACK < x;
    case 2: return e.y + EYE_SLACK > y + 1;
    case 3: return e.y - EYE_SLACK < y;
    case 4: return e.z + EYE_SLACK > z + 1;
    default: return e.z - EYE_SLACK < z;
  }
}

/** Is this column inside the (generous) wedge the view can swing across? */
export function columnInView(x: number, z: number): boolean {
  const e = LAYOUT.eye;
  const ahead = e.z - (z + 0.5);
  if (ahead < -6) return false;
  return Math.abs(x + 0.5 - e.x) < Math.max(0, ahead) * 2.75 + 14;
}

// ---------- light ----------

/**
 * Blocks that shade their neighbours' corners: solid ones, and leaves (the game
 * gives leaves full shade too, which is why the gaps in a canopy look dark
 * instead of the whole tree reading as one flat green block).
 */
function shades(w: World, x: number, y: number, z: number): boolean {
  if (w.isOpaque(x, y, z)) return true;
  const def = BLOCKS[w.get(x, y, z)];
  return !!def && def.kind === "cutout" && !!def.wave;
}

/**
 * Smooth lighting + ambient occlusion for one vertex of a face, the way Minecraft
 * does it: the four cells touching the vertex on the face's outer side; a shading
 * one (see above) darkens the corner (0.2), and light is averaged over the
 * non-solid ones.
 */
function vertexLight(w: World, bx: number, by: number, bz: number, dir: Dir, corner: Vec3): [number, number, number] {
  const [nx, ny, nz] = dir.n;
  const ox = bx + nx;
  const oy = by + ny;
  const oz = bz + nz;
  let ax = 0, ay = 0, az = 0, cx = 0, cy = 0, cz = 0;
  if (dir.axis === "x") {
    ay = corner[1] ? 1 : -1;
    cz = corner[2] ? 1 : -1;
  } else if (dir.axis === "y") {
    ax = corner[0] ? 1 : -1;
    cz = corner[2] ? 1 : -1;
  } else {
    ax = corner[0] ? 1 : -1;
    cy = corner[1] ? 1 : -1;
  }
  const side1 = w.isOpaque(ox + ax, oy + ay, oz + az);
  const side2 = w.isOpaque(ox + cx, oy + cy, oz + cz);
  const cornerBlocked = (side1 && side2) || w.isOpaque(ox + ax + cx, oy + ay + cy, oz + az + cz);
  const shade = (solid: boolean, x: number, y: number, z: number) => (solid || shades(w, x, y, z) ? 0.2 : 1);

  let sky = w.lightAt(ox, oy, oz);
  let block = w.blockLightAt(ox, oy, oz);
  let lit = 1;
  // The cell the face looks into counts too (it's a leaf for a canopy's inner faces).
  let ao = shade(false, ox, oy, oz);
  ao += shade(side1, ox + ax, oy + ay, oz + az);
  ao += shade(side2, ox + cx, oy + cy, oz + cz);
  ao += shade(cornerBlocked, ox + ax + cx, oy + ay + cy, oz + az + cz);
  if (!side1) {
    sky += w.lightAt(ox + ax, oy + ay, oz + az);
    block += w.blockLightAt(ox + ax, oy + ay, oz + az);
    lit++;
  }
  if (!side2) {
    sky += w.lightAt(ox + cx, oy + cy, oz + cz);
    block += w.blockLightAt(ox + cx, oy + cy, oz + cz);
    lit++;
  }
  if (!cornerBlocked) {
    sky += w.lightAt(ox + ax + cx, oy + ay + cy, oz + az + cz);
    block += w.blockLightAt(ox + ax + cx, oy + ay + cy, oz + az + cz);
    lit++;
  }
  return [ao / 4, sky / lit / 15, block / lit / 15];
}

// ---------- builder ----------

class Builder {
  readonly data: MeshData = new Map();

  buf(key: string): MeshBuffers {
    let b = this.data.get(key);
    if (!b) this.data.set(key, (b = new MeshBuffers()));
    return b;
  }

  /** Four vertices; `light` per vertex is [ao, sky, block]. */
  quad(key: string, verts: Vec3[], uvs: [number, number][], n: Vec3, light: [number, number, number][], waves: number[], flip = false) {
    const b = this.buf(key);
    const base = b.count;
    for (let i = 0; i < 4; i++) b.vertex(verts[i], uvs[i], n, light[i][0], light[i][1], light[i][2], waves[i]);
    if (flip) b.idx.push(base + 1, base + 2, base + 3, base + 3, base, base + 1);
    else b.idx.push(base, base + 1, base + 2, base + 2, base + 3, base);
  }
}

const NO_WAVE = [0, 0, 0, 0];

/** One full block face with smooth lighting. */
function blockFace(out: Builder, w: World, x: number, y: number, z: number, dir: Dir, key: string, topY = 1, wave = 0) {
  const verts: Vec3[] = [];
  const uvs: [number, number][] = [];
  const light: [number, number, number][] = [];
  for (const c of dir.corners) {
    const local: Vec3 = [c[0], c[1] === 1 ? topY : 0, c[2]];
    verts.push([x + local[0], y + local[1], z + local[2]]);
    uvs.push(dir.uv(local));
    light.push(vertexLight(w, x, y, z, dir, c));
  }
  // Flip the diagonal so AO gradients don't crease the wrong way.
  const flip = light[0][0] + light[2][0] < light[1][0] + light[3][0];
  out.quad(key, verts, uvs, dir.n, light, wave ? [wave, wave, wave, wave] : NO_WAVE, flip);
}

/** Flat light for small models, from the cell they're in. */
function cellLight(w: World, x: number, y: number, z: number): [number, number, number] {
  return [1, w.lightAt(x, y, z) / 15, w.blockLightAt(x, y, z) / 15];
}

/** A sub-block box (fences, lanterns). uvRect gives Minecraft model UVs in pixels. */
function box(
  out: Builder,
  w: World,
  x: number,
  y: number,
  z: number,
  from: Vec3,
  to: Vec3,
  key: string,
  uvRect?: (dir: Dir) => [number, number, number, number] | null,
) {
  const l = cellLight(w, x, y, z);
  const lo = from.map((v) => v / 16) as Vec3;
  const hi = to.map((v) => v / 16) as Vec3;
  for (const dir of DIRS) {
    const rect = uvRect ? uvRect(dir) : undefined;
    if (rect === null) continue;
    const verts: Vec3[] = [];
    const uvs: [number, number][] = [];
    for (const c of dir.corners) {
      const local: Vec3 = [c[0] ? hi[0] : lo[0], c[1] ? hi[1] : lo[1], c[2] ? hi[2] : lo[2]];
      verts.push([x + local[0], y + local[1], z + local[2]]);
      uvs.push(dir.uv(local));
    }
    if (rect) {
      // Explicit model UVs: BL, BR, TR, TL.
      const [u1, v1, u2, v2] = rect.map((v) => v / 16);
      uvs.splice(0, 4, [u1, 1 - v2], [u2, 1 - v2], [u2, 1 - v1], [u1, 1 - v1]);
    }
    out.quad(key, verts, uvs, dir.n, [l, l, l, l], NO_WAVE);
  }
}

/** Two crossed quads (plants, lantern chains). Lit like the ground they stand on. */
function cross(
  out: Builder,
  w: World,
  x: number,
  y: number,
  z: number,
  key: string,
  opts: { y0?: number; y1?: number; half?: number; uvRect?: [number, number, number, number]; wave?: [number, number] } = {},
) {
  const { y0 = 0, y1 = 1, half = 0.5, uvRect = [0, 0, 16, 16], wave = [0, 0] } = opts;
  const l = cellLight(w, x, y, z);
  const [u1, v1, u2, v2] = uvRect.map((v) => v / 16);
  const uvs: [number, number][] = [[u1, 1 - v2], [u2, 1 - v2], [u2, 1 - v1], [u1, 1 - v1]];
  // Plants are nudged off-centre per block like the game's random offset.
  const jx = half === 0.5 ? (hashXZ(x, z) - 0.5) * 0.4 : 0;
  const jz = half === 0.5 ? (hashXZ(z, x) - 0.5) * 0.4 : 0;
  const cx = x + 0.5 + jx;
  const cz = z + 0.5 + jz;
  const d = half * Math.SQRT1_2;
  const waves = [wave[0], wave[0], wave[1], wave[1]];
  for (const [dx, dz] of [[d, d], [d, -d]]) {
    out.quad(
      key,
      [
        [cx - dx, y + y0, cz - dz],
        [cx + dx, y + y0, cz + dz],
        [cx + dx, y + y1, cz + dz],
        [cx - dx, y + y1, cz - dz],
      ],
      uvs,
      UP,
      [l, l, l, l],
      waves,
    );
  }
}

function hashXZ(x: number, z: number) {
  let h = (x * 73856093) ^ (z * 19349663);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Flat ground cover (pink petals), turned to a random quarter like the game does. */
function carpet(out: Builder, w: World, x: number, y: number, z: number, key: string) {
  const l = cellLight(w, x, y, z);
  const h = y + 1 / 16;
  const rot = Math.floor(hashXZ(x, z) * 4);
  const uv: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const uvs = [0, 1, 2, 3].map((i) => uv[(i + rot) % 4]);
  out.quad(key, [[x, h, z + 1], [x + 1, h, z + 1], [x + 1, h, z], [x, h, z]], uvs, UP, [l, l, l, l], [0.25, 0.25, 0.25, 0.25]);
}

function connectsFence(w: World, x: number, y: number, z: number, self: number) {
  const id = w.get(x, y, z);
  return id === self || (BLOCKS[id]?.kind === "fence") || w.isOpaque(x, y, z);
}

function fence(out: Builder, w: World, x: number, y: number, z: number, id: number) {
  const key = `${BLOCKS[id].side}|opaque`;
  box(out, w, x, y, z, [6, 0, 6], [10, 16, 10], key);
  const rails: [boolean, Vec3, Vec3][] = [
    [connectsFence(w, x, y, z - 1, id), [7, 0, 0], [9, 0, 6]],
    [connectsFence(w, x, y, z + 1, id), [7, 0, 10], [9, 0, 16]],
    [connectsFence(w, x - 1, y, z, id), [0, 0, 7], [6, 0, 9]],
    [connectsFence(w, x + 1, y, z, id), [10, 0, 7], [16, 0, 9]],
  ];
  for (const [on, from, to] of rails) {
    if (!on) continue;
    for (const [ylo, yhi] of [[6, 9], [12, 15]]) {
      box(out, w, x, y, z, [from[0], ylo, from[2]], [to[0], yhi, to[2]], key);
    }
  }
}

/** Minecraft's hanging lantern model (block/template_hanging_lantern.json). */
function hangingLantern(out: Builder, w: World, x: number, y: number, z: number) {
  const key = "lantern|cutout";
  box(out, w, x, y, z, [5, 1, 5], [11, 8, 11], key, (d) => (d.axis === "y" ? [0, 9, 6, 15] : [0, 2, 6, 9]));
  box(out, w, x, y, z, [6, 8, 6], [10, 10, 10], key, (d) => (d.axis === "y" ? [1, 10, 5, 14] : [1, 0, 5, 2]));
  cross(out, w, x, y, z, "lantern|double", { y0: 10 / 16, y1: 1, half: 3 / 32, uvRect: [11, 6, 14, 12] });
}

/** Minecraft's standing lantern model (block/template_lantern.json). */
function standingLantern(out: Builder, w: World, x: number, y: number, z: number) {
  const key = "lantern|cutout";
  box(out, w, x, y, z, [5, 0, 5], [11, 7, 11], key, (d) => (d.axis === "y" ? [0, 9, 6, 15] : [0, 2, 6, 9]));
  box(out, w, x, y, z, [6, 7, 6], [10, 9, 10], key, (d) => (d.axis === "y" ? [1, 10, 5, 14] : [1, 0, 5, 2]));
  cross(out, w, x, y, z, "lantern|double", { y0: 9 / 16, y1: 11 / 16, half: 3 / 32, uvRect: [11, 1, 14, 3] });
}

// ---------- world mesh ----------

function textureFor(id: number, dir: Dir): string {
  const def = BLOCKS[id];
  if (dir.axis === "x" && def.sideX) return def.sideX;
  return def[dir.slot];
}

export type MeshOptions = {
  /** Blocks drawn elsewhere (e.g. the bookshelves, which change texture). */
  skip?: (x: number, y: number, z: number) => boolean;
  hangingLanterns?: Vec3[];
  standingLanterns?: Vec3[];
};

const UPPER_HALF = new Set<number>([B.TallGrassUpper, B.RoseBushUpper]);
const LOWER_HALF = new Set<number>([B.TallGrassLower, B.RoseBushLower]);

export function meshWorld(w: World, opts: MeshOptions = {}): MeshData {
  const out = new Builder();
  for (let x = BOUNDS.minX; x <= BOUNDS.maxX; x++) {
    for (let z = BOUNDS.minZ; z <= BOUNDS.maxZ; z++) {
      if (!columnInView(x, z)) continue;
      const top = w.topAt(x, z);
      // Up close, leaves draw their inner faces too (the game's "fancy" leaves).
      const fancy = Math.hypot(x + 0.5 - LAYOUT.eye.x, z + 0.5 - LAYOUT.eye.z) < 48;
      for (let y = BOUNDS.minY; y <= top; y++) {
        const id = w.blocks[w.idx(x, y, z)];
        if (id === B.Air) continue;
        if (opts.skip?.(x, y, z)) continue;
        const def = BLOCKS[id];
        if (!def) continue;

        switch (def.kind) {
          case "cube":
          case "cutout": {
            const kind: MaterialKind = def.kind === "cube" ? "opaque" : "cutout";
            for (let d = 0; d < 6; d++) {
              const dir = DIRS[d];
              if (!facesEye(d, x, y, z)) continue;
              const nid = w.get(x + dir.n[0], y + dir.n[1], z + dir.n[2]);
              if (BLOCKS[nid]?.opaque) continue;
              // Far away, only the outside of a canopy is drawn; glass never shows inner faces.
              if (def.kind === "cutout" && nid === id && (!fancy || !def.wave)) continue;
              if (d === 3 && y === BOUNDS.minY) continue;
              blockFace(out, w, x, y, z, dir, `${textureFor(id, dir)}|${kind}`, 1, def.wave ? 0.35 : 0);
            }
            break;
          }
          case "cross": {
            const wave: [number, number] = UPPER_HALF.has(id) ? [0.5, 1] : LOWER_HALF.has(id) ? [0, 0.5] : [0, 1];
            cross(out, w, x, y, z, `${def.side}|double`, { wave });
            break;
          }
          case "carpet":
            carpet(out, w, x, y, z, `${def.top}|double`);
            break;
          case "fence":
            fence(out, w, x, y, z, id);
            break;
          case "water": {
            const above = w.get(x, y + 1, z);
            const topY = above === B.Water ? 1 : 8 / 9; // the game's still-water surface height
            for (let d = 0; d < 6; d++) {
              const dir = DIRS[d];
              if (d === 3) continue;
              const nid = w.get(x + dir.n[0], y + dir.n[1], z + dir.n[2]);
              if (nid === B.Water || BLOCKS[nid]?.opaque) continue;
              if (d !== 2 && !facesEye(d, x, y, z)) continue;
              blockFace(out, w, x, y, z, dir, "water|water", topY);
            }
            break;
          }
        }
      }
    }
  }
  for (const l of opts.hangingLanterns ?? []) hangingLantern(out, w, ...l);
  for (const l of opts.standingLanterns ?? []) standingLantern(out, w, ...l);
  return out.data;
}

/** Just the given faces of specific blocks, with chosen textures (the playlist bookshelves). */
export function meshFaces(
  w: World,
  faces: { x: number; y: number; z: number; dirIndex: number; texture: string }[],
): MeshData {
  const out = new Builder();
  for (const f of faces) blockFace(out, w, f.x, f.y, f.z, DIRS[f.dirIndex], `${f.texture}|opaque`);
  return out.data;
}
