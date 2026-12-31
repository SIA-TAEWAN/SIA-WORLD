# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.
It is loaded into every session, so it holds only what every task needs. Subsystem detail lives in `docs/` (index below) and game detail in `games/<name>/CLAUDE.md`.

## What this is

HAPPY WORLD: a set of browser games behind one login.

- Static site on GitHub Pages (`https://sia-taewan.github.io/SIA-WORLD/`), backend Supabase (Postgres + Realtime + Edge Functions).
- All user-facing text is Korean.
- Visual design follows `DESIGN.md` and the shared tokens in `shared/theme.css` / `shared/theme.js` (edit both together).

## Layout

- `index.html` — login + lobby, no build step. → `docs/lobby.md`
- `shared/*.js` — plain ES modules (auth, Supabase client, games list, wallet, ranking dialog, sound, rewards …). **Loaded at runtime by every game, not bundled**, so all games share one login session. A change here affects every game. → `docs/client.md`
- `games/<folder>/` — one Vite + TypeScript package per game, each with its own `package.json`, `node_modules` and tests. `games/<folder>/CLAUDE.md` (loaded automatically when files there are read) holds that game's structure, latest-migration map, commands and dev URL flags: read it before changing a game, and keep game details there, not here. Newer games also keep `PRD.md` (spec) and `ASSETS.md` (art notes).
- `games/` itself is also one package: the card games (`games/matgo`, `games/gostop`, `games/casino`, shell in `games/lib/`), which are off the main lobby and reached from their own page `cards/index.html` (no build step). → `docs/card-games.md`
- `supabase/migrations/` — SQL migrations (rules below).
- `supabase/functions/` — one folder per Edge Function + `_shared/`: one `_shared/<game>/` folder of rules per game (none for dodge · ace3d · knights · castle · christmas · valentine and the five Elemental games below), and the card-game engines at its top level.
- `scripts/` — site checks, deploy helpers, `pg-*.ts` PGlite checks of migrations.
- `e2e/` — Playwright smoke test of every game, plus lobby and quick-match screen tests (`e2e/tests/*.spec.ts`).
- `docs/` — topic files (index below). `art/` — sources and build scripts for generated art.

## Games

`shared/games.js` is the list: `GAMES` (one row per game) and `GROUPS` (lobby groups). Names there are written with '시아'; players see '해피' (`shared/brand.js`).
Server column: `*-finish` = the Edge Function re-plays the device's input log, `*-action` = the Edge Function runs each action, SQL = range / time checks only.

