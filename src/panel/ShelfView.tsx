import { useEffect, useRef, useState } from "react";
import { getTracks, type Playlist, type Track } from "../lib/spotifyApi";
import { Tooltip } from "./Room";

const DISCS = [
  "11", "13", "5", "blocks", "bounce", "cat", "chirp", "creator", "creator_music_box", "far",
  "flurry", "lava_chicken", "mall", "mellohi", "otherside", "pigstep", "precipice", "relic",
  "stal", "strad", "tears", "wait", "ward",
];

const COLUMNS = 11;
const MIN_ROWS = 6;

/** The same song always gets the same disc. */
function discFor(trackId: string): string {
  let hash = 0;
  for (const ch of trackId) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  return `/textures/item/music_disc_${DISCS[Math.abs(hash) % DISCS.length]}.png`;
}

function formatDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

type Hover = { track: Track; x: number; y: number };

type ShelfViewProps = {
  playlist: Playlist;
  currentTrackUri: string | null;
  onBack: () => void;
  onPlay: (track: Track) => void;
};

/** A chest-style inventory of music discs: one disc per song in the playlist. */
export function ShelfView({ playlist, currentTrackUri, onBack, onPlay }: ShelfViewProps) {
  const [tracks, setTracks] = useState<Track[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hover, setHover] = useState<Hover | null>(null);
  const box = useRef<HTMLDivElement>(null);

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
    const rect = box.current?.getBoundingClientRect();
    if (!rect) return;
    setHover({ track, x: e.clientX - rect.left, y: e.clientY - rect.top });
  }

  return (
    <div className="inventory" ref={box}>
      <div className="inventory__header">
        <button className="mc-gui-button mc-gui-button--small" onClick={onBack}>
          &lt; Back
        </button>
        <span className="inventory__title">{playlist.name}</span>
        {tracks && <span className="inventory__count">{count} discs</span>}
      </div>

      {error ? (
        <div className="inventory__message">{error}</div>
      ) : (
        <div className="inventory__grid" onMouseLeave={() => setHover(null)}>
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
          {!tracks && <div className="inventory__loading">Loading discs…</div>}
        </div>
      )}

      {hover && <DiscTooltip hover={hover} width={box.current?.clientWidth ?? 444} playing={hover.track.uri === currentTrackUri} />}
    </div>
  );
}

/** Follows the mouse like Minecraft's item tooltips, flipping left near the edge. */
function DiscTooltip({ hover, width, playing }: { hover: Hover; width: number; playing: boolean }) {
  const { track, x, y } = hover;
  const flip = x > width * 0.55;
  const style: React.CSSProperties = {
    top: Math.max(0, y - 16),
    ...(flip ? { right: width - x + 10 } : { left: x + 14 }),
  };
  const lines = [track.artists, formatDuration(track.durationMs)];
  if (playing) lines.push("Now playing");
  return <Tooltip title={track.name} lines={lines} rare style={style} />;
}
