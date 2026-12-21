import type { PlayerProps } from "./Panel";
import { Room } from "./Room";
import { Inventory } from "./Inventory";
import { NowPlaying } from "./NowPlaying";
import { Controls } from "./Controls";

/**
 * The standard player: a compact Minecraft GUI panel with a little room of
 * bookshelves around the jukebox, the song that's playing, and the buttons.
 */
export function StandardPlayer({ state, error, library, shelf, onAction, onShelfClick, onCloseShelf, onPlay }: PlayerProps) {
  const playing = state?.status === "playing";
  return (
    <div className="mc-panel">
      <div className="mc-panel__title">Jukebox</div>
      {shelf ? (
        <Inventory
          playlist={shelf}
          currentTrackUri={state?.trackId || null}
          onBack={onCloseShelf}
          onPlay={onPlay}
          onReconnect={() => void library.connect()}
        />
      ) : (
        <Room
          playing={playing}
          artworkUrl={state?.artworkUrl ?? ""}
          library={library}
          onJukeboxClick={() => onAction("playpause")}
          onShelfClick={onShelfClick}
        />
      )}
      <NowPlaying state={state} error={error} />
      <Controls playing={playing} onAction={onAction} />
    </div>
  );
}
