import { useRef, useState } from "react";
import type { Playlist, Track } from "../lib/spotifyApi";
import { useShelfTracks } from "../lib/useShelfTracks";
import { DiscGrid } from "./DiscGrid";
import { ShelfNoticeBar } from "./ShelfNoticeBar";
import { formatDuration } from "./ShelfView";
import { Tooltip } from "./Tooltip";

const COLUMNS = 11;
const MIN_ROWS = 6;

type Hover = { track: Track; x: number; y: number };

type InventoryProps = {
  playlist: Playlist;
  currentTrackUri: string | null;
  onBack: () => void;
  onPlay: (track: Track) => void;
  /** Log in again (to grant rearranging). */
  onReconnect: () => void;
};

/** The standard player's open bookshelf: an inventory of music discs, one per song. */
export function Inventory({ playlist, currentTrackUri, onBack, onPlay, onReconnect }: InventoryProps) {
  const { tracks, error, notice, move, refuse } = useShelfTracks(playlist, onReconnect);
  const [hover, setHover] = useState<Hover | null>(null);
  const box = useRef<HTMLDivElement>(null);

  return (
    <div className="inventory" ref={box}>
      <div className="inventory__header">
        <button className="mc-gui-button mc-gui-button--small" onClick={onBack}>
          &lt; Back
        </button>
        <span className="inventory__title">{playlist.name}</span>
        {tracks && <span className="inventory__count">{tracks.length} discs</span>}
      </div>

      {error ? (
        <div className="inventory__message">{error}</div>
      ) : (
        <div className="inventory__body">
          <DiscGrid
            tracks={tracks}
            columns={COLUMNS}
            minRows={MIN_ROWS}
            className="inventory__grid"
            loadingClassName="inventory__loading"
            currentTrackUri={currentTrackUri}
            onPlay={onPlay}
            onMove={move}
            onRefuse={refuse}
            onHover={setHover}
          />
          {notice && <ShelfNoticeBar notice={notice} />}
        </div>
      )}

      {hover && box.current && <DiscTooltip hover={hover} box={box.current} playing={hover.track.uri === currentTrackUri} />}
    </div>
  );
}

/** Follows the mouse like Minecraft's item tooltips, flipping left near the edge. */
function DiscTooltip({ hover, box, playing }: { hover: Hover; box: HTMLDivElement; playing: boolean }) {
  const rect = box.getBoundingClientRect();
  const x = hover.x - rect.left;
  const y = hover.y - rect.top;
  const flip = x > rect.width * 0.55;
  const style: React.CSSProperties = {
    top: Math.max(0, y - 16),
    ...(flip ? { right: rect.width - x + 10 } : { left: x + 14 }),
  };
  const lines = [hover.track.artists, formatDuration(hover.track.durationMs)];
  if (playing) lines.push("Now playing");
  return <Tooltip title={hover.track.name} lines={lines} rare style={style} />;
}
