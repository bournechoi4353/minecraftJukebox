// The drop-down panel. It shows one of two players: the standard one (a
// compact Minecraft GUI) or Scenic (the 3D world through a hole in the
// monitor). The windowed panel shows whichever you picked; full screen is
// always Scenic. This shell keeps what both share: opening and closing,
// keyboard shortcuts, Spotify, and the open bookshelf.

import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useSpotify, type SpotifyAction, type SpotifyState } from "../lib/useSpotify";
import { useLibrary } from "../lib/useLibrary";
import type { Playlist, Track } from "../lib/spotifyApi";
import { play, SOUNDS } from "../lib/sound";
import { StandardPlayer } from "./StandardPlayer";
import { ScenicPlayer } from "./ScenicPlayer";

type Direction = "down" | "up";
type PanelMode = { fullscreen: boolean; scenic: boolean };

/** Must match the CSS close transitions. */
const CLOSE_MS = 160;

/** What both players get. */
export type PlayerProps = {
  open: boolean;
  state: SpotifyState | null;
  error: string | null;
  library: ReturnType<typeof useLibrary>;
  /** The bookshelf (playlist) that's open, if any. */
  shelf: Playlist | null;
  onAction: (action: SpotifyAction) => void;
  /** A bookshelf was clicked: open its playlist, or connect Spotify if it's empty. */
  onShelfClick: (playlist: Playlist | null) => void;
  onCloseShelf: () => void;
  onPlay: (track: Track) => void;
};

export function Panel() {
  const [direction, setDirection] = useState<Direction>("down");
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<PanelMode>({ fullscreen: false, scenic: false });
  const [shelf, setShelf] = useState<Playlist | null>(null);
  // Each open/close bumps this so a stale close timer can't hide a reopened panel.
  const generation = useRef(0);
  const shelfRef = useRef(shelf);
  shelfRef.current = shelf;
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const { state, error, control, refresh } = useSpotify(open);
  const library = useLibrary(open);

  const close = useCallback(() => {
    const gen = ++generation.current;
    setOpen(false);
    window.setTimeout(() => {
      if (generation.current === gen) void getCurrentWindow().hide();
    }, CLOSE_MS);
  }, []);

  useEffect(() => {
    void invoke<PanelMode | null>("panel_mode").then((m) => m && setMode(m), () => {});
    const unMode = listen<PanelMode>("panel:mode", (e) => setMode(e.payload));
    const unOpen = listen<Direction>("panel:open", (e) => {
      generation.current++;
      setDirection(e.payload);
      setOpen(false);
      // Let the closed state paint first so the opening animates.
      window.setTimeout(() => setOpen(true), 16);
    });
    const unClose = listen("panel:close", close);
    const onKey = (e: KeyboardEvent) => {
      // F11 like the game (fn+F11 on most Macs), or the usual Mac shortcut ⌃⌘F.
      if (e.key === "F11" || (e.key.toLowerCase() === "f" && e.metaKey && e.ctrlKey)) {
        e.preventDefault();
        void invoke("toggle_fullscreen");
        return;
      }
      if (e.key !== "Escape") return;
      // Esc closes an open bookshelf first (like closing a chest), then the
      // panel, except in full screen, which stays until you leave it.
      if (shelfRef.current) setShelf(null);
      else if (!modeRef.current.fullscreen) close();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      void unMode.then((f) => f());
      void unOpen.then((f) => f());
      void unClose.then((f) => f());
      window.removeEventListener("keydown", onKey);
    };
  }, [close]);

  const onAction = (action: SpotifyAction) => {
    play(SOUNDS.click, 0.5);
    void control(action);
  };

  const onShelfClick = (playlist: Playlist | null) => {
    if (playlist) {
      play(SOUNDS.bookOpen, 0.6);
      setShelf(playlist);
    } else if (!library.connected) {
      play(SOUNDS.click, 0.5);
      void library.connect();
    } else if (library.status === "error") {
      play(SOUNDS.click, 0.5);
      void library.reload();
    }
  };

  const onCloseShelf = () => {
    play(SOUNDS.click, 0.5);
    setShelf(null);
  };

  const onPlay = async (track: Track) => {
    if (!shelf) return;
    play(SOUNDS.discInsert, 0.7);
    // Close the shelf so you see the jukebox start up.
    setShelf(null);
    try {
      await invoke("spotify_play", { trackUri: track.uri, contextUri: shelf.uri });
    } finally {
      window.setTimeout(refresh, 300);
    }
  };

  const props: PlayerProps = { open, state, error, library, shelf, onAction, onShelfClick, onCloseShelf, onPlay };
  const style = mode.scenic ? "scenic" : "standard";

  return (
    <div className={`drawer drawer--${direction} drawer--${style}`}>
      <div className={`sheet${open ? " is-open" : ""}`}>
        {/* The 3D world is only built while it's showing. */}
        {mode.scenic ? <ScenicPlayer {...props} /> : <StandardPlayer {...props} />}
      </div>
    </div>
  );
}
