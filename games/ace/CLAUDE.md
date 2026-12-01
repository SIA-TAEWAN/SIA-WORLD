# 시아에이스 (games/ace)

This file holds what is specific to this game. The repository-wide rules (deploy, SQL conventions, shared/*.js, adding a game) are in the root `CLAUDE.md`.

## Structure

- `games/ace` (5301) — 시아에이스, 1인 세로 슈팅 (기체 13 · 아케이드 12스테이지 + 이어하기 1회 · 스테이지 연습 · 보스 러시 · 끝없는 모드 · 난이도 보통·어려움 — 쉬움은 12-01 에 없앰, `140_ace_no_easy.sql` 이 서버에서도 막는다). Pure fixed-step simulation `src/game/sim.ts` (pools: 400 enemy bullets, circle collisions), named bullet patterns `src/game/patterns.ts`, ships `src/data/ships.ts` (per-ship `dmg` from `npm run balance`), bosses `src/data/bosses.ts` (SpriteCook boss art + turret positions in `art/boss-parts.json`, or a code hull + an existing yokai `rider`), stage JSON `src/data/stages/`. Rendering packs every sprite into one runtime atlas (`src/scenes/art.ts`). The server only records (`121_ace.sql`: `ace_state` / `ace_start` (ship & mode unlocks) / `ace_clear` (each arcade stage → ship unlock) / `ace_finish` (time ≤ real time, per-stage minimum, score/kill caps from `_ace_const` = `LIMITS` in `src/net/api.ts`, checked by `tests/sql.test.ts`; latest `ace_finish` in `124_review_1127d_sql.sql`, latest `_ace_const` in `133_review_1130c.sql`), `ace_ranking` per mode); 시아코인 per arcade/rush/endless run; 고양이호 via `buy_character('ace','cat')` after stage 5. Practice mode never calls the server.

## Commands

Run inside `games/ace` (`npm run dev` · `npm test` · `npm run build` as everywhere).

- `games/ace`: `npm run stages -- gen [n,n] | check | show <n>` generates stages 2–12 from the themes in `scripts/stages.ts` (stage 1 is hand-made; `tests/m3.test.ts` checks the JSON equals the generator output, so edit the theme and regenerate rather than the JSON), `npm run balance [-- mid]` prints the seconds each ship needs to kill each boss (must stay under the 90 s boss limit). `python art/build.py` slices the SpriteCook sheets in `art/spritecook/` into `public/art/`, `python art/make_card.py` draws the lobby card. Dev: `?local=1` (+ `&all=1`, `&stage=`, `&at=`, `&power=`, `&fps=1`, `&stress=1`).
