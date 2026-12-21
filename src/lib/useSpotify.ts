import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

export type SpotifyStatus = "notRunning" | "stopped" | "playing" | "paused";

export type SpotifyState = {
  status: SpotifyStatus;
  trackId: string;
  title: string;
  artist: string;
  album: string;
  artworkUrl: string;
  durationMs: number;
  positionSecs: number;
};

export type SpotifyAction = "playpause" | "next" | "previous";

const POLL_MS = 1000;

/** What to tell the user when talking to the Spotify app fails. */
export function friendlyError(error: string): string {
  // -1743: the user hasn't allowed us to control Spotify yet.
  if (error.includes("-1743") || error.toLowerCase().includes("not authorized")) {
    return "Allow control in System Settings › Privacy › Automation";
  }
  return "Couldn't reach Spotify";
}

/** Polls the Spotify app while `active` (the panel is open). */
export function useSpotify(active: boolean) {
  const [state, setState] = useState<SpotifyState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      setState(await invoke<SpotifyState>("spotify_state"));
      setError(null);
    } catch (e) {
      setError(String(e));
    } finally {
      inFlight.current = false;
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    void refresh();
    const id = window.setInterval(refresh, POLL_MS);
    return () => window.clearInterval(id);
  }, [active, refresh]);

  const control = useCallback(
    async (action: SpotifyAction) => {
      try {
        await invoke("spotify_control", { action });
      } catch (e) {
        setError(String(e));
      }
      window.setTimeout(refresh, 200);
    },
    [refresh],
  );

  return { state, error, control, refresh };
}
