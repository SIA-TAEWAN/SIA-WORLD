# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

SIA WORLD: a set of browser games behind one login, served as a static site on GitHub Pages with Supabase (Postgres + Realtime + Edge Functions) as the backend. All user-facing text is Korean. Visual design must follow `DESIGN.md` and the shared tokens in `shared/theme.css` / `shared/theme.js` (edit both together).

## Layout

- `index.html` — login + lobby (no build step). Game list, per-game open/closed flags and online counts. The lobby first shows group cards (`GROUPS` in `shared/games.js`: 카드·카지노 · 모험·RPG · 액션·슈팅 · 스포츠 · 퍼즐·전략 · 키우기 · 가로본능), whose picture is a collage of the members' card images; a card opens `#g=<group>` (back returns there) or goes straight to the game when only one member is visible. Groups with no visible game are hidden; a game in no group is listed loose after the group cards.
- `shared/*.js` — plain ES modules (auth, supabase client, games list, wallet, room, presence, ranking dialog, sound, zodiac art).
  `shared/orientation.js` (가로본능 group = landscape-only games, 시아탱크 first, 시아산책 second, 시아보글, 시아대전; loaded at runtime because it imports `./pwa.js`): `mountLandscape()` covers the page with a '📱 휴대폰을 가로로 돌려주세요' card while a touch device is held upright (no CSS rotation — Phaser touch coordinates) and shows the iPhone Safari '홈 화면에 추가' hint once in landscape; `enterLandscape()` (call synchronously inside the start button's tap) does fullscreen + `screen.orientation.lock('landscape')` on Android, silently ignoring failures; `exitLandscape()` (also on `pagehide`) unlocks and leaves fullscreen so the lobby is upright again. `manifest.webmanifest` stays `"orientation": "any"`. Tank wires it in `src/main.ts` (`#start` taps, the SIA WORLD link) and lays out the HUD / menus for short landscape screens at the end of `src/style.css`.
  `shared/brand.js`: once the logged-in user is known (`getCurrentUser`), every on-screen game name from `games.js` is shown with the player's nickname instead of '시아' (시아집사 → 얀별집사) by rewriting DOM text nodes + `document.title` with a MutationObserver; SIA WORLD · 시아월드 · 시아코인, inputs and canvas text stay as they are. Keep game names as plain DOM text so this keeps working. Text the brand must not touch (other people's nicknames, village names) goes under an element with `data-nobrand`; `fixNode` remembers what it wrote (`written` WeakMap) so a nickname containing '시아' or a game name can't loop the observer. Ranking tab labels (`ranking-dialog.js` *_INFO, `wallet.js` RANKINGS) use the bare name without '시아' or a nickname (💣 탱크, 💖 팡팡, 🗼 탑). Nicknames change only through `set_nickname` (`127_nickname_change.sql`, `changeNickname` in auth.js; the lobby's nickname pill opens the dialog and reloads).
  `shared/characters.js` holds characters outside the 12 zodiac (고양이 `cat`). It is unlocked **per game** for 100 시아코인 from that game's character-select screen (마을: 13번째 주민), only after that game's progress condition (each game migration defines `_cat_progress_<game>(uuid)` → `{have, need}`; play counts for games without records go to `character_play_counts` via `_count_play`) (`buyCharacter(game, id)` → `buy_character`, `071_characters.sql`); the lobby only introduces it. Card games keep using the 12 in `shared/zodiac.js` (화투 12달). Game start RPCs check characters with `_check_character(user, id, game)` ('bad character' / 'locked character'); a new character-select game must do the same, add its id to `_character_games` / `CHARACTER_GAMES`, define `_cat_progress_<game>`, and show the lock + buy button via `loadOwnedCharacters(game)`. **Loaded at runtime by every game, not bundled**, so all games share one login session. A change here affects every game.
