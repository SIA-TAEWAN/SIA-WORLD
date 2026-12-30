# Adding a game

Read this when you add a game package (`/new-game <folder> <이름>` walks through it) or change how an existing game talks to the server.

`node scripts/check-games.mjs` (part of `scripts/check-shared.sh`) lists whatever is still missing: group, channels, ranking tab, `game_open` row, E2E line, BGM folder + README row, PWA head, game `CLAUDE.md`, lost-picture guard.

## 1. Server rules — write the rules once

**A new game does not copy rules into SQL.** Keeping the same rules twice (TypeScript for local mode + PL/pgSQL) made the two copies drift; most review findings came from that. Pick one:

1. **Re-play at the end** — the default for single-player runs (시아핑거 · 카드배틀 · 블록 · 엘리멘탈 듀얼 …).
   - Rules live in `supabase/functions/_shared/<game>/` (pure TS, seeded `Rng`, `.ts` import extensions), imported by the browser and by an Edge Function `<game>-finish`.
   - SQL `<game>_start` picks and stores the seed; the device plays and sends the input log; the function re-plays it and calls `<game>_finish_verified` (`security definer`, granted to `service_role` only), which just records (best, ranking, 해피코인).
   - SQL holds a rules version number, not rule numbers — bump both when the same inputs give a different result.
   - Model: `block-finish` + `122_block.sql`.
2. **State computed on the server** — games where every action changes saved state with server time (마을 · 집사 · 엘리멘탈 나이츠 키우기).
   - Rules in `supabase/functions/_shared/<game>/rules.ts`; an Edge Function `<game>-action` loads the player's state JSON (`<game>_profiles.state` + `version`), applies the action with the server's `Date.now()`, and saves through one `security definer` SQL function (service role only) that checks `version` (optimistic lock) and does wallet / 해피코인 changes with the existing SQL helpers.
   - Local mode imports the same `rules.ts`.
   - The cost is one Edge Function hop per action (≈100–300 ms) — acceptable for care / build actions, not for real-time play.
   - Model: 시아집사 (`nyang-action` + `_shared/nyang/action.ts` + `137_nyang_action.sql`, checked step by step with `games/nyang/scripts/pg-action-check.ts`); 시아마을 the same way (`village-action` + `138_village_action.sql`, `games/village/scripts/pg-action-check.ts`).

