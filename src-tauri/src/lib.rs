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
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, WebviewWindow,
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
/// Set when you start dragging the button (macOS moving it doesn't count), until it's saved.
static USER_MOVED: AtomicBool = AtomicBool::new(false);
/// Bumped on every display change; the tidy-up only runs once they stop.
static DISPLAY_GENERATION: AtomicU64 = AtomicU64::new(0);

/// Where you keep the button: its top-left corner in points (global, top-left
/// origin). Points mean the same thing on every display; pixels don't (a 2x
/// display has twice as many), which used to land the button on the wrong one.
#[derive(Serialize, Deserialize, Clone, Copy)]
struct ButtonHome {
    x: f64,
    y: f64,
}

/// How older versions saved it: pixels at the main display's scale.
#[derive(Deserialize)]
struct OldButtonPos {
    x: i32,
    y: i32,
}

/// A rectangle in points.
#[derive(Clone, Copy)]
struct Rect {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

impl Rect {
    fn contains(&self, x: f64, y: f64) -> bool {
        x >= self.x && x < self.x + self.w && y >= self.y && y < self.y + self.h
    }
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

const HOME_FILE: &str = "button-home.json";

fn load_home(app: &AppHandle) -> Option<ButtonHome> {
    if let Some(home) = load_json(app, HOME_FILE) {
        return Some(home);
    }
    let old: OldButtonPos = load_json(app, "button.json")?;
    let scale = app.primary_monitor().ok().flatten().map_or(1.0, |m| m.scale_factor());
    Some(ButtonHome {
        x: old.x as f64 / scale,
        y: old.y as f64 / scale,
    })
}

fn save_home(app: &AppHandle, home: ButtonHome) {
    save_json(app, HOME_FILE, &home);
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

// ---------- button placement ----------

/// A display's whole area and its usable area (without the menu bar and Dock), in points.
fn display_rects(m: &tauri::Monitor) -> (Rect, Rect) {
    let s = m.scale_factor();
    let (pos, size) = (m.position().to_logical::<f64>(s), m.size().to_logical::<f64>(s));
    let area = m.work_area();
    let (apos, asize) = (area.position.to_logical::<f64>(s), area.size.to_logical::<f64>(s));
    (
        Rect { x: pos.x, y: pos.y, w: size.width, h: size.height },
        Rect { x: apos.x, y: apos.y, w: asize.width, h: asize.height },
    )
}

/// The button's own rect, in points.
fn button_rect(button: &WebviewWindow) -> Option<Rect> {
    let s = button.scale_factor().ok()?;
    let pos = button.outer_position().ok()?.to_logical::<f64>(s);
    let size = button.outer_size().ok()?.to_logical::<f64>(s);
    Some(Rect { x: pos.x, y: pos.y, w: size.width, h: size.height })
}

/// The usable area of the display whose whole area contains this point.
fn work_area_at(app: &AppHandle, x: f64, y: f64) -> Option<Rect> {
    app.available_monitors()
        .ok()?
        .iter()
        .map(display_rects)
        .find(|(full, _)| full.contains(x, y))
        .map(|(_, area)| area)
}

/// Top-center of the main display, just under the menu bar.
fn default_home(app: &AppHandle, size: (f64, f64)) -> Option<ButtonHome> {
    let (_, area) = display_rects(&app.primary_monitor().ok()??);
    Some(ButtonHome { x: area.x + (area.w - size.0) / 2.0, y: area.y })
}

/// Keep a button rect inside a display's usable area, snapping it onto nearby edges.
fn snapped(home: ButtonHome, size: (f64, f64), area: Rect) -> ButtonHome {
    let right = (area.x + area.w - size.0).max(area.x);
    let bottom = (area.y + area.h - size.1).max(area.y);
    let mut x = home.x.clamp(area.x, right);
    let mut y = home.y.clamp(area.y, bottom);
    if x - area.x < SNAP_DISTANCE {
        x = area.x;
    } else if right - x < SNAP_DISTANCE {
        x = right;
    }
    if y - area.y < SNAP_DISTANCE {
        y = area.y;
    } else if bottom - y < SNAP_DISTANCE {
        y = bottom;
    }
    ButtonHome { x, y }
}

fn move_button(button: &WebviewWindow, to: ButtonHome) {
    if let Some(r) = button_rect(button) {
        if (r.x - to.x).abs() < 0.5 && (r.y - to.y).abs() < 0.5 {
            return;
        }
    }
    let _ = button.set_position(LogicalPosition::new(to.x, to.y));
}

/// Put the button where you keep it, if that display is connected; otherwise
/// top-center of the main display, without forgetting where you keep it (so
/// it goes back once that display returns).
fn place_button(app: &AppHandle) {
    let Some(button) = window(app, BUTTON) else { return };
    let Some(r) = button_rect(&button) else { return };
    let size = (r.w, r.h);
    let home = load_home(app).and_then(|h| {
        let area = work_area_at(app, h.x + size.0 / 2.0, h.y + size.1 / 2.0)?;
        Some(snapped(h, size, area))
    });
    if let Some(to) = home.or_else(|| default_home(app, size)) {
        move_button(&button, to);
    }
}

/// After you drag the button: keep it on screen, snap it to nearby edges, and remember it.
fn snap_and_save(app: &AppHandle) {
    let Some(button) = window(app, BUTTON) else { return };
    let Some(r) = button_rect(&button) else { return };
    let here = ButtonHome { x: r.x, y: r.y };
    let to = match work_area_at(app, r.x + r.w / 2.0, r.y + r.h / 2.0) {
        Some(area) => snapped(here, (r.w, r.h), area),
        None => here,
    };
    move_button(&button, to);
    save_home(app, to);
}

/// Displays came, went, woke up or changed resolution. While that happens macOS
/// shoves windows onto whatever screens are left; once things settle, put the
/// button back where you keep it and the panel back with it.
fn displays_changed(app: &AppHandle) {
    let generation = DISPLAY_GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    let app = app.clone();
    thread::spawn(move || {
        // Screens wake one at a time: tidy up once they've gone quiet, and again
        // a little later in case a slow one only just arrived.
        for delay in [1200, 3500] {
            thread::sleep(Duration::from_millis(delay));
            if DISPLAY_GENERATION.load(Ordering::SeqCst) != generation {
                return;
            }
            let handle = app.clone();
            let _ = app.run_on_main_thread(move || settle_windows(&handle));
        }
    });
}

fn settle_windows(app: &AppHandle) {
    place_button(app);
    if let Some(button) = window(app, BUTTON) {
        let _ = button.show();
    }
    apply_window_levels(app);
    if window(app, PANEL)
        .and_then(|p| p.is_visible().ok())
        .unwrap_or(false)
    {
        position_panel(app);
    }
}

/// Hear about display changes and wake-ups from macOS.
#[cfg(target_os = "macos")]
fn watch_displays(app: &AppHandle) {
    use block2::RcBlock;
    use objc2_app_kit::{
        NSApplicationDidChangeScreenParametersNotification, NSWorkspace,
        NSWorkspaceDidWakeNotification, NSWorkspaceScreensDidWakeNotification,
    };
    use objc2_foundation::{NSNotification, NSNotificationCenter};
    use std::ptr::NonNull;

    let handle = app.clone();
    let block = RcBlock::new(move |_note: NonNull<NSNotification>| displays_changed(&handle));
    // SAFETY: standard notification names; the block only clones an AppHandle and
    // spawns a thread, so it's fine to run on whichever thread posts. The
    // observers live as long as the app.
    unsafe {
        let center = NSNotificationCenter::defaultCenter();
        std::mem::forget(center.addObserverForName_object_queue_usingBlock(
            Some(NSApplicationDidChangeScreenParametersNotification),
            None,
            None,
            &block,
        ));
        let workspace = NSWorkspace::sharedWorkspace().notificationCenter();
        for name in [NSWorkspaceDidWakeNotification, NSWorkspaceScreensDidWakeNotification] {
            std::mem::forget(workspace.addObserverForName_object_queue_usingBlock(
                Some(name),
                None,
                None,
                &block,
            ));
        }
    }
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

/// The button page is about to start a window drag.
#[tauri::command]
fn button_drag_started() {
    USER_MOVED.store(true, Ordering::SeqCst);
}

#[tauri::command]
fn reset_button_position(app: AppHandle) {
    let Some(button) = window(&app, BUTTON) else { return };
    let Some(r) = button_rect(&button) else { return };
    if let Some(home) = default_home(&app, (r.w, r.h)) {
        move_button(&button, home);
        save_home(&app, home);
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
            button_drag_started,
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
            place_button(&handle);
            if let Some(button) = window(&handle, BUTTON) {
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
            #[cfg(target_os = "macos")]
            watch_displays(&handle);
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
                    // Only your drags count: macOS also moves the button (when a
                    // display sleeps, say), and that mustn't become its new home.
                    if !USER_MOVED.load(Ordering::SeqCst) {
                        return;
                    }
                    // Snap + save once you let go and it settles.
                    let generation = MOVE_GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
                    thread::spawn(move || {
                        thread::sleep(Duration::from_millis(400));
                        while display::mouse_down() {
                            thread::sleep(Duration::from_millis(100));
                        }
                        if MOVE_GENERATION.load(Ordering::SeqCst) == generation
                            && USER_MOVED.swap(false, Ordering::SeqCst)
                        {
                            let handle = app.clone();
                            let _ = app.run_on_main_thread(move || snap_and_save(&handle));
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