- Separate Vite + TypeScript packages, each with its own `package.json`, `node_modules` and tests. **Game-specific structure, latest-migration map, commands and dev URL flags live in `games/<name>/CLAUDE.md`** (loaded automatically when files in that folder are read) — read it before changing a game, and keep game details there, not here:
  - `games/` — 맞고 and 카지노 (poker, holdem, blackjack, roulette). Shared shell in `games/lib/`.
  - `games/tank`, `games/running` (dev port 5290), `games/volleyball` (5291), `games/survival` (5292), `games/defense` (5293), `games/charge` (5295, 시아돌격대).
  - `games/finger` (5296) — 시아핑거, 1인 턴제 튕기기 RPG. Rules in `supabase/functions/_shared/finger/`, re-played by the `finger-finish` Edge Function.
  - `games/twelve` (5297) — 시아열두길, 1인 실시간 액션 RPG. Rules once in `supabase/functions/_shared/twelve/` (progress · drops · rules · tower + `data/`), run on the server by the `twelve-action` Edge Function (`139_twelve_action.sql`: `twelve_load` / `twelve_commit`); `149_twelve_drop_old_rpcs.sql` dropped the old RPCs and SQL rule tables, so SQL keeps only storage, permissions and money.
  - `games/tower` (5298) — 시아의탑, 1인 탑뷰 도트 액션 RPG. Server only stores progress JSON (`104`, latest `106`/`107`).
  - `games/card` (5300) — 시아카드배틀, 1인 덱빌딩 로그라이크. Rules in `supabase/functions/_shared/card/`, re-played by `card-finish`.
  - `games/ace` (5301) — 시아에이스, 1인 세로 슈팅. Server only records (`121_ace.sql` + later redefinitions).
  - `games/pang` (5299) — 시아팡팡, 1인 3매치 퍼즐 (200 stages: season 1 = 1~100, season 2 = 101~200 with new obstacles; themes). Server records runs/stars (`111`, `113`, `130`, `144`).
  - `games/block` (5302) — 시아블록, 1인 8×8 블록 퍼즐. Rules in `supabase/functions/_shared/block/`, re-played by `block-finish`; imports spirit art from `games/pang`.
  - `games/swipe` (5304) — 시아스와이프, 1인 4×4 숫자 합치기 퍼즐 (Threes 규칙). Rules in `supabase/functions/_shared/swipe/` (`config.ts` = numbers), re-played by `swipe-finish` (`142_swipe.sql`); themes `src/ui/themes.ts`; `npm test`, `npm run bot -- <runs> [noise]`, `npm run pgcheck -- <pg>`; dev `?local=1&seed=&coins=&big=1`. Imports spirit art from `games/pang`.
  - `games/box` (5305) — 시아상자, 1인 상자 밀기 퍼즐 (소코반 규칙, 판 고르기 없이 한 판씩, 200판). Rules + levels in `supabase/functions/_shared/box/`, re-played by `box-finish` (`145_box.sql`); imports spirit art from `games/pang`.
  - `games/traffic` (5306) — 시아트래픽, 1인 길 비우기 퍼즐 (자동차 빼기 규칙, 십이지 친구 줄을 눌러 빼기, 시아상자처럼 판 고르기 없이 한 판씩, 200판). Rules + levels in `supabase/functions/_shared/traffic/`, re-played by `traffic-finish` (`146_traffic.sql`); characters = 열두길 hero sheets, floors = 40 floor images of other games, basic theme = 시아마을 art, all imported at build time from those games' `public/art` (not copied).
  - `games/walk` (5307) — 시아산책, 1인 가로본능 횡스크롤 점프 (12지역 × 3판 + 끝없는 산책, 점프 높이 = 누른 시간). Integer fixed-tick sim + 36 generated stages in `supabase/functions/_shared/walk/`, re-played by `walk-finish` (`152_walk.sql`); Canvas 2D screens (no Phaser); characters = shared side-view sheets `shared/images/side/`, backgrounds = `shared/images/regions/r01–r12` (runtime URLs), yokai / props reused from 열두길 · 레이스 · 디펜스 · 에이스 at build time (`src/assets.ts`).
  - `games/bubble` (5308) — 시아보글, 보글보글풍 거품 액션 (1인 · 2인 협동, 12지역 × 8라운드, 가로본능). Rules + 96 rounds in `supabase/functions/_shared/bubble/` (integer-only fixed-tick engine), re-played in chunks by `bubble-finish` (`153_bubble.sql`); 2P co-op = Realtime rooms with input streaming (host simulates, guest re-runs the same engine).
  - `games/war` (5309) — 시아대전, 가로본능 전략 액션 (십이지 청군 · 홍군, 남북전쟁풍: 12지역 지도 턴 + 옆에서 보는 실시간 전투 + 요새 공격 · 열차 습격). Integer fixed-tick rules in `supabase/functions/_shared/war/`; solo (AI) runs re-played by `war-finish` (`156_war.sql`, mid-game save `war_save` / `war_load`); Canvas 2D screens (no Phaser); art = shared side sheets `shared/images/side` + region backgrounds `shared/images/regions` at runtime, SpriteCook horse · cannon · fort · train in `games/war/public/art` (`src/assets.ts`, code fallbacks), map tokens still 열두길 hero sheets; 1:1 대전 = volleyball-style presence rooms, host-sequenced map acts + host-computed battles streamed as tick inputs, recorded by `war-finish` mode `pvp`.
  - `games/nyang` (5303) — 시아집사, 1인 랜선 고양이 키우기. Rules once in `supabase/functions/_shared/nyang/`, run on the server by the `nyang-action` Edge Function (`137_nyang_action.sql`: `nyang_load` / `nyang_commit`).
  - `games/village` (5294) — 시아마을, 1인 마을 키우기. Rules once in `supabase/functions/_shared/village/`, run on the server by the `village-action` Edge Function (`138_village_action.sql`: `village_load` / `village_commit`; 칭찬 too since `148_village_drop_old_rpcs.sql`, which also dropped the old per-action RPCs and every SQL rule helper); 구경 · 받은 칭찬 · 랭킹 stay SQL.
