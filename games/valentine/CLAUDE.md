# 발렌타인데이 (games/valentine)

This file holds what is specific to this game. The repository-wide rules are in the root `CLAUDE.md`; how such games are added is in `docs/new-game.md` '방탈출'.

## What it is

A single-player first-person horror escape game in a school at night (landscape; jump scares and flashes, the title screen warns about them). The game itself is **not in this repository**: it is the Godot 4.8 web export of the private `valentine-day` repository. This package only signs the player in, downloads the game files and starts the engine.

Lobby: game id `valentine`, group 미연시 (`love`, owner's choice). No ranking, no 해피코인, no missions, no achievements (owner 2026-12-29): `tabs: []`, `plays: []`, no Edge Function, no tables — only the `game_open:valentine` row.

## Files

| Path | What |
| --- | --- |
| `game.json` | `file` (name prefix inside the archive) · `box` (Cache Storage box for the pieces) · `channel` (presence) |
| `release.json` | `url` of the release asset and its `sha256` |
| `index.html` · `src/cover.webp` | page shell and cover |
| `../../shared/godot-page/` | the page code and the build, shared with the 방탈출 games |
| `../knights/src/download.js` · `fit.js` · `scripts/chunks.mjs` | piece store, iPhone fit and piece cutter, shared with 엘리멘탈 나이츠 |

## Commands

- `npm run build` — fetches the release, refuses a different SHA-256, writes `dist/`. `GAME_TAR=<file> npm run build` uses a local file (the hash is still checked).
- `npm test` — `node --test`. No dev server.

## Releasing a new game version

1. In `valentine-day` run `GODOT=<godot 4.8> bash tools/web-build.sh`.
2. Upload `build/valentine-web.tar.gz` as a **new** release `valentine-web-<n+1>` of this repository. Never replace the file of an existing release.
3. Change both fields of `release.json`. The release must exist before `release.json` reaches a PR.

## Good to know

- The save is only in the player's browser (Godot `user://` = IndexedDB): it does not follow the account to another device, and accounts used in the same browser share it.
- The title screen's 나가기 button calls `window.siaLeave()` (`shared/godot-page/main.js`).
- `?local=1` (localhost only) skips the login.
