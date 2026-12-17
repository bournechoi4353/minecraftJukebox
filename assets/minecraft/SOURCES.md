# Minecraft asset sources

No local Minecraft install was found (~/Library/Application Support/minecraft missing). Textures and sounds come from the official Mojang distribution of Minecraft Java Edition 26.4 (the same files the launcher downloads):
- Client jar: https://piston-data.mojang.com/v1/objects/4c2bf9e253762186ec9d85a4583ace96caa2a82e/client.jar (sha1 verified); textures extracted from assets/minecraft/textures/.
- Sounds: asset index 36 (https://piston-meta.mojang.com/v1/packages/9d2dac093022146e1b00fcf43366ead3177b0c3d/36.json), objects fetched from https://resources.download.minecraft.net/<hash[:2]>/<hash> (sha1 verified).
- Renders (isometric, 300x300): Minecraft Wiki, URLs below.
- Fonts: Monocraft v4.2.1, SIL OFL 1.1, https://github.com/IdreesInc/Monocraft/releases/tag/v4.2.1 (license: fonts/Monocraft-LICENSE).
- Every .ogg has a .wav converted with ffmpeg next to it.
- Button click sounds: ui.button.click, block.stone_button.click_on/off use random/click; wooden button click_on/off use random/wood_click. No separate stone/wood button sound files exist in the 26.4 index.
- Not collected: music disc songs (by request). Font 'Minecraftia' not fetched (Monocraft suffices).

| File | Source | Size / duration |
|---|---|---|
| fonts/Monocraft-Bold.ttf | Monocraft v4.2.1 release (Monocraft-ttf.zip) | TrueType |
| fonts/Monocraft-LICENSE | https://raw.githubusercontent.com/IdreesInc/Monocraft/main/LICENSE | 4377 bytes |
| fonts/Monocraft.ttf | Monocraft v4.2.1 release (Monocraft-ttf.zip) | TrueType |
| sounds/block/chiseled_bookshelf/insert1.ogg | Mojang asset index 36 (sounds/block/chiseled_bookshelf/insert1.ogg) | 0.49s |
| sounds/block/chiseled_bookshelf/insert1.wav | Mojang asset index 36 (sounds/block/chiseled_bookshelf/insert1.ogg) -> ffmpeg wav | 0.49s |
| sounds/block/chiseled_bookshelf/insert2.ogg | Mojang asset index 36 (sounds/block/chiseled_bookshelf/insert2.ogg) | 0.47s |
| sounds/block/chiseled_bookshelf/insert2.wav | Mojang asset index 36 (sounds/block/chiseled_bookshelf/insert2.ogg) -> ffmpeg wav | 0.46s |
| sounds/block/chiseled_bookshelf/insert3.ogg | Mojang asset index 36 (sounds/block/chiseled_bookshelf/insert3.ogg) | 0.31s |
| sounds/block/chiseled_bookshelf/insert3.wav | Mojang asset index 36 (sounds/block/chiseled_bookshelf/insert3.ogg) -> ffmpeg wav | 0.30s |
| sounds/block/chiseled_bookshelf/insert4.ogg | Mojang asset index 36 (sounds/block/chiseled_bookshelf/insert4.ogg) | 0.52s |
| sounds/block/chiseled_bookshelf/insert4.wav | Mojang asset index 36 (sounds/block/chiseled_bookshelf/insert4.ogg) -> ffmpeg wav | 0.52s |
| sounds/block/chiseled_bookshelf/insert_enchanted1.ogg | Mojang asset index 36 (sounds/block/chiseled_bookshelf/insert_enchanted1.ogg) | 1.61s |
| sounds/block/chiseled_bookshelf/insert_enchanted1.wav | Mojang asset index 36 (sounds/block/chiseled_bookshelf/insert_enchanted1.ogg) -> ffmpeg wav | 1.61s |
| sounds/block/chiseled_bookshelf/insert_enchanted2.ogg | Mojang asset index 36 (sounds/block/chiseled_bookshelf/insert_enchanted2.ogg) | 1.91s |
| sounds/block/chiseled_bookshelf/insert_enchanted2.wav | Mojang asset index 36 (sounds/block/chiseled_bookshelf/insert_enchanted2.ogg) -> ffmpeg wav | 1.91s |
| sounds/block/chiseled_bookshelf/insert_enchanted3.ogg | Mojang asset index 36 (sounds/block/chiseled_bookshelf/insert_enchanted3.ogg) | 1.71s |
| sounds/block/chiseled_bookshelf/insert_enchanted3.wav | Mojang asset index 36 (sounds/block/chiseled_bookshelf/insert_enchanted3.ogg) -> ffmpeg wav | 1.71s |
| sounds/block/chiseled_bookshelf/insert_enchanted4.ogg | Mojang asset index 36 (sounds/block/chiseled_bookshelf/insert_enchanted4.ogg) | 2.04s |
| sounds/block/chiseled_bookshelf/insert_enchanted4.wav | Mojang asset index 36 (sounds/block/chiseled_bookshelf/insert_enchanted4.ogg) -> ffmpeg wav | 2.04s |
| sounds/block/chiseled_bookshelf/pickup1.ogg | Mojang asset index 36 (sounds/block/chiseled_bookshelf/pickup1.ogg) | 0.39s |
| sounds/block/chiseled_bookshelf/pickup1.wav | Mojang asset index 36 (sounds/block/chiseled_bookshelf/pickup1.ogg) -> ffmpeg wav | 0.39s |
| sounds/block/chiseled_bookshelf/pickup2.ogg | Mojang asset index 36 (sounds/block/chiseled_bookshelf/pickup2.ogg) | 0.46s |
| sounds/block/chiseled_bookshelf/pickup2.wav | Mojang asset index 36 (sounds/block/chiseled_bookshelf/pickup2.ogg) -> ffmpeg wav | 0.48s |
| sounds/block/chiseled_bookshelf/pickup3.ogg | Mojang asset index 36 (sounds/block/chiseled_bookshelf/pickup3.ogg) | 0.51s |
| sounds/block/chiseled_bookshelf/pickup3.wav | Mojang asset index 36 (sounds/block/chiseled_bookshelf/pickup3.ogg) -> ffmpeg wav | 0.51s |
| sounds/block/chiseled_bookshelf/pickup_enchanted1.ogg | Mojang asset index 36 (sounds/block/chiseled_bookshelf/pickup_enchanted1.ogg) | 1.92s |
| sounds/block/chiseled_bookshelf/pickup_enchanted1.wav | Mojang asset index 36 (sounds/block/chiseled_bookshelf/pickup_enchanted1.ogg) -> ffmpeg wav | 1.92s |
| sounds/block/chiseled_bookshelf/pickup_enchanted2.ogg | Mojang asset index 36 (sounds/block/chiseled_bookshelf/pickup_enchanted2.ogg) | 1.92s |
| sounds/block/chiseled_bookshelf/pickup_enchanted2.wav | Mojang asset index 36 (sounds/block/chiseled_bookshelf/pickup_enchanted2.ogg) -> ffmpeg wav | 1.92s |
| sounds/block/chiseled_bookshelf/pickup_enchanted3.ogg | Mojang asset index 36 (sounds/block/chiseled_bookshelf/pickup_enchanted3.ogg) | 1.88s |
| sounds/block/chiseled_bookshelf/pickup_enchanted3.wav | Mojang asset index 36 (sounds/block/chiseled_bookshelf/pickup_enchanted3.ogg) -> ffmpeg wav | 1.88s |
| sounds/item/book/close_put1.ogg | Mojang asset index 36 (sounds/item/book/close_put1.ogg) | 0.35s |
| sounds/item/book/close_put1.wav | Mojang asset index 36 (sounds/item/book/close_put1.ogg) -> ffmpeg wav | 0.35s |
| sounds/item/book/close_put2.ogg | Mojang asset index 36 (sounds/item/book/close_put2.ogg) | 0.39s |
| sounds/item/book/close_put2.wav | Mojang asset index 36 (sounds/item/book/close_put2.ogg) -> ffmpeg wav | 0.39s |
| sounds/item/book/open_flip1.ogg | Mojang asset index 36 (sounds/item/book/open_flip1.ogg) | 0.77s |
| sounds/item/book/open_flip1.wav | Mojang asset index 36 (sounds/item/book/open_flip1.ogg) -> ffmpeg wav | 0.77s |
| sounds/item/book/open_flip2.ogg | Mojang asset index 36 (sounds/item/book/open_flip2.ogg) | 0.69s |
| sounds/item/book/open_flip2.wav | Mojang asset index 36 (sounds/item/book/open_flip2.ogg) -> ffmpeg wav | 0.69s |
| sounds/item/book/open_flip3.ogg | Mojang asset index 36 (sounds/item/book/open_flip3.ogg) | 0.53s |
| sounds/item/book/open_flip3.wav | Mojang asset index 36 (sounds/item/book/open_flip3.ogg) -> ffmpeg wav | 0.53s |
| sounds/note/bass.ogg | Mojang asset index 36 (sounds/note/bass.ogg) | 0.50s |
| sounds/note/bass.wav | Mojang asset index 36 (sounds/note/bass.ogg) -> ffmpeg wav | 0.50s |
| sounds/note/bell.ogg | Mojang asset index 36 (sounds/note/bell.ogg) | 0.44s |
| sounds/note/bell.wav | Mojang asset index 36 (sounds/note/bell.ogg) -> ffmpeg wav | 0.43s |
| sounds/note/bit.ogg | Mojang asset index 36 (sounds/note/bit.ogg) | 0.38s |
| sounds/note/bit.wav | Mojang asset index 36 (sounds/note/bit.ogg) -> ffmpeg wav | 0.38s |
| sounds/note/flute.ogg | Mojang asset index 36 (sounds/note/flute.ogg) | 0.61s |
| sounds/note/flute.wav | Mojang asset index 36 (sounds/note/flute.ogg) -> ffmpeg wav | 0.61s |
| sounds/note/guitar.ogg | Mojang asset index 36 (sounds/note/guitar.ogg) | 0.57s |
| sounds/note/guitar.wav | Mojang asset index 36 (sounds/note/guitar.ogg) -> ffmpeg wav | 0.56s |
| sounds/note/harp.ogg | Mojang asset index 36 (sounds/note/harp.ogg) | 0.56s |
| sounds/note/harp.wav | Mojang asset index 36 (sounds/note/harp.ogg) -> ffmpeg wav | 0.56s |
| sounds/note/hat.ogg | Mojang asset index 36 (sounds/note/hat.ogg) | 0.06s |
| sounds/note/hat.wav | Mojang asset index 36 (sounds/note/hat.ogg) -> ffmpeg wav | 0.06s |
| sounds/note/pling.ogg | Mojang asset index 36 (sounds/note/pling.ogg) | 0.65s |
| sounds/note/pling.wav | Mojang asset index 36 (sounds/note/pling.ogg) -> ffmpeg wav | 0.64s |
| sounds/ui/click.ogg | Mojang asset index 36 (sounds/random/click.ogg) | 0.28s |
| sounds/ui/click.wav | Mojang asset index 36 (sounds/random/click.ogg) -> ffmpeg wav | 0.28s |
| sounds/ui/click_stereo.ogg | Mojang asset index 36 (sounds/random/click_stereo.ogg) | 0.28s |
| sounds/ui/click_stereo.wav | Mojang asset index 36 (sounds/random/click_stereo.ogg) -> ffmpeg wav | 0.30s |
| sounds/ui/wood_click.ogg | Mojang asset index 36 (sounds/random/wood_click.ogg) | 0.18s |
| sounds/ui/wood_click.wav | Mojang asset index 36 (sounds/random/wood_click.ogg) -> ffmpeg wav | 0.18s |
| textures/block/bookshelf.png | Mojang client.jar 26.4: assets/minecraft/textures/block/bookshelf.png | 16x16 |
| textures/block/chiseled_bookshelf_empty.png | Mojang client.jar 26.4: assets/minecraft/textures/block/chiseled_bookshelf_empty.png | 16x16 |
| textures/block/chiseled_bookshelf_occupied.png | Mojang client.jar 26.4: assets/minecraft/textures/block/chiseled_bookshelf_occupied.png | 16x16 |
| textures/block/chiseled_bookshelf_side.png | Mojang client.jar 26.4: assets/minecraft/textures/block/chiseled_bookshelf_side.png | 16x16 |
| textures/block/chiseled_bookshelf_top.png | Mojang client.jar 26.4: assets/minecraft/textures/block/chiseled_bookshelf_top.png | 16x16 |
| textures/block/jukebox_bottom.png | Mojang client.jar 26.4: assets/minecraft/textures/block/jukebox_bottom.png | 16x16 |
| textures/block/jukebox_side.png | Mojang client.jar 26.4: assets/minecraft/textures/block/jukebox_side.png | 16x16 |
| textures/block/jukebox_top.png | Mojang client.jar 26.4: assets/minecraft/textures/block/jukebox_top.png | 16x16 |
| textures/block/oak_planks.png | Mojang client.jar 26.4: assets/minecraft/textures/block/oak_planks.png | 16x16 |
| textures/block/stone.png | Mojang client.jar 26.4: assets/minecraft/textures/block/stone.png | 16x16 |
| textures/gui/container/generic_54.png | Mojang client.jar 26.4: assets/minecraft/textures/gui/container/generic_54.png | 256x256 |
| textures/gui/widget/button.png | Mojang client.jar 26.4: assets/minecraft/textures/gui/sprites/widget/button.png | 200x20 |
| textures/gui/widget/button_disabled.png | Mojang client.jar 26.4: assets/minecraft/textures/gui/sprites/widget/button_disabled.png | 200x20 |
| textures/gui/widget/button_highlighted.png | Mojang client.jar 26.4: assets/minecraft/textures/gui/sprites/widget/button_highlighted.png | 200x20 |
| textures/item/music_disc_11.png | Mojang client.jar 26.4: assets/minecraft/textures/item/music_disc_11.png | 16x16 |
| textures/item/music_disc_13.png | Mojang client.jar 26.4: assets/minecraft/textures/item/music_disc_13.png | 16x16 |
| textures/item/music_disc_5.png | Mojang client.jar 26.4: assets/minecraft/textures/item/music_disc_5.png | 16x16 |
| textures/item/music_disc_blocks.png | Mojang client.jar 26.4: assets/minecraft/textures/item/music_disc_blocks.png | 16x16 |
| textures/item/music_disc_bounce.png | Mojang client.jar 26.4: assets/minecraft/textures/item/music_disc_bounce.png | 16x16 |
| textures/item/music_disc_cat.png | Mojang client.jar 26.4: assets/minecraft/textures/item/music_disc_cat.png | 16x16 |
| textures/item/music_disc_chirp.png | Mojang client.jar 26.4: assets/minecraft/textures/item/music_disc_chirp.png | 16x16 |
| textures/item/music_disc_creator.png | Mojang client.jar 26.4: assets/minecraft/textures/item/music_disc_creator.png | 16x16 |
| textures/item/music_disc_creator_music_box.png | Mojang client.jar 26.4: assets/minecraft/textures/item/music_disc_creator_music_box.png | 16x16 |
| textures/item/music_disc_far.png | Mojang client.jar 26.4: assets/minecraft/textures/item/music_disc_far.png | 16x16 |
| textures/item/music_disc_flurry.png | Mojang client.jar 26.4: assets/minecraft/textures/item/music_disc_flurry.png | 16x16 |
| textures/item/music_disc_lava_chicken.png | Mojang client.jar 26.4: assets/minecraft/textures/item/music_disc_lava_chicken.png | 16x16 |
| textures/item/music_disc_mall.png | Mojang client.jar 26.4: assets/minecraft/textures/item/music_disc_mall.png | 16x16 |
| textures/item/music_disc_mellohi.png | Mojang client.jar 26.4: assets/minecraft/textures/item/music_disc_mellohi.png | 16x16 |
| textures/item/music_disc_otherside.png | Mojang client.jar 26.4: assets/minecraft/textures/item/music_disc_otherside.png | 16x16 |
| textures/item/music_disc_pigstep.png | Mojang client.jar 26.4: assets/minecraft/textures/item/music_disc_pigstep.png | 16x16 |
| textures/item/music_disc_precipice.png | Mojang client.jar 26.4: assets/minecraft/textures/item/music_disc_precipice.png | 16x16 |
| textures/item/music_disc_relic.png | Mojang client.jar 26.4: assets/minecraft/textures/item/music_disc_relic.png | 16x16 |
| textures/item/music_disc_stal.png | Mojang client.jar 26.4: assets/minecraft/textures/item/music_disc_stal.png | 16x16 |
| textures/item/music_disc_strad.png | Mojang client.jar 26.4: assets/minecraft/textures/item/music_disc_strad.png | 16x16 |
| textures/item/music_disc_tears.png | Mojang client.jar 26.4: assets/minecraft/textures/item/music_disc_tears.png | 16x16 |
| textures/item/music_disc_wait.png | Mojang client.jar 26.4: assets/minecraft/textures/item/music_disc_wait.png | 16x16 |
| textures/item/music_disc_ward.png | Mojang client.jar 26.4: assets/minecraft/textures/item/music_disc_ward.png | 16x16 |
| textures/particle/note.png | Mojang client.jar 26.4: assets/minecraft/textures/particle/note.png | 8x8 |
| textures/render/jukebox_render.png | https://minecraft.wiki/w/File:Jukebox_JE4_BE4.png | 300x300 |
| textures/render/oak_button_render.png | https://minecraft.wiki/w/File:Oak_Button_JE5.png | 300x300 |
| textures/render/stone_button_render.png | https://minecraft.wiki/w/File:Stone_Button_JE6.png | 300x300 |

## Added later
- `textures/render/oak_button_item.png`: 84x82, trimmed from https://minecraft.wiki/images/Oak_Button_%28item%29_JE2.png (the original was 300x300 with empty space around it). Used for the hanging button.

## World textures (valley scene)

Extracted from the Java Edition `client.jar` (`assets/minecraft/textures/block/`), unmodified 16x16 PNGs:
cherry_log, cherry_log_top, cherry_leaves, pink_petals, pink_petals_stem, snow, grass_block_snow,
tall_grass_top, tall_grass_bottom, fern, large_fern_top, large_fern_bottom, oxeye_daisy, cornflower,
allium, azure_bluet, lily_of_the_valley, rose_bush_top, rose_bush_bottom, bush, leaf_litter,
stripped_spruce_log, stripped_spruce_log_top, dark_oak_planks, dark_oak_log, dark_oak_log_top,
calcite, tuff, coarse_dirt, podzol_top, podzol_side, mossy_cobblestone, stone_bricks, spruce_leaves.

Moon phases, for the night sky:

| File | Source | Size |
|---|---|---|
| textures/environment/moon/first_quarter.png | Client jar 26.4 (assets/minecraft/textures/environment/celestial/moon/first_quarter.png) | 32x32 PNG |
| textures/environment/moon/full_moon.png | Client jar 26.4 (assets/minecraft/textures/environment/celestial/moon/full_moon.png) | 32x32 PNG |
| textures/environment/moon/new_moon.png | Client jar 26.4 (assets/minecraft/textures/environment/celestial/moon/new_moon.png) | 32x32 PNG |
| textures/environment/moon/third_quarter.png | Client jar 26.4 (assets/minecraft/textures/environment/celestial/moon/third_quarter.png) | 32x32 PNG |
| textures/environment/moon/waning_crescent.png | Client jar 26.4 (assets/minecraft/textures/environment/celestial/moon/waning_crescent.png) | 32x32 PNG |
| textures/environment/moon/waning_gibbous.png | Client jar 26.4 (assets/minecraft/textures/environment/celestial/moon/waning_gibbous.png) | 32x32 PNG |
| textures/environment/moon/waxing_crescent.png | Client jar 26.4 (assets/minecraft/textures/environment/celestial/moon/waxing_crescent.png) | 32x32 PNG |
| textures/environment/moon/waxing_gibbous.png | Client jar 26.4 (assets/minecraft/textures/environment/celestial/moon/waxing_gibbous.png) | 32x32 PNG |
