// Loads Minecraft's block textures and applies biome tints the way the game does
// (grayscale grass/leaves/water textures multiplied by a biome colour).

import * as THREE from "three";

// Biome colours (Minecraft Wiki): plains grass #91BD59, foliage #77AB2F,
// birch #80A755, spruce #619961, water #3F76E4.
export const TINT = {
  grass: [0x91, 0xbd, 0x59],
  foliage: [0x77, 0xab, 0x2f],
  birch: [0x80, 0xa7, 0x55],
  spruce: [0x61, 0x99, 0x61],
  water: [0x3f, 0x76, 0xe4],
} as const;

type Tint = readonly [number, number, number];

const BLOCK = "/textures/block/";

type Source = { file: string; tint?: Tint; overlay?: string; rotate?: boolean; cutout?: boolean };

/** What each texture key is made from. */
const SOURCES: Record<string, Source> = {
  stone: { file: "stone" },
  dirt: { file: "dirt" },
  grass_block_top: { file: "grass_block_top", tint: TINT.grass },
  grass_block_side: { file: "grass_block_side", overlay: "grass_block_side_overlay" },
  grass_block_snow: { file: "grass_block_snow" },
  snow: { file: "snow" },
  sand: { file: "sand" },
  gravel: { file: "gravel" },
  oak_planks: { file: "oak_planks" },
  oak_log: { file: "oak_log" },
  oak_log_r: { file: "oak_log", rotate: true },
  oak_log_top: { file: "oak_log_top" },
  oak_leaves: { file: "oak_leaves", tint: TINT.foliage, cutout: true },
  bookshelf: { file: "bookshelf" },
  chiseled_bookshelf_empty: { file: "chiseled_bookshelf_empty" },
  jukebox_top: { file: "jukebox_top" },
  jukebox_side: { file: "jukebox_side" },
  cobblestone: { file: "cobblestone" },
  mossy_cobblestone: { file: "mossy_cobblestone" },
  stone_bricks: { file: "stone_bricks" },
  spruce_planks: { file: "spruce_planks" },
  andesite: { file: "andesite" },
  calcite: { file: "calcite" },
  tuff: { file: "tuff" },
  coarse_dirt: { file: "coarse_dirt" },
  podzol_top: { file: "podzol_top" },
  podzol_side: { file: "podzol_side" },
  sandstone: { file: "sandstone" },
  sandstone_top: { file: "sandstone_top" },
  glass: { file: "glass", cutout: true },
  short_grass: { file: "short_grass", tint: TINT.grass, cutout: true },
  tall_grass_bottom: { file: "tall_grass_bottom", tint: TINT.grass, cutout: true },
  tall_grass_top: { file: "tall_grass_top", tint: TINT.grass, cutout: true },
  fern: { file: "fern", tint: TINT.grass, cutout: true },
  poppy: { file: "poppy", cutout: true },
  dandelion: { file: "dandelion", cutout: true },
  oxeye_daisy: { file: "oxeye_daisy", cutout: true },
  cornflower: { file: "cornflower", cutout: true },
  allium: { file: "allium", cutout: true },
  azure_bluet: { file: "azure_bluet", cutout: true },
  lily_of_the_valley: { file: "lily_of_the_valley", cutout: true },
  rose_bush_bottom: { file: "rose_bush_bottom", cutout: true },
  rose_bush_top: { file: "rose_bush_top", cutout: true },
  pink_petals: { file: "pink_petals", cutout: true },
  birch_log: { file: "birch_log" },
  birch_log_top: { file: "birch_log_top" },
  birch_leaves: { file: "birch_leaves", tint: TINT.birch, cutout: true },
  spruce_log: { file: "spruce_log" },
  spruce_log_r: { file: "spruce_log", rotate: true },
  spruce_log_top: { file: "spruce_log_top" },
  spruce_leaves: { file: "spruce_leaves", tint: TINT.spruce, cutout: true },
  stripped_spruce_log: { file: "stripped_spruce_log" },
  stripped_spruce_log_top: { file: "stripped_spruce_log_top" },
  dark_oak_planks: { file: "dark_oak_planks" },
  dark_oak_log: { file: "dark_oak_log" },
  dark_oak_log_top: { file: "dark_oak_log_top" },
  cherry_log: { file: "cherry_log" },
  cherry_log_top: { file: "cherry_log_top" },
  cherry_leaves: { file: "cherry_leaves", cutout: true },
  lantern: { file: "lantern", cutout: true },
};

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`couldn't load ${src}`));
    img.src = src;
  });
}

function canvasOf(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = false;
  return { c, ctx };
}

/** Multiply every pixel by a tint colour (Minecraft's biome colouring). */
function tintPixels(data: Uint8ClampedArray, tint: Tint) {
  for (let i = 0; i < data.length; i += 4) {
    data[i] = (data[i] * tint[0]) / 255;
    data[i + 1] = (data[i + 1] * tint[1]) / 255;
    data[i + 2] = (data[i + 2] * tint[2]) / 255;
  }
}

/**
 * Mip levels made by hand: colours are averaged over the visible pixels only, and
 * cut-out textures keep their coverage, so distant leaves stay leafy instead of
 * thinning out into the sky (what a plain box filter + alpha test does).
 */