Exception: 시아피구 (`games/dodge`) is a real-time float sim with AI that can't be re-played bit-identically, so it has no Edge Function; 해피에이스 3D (`games/ace3d`) the same (one open run per player, SQL scores the result). 엘리멘탈 나이츠: 원소의 심연 (`games/edungeon`) sits between: state, floors and drops are computed in `edungeon-action`, but its real-time combat is only range-checked. 엘리멘탈 나이츠: 멈춘 종 (`games/ebell`) has no Edge Function either: SQL checks only that the zone exists and the server-measured time. SQL only range-checks results and PvP needs both devices' reports (owner's casual anti-cheat rule; `games/dodge/CLAUDE.md`). Don't add a new exception without the owner.

Either way: test the rules with vitest in the game package, and keep SQL to storage, permissions and money.

Determinism (rule code runs on iPhone Safari, Chrome and Deno and must be bit-identical): all randomness through the seeded `Rng`; `dmath.ts` (basic arithmetic only) instead of `Math.sin/cos/atan2/hypot/pow`; the newer games use integer fixed-tick engines.

## 2. Package

- `games/<folder>/` — Vite + TypeScript, copied from the model game (`package.json`, `tsconfig.json`, `vite.config.ts` with `base: './'` for builds). Dev port = highest existing port + 1 (`vite --port <n> --strictPort`; highest now 5324).
- `?local=1` runs it without login or Supabase (the E2E test needs it).
- The page calls `requireLogin()` (login, visit record, 게임 소식).
- `index.html` has the PWA head block (copy from `games/tank/index.html`, fix the relative path).
- Phaser: `guardGl(game)` right after `new Phaser.Game`. Canvas 2D: `import '../../../shared/canvas-guard.js'` as the first line of `src/main.ts` (`docs/client.md`).
- No relative `url(...)` in a CSS custom property (`docs/client.md` 'Production paths').
- No endless `transform` animation on a clickable element (Playwright never sees it as stable).
- Design: `DESIGN.md` + `shared/theme.css` / `shared/theme.js`; all screen text Korean. (The Elemental games keep their own skin; their files are in the private repositories `elemental-<folder>`: 엘리멘탈 소환사 cream / gold — `games/hsummon/CLAUDE.md`, shared by idle · hduel through `games/idle/src/skin/skin.css` — `games/idle/CLAUDE.md`, `games/hduel/CLAUDE.md`; 엘리멘탈 나이츠: 원소의 심연 dark stone / ember gold — `games/edungeon/CLAUDE.md`; 엘리멘탈 나이츠: 멈춘 종 navy / gold — `games/ebell/CLAUDE.md`.)
- `games/<folder>/CLAUDE.md` for the game's own details (structure, latest-migration map, commands, dev URL flags); `PRD.md` for the spec, `ASSETS.md` for art.

## 3. Migration

- Create it with `node scripts/new-migration.mjs <name>` (`docs/sql-conventions.md`).
- Always insert the `game_open:<id>` row: the server's `_require_open('<id>')` treats a missing row as open, while the lobby falls back to the `games.js` default. Every start / join / resume RPC calls `_require_open` first.
- Rankings join `rank_profiles`. Tables reference `profiles(id)` / `auth.users(id)` with cascade.
- Character select: `_check_character`, the id in `_character_games` / `CHARACTER_GAMES`, `_cat_progress_<game>` (`docs/client.md`).
- Per-play 해피코인: `_grant_sia_coin`, a `_coin_min_sec` row (and `_coin_play_ok` for a run-based game), a `_weekend_games()` row (exception: 해피에이스 3D, 엘리멘탈 나이츠: 원소의 심연 and 엘리멘탈 나이츠: 멈춘 종 pay a per-play coin but are not in `_weekend_games()` — their results come from the device, `games/ace3d/CLAUDE.md`). Missions: `_mission_const` row + `_mission_add` call. A new reward table: `_ach_stats`, and `_mission_cleanup` for a mission table (`docs/economy.md`).
- A game with a ranking: a row in `_ach_firsts` (the '전체랭킹 1위' count behind the profile's 🥇 and the title-only achievements `first1` · `first3` · `first5` — no 해피코인; latest `20261227093000_ebell.sql`) for the same representative board as `BOARDS`. Every game with a `BOARDS` entry has its row (`idle` and `hsummon` were added 2026-12-25).
- Optional title-only achievements (no 해피코인): rows in `_ach_defs()` over a value the server already keeps — add the stat key to `_ach_stats` if there is none — plus the same ids in `shared/achievements.js` (name · desc · title · emoji, no '시아'; a `RECORDS` line shows the stat on the profile). Copy both functions whole from their latest definition (`docs/sql-conventions.md`). Model: `20261225041238_hive_achievements.sql`, check `scripts/pg-hive-ach.ts`.
- A PGlite check script for the migration (`docs/sql-conventions.md`).

## 4. Registration in shared files

- `shared/games.js`: one row in `GAMES` (id · name · path · image · `open` · `channels` · optional `tabs` · optional `plays`) and its id in exactly one of the `GROUPS`.
- `shared/ranking-dialog.js`: `TAB_INFO` (label · note), `SHOW` (draws the tab) and `BOARDS` in `getOverallRanking` (the one representative board) — `docs/lobby.md`. A game without a ranking uses `tabs: []`.
- `.github/workflows/deploy.yml`: nothing, except a `deploy_fn` line for its Edge Function if it has one. Packages are found automatically; copying into the site is automatic in `scripts/assemble-site.sh`.
- `e2e/tests/games.ts`: one line — folder, name and the `start` button path from the first screen to actual play.
- Lobby card picture at the row's `image` path (+ `.webp` by `scripts/make-webp.py`).

## 5. Background music

Before finishing the task:

1. Create `shared/audio/bgm/<folder>/` with an empty `.gitkeep`, and add the game's row to the table in `shared/audio/bgm/README.md`.
2. Tell the owner (in Korean) where to download: Pixabay Music (https://pixabay.com/music/), with search words that fit the game's mood for the main track and the boss track, every search word ending in `instrumental` (e.g. `asian fantasy battle instrumental`).
3. Show the full Windows path of the new folder — the repository root of this checkout + `shared\audio\bgm\<folder>` (the drive differs per PC) — and the file names to use (`main.mp3`, `boss.mp3`).

Never download tracks from code (`docs/art-and-sound.md`).

## 방탈출 (escape-room games, group `escape`)

Owner 2026-12-29: these games have nothing to do with rankings or 해피코인, and more will be added. Sections 1 and 5 above do not apply, and of section 3 only the `game_open:<id>` row does. A Godot game made in its own repository is added like this (model: `games/castle`):

1. In the game's repository: a Web export preset without threads, and a script that packs `<file>.js · .wasm · .pck · .audio.worklet.js · .audio.position.worklet.js` into `<file>-web.tar.gz` (model: `castle-escape` `tools/web-build.sh`). The browser uses the Compatibility renderer: custom shaders must hand over sRGB colours there or the picture is far too dark (`castle-escape` `assets/shaders/web_color.gdshaderinc`).
2. Upload it as release `<file>-web-1` of this repository (public).
3. Copy `games/castle` to `games/<folder>`: change `game.json` (`file`, its own `box`, `channel`), `release.json`, `package.json` + lock name, title · description · alt texts in `index.html`, `src/cover.webp`, the folder and group in `tests/page.test.mjs`, `CLAUDE.md`. The page code and the build stay in `shared/godot-page/`.
4. `shared/games.js`: a `GAMES` row with `tabs: [], plays: []`, and the id in the `escape` group. With one open game the group card opens it directly; from two on it opens the list by itself.
5. One entrance per escape room (owner 2026-12-30): every game has its own page, card and release, built from the shared `castle-escape` code by `tools/web-build.sh <name>`. Each game needs its own `box`: a finished download deletes everything else in its box.
6. `game_open:<id>` migration, `e2e/tests/games.ts` line, BGM README row + folder, lobby card picture.

The 미연시 group (`love`) follows the same rule: no ranking, no 해피코인. 발렌타인데이 is added exactly as above (link `#g=love`). 크리스마스의꿈 is a finished web game (Vite + Phaser) of its own repository: `games/christmas` takes its build from a release and puts the login, the PWA head and the way back around it — model for the next web game made elsewhere.

## 6. Check

```bash
node scripts/check-games.mjs                 # until nothing is missing
cd games/<folder> && npm test && npm run build
bash scripts/check-shared.sh                 # needs  cd e2e && npm ci  once
# optional E2E: build → bash scripts/assemble-site.sh → cd e2e && npx playwright test -g <이름>
```

Then `/ship` for PR → CI → merge → deploy.
