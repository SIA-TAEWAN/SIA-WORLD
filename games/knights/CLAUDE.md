# 엘리멘탈 나이츠 (games/knights)

This file holds what is specific to this game. The repository-wide rules are in the root `CLAUDE.md`.

## What it is

An online RPG in landscape (party hunting, duels, guilds). The game itself is **not in this repository**: it is the Godot web export of the private `elemental-knights` repository, which has its own Supabase project and battle server. This package is only the page that signs the player in, downloads the game files and starts the engine.

Lobby: game id `knights`, group 엘리멘탈 (together with 엘리멘탈 나이츠 키우기 `idle`, 엘리멘탈 듀얼 `hduel`, 엘리멘탈 소환사 `hsummon`, 엘리멘탈 나이츠: 원소의 심연 `edungeon` and 엘리멘탈 나이츠: 멈춘 종 `ebell`). It used to be a one-game group that opened straight from the lobby card.

## Folder map

| Path | What |
| --- | --- |
| `release.json` | `url` of the release asset and its `sha256` |
| `scripts/build.mjs` | downloads the release, checks the hash, writes `dist/` |
| `scripts/chunks.mjs` | cuts the `.pck` into content-defined pieces |
| `index.html` | page shell; `__GAME__` is replaced by the file list at build time |
| `src/main.js` | login → token → download window → engine start |
| `src/download.js` | piece store in Cache Storage (`knights-files`) |
| `src/fit.js` | canvas inside the safe area on iPhone / iPad |
| `tests/*.test.mjs` | `chunks`, `download`, `fit`, `release` |

## Commands

| Command | What |
| --- | --- |
| `npm run build` | fetch the release in `release.json`, refuse a different SHA-256, write `dist/` |
| `KNIGHTS_TAR=<file> npm run build` | same from a local file (the hash is still checked) |
| `npm test` | `node --test tests/*.test.mjs` |

There is no Vite and no dev server in this package, and `package.json` has no dependencies.

## Build output

- Small engine files get hashed names `assets/knights-<first 10 of sha256>.*`, so `sw.js` fetches them once.
- The engine `.wasm` is one piece and the `.pck` many pieces, all named `assets/part-<content hash>.wasm` / `.bin`.
- `chunks.mjs` cuts the `.pck` at places chosen by its content (128 KB–1 MB pieces). A new game version then only changes the pieces around an edit. Do not change the cutting constants without need: every player would download everything again.

## Releasing a new game version

1. In `elemental-knights` run `bash tools/web-build.sh <godot>`.
2. Upload `build/knights-web.tar.gz` as a **new** release `knights-web-<n+1>` of this repository.
3. Change both fields of `release.json` (`tests/release.test.mjs` checks the URL shape).

- Never replace the file of an existing release: the hash would stop matching and every deploy would fail.
- The release must exist before `release.json` reaches `main`.

## Page flow (`src/main.js`)

1. `requireLogin()`, then the current SIA access token is kept in `window.EK_SIA_TOKEN`. The game reads it once at login and sends it to its own Edge Function `sia-login`, which checks it at this project's `/auth/v1/user` and links the two accounts.
2. Presence channel `knights-lobby` (`tests/release.test.mjs` checks it equals `shared/games.js`).
3. First run: download window `#dl`. Nothing big is fetched before the player presses 다운로드 (`#dlBtn`); when done, `#dlGo` starts the game. Later visits show 시작 (`#startBtn`) straight away.
4. Engine start. The engine asks for `knights-<hash>.wasm` / `.pck`; those two addresses do not exist on the site, so `serve()` in `download.js` joins the stored pieces for it.

`src/download.js`:

- Pieces live in their own Cache Storage box `knights-files`, kept across site deploys; `sw.js` leaves them alone.
- `check()` finds the missing pieces, so the window says first download / update / rest. Only missing pieces are fetched, 6 at once.
- 20 s without a byte counts as failed; the button becomes 이어서 받기.
- Unused pieces are removed after a finished download.
- Falls back to memory when storage is refused.

## URL flags (localhost only)

| Flag | Effect |
| --- | --- |
| `?local=1` | skips the SIA login; the game then stops at its own login screen. The E2E smoke test opens this (`e2e/tests/games.ts`: `#dlBtn` → `#dlGo`) |
| `?local=1&inset=<left>,<top>,<right>,<bottom>` | forces the fitted-canvas path on a desktop browser |

## iPhone / iPad fit (`src/fit.js`)

The engine's own resizing always fills the whole window, so rounded corners and the notch cut the edge of the HUD. On Apple touch devices (`isApple`) the engine starts with `canvasResizePolicy: 0` and `keepFitted` places the canvas inside the safe area on every resize / rotation. `boxFor` uses 70% of the side insets, half of the bottom one and all of the top one. Other devices keep policy 2.

## Server side

- No Edge Function and no shared rules folder in this repository. The records live in the other database.
- `game_open:knights` (default false): `supabase/migrations/20261215070917_knights.sql`.
- No ranking tab (`tabs: []`), no missions, and the game never pays out 해피코인.
- It **spends** 해피코인 (월정액 · 시즌 패스 · 꾸러미). `elemental-knights`' Edge Function `sia-pay` calls `knights_wallet(p_refs)` / `knights_pay(p_ref, p_amount)` with the player's own token. Latest definitions: `knights_wallet` in `supabase/migrations/20261215090237_knights_coin.sql`, `knights_pay` in `20261224234105_sec_coin_lock.sql`. One order id is charged once (`sia_coin_spends`, game `knights`); the same id again with the same amount answers `ok:true` without charging, with a different amount `ok:false, reason:'ref'` (+ `paid` = what was charged). Prices and grants live in the game.
- Check: `scripts/pg-knights-coin.ts` (repository root).

## Gotchas

- The game server only accepts the origin `https://sia-taewan.github.io`. If the site moves, change `SIA_ORIGINS` / `ORIGINS` in `sia-login` and the `Origin` line of the battle server's Caddyfile in `elemental-knights`.
- `index.html` drops `viewport-fit=cover` on Android (same reason as `games/tank/index.html`).
