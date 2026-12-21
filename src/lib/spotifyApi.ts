// Spotify Web API: the reads we need for the bookshelves, and rearranging a playlist.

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
  /** Yours (or collaborative), so its songs can be rearranged. */
  editable: boolean;
};

export type Track = {
  id: string;
  uri: string;
  name: string;
  artists: string;
  durationMs: number;
  /** Where it is in the playlist (counting items we don't show, like local files). */
  position: number;
};

export class NotLoggedInError extends Error {
  constructor() {
    super("Not connected to Spotify");
  }
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function api<T>(pathOrUrl: string, init: { method?: string; body?: unknown } = {}, attempt = 0): Promise<T> {
  const token = await getAccessToken();
  if (!token) throw new NotLoggedInError();
  const url = pathOrUrl.startsWith("http") ? pathOrUrl : `${API}${pathOrUrl}`;
  const res = await fetch(url, {
    method: init.method ?? "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });

  if (res.status === 429 && attempt < 3) {
    const wait = Number(res.headers.get("Retry-After") ?? "1");
    await new Promise((r) => setTimeout(r, Math.min(wait, 10) * 1000));
    return api<T>(pathOrUrl, init, attempt + 1);
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ApiError(body?.error?.message || `Spotify error ${res.status}`, res.status);
  }
  return res.json().catch(() => null) as Promise<T>;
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
  owner?: { id: string };
  collaborative?: boolean;
};

/** Liked Songs first, then the user's playlists. */
export async function getPlaylists(): Promise<Playlist[]> {
  const [me, liked, raw] = await Promise.all([
    api<{ id: string }>("/me"),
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
      editable: p.owner?.id === me.id || !!p.collaborative,
    }));
  return [
    { id: "liked", uri: null, name: "Liked Songs", trackCount: liked.total ?? 0, kind: "liked", editable: false },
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
    .map((it, position) => ({ t: it.track ?? it.item, position }))
    .filter(
      (x): x is { t: RawTrack; position: number } =>
        !!x.t && !!x.t.id && !x.t.is_local && (x.t.type ?? "track") === "track" && x.t.uri.startsWith("spotify:track:"),
    )
    .map(({ t, position }) => ({
      id: t.id as string,
      uri: t.uri,
      name: t.name,
      artists: (t.artists ?? []).map((a) => a.name).join(", "),
      durationMs: t.duration_ms,
      position,
    }));
}

/**
 * Move one item of a playlist: the item at `from` goes in front of the item
 * now at `insertBefore` (both are playlist positions, as Spotify counts them).
 */
export async function movePlaylistItem(playlistId: string, from: number, insertBefore: number): Promise<void> {
  const body = { range_start: from, insert_before: insertBefore, range_length: 1 };
  try {
    await api(`/playlists/${playlistId}/items`, { method: "PUT", body });
  } catch (e) {
    // Older API shape.
    if (e instanceof ApiError && (e.status === 404 || e.status === 405)) {
      await api(`/playlists/${playlistId}/tracks`, { method: "PUT", body });
    } else throw e;
  }
}