| Folder | Dev port | Name | Server | Kind |
|---|---|---|---|---|
| **엘리멘탈** (`elemental`, pinned first) | | | | |
| `knights` | — | 엘리멘탈 나이츠 | other repository | online RPG (Godot web export; this package only opens it), landscape |
| `idle` | — | 엘리멘탈 나이츠 키우기 | `idle-action` | 방치형 RPG |
| `hduel` | — | 엘리멘탈 듀얼 | `hduel-finish` | 1:1 deck duel against AI / saved decks |
| `hsummon` | — | 엘리멘탈 소환사 | `hsummon-action` (state on the server, battles re-played from the input log; spends 해피코인 only) | gacha RPG: 53 characters, 4-member team, turn-based battles, 100 stages × 3 difficulties |
| `edungeon` | — | 엘리멘탈 나이츠: 원소의 심연 | `edungeon-action` (state, floors and drops on the server; real-time combat only range-checked) | 3D hack-and-slash action RPG (Three.js, 1–4 players over WebRTC with a Realtime relay; not `dungeon`) |
| `ebell` | — | 엘리멘탈 나이츠: 멈춘 종 | SQL (time checks only) | single-player 3D action RPG with a story: 8 chapters, 3 eras, 4 endings (Three.js, landscape) |
| **방탈출** (`escape`) | | | | no ranking, no 해피코인; more games will follow (`docs/new-game.md` '방탈출') |
| `castle` | — | 캐슬이스케이프 | none (other repositories `castle-escape` + `escape-castle`) | first-person escape room, magic-school escape room (Godot web export), landscape |
| `photo` | — | 타임 픽쳐 | none (other repositories `castle-escape` + `escape-photo`) | first-person escape room, photo studio: change the past inside photographs (Godot web export), landscape |
| `overtime` | — | 워크 오버타임 | none (other repositories `castle-escape` + `escape-overtime`) | first-person escape room, comic office you cannot leave (Godot web export), landscape |
| `nighttrain` | — | 심야 열차 | none (other repositories `castle-escape` + `escape-nighttrain`) | first-person escape room, last train: search each station while the doors are open (Godot web export), landscape |
| `dollhouse` | — | 인형의 집 | none (other repositories `castle-escape` + `escape-dollhouse`) | first-person escape room, a model house that changes the real rooms (Godot web export), landscape |
| `dreammart` | — | 꿈속 편의점 | none (other repositories `castle-escape` + `escape-dreammart`) | first-person escape room, dream shop with strange customers (Godot web export), landscape |
| **미연시** (`love`) | | | | no ranking, no 해피코인 |
| `christmas` | — | 크리스마스의꿈 | none (other repository `christmas-dream`) | dating adventure, 21 days, 10 heroines (Phaser), landscape |
| `valentine` | — | 발렌타인데이 | none (other repository `valentine-day`) | first-person horror escape (Godot web export), landscape |
| **모험·RPG** (`rpg`) | | | | |
| `twelve` | 5297 | 시아열두길 | `twelve-action` | action RPG |
| `tower` | 5298 | 시아의탑 | `tower-finish` (per floor) | pixel action RPG, 100 floors |
| `finger` | 5296 | 시아핑거 | `finger-finish` | turn-based flick RPG |
| `card` | 5300 | 시아카드배틀 | `card-finish` | deck-building roguelike |
| **액션·슈팅** (`action`) | | | | |
| `survival` | 5292 | 시아서바이벌 | SQL | 4-minute survival |
| `ace` | 5301 | 시아에이스 | `ace-finish` (chunks) | vertical shooter |
| `charge` | 5295 | 시아돌격대 | `charge-finish` | number-gate runner |
| **스포츠** (`sports`) | | | | |
| `running` (id `race`) | 5290 | 시아레이스 | `race-finish` (rules `_shared/race`) | 146 m sprint + 1st-place ghost |
| `volleyball` | 5291 | 시아배구 | `volleyball-finish` | 1:1 volleyball, AI |
| **퍼즐·전략** (`puzzle`) | | | | |
| `pang` | 5299 | 시아팡팡 | `pang-finish` | match-3 |
| `block` | 5302 | 시아블록 | `block-finish` | 8×8 block puzzle |
| `swipe` | 5304 | 시아스와이프 | `swipe-finish` | 4×4 number merge |
| `fruit` | 5311 | 시아과일 | `fruit-finish` (sanity checks, physics not re-played) | Matter.js drop-and-merge |
| `box` | 5305 | 시아상자 | `box-finish` | box pushing |
| `traffic` | 5306 | 시아트래픽 | `traffic-finish` | clear-the-jam puzzle |
| `hive` | 5317 | 시아벌집 | `hive-finish` | hex turn tactics |
| `bls` | 5318 | 시아블럭스와이프 | `bls-finish` | drag-the-pit colour puzzle |
| `wall` | 5313 | 시아벽바둑 | `wall-action` (server plays every move) | 7×7 wall game, 1:1 rooms · rated quick match · AI |
| `defense` | 5293 | 시아디펜스 | SQL | tower defense |
| **키우기** (`grow`) | | | | |
| `village` | 5294 | 시아마을 | `village-action` | village builder |
| `nyang` | 5303 | 시아집사 | `nyang-action` | cat raising |
| `openvillage` | 5312 | 오픈빌리지 | `openvillage-action` | one shared world for everyone |
| **가로본능** (`landscape`, landscape-only) | | | | |
| `tank` | 5173 | 시아탱크 | `tank-finish` | artillery duel, Realtime rooms · rated quick match |
| `walk` | 5307 | 시아산책 | `walk-finish` | side-scroll jumper |
| `bubble` | 5308 | 시아보글 | `bubble-finish` (chunks) | bubble action, 1–2 players |
| `war` | 5309 | 시아대전 | `war-finish` | strategy action, 1:1 rooms · rated quick match |
| `dungeon` | 5310 | 시아던전 | `dungeon-finish` (chunks) | belt-scroll action, 1–2 players |
| `yokai` | 5315 | 시아요괴행 | `yokai-finish` | side-scroll action, 12 maps |
| `dodge` | 5314 | 시아피구 | SQL (exception, see below) | 4:4 dodgeball league · 1:1 |
| `siege` | 5316 | 시아공성전 | `siege-finish` | siege battle, solo · 1:1 |
| `ace3d` | 5321 | 해피에이스 3D | SQL | Three.js dogfight (not `ace`) |
| **Separate page `cards/`** (`cards`, `hidden: true`) | | | | |
| `matgo`, `gostop`, `casino` | 5173 (package `games/`) | 시아맞고 · 시아고스톱 · 시아카지노 | `game-action` · `game-timeout` | 맞고, 고스톱 (3 players, landscape), 세븐포커 · 홀덤 · 블랙잭 · 룰렛 |

