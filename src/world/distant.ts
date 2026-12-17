// Low-detail terrain beyond the voxel world, out to the horizon (in the spirit of
// the Distant Horizons mod): the same height field and the same rules for what
// grows where, drawn as plain blocks in each texture's average colour.
//
// It keeps Minecraft's scale: next to the voxel world it is one block per
// column, and columns only merge further out, where a block is already smaller
// than a pixel. Trees are drawn one by one, where the game would grow them, as
// a few blocks of leaves on a trunk, out to where they shrink to a dot; past
// that a forest is an uneven canopy of leaf-coloured columns.

import * as THREE from "three";
import { B, BLOCKS } from "./blocks";
import {
  BOUNDS,
  broadleafShape,
  cherryShape,
  column,
  gridSpot,
  hash,
  LAYOUT,
  SPRUCE_RINGS,
  spruceHeight,
  surfaceBlocks,
  TREE_GRIDS,
  TREE_GROUND,
  voxelTree,
  WATER_LEVEL,
  type Column,
} from "./world";
import type { AverageColors } from "./textures";

/** Column size (blocks) by distance from the eye. */
const RINGS = [
  { size: 1, until: 300 },
  { size: 2, until: 600 },
  { size: 4, until: 1000 },
  { size: 8, until: 1450 },
];
/** Trees are drawn one by one out to here. */
const TREE_REACH = 600;
/** Trunks show out to here (further away they're thinner than a pixel). */
const TRUNK_REACH = 320;
/** Half-angle (tan) of the view wedge: the hole's half-width plus its largest slant, with room to spare. */
const WEDGE = 2.0;
/** The terrain is cut into square chunks this size, so the parts outside the view aren't drawn. */
const CHUNK = 96;

type Rgb = [number, number, number];
type Pt = [number, number, number];

function toLinear(c: Rgb): Rgb {
  return c.map((v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))) as Rgb;
}

/** Vertex data for one chunk. */
class ChunkData {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  light: number[] = [];
  idx: number[] = [];
}

class Builder {
  chunks = new Map<number, ChunkData>();

  /** A quad (corners counter-clockwise seen from the front), with per-corner shade (ambient occlusion). */
  quad(v: Pt[], n: Pt, c: Rgb, ao: number[] = [1, 1, 1, 1], foliage = false) {
    const key = Math.floor(v[0][0] / CHUNK) * 4096 + Math.floor(v[0][2] / CHUNK);
    let d = this.chunks.get(key);
    if (!d) this.chunks.set(key, (d = new ChunkData()));
    const base = d.pos.length / 3;
    for (let i = 0; i < 4; i++) {
      const p = v[i];
      d.pos.push(p[0], p[1], p[2]);
      d.nor.push(n[0] * 127, n[1] * 127, n[2] * 127);
      d.col.push(c[0] * 255, c[1] * 255, c[2] * 255);
      d.light.push(Math.round(Math.sqrt(ao[i]) * 255), 255, 0, foliage ? 1 : 0);
    }
    d.idx.push(base, base + 1, base + 2, base + 2, base + 3, base);
  }

  /** A box's faces that can face the eye. */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: Rgb, foliage: boolean, shadeBelow = 0.7) {
    const e = LAYOUT.eye;
    const lo = [shadeBelow, shadeBelow, 1, 1];
    if (y1 < e.y + 3) this.quad([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], c, undefined, foliage);
    if (y0 > e.y - 3) this.quad([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], dim(c, 0.6), undefined, foliage);
    this.quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], c, lo, foliage);
    if (x1 < e.x + 3) this.quad([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], c, lo, foliage);
    if (x0 > e.x - 3) this.quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], c, lo, foliage);
  }

  group(material: THREE.Material): THREE.Group {
    const group = new THREE.Group();
    for (const d of this.chunks.values()) {
      const n = d.pos.length / 3;
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(d.pos, 3));
      g.setAttribute("normal", new THREE.Int8BufferAttribute(d.nor, 3, true));
      g.setAttribute("color", new THREE.Uint8BufferAttribute(d.col, 3, true));
      g.setAttribute("light", new THREE.Uint8BufferAttribute(d.light, 4, true));
      g.setAttribute("uv", new THREE.Uint8BufferAttribute(new Uint8Array(n * 2), 2));
      g.setIndex(n > 65535 ? new THREE.Uint32BufferAttribute(d.idx, 1) : new THREE.Uint16BufferAttribute(d.idx, 1));
      g.computeBoundingSphere();
      group.add(new THREE.Mesh(g, material));
    }
    return group;
  }
}

