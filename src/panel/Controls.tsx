import type { SpotifyAction } from "../lib/useSpotify";

// Pixel-art icons: "#" is a filled pixel.
const ICONS = {
  play: ["#.....", "###...", "#####.", "######", "#####.", "###...", "#....."],
  pause: ["##.##", "##.##", "##.##", "##.##", "##.##", "##.##", "##.##"],
  next: ["#...#...#", "##..##..#", "###.###.#", "#########", "###.###.#", "##..##..#", "#...#...#"],
  previous: ["#...#...#", "#..##..##", "#.###.###", "#########", "#.###.###", "#..##..##", "#...#...#"],
};

/** Draws a pixel icon with Minecraft's 1px text shadow. */
function PixelIcon({ rows, scale = 2 }: { rows: string[]; scale?: number }) {
  const w = rows[0].length;
  const h = rows.length;
  const pixels = rows.flatMap((row, y) =>
    [...row].map((c, x) => (c === "#" ? [x, y] : null)).filter((p): p is number[] => p !== null),
  );
  return (
    <svg
      width={(w + 1) * scale}
      height={(h + 1) * scale}
      viewBox={`0 0 ${w + 1} ${h + 1}`}
      shapeRendering="crispEdges"
      aria-hidden
    >
      {pixels.map(([x, y]) => (
        <rect key={`s${x},${y}`} x={x + 1} y={y + 1} width={1} height={1} fill="#3f3f3f" />
      ))}
      {pixels.map(([x, y]) => (
        <rect key={`p${x},${y}`} x={x} y={y} width={1} height={1} fill="currentColor" />
      ))}
    </svg>
  );
}

type ControlsProps = {
  playing: boolean;
  onAction: (action: SpotifyAction) => void;
};

export function Controls({ playing, onAction }: ControlsProps) {
  return (
    <div className="controls">
      <button className="mc-gui-button" onClick={() => onAction("previous")} aria-label="Previous">
        <PixelIcon rows={ICONS.previous} />
      </button>
      <button
        className="mc-gui-button mc-gui-button--wide"
        onClick={() => onAction("playpause")}
        aria-label={playing ? "Pause" : "Play"}
      >
        <PixelIcon rows={playing ? ICONS.pause : ICONS.play} />
        <span>{playing ? "Pause" : "Play"}</span>
      </button>
      <button className="mc-gui-button" onClick={() => onAction("next")} aria-label="Next">
        <PixelIcon rows={ICONS.next} />
      </button>
    </div>
  );
}
