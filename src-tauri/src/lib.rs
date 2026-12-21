mod display;
mod spotify;

use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::PathBuf,
    sync::atomic::{AtomicBool, AtomicU64, Ordering},
    thread,
    time::Duration,
};
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, PhysicalPosition, WebviewWindow,
    WindowEvent,
};

const BUTTON: &str = "button";
const PANEL: &str = "panel";
/// Logical size of the drop-down panel: the standard player (must match
/// tauri.conf.json), or the Scenic 3D view.
const STANDARD_SIZE: (f64, f64) = (480.0, 400.0);
const SCENIC_SIZE: (f64, f64) = (1024.0, 576.0);
/// How close (logical px) the button must be to a screen edge to snap onto it.
const SNAP_DISTANCE: f64 = 24.0;

/// Bumped on every button move; a pending snap only runs if no newer move happened.
static MOVE_GENERATION: AtomicU64 = AtomicU64::new(0);

#[derive(Serialize, Deserialize, Clone, Copy)]
struct ButtonPos {
    x: i32,
    y: i32,
}

#[derive(Serialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
enum Direction {
    Down,
    Up,
}

fn window(app: &AppHandle, label: &str) -> Option<WebviewWindow> {
    app.get_webview_window(label)
}

// ---------- saved state (button position, settings) ----------

fn config_file(app: &AppHandle, name: &str) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|dir| dir.join(name))
}

fn load_json<T: for<'de> Deserialize<'de>>(app: &AppHandle, name: &str) -> Option<T> {
    let text = fs::read_to_string(config_file(app, name)?).ok()?;
    serde_json::from_str(&text).ok()
}

fn save_json<T: Serialize>(app: &AppHandle, name: &str, value: &T) {
    if let Some(file) = config_file(app, name) {
        if let Some(dir) = file.parent() {
            let _ = fs::create_dir_all(dir);
        }
        if let Ok(json) = serde_json::to_string(value) {
            let _ = fs::write(file, json);
        }
    }
}

fn load_pos(app: &AppHandle) -> Option<ButtonPos> {
    load_json(app, "button.json")
}

fn save_pos(app: &AppHandle, pos: ButtonPos) {
    save_json(app, "button.json", &pos);
}

#[derive(Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct Settings {
    /// The windowed panel shows the Scenic 3D view instead of the standard player.
    scenic_panel: bool,
}

fn save_settings(app: &AppHandle) {
    save_json(
        app,
        "settings.json",
        &Settings {
            scenic_panel: SCENIC_PANEL.load(Ordering::SeqCst),
        },
    );
}

/// Top-center of the main display, just under the menu bar.
fn default_button_pos(button: &WebviewWindow) -> Option<PhysicalPosition<i32>> {
    let monitor = button.primary_monitor().ok()??;
    let area = monitor.work_area();
    let size = button.outer_size().ok()?;
    Some(PhysicalPosition::new(
        area.position.x + (area.size.width as i32 - size.width as i32) / 2,
        area.position.y,
    ))
}

/// The saved position, if it still lands on a connected display.
fn restored_button_pos(app: &AppHandle, button: &WebviewWindow) -> Option<PhysicalPosition<i32>> {
    let saved = load_pos(app)?;
    let size = button.outer_size().ok()?;
    let (cx, cy) = (
        saved.x + size.width as i32 / 2,
        saved.y + size.height as i32 / 2,
    );
    let on_screen = button.available_monitors().ok()?.iter().any(|m| {
        let (p, s) = (m.position(), m.size());
        cx >= p.x && cx < p.x + s.width as i32 && cy >= p.y && cy < p.y + s.height as i32
    });
    on_screen.then(|| PhysicalPosition::new(saved.x, saved.y))
}

