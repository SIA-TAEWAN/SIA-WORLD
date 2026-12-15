# 엘리멘탈 나이츠 (games/knights)

This file holds what is specific to this game. The repository-wide rules are in the root `CLAUDE.md`.

The game itself is **not in this repository**. It is the Godot web export of the private `elemental-knights` repository, which has its own Supabase project and battle server; this package is only the page that opens it.

- `release.json` = the release asset (this repository's GitHub release `knights-web-<n>`, file `knights-web.tar.gz`) and its SHA-256. `npm run build` (`scripts/build.mjs`) downloads it, refuses a different hash, and writes `dist/` with hashed names (`assets/knights-<hash>.*`, so `sw.js` caches them once). `KNIGHTS_TAR=<file> npm run build` uses a local file (the hash is still checked).
- New game version: in `elemental-knights` run `bash tools/web-build.sh <godot>`, upload `build/knights-web.tar.gz` as a new release `knights-web-<n+1>`, then change both fields of `release.json` here. Never replace the file of an existing release (the hash would stop matching and every deploy would fail). The release must exist before `release.json` reaches `main`.
- `src/main.js`: `requireLogin()` → keeps the current SIA access token in `window.EK_SIA_TOKEN` (the game reads it once at login and sends it to its own Edge Function `sia-login`, which checks it at this project's `/auth/v1/user` and links the two accounts) → 시작 button → engine. Presence channel `knights-lobby`. `?local=1` (localhost only) skips the login; the game then stops at its own login screen — that is what the E2E smoke test opens.
- The game server only accepts the origin `https://sia-taewan.github.io`. If the site moves, change `SIA_ORIGINS` / `ORIGINS` in `sia-login` and the `Origin` line of the battle server's Caddyfile in `elemental-knights`.
- No ranking tab (`tabs: []`), no 해피코인, no missions: the records live in the other database.
