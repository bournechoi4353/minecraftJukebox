// Low-detail terrain beyond the voxel world, out to the horizon (in the spirit of
// the Distant Horizons mod): the same height field, built from coarse blocks
// coloured with each block texture's average colour.

import * as THREE from "three";
import { BOUNDS, column, LAYOUT, WATER_LEVEL } from "./world";
import type { AverageColors } from "./textures";

const RINGS = [
  { size: 4, until: 520 },
  { size: 8, until: 900 },
  { size: 16, until: 1450 },
];

/** Generous half-angle of the view wedge (tan), so the off-axis view never runs off the edge. */
const WEDGE = 2.1;

type Rgb = [number, number, number];

function toLinear(c: Rgb): Rgb {
  return c.map((v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))) as Rgb;
}

export function buildDistantTerrain(avg: AverageColors): THREE.BufferGeometry {
  const color = (key: string, k = 1): Rgb => toLinear((avg.get(key) ?? [0.5, 0.5, 0.5]).map((v) => v * k) as Rgb);
  const C = {
    grass: color("grass_block_top"),
    grassSide: color("grass_block_side"),
    stone: color("stone"),
    snow: color("snow"),
    sand: color("sand"),
    cherry: color("cherry_leaves"),
    spruce: color("spruce_leaves", 0.9),
    dirt: color("dirt"),
  };

  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const light: number[] = [];
  const idx: number[] = [];
  const quad = (v: number[][], n: Rgb, c: Rgb) => {
    const base = pos.length / 3;
    for (const p of v) {
      pos.push(p[0], p[1], p[2]);
      nor.push(n[0] * 127, n[1] * 127, n[2] * 127);
      col.push(c[0], c[1], c[2]);
      light.push(255, 255, 0, 0);
    }
    idx.push(base, base + 1, base + 2, base + 2, base + 3, base);
  };

  const eye = LAYOUT.eye;
  const inNear = (x: number, z: number) =>
    x >= BOUNDS.minX && x <= BOUNDS.maxX + 1 && z >= BOUNDS.minZ && z <= BOUNDS.maxZ + 1;

  let inner = 0;
  for (const ring of RINGS) {
    const s = ring.size;
    const cache = new Map<string, { top: number; surf: Rgb; side: Rgb }>();
    const cell = (gx: number, gz: number) => {
      const key = `${gx},${gz}`;
      let c = cache.get(key);
      if (c) return c;
      const x = gx * s + s / 2;
      const z = gz * s + s / 2;
      const col0 = column(x, z);
      const hx = column(x + s, z).h;
      const hz = column(x, z + s).h;
      const steep = Math.max(Math.abs(col0.h - hx), Math.abs(col0.h - hz)) / s;
      let top = col0.h + 1;
      let surf = C.grass;
      let side = C.grassSide;
      if (col0.h <= WATER_LEVEL) {
        surf = C.sand;
        side = C.sand;
      } else if (col0.h >= col0.snowLine) {
        surf = C.snow;
        side = steep > 1.2 ? C.stone : C.snow;
      } else if (steep > 1.1) {
        surf = C.stone;
        side = C.stone;
      } else if (col0.cherry) {
        surf = C.cherry;
        side = C.cherry;
        top += 6;
      } else if (col0.forest) {
        surf = C.spruce;
        side = C.spruce;
        top += 7;
      }
      c = { top, surf, side };
      cache.set(key, c);
      return c;
    };

    const reach = ring.until;
    const gx0 = Math.floor((eye.x - reach * WEDGE) / s);
    const gx1 = Math.ceil((eye.x + reach * WEDGE) / s);
    const gz0 = Math.floor((eye.z - reach) / s);
    const gz1 = Math.ceil(eye.z / s);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const x0 = gx * s;
        const z0 = gz * s;
        const cx = x0 + s / 2;
        const cz = z0 + s / 2;
        const ahead = eye.z - cz;
        const dist = Math.hypot(cx - eye.x, ahead);
        if (dist < inner || dist >= reach || ahead < 0) continue;
        if (Math.abs(cx - eye.x) > ahead * WEDGE + 40) continue;
        if (inNear(cx, cz)) continue;
        const c = cell(gx, gz);
        if (c.top <= WATER_LEVEL + 1) continue; // under the open sea plane
        const x1 = x0 + s;
        const z1 = z0 + s;
        const y = c.top;
        quad([[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]], [0, 1, 0], c.surf);
        // Walls down to lower neighbours (and a little extra to hide seams between rings).
        const sides: [number, number, Rgb, number[][]][] = [
          [gx + 1, gz, [1, 0, 0], [[x1, 0, z1], [x1, 0, z0], [x1, 1, z0], [x1, 1, z1]]],
          [gx - 1, gz, [-1, 0, 0], [[x0, 0, z0], [x0, 0, z1], [x0, 1, z1], [x0, 1, z0]]],
          [gx, gz + 1, [0, 0, 1], [[x0, 0, z1], [x1, 0, z1], [x1, 1, z1], [x0, 1, z1]]],
        ];
        for (const [nx, nz, n, v] of sides) {
          // Only walls that can face the eye.
          if (n[0] > 0 && x1 > eye.x + 3) continue;
          if (n[0] < 0 && x0 < eye.x - 3) continue;
          const low = Math.max(WATER_LEVEL, cell(nx, nz).top) - 3;
          if (low >= y) continue;
          const wall = v.map((p) => [p[0], p[1] ? y : low, p[2]]);
          quad(wall, n, c.side.map((k) => k * 0.92) as Rgb);
        }
      }
    }
    inner = reach;
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Int8BufferAttribute(nor, 3, true));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute("light", new THREE.Uint8BufferAttribute(light, 4, true));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(new Array((pos.length / 3) * 2).fill(0), 2));
  g.setIndex(idx);
  return g;
}
