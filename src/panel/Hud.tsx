// The in-game HUD, at GUI scale 2: the action-bar "Now Playing" message and
// the hotbar (playback controls).

import { useEffect, useState } from "react";
import type { SpotifyAction, SpotifyState } from "../lib/useSpotify";
import { discFor } from "../lib/discs";

function friendlyError(error: string): string {
  if (error.includes("-1743") || error.toLowerCase().includes("not authorized")) {
    return "Allow control in System Settings › Privacy › Automation";
  }
  return "Couldn't reach Spotify";
}

// ---------- pixel icons for the hotbar ----------

const ICONS = {
  play: ["#.....", "###...", "#####.", "######", "#####.", "###...", "#....."],
  pause: ["##.##", "##.##", "##.##", "##.##", "##.##", "##.##", "##.##"],
  next: ["#...#...#", "##..##..#", "###.###.#", "#########", "###.###.#", "##..##..#", "#...#...#"],
  previous: ["#...#...#", "#..##..##", "#.###.###", "#########", "#.###.###", "#..##..##", "#...#...#"],
};

function PixelIcon({ rows, scale = 2 }: { rows: string[]; scale?: number }) {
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
        <rect key={`p${x},${y}`} x={x} y={y} width={1} height={1} fill="#fff" />
      ))}
    </svg>
  );
}

// ---------- HUD ----------

type HudProps = {
  state: SpotifyState | null;
  error: string | null;
  onAction: (action: SpotifyAction) => void;
  /** False while the mouse is away: the hole shows just the world, like pressing F1. */
  visible: boolean;
};

/** Like the game's record message: "Now Playing" shows for a few seconds when the track changes. */
function useAnnouncement(key: string): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!key) return;
    setShown(true);
    const id = window.setTimeout(() => setShown(false), 3500);
    return () => window.clearTimeout(id);
  }, [key]);
  return shown;
}

export function Hud({ state, error, onAction, visible }: HudProps) {
  const playing = state?.status === "playing";
  const hasTrack = state?.status === "playing" || state?.status === "paused";
  const [hoverSlot, setHoverSlot] = useState<number | null>(null);

  let message: { text: string; rainbow: boolean } | null = null;
  if (error) message = { text: friendlyError(error), rainbow: false };
  else if (!state) message = null;
  else if (state.status === "notRunning") message = { text: "Spotify is closed · press play to open it", rainbow: false };
  else if (state.status === "stopped") message = { text: "No disc in the jukebox", rainbow: false };
  else
    message = {
      text: `${state.status === "paused" ? "Paused" : "Now Playing"}: ${state.artist} - ${state.title}`,
      rainbow: playing,
    };

  const slots: { slot: number; label: string; action: SpotifyAction; icon: string[] }[] = [
    { slot: 3, label: "Previous Track", action: "previous", icon: ICONS.previous },
    { slot: 4, label: playing ? "Pause" : "Play", action: "playpause", icon: playing ? ICONS.pause : ICONS.play },
    { slot: 5, label: "Next Track", action: "next", icon: ICONS.next },
  ];
  const selected = hoverSlot ?? 4;
  const heldName = hoverSlot !== null ? slots.find((s) => s.slot === hoverSlot)?.label : null;
  const announced = useAnnouncement(state && hasTrack ? `${state.trackId}|${state.status}` : "");
  const showMessage = !!message && (visible || announced || !!error);

  return (
    <div className={`hud${visible ? "" : " is-idle"}`}>
      {message && (
        <div className={`action-bar${message.rainbow ? " is-rainbow" : ""}${showMessage ? "" : " is-hidden"}`}>{message.text}</div>
      )}
      {heldName && <div className="held-name">{heldName}</div>}

      <div className="hotbar">
        <div className="hotbar__selection" style={{ left: selected * 40 - 2 }} />
        {hasTrack && state && (
          <img className="hotbar__item" style={{ left: 6 }} src={discFor(state.trackId)} width={32} height={32} alt="" />
        )}
        {slots.map((s) => (
          <button
            key={s.slot}
            className="hotbar__button"
            style={{ left: s.slot * 40 + 6 }}
            aria-label={s.label}
            onMouseEnter={() => setHoverSlot(s.slot)}
            onMouseLeave={() => setHoverSlot(null)}
            onClick={() => onAction(s.action)}
          >
            <PixelIcon rows={s.icon} />
          </button>
        ))}
      </div>
    </div>
  );
}