/// Keep the button inside the usable screen area, snap it to nearby edges, and save it.
fn snap_and_save(app: &AppHandle) {
    let Some(button) = window(app, BUTTON) else { return };
    let (Ok(pos), Ok(size), Ok(scale)) = (
        button.outer_position(),
        button.outer_size(),
        button.scale_factor(),
    ) else {
        return;
    };
    let Some(monitor) = button.current_monitor().ok().flatten() else {
        save_pos(app, ButtonPos { x: pos.x, y: pos.y });
        return;
    };

    let area = monitor.work_area();
    let snap = (SNAP_DISTANCE * scale) as i32;
    let left = area.position.x;
    let top = area.position.y;
    let right = (left + area.size.width as i32 - size.width as i32).max(left);
    let bottom = (top + area.size.height as i32 - size.height as i32).max(top);

    let mut x = pos.x.clamp(left, right);
    let mut y = pos.y.clamp(top, bottom);
    if x - left < snap {
        x = left;
    } else if right - x < snap {
        x = right;
    }
    if y - top < snap {
        y = top;
    } else if bottom - y < snap {
        y = bottom;
    }

    if (x, y) != (pos.x, pos.y) {
        let _ = button.set_position(PhysicalPosition::new(x, y));
    }
    save_pos(app, ButtonPos { x, y });
}

// ---------- panel placement ----------

/// Full-screen mode: the panel covers the whole display the button is on (always Scenic).
static FULLSCREEN: AtomicBool = AtomicBool::new(false);
/// The windowed panel's style: the standard player, or the Scenic 3D view.
static SCENIC_PANEL: AtomicBool = AtomicBool::new(false);

/// Which player the panel shows; sent with "panel:mode" whenever it changes.
#[derive(Serialize, Clone, Copy)]
#[serde(rename_all = "camelCase")]
struct PanelMode {
    fullscreen: bool,
    /// Showing Scenic right now.
    scenic: bool,
    /// The style chosen for the windowed panel.
    scenic_panel: bool,
}

fn panel_mode_now() -> PanelMode {
    let fullscreen = FULLSCREEN.load(Ordering::SeqCst);
    let scenic_panel = SCENIC_PANEL.load(Ordering::SeqCst);
    PanelMode {
        fullscreen,
        scenic: fullscreen || scenic_panel,
        scenic_panel,
    }
}

fn emit_mode(app: &AppHandle) {
    let _ = app.emit("panel:mode", panel_mode_now());
}

/// Place the panel under the button (or above it if there's no room below), or
/// over the button's whole display in full-screen mode. Works in logical points
/// so it's right even when the windows sit on displays with different scaling.
fn position_panel(app: &AppHandle) -> Direction {
    let (Some(button), Some(panel)) = (window(app, BUTTON), window(app, PANEL)) else {
        return Direction::Down;
    };
    let (Ok(bpos), Ok(bsize), Ok(bscale)) = (
        button.outer_position(),
        button.outer_size(),
        button.scale_factor(),
    ) else {
        return Direction::Down;
    };
    let bpos = bpos.to_logical::<f64>(bscale);
    let bsize = bsize.to_logical::<f64>(bscale);
    let monitor = button
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| button.primary_monitor().ok().flatten());

    if FULLSCREEN.load(Ordering::SeqCst) {
        if let Some(m) = monitor {
            let s = m.scale_factor();
            set_panel_size(&panel, m.size().to_logical::<f64>(s));
            let _ = panel.set_position(m.position().to_logical::<f64>(s));
        }
        return Direction::Down;
    }

    let (pw, ph) = if SCENIC_PANEL.load(Ordering::SeqCst) {
        SCENIC_SIZE
    } else {
        STANDARD_SIZE
    };
    set_panel_size(&panel, LogicalSize::new(pw, ph));
    let margin = 8.0;
    let overlap = 6.0; // tuck the panel slightly under the button
    let mut x = bpos.x + bsize.width / 2.0 - pw / 2.0;
    let below = bpos.y + bsize.height - overlap;
    let above = bpos.y - ph + overlap;
    let mut dir = Direction::Down;
    let mut y = below;

    if let Some(m) = monitor {
        let s = m.scale_factor();
        let area = m.work_area();
        let (left, top) = (area.position.x as f64 / s, area.position.y as f64 / s);
        let (right, bottom) = (
            left + area.size.width as f64 / s,
            top + area.size.height as f64 / s,
        );
        x = x.clamp(left + margin, (right - pw - margin).max(left + margin));
        if below + ph > bottom && above >= top {
            dir = Direction::Up;
            y = above;
        }
    }

    let _ = panel.set_position(LogicalPosition::new(x, y));
    dir
}

/// Resize only when needed (resizing rebuilds the panel's render targets).
fn set_panel_size(panel: &WebviewWindow, size: LogicalSize<f64>) {
    let current = panel
        .inner_size()
        .ok()
        .zip(panel.scale_factor().ok())
        .map(|(sz, s)| sz.to_logical::<f64>(s));
    let same = current.is_some_and(|c| (c.width - size.width).abs() < 1.0 && (c.height - size.height).abs() < 1.0);
    if !same {
        let _ = panel.set_size(size);
    }
}

