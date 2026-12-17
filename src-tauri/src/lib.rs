mod display;
mod spotify;

use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::PathBuf,
    sync::atomic::{AtomicU64, Ordering},
    thread,
    time::Duration,
};
use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, WebviewWindow, WindowEvent,
};

const BUTTON: &str = "button";
const PANEL: &str = "panel";
/// Logical size of the drop-down panel window (must match tauri.conf.json).
const PANEL_SIZE: (f64, f64) = (1024.0, 576.0);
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

// ---------- button position persistence ----------

fn pos_file(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|dir| dir.join("button.json"))
}

fn load_pos(app: &AppHandle) -> Option<ButtonPos> {
    let text = fs::read_to_string(pos_file(app)?).ok()?;
    serde_json::from_str(&text).ok()
}

fn save_pos(app: &AppHandle, pos: ButtonPos) {
    if let Some(file) = pos_file(app) {
        if let Some(dir) = file.parent() {
            let _ = fs::create_dir_all(dir);
        }
        if let Ok(json) = serde_json::to_string(&pos) {
            let _ = fs::write(file, json);
        }
    }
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

/// Place the panel under the button (or above it if there's no room below).
fn position_panel(app: &AppHandle) -> Direction {
    let (Some(button), Some(panel)) = (window(app, BUTTON), window(app, PANEL)) else {
        return Direction::Down;
    };
    let (Ok(bpos), Ok(bsize), Ok(scale)) = (
        button.outer_position(),
        button.outer_size(),
        button.scale_factor(),
    ) else {
        return Direction::Down;
    };
    let psize = LogicalSize::new(PANEL_SIZE.0, PANEL_SIZE.1).to_physical::<i32>(scale);
    let monitor = button
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| button.primary_monitor().ok().flatten());

    let margin = (8.0 * scale) as i32;
    let overlap = (6.0 * scale) as i32; // tuck the panel slightly under the button
    let mut x = bpos.x + bsize.width as i32 / 2 - psize.width / 2;
    let below = bpos.y + bsize.height as i32 - overlap;
    let above = bpos.y - psize.height + overlap;
    let mut dir = Direction::Down;
    let mut y = below;

    if let Some(monitor) = monitor {
        let area = monitor.work_area();
        let (left, top) = (area.position.x, area.position.y);
        let (right, bottom) = (
            left + area.size.width as i32,
            top + area.size.height as i32,
        );
        x = x.clamp(left + margin, (right - psize.width - margin).max(left + margin));
        if below + psize.height > bottom && above >= top {
            dir = Direction::Up;
            y = above;
        }
    }

    let _ = panel.set_position(PhysicalPosition::new(x, y));
    dir
}

pub(crate) fn open_panel(app: &AppHandle) {
    let Some(panel) = window(app, PANEL) else { return };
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
fn close_panel_if_unfocused(app: &AppHandle) {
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

// ---------- commands ----------

#[tauri::command]
fn toggle_panel(app: AppHandle) {
    let Some(panel) = window(&app, PANEL) else { return };
    if panel.is_visible().unwrap_or(false) {
        close_panel(&app);
    } else {
        open_panel(&app);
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
            display::panel_geometry,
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
