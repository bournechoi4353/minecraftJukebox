/** Minecraft's purple-bordered item tooltip. */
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
    <div className="mc-tooltip" role="tooltip" style={style}>
      <div className={`mc-tooltip__title${rare ? " is-rare" : ""}`}>{title}</div>
      {lines.map((l) => (
        <div key={l} className="mc-tooltip__line">
          {l}
        </div>
      ))}
    </div>
  );
}

/** Position a tooltip next to the mouse like the game does, flipping near edges. */
export function tooltipStyle(x: number, y: number, width: number, height: number): React.CSSProperties {
  const style: React.CSSProperties = {};
  if (x > width * 0.6) style.right = width - x + 10;
  else style.left = x + 14;
  if (y > height * 0.7) style.bottom = height - y + 6;
  else style.top = Math.max(4, y - 16);
  return style;
}
