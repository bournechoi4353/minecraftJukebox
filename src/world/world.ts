// The voxel world: storage, terrain generation, the deck, and skylight.
//
// The scene: a spruce deck on a cliff spur, looking down a long valley. A river
// winds through cherry groves on the valley floor and opens into a lake at the
// far end, where the sun sets between low hills. Snowy peaks rise on the right.

import { B, BLOCKS } from "./blocks";

export const BOUNDS = { minX: -112, maxX: 111, minY: -56, maxY: 103, minZ: -184, maxZ: 23 };
/** Highest water block; the water surface is at y = WATER_LEVEL + 8/9. */
export const WATER_LEVEL = -36;

const SX = BOUNDS.maxX - BOUNDS.minX + 1;
const SY = BOUNDS.maxY - BOUNDS.minY + 1;
const SZ = BOUNDS.maxZ - BOUNDS.minZ + 1;

/** How much a block dims light passing through it. */
function lightOpacity(id: number): number {
  if (id === B.Air) return 0;
  const def = BLOCKS[id];
  if (!def) return 0;
  if (def.opaque) return 15;
  if (id === B.Water || def.wave) return def.kind === "cutout" || id === B.Water ? 1 : 0;
  return 0;
}

export class World {
  readonly blocks = new Uint8Array(SX * SY * SZ);
  readonly light = new Uint8Array(SX * SY * SZ);
  readonly blockLight = new Uint8Array(SX * SY * SZ);
  /** Top non-air block per column (BOUNDS.minY - 1 if empty). */
  readonly top = new Int16Array(SX * SZ);

  idx(x: number, y: number, z: number) {
    return ((x - BOUNDS.minX) * SY + (y - BOUNDS.minY)) * SZ + (z - BOUNDS.minZ);
  }

  inBounds(x: number, y: number, z: number) {
    return (
      x >= BOUNDS.minX && x <= BOUNDS.maxX &&
      y >= BOUNDS.minY && y <= BOUNDS.maxY &&
      z >= BOUNDS.minZ && z <= BOUNDS.maxZ
    );
  }

  get(x: number, y: number, z: number): number {
    return this.inBounds(x, y, z) ? this.blocks[this.idx(x, y, z)] : B.Air;
  }

  set(x: number, y: number, z: number, id: number) {
    if (this.inBounds(x, y, z)) this.blocks[this.idx(x, y, z)] = id;
  }

  isOpaque(x: number, y: number, z: number): boolean {
    return BLOCKS[this.get(x, y, z)]?.opaque ?? false;
  }

  /** Skylight level 0–15 (outside the world it's open sky). */
  lightAt(x: number, y: number, z: number): number {
    return this.inBounds(x, y, z) ? this.light[this.idx(x, y, z)] : 15;
  }

  blockLightAt(x: number, y: number, z: number): number {
    return this.inBounds(x, y, z) ? this.blockLight[this.idx(x, y, z)] : 0;
  }

  topAt(x: number, z: number): number {
    if (x < BOUNDS.minX || x > BOUNDS.maxX || z < BOUNDS.minZ || z > BOUNDS.maxZ) return BOUNDS.minY - 1;
    return this.top[(x - BOUNDS.minX) * SZ + (z - BOUNDS.minZ)];
  }

