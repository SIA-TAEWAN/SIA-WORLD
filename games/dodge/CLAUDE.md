# 시아피구 (games/dodge)

This file holds what is specific to this game. The repository-wide rules (deploy, SQL conventions, shared/*.js, adding a game) are in the root `CLAUDE.md`. The spec is `PRD.md` (deviations below win).

## Structure

- `games/dodge` (5314) — 시아피구, 가로본능 4:4 피구 (내야 3 + 외야 1, 내가 조종하는 1명 + AI 동료). Modes: 리그 (요괴 팀 8개 × 쉬움/보통/어려움), 1:1 대전 (사람 둘, 각자 4명 팀), 연습 (십이지 AI 팀, 기록 없음). Starts closed (`game_open:dodge` false).
- **No server re-play** (owner's casual anti-cheat rule): the sim is float math, 60 ticks/s, seeded `nextRand` (`src/game/rng.ts`) — deterministic on one device, not across engines. SQL only sanity-checks results (`_dodge_stats_ok`: time, hits, catches …) and handles unlocks, coins, ranking.
- `src/game/` (pure, tested in `tests/sim.test.ts`):
  - `data.ts` — 13 players (`CHARS`, stats 힘·빠르기·받기·체력 sum 12, `step` = 필살 걸음 5–7, `stepShot` / `jumpShot` = `ShotEffect`), `YOKAI` (열두길 art ids), `LEAGUE` 8 teams (members = 3 in + 1 out, `TeamTrait`: fastball · regen · passer · revive · catcher · specials · boss), AI skill per level (`AI_LEVEL`, `leagueSkill(level, stage)`), unlock order (`BASE_CHARS` 6 + `UNLOCK_ORDER` by total league wins 1–6, cat after `CAT_NEED` 3 wins + 80 해피코인), court + timing constants (`MATCH_TICKS` 3 min, overtime 90 s first hit wins, `HOLD_LIMIT` 5 s).
  - `sim.ts` — `createMatch(setup)`, `step(m, pads)` → `SimEvent[]`. Rules: 필살슛 = throw exactly on the `step`-th dash step (`specialNow` 'step') or at the jump apex while dashing ('jump'); catching needs the catch button in the window (`catchWindowOf`, specials ÷2.5); a caught special becomes a counter; hit → down + knockback, HP 0 → out (outfielder never out); KO / time (alive count, then HP sum) / overtime; fouls (line), hold limit turnover. `zoneClamp` keeps players in their area (outfield = 3 sides around the other court).
  - `ai.ts` — `aiPad(m, i)`: holder (throw / pass / dash / jump-dash, aims steps for specials), defenders (catch / jump / side-step per flight), fetcher, positioning, outfield path around the back.
  - `setup.ts` — `leagueSetup` · `practiceSetup` · `pvpSetup`.
- `src/ui/` — `app.ts` (DOM screens `#title` · `#league` · `#team` · `#pvp`, popups, settings in `localStorage['siadodge:opt']`, 3 saved teams `siadodge:teams`), `play.ts` (`MatchView`: 60 Hz loop, HUD, banners, pause / surrender, emotes, PvP link), `scene.ts` (Canvas 2D gym, perspective `proj`, players, ball, cut-in band), `input.ts` (keyboard · touch joystick + 5 buttons · gamepad; double-tap / double-flick = run).
- `src/net/` — `world.ts` (shared modules at runtime: auth, sound, ranking, presence, orientation), `api.ts` (the only server contract; `LocalApi` for `?local=1`), `pvp.ts` (`RoomList` on presence `dodge-rooms`, `Room` on `dodge-room:<code>` presence + broadcast), `sync.ts` (snapshots / pad packing), `channel.ts` (Supabase or `BroadcastChannel` in local mode — two tabs can play each other).
- **1:1 대전**: host = earliest joined = left team; host runs the sim and broadcasts a snapshot every 3 ticks; the guest sends its pad (direction + cumulative button presses) and draws mirrored (its own team on the left). Link down > 3 s pauses, 30 s → the one still here wins ('left'); surrender = `{t:'quit'}`. Both devices report (`dodge_pvp_report`); the server settles when both reports agree (rating ±, wins/losses), disagreement → void, a single report is settled later by `_dodge_pvp_sweep`.
- SQL `supabase/migrations/20261208012054_dodge.sql`: `dodge_profiles` (league progress JSON per level, wins, rating), `dodge_runs`, `dodge_pvp`; RPCs `dodge_state` · `dodge_league_start(level, stage, team)` (`_require_open`, team check incl. cat via `_check_character`) · `dodge_league_finish(run, won, stats)` (1 해피코인 per finished match `run:<id>`, unlocks, champion) · `dodge_forfeit` · `dodge_pvp_report` · `dodge_pvp_settle`; view `dodge_ranking` (mode 'league' = 보통+ best progress, 'pvp' = rating); `_cat_progress_dodge`, `_character_games` + dodge, `_weekend_games` + dodge. PGlite check: `npm run pgcheck -- <pg folder>`.
- Art: shared side-view sheets for the 13 players, 열두길 yokai pictures (build time glob in `src/assets.ts`), everything else code-drawn — see `ASSETS.md` (SpriteCook list, REDRAW-QUEUE 20). BGM `playBgm('dodge', 'main' | 'boss')` (boss = league stage 8).

## Commands

- `npm test` (sim + data), `npm run balance -- [n=60] [easy|normal|hard]` (AI vs AI: side bias, per-player win rate, events per match), `npm run pgcheck -- <pg folder>`.
- Dev server port 5314: `?local=1` (+ `&all=1` everything open, `&coins=N`, `&name=` for a second tab in 1:1 대전). Local mode exposes `window.__dodge` (the running `MatchView`).

## Deviations from PRD

- Cat costs 80 해피코인 (repo-wide rule), not 100.
- Uniform colours (PRD 7) are not in this version.
- No server re-play of matches (see above); PvP results are cross-checked by the two devices' reports instead.
