/**
 * Minecraft's purple-bordered item tooltip. With a style it's placed by the
 * caller (following the mouse); without one, the standard player shows it when
 * its parent is hovered.
 */
export function Tooltip({
  title,
  lines = [],
  rare = false,
  style,
}: {
  title: string;
  lines?: string[];
  /** Aqua title, like Minecraft's music disc names. */
  rare?: boolean;
  style?: React.CSSProperties;
}) {
  return (
    <div className={`mc-tooltip${style ? " mc-tooltip--float" : ""}`} role="tooltip" style={style}>
      <div className={`mc-tooltip__title${rare ? " is-rare" : ""}`}>{title}</div>
      {lines.map((l) => (
        <div key={l} className="mc-tooltip__line">
          {l}
        </div>
      ))}
    </div>
  );
}

/**
 * Position a tooltip next to the mouse like the game does, flipping near edges.
 * The tooltip is drawn at the GUI scale (CSS zoom), which also scales these
 * offsets, so they're worked out in screen pixels and divided back down.
 */
export function tooltipStyle(x: number, y: number, width: number, height: number): React.CSSProperties {
  const z = guiZoom();
  const style: React.CSSProperties = {};
  if (x > width * 0.6) style.right = (width - x) / z + 10;
  else style.left = x / z + 14;
  if (y > height * 0.7) style.bottom = (height - y) / z + 6;
  else style.top = Math.max(4, y / z - 16);
  return style;
}

/**
 * Minecraft's automatic GUI scale: the biggest whole number that still leaves
 * 320×240 scaled pixels. The GUI is drawn for scale 2 (the normal panel), so
 * this returns the CSS zoom to apply on top of that.
 */
export function guiZoomFor(width: number, height: number) {
  const scale = Math.max(1, Math.min(Math.floor(width / 320), Math.floor(height / 240)));
  return scale / 2;
}

export function guiZoom() {
  return guiZoomFor(window.innerWidth, window.innerHeight);
}
