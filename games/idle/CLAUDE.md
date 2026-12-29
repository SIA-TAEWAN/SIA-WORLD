# 엘리멘탈 나이츠 키우기 (games/idle)

The source of this game is **not in this repository**. It lives in the private repository `SIA-TAEWAN/elemental-idle`, together with its Edge Function `idle-action` and the rules `_shared/idle/`. This package only downloads the finished build at deploy time.

| Path | What |
| --- | --- |
| `release.json` | `url` of the finished build and its `sha256`: a release asset, or (the first version) a file of the `builds` branch pinned by commit |
| `../../scripts/fetch-build.mjs` | `npm run build`: downloads it, checks the hash, writes `dist/` |

- New version: build and release from `elemental-idle` (`node tools/release.mjs` there), then put the printed `release.json` here in a PR. Never replace the file of an existing release: every deploy would fail.
- Do not copy source, PRD or scenario files back into this public repository.
- Still here: the lobby row (`shared/games.js`), ranking tab, `shared/audio/bgm/idle/`, the lobby card picture, the E2E entry (`e2e/tests/games.ts`) and all SQL (`supabase/migrations/`).
- `idle-action` is deployed from the private repository, not by `deploy.yml`. When SQL and the function depend on each other, ship the SQL here first, then the function, then the new build.
