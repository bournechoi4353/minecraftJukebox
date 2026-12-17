import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useSpotify, type SpotifyAction } from "../lib/useSpotify";
import { useLibrary } from "../lib/useLibrary";
import type { Playlist, Track } from "../lib/spotifyApi";
import { play, SOUNDS } from "../lib/sound";
import { Room } from "./Room";
import { ShelfView } from "./ShelfView";
import { NowPlaying } from "./NowPlaying";
import { Controls } from "./Controls";

type Direction = "down" | "up";

/** Must match the CSS slide transition. */
const CLOSE_MS = 160;

export function Panel() {
  const [direction, setDirection] = useState<Direction>("down");
  const [open, setOpen] = useState(false);
  const [shelf, setShelf] = useState<Playlist | null>(null);
  // Each open/close bumps this so a stale close timer can't hide a reopened panel.
  const generation = useRef(0);
  const shelfRef = useRef(shelf);
  shelfRef.current = shelf;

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
    const unOpen = listen<Direction>("panel:open", (e) => {
      generation.current++;
      setDirection(e.payload);
      setOpen(false);
      // Let the closed position paint first so the slide animates.
      window.setTimeout(() => setOpen(true), 16);
    });
    const unClose = listen("panel:close", close);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Esc backs out of a bookshelf first, then closes the panel.
      if (shelfRef.current) setShelf(null);
      else close();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      void unOpen.then((f) => f());
      void unClose.then((f) => f());
      window.removeEventListener("keydown", onKey);
    };
  }, [close]);

  const act = (action: SpotifyAction) => {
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

  const playTrack = async (track: Track) => {
    if (!shelf) return;
    play(SOUNDS.discInsert, 0.7);
    // Back to the room so you see the jukebox start up.
    setShelf(null);
    try {
      await invoke("spotify_play", { trackUri: track.uri, contextUri: shelf.uri });
    } finally {
      window.setTimeout(refresh, 300);
    }
  };

  const playing = state?.status === "playing";

  return (
    <div className={`drawer drawer--${direction}`}>
      <div className={`sheet${open ? " is-open" : ""}`}>
        <div className="mc-panel">
          <div className="mc-panel__title">Jukebox</div>
          {shelf ? (
            <ShelfView
              playlist={shelf}
              currentTrackUri={state?.trackId || null}
              onBack={() => {
                play(SOUNDS.click, 0.5);
                setShelf(null);
              }}
              onPlay={playTrack}
            />
          ) : (
            <Room
              playing={playing}
              artworkUrl={state?.artworkUrl ?? ""}
              library={library}
              onJukeboxClick={() => act("playpause")}
              onShelfClick={onShelfClick}
            />
          )}
          <NowPlaying state={state} error={error} />
          <Controls playing={playing} onAction={act} />
        </div>
      </div>
    </div>
  );
}
