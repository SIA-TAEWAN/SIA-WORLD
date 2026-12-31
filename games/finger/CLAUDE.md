# 시아핑거 (games/finger)

Game-specific notes. Repository-wide rules (deploy, SQL conventions, `shared/*.js`, adding a game) are in the root `CLAUDE.md`. Spec: `PRD.md`. Art and sound: `ASSETS.md`.

시아핑거 is a single-player, turn-based pull-and-release RPG: a party of up to four 십이지 heroes bounces around a 640×960 room and rams 요괴. 60 stages (12 regions × 5), an endless tower, 오늘의 도전, 하루 미션. Phaser 3 for the board, plain HTML for every other screen. The server re-plays the submitted inputs, so the simulation lives in `supabase/functions/_shared/finger/`.

## Folder map

| Path | What |
| --- | --- |
| `supabase/functions/_shared/finger/` | Simulation shared with the server: `sim.ts` (board), `skills.ts`, `heroes.ts`, `enemies.ts`, `stages.ts` (+ generated `stages-gen.ts`), `tower.ts`, `config.ts` (`buildConfig`), `verify.ts`, `missions.ts`, `math.ts`. `src/sim.ts` re-exports it |
| `supabase/functions/finger-finish/` | Edge Function: reads the run snapshot, `verifyRunStats`, calls `finger_finish_verified` |
| `src/ui/app.ts` | All HTML screens, play HUD, result dialogs |
| `src/scenes/GameScene.ts` · `fx.ts` · `art.ts` | Board rendering, effects, code-drawn fallback art |
| `src/game/` | `progress.ts` (out-of-run rules, `LIMITS`), `autopilot.ts`, `human.ts` (calibration players), `hint.ts`, `daily.ts`, `replay.ts` (다시 보기: `ReplayFeed`, `openReplay`) |
| `src/data/` | `growth.ts` (rewards, prices), `balance.ts`, `calibrate.ts`, `stagegen.ts`, `calib.ts` (generated), `sqlrows.ts` |
| `src/net/` | `api.ts` (Supabase + local API, pending results), `local.ts` (dev flags), `world.ts` |
| `src/ui/` | `tips.ts` (first-play help, HUD turn text), `feel.ts` (pitch chain, vibration), `missions.ts` |
| `src/artlist.ts` · `art/` | List of dedicated art and its build pipeline (see `ASSETS.md`) |

## Commands

Run inside `games/finger`. Dev port **5296**.

| Command | What |
| --- | --- |
| `npm run dev` · `npm test` · `npm run build` | as everywhere |
| `npm run calib` | Re-tunes all 60 stages against the 'decent human' player (9 worker processes). Writes `src/data/calib.ts` and `_shared/finger/stages-gen.ts`. `-- --report` only prints the table |
| `npm run gen` | Rewrites `stages-gen.ts` from `calib.ts` |
| `npm run tower [levels]` | Measures how high the autopilot climbs the tower per level |
| `npm run sqlrows` | Prints the SQL rows for rewards and prices |

## Dev URL flags

All need `?local=1`, which works only on the dev server or localhost (`src/net/local.ts`). Local mode skips login and saves to `localStorage` `siafinger:profile:local`.

| Flag | Effect |
| --- | --- |
| `&stage=1-3` | Skip the menus, start that stage with the last party |
| `&auto=1` | Autopilot plays (no hint button) |
| `&all=1` | Everything open, 99,999 엽전; runs are not saved and missions are not counted |
| `&speed=1..8` | Speed multiplier (also turns the hit-stop off) |
| `&cat=0` · `&cat=cond` | 고양이 locked with the buy button · locked with the condition unmet |

There are no `window` debug handles.

## Server

- Flow: `finger_start` (or `finger_daily_start`) snapshots stage, party, levels, upgrades into `finger_runs` → the client sends only `{ runId, inputs, rules }` to `finger-finish` → the function re-plays and calls `finger_finish_verified` (service_role only).
- **`FINGER_RULES`** (`_shared/finger/verify.ts`, now 2): bump when the same inputs would give a different result (simulation, stages, hero or enemy values, a re-calibration). The function answers `old rules` (409) to a client on another number. SQL holds no rules number and no par, so a re-balance needs no migration unless rewards or limits change.
- Latest definitions:

| Object | Migration |
| --- | --- |
| Tables, `_finger_stages` · `_finger_upgrades` · `_finger_levels` · `_finger_heroes` · `_finger_tower_coins`, region / stage open rules, `finger_buy_upgrade` | `067_finger.sql` |
| `_finger_const` | `070_finger_limits.sql` |
| `_finger_unlocked` · `_finger_profile_json` · `finger_level_up` · `_cat_progress_finger` · extra-hero helpers | `076_cat_finger.sql` |
| `finger_profile` | `102_admin_coins.sql` |
| `finger_start` · `finger_daily_start` | `189_require_open.sql` |
| `_finger_daily_level`, `finger_runs.daily` | `086_finger_daily.sql` |
| `finger_finish_verified` (4 args, trailing `p_stats jsonb default null`) | `20261208080105_finger_missions.sql` |
| `finger_stage_ranking` · `finger_tower_ranking` · `finger_stage_bests` | `20261210133708_ranking_no_admin.sql` |

- 해피코인 minimum run time and limits are in the shared `_grant_sia_coin` / `_coin_min_sec` (see `docs/economy.md`). The `_mission_const` 'finger' row comes from a shared migration (latest `20261223080556_hduel.sql`).

