# 시아레이스 (games/running)

This file holds what is specific to this game. The repository-wide rules (deploy, SQL conventions, shared/*.js, adding a game) are in the root `CLAUDE.md`.

## Notes

- 레이스 is single-player since 2026-11-23 (room play removed): the first screen is 오늘의 도전 (`src/net/solo.ts`, `race_go` → `race_submit` → `race_daily_submit`), me + AI, plus the day's 1st-place ghost replayed from recorded press steps (`src/game/ghost.ts`, `095_race_ghost.sql`, the receiving device re-plays and drops it if off by >10ms). Weekly ranking `096_race_weekly.sql` is filled by a trigger when `race_runs.daily_day` is set. Tiers on the 최고 기록 tab are 1st/2nd/3rd one person each.
