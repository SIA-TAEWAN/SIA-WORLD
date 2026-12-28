# Art and sound

Read this when you touch the season decoration, sound effects, background music, pixel effects or generated art. Colours, shapes and motion are in `DESIGN.md`.

## 계절 꾸미기 (season) — `shared/season.js`

Looks only, no SQL.

- `currentTheme()` → `{ id, name, emoji, fx, season, special }` by KST date.
- Base seasons (`SEASONS`): 봄 3–5월 벚꽃잎 `petal` · 여름 6–8월 비눗방울 `bubble` · 가을 9–11월 단풍잎 `leaf` · 겨울 12–2월 눈 `snow`.
- A special-period theme in `SPECIALS` (`{ id, name, emoji, fx, from: 'MM-DD', to: 'MM-DD' }`, may wrap the year; first match wins) **overrides** the season:

  | id | Period | Falls |
  |---|---|---|
  | `xmas` | 12/1–12/31 | snow |
  | `newyear` | 1/1–1/7 | 복주머니 `pouch` |
  | `valentine` | 2/8–2/14 | `heart` |
  | `white` | 3/8–3/14 | `candy` |
  | `pepero` | 11/5–11/11 | `stick` |
  | `chuseok` | lunar: `yearly: CHUSEOK` table of 추석 dates 2027–2035 + `before: 7` (from 7 days before through the day) | 송편 `songpyeon` |

  Extend the `CHUSEOK` table before it runs out.
- Specials have their own banner · prop · greeting in `SPECIAL_ART` (`shared/images/season/banner-<id>.webp` · `prop-<id>.webp`; xmas: `shared/images/xmas/banner.webp` · `tree.webp`) and a stripe on lobby cards (`.season-<id> .game-card::before`).
- Previews: `?season=spring|summer|autumn|winter` (turns specials off), `?special=<id>|none`, old `?xmas=1|0`.
- Where it shows, every season:
  - `mountSeason({ zIndex, density, when })` — full-screen canvas of the current `fx`, clicks pass through. `when` = show only while true: every game passes "a menu screen is showing", so it is off during play. (`mountSnow` is an old alias.)
  - `drawSeason` on the block / box / swipe / traffic boards (skipped when a sold theme has its own snow).
  - pang / block spirit yard (`scene.js` ambient by `seasonFx()`; summer = twinkles; not in chapters with their own weather).
  - Lobby logo emoji (`data-season`) + `html.season-<id>`.
  - Season art from `themeArt()` → `{ banner, prop, hello, view }` (paths relative to `shared/`): lobby top banner `shared/images/season/banner-<season>.webp` with a one-line greeting (`.season-banner`); a prop `prop-<season>.webp` (봄 벚나무 · 여름 해바라기 · 가을 단풍나무 · 겨울 눈사람) in the pang / block spirit yard and the 집사 room (`.season-prop`); 집사 window views `view-day-<view>.webp` / `view-night-<view>.webp` (`spring` · `summer` · `autumn` · `snow`).