  fill(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, id: number) {
    for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++)
      for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++)
        for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z++) this.set(x, y, z, id);
  }

  computeTops() {
    for (let x = BOUNDS.minX; x <= BOUNDS.maxX; x++) {
      for (let z = BOUNDS.minZ; z <= BOUNDS.maxZ; z++) {
        let y = BOUNDS.maxY;
        while (y >= BOUNDS.minY && this.blocks[this.idx(x, y, z)] === B.Air) y--;
        this.top[(x - BOUNDS.minX) * SZ + (z - BOUNDS.minZ)] = y;
      }
    }
  }

  /** Light from lanterns etc.: level 15 at the source, fading by 1 per block. */
  computeBlockLight(sources: [number, number, number, number][]) {
    this.blockLight.fill(0);
    const queue: number[] = [];
    for (const [x, y, z, level] of sources) {
      if (!this.inBounds(x, y, z)) continue;
      const i = this.idx(x, y, z);
      this.blockLight[i] = level;
      queue.push(i);
    }
    this.flood(this.blockLight, queue);
  }

  private flood(light: Uint8Array, queue: number[]) {
    const { blocks } = this;
    const strideX = SY * SZ;
    const strideY = SZ;
    const neighbours = [0, 0, 0, 0, 0, 0];
    for (let head = 0; head < queue.length; head++) {
      const i = queue[head];
      const level = light[i];
      if (level <= 1) continue;
      const z = i % SZ;
      const y = Math.floor(i / SZ) % SY;
      const x = Math.floor(i / strideX);
      neighbours[0] = x > 0 ? i - strideX : -1;
      neighbours[1] = x < SX - 1 ? i + strideX : -1;
      neighbours[2] = y > 0 ? i - strideY : -1;
      neighbours[3] = y < SY - 1 ? i + strideY : -1;
      neighbours[4] = z > 0 ? i - 1 : -1;
      neighbours[5] = z < SZ - 1 ? i + 1 : -1;
      for (const n of neighbours) {
        if (n < 0) continue;
        const next = level - 1 - lightOpacity(blocks[n]);
        if (next > light[n]) {
          light[n] = next;
          queue.push(n);
        }
      }
    }
  }

  /**
   * Minecraft-style skylight: straight down from the sky (dimmed by leaves and
   * water), then flood-filled sideways. The terrain is a height field, so the
   * sideways spread only matters around the deck; it's limited to that box.
   */
  computeSkylight(floodBox: [number, number, number, number, number, number]) {
    const { light, blocks } = this;
    light.fill(0);
    for (let x = BOUNDS.minX; x <= BOUNDS.maxX; x++) {
      for (let z = BOUNDS.minZ; z <= BOUNDS.maxZ; z++) {
        let level = 15;
        for (let y = BOUNDS.maxY; y >= BOUNDS.minY; y--) {
          const i = this.idx(x, y, z);
          level -= lightOpacity(blocks[i]);
          if (level <= 0) break;
          light[i] = level;
        }
      }
    }
    const [x0, y0, z0, x1, y1, z1] = floodBox;
    const queue: number[] = [];
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++)
        for (let z = z0; z <= z1; z++) {
          if (!this.inBounds(x, y, z)) continue;
          const i = this.idx(x, y, z);
          if (light[i] > 1) queue.push(i);
        }
    this.flood(light, queue);
  }
}

// ---------- noise ----------

export function hash(x: number, z: number, seed: number): number {
  let h = (x * 374761393 + z * 668265263 + seed * 982451653) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function valueNoise(x: number, z: number, seed: number): number {
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const fx = x - x0;
  const fz = z - z0;
  const sx = fx * fx * (3 - 2 * fx);
  const sz = fz * fz * (3 - 2 * fz);
  const a = hash(x0, z0, seed);
  const b = hash(x0 + 1, z0, seed);
  const c = hash(x0, z0 + 1, seed);
  const d = hash(x0 + 1, z0 + 1, seed);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}

/** Fractal noise in roughly [-1, 1]. */
function fbm(x: number, z: number, seed = 1, octaves = 4): number {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += (valueNoise(x, z, seed + o * 17) * 2 - 1) * amp;
    norm += amp;
    amp *= 0.5;
    x *= 2.03;
    z *= 2.03;
  }
  return sum / norm;
}

/** Ridged fractal noise in [0, 1]: sharp crests, for mountain ridges. */
function ridged(x: number, z: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let weight = 1;
  for (let o = 0; o < octaves; o++) {
    let n = 1 - Math.abs(valueNoise(x, z, seed + o * 31) * 2 - 1);
    n *= n * weight;
    weight = Math.min(1, n * 1.6);
    sum += n * amp;
    norm += amp;
    amp *= 0.5;
    x *= 2.07;
    z *= 2.07;
  }
  return sum / norm;
}

