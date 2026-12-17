//! Controls the Spotify desktop app through AppleScript. Works without Premium.

use serde::Serialize;
use std::process::Command;

/// ASCII unit separator: won't show up in song titles.
const SEP: char = '\u{1f}';

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SpotifyState {
    /// "notRunning" | "stopped" | "playing" | "paused"
    status: String,
    track_id: String,
    title: String,
    artist: String,
    album: String,
    artwork_url: String,
    duration_ms: f64,
    position_secs: f64,
}

fn osascript(script: &str) -> Result<String, String> {
    let out = Command::new("osascript")
        .arg("-e")
        .arg(script)
        .output()
        .map_err(|e| e.to_string())?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout)
            .trim_end_matches('\n')
            .to_string())
    } else {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        eprintln!("[spotify] osascript failed: {err}");
        Err(err)
    }
}

/// Parses AppleScript numbers, which may use a comma decimal separator in some locales.
fn number(s: &str) -> f64 {
    s.trim().replace(',', ".").parse().unwrap_or(0.0)
}

#[tauri::command]
pub async fn spotify_state() -> Result<SpotifyState, String> {
    // Checking `is running` first means polling never launches Spotify.
    let script = r#"
if application "Spotify" is running then
  tell application "Spotify"
    set playerState to player state as string
    if playerState is "stopped" then return "stopped"
    set t to current track
    set sep to character id 31
    return playerState & sep & (id of t) & sep & (name of t) & sep & (artist of t) & sep & (album of t) & sep & (artwork url of t) & sep & (duration of t) & sep & (player position as string)
  end tell
else
  return "notRunning"
end if
"#;
    let out = osascript(script)?;
    let parts: Vec<&str> = out.split(SEP).collect();
    if parts.len() < 8 {
        return Ok(SpotifyState {
            status: parts.first().unwrap_or(&"stopped").to_string(),
            ..Default::default()
        });
    }
    Ok(SpotifyState {
        status: parts[0].to_string(),
        track_id: parts[1].to_string(),
        title: parts[2].to_string(),
        artist: parts[3].to_string(),
        album: parts[4].to_string(),
        artwork_url: parts[5].to_string(),
        duration_ms: number(parts[6]),
        position_secs: number(parts[7]),
    })
}

