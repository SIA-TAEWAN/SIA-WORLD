# 시아집사 ASSETS

Where the art and sound are, how they were made, and how to rebuild them.

## What ships (`public/art/`)

| Folder | Content | Format |
|---|---|---|
| `cat/` | white cat, 31 pictures: 15 poses (`sit` `sit-blink` `walk-1` `walk-2` `loaf` `sleep` `eat` `drink` `stretch` `pounce` `jump` `beg` `knead` `belly` `angry`) + walk cycle `walk-a0`~`a7` + churu lick `lick-0`~`7` | lossless webp |
| `cat/tuxedo/` · `cat/calico/` | the same 31 names per pattern, same size and foot point as the white ones | webp |
| `world/` | room wall / floor / window, time-of-day views `view-*` (+ seasonal copies), attic wall / floor, veranda, objects (≤200 px), plants (160 × 248, 4 growth stages each), furniture (≤260 px), nav icons (≤96 px) | webp |

- Lobby card: `shared/images/card-nyang.png`.
- `art/cat/*.png` are PNG copies of the white poses. They are not deployed; `tests/cat-head.test.ts` measures the head top from them.
- All poses share one scale, so the screen draws every pose at the same size and puts the `foot` point on the floor. Sizes and foot points are in `src/data/poses.gen.ts`; room / veranda geometry (`WORLD_ART`, `WINDOW_GLASS`, `ATTIC_GLASS`, `VERANDA`) in `src/data/world.gen.ts`.
- Wallpaper, floor and curtain styles are CSS only (`style.css` `[data-wall]` · `[data-floor]` · `[data-window]`), no pictures.

## Fur colour

One white cat is drawn; colours are made at load time. `recolorFur` (`src/game/recolor.ts`, `tests/recolor.test.ts`) repaints only bright low-saturation fur pixels to the target colour and keeps the brown outline, eyes (incl. the highlight), pink nose / cheeks / ears / paw pads. Results are cached per colour × pose (`catart.ts` `catArt`). Target colours are `COLORS` in `balance.ts`.

Patterns are not recoloured: a pattern cat uses its own sheet and falls back to the plain base colour if a file fails to load.

## Sources and asset ids (`art/spritecook/`)

| File | Holds |
|---|---|
| `poses/assets.json` | white pose asset ids, `foot`, `scale`, `anchor` |
| `assets-world.json` | room · veranda · objects · plants · furniture · churu · icons · card: asset ids, use, size, layout |
| `patterns/assets.json` | pattern edits per pose, animation settings (`anim`, `anim_note`) |
| `preview-assets.json`, `../../spritecook-assets.json` | base-cat candidates and the index of all ids |

Base cat: SpriteCook candidate C — front view, pure white with blue-grey shading, thick brown outline. Common style: "cute chibi mascot sticker, thick dark brown outline, flat bright colors, blush cheeks", transparent background.

Not committed (see `art/spritecook/.gitignore`, `patterns/.gitignore`): `_sheets/`, `*.html`, `churu/lick-sheet.png`, `churu/lick.webp`, `card/card-original.png`, `room/room.png`, `poses/_rejected/`, pattern raw PNGs `patterns/_raw/`. Download them again by asset id when rebuilding.

## Rebuild

Python with Pillow + numpy, run from `games/nyang`.

| Command | Does |
|---|---|
| `python art/build.py` | poses + lick frames → `public/art/cat/*.webp`, `art/cat/*.png`, `poses.gen.ts`; world art → `public/art/world/*.webp`, `world.gen.ts` |
| `python art/slice-redo.py` | cuts the redrawn object / icon sheets (`_sheets/redo-*.png`) into single files; run `build.py` after |
| `python art/pattern-build.py` | fits each raw pattern picture (`patterns/_raw/<pattern>/<pose>.png`) to the white pose's outline (alpha copied from the white pose, stops when the IoU is too low) → `public/art/cat/<pattern>/<pose>.webp` |
| `python scripts/furn-profile.py` | furniture art outlines → `src/data/furn-profile.gen.ts` (used by the overlap check in 꾸미기) |

Notes that keep the art consistent:

- Room background is three pieces: wall (one 42 px stripe period × 9 = 378 px, repeated sideways), floor (stretched), window (transparent glass with the view behind). That way the window is never cut when the room's aspect ratio differs from the picture.
- Attic: `room/room-attic.png` (768 × 1376) → glass cut out, 304 px of plank wall added on each side → `attic-wall` 1376 × 688 + `attic-floor`.
- `build.py` must not delete the seasonal view copies (`view-*-snow` etc.); they were made directly in SpriteCook.
- Pattern pictures are SpriteCook edits of each white pose (`edit_asset_id` = the white pose).
- Pattern walk / lick frames are **not** used as generated: frames drawn one by one have patches that wobble. `art/pattern_anim.py` reads the patch map from one reference frame (`anim.<group>.ref`) and repaints the other white frames with it. Frames without a generated picture are made the same way.
- When editing a walking frame in SpriteCook, use the front-view `sit` (walk) or `beg` (lick) of that pattern as the style reference. A same-direction walking picture as style drags the leg pose along.
- A new pose needs: `poses/assets.json` entry → `build.py` → a line in `POSE_IMAGE` (`catart.ts`) → the same file for both patterns (`tests/pattern.test.ts` checks every file).

## Fallbacks

- `artImg(name, fallback)` (`src/ui/art.ts`): if a world picture fails to load, the code-drawn SVG from `src/ui/props.ts` is shown instead. `bgLayer` backgrounds fall back to the CSS background underneath.
- The coin picture (`objects/coin`) is not used large; the top bar and gift pouch use code art.

## Sound

- Effects: ZzFX entries `nyang*` in `shared/sound.js` (pour, water, scoop, purr, meow, lick, swish, sprinkle, harvest, coin …). `tests/sound.test.ts` checks that every name the screen calls exists.
- Music: `shared/audio/bgm/nyang/main.mp3` (room) and `boss.mp3` (night). Missing files mean silence.
- Vibration: `navigator.vibrate`, setting key `siaNyang:vibe`.
