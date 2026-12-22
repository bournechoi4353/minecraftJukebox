# Minecraft Jukebox

**[Download for macOS](https://github.com/bournechoi4353/minecraftJukebox/releases)** · [View source on GitHub](https://github.com/bournechoi4353/minecraftJukebox)

A small oak Minecraft button that floats near the top of your Mac screen. Click it and a Minecraft-style player drops down to control Spotify: your playlists are bookshelves, their songs are music discs, and the jukebox plays and pauses. Click anywhere else and it closes.

There are two players:

- **Standard** (the default): a compact Minecraft GUI panel with a little room of bookshelves around the jukebox, the song that's playing, and the playback buttons.
- **Scenic**: a hole through your screen, looking out from a deck on a cliff over a Minecraft valley, with the jukebox in the railing and your playlists in a clifftop library.

Right-click the button and choose **Panel Style** to pick which one drops down. Full screen is always Scenic.

## How it works

- **Tauri 2 (Rust) + React/TypeScript.** There are two windows: the floating button (`button.html`) and the drop-down panel (`panel.html`).
- **Spotify control goes through AppleScript.** The app talks to the Spotify desktop app directly, so Premium isn't required. See `src-tauri/src/spotify.rs`.
- **The button can be moved.** Drag it anywhere; it snaps to screen edges and remembers where it was, even with displays at different scaling. When displays sleep, wake or get unplugged, macOS moves windows around; the app puts the button (and a full-screen panel) back once the displays settle, and only your own drags change where it lives. Right-click it to go full screen, pick the panel style, move it back to the top, or quit.
- **Rearrange songs by dragging their discs.** Open a bookshelf, drag a disc to another slot, and the song moves there in your Spotify playlist (a plain click still plays it). This works on your own and collaborative playlists; Spotify doesn't let apps reorder Liked Songs or other people's playlists. Logins from before this feature need to reconnect once to allow it; the app asks the first time you try.
- **Scenic is a hole through your screen.** The view is drawn as if your eye were 60 cm in front of the display, so the panel's position on screen sets the angle you look through it (`src/world/hole.ts`). The mouse stands in for your head: the view turns slightly toward the pointer, and drifts slowly when the mouse rests.
- **The sky follows your clock.** Sunrise behind you, a high sun at midday, golden hour and sunset over the far end of the valley, then a starry night lit by the moon (in tonight's real phase) and the lanterns, whose glow also reaches the frame around the view (`src/world/daylight.ts`). Sunrise and sunset come from the date at a mid-latitude, since the app doesn't ask for your location. To preview another time in the browser, open `panel.html?time=21:30`.
- **Full screen (always Scenic).** Press F11 (fn+F11 on most Macs) or ⌃⌘F in the panel, or use the button's right-click menu. The panel then covers the whole display, above the menu bar, and stays up while you work on other displays or click elsewhere, until you choose Exit Full Screen (or press the shortcut again). The GUI scales up like the game's automatic GUI scale.

## Run it

```sh
npm install
npm run tauri dev
```

You'll need Rust (`brew install rustup && rustup default stable`) and the Spotify desktop app. The first time the app controls Spotify, macOS asks for permission.

## Assets

The Minecraft textures, sounds and the Monocraft font go in `assets/minecraft/`, which Vite serves as the public folder. They belong to Mojang. They are committed because this repo is private; if the repo is ever made public, remove them and add the folder to `.gitignore`. `assets/minecraft/SOURCES.md` lists where each file came from.
