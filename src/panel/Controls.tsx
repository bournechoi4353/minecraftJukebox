import type { SpotifyAction } from "../lib/useSpotify";
import { ICONS, PixelIcon } from "./PixelIcon";

type ControlsProps = {
  playing: boolean;
  onAction: (action: SpotifyAction) => void;
};

/** The standard player's playback buttons. */
export function Controls({ playing, onAction }: ControlsProps) {
  return (
    <div className="controls">
      <button className="mc-gui-button" onClick={() => onAction("previous")} aria-label="Previous">
        <PixelIcon rows={ICONS.previous} />
      </button>
      <button
        className="mc-gui-button mc-gui-button--wide"
        onClick={() => onAction("playpause")}
        aria-label={playing ? "Pause" : "Play"}
      >
        <PixelIcon rows={playing ? ICONS.pause : ICONS.play} />
        <span>{playing ? "Pause" : "Play"}</span>
      </button>
      <button className="mc-gui-button" onClick={() => onAction("next")} aria-label="Next">
        <PixelIcon rows={ICONS.next} />
      </button>
    </div>
  );
}
