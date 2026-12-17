const DISCS = [
  "11", "13", "5", "blocks", "bounce", "cat", "chirp", "creator", "creator_music_box", "far",
  "flurry", "lava_chicken", "mall", "mellohi", "otherside", "pigstep", "precipice", "relic",
  "stal", "strad", "tears", "wait", "ward",
];

/** The same song always gets the same music disc texture. */
export function discFor(trackId: string): string {
  let hash = 0;
  for (const ch of trackId) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  return `/textures/item/music_disc_${DISCS[Math.abs(hash) % DISCS.length]}.png`;
}
