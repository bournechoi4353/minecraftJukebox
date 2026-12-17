import { useEffect, useRef, useState } from "react";
import { getTracks, type Playlist, type Track } from "../lib/spotifyApi";
import { discFor } from "../lib/discs";
import { Tooltip, tooltipStyle } from "./Tooltip";

const COLUMNS = 9; // like a chest
const MIN_ROWS = 5;

function formatDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

type Hover = { track: Track; x: number; y: number };

type ShelfViewProps = {
  playlist: Playlist;
  currentTrackUri: string | null;
  onClose: () => void;
  onPlay: (track: Track) => void;
};

/**
 * Opening a bookshelf works like opening a chest: the world darkens and a
 * container screen shows one music disc per song.
 */
export function ShelfView({ playlist, currentTrackUri, onClose, onPlay }: ShelfViewProps) {
  const [tracks, setTracks] = useState<Track[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hover, setHover] = useState<Hover | null>(null);
  const screen = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    setTracks(null);
    setError(null);
    getTracks(playlist)
      .then((t) => alive && setTracks(t))
      .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [playlist]);

  const count = tracks?.length ?? 0;
  const slotCount = Math.max(MIN_ROWS * COLUMNS, Math.ceil(count / COLUMNS) * COLUMNS);

  function trackHover(track: Track, e: React.MouseEvent) {
    const rect = screen.current?.getBoundingClientRect();
    if (rect) setHover({ track, x: e.clientX - rect.left, y: e.clientY - rect.top });
  }

  const size = screen.current?.getBoundingClientRect();
  const hovered = hover?.track;

  return (
    <div className="gui-screen" ref={screen} onClick={onClose}>
      <div className="container" onClick={(e) => e.stopPropagation()}>
        <div className="container__title">
          <span className="container__name">{playlist.name}</span>
          {tracks && <span className="container__count">{count}</span>}
        </div>
        {error ? (
          <div className="container__message">{error}</div>
        ) : (
          <div className="container__grid" onMouseLeave={() => setHover(null)}>
            {Array.from({ length: slotCount }, (_, i) => {
              const track = tracks?.[i];
              if (!track) return <div key={`empty-${i}`} className="slot slot--empty" />;
              const playing = track.uri === currentTrackUri;
              return (
                <button
                  key={`${track.id}-${i}`}
                  className={`slot${playing ? " glint" : ""}`}
                  onClick={() => onPlay(track)}
                  onMouseMove={(e) => trackHover(track, e)}
                  aria-label={`${track.name} by ${track.artists}`}
                >
                  <img src={discFor(track.id)} width={32} height={32} alt="" draggable={false} />
                </button>
              );
            })}
            {!tracks && <div className="container__loading">Loading discs…</div>}
          </div>
        )}
      </div>
      {hover && hovered && size && (
        <Tooltip
          title={hovered.name}
          rare
          lines={[
            hovered.artists,
            formatDuration(hovered.durationMs),
            ...(hovered.uri === currentTrackUri ? ["Now playing"] : []),
          ]}
          style={tooltipStyle(hover.x, hover.y, size.width, size.height)}
        />
      )}
    </div>
  );
}
