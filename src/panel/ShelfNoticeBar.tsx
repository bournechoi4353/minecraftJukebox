import type { ShelfNotice } from "../lib/useShelfTracks";

/** A message along the bottom of the disc grid, like the game's overlay messages. */
export function ShelfNoticeBar({ notice }: { notice: ShelfNotice }) {
  return (
    <div className="shelf-notice" role="status">
      <span>{notice.text}</span>
      {notice.action && (
        <button className="shelf-notice__action" onClick={notice.action.run}>
          {notice.action.label}
        </button>
      )}
    </div>
  );
}
