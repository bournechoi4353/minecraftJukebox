// Spotify Web API: just the reads we need for the bookshelves.

import { getAccessToken } from "./spotifyAuth";

const API = "https://api.spotify.com/v1";
const MAX_PLAYLISTS = 200;
const MAX_TRACKS = 500;

export type Playlist = {
  id: string;
  /** Spotify URI used as the play context, or null for Liked Songs. */
  uri: string | null;
  name: string;
  trackCount: number;
  kind: "liked" | "playlist";
};

export type Track = {
  id: string;
  uri: string;
  name: string;
  artists: string;
  durationMs: number;
};

export class NotLoggedInError extends Error {
  constructor() {
    super("Not connected to Spotify");
  }
}

async function api<T>(pathOrUrl: string, attempt = 0): Promise<T> {
  const token = await getAccessToken();
  if (!token) throw new NotLoggedInError();
  const url = pathOrUrl.startsWith("http") ? pathOrUrl : `${API}${pathOrUrl}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });

  if (res.status === 429 && attempt < 3) {
    const wait = Number(res.headers.get("Retry-After") ?? "1");
    await new Promise((r) => setTimeout(r, Math.min(wait, 10) * 1000));
    return api<T>(pathOrUrl, attempt + 1);
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error?.message || `Spotify error ${res.status}`);
  }
  return res.json() as Promise<T>;
}

type Page<T> = { items: T[]; next: string | null; total?: number };

async function collect<T>(first: string, max: number): Promise<T[]> {
  const out: T[] = [];
  let next: string | null = first;
  while (next && out.length < max) {
    const page: Page<T> = await api<Page<T>>(next);
    out.push(...page.items);
    next = page.next;
  }
  return out.slice(0, max);
}

// Spotify has renamed some playlist fields over time ("tracks" → "items"); accept both.
type RawPlaylist = {
  id: string;
  uri: string;
  name: string;
  tracks?: { total: number };
  items?: { total: number };
};

/** Liked Songs first, then the user's playlists. */
export async function getPlaylists(): Promise<Playlist[]> {
  const [liked, raw] = await Promise.all([
    api<Page<unknown>>("/me/tracks?limit=1"),
    collect<RawPlaylist | null>("/me/playlists?limit=50", MAX_PLAYLISTS),
  ]);
  const playlists: Playlist[] = raw
    .filter((p): p is RawPlaylist => !!p)
    .map((p) => ({
      id: p.id,
      uri: p.uri,
      name: p.name,
      trackCount: p.tracks?.total ?? p.items?.total ?? 0,
      kind: "playlist",
    }));
  return [
    { id: "liked", uri: null, name: "Liked Songs", trackCount: liked.total ?? 0, kind: "liked" },
    ...playlists,
  ];
}

type RawTrack = {
  id: string | null;
  uri: string;
  name: string;
  type?: string;
  is_local?: boolean;
  duration_ms: number;
  artists?: { name: string }[];
};
type RawItem = { track?: RawTrack | null; item?: RawTrack | null };

async function playlistItems(id: string): Promise<RawItem[]> {
  try {
    return await collect<RawItem>(`/playlists/${id}/items?limit=50`, MAX_TRACKS);
  } catch {
    // Older API shape.
    return collect<RawItem>(`/playlists/${id}/tracks?limit=100`, MAX_TRACKS);
  }
}

export async function getTracks(playlist: Playlist): Promise<Track[]> {
  const items =
    playlist.kind === "liked"
      ? await collect<RawItem>("/me/tracks?limit=50", MAX_TRACKS)
      : await playlistItems(playlist.id);

  return items
    .map((it) => it.track ?? it.item)
    .filter(
      (t): t is RawTrack =>
        !!t && !!t.id && !t.is_local && (t.type ?? "track") === "track" && t.uri.startsWith("spotify:track:"),
    )
    .map((t) => ({
      id: t.id as string,
      uri: t.uri,
      name: t.name,
      artists: (t.artists ?? []).map((a) => a.name).join(", "),
      durationMs: t.duration_ms,
    }));
}
