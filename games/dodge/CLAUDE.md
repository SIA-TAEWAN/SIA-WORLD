# 시아피구 (games/dodge)

Repository-wide rules are in the root `CLAUDE.md`. Spec: `PRD.md`. Art: `ASSETS.md`.

Landscape 4-vs-4 dodgeball (3 infield + 1 outfield; the player steers one, AI the rest). One hit = out, no HP. Modes: 리그 (8 yokai teams × 3 levels, best of 3), 1:1 대전 (rooms + quick match, best of 3), 연승전 (single matches until a loss), 연습 (no record). Lobby group 가로본능. Starts closed (`game_open:dodge` false).

## Folder map

- `src/game/` — pure sim, no DOM. `data.ts` (players `CHARS` 13 + `YOKAI` 30, `LEAGUE`, `AI_LEVEL`, `UNIFORMS`, all constants), `sim.ts` (`createMatch`, `step(m, pads)` → `SimEvent[]`), `ai.ts` (`aiPad`), `setup.ts` (per-mode `MatchSetup`, new-player assist), `series.ts` (best of 3), `rng.ts` (`nextRand`).
- `src/ui/` — `app.ts` (DOM screens `#title` · `#league` · `#team` · `#pvp`, popups, every mode's flow), `play.ts` (`MatchView`: 60 Hz loop, HUD, coach line, PvP link), `scene.ts` (Canvas 2D), `input.ts`.
- `src/net/` — `api.ts` (the only server contract; `LocalApi` for local mode), `pvp.ts` (`RoomList`, `Room`, `QuickSearch`, `NET_V`), `sync.ts` (snapshot / pad packing), `channel.ts` (Realtime, or `BroadcastChannel` in local mode), `world.ts` (shared modules).
- `src/assets.ts` (image URLs, sheet layouts), `src/art/*.webp`, `art/build.py` + `spritecook-assets.json` — see `ASSETS.md`.

## Commands (dev port 5314)

| Command | What |
| --- | --- |
| `npm test` | sim + data (vitest) |
| `npm run build` | `tsc --noEmit` + vite build |
| `npm run balance -- [n=60] [easy\|normal\|hard]` | AI vs AI: side bias, per-player win rate |
| `npm run novice -- [n=200] [level=easy] [stage=1]` | league match played by bots `idle` · `novice` · `decent`; env `CATCHK` · `MINT` · `FETCH=0` override the assist |
| `npm run streak -- [n=200]` | 연승전 length with the team driven by `AI_MATE` |
| `npm run pgcheck -- <pg folder>` | runs the migrations in PGlite and checks the dodge functions |

Run `balance` after changing any number in `data.ts`.

## Dev / test flags

- `?local=1` — no login, progress in `localStorage['siadodge:local']`; dev server or localhost only. Exposes `window.__dodge` (the running `MatchView`).
- `&all=1` everything unlocked · `&coins=N` wallet · `&name=X` name of this tab.
- `?room=<code>` opens that 1:1 room (invite link). In local mode two tabs can play each other (rooms and quick match) through `BroadcastChannel`.
- E2E start path: `#practiceBtn` → `#teamGo` (practice defaults to a single match — keep it).
- Device storage keys: `siadodge:opt`, `siadodge:teams`, `siadodge:preset`, `siadodge:coach`, `siadodge:pending:<uid>` (results to re-send).

## Server

No Edge Function and **no server re-play**: the sim is float math, deterministic on one device only. SQL sanity-checks results and owns unlocks, coins and rankings.

Latest definitions (redefine on top of these files):

| Migration | Holds |
| --- | --- |
| `20261208012054_dodge.sql` | tables `dodge_profiles` · `dodge_runs` · `dodge_pvp`; `_dodge_check_team`, `_dodge_unlocked`, `_dodge_base` · `_dodge_extra`, `_dodge_owns_cat`, `_dodge_pvp_sweep`, `dodge_pvp_settle`, `_cat_progress_dodge`, `game_open:dodge` |
| `20261209034102_dodge_pvp_fixes.sql` | `_dodge_pvp_try`, `dodge_pvp_begin`, `dodge_pvp_report` |
| `20261224234105_sec_coin_lock.sql` | `dodge_league_begin` (starting a league match closes my other league matches left open for more than 40 minutes as lost — 30 min max match + time to re-send; the client's `leagueStart` refuses with 'unsent result' while `siadodge:pending` is not empty after the flush), `_coin_min_sec` dodge 60 |
| `20261223112415_dodge_fun.sql` | `_dodge_const`, `_dodge_stats_ok`, `dodge_state`, old `dodge_league_start` wrapper, `dodge_league_finish`, `dodge_forfeit`, view `dodge_ranking`, table `dodge_streaks`, `dodge_streak_start`, `_dodge_streak_level`, `_dodge_uniforms`, `dodge_set_uniform` |
| `20261231174539_dodge_streak_retry.sql` | `dodge_streak_finish` (a won match sent again because the answer was lost gets the already opened next match back) |

`20261208081345_dodge_onehit.sql` is superseded. `_character_games`, `_weekend_games`, `_coin_min_sec`, `_coin_play_ok` are repo-wide — grep for their latest file.

- `_dodge_const`: `stages` 8, `minWinSec` 8, `minSeriesWinSec` 20, `maxHours` 6, `catNeed` 3, `eloK` 32, `leftWaitSec` 120.
- 해피코인 limits (`docs/economy.md`): a lost run needs 60 s of server time, dodge coins are 60 s apart, and a new account gets none until its `_reward_lock` clears.
- 해피코인: 1 per finished match, ref `run:<dodge_runs.id>` (league, 연승전) or `pvp:<room>:<match>`. A best-of-3 is still one match. No other coin kind.
- PvP settle (details in `PRD.md` 9): both devices `dodge_pvp_begin` then `dodge_pvp_report`; a single report settles only for a match both began (`forfeit` at once, others after 120 s by `_dodge_pvp_sweep`). At most 20 waiting matches per player. A match begun while the game is closed is never settled.
- Lock order everywhere: both `dodge_profiles` rows (user_id order) → the `dodge_pvp` row.

## Rules version: `NET_V` (`src/net/pvp.ts`, now 6)

Both PvP devices must run the same `NET_V`; a mismatched pair sees '두 기기의 게임 판이 달라요' and never starts. Bump it whenever pads, snapshots, court, or any sim rule that PvP uses changes. Solo-only changes (`MatchSetup.assist`, drawing) need no bump.

## Invariants and gotchas

- All randomness in `src/game/` goes through the seeded `nextRand`. No `Math.random`, no clock.
- No literal court numbers: every position / distance in `sim.ts` · `ai.ts` · `scene.ts` derives from `COURT` / `COURT_K` (speeds from `SPEED_K` / `WALK_K`). Player bodies and hit boxes do not scale with the court.
- `Pad.act` (the one 던지기/받기 button) is resolved by the sim on the tick it is applied, so a PvP guest's stale snapshot cannot pick the wrong action.
- PvP: host (earliest joined, left team) runs the sim and sends a snapshot every 3 ticks; the guest sends its pad with cumulative press counts and draws mirrored. `pad` / `snap` carry the set number; late ones from the previous set are dropped.
- `pvpSetup` has no assist. The assist (`fetch`, and on league easy stages 1–2 `catchK` 2 · `minT` 48) is for solo modes only.
- Team hold clock (`Ball.teamT`, 15 s) resets only on a throw or a change of possession, never on a pass.
- Substitution happens once per team (`Match.sub`); a player walking in (`enter` > 0) is not hittable and takes no input.
- AI `eta` must use `inHitBox` / `hitRadius` along the flight path, or it stops catching grow / cannon / orbit shots.
- Special trails are looked up by special **name**. Renaming a special or reordering `YOKAI` needs `YFX` in `art/build.py` too (a vitest case fails otherwise). The 13 players' 26 specials use 25 distinct flight shapes (the test requires ≥ 24).
- Mirrored constants — change both sides together: `UNIFORMS` ↔ `_dodge_uniform_ids` / `_dodge_uniforms`; `streakLevel` ↔ `_dodge_streak_level`; `BASE_CHARS` · `UNLOCK_ORDER` ↔ `_dodge_base` · `_dodge_extra`; `CAT_NEED` ↔ `catNeed`.
- Cat lock / buy button reads `unlocked` / `ownedCat` from `dodge_state`, not `loadOwnedCharacters`. Buying goes through `buyCharacter('dodge', 'cat')` (80 해피코인, repo rule).
- Results pop up at once and are filled when the server answers; '다음 팀' / '👑 리그 우승' need `res.recorded` / `res.champion`. 연승전 has no pending queue (the server picks the next opponent): an unsent result ends the streak; the three retries of one result are safe (the server hands back the open next match).
- Loading / drawing (keep it this way): every RPC is cut at 12 s (`RPC_TIMEOUT_MS` in `api.ts`) and then follows the network-failure path (kept, re-sent, notice). A paused solo match draws one frame and stops its `requestAnimationFrame`; resume, resize and tab return restart it through `MatchView.kick()` (PvP never pauses). The yokai trail sheet `shotfx2` is loaded by `preloadTeams` only for a match with yokai (the common 도깨비불 frame shows until it arrives). The league result popup is filled from the finish reply (`res`) alone; `refresh()` (`dodge_state`) runs afterwards and repaints the league screen if it is showing. Start-up (`main.ts`): the server and sound modules load during the presence wait, and `state()` is pre-fetched there only when `pendingCount()` is 0 — with an unsent result `state()` sends it first, so it waits for the capacity check.
- During a match `MatchView` pushes a history entry so back opens the pause / 항복 popup.
- Scene effects run on a 60/s scene clock (`Scene.clock`), not per frame, and stop while paused. The hit juice (`hold` · `punch` · `flashA` in `scene.ts`) is render-only and off under `prefers-reduced-motion`. `Match.freeze` / `Match.slow` (cut-in, just catch) are sim state.
- Every picture has a code-drawn fallback; a missing image must never stop a match.
- Polish pass 2026-12-28 (same list as the Elemental games): every tappable thing besides `.btn` (back pill, icon button, team card, league team, player tile, slot, room row, uniform, segment, emote) has a press reaction in `style.css` (`:active` only); `#teamGo` reads '경기 여는 중…' while the league / 연승전 start RPC is pending; 설정 has [📖 조작 안내], which clears `siadodge:coach` so the first-play coach lines return in the next solo match.
- Playwright: no endless transform animation on a clickable element. Entry and result animations play once.
- BGM: `playBgm('dodge', 'main' | 'boss')` (boss = league stage 8 and overtime).

## Ship together

- A rule the server checks (stats limits, unlock lists, uniforms, streak levels) → SQL migration + `data.ts` + `LocalApi` in `api.ts` together.
- New art → `src/art/*.webp` + `spritecook-assets.json` + `art/build.py`.