const smoothstep = (a: number, b: number, t: number) => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Smooth minimum: like min(a, b), with the corner rounded over a width k. */
const smin = (a: number, b: number, k: number) => -k * Math.log(Math.exp(-a / k) + Math.exp(-b / k));

// ---------- terrain shape ----------

/** The valley runs from just below the deck, slightly left, toward the sunset. */
const VALLEY = { ox: 0.5, oz: -8, ax: -0.21, az: -0.978 };
const FLOOR_Y = -33;

export type Column = {
  /** Top solid block. */
  h: number;
  /** Valley coordinates: distance along the valley, and how far up a mountainside. */
  u: number;
  mountain: number;
  cherry: boolean;
  forest: boolean;
  /** The high, rocky ranges (the peaks on the right, and the far ones), where steep faces are bare stone. */
  rocky: boolean;
  snowLine: number;
};

/** The terrain height field (also used for the distant low-detail terrain). */
export function column(x: number, z: number): Column {
  const dx = x - VALLEY.ox;
  const dz = z - VALLEY.oz;
  const u = dx * VALLEY.ax + dz * VALLEY.az;
  const v = dx * -VALLEY.az + dz * VALLEY.ax;
  const uu = Math.max(0, u);

  // The river meanders down the middle of the valley.
  const rc = (14 * Math.sin(uu / 57) + 7 * Math.sin(uu / 21 + 1.3)) * smoothstep(0, 50, uu);
  const d = Math.abs(v - rc);
  const right = v > rc;

  // Valley floor: gentle meadows, a river channel, and a lake at the far end.
  let floor = FLOOR_Y + fbm(x * 0.025, z * 0.025, 3) * 3.5 + fbm(x * 0.09, z * 0.09, 8) * 1.2;
  const riverHW = 3.2 + uu * 0.025 + fbm(x * 0.05, z * 0.05, 9) * 1.2;
  if (d < riverHW) floor = Math.min(floor, WATER_LEVEL - 1.5 - (riverHW - d) * 0.5);
  else if (d < riverHW + 4) floor = Math.min(floor, lerp(WATER_LEVEL + 0.6, floor, (d - riverHW) / 4));
  const lakeT = smoothstep(200, 290, u);
  if (lakeT > 0) {
    floor = lerp(floor, WATER_LEVEL - 7 + fbm(x * 0.04, z * 0.04, 10) * 2, lakeT);
    // A few low, rounded islands with sandy shores (not cliffs straight out of the water).
    const isl = fbm(x * 0.03, z * 0.03, 51);
    if (isl > 0.26) floor = Math.max(floor, lerp(WATER_LEVEL - 4, WATER_LEVEL + 4, smoothstep(0.26, 0.56, isl)));
  }

  // Mountains up both sides. Low hills on the left, under the sun; tall ridges on the right.
  const width = 24 + uu * 0.22;
  const e = d - width;
  let cap: number;
  if (right) {
    cap = 88 + 34 * fbm(u * 0.008, 1.7, 61, 3);
  } else {
    cap = u < 50 ? 46 : u < 115 ? lerp(46, 12, (u - 50) / 65) : 12 + 9 * fbm(u * 0.02, 3.1, 62, 3);
    cap = lerp(cap, 58 + 20 * fbm(u * 0.01, 5.3, 64, 3), smoothstep(430, 620, u));
  }
  let h = floor;
  let mountain = 0;
  if (e > -12) {
    const k = 1.25 + 0.45 * fbm(x * 0.02, z * 0.02, 63);
    const rise = Math.max(0, e) * k + Math.max(0, e + 12) * 0.12;
    const base = floor + smin(rise, Math.max(1, cap - floor), 14);
    mountain = Math.min(1, Math.max(0, (base - floor) / 35));
    const crest = ridged(x * 0.022, z * 0.022, 65) - 0.45;
    h = base + crest * 30 * mountain + fbm(x * 0.12, z * 0.12, 66) * 2.5 * mountain;
  }

  // The spur the deck stands on: a flat top ending in a sheer cliff, wrapping
  // forward along both sides into a canyon head.
  const ax = Math.abs(x);
  let edge = 0.6 + fbm(x * 0.08, 1.1, 71) * 1.2 - Math.max(0, ax - 13) * 0.95;
  // On the right the clifftop runs further out, making room for the library.
  if (x > 0) edge = Math.min(edge, lerp(edge, -7 + fbm(x * 0.1, 2.3, 74) * 1.5, smoothstep(1.5, 4.5, x)));
  if (x > 0) edge = Math.min(edge, lerp(edge, -9.5 + fbm(x * 0.1, 2.9, 75) * 1.5, smoothstep(1.5, 4.5, x)));
  let plateau = ax < 13 ? 0 : (ax - 13) * 0.3 + Math.max(0, fbm(x * 0.04, z * 0.04, 72)) * 6;
  if (z < edge) plateau -= (edge - z) * 5.5 - fbm(x * 0.2, z * 0.2, 73) * 2.5;
  h = Math.max(h, plateau);

  const snowLine = 32 + fbm(x * 0.05, z * 0.05, 81) * 7;
  const cherry = fbm(x * 0.016, z * 0.016, 91) > 0.02 && h < -18 && h > WATER_LEVEL + 1 && d > riverHW + 3;
  const forest = !cherry && h > -26 && h < snowLine - 3 && fbm(x * 0.03, z * 0.03, 92) > -0.15;
  const rocky = mountain > 0.3 && (right || u > 400);
  return { h: Math.round(h), u, mountain, cherry, forest, rocky, snowLine };
}