- `supabase/migrations/NNN_*.sql` — numbered migrations (currently up to 156; check `ls supabase/migrations` before adding one).
- `supabase/functions/_shared/` — card-game rule engines and round runner; `game-action` and `game-timeout` are the card-game Edge Functions; `finger-finish` (시아핑거), `card-finish` (시아카드배틀), `block-finish` (시아블록), `swipe-finish` (시아스와이프), `box-finish` (시아상자), `traffic-finish` (시아트래픽), `walk-finish` (시아산책) and `war-finish` (시아대전) re-play a run with `_shared/finger/`, `_shared/card/`, `_shared/block/`, `_shared/swipe/`, `_shared/box/`, `_shared/traffic/`, `_shared/walk/`, `_shared/war/`; `nyang-action` (시아집사), `village-action` (시아마을) and `twelve-action` (시아열두길) run one action with `_shared/nyang/`, `_shared/village/`, `_shared/twelve/`.
- Each newer game keeps its spec in `games/<name>/PRD.md` and art notes in `ASSETS.md`.

## Commands

Run inside the package directory (`games`, `games/tank`, `games/running`, `games/volleyball`, `games/survival`, `games/defense`, `games/village`, `games/charge`, `games/finger`, `games/twelve`, `games/tower`, `games/pang`, `games/card`, `games/ace`, `games/block`, `games/swipe`, `games/nyang`, `games/box`, `games/traffic`, `games/walk`, `games/bubble`, `games/war`):

```bash
npm run dev            # Vite dev server
npm test               # vitest run
npm run build          # tsc --noEmit && vite build
npx vitest run <file>  # one test file;  add  -t "<name>"  for one test
```

- In `games/`, vitest's root is `supabase/functions/_shared` (see `games/vitest.config.ts`): the rule-engine tests live there, e.g. `cd games && npx vitest run matgo.test.ts`.
- `?local=1` on a dev server (localhost only) runs 레이스/배구/서바이벌 without login or Supabase. Survival also accepts `?t=<sec>`, `?mode=endless`, `?cleared=<maps>`.
- Game-specific scripts (balance sweeps, generators, `sqlrows`, PGlite checks) are listed in each `games/<name>/CLAUDE.md`.
- There is no Deno on the dev machine; engine code is tested through Node/vitest only.

