import { useCallback, useEffect, useRef, useState } from "react";
import { EDIT_SCOPES, hasScopes, onAuthChange } from "./spotifyAuth";
import { getTracks, movePlaylistItem, type Playlist, type Track } from "./spotifyApi";

/** A short message shown over the discs, with an optional button. */
export type ShelfNotice = { text: string; action?: { label: string; run: () => void } };

/**
 * Where everything ends up when the item at playlist position `from` is put in
 * front of the one at `insertBefore` (the same arithmetic Spotify does).
 */
function moved(tracks: Track[], from: number, insertBefore: number): Track[] {
  const dest = insertBefore > from ? insertBefore - 1 : insertBefore;
  return tracks
    .map((t) => {
      const p = t.position;
      let position = p;
      if (p === from) position = dest;
      else if (from < p && p <= dest) position = p - 1;
      else if (dest <= p && p < from) position = p + 1;
      return position === p ? t : { ...t, position };
    })
    .sort((a, b) => a.position - b.position);
}

/**
 * A bookshelf's songs, and rearranging them. Moves show at once; the calls to
 * Spotify go out one after another in the background, and if one fails the
 * shelf reloads to show the playlist as Spotify has it.
 */
export function useShelfTracks(playlist: Playlist, reconnect: () => void) {
  const [tracks, setTracks] = useState<Track[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<ShelfNotice | null>(null);
  const [, setAuthVersion] = useState(0);
  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;
  const queue = useRef(Promise.resolve());
  const noticeTimer = useRef(0);

  // Reconnecting (to grant rearranging) changes what's allowed.
  useEffect(() => onAuthChange(() => setAuthVersion((v) => v + 1)), []);

  const load = useCallback(() => {
    let alive = true;
    getTracks(playlist)
      .then((t) => alive && setTracks(t))
      .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [playlist]);

  useEffect(() => {
    setTracks(null);
    setError(null);
    setNotice(null);
    return load();
  }, [load]);

  useEffect(() => () => window.clearTimeout(noticeTimer.current), []);

  const flash = useCallback((n: ShelfNotice, ms = 3500) => {
    setNotice(n);
    window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), ms);
  }, []);

  const allowed = hasScopes(EDIT_SCOPES);
  const canMove = playlist.editable && allowed;

  /** Move the song shown at `from` so it's shown at `to`. */
  const move = useCallback(
    (from: number, to: number) => {
      const list = tracksRef.current;
      if (!list || from === to || !list[from] || !list[to]) return;
      const start = list[from].position;
      const insertBefore = to > from ? list[to].position + 1 : list[to].position;
      setTracks(moved(list, start, insertBefore));
      queue.current = queue.current
        .then(() => movePlaylistItem(playlist.id, start, insertBefore))
        .catch((e) => {
          flash({ text: `Couldn't move it: ${e instanceof Error ? e.message : String(e)}` }, 5000);
          load();
        });
    },
    [playlist.id, flash, load],
  );

  /** Someone tried to drag a disc on a shelf that can't be rearranged. */
  const refuse = useCallback(() => {
    if (playlist.kind === "liked") flash({ text: "Spotify doesn't let apps rearrange Liked Songs" });
    else if (!playlist.editable) flash({ text: "Only your own playlists can be rearranged" });
    else
      flash(
        {
          text: "Spotify needs your OK to rearrange songs",
          action: { label: "Allow", run: () => (setNotice(null), reconnect()) },
        },
        8000,
      );
  }, [playlist, flash, reconnect]);

  return { tracks, error, notice, move: canMove ? move : null, refuse };
}
