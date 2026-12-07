# 시아에이스 (games/ace)

This file holds what is specific to this game. The repository-wide rules (deploy, SQL conventions, shared/*.js, adding a game) are in the root `CLAUDE.md`.

## Structure

- `games/ace` (5301) — 시아에이스, 1인 세로 슈팅 (기체 13 · 아케이드 12스테이지 + 이어하기 1회 · 스테이지 연습 · 보스 러시 · 끝없는 모드 · 난이도 보통·어려움 — 쉬움은 12-01 에 없앰, `140_ace_no_easy.sql` 이 서버에서도 막는다).
- **Rules live once in `supabase/functions/_shared/ace/`** (shared with the `ace-finish` Edge Function): fixed-step simulation `sim.ts` (pools: 400 enemy bullets, circle collisions, `snapshot()` / `Sim.restore()` for chunk state), named bullet patterns `patterns.ts`, ship stats `ships.ts` (per-ship `dmg` from `npm run balance`), bosses `bosses.ts` (turret positions `boss-parts.ts`, also read by `art/build.py` for the preview), stages `stages/stage<n>.ts` + `stages/index.ts`, deterministic trig `dmath.ts`, and `replay.ts` (input log format, `RunReplay`, `simOptions`, `ACE_RULES`, `SERVER`). The files under `src/game/` · `src/data/` re-export them; `src/data/ships.ts` only adds the fallback paint colours.
- Determinism: the server re-plays the device's inputs, so the sim must give bit-identical results on V8 (Chrome, Deno) and JavaScriptCore (Safari). Use only `dmath.ts` (`sin` · `cos` · `atan2` · `hypot`), never `Math.sin/cos/atan2/hypot/pow` or `**`; randomness only through `Sim.rand()` (state `rngS`); no time, no `Math.random` in rules. Drag input is rounded to integer px (−127..127) by `StageScene.input_` before it reaches the sim. When the same inputs would give a different result (any rule, stage, ship, boss number change), bump `ACE_RULES` in `replay.ts` **and** `_ace_rules()` in a new migration together.
- Server (`121_ace.sql` storage/ranking, `180_ace_verify.sql` verification): `ace_state`, `ace_start` (unlock checks, picks the seed → `{ run, seed, rules }`), Edge Function `ace-finish` { rules, runId, seq, log, final } → re-plays the chunk from the saved `ace_runs.state` with `RunReplay` → `ace_finish_verified` (service_role only: stage clears → ship unlocks, on `final` the record per mode, 해피코인 once per run if ≥ 15 s, nothing if quit while fighting). Device sends a chunk at each arcade stage clear, every `SERVER.cutTicks` (4 min) and at the end (`src/net/chunks.ts` `ChunkSender`, in order, retries; the result popup shows '기록 확인 중…'). The old trusting `ace_clear` / `ace_finish` are dropped. Input logs are kept 14 days in `ace_run_logs`. `_ace_const` (`LIMITS` in `src/net/api.ts`) now only supplies `catNeed`; `_ace_verify_const` = `VERIFY` (checked by `tests/sql.test.ts`). 고양이호 via `buy_character('ace','cat')` after stage 5. Practice mode never calls the server (dev `&at=` / `&power=` / stress only work there).
- Rendering packs every sprite into one runtime atlas (`src/scenes/art.ts`).

## Commands

Run inside `games/ace` (`npm run dev` · `npm test` · `npm run build` as everywhere).

- `npm run stages -- gen [n,n] | check | show <n>` generates stages 2–12 from the themes in `scripts/stages.ts` into `supabase/functions/_shared/ace/stages/` (stage 1 is hand-made; `tests/m3.test.ts` checks the files equal the generator output, so edit the theme and regenerate rather than the file — and bump `ACE_RULES`).
- `npm run balance [-- mid]` prints the seconds each ship needs to kill each boss (must stay under the 90 s boss limit).
- `npm run pgcheck -- <pg folder>` applies all migrations in PGlite (`npm i @electric-sql/pglite@0.4` in some folder) and runs start → re-play chunks → `ace_finish_verified` (unlock, record, coin, ranking, rejections, permissions).
- `tests/replay.test.ts`: re-play equals live play (bot `tests/bot.ts` plays with look-ahead), tampered logs differ / are rejected, and prints re-play time (≈10–20 µs per step → one 28,800-step chunk ≈ 0.3–0.6 s).
- `python art/build.py` slices the SpriteCook sheets in `art/spritecook/` into `public/art/`, `python art/make_card.py` draws the lobby card. Dev: `?local=1` (+ `&all=1`, `&stage=`, `&at=`, `&power=`, `&fps=1`, `&stress=1`); local mode re-plays chunks with the same `replay.ts` (`createLocalApi`).