// ---------- trees ----------

function setIfAir(w: World, x: number, y: number, z: number, id: number) {
  if (w.get(x, y, z) === B.Air || BLOCKS[w.get(x, y, z)]?.kind === "cross") w.set(x, y, z, id);
}

function placeOak(w: World, x: number, y: number, z: number, height: number, log: number = B.OakLog, leaf: number = B.OakLeaves) {
  for (let i = 0; i < height; i++) w.set(x, y + i, z, log);
  const top = y + height - 1;
  for (let dy = -2; dy <= 1; dy++) {
    const r = dy >= 0 ? 1 : 2;
    for (let dx = -r; dx <= r; dx++)
      for (let dz = -r; dz <= r; dz++) {
        const corner = Math.abs(dx) === r && Math.abs(dz) === r;
        if (corner && (dy === 1 || hash(x + dx, z + dz + dy * 7, 11) < 0.5)) continue;
        setIfAir(w, x + dx, top + dy, z + dz, leaf);
      }
  }
  setIfAir(w, x, top + 1, z, leaf);
}

type Vec3 = [number, number, number];

/** A cherry tree's trunk height, its branches (log by log) and where its crowns of leaves sit. */
export function cherryShape(x: number, y: number, z: number): { trunk: number; branches: Vec3[]; crowns: Vec3[] } {
  const r = (n: number) => hash(x * 7 + n, z * 13 - n, 101);
  const trunk = 4 + Math.floor(r(1) * 3);
  const count = r(2) < 0.5 ? 1 : 2;
  const branches: Vec3[] = [];
  const crowns: Vec3[] = [];
  for (let b = 0; b < count; b++) {
    const ang = r(3 + b) * Math.PI * 2 + b * Math.PI;
    const len = 2 + Math.floor(r(5 + b) * 2);
    let p: Vec3 = [x, y + trunk - 1, z];
    for (let s = 1; s <= len; s++) {
      p = [x + Math.round(Math.cos(ang) * s), y + trunk - 1 + Math.ceil(s * 0.7), z + Math.round(Math.sin(ang) * s)];
      branches.push(p);
    }
    crowns.push(p);
  }
  if (count === 1) crowns.push([x, y + trunk, z]);
  return { trunk, branches, crowns };
}