- **The source of `idle` · `hduel` · `hsummon` · `edungeon` · `ebell` is private** (owner 2026-12-29): one private repository each, `SIA-TAEWAN/elemental-<folder>`, which also holds its Edge Function and `_shared/` rules. Here `games/<folder>/` has only `release.json` (address + SHA-256 of the finished build: a release of this repository, or a file of the `builds` branch pinned by commit — never rewrite or delete that branch) and `npm run build` downloads it (`scripts/fetch-build.mjs`). Never copy their source, PRD or scenario back into this public repository. Their SQL stays here; their functions are deployed from the private repositories, not by `deploy.yml`.
- 맞고 and 카지노 are **hidden from the main lobby, not closed and not deleted** (owner 2026-12-24): nothing in the lobby shows them (cards, rankings, league banner, feed), and players reach them from the separate page `cards/` (`…/SIA-WORLD/cards/`, shown as 해피월드 카지노), which has its own login · sign-up screens on the same HAPPY WORLD accounts and session. `game_open` is unchanged and the 카지노 주간리그 keeps running. Everything about them is in `docs/card-games.md`.

## Commands

Run inside a package directory (`games/<folder>`, or `games` for the card games):

```bash
npm run dev            # Vite dev server
npm test               # vitest run
npm run build          # tsc --noEmit && vite build
npx vitest run <file>  # one test file;  add  -t "<name>"  for one test
```

- `?local=1` on a dev server (localhost only) runs a game without login or Supabase. Every package under `games/<folder>/` supports it; the card games do not. The E2E smoke test opens each game this way.
- In `games/`, vitest's root is `supabase/functions/_shared` (`games/vitest.config.ts`), e.g. `cd games && npx vitest run matgo.test.ts`.
- `games/knights`, `games/castle`, `games/christmas`, `games/valentine` and the five Elemental packages with private source have no dev server (`npm run build` downloads a release, `npm test` is `node --test`).
- Game-specific scripts (balance sweeps, generators, PGlite checks) are listed in each `games/<folder>/CLAUDE.md`.
- There is no Deno on the dev machine; rule code is tested through Node / vitest only.
- Site checks from the repository root (need `cd e2e && npm ci` once): `bash scripts/check-shared.sh` (includes `node scripts/check-games.mjs` and `node scripts/check-migrations.mjs`).

## Deploy

Pushing to `main` runs `.github/workflows/deploy.yml`:

