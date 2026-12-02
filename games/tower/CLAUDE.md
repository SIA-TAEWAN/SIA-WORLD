# 시아의탑 (games/tower)

This file holds what is specific to this game. The repository-wide rules (deploy, SQL conventions, shared/*.js, adding a game) are in the root `CLAUDE.md`.

## Structure

- `games/tower` (5298) — 시아의탑, 1인 탑뷰 도트 액션 RPG (character creation → floors 1~100, wish-orb ending). Combat runs on the device; the server only keeps the progress JSON through `tower_state` / `tower_set_look` / `tower_save` (`104_tower.sql`, latest definitions in `106` / `107`). Floor · room · enemy · orb data in `src/data`.

## Tests

- `tests/bot.test.ts` and `tests/climb*.test.ts` let a bot actually climb floors (1–2 min per file). Locally `npm test` runs them; on GitHub they are skipped unless `SLOW_TESTS` is set (`vite.config.ts` `test.exclude`): `ci.yml` sets it only when the PR changes 시아의탑 itself (`direct` from `scripts/changed-packages.mjs`), and `deploy.yml` the same way for the packages its push changed (all on a manual run). `direct` also includes packages that import a changed one by relative path.
