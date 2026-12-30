# 캐슬이스케이프 (games/castle) — also the shared notes of the 방탈출 games

This file holds what is specific to this game. The repository-wide rules are in the root `CLAUDE.md`; how escape-room games are added is in `docs/new-game.md` '방탈출'.

## What it is

A single-player first-person escape room in a magic school (landscape). Since 2026-12-30 (owner) each escape room has its own entrance: `castle`, `photo`, `overtime`, `nighttrain`, `dollhouse`, `dreammart`. Until `castle-web-4` this page held all six in one app. The game itself is **not in this repository**: it is the Godot 4.8 web export of the private `castle-escape` repository. This package only signs the player in, downloads the game files and starts the engine.

Lobby: game id `castle`, group 방탈출 (`escape`). No ranking, no 해피코인, no missions, no achievements (owner 2026-12-29): `tabs: []`, `plays: []`, no Edge Function, no tables — only the `game_open:castle` row.

## Files

| Path | What |
| --- | --- |
| `game.json` | `file` (name prefix inside the archive) · `box` (Cache Storage box for the pieces) · `channel` (presence) |
| `release.json` | `url` of the release asset and its `sha256` |
| `index.html` · `src/cover.webp` | page shell and cover |
| `../../shared/godot-page/` | the page code and the build, shared by every escape-room game |
| `../knights/src/download.js` · `fit.js` · `scripts/chunks.mjs` | piece store, iPhone fit and piece cutter, shared with 엘리멘탈 나이츠 |

## Commands

- `npm run build` — fetches the release, refuses a different SHA-256, writes `dist/`. `GAME_TAR=<file> npm run build` uses a local file (the hash is still checked).
- `npm test` — `node --test`. No dev server.

## Releasing a new game version

1. In `castle-escape` run `GODOT=<godot 4.8> bash tools/web-build.sh <name>` (one archive per game).
2. `bash tools/web-release.sh <name>` uploads `build/<name>-web.tar.gz` as a **new** release `<name>-web-<n+1>` of this repository. Never replace the file of an existing release.
3. Change both fields of `release.json`. The release must exist before `release.json` reaches a PR.

## Good to know

- All six games share one save area: Godot keeps `user://` under the app name, which is the same (`방탈출 모음`) in every build, with a folder per game id. That is why saves made in the old six-in-one page go on in the separate pages. Do not change `config/name` in `castle-escape`.
- The save is only in the player's browser (Godot `user://` = IndexedDB): it does not follow the account to another device, and accounts used in the same browser share it.
- The title screen's 나가기 button calls `window.siaLeave()` (`shared/godot-page/main.js`).
- `?local=1` (localhost only) skips the login.
