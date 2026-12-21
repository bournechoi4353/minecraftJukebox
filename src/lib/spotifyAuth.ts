// Spotify login with OAuth "Authorization Code + PKCE": no client secret needed.
// Rust opens the browser and catches the redirect; we do the crypto and token calls here.

import { invoke } from "@tauri-apps/api/core";

const CLIENT_ID = "54aefc0af9154ebfa9f728a0fea8ed42";
const REDIRECT_URI = "http://127.0.0.1:1421/callback";
const SCOPES = [
  "playlist-read-private",
  "playlist-read-collaborative",
  "user-library-read",
  // Rearranging songs in your own playlists.
  "playlist-modify-public",
  "playlist-modify-private",
];
/** What rearranging a playlist needs (older logins were made without it). */
export const EDIT_SCOPES = ["playlist-modify-public", "playlist-modify-private"];
const TOKEN_URL = "https://accounts.spotify.com/api/token";
const STORAGE_KEY = "jukebox.spotify.tokens";

type Tokens = { accessToken: string; refreshToken: string; expiresAt: number; scope?: string };

// ---------- storage (shared by both windows: same origin) ----------

function load(): Tokens | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Tokens) : null;
  } catch {
    return null;
  }
}

function save(tokens: Tokens | null) {
  try {
    if (tokens) localStorage.setItem(STORAGE_KEY, JSON.stringify(tokens));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage unavailable: stay logged in for this session only */
  }
  listeners.forEach((fn) => fn());
}

const listeners = new Set<() => void>();

/** Called when login state changes, in this window or the other one. */
export function onAuthChange(fn: () => void): () => void {
  listeners.add(fn);
  const onStorage = (e: StorageEvent) => e.key === STORAGE_KEY && fn();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(fn);
    window.removeEventListener("storage", onStorage);
  };
}

export function isLoggedIn(): boolean {
  return load() !== null;
}

/** Whether the login was granted all of these permissions. */
export function hasScopes(scopes: string[]): boolean {
  const granted = new Set((load()?.scope ?? "").split(" "));
  return scopes.every((s) => granted.has(s));
}

export function logout() {
  save(null);
}

// ---------- PKCE helpers ----------

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function randomString(bytes: number): string {
  return base64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

async function codeChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64url(new Uint8Array(digest));
}

// ---------- token requests ----------

async function requestTokens(body: Record<string, string>) {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error_description || json.error || `token error ${res.status}`);
  save({
    accessToken: json.access_token,
    // Spotify may or may not rotate the refresh token.
    refreshToken: json.refresh_token ?? load()?.refreshToken ?? "",
    expiresAt: Date.now() + (json.expires_in - 60) * 1000,
    scope: json.scope ?? load()?.scope ?? "",
  });
}

/** Full login: opens the browser, waits for the user, stores tokens. */
export async function login(): Promise<void> {
  const verifier = randomString(48);
  const state = randomString(16);
  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    response_type: "code",
    redirect_uri: REDIRECT_URI,
    code_challenge_method: "S256",
    code_challenge: await codeChallenge(verifier),
    scope: SCOPES.join(" "),
    state,
  });

  const query = await invoke<string>("spotify_authorize", {
    url: `https://accounts.spotify.com/authorize?${params}`,
  });
  const result = new URLSearchParams(query);
  const error = result.get("error");
  if (error) throw new Error(error === "access_denied" ? "Login was cancelled" : error);
  if (result.get("state") !== state) throw new Error("Login response didn't match; try again");

  await requestTokens({
    grant_type: "authorization_code",
    code: result.get("code") ?? "",
    redirect_uri: REDIRECT_URI,
    client_id: CLIENT_ID,
    code_verifier: verifier,
  });
}

let refreshing: Promise<void> | null = null;

/** A valid access token, refreshing it if needed. Null when logged out. */
export async function getAccessToken(): Promise<string | null> {
  const tokens = load();
  if (!tokens) return null;
  if (Date.now() < tokens.expiresAt) return tokens.accessToken;
  try {
    refreshing ??= requestTokens({
      grant_type: "refresh_token",
      refresh_token: tokens.refreshToken,
      client_id: CLIENT_ID,
    }).finally(() => (refreshing = null));
    await refreshing;
  } catch {
    logout(); // refresh token revoked or expired: ask the user to log in again
    return null;
  }
  return load()?.accessToken ?? null;
}
