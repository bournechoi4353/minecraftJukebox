import { useRef, useState } from "react";
import type { Playlist, Track } from "../lib/spotifyApi";
import { useShelfTracks } from "../lib/useShelfTracks";
import { DiscGrid } from "./DiscGrid";
import { ShelfNoticeBar } from "./ShelfNoticeBar";
import { guiZoom, Tooltip, tooltipStyle } from "./Tooltip";

const COLUMNS = 9; // like a chest
const MIN_ROWS = 5;

export function formatDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

type Hover = { track: Track; x: number; y: number };

type ShelfViewProps = {
  playlist: Playlist;
  currentTrackUri: string | null;
  onClose: () => void;
  onPlay: (track: Track) => void;
  /** Log in again (to grant rearranging). */
  onReconnect: () => void;
};

/**
 * Scenic: opening a bookshelf works like opening a chest. The world darkens and
 * a container screen shows one music disc per song.
 */
export function ShelfView({ playlist, currentTrackUri, onClose, onPlay, onReconnect }: ShelfViewProps) {
  const { tracks, error, notice, move, refuse } = useShelfTracks(playlist, onReconnect);
  const [hover, setHover] = useState<Hover | null>(null);
  const screen = useRef<HTMLDivElement>(null);

  const rect = screen.current?.getBoundingClientRect();
  const hovered = hover?.track;

  return (
    <div className="gui-screen" ref={screen} onClick={onClose}>
      <div className="container" onClick={(e) => e.stopPropagation()}>
        <div className="container__title">
          <span className="container__name">{playlist.name}</span>
          {tracks && <span className="container__count">{tracks.length}</span>}
        </div>
        {error ? (
          <div className="container__message">{error}</div>
        ) : (
          <div className="container__body">
            <DiscGrid
              tracks={tracks}
              columns={COLUMNS}
              minRows={MIN_ROWS}
              className="container__grid"
              loadingClassName="container__loading"
              currentTrackUri={currentTrackUri}
              onPlay={onPlay}
              onMove={move}
              onRefuse={refuse}
              onHover={setHover}
              heldSize={32 * guiZoom()}
            />
            {notice && <ShelfNoticeBar notice={notice} />}
          </div>
        )}
      </div>
      {hover && hovered && rect && (
        <Tooltip
          title={hovered.name}
          rare
          lines={[
            hovered.artists,
            formatDuration(hovered.durationMs),
            ...(hovered.uri === currentTrackUri ? ["Now playing"] : []),
          ]}
          style={tooltipStyle(hover.x - rect.left, hover.y - rect.top, rect.width, rect.height)}
        />
      )}
    </div>
  );
}