## Deploy

Pushing to `main` runs `.github/workflows/deploy.yml`: shared checks (`scripts/check-shared.sh`) + Edge Function type check + one matrix job per package (every `games/**/package.json`, found by `scripts/changed-packages.mjs --all`), all in parallel; each package is built, but **tested only when the push did not come from a PR merge** (a PR merge was already tested by `ci.yml`: no tests; a direct push: changed packages; manual run: all) → collect the site (`scripts/assemble-site.sh` → `_site/`) → **E2E smoke test** of every game on the collected site → `supabase db push` (**runs new migrations against production**) → deploy the Edge Functions (game-action, game-timeout, finger-finish, card-finish, block-finish, swipe-finish, box-finish, traffic-finish, walk-finish, bubble-finish, war-finish, nyang-action, village-action, twelve-action) → publish Pages. A failing test in any package blocks the whole deploy. Check with `gh run watch`.

Every PR to `main` runs `.github/workflows/ci.yml` first: the same shared checks, then test + build only the packages the PR touches (`scripts/changed-packages.mjs`; shared / workflow / scripts / e2e changes mean all), then the E2E smoke test for those games. **Merge only when `gh pr checks <n> --watch` is green.**

Checks that guard the whole site:
- `scripts/check-shared.sh` — `node --check` on `shared/*.js`, `sw.js`, the lobby's inline scripts, named imports between shared modules, and `scripts/check-shared-types.mjs`: TypeScript `checkJs` over `shared/*.js` that fails only on errors **not** in `scripts/shared-types-baseline.txt` (DOM casts etc. already there). Fix a new error or annotate with JSDoc (`/** @type {HTMLInputElement} */ (el)`); after removing old ones run `node scripts/check-shared-types.mjs --update`. Needs `cd e2e && npm ci` once (TypeScript lives there).
- `e2e/` — Playwright (Chromium, Pixel 7 size; tank landscape). `tests/games.ts` lists every game with the button path from its first screen to actual play (`?local=1`); the test fails on an uncaught page error, a 4xx/5xx for our own files (e.g. the CSS-variable relative `url` trap below), or a blank screen. Supabase requests are blocked. Optional sound probes (`shared/sounds/`) are allowed to 404. Run locally: build the packages you changed, `bash scripts/assemble-site.sh`, then `cd e2e && npm ci && npx playwright install chromium && npx playwright test` (`-g 집사` for one game; failures leave screenshots + traces in `e2e/test-results/`). When a game's first screen or start button changes, update its `start` path in `tests/games.ts`.

Consequences:
- Never edit a migration that has already been pushed; add a new numbered file. Later files redefine functions with `create or replace` — the latest definition wins, so find it before changing a function.
- Migration numbers must be unique and pushed in order; when several changes are in flight, don't push a commit history that contains someone's unfinished migration.
- Client and SQL/Edge Function changes that depend on each other must ship in the same push.

## Architecture notes

### Card games (맞고·카지노)

- An engine implements the `Engine` interface in `_shared/engine.ts`: pure TypeScript, JSON-serialisable state, all randomness through the passed `Rng`, relative imports with `.ts` extensions (Deno rule). The same engine files are imported by the browser.
- `_shared/runner.ts` (`Runner`) loads room/seats/deck through the `Store` interface (`store.ts` = Supabase, tests use an in-memory store), applies actions, plays AI seats, saves with optimistic locking on `game_decks.version`, publishes `game_states.public_state` + per-seat `game_private.hand`, and settles through SQL RPCs (`apply_round_result`, `finish_round`). Clients receive state via Realtime `postgres_changes`.
- pg_cron `cron_tick()` calls `game-timeout` for passed deadlines, left seats, and stuck rooms.
- `games/lib/shell.ts` is the shared table UI for all five card games: room screen, state intake, the replay director (`runQueue`: plays new `events` one step at a time, optional `rewind` frames from `*-rewind.ts`), cut-ins, result box → table cleanup (`tidy`) → ready. Each game supplies a `GameUI` object in its `main.ts`. Changes to the shell must be checked against every game, not just the one being worked on.
- 맞고 runs locally first (`_shared/solo.ts`, `games/lib/solo-play.ts`): state carries `solo: { seed, n }` and `soloStep` makes every step deterministic on server and client. One human + AI: the client plays the whole round and sends only the human actions (`replay`); the server re-plays them, playing the AI itself, and settles. Two humans: each client applies its own action immediately, broadcasts it on the room channel, and sends `act` with `n` in the background; the server stays the referee. Both clients hold the full state (deck and opponent hand) — this trade-off was chosen deliberately by the owner.

