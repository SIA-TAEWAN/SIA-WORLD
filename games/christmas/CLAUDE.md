# 크리스마스의꿈 (games/christmas)

This file holds what is specific to this game. The repository-wide rules are in the root `CLAUDE.md`.

## What it is

A single-player dating adventure for landscape phones: 21 days until Christmas Eve, 10 heroines, all ages. The game itself is **not in this repository**: it is the Vite + Phaser build of the private `christmas-dream` repository. This package signs the player in and then loads that build.

Lobby: game id `christmas`, group 미연시 (`love`). No ranking, no 해피코인, no missions, no achievements (owner 2026-12-29): `tabs: []`, `plays: []`, no Edge Function, no tables — only the `game_open:christmas` row.

## Files

| Path | What |
| --- | --- |
| `release.json` | `url` of the release asset and its `sha256` |
| `index.html` | our page: PWA head and the login screen, with marks where the game's parts go |
| `src/main.js` | login, presence, landscape hint, `shared/gl-guard.js`, then imports the game |
| `page.mjs` · `build.mjs` | take the style and body from the game's own `index.html`, put them into ours, write `dist/` |

## Commands

- `npm run build` — fetches the release, refuses a different SHA-256, writes `dist/`. `GAME_TAR=<file> npm run build` uses a local file (the hash is still checked).
- `npm test` — `node --test`. No dev server.

## Releasing a new game version

1. In `christmas-dream` run `npm run site`.
2. Upload `build/christmas-web.tar.gz` as a **new** release `christmas-web-<n+1>` of this repository. Never replace the file of an existing release.
3. Change both fields of `release.json`. The release must exist before `release.json` reaches a PR.

## Good to know

- Contract with the game (`christmas-dream` `src/game/Site.ts`): `window.siaLeave()` and `window.siaGame(game)` must exist before the game is imported. With `siaLeave` the game turns off its own KakaoTalk handling, install button and service worker and shows 나가기 on the title screen.
- The save is only in the player's browser (`localStorage` `cdream.*`): it does not follow the account to another device. `https://sia-taewan.github.io/christmas-dream/` has the same origin, so both places share one save.
- `?local=1` (localhost only) skips the login.
