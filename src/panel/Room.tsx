import { useEffect, useRef, useState } from "react";
import type { Playlist } from "../lib/spotifyApi";
import type { LibraryStatus } from "../lib/useLibrary";

const TEX = {
  planks: "/textures/block/oak_planks.png",
  stone: "/textures/block/stone.png",
  bookshelf: "/textures/block/bookshelf.png",
  emptyShelf: "/textures/block/chiseled_bookshelf_empty.png",
};

/** Each bookshelf wall is 2 blocks wide and 4 tall; one block per playlist. */
const BLOCKS_PER_SHELF = 8;
const BLOCKS_PER_PAGE = BLOCKS_PER_SHELF * 2;

/** One block on screen: 16px textures at 3x. */
const BLOCK = 48;
const ART_PX = 24;

/**
 * A grid of texture tiles as separate <img>s. WebKit blurs scaled-up
 * *repeating* backgrounds even with image-rendering: pixelated, so tiling
 * with real images is the reliable way to keep blocks sharp.
 */
function Tiles({
  src,
  cols,
  rows,
  size = BLOCK,
  className = "",
}: {
  src: string;
  cols: number;
  rows: number;
  size?: number;
  className?: string;
}) {
  return (
    <div
      className={`tiles ${className}`}
      style={{ gridTemplateColumns: `repeat(${cols}, ${size}px)`, gridAutoRows: `${size}px` }}
    >
      {Array.from({ length: cols * rows }, (_, i) => (
        <img key={i} src={src} width={size} height={size} alt="" draggable={false} />
      ))}
    </div>
  );
}

export type LibraryView = {
  connected: boolean;
  playlists: Playlist[];
  status: LibraryStatus;
  error: string | null;
};

type RoomProps = {
  playing: boolean;
  artworkUrl: string;
  library: LibraryView;
  onJukeboxClick: () => void;
  onShelfClick: (playlist: Playlist | null) => void;
};

/** The little room: bookshelves on both sides, album art on the wall, jukebox in the middle. */
export function Room({ playing, artworkUrl, library, onJukeboxClick, onShelfClick }: RoomProps) {
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(library.playlists.length / BLOCKS_PER_PAGE));
  const current = Math.min(page, pages - 1);
  const onPage = library.playlists.slice(current * BLOCKS_PER_PAGE, (current + 1) * BLOCKS_PER_PAGE);
  const slots = Array.from({ length: BLOCKS_PER_PAGE }, (_, i) => onPage[i] ?? null);

  return (
    <div className="room">
      <Tiles className="room__wall" src={TEX.planks} cols={10} rows={6} />
      <Tiles className="room__floor" src={TEX.stone} cols={10} rows={1} />
      <Bookshelf side="left" slots={slots.slice(0, BLOCKS_PER_SHELF)} library={library} onClick={onShelfClick} />
      <Bookshelf side="right" slots={slots.slice(BLOCKS_PER_SHELF)} library={library} onClick={onShelfClick} />
      {pages > 1 && (
        <>
          <button
            className="mc-gui-button mc-gui-button--tiny room__page room__page--prev"
            disabled={current === 0}
            onClick={() => setPage(current - 1)}
            aria-label="Previous playlists"
          >
            &lt;
          </button>
          <button
            className="mc-gui-button mc-gui-button--tiny room__page room__page--next"
            disabled={current === pages - 1}
            onClick={() => setPage(current + 1)}
            aria-label="More playlists"
          >
            &gt;
          </button>
        </>
      )}
      <StatusBanner library={library} />
      <Painting url={artworkUrl} />
      <Jukebox playing={playing} onClick={onJukeboxClick} />
      <NoteParticles active={playing} />
    </div>
  );
}

type BookshelfProps = {
  side: "left" | "right";
  slots: (Playlist | null)[];
  library: LibraryView;
  onClick: (playlist: Playlist | null) => void;
};

function Bookshelf({ side, slots, library, onClick }: BookshelfProps) {
  return (
    <div className={`bookshelf bookshelf--${side}`}>
      {slots.map((playlist, i) => (
        <ShelfBlock key={playlist?.id ?? `empty-${i}`} playlist={playlist} library={library} onClick={onClick} />
      ))}
    </div>
  );
}

/** What a bookshelf block says when it isn't showing a playlist yet. */
function statusLines(library: LibraryView): string[] {
  switch (library.status) {
    case "loggedOut":
      return ["Click to connect Spotify"];
    case "loggingIn":
      return ["Finish logging in in your browser"];
    case "loading":
      return ["Loading your playlists…"];
    case "error":
      return [library.error ?? "Something went wrong", "Click to try again"];
    default:
      return [];
  }
}

