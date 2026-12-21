//! Where the panel sits on its display, in points and millimetres, so the
//! world inside it can be drawn as if seen through a real hole in the screen.

use serde::Serialize;
use tauri::WebviewWindow;

#[repr(C)]
#[derive(Clone, Copy)]
struct CGPoint {
    x: f64,
    y: f64,
}

#[repr(C)]
#[derive(Clone, Copy)]
struct CGSize {
    width: f64,
    height: f64,
}

#[repr(C)]
#[derive(Clone, Copy)]
struct CGRect {
    origin: CGPoint,
    size: CGSize,
}

#[cfg(target_os = "macos")]
#[link(name = "CoreGraphics", kind = "framework")]
unsafe extern "C" {
    fn CGGetDisplaysWithPoint(point: CGPoint, max: u32, displays: *mut u32, count: *mut u32) -> i32;
    /// Global points, origin at the top-left of the main display (same as Tauri's logical coordinates).
    fn CGDisplayBounds(display: u32) -> CGRect;
    /// Physical size in millimetres, from the display's EDID.
    fn CGDisplayScreenSize(display: u32) -> CGSize;
    fn CGEventCreate(source: *const std::ffi::c_void) -> *mut std::ffi::c_void;
    /// Global points, top-left origin.
    fn CGEventGetLocation(event: *mut std::ffi::c_void) -> CGPoint;
    fn CGEventSourceButtonState(state: i32, button: u32) -> bool;
}

#[cfg(target_os = "macos")]
#[link(name = "CoreFoundation", kind = "framework")]
unsafe extern "C" {
    fn CFRelease(cf: *const std::ffi::c_void);
}

/// Millimetres per point when a display doesn't report a believable size.
const FALLBACK_MM_PER_PT: f64 = 0.25;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PanelGeometry {
    /// Window rect in points, relative to its display's top-left corner.
    win_x: f64,
    win_y: f64,
    win_w: f64,
    win_h: f64,
    /// The display's size in points and in millimetres.
    disp_w: f64,
    disp_h: f64,
    mm_w: f64,
    mm_h: f64,
}

#[cfg(target_os = "macos")]
#[tauri::command]
pub fn panel_geometry(window: WebviewWindow) -> Option<PanelGeometry> {
    let scale = window.scale_factor().ok()?;
    let pos = window.outer_position().ok()?.to_logical::<f64>(scale);
    let size = window.inner_size().ok()?.to_logical::<f64>(scale);
    let centre = CGPoint {
        x: pos.x + size.width / 2.0,
        y: pos.y + size.height / 2.0,
    };
    let (mut id, mut count) = (0u32, 0u32);
    // SAFETY: plain CoreGraphics queries with valid out-pointers for one display.
    let found = unsafe { CGGetDisplaysWithPoint(centre, 1, &mut id, &mut count) };
    if found != 0 || count == 0 {
        return None;
    }
    // SAFETY: `id` is a display ID CoreGraphics just returned.
    let (bounds, mut mm) = unsafe { (CGDisplayBounds(id), CGDisplayScreenSize(id)) };
    // Some displays report nothing, or nonsense; fall back to a typical pixel pitch.
    let mm_per_pt = mm.width / bounds.size.width;
    if !(0.12..=0.45).contains(&mm_per_pt) {
        mm = CGSize {
            width: bounds.size.width * FALLBACK_MM_PER_PT,
            height: bounds.size.height * FALLBACK_MM_PER_PT,
        };
    }
    Some(PanelGeometry {
        win_x: pos.x - bounds.origin.x,
        win_y: pos.y - bounds.origin.y,
        win_w: size.width,
        win_h: size.height,
        disp_w: bounds.size.width,
        disp_h: bounds.size.height,
        mm_w: mm.width,
        mm_h: mm.height,
    })
}

#[cfg(not(target_os = "macos"))]
#[tauri::command]
pub fn panel_geometry(_window: WebviewWindow) -> Option<PanelGeometry> {
    None
}

/// The mouse position relative to the window's top-left corner, in points,
/// wherever the mouse is on screen (drives the look-around parallax).
#[cfg(target_os = "macos")]
#[tauri::command]
pub fn cursor_in_panel(window: WebviewWindow) -> Option<(f64, f64)> {
    let scale = window.scale_factor().ok()?;
    let pos = window.outer_position().ok()?.to_logical::<f64>(scale);
    // SAFETY: a NULL source is allowed; the event is released right after reading it.
    let p = unsafe {
        let event = CGEventCreate(std::ptr::null());
        if event.is_null() {
            return None;
        }
        let p = CGEventGetLocation(event);
        CFRelease(event);
        p
    };
    Some((p.x - pos.x, p.y - pos.y))
}

#[cfg(not(target_os = "macos"))]
#[tauri::command]
pub fn cursor_in_panel(_window: WebviewWindow) -> Option<(f64, f64)> {
    None
}

/// Is the left mouse button held down right now? (Tells your drags apart from
/// macOS moving a window itself, e.g. when a display goes to sleep.)
#[cfg(target_os = "macos")]
pub fn mouse_down() -> bool {
    // kCGEventSourceStateCombinedSessionState = 0, kCGMouseButtonLeft = 0.
    // SAFETY: a plain query with no pointers.
    unsafe { CGEventSourceButtonState(0, 0) }
}

#[cfg(not(target_os = "macos"))]
pub fn mouse_down() -> bool {
    false
}