const dim = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];

export function buildDistantTerrain(avg: AverageColors, material: THREE.Material): THREE.Group {
  const colorOf = (key: string): Rgb => toLinear(avg.get(key) ?? [0.5, 0.5, 0.5]);
  const blockColor = (id: number, face: "top" | "side"): Rgb => {
    const def = BLOCKS[id];
    return colorOf(face === "side" && def.sideX ? def.sideX : def[face]);
  };
  const LEAVES = {
    cherry: colorOf("cherry_leaves"),
    spruce: dim(colorOf("spruce_leaves"), 0.9),
    oak: colorOf("oak_leaves"),
    birch: colorOf("birch_leaves"),
  };
  const LOGS = {
    cherry: colorOf("cherry_log"),
    spruce: colorOf("spruce_log"),
    oak: colorOf("oak_log"),
    birch: colorOf("birch_log"),
  };
  const STONE = colorOf("stone");

  const out = new Builder();
  const eye = LAYOUT.eye;
  const inVoxels = (x: number, z: number) =>
    x >= BOUNDS.minX && x <= BOUNDS.maxX && z >= BOUNDS.minZ && z <= BOUNDS.maxZ;
  const inWedge = (x: number, z: number, margin: number) => {
    const ahead = eye.z - z;
    return ahead > -margin && Math.abs(x - eye.x) < Math.max(0, ahead) * WEDGE + 40 + margin;
  };
  const ringFor = (dist: number) => RINGS.find((r) => dist < r.until) ?? RINGS[RINGS.length - 1];

  // The height field, cached per block (the rings and the trees ask for the same columns).
  const columns = new Map<number, Column>();
  const columnAt = (x: number, z: number): Column => {
    const key = (x + 32768) * 65536 + (z + 32768);
    let c = columns.get(key);
    if (!c) columns.set(key, (c = column(x, z)));
    return c;
  };

  /** A column: its top, the colour on top, and what its walls show, in layers from the top down (stone below). */
  type Layer = { depth: number; color: Rgb; foliage?: boolean };
  type Cell = { top: number; surf: Rgb; layers: Layer[]; leafy: boolean };
  const ROCK = new Set<number>([B.Stone, B.Andesite, B.Tuff, B.Calcite]);
  for (const ring of RINGS) {
    const s = ring.size;
    const inner = RINGS[RINGS.indexOf(ring) - 1]?.until ?? 0;
    const cells = new Map<number, Cell>();
    // A cell stands for the s x s columns starting at (gx, gz) * s; it takes the middle one's height.
    const cell = (gx: number, gz: number): Cell => {
      const key = (gx + 32768) * 65536 + (gz + 32768);
      let c = cells.get(key);
      if (c) return c;
      const x = gx * s + (s >> 1);
      const z = gz * s + (s >> 1);
      const col = columnAt(x, z);
      const h = col.h;
      // Steepness per block, like the voxel world's biggest step to a neighbour.
      const step = Math.max(...[columnAt(x + s, z), columnAt(x - s, z), columnAt(x, z + s), columnAt(x, z - s)].map((n) => Math.abs(n.h - h)));
      const slope = s === 1 ? step : Math.round(step / s);
      const { surface, under } = surfaceBlocks(col, h, slope, x, z);
      // A little brightness jitter per column, the way real textures vary.
      const j = 0.94 + hash(x, z, 701) * 0.1;
      const layers: Layer[] = ROCK.has(surface)
        ? []
        : [
            { depth: 1, color: dim(blockColor(surface, "side"), j * 0.95) },
            { depth: under === B.Stone ? 0 : 3, color: dim(blockColor(under, "side"), j * 0.9) },
          ];
      let top = h + 1;
      let surf = dim(blockColor(surface, "top"), j);
      let leafy = false;
      if (s > 1 && ring.until > TREE_REACH && TREE_GROUND.has(surface) && (col.cherry || col.forest)) {
        // Too far for single trees: the forest roof, uneven from column to column.
        const bump = hash(x, z, 703);
        const canopy = col.cherry ? 5 + Math.floor(bump * 3) : 7 + Math.floor(bump * 5);
        surf = dim(col.cherry ? LEAVES.cherry : LEAVES.spruce, j);
        layers.unshift({ depth: canopy, color: surf, foliage: true });
        top += canopy;
        leafy = true;
      }
      if (ROCK.has(surface)) layers.push({ depth: Infinity, color: dim(blockColor(surface, "side"), j * 0.95) });
      c = { top, surf, layers, leafy };
      cells.set(key, c);
      return c;
    };

    const gx0 = Math.floor((eye.x - ring.until * WEDGE - 40) / s);
    const gx1 = Math.ceil((eye.x + ring.until * WEDGE + 40) / s);
    const gz0 = Math.floor((eye.z - ring.until) / s);
    const gz1 = Math.ceil(eye.z / s);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const x0 = gx * s;
        const z0 = gz * s;
        const cx = x0 + s / 2;
        const cz = z0 + s / 2;
        const dist = Math.hypot(cx - eye.x, cz - eye.z);
        if (dist < inner || dist >= ring.until || !inWedge(cx, cz, 0)) continue;
        // The voxel world draws its own columns (only whole cells inside it are skipped).
        if (inVoxels(x0, z0) && inVoxels(x0 + s - 1, z0 + s - 1)) continue;
        const c = cell(gx, gz);
        if (c.top <= WATER_LEVEL + 1) continue; // under the open water
        const x1 = x0 + s;
        const z1 = z0 + s;
        const y = c.top;
        out.quad([[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]], [0, 1, 0], c.surf, undefined, c.leafy);

        // Walls down to lower neighbours, only those that can face the eye: grass
        // side on top, dirt under it, stone below that (or stone all the way).
        const sides: [number, number, Pt, Pt[]][] = [
          [gx + 1, gz, [1, 0, 0], [[x1, 0, z1], [x1, 0, z0], [x1, 1, z0], [x1, 1, z1]]],
          [gx - 1, gz, [-1, 0, 0], [[x0, 0, z0], [x0, 0, z1], [x0, 1, z1], [x0, 1, z0]]],
          [gx, gz + 1, [0, 0, 1], [[x0, 0, z1], [x1, 0, z1], [x1, 1, z1], [x0, 1, z1]]],
        ];
        for (const [nx, nz, n, v] of sides) {
          if (n[0] > 0 && x1 > eye.x + 3) continue;
          if (n[0] < 0 && x0 < eye.x - 3) continue;
          const nb = cell(nx, nz);
          // Reach a little below the neighbour to hide cracks where the rings meet.
          const low = Math.max(WATER_LEVEL, nb.top) - (s > 1 ? 2 : 0);
          if (low >= y) continue;
          let b1 = y;
          for (const layer of [...c.layers, { depth: Infinity, color: STONE }]) {
            if (b1 <= low) break;
            if (!layer.depth) continue;
            const lo = Math.max(low, b1 - layer.depth);
            const shade = lo === low ? 0.75 : 1;
            out.quad(v.map((p) => [p[0], p[1] ? b1 : lo, p[2]] as Pt), n, layer.color, [shade, shade, 1, 1], layer.foliage);
            b1 = lo;
          }
        }
      }
    }
  }

  // ---------- trees, one by one ----------

  // Where the ground is, as drawn here (a tree stands on its column, coarse or not).
  const groundAt = (x: number, z: number): { y: number; ok: boolean } => {
    const s = ringFor(Math.hypot(x + 0.5 - eye.x, z + 0.5 - eye.z)).size;
    const cx = Math.floor(x / s) * s + (s >> 1);
    const cz = Math.floor(z / s) * s + (s >> 1);
    const c = columnAt(cx, cz);
    const step = Math.max(...[columnAt(cx + s, cz), columnAt(cx - s, cz), columnAt(cx, cz + s), columnAt(cx, cz - s)].map((n) => Math.abs(n.h - c.h)));
    const { surface } = surfaceBlocks(c, c.h, s === 1 ? step : Math.round(step / s), cx, cz);
    return { y: c.h + 1, ok: TREE_GROUND.has(surface) && c.h >= WATER_LEVEL + 1 };
  };

  const eachSpot = (grid: (typeof TREE_GRIDS)[keyof typeof TREE_GRIDS], fn: (x: number, z: number, dist: number) => void) => {
    const cell = grid.cell;
    const xr = TREE_REACH * WEDGE + 40;
    for (let gx = Math.floor((eye.x - xr) / cell); gx <= Math.ceil((eye.x + xr) / cell); gx++)
      for (let gz = Math.floor((eye.z - TREE_REACH) / cell); gz <= Math.ceil(eye.z / cell); gz++) {
        const [x, z] = gridSpot(gx, gz, grid);
        if (voxelTree(x, z) || !grid.keep(x, z) || !inWedge(x, z, 8)) continue;
        const dist = Math.hypot(x + 0.5 - eye.x, z + 0.5 - eye.z);
        if (dist >= TREE_REACH) continue;
        fn(x, z, dist);
      }
  };
  const trunk = (x: number, y0: number, y1: number, z: number, c: Rgb, dist: number) => {
    if (dist < TRUNK_REACH && y1 > y0) out.box(x, y0, z, x + 1, y1, z + 1, c, false, 0.6);
  };
  // Leaves get a little per-tree variation too.
  const tint = (c: Rgb, x: number, z: number) => dim(c, 0.9 + hash(x, z, 705) * 0.18);

  eachSpot(TREE_GRIDS.cherry, (x, z, dist) => {
    if (!columnAt(x, z).cherry) return;
    const g = groundAt(x, z);
    if (!g.ok) return;
    const { trunk: t, crowns } = cherryShape(x, g.y, z);
    trunk(x, g.y, g.y + t, z, LOGS.cherry, dist);
    const leaves = tint(LEAVES.cherry, x, z);
    for (const [cx, cy, cz] of crowns) {
      // The wide, flat canopy, rounded off by crossing two boxes, with a smaller cap.
      out.box(cx - 4, cy - 1, cz - 3, cx + 5, cy + 1, cz + 4, leaves, true);
      out.box(cx - 3, cy - 1, cz - 4, cx + 4, cy + 1, cz + 5, leaves, true);
      out.box(cx - 3, cy + 1, cz - 2, cx + 4, cy + 2, cz + 3, leaves, true);
      out.box(cx - 2, cy + 1, cz - 3, cx + 3, cy + 2, cz + 4, leaves, true);
      out.box(cx - 2, cy + 2, cz - 2, cx + 3, cy + 3, cz + 3, leaves, true);
    }
  });

  eachSpot(TREE_GRIDS.spruce, (x, z, dist) => {
    if (!columnAt(x, z).forest) return;
    const g = groundAt(x, z);
    if (!g.ok) return;
    const height = spruceHeight(x, z);
    const top = g.y + height;
    const rows = Math.min(SPRUCE_RINGS.length, height - 2);
    const bottom = top - rows;
    trunk(x, g.y, bottom, z, LOGS.spruce, dist);
    const leaves = tint(LEAVES.spruce, x, z);
    // Tiers of needles, widest at the bottom, up to a one-block tip.
    out.box(x, top - 2, z, x + 1, top + 2, z + 1, leaves, true);
    out.box(x - 1, Math.max(bottom, top - 3), z - 1, x + 2, top, z + 2, leaves, true);
    if (rows > 3) out.box(x - 2, Math.max(bottom, top - 6), z - 1, x + 3, top - 3, z + 2, leaves, true);
    if (rows > 3) out.box(x - 1, Math.max(bottom, top - 6), z - 2, x + 2, top - 3, z + 3, leaves, true);
    if (rows > 6) {
      out.box(x - 3, bottom, z - 1, x + 4, top - 6, z + 2, leaves, true);
      out.box(x - 1, bottom, z - 3, x + 2, top - 6, z + 4, leaves, true);
      out.box(x - 2, bottom, z - 2, x + 3, top - 6, z + 3, leaves, true);
    }
  });

  eachSpot(TREE_GRIDS.broadleaf, (x, z, dist) => {
    const c = columnAt(x, z);
    if (c.cherry || c.forest || c.h < WATER_LEVEL + 2) return;
    const g = groundAt(x, z);
    if (!g.ok) return;
    const { birch, height } = broadleafShape(x, z);
    const top = g.y + height - 1;
    trunk(x, g.y, top - 2, z, birch ? LOGS.birch : LOGS.oak, dist);
    const leaves = tint(birch ? LEAVES.birch : LEAVES.oak, x, z);
    out.box(x - 2, top - 2, z - 1, x + 3, top, z + 2, leaves, true);
    out.box(x - 1, top - 2, z - 2, x + 2, top, z + 3, leaves, true);
    out.box(x - 1, top, z - 1, x + 2, top + 2, z + 2, leaves, true);
  });

  return out.group(material);
}