function mipChain(base: HTMLCanvasElement, cutout: boolean): HTMLCanvasElement[] {
  const levels = [base];
  let src = base.getContext("2d")!.getImageData(0, 0, base.width, base.height);
  while (src.width > 1) {
    const w = src.width >> 1;
    const h = src.height >> 1;
    const { c, ctx } = canvasOf(w, h);
    const out = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let r = 0, g = 0, b = 0, a = 0, n = 0;
        for (let dy = 0; dy < 2; dy++)
          for (let dx = 0; dx < 2; dx++) {
            const i = ((y * 2 + dy) * src.width + x * 2 + dx) * 4;
            const al = src.data[i + 3];
            a += al;
            if (al > 0) {
              r += src.data[i];
              g += src.data[i + 1];
              b += src.data[i + 2];
              n++;
            }
          }
        const o = (y * w + x) * 4;
        if (n > 0) {
          out.data[o] = r / n;
          out.data[o + 1] = g / n;
          out.data[o + 2] = b / n;
        }
        // Two or more of the four texels visible → keep the texel solid.
        out.data[o + 3] = cutout ? (n >= 2 ? 255 : n === 1 ? 140 : 0) : a / 4;
      }
    }
    ctx.putImageData(out, 0, 0);
    levels.push(c);
    src = out;
  }
  return levels;
}

/**
 * A block texture. It's filtered linearly, but the block shader samples it so
 * texels stay sharp up close and only their edges blend (see `sampleTexels`),
 * and far away it's smoothly mipmapped like shader packs with anisotropic
 * filtering. Anything drawn by three's own materials should set NearestFilter.
 */
export function pixelTexture(source: HTMLCanvasElement, mipmaps = true, cutout = false): THREE.Texture {
  const tex = new THREE.CanvasTexture(source);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  if (mipmaps && source.width === source.height && (source.width & (source.width - 1)) === 0) {
    tex.mipmaps = mipChain(source, cutout) as unknown as typeof tex.mipmaps;
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.anisotropy = 8;
  } else {
    tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
  }
  tex.needsUpdate = true;
  return tex;
}

async function buildCanvas(key: string): Promise<HTMLCanvasElement> {
  const src = SOURCES[key];
  const img = await loadImage(`${BLOCK}${src.file}.png`);
  const { c, ctx } = canvasOf(16, 16);
  if (src.rotate) {
    ctx.translate(16, 0);
    ctx.rotate(Math.PI / 2);
  }
  // Animated textures are vertical strips; the first 16x16 frame is enough here.
  ctx.drawImage(img, 0, 0, 16, 16, 0, 0, 16, 16);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const pixels = ctx.getImageData(0, 0, 16, 16);
  if (src.tint) tintPixels(pixels.data, src.tint);
  if (src.overlay) {
    const over = await loadImage(`${BLOCK}${src.overlay}.png`);
    const o = canvasOf(16, 16);
    o.ctx.drawImage(over, 0, 0);
    const op = o.ctx.getImageData(0, 0, 16, 16);
    tintPixels(op.data, TINT.grass);
    for (let i = 0; i < op.data.length; i += 4) {
      if (op.data[i + 3] > 0) {
        pixels.data[i] = op.data[i];
        pixels.data[i + 1] = op.data[i + 1];
        pixels.data[i + 2] = op.data[i + 2];
      }
    }
  }
  ctx.putImageData(pixels, 0, 0);
  return c;
}

/** The animated water texture: one 16x16 canvas redrawn from the 32-frame strip. */
export class WaterTexture {
  readonly texture: THREE.Texture;
  private frames: ImageData[] = [];
  private ctx: CanvasRenderingContext2D;
  private frame = -1;

  private constructor(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, frames: ImageData[]) {
    this.ctx = ctx;
    this.frames = frames;
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.magFilter = THREE.NearestFilter;
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.texture.anisotropy = 8;
    this.texture.wrapS = this.texture.wrapT = THREE.RepeatWrapping;
  }

  static async load(): Promise<WaterTexture> {
    const strip = await loadImage(`${BLOCK}water_still.png`);
    const count = Math.floor(strip.height / 16);
    const s = canvasOf(16, strip.height);
    s.ctx.drawImage(strip, 0, 0);
    const frames: ImageData[] = [];
    for (let i = 0; i < count; i++) frames.push(s.ctx.getImageData(0, i * 16, 16, 16));
    const { c, ctx } = canvasOf(16, 16);
    const water = new WaterTexture(c, ctx, frames);
    water.update(0);
    return water;
  }

  /** Minecraft animates water at 2 ticks (0.1 s) per frame. */
  update(seconds: number) {
    const next = Math.floor(seconds * 10) % this.frames.length;
    if (next === this.frame) return;
    this.frame = next;
    this.ctx.putImageData(this.frames[next], 0, 0);
    this.texture.needsUpdate = true;
  }
}

export type TextureSet = Map<string, THREE.Texture>;
/** Average colour (0–1 sRGB) of each texture, for distant low-detail terrain. */
export type AverageColors = Map<string, [number, number, number]>;

function averageOf(c: HTMLCanvasElement): [number, number, number] {
  const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 128) continue;
    r += d[i];
    g += d[i + 1];
    b += d[i + 2];
    n++;
  }
  n = Math.max(1, n) * 255;
  return [r / n, g / n, b / n];
}

export async function loadBlockTextures(): Promise<{ textures: TextureSet; averages: AverageColors }> {
  const keys = Object.keys(SOURCES);
  const canvases = await Promise.all(keys.map(buildCanvas));
  const textures: TextureSet = new Map();
  const averages: AverageColors = new Map();
  keys.forEach((k, i) => {
    textures.set(k, pixelTexture(canvases[i], true, !!SOURCES[k].cutout));
    averages.set(k, averageOf(canvases[i]));
  });
  return { textures, averages };
}

export async function loadImageData(src: string): Promise<ImageData> {
  const img = await loadImage(src);
  const { ctx } = canvasOf(img.width, img.height);
  ctx.drawImage(img, 0, 0);
  return ctx.getImageData(0, 0, img.width, img.height);
}