1. Shared checks (`scripts/check-shared.sh`) + Edge Function type check + one matrix job per package (every `games/**/package.json`, found by `scripts/changed-packages.mjs --all`), all in parallel.
2. Every package is built; it is **tested only if it changed since the last successful deploy** (shared files, a manual run or a force-push mean all). Slow bot suites run only for directly changed packages (`SLOW_TESTS`).
3. Collect the site (`scripts/place-dists.sh` puts each package's uploaded build back in `<package>/dist`, `scripts/assemble-site.sh` → `_site/`), then the **E2E smoke test** of every game on it (12 shards).
4. `supabase db push --include-all` — **runs new migrations against production**. Skipped when `supabase/migrations/` is unchanged since the last successful deploy.
5. Deploy the Edge Functions changed since the last successful deploy (`scripts/changed-functions.mjs` follows relative imports from each `index.ts`). A changed function without a `deploy_fn` line in `deploy.yml` fails the step. The job is skipped when no function changed.
6. Publish Pages (only if the build and smoke test passed and steps 4 · 5 passed or were skipped).

A failing test in a tested package blocks the whole deploy. Check with `gh run watch`.
Workflow permissions are read-only (`contents` · `actions`); `pages: write` + `id-token: write` are given to the `deploy` job only, and lists such as the package list reach shell steps through `env`, never pasted into the command line.

A PR that changes only `.md` files (outside `shared/`) runs just the `plan` job, and merging it does not deploy.

Every PR to `main` first runs `.github/workflows/ci.yml`: the same shared checks and Edge Function type check (`deno check`), then test + build for the packages the PR touches (shared / workflow / scripts / e2e changes mean all), then the E2E smoke test for those games. **Merge only when `gh pr checks <n> --watch` is green.**

Checks that guard the whole site:

- `scripts/check-shared.sh` — migration names, `node --check` on `shared/*.js`, `sw.js` and the inline scripts of `index.html` · `cards/index.html` · `legal/index.html`, named imports between shared modules, `scripts/check-games.mjs` (game registration), `scripts/check-webp.mjs` (an up-to-date `.webp` next to the shared card · zodiac · 화투 PNGs), `scripts/check-globs.mjs` (a file named exactly in an `import.meta.glob` exists), `scripts/check-coin-sources.mjs` (every SQL function that changes `wallets.sia_coins` is in its lists and shows up in the player's coin history — `docs/economy.md` 코인 내역), the `__SW_VERSION__` placeholder in `sw.js`, `manifest.webmanifest` parses, `deploy.yml` has a `package-lock.json` per package and a `deploy_fn` line per Edge Function, and `scripts/check-shared-types.mjs`: TypeScript `checkJs` over `shared/*.js` that fails only on errors **not** in `scripts/shared-types-baseline.txt`. Fix a new error or annotate with JSDoc (`/** @type {HTMLInputElement} */ (el)`); after removing old ones run `node scripts/check-shared-types.mjs --update`.
- `e2e/` — Playwright (Chromium, Pixel 7 size; landscape games in landscape). `e2e/tests/games.ts` lists every game with the button path from its first screen to actual play. The test fails on an uncaught page error, a 4xx / 5xx for our own files, or a blank screen. Supabase requests are blocked.
  - Run locally: build the packages you changed, `bash scripts/assemble-site.sh`, then `cd e2e && npm ci && npx playwright install chromium && npx playwright test` (`-g 집사` for one game; failures leave screenshots + traces in `e2e/test-results/`).
  - When a game's first screen or start button changes, update its `start` path in `e2e/tests/games.ts`.
  - **Never put an endless `transform` animation on a clickable element** (a pulsing start button): Playwright waits for the element to be 'stable' and the click times out. Animate a child or a pseudo-element instead.

Consequences:

- **Never edit a migration that has already been pushed; add a new file.** Later files redefine functions with `create or replace` — the latest definition (by file name) wins, so find it before changing a function (`docs/sql-conventions.md` has the command and a map).
- New migrations get a UTC timestamp name, `<YYYYMMDDhhmmss>_<name>.sql`: create them with `node scripts/new-migration.mjs <name>`. The old three-digit files (`001_` … `201_`) stay as they are; never add a higher number.
- Production applies new files in **merge order**, which may differ from file-name order. `scripts/check-migrations.mjs <base>` (PR CI and the deploy's plan job) fails when a new file is named earlier than an existing file that defines the same function / view / table. Fix: merge `main`, rewrite your change on top of that definition, then `node scripts/new-migration.mjs --bump`.
- Don't push a commit history that contains someone else's unfinished migration.
- Client and SQL / Edge Function changes that depend on each other must ship in the same push.

### Who merges and deploys

**Every session merges and deploys its own PR** (since 2026-12-02); no session collects PRs.

- When `gh pr checks <n> --watch` is green: merge, follow the deploy with `gh run watch`, check that its `migrate` step succeeded, and report the result.
- Deploy runs go one at a time (`concurrency: pages`; a running deploy is never cancelled mid-SQL). A merge during a running deploy waits; if a third merge arrives, the waiting run is cancelled in favour of the newest — fine, because every run builds all packages, pushes every pending migration and deploys every function changed since the last *successful* deploy. A typical deploy takes 4–5 minutes.
- Once a PR is merged, later pushes to its branch are not in it; open a new PR.

## Hard rules

- **Money**: 해피코인 1개 = 100원 값 (owner 2026-12-17). Treat every payout as money: paid only from a server-verified result, once, under the existing limits. Read `docs/economy.md` before touching any reward.
- **Rules are written once**: a game's rules live in `supabase/functions/_shared/<game>/` and are imported by both the browser and the Edge Function. SQL keeps storage, permissions and money — never a second copy of the rules (see 'Server rules for a new game' below).
- **Determinism**: rule code under `_shared/<game>/` runs on iPhone Safari, Chrome and Deno and must give bit-identical results — all randomness through the seeded `Rng`, `dmath.ts` (basic arithmetic only) instead of `Math.sin/cos/atan2/hypot/pow`, relative imports with `.ts` extensions. When the same inputs give a different result, bump that game's rules version (client constant + SQL) together.
- **SQL access**: state changes go through `security definer` functions with `set search_path`, explicit `revoke` / `grant`, RLS on tables; clients never write tables directly. Every start / join / resume RPC calls `_require_open('<id>')` first. Rankings join `rank_profiles` (admins are left out).
- **Shared modules**: keep game names as plain DOM text (`shared/brand.js` rewrites them); every game page calls `requireLogin()`.
- **Production builds use `base: './'`**: a relative `url(...)` inside a CSS custom property 404s in production while `npm run dev` hides it. Pass a full address (`new URL(rel, location.href).href`).
- **Lost pictures**: every Phaser game calls `guardGl(game)` right after `new Phaser.Game`; every Canvas 2D game has `import '../../../shared/canvas-guard.js'` as the first line of `src/main.ts` (`docs/client.md`).
- **PWA**: one app for the whole site (`manifest.webmanifest`, `sw.js`, `shared/pwa.js`); every game `index.html` carries the PWA head block (`docs/client.md`).
- **BGM**: the owner downloads tracks himself from Pixabay Music; never download music from code (`docs/art-and-sound.md`).
- **Secrets**: `FREESOUND_API_KEY` and other keys live in `.env.local` — never print or commit them.

## Server rules for a new game — write the rules once

Pick one; details, models and the full registration checklist are in `docs/new-game.md` (`/new-game` runs it).

1. **Re-play at the end** (default for single-player runs). SQL `<game>_start` stores the seed; the device plays and sends the input log; Edge Function `<game>-finish` re-plays it and calls `<game>_finish_verified` (`security definer`, `service_role` only), which just records. Model: `block-finish` + `122_block.sql`.
2. **State computed on the server** (care / build games). Edge Function `<game>-action` loads the state JSON, applies the action with the server's clock and saves through one SQL function with an optimistic `version`. Model: 시아집사 (`nyang-action` + `137_nyang_action.sql`).

Exception: 시아피구 (`games/dodge`, real-time float sim) and 해피에이스 3D (`games/ace3d`) can't be re-played bit-identically, so they have no Edge Function — SQL range-checks the result; 엘리멘탈 나이츠: 원소의 심연 (`games/edungeon`) keeps its state in `edungeon-action` but only range-checks its combat; 멈춘 종 (`games/ebell`) checks only time in SQL (owner's casual anti-cheat rule; `games/dodge/CLAUDE.md`).

Packages import from each other at build time (not copied): block · swipe · box use pang's spirit art, traffic uses 열두길 hero sheets, All of them (importer → `../../<pkg>/`): block · box · swipe → pang; bubble · dodge · war → twelve; siege · village → defense; hive → card · defense · twelve · village; openvillage → card · defense · village; yokai → ace · bubble · dungeon; walk → ace · bubble · defense · running · twelve; dungeon → bubble · card · defense · finger · twelve · village · war; traffic → ace · charge · defense · nyang · tower · twelve · village. `scripts/changed-packages.mjs` follows these imports when choosing what to test.

## Docs index

| File | Read it when you touch |
|---|---|
| `docs/lobby.md` | the lobby: groups, hidden games, fold buttons, ranking dialog, 게임 소식, 친구 소식, 문의 · 신고 · 차단, the 이용약관 · 개인정보 pages (`legal/` — the texts are the owner's, never written from code), admin rows |
| `docs/client.md` | `shared/*.js` used by games: brand names, landscape, characters, gl-guard, PWA, realtime hosts |
| `docs/economy.md` | 해피코인: per-play limits, reward lock, attendance, events, missions, gifts, invites, the player's coin history |
| `docs/daily-and-leagues.md` | 오늘의 도전, 퍼즐 주간리그, 도전장 |
| `docs/sql-conventions.md` | any migration: conventions, latest-definition map, sign-up guard, nicknames, character deletion, admin RPCs, PGlite checks |
| `docs/new-game.md` | adding a game: server rules, registration checklist, BGM |
| `docs/art-and-sound.md` | season decoration, sound effects, BGM, pixel effects, generated art |
| `docs/card-games.md` | 맞고 · 카지노 (off the main lobby, on the separate page `cards/`): engines, runner, shell, AI money, weekly league |
| `DESIGN.md` | any screen: colours, type, shapes, components, motion |

## Working conventions

- Review per PR, not after deploy: before opening a PR run `/code-review` on the branch diff and fix what it finds; CI must be green before merging. The 19–20-agent full review is for about once a week (or after a big batch). When a full review finds a kind of bug twice, turn it into a check (a vitest case, a line in `scripts/check-shared.sh`, an E2E step).
- Commit messages are Korean, conventional-prefix style (`feat(pang): …`).
- Generated art comes from SpriteCook (the Elemental games: Scenario); asset ids are recorded in each game's `spritecook-assets.json` / `ASSETS.md`, and code-drawn fallbacks are kept for when an image fails to load.
- Claude Code automation in `.claude/`:
  - Hooks: `protect-migrations.mjs` refuses edits and destructive Bash on a `supabase/migrations/*.sql` file already on `origin/main`; `protect-env.mjs` refuses edits to `.env*` secret files; `check-shared.mjs` runs `node --check` after an edit to `shared/*.js` or `sw.js`.
  - Read-only review subagents (`.claude/agents/`): `migration-reviewer` (new SQL files) and `economy-reviewer` (double payout, trusting the device, limits).
  - Skills (`.claude/skills/`): `/new-game <folder> <이름>` (order + checklist for adding a game), `/ship` (user-invoked only: checks → `/code-review` → commit → PR → CI → merge → deploy watch → Korean report), `/pixelfx` (pixel-art effects; copied unchanged from patch-gg/pixelfx, MIT — see its `SOURCE.md`).
