// Low-latency sound effects through Web Audio (decoded once, played instantly).

export const SOUNDS = {
  click: "/sounds/ui/click.wav",
  woodClick: "/sounds/ui/wood_click.wav",
  bookOpen: "/sounds/item/book/open_flip1.wav",
  bookClose: "/sounds/item/book/close_put1.wav",
  discInsert: "/sounds/block/chiseled_bookshelf/insert1.wav",
  discPickup: "/sounds/block/chiseled_bookshelf/pickup1.wav",
} as const;

const ctx = new AudioContext();
const buffers = new Map<string, Promise<AudioBuffer | null>>();

export function preload(url: string): Promise<AudioBuffer | null> {
  let buffer = buffers.get(url);
  if (!buffer) {
    buffer = fetch(url)
      .then((r) => r.arrayBuffer())
      .then((data) => ctx.decodeAudioData(data))
      .catch(() => null);
    buffers.set(url, buffer);
  }
  return buffer;
}

/** Play a sound. Call from inside a click handler so the browser allows audio. */
export function play(url: string, volume = 0.5): void {
  // Resume synchronously inside the user gesture, before any await.
  if (ctx.state === "suspended") void ctx.resume();
  void preload(url).then((buffer) => {
    if (!buffer) return;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = volume;
    source.connect(gain).connect(ctx.destination);
    source.start();
  });
}
