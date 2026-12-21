import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { CheckMenuItem, Menu, PredefinedMenuItem, Submenu } from "@tauri-apps/api/menu";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { play, preload, SOUNDS } from "../lib/sound";
import { isLoggedIn, logout } from "../lib/spotifyAuth";

/** Pointer travel (px) before a press turns into a drag. */
const DRAG_THRESHOLD = 4;
/** Keep the button visibly pushed in for at least this long on a quick click. */
const MIN_PRESS_MS = 90;

type Press = { x: number; y: number; at: number; dragging: boolean };

export function HangingButton() {
  const [pressed, setPressed] = useState(false);
  const press = useRef<Press | null>(null);

  useEffect(() => {
    void preload(SOUNDS.click);
  }, []);

  function onPointerDown(e: React.PointerEvent) {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    press.current = { x: e.screenX, y: e.screenY, at: performance.now(), dragging: false };
    setPressed(true);
  }

  function onPointerMove(e: React.PointerEvent) {
    const p = press.current;
    if (!p || p.dragging) return;
    if (Math.hypot(e.screenX - p.x, e.screenY - p.y) > DRAG_THRESHOLD) {
      // Hand off to a native window drag. macOS swallows the pointerup that ends it.
      p.dragging = true;
      setPressed(false);
      // Tell the app it's you moving the button (so it remembers the spot).
      void invoke("button_drag_started");
      void getCurrentWindow().startDragging();
    }
  }

  function onPointerUp() {
    const p = press.current;
    press.current = null;
    if (!p || p.dragging) return;
    play(SOUNDS.click, 0.6);
    void invoke("toggle_panel");
    const held = performance.now() - p.at;
    window.setTimeout(() => setPressed(false), Math.max(0, MIN_PRESS_MS - held));
  }

  function onPointerCancel() {
    press.current = null;
    setPressed(false);
  }

  async function onContextMenu(e: React.MouseEvent) {
    e.preventDefault();
    const fullscreen = await invoke<boolean>("fullscreen_state").catch(() => false);
    const { scenicPanel: scenic } = await invoke<{ scenicPanel: boolean }>("panel_mode").catch(() => ({ scenicPanel: false }));
    // The windowed panel's style; full screen is always Scenic.
    const style = await Submenu.new({
      text: "Panel Style",
      items: [
        await CheckMenuItem.new({
          id: "style-standard",
          text: "Standard",
          checked: !scenic,
          action: () => void invoke("set_scenic_panel", { on: false }),
        }),
        await CheckMenuItem.new({
          id: "style-scenic",
          text: "Scenic",
          checked: scenic,
          action: () => void invoke("set_scenic_panel", { on: true }),
        }),
      ],
    });
    const menu = await Menu.new({
      items: [
        {
          id: "fullscreen",
          text: fullscreen ? "Exit Full Screen" : "Scenic Full Screen",
          action: () => void invoke("toggle_fullscreen"),
        },
        style,
        {
          id: "reset",
          text: "Move Button Back to Top",
          action: () => void invoke("reset_button_position"),
        },
        ...(isLoggedIn()
          ? [{ id: "logout", text: "Disconnect Spotify", action: () => logout() }]
          : []),
        await PredefinedMenuItem.new({ item: "Separator" }),
        { id: "quit", text: "Quit Minecraft Jukebox", action: () => void invoke("quit") },
      ],
    });
    await menu.popup();
  }

  return (
    <div className="stage">
      <div
        className={`oak-button${pressed ? " is-pressed" : ""}`}
        role="button"
        aria-label="Open jukebox"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onContextMenu={onContextMenu}
      >
        <div className="oak-button__shadow" />
        <div className="oak-button__box">
          <div className="oak-button__bottom" />
          <div className="oak-button__front" />
        </div>
      </div>
    </div>
  );
}
