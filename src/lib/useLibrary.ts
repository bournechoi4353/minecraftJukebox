import { useCallback, useEffect, useRef, useState } from "react";
import { isLoggedIn, login, onAuthChange } from "./spotifyAuth";
import { getPlaylists, NotLoggedInError, type Playlist } from "./spotifyApi";

/** Re-fetch playlists when the panel opens if the list is older than this. */
const STALE_MS = 60_000;

export type LibraryStatus = "loggedOut" | "loggingIn" | "loading" | "ready" | "error";

/** The user's playlists for the bookshelves, plus the login flow. */
export function useLibrary(active: boolean) {
  const [connected, setConnected] = useState(isLoggedIn);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [status, setStatus] = useState<LibraryStatus>(isLoggedIn() ? "loading" : "loggedOut");
  const [error, setError] = useState<string | null>(null);
  const loadedAt = useRef(0);
  const loggingIn = useRef(false);

  useEffect(() => onAuthChange(() => setConnected(isLoggedIn())), []);

  const load = useCallback(async () => {
    setStatus((s) => (s === "ready" ? s : "loading"));
    try {
      setPlaylists(await getPlaylists());
      loadedAt.current = Date.now();
      setStatus("ready");
      setError(null);
    } catch (e) {
      if (e instanceof NotLoggedInError) {
        setStatus("loggedOut");
      } else {
        setStatus("error");
        setError(e instanceof Error ? e.message : String(e));
      }
    }
  }, []);

  useEffect(() => {
    if (!connected) {
      setPlaylists([]);
      loadedAt.current = 0;
      if (!loggingIn.current) setStatus("loggedOut");
      return;
    }
    if (active && Date.now() - loadedAt.current > STALE_MS) void load();
  }, [active, connected, load]);

  const connect = useCallback(async () => {
    if (loggingIn.current) return;
    loggingIn.current = true;
    setStatus("loggingIn");
    setError(null);
    try {
      await login();
      setConnected(true);
      await load();
    } catch (e) {
      setStatus("error");
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      loggingIn.current = false;
    }
  }, [load]);

  return { connected, playlists, status, error, connect, reload: load };
}