/** A spruce's trunk height. */
export const spruceHeight = (x: number, z: number) => 7 + Math.floor(hash(x, z, 111) * 5);
/** The spruce's rings of needles, from the top down (radius of each layer). */
export const SPRUCE_RINGS = [1, 0, 1, 2, 1, 2, 3, 2, 3, 2];
/** An oak or birch: which, and its trunk height. */
export function broadleafShape(x: number, z: number): { birch: boolean; height: number } {
  const birch = hash(x, z, 225) < 0.35;
  return { birch, height: birch ? 5 + Math.floor(hash(x, z, 5) * 2) : 4 + Math.floor(hash(x, z, 5) * 3) };
}

/** Cherry tree: a short trunk splitting into branches under a wide, flat pink canopy. */
function placeCherry(w: World, x: number, y: number, z: number) {
  const { trunk, branches, crowns } = cherryShape(x, y, z);
  for (let i = 0; i < trunk; i++) w.set(x, y + i, z, B.CherryLog);
  for (const [bx, by, bz] of branches) w.set(bx, by, bz, B.CherryLog);
  for (const [cx, cy, cz] of crowns) {
    for (let dy = -1; dy <= 2; dy++) {
      const rad = dy === -1 ? 3.6 : dy === 0 ? 4.2 : dy === 1 ? 3.4 : 2.2;
      const ri = Math.ceil(rad);
      for (let dx = -ri; dx <= ri; dx++)
        for (let dz = -ri; dz <= ri; dz++) {
          const dist = Math.hypot(dx, dz);
          if (dist > rad - hash(cx + dx, cz + dz, 103 + dy) * 0.9) continue;
          setIfAir(w, cx + dx, cy + dy, cz + dz, B.CherryLeaves);
        }
      // Leaves hanging down from the rim of the canopy.
      if (dy === -1)
        for (let dx = -ri; dx <= ri; dx++)
          for (let dz = -ri; dz <= ri; dz++) {
            const dist = Math.hypot(dx, dz);
            if (dist < rad - 1.6 || dist > rad) continue;
            const hang = hash(cx + dx, cz + dz, 107);
            if (hang < 0.35) setIfAir(w, cx + dx, cy - 2, cz + dz, B.CherryLeaves);
            if (hang < 0.12) setIfAir(w, cx + dx, cy - 3, cz + dz, B.CherryLeaves);
          }
    }
  }
}

/** Spruce: a tall trunk with alternating rings of needles, narrowing to a point. */
function placeSpruce(w: World, x: number, y: number, z: number) {
  const height = spruceHeight(x, z);
  for (let i = 0; i < height; i++) w.set(x, y + i, z, B.SpruceLog);
  const top = y + height;
  setIfAir(w, x, top, z, B.SpruceLeaves);
  setIfAir(w, x, top + 1, z, B.SpruceLeaves);
  for (let i = 0; i < Math.min(SPRUCE_RINGS.length, height - 2); i++) {
    const ry = top - 1 - i;
    const r = SPRUCE_RINGS[i];
    for (let dx = -r; dx <= r; dx++)
      for (let dz = -r; dz <= r; dz++) {
        if (r > 0 && Math.abs(dx) + Math.abs(dz) > r + (r >= 2 ? 1 : 0)) continue;
        if (Math.abs(dx) === r && Math.abs(dz) === r && r > 1) continue;
        setIfAir(w, x + dx, ry, z + dz, B.SpruceLeaves);
      }
  }
}

// ---------- the deck ----------