/// In full screen the panel sits above the menu bar and Dock, and the button above it.
fn apply_window_levels(app: &AppHandle) {
    #[cfg(target_os = "macos")]
    {
        let full = FULLSCREEN.load(Ordering::SeqCst);
        // NSFloatingWindowLevel = 3; NSStatusWindowLevel = 25 (above the menu bar at 24).
        let (panel_level, button_level) = if full { (26, 27) } else { (3, 3) };
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            if let Some(p) = window(&handle, PANEL) {
                set_level(&p, panel_level);
            }
            if let Some(b) = window(&handle, BUTTON) {
                set_level(&b, button_level);
            }
        });
    }
}

#[cfg(target_os = "macos")]
fn set_level(win: &WebviewWindow, level: isize) {
    use objc2_app_kit::NSWindow;
    if let Ok(ptr) = win.ns_window() {
        // SAFETY: Tauri hands us a valid NSWindow pointer; this runs on the main thread.
        let ns_window: &NSWindow = unsafe { &*(ptr as *const NSWindow) };
        ns_window.setLevel(level);
    }
}

fn set_fullscreen_mode(app: &AppHandle, on: bool) {
    FULLSCREEN.store(on, Ordering::SeqCst);
    // Tell the panel first, so it switches player before the window resizes.
    emit_mode(app);
    apply_window_levels(app);
    let visible = window(app, PANEL)
        .and_then(|p| p.is_visible().ok())
        .unwrap_or(false);
    if visible {
        position_panel(app);
    } else if on {
        open_panel(app);
    }
}

pub(crate) fn open_panel(app: &AppHandle) {
    let Some(panel) = window(app, PANEL) else { return };
    emit_mode(app);
    let dir = position_panel(app);
    let _ = panel.show();
    let _ = panel.set_focus();
    let _ = app.emit("panel:open", dir);
}

/// Ask the panel to animate closed; it hides its own window when the animation ends.
fn close_panel(app: &AppHandle) {
    let _ = app.emit("panel:close", ());
}

/// Close the panel once neither of our windows has focus (user clicked elsewhere).
/// Full screen stays up until you leave full screen.
fn close_panel_if_unfocused(app: &AppHandle) {
    if FULLSCREEN.load(Ordering::SeqCst) {
        return;
    }
    let (Some(button), Some(panel)) = (window(app, BUTTON), window(app, PANEL)) else {
        return;
    };
    let visible = panel.is_visible().unwrap_or(false);
    let focused =
        panel.is_focused().unwrap_or(false) || button.is_focused().unwrap_or(false);
    if visible && !focused {
        close_panel(app);
    }
}

/// Close the windowed panel on any click in another app (or the desktop).
///
/// Focus alone isn't reliable for this: as an accessory app the panel often
/// never becomes key, so it never "loses" focus either. A global monitor sees
/// every mouse-down delivered to other apps (no permission needed for mouse
/// events); clicks on our own windows never reach it.
#[cfg(target_os = "macos")]
fn close_on_outside_clicks(app: &AppHandle) {
    use block2::RcBlock;
    use objc2_app_kit::{NSEvent, NSEventMask};
    use std::ptr::NonNull;

    let handle = app.clone();
    let block = RcBlock::new(move |_event: NonNull<NSEvent>| {
        if FULLSCREEN.load(Ordering::SeqCst) {
            return;
        }
        if window(&handle, PANEL)
            .and_then(|p| p.is_visible().ok())
            .unwrap_or(false)
        {
            close_panel(&handle);
        }
    });
    let mask = NSEventMask::LeftMouseDown | NSEventMask::RightMouseDown | NSEventMask::OtherMouseDown;
    // The monitor lives as long as the app.
    std::mem::forget(NSEvent::addGlobalMonitorForEventsMatchingMask_handler(mask, &block));
}

// ---------- commands ----------

#[tauri::command]
fn toggle_panel(app: AppHandle) {
    let Some(panel) = window(&app, PANEL) else { return };
    if !panel.is_visible().unwrap_or(false) {
        open_panel(&app);
    } else if FULLSCREEN.load(Ordering::SeqCst) {
        // Full screen only goes away through "Exit Full Screen".
        let _ = panel.set_focus();
    } else {
        close_panel(&app);
    }
}