#[tauri::command]
pub async fn spotify_control(action: String) -> Result<(), String> {
    let verb = match action.as_str() {
        "playpause" => "playpause",
        "next" => "next track",
        "previous" => "previous track",
        other => return Err(format!("unknown action: {other}")),
    };
    osascript(&format!(r#"tell application "Spotify" to {verb}"#)).map(|_| ())
}

/// Only accept plain Spotify URIs so nothing can be injected into the AppleScript.
fn is_spotify_uri(uri: &str) -> bool {
    uri.starts_with("spotify:") && uri.chars().all(|c| c.is_ascii_alphanumeric() || c == ':')
}

/// Play a song, optionally "in context" of a playlist so Spotify keeps playing that playlist after it.
#[tauri::command]
pub async fn spotify_play(track_uri: String, context_uri: Option<String>) -> Result<(), String> {
    if !is_spotify_uri(&track_uri) {
        return Err(format!("not a Spotify track: {track_uri}"));
    }
    let script = match context_uri.filter(|c| is_spotify_uri(c)) {
        Some(ctx) => {
            format!(r#"tell application "Spotify" to play track "{track_uri}" in context "{ctx}""#)
        }
        None => format!(r#"tell application "Spotify" to play track "{track_uri}""#),
    };
    osascript(&script).map(|_| ())
}

// ---------- login (OAuth with PKCE, finished in the browser) ----------

use std::{
    io::{Read, Write},
    net::{TcpListener, TcpStream},
    sync::atomic::{AtomicU64, Ordering},
    thread,
    time::{Duration, Instant},
};
use tauri::AppHandle;
use tauri_plugin_opener::OpenerExt;

/// Must match the redirect URI registered in the Spotify developer dashboard.
const CALLBACK_ADDR: &str = "127.0.0.1:1421";
const LOGIN_TIMEOUT: Duration = Duration::from_secs(300);

/// Bumped by each login attempt so an abandoned one stops listening.
static LOGIN_ATTEMPT: AtomicU64 = AtomicU64::new(0);

const PAGE_OK: &str = "<h1>Jukebox connected!</h1><p>You can close this tab and go back to your jukebox.</p>";
const PAGE_FAILED: &str = "<h1>Login didn't finish</h1><p>Close this tab and click a bookshelf to try again.</p>";

/// Opens Spotify's login page in the browser, waits for it to redirect back to
/// 127.0.0.1:1421/callback, and returns that callback's query string
/// (`code=…&state=…`). The webview does the PKCE token exchange itself.
#[tauri::command]
pub async fn spotify_authorize(app: AppHandle, url: String) -> Result<String, String> {
    if !url.starts_with("https://accounts.spotify.com/authorize?") {
        return Err("unexpected login URL".into());
    }
    let attempt = LOGIN_ATTEMPT.fetch_add(1, Ordering::SeqCst) + 1;
    let listener = bind_callback()?;
    app.opener()
        .open_url(&url, None::<&str>)
        .map_err(|e| e.to_string())?;

    let query = tauri::async_runtime::spawn_blocking(move || wait_for_callback(listener, attempt))
        .await
        .map_err(|e| e.to_string())??;

    // Bring the jukebox back up so the user sees their playlists appear.
    crate::open_panel(&app);
    Ok(query)
}

/// Binds the callback port, giving a previous abandoned attempt a moment to let go of it.
fn bind_callback() -> Result<TcpListener, String> {
    let deadline = Instant::now() + Duration::from_secs(1);
    loop {
        match TcpListener::bind(CALLBACK_ADDR) {
            Ok(listener) => return Ok(listener),
            Err(_) if Instant::now() < deadline => thread::sleep(Duration::from_millis(100)),
            Err(e) => return Err(format!("couldn't listen on {CALLBACK_ADDR}: {e}")),
        }
    }
}

fn wait_for_callback(listener: TcpListener, attempt: u64) -> Result<String, String> {
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let deadline = Instant::now() + LOGIN_TIMEOUT;
    while Instant::now() < deadline {
        if LOGIN_ATTEMPT.load(Ordering::SeqCst) != attempt {
            return Err("Login was restarted".into());
        }
        match listener.accept() {
            Ok((mut stream, _)) => {
                let _ = stream.set_nonblocking(false);
                let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
                let mut buf = [0u8; 8192];
                let n = stream.read(&mut buf).unwrap_or(0);
                let request = String::from_utf8_lossy(&buf[..n]);
                let path = request
                    .lines()
                    .next()
                    .and_then(|line| line.split_whitespace().nth(1))
                    .unwrap_or("");
                if let Some(query) = path.strip_prefix("/callback?") {
                    let ok = query.contains("code=") && !query.contains("error=");
                    respond(&mut stream, "200 OK", if ok { PAGE_OK } else { PAGE_FAILED });
                    return Ok(query.to_string());
                }
                respond(&mut stream, "404 Not Found", "Not found");
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                thread::sleep(Duration::from_millis(100));
            }
            Err(e) => return Err(e.to_string()),
        }
    }
    Err("Timed out waiting for the Spotify login".into())
}

fn respond(stream: &mut TcpStream, status: &str, body: &str) {
    let html = format!(
        "<!doctype html><meta charset=utf-8><title>Minecraft Jukebox</title>\
         <body style=\"font:16px system-ui;background:#2b2b2b;color:#eee;display:grid;place-items:center;height:90vh;text-align:center\">\
         <div>{body}</div></body>"
    );
    let _ = write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{html}",
        html.len()
    );
}