/** Where things are, for the renderer and click handling. */
export const LAYOUT = {
  /** Where your eye is when you look straight through the panel. */
  eye: { x: 0.5, y: 2.62, z: 4.5, yaw: 0, pitch: -0.08 },
  /** The panel is a hole this far in front of your eye, this tall (vertical field of view). */
  // The hole's sill must clear the deck (y = 1) and its right wall stay over the
  // deck, or the floor pokes into the frame. (Distance doesn't change the view.)
  hole: { distance: 2.0, vfov: 68 },
  /** The jukebox sits in the deck railing, right at the cliff edge. */
  jukebox: { x: -2, y: 1, z: 1 },
  /** Bookshelf blocks in playlist order: top row first, left to right. Their fronts face +z. */
  shelves: [] as { x: number; y: number; z: number; dirIndex: number }[],
  hangingLanterns: [
    [2, 5, -5],
    [9, 5, -5],
  ] as [number, number, number][],
  /** Down the railing, and either side of the view (those two also light the hole's walls at night). */
  standingLanterns: [
    [-5, 2, 1],
    [-3, 2, 1],
    [2, 1, 1],
  ] as [number, number, number][],
  /** Album art, hung above the bookshelves. */
  painting: { x: 5, y: 4, z: -5, w: 2, h: 2 } as null | { x: number; y: number; z: number; w: number; h: number },
};
for (let y = 3; y >= 1; y--) for (let x = 4; x <= 7; x++) LAYOUT.shelves.push({ x, y, z: -5, dirIndex: 4 });

function buildDeck(w: World) {
  // Clear the air above the spur.
  w.fill(-11, 1, -8, 12, 16, 12, B.Air);
  // A small spruce deck at the cliff edge; the jukebox is part of its railing.
  w.fill(-9, 0, 1, 2, 0, 11, B.SprucePlanks);
  w.fill(-9, -1, 1, 2, -3, 11, B.Dirt);
  for (let x = -9; x <= 1; x++) w.set(x, 1, 1, B.SpruceFence);
  for (let z = 1; z <= 11; z++) w.set(-9, 1, z, B.SpruceFence);
  const j = LAYOUT.jukebox;
  w.set(j.x, j.y, j.z, B.Jukebox);

  // Out on the clifftop to the right: a little open library under a dark oak roof.
  w.fill(2, 0, -7, 9, 0, -4, B.SprucePlanks);
  for (const x of [3, 8]) w.fill(x, 1, -5, x, 5, -5, B.StrippedSpruceLog);
  for (const s of LAYOUT.shelves) w.set(s.x, s.y, s.z, B.Bookshelf);
  w.fill(4, 4, -5, 7, 5, -5, B.SprucePlanks);
  w.fill(3, 1, -6, 8, 5, -6, B.SprucePlanks);
  w.fill(2, 6, -5, 9, 6, -5, B.SpruceLogX);
  w.fill(2, 7, -7, 9, 7, -3, B.DarkOakPlanks);
  w.fill(3, 8, -6, 8, 8, -4, B.DarkOakPlanks);
  // Keep tall plants from hiding the shelves.
  for (let x = 2; x <= 9; x++)
    for (let z = -4; z <= 3; z++) {
      const id = w.get(x, 1, z);
      if (id === B.TallGrassLower || id === B.RoseBushLower) {
        w.set(x, 1, z, B.ShortGrass);
        w.set(x, 2, z, B.Air);
      }
    }
}

// ---------- generation ----------

/**
 * The top block of a column and the one under it, from its height, steepness
 * (the biggest step to a neighbour) and biome. Shared with the distant terrain,
 * so the two match where they meet.
 */
