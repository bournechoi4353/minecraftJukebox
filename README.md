# Minecraft Jukebox

A small stone Minecraft button that floats near the top of your Mac screen. Click it and a jukebox room drops down to control Spotify.

## How it works

- **Tauri 2 (Rust) + React/TypeScript.** There are two windows: the floating button (`button.html`) and the drop-down panel (`panel.html`).
- **Spotify control goes through AppleScript.** The app talks to the Spotify desktop app directly, so Premium isn't required. See `src-tauri/src/spotify.rs`.
- **The button can be moved.** Drag it anywhere; it snaps to screen edges and remembers where it was. Right-click it to move it back to the top or to quit.

## Run it

```sh
npm install
npm run tauri dev
```

You'll need Rust (`brew install rustup && rustup default stable`) and the Spotify desktop app. The first time the app controls Spotify, macOS asks for permission.

## Assets

The Minecraft textures, sounds and the Monocraft font go in `assets/minecraft/`, which Vite serves as the public folder. They belong to Mojang. They are committed because this repo is private; if the repo is ever made public, remove them and add the folder to `.gitignore`. `assets/minecraft/SOURCES.md` lists where each file came from.
