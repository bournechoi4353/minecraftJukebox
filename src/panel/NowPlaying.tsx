import { useEffect, useState } from "react";
import type { SpotifyState } from "../lib/useSpotify";

function formatTime(secs: number): string {
  const s = Math.max(0, Math.floor(secs));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function friendlyError(error: string): string {
  // -1743: the user hasn't allowed us to control Spotify yet.
  if (error.includes("-1743") || error.toLowerCase().includes("not authorized")) {
    return "Allow control in System Settings › Privacy › Automation";
  }
  return "Couldn't reach Spotify";
}

/** Minecraft's "Now Playing" action-bar line, plus an XP-bar style progress bar. */
export function NowPlaying({ state, error }: { state: SpotifyState | null; error: string | null }) {
  const position = useLivePosition(state);

  if (error) return <div className="now-playing now-playing--muted">{friendlyError(error)}</div>;
  if (!state) return <div className="now-playing now-playing--muted">Loading…</div>;
  if (state.status === "notRunning")
    return <div className="now-playing now-playing--muted">Spotify is closed · press play to open it</div>;
  if (state.status === "stopped")
    return <div className="now-playing now-playing--muted">No disc in the jukebox</div>;

  const duration = state.durationMs / 1000;
  const progress = duration > 0 ? Math.min(1, position / duration) : 0;
  const paused = state.status === "paused";

  return (
    <div className="now-playing">
      <div className={`now-playing__text${paused ? " is-paused" : ""}`}>
        {paused ? "Paused: " : "Now Playing: "}
        {state.artist} - {state.title}
      </div>
      <div className="xp">
        <span className="xp__time">{formatTime(position)}</span>
        <div className="xp__bar">
          <div className="xp__fill" style={{ width: `${progress * 100}%` }} />
        </div>
        <span className="xp__time">{formatTime(duration)}</span>
      </div>
    </div>
  );
}

/** Advances the playback position between 1-second polls so the bar moves smoothly. */
function useLivePosition(state: SpotifyState | null): number {
  const [position, setPosition] = useState(state?.positionSecs ?? 0);

  useEffect(() => {
    if (!state) return;
    const base = state.positionSecs;
    setPosition(base);
    if (state.status !== "playing") return;
    const start = performance.now();
    const id = window.setInterval(() => {
      setPosition(base + (performance.now() - start) / 1000);
    }, 250);
    return () => window.clearInterval(id);
  }, [state]);

  return position;
}
