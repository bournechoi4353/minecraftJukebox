// A bookshelf's music discs in inventory slots. Click a disc to play it; drag
// it to another slot to move the song there in the playlist. While you carry a
// disc it follows the mouse like a held item and the others make room for it.

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Track } from "../lib/spotifyApi";
import { discFor } from "../lib/discs";
import { play, SOUNDS } from "../lib/sound";

/** How far (px) the mouse must move with the button down before it's a drag, not a click. */
const DRAG_START_PX = 5;
/** Carrying a disc this close to the top or bottom edge scrolls the grid. */
const EDGE_PX = 24;
const SCROLL_SPEED = 6;

type Drag = { from: number; to: number; x: number; y: number };

type DiscGridProps = {
  tracks: Track[] | null;
  columns: number;
  minRows: number;
  className: string;
  loadingClassName: string;
  currentTrackUri: string | null;
  onPlay: (track: Track) => void;
  /** Moves the song shown at `from` to `to`; null when this shelf can't be rearranged. */
  onMove: ((from: number, to: number) => void) | null;
  /** Someone tried to drag a disc on a shelf that can't be rearranged. */
  onRefuse: () => void;
  onHover: (hover: { track: Track; x: number; y: number } | null) => void;
  /** On-screen size of the carried disc (the GUI may be zoomed). */
  heldSize?: number;
};

export function DiscGrid({
  tracks,
  columns,
  minRows,
  className,
  loadingClassName,
  currentTrackUri,
  onPlay,
  onMove,
  onRefuse,
  onHover,
  heldSize = 32,
}: DiscGridProps) {
  const grid = useRef<HTMLDivElement>(null);
  const [drag, setDragState] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const press = useRef<{ index: number; x: number; y: number; moved: boolean } | null>(null);
  const swallowClick = useRef(false);
  const latest = useRef({ tracks, onMove, onRefuse, onHover });
  latest.current = { tracks, onMove, onRefuse, onHover };

  const setDrag = (d: Drag | null) => {
    dragRef.current = d;
    setDragState(d);
  };

  /** The slot under the mouse (where a carried disc would go), or null off the grid. */
  const slotAt = (x: number, y: number): number | null => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-slot]");
    if (!el || !grid.current?.contains(el)) return null;
    const count = latest.current.tracks?.length ?? 0;
    return Math.min(Number(el.dataset.slot), count - 1);
  };

  useEffect(() => {
    let raf = 0;
    const retarget = (x: number, y: number) => {
      const d = dragRef.current;
      if (!d) return;
      // Off the grid, the disc goes back where it came from.
      const to = slotAt(x, y) ?? d.from;
      if (to !== d.to || x !== d.x || y !== d.y) setDrag({ ...d, to, x, y });
    };
    // Carrying a disc near the top or bottom scrolls the rest into reach.
    const autoScroll = () => {
      const d = dragRef.current;
      const g = grid.current;
      if (!d || !g) return;
      const r = g.getBoundingClientRect();
      const dy = d.y < r.top + EDGE_PX ? -SCROLL_SPEED : d.y > r.bottom - EDGE_PX ? SCROLL_SPEED : 0;
      if (dy && d.x > r.left && d.x < r.right) {
        g.scrollTop += dy;
        retarget(d.x, d.y);
      }
      raf = requestAnimationFrame(autoScroll);
    };

    const onPointerMove = (e: PointerEvent) => {
      const p = press.current;
      if (!p) return;
      if (!p.moved) {
        if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < DRAG_START_PX) return;
        p.moved = true;
        if (!latest.current.onMove) {
          latest.current.onRefuse();
          return;
        }
        play(SOUNDS.discPickup, 0.6);
        latest.current.onHover(null);
        setDrag({ from: p.index, to: p.index, x: e.clientX, y: e.clientY });
        raf = requestAnimationFrame(autoScroll);
      }
      retarget(e.clientX, e.clientY);
    };

    const end = (commit: boolean) => {
      const p = press.current;
      press.current = null;
      cancelAnimationFrame(raf);
      if (!p) return;
      if (p.moved) {
        // The click that follows this release isn't a "play".
        swallowClick.current = true;
        window.setTimeout(() => (swallowClick.current = false), 0);
      }
      const d = dragRef.current;
      if (!d) return;
      setDrag(null);
      if (commit && d.to !== d.from && latest.current.onMove) {
        play(SOUNDS.discInsert, 0.6);
        latest.current.onMove(d.from, d.to);
      } else {
        play(SOUNDS.discInsert, 0.35);
      }
    };
    const onPointerUp = () => end(true);
    const onPointerCancel = () => end(false);
    // Esc puts the disc back (and stops the shelf from closing).
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && press.current) {
        e.stopPropagation();
        end(false);
      }
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("keydown", onKey, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("keydown", onKey, true);
    };
  }, []);

  const count = tracks?.length ?? 0;
  const slotCount = Math.max(minRows * columns, Math.ceil(count / columns) * columns);
  // While a disc is carried, the others close up behind it and open a gap where it would land.
  const order = Array.from({ length: count }, (_, i) => i);
  if (drag) {
    order.splice(drag.from, 1);
    order.splice(drag.to, 0, drag.from);
  }
  const held = drag && tracks ? tracks[drag.from] : null;

  return (
    <div
      className={`${className}${drag ? " is-dragging" : ""}`}
      ref={grid}
      onMouseLeave={() => !dragRef.current && onHover(null)}
    >
      {Array.from({ length: slotCount }, (_, i) => {
        if (drag && i === drag.to) return <div key="gap" data-slot={i} className="slot slot--gap" />;
        const index = order[i];
        const track = index === undefined ? undefined : tracks?.[index];
        if (!track) return <div key={`empty-${i}`} data-slot={i} className="slot slot--empty" />;
        const playing = track.uri === currentTrackUri;
        return (
          <button
            key={`${track.id}-${index}`}
            data-slot={i}
            className={`slot${playing ? " glint" : ""}`}
            onPointerDown={(e) => {
              if (e.button === 0) press.current = { index: i, x: e.clientX, y: e.clientY, moved: false };
            }}
            onClick={() => {
              if (!swallowClick.current) onPlay(track);
            }}
            onMouseMove={(e) => {
              if (dragRef.current || !grid.current) return;
              onHover({ track, x: e.clientX, y: e.clientY });
            }}
            aria-label={`${track.name} by ${track.artists}`}
          >
            <img src={discFor(track.id)} width={32} height={32} alt="" draggable={false} />
          </button>
        );
      })}
      {!tracks && <div className={loadingClassName}>Loading discs…</div>}
      {drag &&
        held &&
        createPortal(
          <img
            className="held-disc"
            src={discFor(held.id)}
            alt=""
            draggable={false}
            style={{ left: drag.x - heldSize / 2, top: drag.y - heldSize / 2, width: heldSize, height: heldSize }}
          />,
          document.body,
        )}
    </div>
  );
}