function ShelfBlock({
  playlist,
  library,
  onClick,
}: {
  playlist: Playlist | null;
  library: LibraryView;
  onClick: (playlist: Playlist | null) => void;
}) {
  const ready = library.status === "ready";
  const empty = ready && !playlist;
  const title = playlist ? playlist.name : empty ? "Empty Bookshelf" : "Bookshelf";
  const lines = playlist
    ? [`${playlist.trackCount} song${playlist.trackCount === 1 ? "" : "s"}`]
    : empty
      ? []
      : statusLines(library);

  return (
    <button
      className={`shelf-block${empty ? " is-empty" : ""}${playlist?.kind === "liked" ? " glint" : ""}`}
      onClick={() => !empty && onClick(playlist)}
      aria-label={title}
    >
      <img src={empty ? TEX.emptyShelf : TEX.bookshelf} width={BLOCK} height={BLOCK} alt="" draggable={false} />
      <Tooltip title={title} lines={lines} />
    </button>
  );
}

/** A small message over the room while logging in or when something failed. */
function StatusBanner({ library }: { library: LibraryView }) {
  const text =
    library.status === "loggingIn"
      ? "Log in to Spotify in your browser…"
      : library.status === "error"
        ? library.error ?? "Something went wrong"
        : library.status === "loggedOut"
          ? "Click a bookshelf to connect Spotify"
          : null;
  if (!text) return null;
  return <div className="room__banner">{text}</div>;
}

/** An isometric CSS cube built from the real jukebox textures. */
function Jukebox({ playing, onClick }: { playing: boolean; onClick: () => void }) {
  return (
    <div className="jukebox-spot" onClick={onClick}>
      <div className={`jukebox${playing ? " is-playing" : ""}`}>
        <div className="jukebox__face jukebox__face--top" />
        <div className="jukebox__face jukebox__face--front" />
        <div className="jukebox__face jukebox__face--back" />
        <div className="jukebox__face jukebox__face--left" />
        <div className="jukebox__face jukebox__face--right" />
      </div>
      <Tooltip title="Jukebox" lines={[playing ? "Click to pause" : "Click to play"]} />
    </div>
  );
}

/** Album art redrawn at 24x24 so it looks like a Minecraft painting. */
function Painting({ url }: { url: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setLoaded(false);
    if (!url) return;
    const img = new Image();
    img.onload = () => {
      const c = canvas.current?.getContext("2d");
      if (!c) return;
      c.imageSmoothingEnabled = true; // average while shrinking, then show blocky
      c.drawImage(img, 0, 0, ART_PX, ART_PX);
      setLoaded(true);
    };
    img.src = url;
  }, [url]);

  return (
    <div className="painting">
      <img className="painting__frame" src={TEX.planks} alt="" draggable={false} />
      <canvas ref={canvas} width={ART_PX} height={ART_PX} style={{ opacity: loaded ? 1 : 0 }} />
    </div>
  );
}

// ---------- note particles ----------

type Note = { id: number; x: number; color: string };

/** Minecraft's note particle colour for a pitch 0–24. */
function noteColor(pitch: number): string {
  const f = pitch / 24;
  const channel = (offset: number) =>
    Math.round(Math.max(0, Math.sin((f + offset) * Math.PI * 2) * 0.65 + 0.35) * 255);
  return `rgb(${channel(0)}, ${channel(1 / 3)}, ${channel(2 / 3)})`;
}

const NOTE_EVERY_MS = 700;
const NOTE_LIFE_MS = 1600;

function NoteParticles({ active }: { active: boolean }) {
  const [notes, setNotes] = useState<Note[]>([]);
  const nextId = useRef(0);

  useEffect(() => {
    if (!active) return;
    const spawn = () => {
      const note: Note = {
        id: nextId.current++,
        x: Math.round(Math.random() * 40 - 20),
        color: noteColor(Math.floor(Math.random() * 25)),
      };
      setNotes((n) => [...n, note]);
      window.setTimeout(() => setNotes((n) => n.filter((m) => m.id !== note.id)), NOTE_LIFE_MS);
    };
    spawn();
    const id = window.setInterval(spawn, NOTE_EVERY_MS);
    return () => window.clearInterval(id);
  }, [active]);

  return (
    <div className="notes" aria-hidden>
      {notes.map((n) => (
        <span
          key={n.id}
          className="note"
          style={{ "--x": `${n.x}px`, background: n.color } as React.CSSProperties}
        />
      ))}
    </div>
  );
}

// ---------- tooltip ----------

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
