// Pixel-art icons for the playback buttons: "#" is a filled pixel.
export const ICONS = {
  play: ["#.....", "###...", "#####.", "######", "#####.", "###...", "#....."],
  pause: ["##.##", "##.##", "##.##", "##.##", "##.##", "##.##", "##.##"],
  next: ["#...#...#", "##..##..#", "###.###.#", "#########", "###.###.#", "##..##..#", "#...#...#"],
  previous: ["#...#...#", "#..##..##", "#.###.###", "#########", "#.###.###", "#..##..##", "#...#...#"],
};

/** Draws a pixel icon in the text colour, with Minecraft's 1px text shadow. */
export function PixelIcon({ rows, scale = 2 }: { rows: string[]; scale?: number }) {
  const w = rows[0].length;
  const h = rows.length;
  const pixels = rows.flatMap((row, y) =>
    [...row].map((c, x) => (c === "#" ? [x, y] : null)).filter((p): p is number[] => p !== null),
  );
  return (
    <svg width={(w + 1) * scale} height={(h + 1) * scale} viewBox={`0 0 ${w + 1} ${h + 1}`} shapeRendering="crispEdges" aria-hidden>
      {pixels.map(([x, y]) => (
        <rect key={`s${x},${y}`} x={x + 1} y={y + 1} width={1} height={1} fill="#3f3f3f" />
      ))}
      {pixels.map(([x, y]) => (
        <rect key={`p${x},${y}`} x={x} y={y} width={1} height={1} fill="currentColor" />
      ))}
    </svg>
  );
}
