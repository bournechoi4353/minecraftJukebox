// Block types used by the jukebox world, with Minecraft's textures per face.

export const B = {
  Air: 0,
  Stone: 1,
  Dirt: 2,
  Grass: 3,
  Sand: 4,
  Gravel: 5,
  OakPlanks: 6,
  OakLog: 7,
  OakLogX: 8, // oak log lying along the x axis (beams)
  OakLeaves: 9,
  Bookshelf: 10,
  Jukebox: 11,
  Water: 12,
  Cobblestone: 13,
  SprucePlanks: 14,
  Andesite: 15,
  Sandstone: 16,
  Glass: 17,
  ShortGrass: 18,
  Poppy: 19,
  Dandelion: 20,
  OakFence: 21,
  BirchLog: 22,
  BirchLeaves: 23,
  SpruceLog: 24,
  Snow: 25,
  SnowyGrass: 26,
  CherryLog: 27,
  CherryLeaves: 28,
  PinkPetals: 29,
  TallGrassLower: 30,
  TallGrassUpper: 31,
  Fern: 32,
  OxeyeDaisy: 33,
  Cornflower: 34,
  Allium: 35,
  AzureBluet: 36,
  SpruceLeaves: 37,
  SpruceFence: 38,
  StrippedSpruceLog: 39,
  DarkOakPlanks: 40,
  DarkOakLog: 41,
  Calcite: 42,
  Tuff: 43,
  CoarseDirt: 44,
  Podzol: 45,
  MossyCobblestone: 46,
  StoneBricks: 47,
  SpruceLogX: 48,
  LilyOfTheValley: 49,
  RoseBushLower: 50,
  RoseBushUpper: 51,
} as const;

export type RenderKind =
  | "cube" // full opaque cube
  | "cutout" // full cube with see-through pixels (leaves, glass)
  | "cross" // plants: two crossed quads
  | "carpet" // flat on the ground (pink petals)
  | "fence"
  | "water";

export type BlockDef = {
  kind: RenderKind;
  /** Texture keys (see textures.ts) for top / bottom / sides. */
  top: string;
  bottom: string;
  side: string;
  /** For logs lying on their side: texture for faces that point along x. */
  sideX?: string;
  /** Hides the faces of neighbouring blocks and blocks skylight. */
  opaque: boolean;
  /** Sways in the wind (leaves, grass, flowers). */
  wave?: boolean;
};

const cube = (top: string, side = top, bottom = top): BlockDef => ({
  kind: "cube",
  top,
  bottom,
  side,
  opaque: true,
});
const leaves = (t: string): BlockDef => ({ kind: "cutout", top: t, bottom: t, side: t, opaque: false, wave: true });
const plant = (t: string): BlockDef => ({ kind: "cross", top: t, bottom: t, side: t, opaque: false, wave: true });

export const BLOCKS: Record<number, BlockDef> = {
  [B.Stone]: cube("stone"),
  [B.Dirt]: cube("dirt"),
  [B.Grass]: cube("grass_block_top", "grass_block_side", "dirt"),
  [B.Sand]: cube("sand"),
  [B.Gravel]: cube("gravel"),
  [B.OakPlanks]: cube("oak_planks"),
  [B.OakLog]: cube("oak_log_top", "oak_log"),
  // Lying along x: the ring texture faces ±x, bark everywhere else (rotated).
  [B.OakLogX]: { ...cube("oak_log_r", "oak_log_r", "oak_log_r"), sideX: "oak_log_top" },
  [B.OakLeaves]: leaves("oak_leaves"),
  [B.Bookshelf]: cube("oak_planks", "bookshelf"),
  [B.Jukebox]: cube("jukebox_top", "jukebox_side", "jukebox_side"),
  [B.Water]: { kind: "water", top: "water", bottom: "water", side: "water", opaque: false },
  [B.Cobblestone]: cube("cobblestone"),
  [B.SprucePlanks]: cube("spruce_planks"),
  [B.Andesite]: cube("andesite"),
  [B.Sandstone]: cube("sandstone_top", "sandstone", "sandstone_top"),
  [B.Glass]: { kind: "cutout", top: "glass", bottom: "glass", side: "glass", opaque: false },
  [B.ShortGrass]: plant("short_grass"),
  [B.Poppy]: plant("poppy"),
  [B.Dandelion]: plant("dandelion"),
  [B.OakFence]: { kind: "fence", top: "oak_planks", bottom: "oak_planks", side: "oak_planks", opaque: false },
  [B.BirchLog]: cube("birch_log_top", "birch_log"),
  [B.BirchLeaves]: leaves("birch_leaves"),
  [B.SpruceLog]: cube("spruce_log_top", "spruce_log"),
  [B.Snow]: cube("snow"),
  [B.SnowyGrass]: cube("snow", "grass_block_snow", "dirt"),
  [B.CherryLog]: cube("cherry_log_top", "cherry_log"),
  [B.CherryLeaves]: leaves("cherry_leaves"),
  [B.PinkPetals]: { kind: "carpet", top: "pink_petals", bottom: "pink_petals", side: "pink_petals", opaque: false },
  [B.TallGrassLower]: plant("tall_grass_bottom"),
  [B.TallGrassUpper]: plant("tall_grass_top"),
  [B.Fern]: plant("fern"),
  [B.OxeyeDaisy]: plant("oxeye_daisy"),
  [B.Cornflower]: plant("cornflower"),
  [B.Allium]: plant("allium"),
  [B.AzureBluet]: plant("azure_bluet"),
  [B.SpruceLeaves]: leaves("spruce_leaves"),
  [B.SpruceFence]: { kind: "fence", top: "spruce_planks", bottom: "spruce_planks", side: "spruce_planks", opaque: false },
  [B.StrippedSpruceLog]: cube("stripped_spruce_log_top", "stripped_spruce_log"),
  [B.DarkOakPlanks]: cube("dark_oak_planks"),
  [B.DarkOakLog]: cube("dark_oak_log_top", "dark_oak_log"),
  [B.Calcite]: cube("calcite"),
  [B.Tuff]: cube("tuff"),
  [B.CoarseDirt]: cube("coarse_dirt"),
  [B.Podzol]: cube("podzol_top", "podzol_side", "dirt"),
  [B.MossyCobblestone]: cube("mossy_cobblestone"),
  [B.StoneBricks]: cube("stone_bricks"),
  [B.SpruceLogX]: { ...cube("spruce_log_r", "spruce_log_r", "spruce_log_r"), sideX: "spruce_log_top" },
  [B.LilyOfTheValley]: plant("lily_of_the_valley"),
  [B.RoseBushLower]: plant("rose_bush_bottom"),
  [B.RoseBushUpper]: plant("rose_bush_top"),
};

/** Blocks the mouse can't target (you click through them). */
export function isPassable(id: number): boolean {
  if (id === B.Air || id === B.Water) return true;
  const kind = BLOCKS[id]?.kind;
  return kind === "cross" || kind === "carpet";
}