export function surfaceBlocks(c: Column, h: number, slope: number, x: number, z: number): { surface: number; under: number } {
  const r = hash(x, z, 21);
  if (h <= WATER_LEVEL) return { surface: r < 0.3 ? B.Gravel : B.Sand, under: B.Sand };
  if (h <= WATER_LEVEL + 1 && c.u > 150) return { surface: B.Sand, under: B.Sand };
  if (h >= c.snowLine) return { surface: B.Snow, under: B.Stone };
  if (slope >= 4 && !(h >= -2 && nearDeck(x, z)))
    return { surface: h > 18 && r < 0.3 ? B.Calcite : r < 0.22 ? B.Andesite : r < 0.32 ? B.Tuff : B.Stone, under: B.Stone };
  if (slope >= 3 && c.mountain > 0.3) return { surface: r < 0.45 ? B.Stone : r < 0.65 ? B.CoarseDirt : B.Grass, under: B.Stone };
  // Like the game's peaks: any slope steeper than about one block in two is bare rock.
  if (slope >= 2 && c.rocky) return { surface: r < 0.2 ? B.Andesite : r < 0.28 ? B.Tuff : r < 0.36 ? B.CoarseDirt : B.Stone, under: B.Stone };
  if (h >= c.snowLine - 4) return { surface: B.SnowyGrass, under: B.Dirt };
  if (c.forest && r < 0.25 && !nearDeck(x, z)) return { surface: r < 0.2 ? B.Podzol : B.CoarseDirt, under: B.Dirt };
  return { surface: B.Grass, under: B.Dirt };
}

/** Blocks trees grow on. */
export const TREE_GROUND = new Set<number>([B.Grass, B.Podzol, B.CoarseDirt, B.SnowyGrass]);

/**
 * Trees stand on jittered grids, one candidate per cell; `keep` thins them out.
 * Shared with the distant terrain, so trees out there stand where the game's would.
 */
export const TREE_GRIDS = {
  cherry: { cell: 7, seed: 201, keep: (x: number, z: number) => hash(x, z, 203) >= 0.25 },
  spruce: { cell: 4, seed: 211, keep: (x: number, z: number) => hash(x, z, 213) >= 0.3 },
  broadleaf: { cell: 13, seed: 221, keep: (x: number, z: number) => hash(x, z, 223) >= 0.4 },
};
export function gridSpot(gx: number, gz: number, grid: { cell: number; seed: number }): [number, number] {
  return [gx * grid.cell + Math.floor(hash(gx, gz, grid.seed) * grid.cell), gz * grid.cell + Math.floor(hash(gx, gz, grid.seed + 1) * grid.cell)];
}
/** Whether a tree's trunk is inside the voxel world (trees too near its edge are left to the distant terrain). */
export const voxelTree = (x: number, z: number) =>
  x >= BOUNDS.minX + 4 && x <= BOUNDS.maxX - 4 && z >= BOUNDS.minZ + 4 && z <= BOUNDS.maxZ - 4;

/** Keep trees and tall plants off the deck and out of the foreground. */
const nearDeck = (x: number, z: number) => x > -16 && x < 16 && z > -12;

