# 시아의탑 (games/tower)

This file holds what is specific to this game. The repository-wide rules (deploy, SQL conventions, shared/*.js, adding a game) are in the root `CLAUDE.md`.

## Structure

- `games/tower` (5298) — 시아의탑, 1인 탑뷰 도트 액션 RPG (character creation → floors 1~100, wish-orb ending). Combat runs on the device; the server only keeps the progress JSON through `tower_state` / `tower_set_look` / `tower_save` (`104_tower.sql`, latest definitions in `106` / `107`). Floor · room · enemy · orb data in `src/data`.