### Standalone games

- 탱크, 배구 use Supabase Realtime Presence/Broadcast rooms with a host-authoritative, fixed-timestep simulation kept in pure modules with vitest tests.
- 레이스 is single-player (오늘의 도전 + 1st-place ghost); details in `games/running/CLAUDE.md`.
- 서바이벌 is single-player with server-side validation in SQL (constants mirrored in TS); details in `games/survival/CLAUDE.md`.

### 오늘의 도전 (daily)

- 레이스·서바이벌·돌격대·핑거·디펜스·카드배틀: `082_daily.sql` (`daily_scores`, internal `_daily_record` — score is always "higher is better", `daily_today()`, `daily_ranking(game, day)`) + `shared/daily.js` (`dailyTodayStrict` for runs that record to the server, `dailySeed`/`dailyPick` build the day's conditions from the date string on every device). Each game records only from its own server-validated result (083 race, 084 survival, 085 charge, 086 finger, 087 defense); daily runs give no stars/unlocks/stage records. New games join by adding to `_daily_games()` / `DAILY_GAMES`.

### SQL conventions

- State-changing access goes through `security definer` functions with `set search_path`, explicit `revoke`/`grant`, and RLS on tables; clients do not write tables directly.
- Shared economy: `wallets` (게임 화폐 + 시아코인 via `_grant_sia_coin`), `app_settings` (`game_open:<id>` flags, lobby caps), `user_sessions` (one session per account).
- Adding a game means: an entry in `shared/games.js` (and its id in one of the `GROUPS`), a `game_open:<id>` row, a channel in `shared/presence.js` `GAME_CHANNELS`, a ranking tab in `shared/ranking-dialog.js` (`TAB_ORDER` is only the fallback: tabs are sorted by the viewer's own play counts from `my_play_counts()` in `115_my_play_counts.sql`, i.e. `sia_coin_logs` per game id — map a new game id to its tab in `PLAY_TAB` if they differ) and its all-time boards to `BOARDS` in `getOverallRanking` (the 🏆 전체랭킹 tab, always first: per open game 1 point if the player is 1st on any of its boards, ties by number of 1st-place boards), nothing in `deploy.yml` except its Edge Function if it has one (packages are found automatically; copying into the site is automatic in `scripts/assemble-site.sh`), a line in `e2e/tests/games.ts` (first screen → start button path), a `games/<name>/CLAUDE.md` for its own details, and the PWA head block in its `index.html` (manifest + apple-touch-icon links, theme-color + 3 app metas, `<script type="module" src="…/shared/pwa.js" vite-ignore>` — copy it from `games/tank/index.html`, fixing the relative path), and a BGM folder (see below).

### Server rules for a new game — write the rules once

집사 (until 137), 마을 (until 138) and 열두길 (until 139) kept the same rules twice (TypeScript for local mode + PL/pgSQL RPCs) and needed `tests/sql.test.ts` plus a PGlite step check to keep them equal; most review findings there were the two copies drifting. **A new game does not copy rules into SQL.** Pick one of these:

1. **Re-play at the end** (시아핑거 · 카드배틀 · 블록 — the default for single-player runs). Rules live in `supabase/functions/_shared/<game>/` (pure TS, seeded `Rng`, `.ts` import extensions), imported by the browser and by an Edge Function `<game>-finish`. SQL `<game>_start` picks and stores the seed; the device plays and sends the input log; the function re-plays it and calls `<game>_finish_verified` (`security definer`, granted to `service_role` only), which just records (best, ranking, 시아코인). SQL holds a rules version number, not rule numbers — bump both when the same inputs give a different result. Model: `block-finish` + `122_block.sql`.
2. **State computed on the server** (games like 마을 · 집사 where every action changes saved state with server time). Put the rules in `supabase/functions/_shared/<game>/rules.ts` and add an Edge Function `<game>-action` that loads the player's state JSON (`<game>_profiles.state` + `version`), applies the action with the server's `Date.now()`, and saves through one `security definer` SQL function (service role only) that checks `version` (optimistic lock, like `game_decks.version` in the card runner) and does wallet / 시아코인 changes with the existing SQL helpers. Local mode imports the same `rules.ts`. The cost is one Edge Function hop per action (≈100–300 ms) instead of an RPC — acceptable for care / build actions, not for real-time play. Model: 시아집사 (`nyang-action` + `_shared/nyang/action.ts` + `137_nyang_action.sql`, checked step by step with `games/nyang/scripts/pg-action-check.ts`; 시아마을 `village-action` + `138_village_action.sql` the same way with `games/village/scripts/pg-action-check.ts`).

Either way: add the function to the deploy step in `deploy.yml`, test the rules with vitest in the game package, and keep SQL to storage, permissions and money.

### 계절 꾸미기 (season)

- `shared/season.js`, looks only, no SQL. `currentTheme()` → `{ id, name, emoji, fx, season, special }` by KST date: base seasons in `SEASONS` (봄 3–5월 벚꽃잎 `petal` · 여름 6–8월 비눗방울 `bubble` · 가을 9–11월 단풍잎 `leaf` · 겨울 12–2월 눈 `snow`); a special-period theme in `SPECIALS` (`{ id, name, emoji, fx, from: 'MM-DD', to: 'MM-DD' }`, may wrap the year; first match wins) **overrides** the season. Currently only `xmas` (12/1–12/31). Previews: `?season=spring|summer|autumn|winter` (turns specials off), `?special=<id>|none`, old `?xmas=1|0`.
- Every season: `mountSeason({ zIndex, density, when })` (full-screen canvas of the current `fx`, clicks pass through; `when` = show only while true — every game passes "a menu screen is showing" so it is off during play; `mountSnow` is an old alias), `drawSeason` on the block/box/swipe/traffic boards (skipped when a sold theme has its own snow), pang/block spirit yard (`scene.js` ambient by `seasonFx()`; summer = twinkles; not added in chapters with their own weather), 집사 window views `view-*-snow.webp` whenever `fx === 'snow'`, lobby logo emoji (`data-season`) + `html.season-<id>`. 맞고·카지노 load it at runtime in `games/lib/shell.ts`, off on the table page.
- Special-only extras check `isSpecial('<id>')` (`isXmas()`): lobby banner `shared/images/xmas/banner.webp` + candy stripe on cards, ranking dialog stripe, santa hats (`santaHat`), `shared/images/xmas/tree.webp` (yard, 집사 room), pang clear greeting. A new special = one `SPECIALS` row + its own extras behind `isSpecial`. Separate from the 팡팡·블록 '크리스마스' theme, which is sold all year.

### Sound effects from Freesound

- `shared/sound.js` plays `shared/sounds/<name>.mp3|ogg` instead of the ZzFX sound when the file exists. `node scripts/sound-find.mjs [names…]` searches Freesound (CC0, short, by rating) with the words in `scripts/sound-search.json` and downloads preview MP3 candidates to `shared/sounds/_candidates/` (git-ignored; `index.html` there compares them with the current ZzFX sound). `node scripts/sound-pick.mjs <name> <n|off>` copies one in (trimming leading silence with ffmpeg if present) and records it in `shared/sounds/CREDITS.md`. The API key is `FREESOUND_API_KEY` in `.env.local` — never print or commit it.

### Background music (BGM)

- Files live in `shared/audio/bgm/<folder>/`, where `<folder>` is the game's folder name under `games/` (e.g. 레이스 → `running`). Each game has `main.mp3` (main play) and `boss.mp3` (boss / tense scenes; optional, e.g. 마을 has none). `common/` holds the lobby `main.mp3`, `win.mp3` and `lose.mp3`. `shared/audio/bgm/README.md` lists the folders and search words.
- Sound settings work like 시아레이스 everywhere: 🎵 배경음 (`sia:bgm`, `setBgmOn`) and 🔊 효과음 (`sia:sound`, `setMuted`) are independent (muting effects does not stop BGM). Every game's ⚙️ button opens the shared `openSoundSettings()` dialog in `shared/sound.js` (or its own dialog with the same two rows: 레이스·배구·서바이벌 settings, 디펜스 pause, 열두길 settings, 집사 settings with a third 📳 진동 row); `mountSoundButton()` (lobby, 맞고·카지노) is that ⚙️ button.
- The owner downloads the tracks himself from Pixabay Music (https://pixabay.com/music/); the Pixabay API does not serve music, so never try to download tracks from code.
- **When a new game is added**, before finishing the task:
  1. Create `shared/audio/bgm/<folder>/` with an empty `.gitkeep`, and add the game's row to the table in `shared/audio/bgm/README.md`.
  2. Tell the owner (in Korean) where to download: Pixabay Music, with search words that fit the game's mood for the main track and the boss track, every search word ending in `instrumental` (e.g. `asian fantasy battle instrumental`).
  3. Show the full Windows path of the new folder, e.g. `C:\Claude\SIA-WORLD\shared\audio\bgm\<folder>`, and the file names to use (`main.mp3`, `boss.mp3`).

## Working conventions in this repo

- Review per PR, not after deploy: before opening a PR run `/code-review` on the branch diff and fix what it finds; the PR's CI (`ci.yml`) must be green before merging. The 19–20-agent full review is for about once a week (or after a big batch), not after every merge. When a full review finds a kind of bug twice, turn it into a check (a vitest case, a line in `scripts/check-shared.sh`, an E2E step) so CI catches it next time.
- Commit messages are Korean, conventional-prefix style (`feat(matgo): …`).
- Production builds use `base: './'`: a relative `url(...)` put into a CSS custom property (`style="--bg:url(art/x.png)"`) resolves against the built CSS file in `assets/` and 404s, while `npm run dev` (absolute base) hides it. Pass a full address (`new URL(rel, location.href).href`, as pang `mapBg`, finger/card `artUrl` do).
- Generated art comes from SpriteCook; asset ids are recorded in each game's `spritecook-assets.json`, and code-drawn fallbacks are kept for when an image fails to load.
- 맞고 runs the same engine on the device and the server: when a rules change makes the same action list produce a different result, bump `MATGO_RULES` in `supabase/functions/_shared/matgo.ts` (older tabs then get a reload prompt).
- Seats a player left mid-hand (`left_game`): the Runner plays them with `engine.leftAction` (blackjack: sit out / stand) or `engine.timeout` when `leftUsesTimeout` (poker, hold'em: check else fold), otherwise AI. Seats that sat out are left out of `settle().deltas`, because `apply_round_result` grants 시아코인 to every seat present in `deltas`.
- Realtime games with a host device (tank): a hidden tab must not stay host — tank marks presence `away`; in the waiting room every device on the room screen sends `touch_room`, and only a visible device on the room screen (`isSweeper`) removes dropped players. Keep this in mind when adding host-only duties.
- PWA: one app for the whole site. `manifest.webmanifest`, `sw.js` (root scope; `__SW_VERSION__` is replaced with the commit hash in deploy.yml, so every deploy installs a new worker and drops old caches) and `offline.html` live at the root; `shared/pwa.js` registers the worker and shows the "새 버전이 있어요" banner and install hints. Pages, `shared/*.js|css` are network-first; hashed assets, images, sounds, fonts are cache-first; Supabase and non-GET requests are never cached. On localhost the worker registers only with `?pwa=1`. Icons: `scripts/make-app-icons.py` → `shared/images/app/`.
