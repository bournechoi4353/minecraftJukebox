import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useSpotify, type SpotifyAction } from "../lib/useSpotify";
import { useLibrary } from "../lib/useLibrary";
import type { Playlist, Track } from "../lib/spotifyApi";
import { play, SOUNDS } from "../lib/sound";
import { WorldView, type HoverInfo, type ShelfSlot, type Target } from "../world/WorldView";
import { LAYOUT } from "../world/world";
import { ShelfView } from "./ShelfView";
import { Hud } from "./Hud";
import { guiZoom, Tooltip, tooltipStyle } from "./Tooltip";

type Direction = "down" | "up";

/** Must match the CSS close transition. */
const CLOSE_MS = 160;
const SHELVES_PER_PAGE = LAYOUT.shelves.length;
/** How long the HUD stays up after the mouse stops moving. */
const HUD_IDLE_MS = 2500;

export function Panel() {
  const [direction, setDirection] = useState<Direction>("down");
  const [open, setOpen] = useState(false);
  const [shelf, setShelf] = useState<Playlist | null>(null);
  const [hover, setHover] = useState<HoverInfo>(null);
  const [page, setPage] = useState(0);
  const [hudVisible, setHudVisible] = useState(true);
  const [zoom, setZoom] = useState(guiZoom);
  const hudTimer = useRef(0);
  const portal = useRef<HTMLDivElement>(null);
  // Each open/close bumps this so a stale close timer can't hide a reopened panel.
  const generation = useRef(0);
  const shelfRef = useRef(shelf);
  shelfRef.current = shelf;

  const { state, error, control, refresh } = useSpotify(open);
  const library = useLibrary(open);

  /** Show the HUD while the mouse is moving over the hole; let it fade when it rests or leaves. */
  const wakeHud = useCallback((ms = HUD_IDLE_MS) => {
    setHudVisible(true);
    window.clearTimeout(hudTimer.current);
    hudTimer.current = window.setTimeout(() => setHudVisible(false), ms);
  }, []);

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
      // Let the closed state paint first so the opening animates.
      window.setTimeout(() => setOpen(true), 16);
      wakeHud();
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
      else void invoke<boolean>("fullscreen_state").then((full) => !full && close(), close);
    };
    const onResize = () => setZoom(guiZoom());
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      void unOpen.then((f) => f());
      void unClose.then((f) => f());
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [close, wakeHud]);

  // ---------- library → bookshelves ----------

  const pages = Math.max(1, Math.ceil(library.playlists.length / SHELVES_PER_PAGE));
  const currentPage = Math.min(page, pages - 1);
  const onPage = library.playlists.slice(currentPage * SHELVES_PER_PAGE, (currentPage + 1) * SHELVES_PER_PAGE);
  const ready = library.status === "ready";

  const shelves: ShelfSlot[] = useMemo(
    () =>
      Array.from({ length: SHELVES_PER_PAGE }, (_, i) => {
        const pl = onPage[i];
        if (!ready) return { look: "bookshelf" };
        return pl ? { look: "bookshelf", glint: pl.kind === "liked" } : { look: "empty" };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ready, onPage.map((p) => p.id + p.kind).join("|")],
  );

  const act = (action: SpotifyAction) => {
    play(SOUNDS.click, 0.5);
    void control(action);
  };

  const onWorldClick = (target: Target) => {
    if (target.kind === "jukebox") return act("playpause");
    const playlist = onPage[target.index] ?? null;
    if (playlist) {
      play(SOUNDS.bookOpen, 0.6);
      setHover(null);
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
    // Close the "chest" so you see the jukebox start up.
    setShelf(null);
    try {
      await invoke("spotify_play", { trackUri: track.uri, contextUri: shelf.uri });
    } finally {
      window.setTimeout(refresh, 300);
    }
  };

  const playing = state?.status === "playing";

  // ---------- tooltip for what the mouse points at ----------

  let tip: { title: string; lines: string[] } | null = null;
  if (hover && !shelf) {
    if (hover.target.kind === "jukebox") {
      tip = { title: "Jukebox", lines: [playing ? "Click to pause" : "Click to play"] };
    } else {
      const pl = onPage[hover.target.index];
      if (pl) tip = { title: pl.name, lines: [`${pl.trackCount} song${pl.trackCount === 1 ? "" : "s"}`] };
      else if (ready) tip = { title: "Empty Bookshelf", lines: [] };
      else tip = { title: "Bookshelf", lines: statusLines(library.status, library.error) };
    }
  }
  const box = portal.current?.getBoundingClientRect();

  const chat = chatMessage(library.status, library.error);

  return (
    <div className={`drawer drawer--${direction}`}>
      <div className={`sheet${open ? " is-open" : ""}`}>
        <div
          className="portal"
          ref={portal}
          style={{ "--gui-zoom": zoom } as React.CSSProperties}
          onPointerMove={() => wakeHud()}
          onPointerLeave={() => wakeHud(600)}
        >
          <WorldView
            active={open}
            playing={playing}
            artworkUrl={state?.artworkUrl ?? ""}
            shelves={shelves}
            onHover={setHover}
            onClick={onWorldClick}
          />
          <Hud state={state} error={error} onAction={act} visible={hudVisible && !shelf} />
          {chat && <div className="chat">{chat}</div>}

          {pages > 1 && !shelf && (
            <div className={`pager${hudVisible ? "" : " is-idle"}`}>
              <button className="mc-gui-button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>
                &lt;
              </button>
              <span className="pager__label">
                {currentPage + 1}/{pages}
              </span>
              <button className="mc-gui-button" disabled={currentPage === pages - 1} onClick={() => setPage(currentPage + 1)}>
                &gt;
              </button>
            </div>
          )}

          {tip && hover && box && (
            <Tooltip title={tip.title} lines={tip.lines} style={tooltipStyle(hover.x, hover.y, box.width, box.height)} />
          )}

          {shelf && (
            <ShelfView
              playlist={shelf}
              currentTrackUri={state?.trackId || null}
              onClose={() => {
                play(SOUNDS.click, 0.5);
                setShelf(null);
              }}
              onPlay={playTrack}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function statusLines(status: string, error: string | null): string[] {
  switch (status) {
    case "loggedOut":
      return ["Click to connect Spotify"];
    case "loggingIn":
      return ["Finish logging in in your browser"];
    case "loading":
      return ["Loading your playlists…"];
    case "error":
      return [error ?? "Something went wrong", "Click to try again"];
    default:
      return [];
  }
}

/** Status shown like a chat message in the corner. */
function chatMessage(status: string, error: string | null): string | null {
  if (status === "loggedOut") return "Click a bookshelf to connect Spotify";
  if (status === "loggingIn") return "Log in to Spotify in your browser…";
  if (status === "error") return error ?? "Something went wrong";
  return null;
}