## Invariants and gotchas

- **Determinism.** `_shared/finger` is pure TypeScript with no randomness, a fixed 1/60 s step, and table-based trigonometry (`math.ts`). Deno rules: relative imports with `.ts`. No `Math.random`, `Math.sin`, `**`, `Date` or `performance` there — `tests/purity.test.ts` reads the sources and fails on them.
- **Presentation never touches the simulation.** Cut-ins, hit-stop (`GameScene.freeze`), shake, flying coins and the hint path only delay or decorate rendering; the result is already computed. Hit-stop and shake are skipped under `prefers-reduced-motion`; hit-stop also while fast-forwarding and with `&speed`.
- **Values that live in two places.** Rewards, prices, limits, the daily level table and the cat condition are in `src/data` / `src/game` and in SQL. `tests/sql.test.ts` compares them, reading the migrations in its `FILES` list — add any new migration that redefines a finger function there.
- **Rejections.** 4xx from `finger-finish` means the client drops the result; 401, 5xx or a network error keeps it (up to 5 in `siafinger:pending:<user>`) and re-sends later. Inputs are rejected, never normalised.
- **Stage data.** Region 1 layouts are hand-made (`REGION1_LAYOUT` in `stages.ts`); their hp / par come from generated `REGION1_TUNE`. Regions 2~12 are `GENERATED`. Do not edit `stages-gen.ts` or `calib.ts` by hand; `tests/stagegen.test.ts` checks the generated file is current.
- **Memory on iPhone.** Cut-in art, tower floors and boss hit faces are fetched after the board opens and removed when no longer needed (`GameScene.fetchArt`). No new Graphics or textures per frame; at most 48 effect pieces (`MAX_FX`), 14 pooled texts.
- **Start-up.** `main.ts` fetches the profile (a read) during the presence wait; kept results are uploaded only after the capacity check (in `boot`), and an admin's `finger_profile` (it writes test coins) also waits. On tab return the profile is re-asked at most every 30 s.
- **Art names.** Only names listed in `ART_FILES` (`src/artlist.ts`) are requested; `tests/feel.test.ts` checks each has a file and an asset id. Hit-face art must match the size of the original.
- **CSS art URLs.** Builds use `base: './'`; pass full addresses (`artUrl`) into CSS custom properties.
- **Polish pass 2026-12-28 (same list as the Elemental games).** Press reactions on `.bar .back`, `.leader`, `.region`, `.slot`; a 대원 level-up or 강화 the player cannot afford is `.btn.lack` (dimmed, not `disabled`) and a tap toasts '엽전이 N닢 모자라요' without calling the server (`lacksCoins` in `ui/app.ts`).
- **Playwright.** No endless transform animation on a clickable element (the 'can buy' glow on level-up buttons animates `filter`, not `transform`). E2E start path is `#go` → `#start`: a player with 0 stars goes from '모험 떠나기' straight to the 1-1 party screen.
- **오늘의 도전 entry is hidden** by the shared switch (`shared/daily.js` `DAILY_ON`, `shared/theme.css` `.daily-entry`); code and server stay.
- **다시 보기 (replay of the run just finished, viewer only).** `🎬 다시 보기` on every result dialog (stage · tower · daily) replays the finished run from what the device still holds: `run.cfg` + `run.log`, in memory only — nothing is stored or sent, and it is gone once the result dialog is left or the page reloads (a run ended with 그만하기 has no result dialog, so no replay).
  - `src/game/replay.ts` is pure (imports only `../sim`). `openReplay` dry-runs the log in the screen's order and returns a feed factory only when the end fingerprint equals the real run's. `ReplayFeed.next` gives `GameScene.replayStep` the next logged input (it takes the place of `choose` in `autoStep`) and stops at the first turn whose state differs from the dry run; `matches` checks the end. Any mismatch → `이 판은 다시 볼 수 없어요` and back to the result dialog, never a wrong ending.
  - The viewer is the last section of `ui/app.ts` (`offerReplay` / `watchReplay`) and must stay off every result path: its scene hooks are its own (no `onEvents`, an `onEnd` that only opens the `다시 보기 끝` popup, the `goal` / `bust` fanfare filtered out, no result music) and it calls no api / mission / profile / storage code. `tests/replay.test.ts` scans that section and the scene guards (`if (this.replay) return` in `toggleSpecial` · `down` · `up`, `hintState` → `'off'`) — keep the section marker and extend the banned list when a new result path appears.
  - Scenes are swapped, not reused: `swapScene` stops and removes the current scene and adds a new `GameScene('game-N')` in the same Phaser game (call it only outside the game step — button handlers, `setTimeout`). Leaving swaps in a still scene opened on the real finished run (`GameScene.endMark` redraws the end banner) and un-hides the result dialog, which was only hidden (`.overlay.hidden` — `main.ts` treats a hidden result as 'in a run' for the seasonal snow).
  - Replay speed (1× · 2× · 4×) multiplies `DEV_SPEED` in `GameScene.speed`; the sim is fixed-step, so speed never changes the result.

## What must ship together

- Simulation or stage change → bump `FINGER_RULES`; client build and `finger-finish` deploy go out together (both import `_shared/finger`).
- Reward / price / limit change → `src/data` + a new migration + its name in `tests/sql.test.ts` `FILES`.
- A migration that changes the arguments of `finger_finish_verified` → SQL first, then the Edge Function.
- New dedicated art → raw file + id in `art/ids.tsv`, `python art/build.py`, name in `ART_FILES`.