#[tauri::command]
fn reset_button_position(app: AppHandle) {
    if let Some(button) = window(&app, BUTTON) {
        if let Some(pos) = default_button_pos(&button) {
            let _ = button.set_position(pos);
        }
    }
}

#[tauri::command]
fn fullscreen_state() -> bool {
    FULLSCREEN.load(Ordering::SeqCst)
}

#[tauri::command]
fn toggle_fullscreen(app: AppHandle) {
    set_fullscreen_mode(&app, !FULLSCREEN.load(Ordering::SeqCst));
}

#[tauri::command]
fn panel_mode() -> PanelMode {
    panel_mode_now()
}

/// Choose the windowed panel's style (full screen is always Scenic).
#[tauri::command]
fn set_scenic_panel(app: AppHandle, on: bool) {
    SCENIC_PANEL.store(on, Ordering::SeqCst);
    save_settings(&app);
    emit_mode(&app);
    let visible = window(&app, PANEL)
        .and_then(|p| p.is_visible().ok())
        .unwrap_or(false);
    if visible && !FULLSCREEN.load(Ordering::SeqCst) {
        position_panel(&app);
    }
}

#[tauri::command]
fn quit(app: AppHandle) {
    app.exit(0);
}

/// Let the windows float over full-screen apps and follow you across Spaces.
#[cfg(target_os = "macos")]
fn float_everywhere(win: &WebviewWindow) {
    use objc2_app_kit::{NSWindow, NSWindowCollectionBehavior};
    if let Ok(ptr) = win.ns_window() {
        // SAFETY: Tauri hands us a valid NSWindow pointer; we're on the main thread in setup.
        let ns_window: &NSWindow = unsafe { &*(ptr as *const NSWindow) };
        ns_window.setCollectionBehavior(
            NSWindowCollectionBehavior::CanJoinAllSpaces
                | NSWindowCollectionBehavior::FullScreenAuxiliary
                | NSWindowCollectionBehavior::Stationary
                | NSWindowCollectionBehavior::IgnoresCycle,
        );
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            toggle_panel,
            reset_button_position,
            quit,
            fullscreen_state,
            toggle_fullscreen,
            panel_mode,
            set_scenic_panel,
            display::panel_geometry,
            display::cursor_in_panel,
            spotify::spotify_state,
            spotify::spotify_control,
            spotify::spotify_play,
            spotify::spotify_authorize,
        ])
        .setup(|app| {
            // No Dock icon or app menu: the hanging button is the whole UI.
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            let handle = app.handle().clone();
            let settings: Settings = load_json(&handle, "settings.json").unwrap_or_default();
            SCENIC_PANEL.store(settings.scenic_panel, Ordering::SeqCst);
            if let Some(button) = window(&handle, BUTTON) {
                if let Some(pos) = restored_button_pos(&handle, &button)
                    .or_else(|| default_button_pos(&button))
                {
                    let _ = button.set_position(pos);
                }
                #[cfg(target_os = "macos")]
                float_everywhere(&button);
                let _ = button.show();
            }
            #[cfg(target_os = "macos")]
            if let Some(panel) = window(&handle, PANEL) {
                float_everywhere(&panel);
            }
            #[cfg(target_os = "macos")]
            close_on_outside_clicks(&handle);
            Ok(())
        })
        .on_window_event(|win, event| {
            let app = win.app_handle().clone();
            match event {
                WindowEvent::Moved(_) if win.label() == BUTTON => {
                    // The panel follows the button while it's dragged.
                    if window(&app, PANEL)
                        .and_then(|p| p.is_visible().ok())
                        .unwrap_or(false)
                    {
                        position_panel(&app);
                    }
                    // Snap + save once the drag settles.
                    let generation = MOVE_GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
                    thread::spawn(move || {
                        thread::sleep(Duration::from_millis(400));
                        if MOVE_GENERATION.load(Ordering::SeqCst) == generation {
                            snap_and_save(&app);
                        }
                    });
                }
                WindowEvent::Focused(false) => {
                    // Wait a beat so focus can land on the other window first
                    // (e.g. clicking the button while the panel is open).
                    thread::spawn(move || {
                        thread::sleep(Duration::from_millis(120));
                        close_panel_if_unfocused(&app);
                    });
                }
                _ => {}
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Minecraft Jukebox");
}