function generateTerrain(w: World) {
  const { minX, maxX, minZ, maxZ, minY } = BOUNDS;
  const W = maxX - minX + 3;
  const D = maxZ - minZ + 3;
  const cols: Column[] = new Array(W * D);
  const at = (x: number, z: number) => cols[(x - minX + 1) * D + (z - minZ + 1)];
  for (let x = minX - 1; x <= maxX + 1; x++)
    for (let z = minZ - 1; z <= maxZ + 1; z++) cols[(x - minX + 1) * D + (z - minZ + 1)] = column(x, z);

  const eye = LAYOUT.eye;
  for (let x = minX; x <= maxX; x++) {
    for (let z = minZ; z <= maxZ; z++) {
      const c = at(x, z);
      const h = Math.min(BOUNDS.maxY - 12, c.h);
      const slope = Math.max(
        Math.abs(h - at(x + 1, z).h),
        Math.abs(h - at(x - 1, z).h),
        Math.abs(h - at(x, z + 1).h),
        Math.abs(h - at(x, z - 1).h),
      );
      const { surface, under } = surfaceBlocks(c, h, slope, x, z);

      for (let y = minY; y <= h; y++) {
        const depth = h - y;
        let id: number;
        if (depth === 0) id = surface;
        else if (depth < 4 && under !== B.Stone) id = under;
        else id = hash(x, y * 7 + z, 33) < 0.08 ? B.Andesite : B.Stone;
        w.set(x, y, z, id);
      }
      for (let y = h + 1; y <= WATER_LEVEL; y++) w.set(x, y, z, B.Water);

      // Ground cover, densest near the deck where you can see it.
      if (surface !== B.Grass && surface !== B.Podzol) continue;
      const dist = Math.hypot(x - eye.x, z - eye.z);
      if (dist > 150) continue;
      const p = hash(x, z, 41);
      const y = h + 1;
      if (c.cherry) {
        if (p < 0.4) w.set(x, y, z, B.PinkPetals);
        else if (p < 0.55) w.set(x, y, z, B.ShortGrass);
      } else if (c.forest) {
        if (p < 0.2) w.set(x, y, z, B.Fern);
        else if (p < 0.4) w.set(x, y, z, B.ShortGrass);
      } else if (p < 0.3) w.set(x, y, z, B.ShortGrass);
      else if (p < 0.36 && !nearDeck(x, z)) {
        w.set(x, y, z, B.TallGrassLower);
        w.set(x, y + 1, z, B.TallGrassUpper);
      } else if (p < 0.43) {
        const flowers = [B.Poppy, B.Dandelion, B.OxeyeDaisy, B.Cornflower, B.Allium, B.AzureBluet, B.LilyOfTheValley];
        // Flowers grow in patches of one kind, like the game's flower forests.
        const kind = Math.floor((fbm(x * 0.07, z * 0.07, 43) * 0.5 + 0.5) * flowers.length * 1.4) % flowers.length;
        w.set(x, y, z, flowers[kind]);
      } else if (p < 0.435 && !nearDeck(x, z)) {
        w.set(x, y, z, B.RoseBushLower);
        w.set(x, y + 1, z, B.RoseBushUpper);
      }
    }
  }

  // Trees on a jittered grid, by biome.
  const trySpot = (grid: { cell: number; seed: number; keep: (x: number, z: number) => boolean }, fn: (x: number, z: number, c: Column) => void) => {
    const { cell } = grid;
    for (let gx = Math.floor(minX / cell); gx <= Math.floor(maxX / cell); gx++)
      for (let gz = Math.floor(minZ / cell); gz <= Math.floor(maxZ / cell); gz++) {
        const [x, z] = gridSpot(gx, gz, grid);
        if (!voxelTree(x, z) || nearDeck(x, z) || !grid.keep(x, z)) continue;
        fn(x, z, at(x, z));
      }
  };
  const ground = (x: number, z: number) => TREE_GROUND.has(w.get(x, at(x, z).h, z));
  const clearPlant = (x: number, y: number, z: number) => {
    if (BLOCKS[w.get(x, y, z)]?.kind === "cross" || w.get(x, y, z) === B.PinkPetals) w.set(x, y, z, B.Air);
  };
  trySpot(TREE_GRIDS.cherry, (x, z, c) => {
    if (!c.cherry || !ground(x, z)) return;
    clearPlant(x, c.h + 1, z);
    placeCherry(w, x, c.h + 1, z);
  });
  trySpot(TREE_GRIDS.spruce, (x, z, c) => {
    if (!c.forest || !ground(x, z)) return;
    clearPlant(x, c.h + 1, z);
    placeSpruce(w, x, c.h + 1, z);
  });
  trySpot(TREE_GRIDS.broadleaf, (x, z, c) => {
    if (c.cherry || c.forest || !ground(x, z) || c.h < WATER_LEVEL + 2) return;
    clearPlant(x, c.h + 1, z);
    const { birch, height } = broadleafShape(x, z);
    if (birch) placeOak(w, x, c.h + 1, z, height, B.BirchLog, B.BirchLeaves);
    else placeOak(w, x, c.h + 1, z, height);
  });
}

export function generateWorld(): World {
  const w = new World();
  generateTerrain(w);
  buildDeck(w);
  w.computeTops();
  w.computeSkylight([-14, -4, -10, 12, 14, 14]);
  w.computeBlockLight([...LAYOUT.hangingLanterns, ...LAYOUT.standingLanterns].map(([x, y, z]) => [x, y, z, 15]));
  return w;
}
