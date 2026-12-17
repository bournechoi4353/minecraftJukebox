# Minecraft Jukebox

A small oak Minecraft button that floats near the top of your Mac screen. Click it and a hole opens below it, looking out from a deck on a cliff over a Minecraft valley, with a jukebox and bookshelves to control Spotify. Click anywhere else and it closes.

## How it works

- **Tauri 2 (Rust) + React/TypeScript.** There are two windows: the floating button (`button.html`) and the drop-down panel (`panel.html`).
- **Spotify control goes through AppleScript.** The app talks to the Spotify desktop app directly, so Premium isn't required. See `src-tauri/src/spotify.rs`.
- **The button can be moved.** Drag it anywhere; it snaps to screen edges and remembers where it was. Right-click it to go full screen, move it back to the top, or quit.
- **The panel is a hole through your screen.** The view is drawn as if your eye were 60 cm in front of the display, so the panel's position on screen sets the angle you look through it (`src/world/hole.ts`). The mouse stands in for your head: the view turns slightly toward the pointer, and drifts slowly when the mouse rests.
- **The sky follows your clock.** Sunrise behind you, a high sun at midday, golden hour and sunset over the far end of the valley, then a starry night lit by the moon (in tonight's real phase) and the lanterns (`src/world/daylight.ts`). Sunrise and sunset come from the date at a mid-latitude, since the app doesn't ask for your location. To preview another time in the browser, open `panel.html?time=21:30`.
- **Full screen.** Press F11 (fn+F11 on most Macs) or ⌃⌘F in the panel, or use the button's right-click menu. The panel then covers the whole display, above the menu bar, and stays up while you work on other displays or click elsewhere, until you choose Exit Full Screen (or press the shortcut again). The GUI scales up like the game's automatic GUI scale.

## Run it

```sh
npm install
npm run tauri dev
```

You'll need Rust (`brew install rustup && rustup default stable`) and the Spotify desktop app. The first time the app controls Spotify, macOS asks for permission.

## Assets

The Minecraft textures, sounds and the Monocraft font go in `assets/minecraft/`, which Vite serves as the public folder. They belong to Mojang. They are committed because this repo is private; if the repo is ever made public, remove them and add the folder to `.gitignore`. `assets/minecraft/SOURCES.md` lists where each file came from.
