import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { WorldView, type HoverInfo, type ShelfSlot, type Target } from "../world/WorldView";
import { LAYOUT } from "../world/world";
import type { PlayerProps } from "./Panel";
import { ShelfView } from "./ShelfView";
import { Hud } from "./Hud";
import { guiZoom, guiZoomFor, Tooltip, tooltipStyle } from "./Tooltip";

const SHELVES_PER_PAGE = LAYOUT.shelves.length;
/** How long the HUD stays up after the mouse stops moving. */
const HUD_IDLE_MS = 2500;

/**
 * Scenic: a hole through the monitor into a Minecraft world, with the jukebox
 * on a clifftop deck and your playlists as the bookshelves of a little library.
 */
export function ScenicPlayer({ open, state, error, library, shelf, onAction, onShelfClick, onCloseShelf, onPlay }: PlayerProps) {
  const [hover, setHover] = useState<HoverInfo>(null);
  const [page, setPage] = useState(0);
  const [hudVisible, setHudVisible] = useState(true);
  const [zoom, setZoom] = useState(guiZoom);
  const hudTimer = useRef(0);
  const portal = useRef<HTMLDivElement>(null);

  /** Show the HUD while the mouse is moving over the hole; let it fade when it rests or leaves. */
  const wakeHud = useCallback((ms = HUD_IDLE_MS) => {
    setHudVisible(true);
    window.clearTimeout(hudTimer.current);
    hudTimer.current = window.setTimeout(() => setHudVisible(false), ms);
  }, []);

  useEffect(() => {
    if (open) wakeHud();
  }, [open, wakeHud]);

  // The GUI scale follows the panel's real size. (Reading it once and then
  // waiting for "resize" events could miss the panel growing to full screen,
  // e.g. on waking from sleep, and leave the GUI at a quarter of its size.)
  useEffect(() => {
    const el = portal.current;
    const observer = el ? new ResizeObserver(() => setZoom(guiZoomFor(el.clientWidth, el.clientHeight))) : null;
    if (el) observer!.observe(el);
    return () => {
      observer?.disconnect();
      window.clearTimeout(hudTimer.current);
    };
  }, []);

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

  const onWorldClick = (target: Target) => {
    if (target.kind === "jukebox") return onAction("playpause");
    setHover(null);
    onShelfClick(onPage[target.index] ?? null);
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
      <Hud state={state} error={error} onAction={onAction} visible={hudVisible && !shelf} />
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
          onClose={onCloseShelf}
          onPlay={onPlay}
          onReconnect={() => void library.connect()}
        />
      )}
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