- Special-only extras check `isSpecial('<id>')` (`isXmas()`): candy stripe on lobby cards, ranking dialog stripe, santa hats (`santaHat`), 집사 gift box, pang clear greeting.
- A new special = one `SPECIALS` row (+ a `SPECIAL_ART` row if it has its own pictures, else the season's are used) + its own extras behind `isSpecial`.
- Separate from the 팡팡 · 블록 '크리스마스' theme, which is sold all year.
- Sources and sizes: `art/spritecook/season/build.py` (raw PNGs are not in git; asset ids in `shared/images/spritecook-assets.json` and 집사 `assets-world.json`).

## Sound effects — `shared/sound.js`

- All effects are made in code (ZzFX style); the list of names is the `SOUNDS` table in `shared/sound.js`. Mood: short, bouncy, bright. No sound before the first touch; a minimum gap per name; at most 6 at once.
- A file `shared/sounds/<name>.mp3|ogg` replaces the code sound when it exists (the folder is created by the first pick). Only names listed in `FILE_SOUNDS` in `shared/sound.js` are looked up — add the name there after a pick (the set is empty today, so no game asks for a file that is not there).
- Freesound workflow:
  - `node scripts/sound-find.mjs [names…]` searches Freesound (CC0, short, by rating) with the words in `scripts/sound-search.json` and downloads preview MP3 candidates to `shared/sounds/_candidates/` (git-ignored; `index.html` there compares them with the current code sound).
  - `node scripts/sound-pick.mjs <name> <n|off>` copies one in (trimming leading silence with ffmpeg if present) and records it in `shared/sounds/CREDITS.md`.
  - The API key is `FREESOUND_API_KEY` in `.env.local` — never print or commit it.

## Sound settings

- 🎵 배경음 (`sia:bgm`, `setBgmOn`) and 🔊 효과음 (`sia:sound`, `setMuted`) are independent: muting effects does not stop BGM.
- Every game's ⚙️ button opens the shared `openSoundSettings()` dialog, or its own dialog with the same two rows (레이스 · 배구 · 서바이벌 settings, 디펜스 pause, 열두길 settings, 집사 settings with a third 📳 진동 row).
- `mountSoundButton()` is that ⚙️ button for pages without their own (lobby, card games).

## Background music (BGM)

- Files live in `shared/audio/bgm/<folder>/`, where `<folder>` is the game's folder name under `games/` (레이스 → `running`). Each game has `main.mp3` (main play) and `boss.mp3` (boss / tense scenes; optional). `common/` holds the lobby `main.mp3`, `win.mp3` and `lose.mp3`.
- `playBgm(game, scene)` plays them; a missing `boss.mp3` falls back to the game's `main.mp3`, then to `common/main.mp3`.
- `shared/audio/bgm/README.md` lists every folder and its search words (`check-games.mjs` requires the folder and the row).
- **The owner downloads the tracks himself** from Pixabay Music (https://pixabay.com/music/); the Pixabay API does not serve music, so never try to download tracks from code.
- 엘리멘탈 나이츠 키우기 and 엘리멘탈 듀얼 use the original game's field and boss tracks (same two files in `idle/` and `hduel/`); 엘리멘탈 소환사 and 엘리멘탈 나이츠: 원소의 심연 each have their own two tracks made with Scenario's music generation (`hsummon/`, `edungeon/`); 엘리멘탈 나이츠: 멈춘 종 plays 원소의 심연's tracks until its own are put in `ebell/`; 엘리멘탈 나이츠 carries its music inside the game (`shared/audio/bgm/README.md`).
- Steps when a game is added: `docs/new-game.md` §5.

## Pixel effects (pixelfx)

MIT library; skill `/pixelfx` (`.claude/skills/pixelfx`, copied unchanged — see its `SOURCE.md`; the library itself is checked out outside this repository).

- `art/pixelfx/build.py <pixelfx checkout>` bakes the chosen effects into `shared/images/pixelfx/<name>.webp` (solid frames on top, glow frames below) + `shared/pixelfx-pack.js` (generated, don't edit).
- `shared/pixelfx.js` plays them: `PixelFx` for Canvas 2D (glow drawn with `'lighter'`), `phaserLoadFx` / `phaserFx` for Phaser (glow ADD). Bundled; the images load at runtime from `shared/`.
- Used by 탑 · 요괴행 · 피구 · 공성전 · 열두길 · 보글 · 에이스 · 탱크 · 던전 · 대전 · 서바이벌 · 디펜스 · 산책. Each game's `ASSETS.md` lists where (탱크: `games/tank/CLAUDE.md`).
- Screen only, never in rules; a missing image just drops the effect.

## Generated art

- SpriteCook is the default source; asset ids are recorded in each game's `spritecook-assets.json` (site-wide: `art/spritecook/spritecook-assets.json`, `shared/images/spritecook-assets.json`). Sources and build scripts are under `art/spritecook/` and each game's `art/`.
- The Elemental games (idle · hduel · hsummon · edungeon · ebell) use pictures from the `elemental-knights` repository and Scenario; ids and prompts are in their `ASSETS.md`. Never generate paid art without being asked.
- Keep a code-drawn fallback for when an image fails to load.
- `art/spritecook/REDRAW-QUEUE.md` is the list of pictures to redraw when credits are available.
- Lobby pictures: game cards `shared/images/card-<id>.png` (+ `.webp`, `scripts/make-webp.py`), group cards `shared/images/group-<id>.webp` (`art/spritecook/lobby/build.py`), app icons `scripts/make-app-icons.py`, trump card back `scripts/make-card-back.py`.
