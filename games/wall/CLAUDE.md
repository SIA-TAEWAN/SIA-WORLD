# 시아벽바둑 (games/wall)

A 2-player territory board game on a 7×7 board: move a piece 1–2 cells, then build a wall; the game ends when walls separate the two players' pieces and the bigger closed area wins. Modes: 1:1 rooms (invite link) and AI (easy · normal · hard). Every move is checked and every AI move is played by the server. DOM + SVG, no canvas, portrait.

Repository-wide rules (deploy, SQL conventions, `shared/*.js`, adding a game) are in the root `CLAUDE.md`. Spec: `PRD.md`. Art: `ASSETS.md`. Board model, AI numbers and client behaviour: `NOTES.md` — read it before changing `rules.ts`, `ai.ts`, the move / animation flow in `app.ts`, or polling.

## Folder map

| Path | What |
| --- | --- |
| `supabase/functions/_shared/wall/rules.ts` | Board, `play` (one turn), `territory`, `autoMove` (timeout), `replay`. `WALL_RULES`, `TURN_MS`, `MAX_TIMEOUTS` |
| `…/_shared/wall/ai.ts` | `decideMove` → `{move, think, slip?}`, `STYLE` (per-level numbers), `aiRng(state)`, `WALL_AI` |
| `…/_shared/wall/server.ts` | `act(store, user, action, args)` — every action; `Store` interface; `memoryStore` (local mode + tests); time constants |
| `…/_shared/wall/missions.ts` | Daily mission table `MISSIONS`, `gameStats`, `recordStats` |
| `supabase/functions/wall-action/index.ts` | Edge Function: JWT → `wall_check` → `act` over table `wall_games` (service role) |
| `src/main.ts` | Login, lobby capacity (`LOBBY_MAX` 100), art preload, `startApp` |
| `src/net/api.ts` | `invoke('wall-action')` or local store; Realtime `listen` / `ping`; local bot; `replays()` · `replay(id)` (read-only SQL RPCs, see 'Replay') |
| `src/net/lobby.ts` | Lobby presence + capacity check (`LOBBY_MAX`; ends as soon as my own presence is in the list, else after 0.9 s) |
| `src/replay.ts` | Replay core, pure (imports only `rules.ts`): `buildReplay` (re-play `state.log`, refuse on any mismatch), the control reducer (`control`, `SPEEDS`, `stepDelay`), texts (`endText`, `whenText`), server-answer cleaning (`cleanLists`, `cleanGame`, `sourceOf`) |
| `src/ui/app.ts` | All screens (home · AI sheet · room sheet · waiting room · game · result · replay list sheet), polling, effects |
| `src/ui/replay.ts` | Replay viewer `mountReplay(root, src, hooks)`. Imports only rules, `../replay`, `./board`, `./faces` — never the api or `app.ts` |
| `src/ui/board.ts` | SVG board (730 × 742 units), walls, pieces, effects, hit testing (`hitOf`), `guideSvg`, `logoSvg` |
| `src/ui/art.ts` · `faces.ts` | Image loading with code-drawn fallback · zodiac faces |
| `tests/` | `rules.test.ts` (rules + AI), `server.test.ts` (rooms, turns, rematch, AI games), `missions.test.ts`, `replay.test.ts` (rebuild = real game at every ply, refusals, viewer controls, import-graph / word scans that keep the viewer off every record path) |
| `scripts/` | `pg-check.ts` (SQL on PGlite), `card.html` · `card.ts` (lobby card, see `ASSETS.md`). The replay SQL check is at the repository root: `scripts/pg-wall-replay.ts` |

## Commands

Run inside `games/wall`.

| Command | What |
| --- | --- |
| `npm run dev` | Vite on port **5313** (strict). Serves the repo root too, so `/index.html` and `/shared/…` work like production |
| `npm test` | vitest (this package has no vitest config file) |
| `npm run build` | `tsc --noEmit && vite build` |
| `npm run pgcheck -- <pg folder>` | Loads every migration into PGlite and checks `wall_check`, grants, optimistic lock, `wall_record` (win/loss, coin, draw, 20 s, easy, 30 a day), ranking view. `<pg folder>` = a folder with `@electric-sql/pglite` ≥ 0.4 installed |
| `node --experimental-strip-types ../../scripts/pg-wall-replay.ts <pg folder>` | PGlite check of the replay RPCs as they are after every migration: grants, anon / other people's games refused, list contents and limits, top-10 changes, admins, and that reads change nothing. Run it after any migration that touches these functions (the vitest scan in `replay.test.ts` reads only the file `*_wall_replay.sql`) |

## URL flags and debug handles

| Flag | Effect |
| --- | --- |
| `?local=1` | No login, no server: the same `server.ts` runs on the device with `memoryStore`. Only on dev builds or `localhost` / `127.0.0.1` |
| `&name=<이름>` | Local user name (max 8 chars, default 시아) |
| `&bot=1` | Local bot opponent (`botStep`): joins my room after 1 s, plays easy moves, accepts a rematch |
| `&lag=<ms>` | Simulated server latency in local mode (default 60, max 5000) |
| `?room=<id>` | Invite link: join that room at once |
| `window.__wall` | Local mode only: `{ state, me }` of the game on screen, for dev scripts (Playwright plays a whole game with it) |

localStorage keys: `siawall:level`, `siawall:coached`, `siawall:local-missions`.
E2E start path (`e2e/tests/games.ts`): `#ai → #start → #coachGo → svg.board`.

## Server

- **Edge Function `wall-action`** (`{ action, args }`, user JWT). Actions: `lobby` · `create` · `join` · `opts` · `start` · `ai` · `state` · `timeout` · `move` (`ply` must match) · `leave` · `rematch`.
- `wall_check(user)` (open check; admins pass when closed) runs only for actions that start something. `state` · `move` · `timeout` · `leave` skip it (`IN_GAME`), so a game in progress can finish after the game is closed.
- `save` updates only when `version` matches; `server.ts` retries up to 5 times. Verified tokens are cached 60 s and nicknames 5 min per instance.
- The client never reads `wall_games` directly.
- Starting or joining a game closes my other open games (a playing one is resigned and gets `x:<me>` in `rematch`, like `leave`).

Time constants (`TURN_MS` 20 s, `GRACE_MS`, `ROOM_STALE_MS`, `INVITE_STALE_MS`, `REMATCH_MS`, `RECORD_RETRY_MS`, `PER_DAY` 30): table in `NOTES.md`.

Latest SQL definitions:

| Object | Migration |
| --- | --- |
| Tables `wall_games` · `wall_rankings`, `wall_check`, `_wall_add`, `wall_ai_today`, `game_open:wall` (false) | `20261205143037_wall.sql` |
| View `wall_ranking` | `20261210133708_ranking_no_admin.sql` |
| `wall_record(p_id, p_stats)`, `_wall_mission_stats` | `20261208070356_wall_missions.sql` |
| `_mission_const('wall')` row (shared function) | `20261223080556_hduel.sql` (latest `_mission_const` today; grep before editing) |
| `wall_replay_list()`, `wall_replay_get(p_id)`, `_wall_replay_top()`, `_wall_replay_min_plies()`, index `wall_games_pvp_done_idx` | `20261225053102_wall_replay.sql` |

- **Records** (`wall_record`, service role, once per game via `recorded`): not recorded when shorter than 20 s, a draw, or AI easy. AI normal / hard count up to 30 a day (`counted`); 1:1 has no daily limit. Win/loss goes to `wall_rankings`. 해피코인 (`_grant_sia_coin('wall', 'pvp:'|'ai:'<id>)`), `_count_play` and daily missions go only to players who stayed to the end: the leaver and the loser by 3 timeouts get only the loss.
- If `wall_record` fails (the Edge Function logs and swallows the error) the game stays `done` with `recorded = false`. `state` / `timeout` / `rematch` on that game and `lobby` (`Store.unrecorded`, my done games of the last day) retry it. `Row.recorded` is read-only; `save` never writes it.
- Rematch: AI = new game at once. 1:1 = both vote → new row, the old row's `next_id` points to it; if linking conflicts, the new row is cancelled (`dropped`) so no orphan 'playing' game remains.
- Missions: `server.ts` passes `recordStats(row)` to `Store.record(id, stats)`; `wall_record` calls `_mission_add('wall')` only for players it pays and returns `missions: { <user>: view }`. Without stats SQL counts games + wins only.

### Replay (다시 보기)

A finished game is watched again on the device, rebuilt from `state.log` with `rules.ts`. It is a viewer only: nothing here records, pays or writes.

- Entry points: the result popup (`#rpl`, plays `g.state` already in memory — no server call) and the home button `#replays` → sheet `🎬 지난 판 다시 보기` with the tabs `내 대국` / `고수 대국`.
- **Two read-only SQL RPCs, called from the browser with the user's JWT** (`supabase.rpc`, not through `wall-action`). Both are `stable` (Postgres refuses a write inside a `stable` function), `security definer`, granted to `authenticated` only, and raise `need login` without a user.
  - `wall_replay_list()` → `{ mine, top }`, summaries only (never a state). `mine` = my last 10 `done` games: `id, at, kind, level, opp, seat, winner, plies, rules`. `top` = `_wall_replay_top()`: `id, at, names[host, guest], winner, plies, rules`.
  - `wall_replay_get(p_id)` → `{ id, kind, level, me (0 · 1, or -1 for a spectator), names, state }` for my own `done` game, or for a game that is in `_wall_replay_top()` **at that moment**. Everything else (unknown id, not finished, someone else's game) raises the same `no game`.
  - `_wall_replay_top()` = the last 10 finished 1:1 games (guest still there, a result, at least `_wall_replay_min_plies()` = 6 plies) in which a player has `place <= 10` in `wall_ranking` now. Admins are not in `wall_ranking`, so an admin alone never puts a game there. Both helpers are closed to clients.
- The `state` action is deliberately **not** used for this: it can retry `wall_record` (records and 해피코인). A viewer path must stay on the two RPCs above.
- No user id leaves the server; the lists carry nicknames, result and counts only.
- Local mode (`?local=1`): `createLocalApi` answers both from `memoryStore` (`mine` = my finished games; `top` = my finished 1:1 games of at least `REPLAY_TOP_MIN_PLIES` plies, a stand-in for the ranking rule).
- `REPLAY_TOP_MIN_PLIES` (`src/replay.ts`) and `_wall_replay_min_plies()` (SQL) are the same number; `scripts/pg-wall-replay.ts` compares them.

## Invariants and gotchas

- **Rules live once** in `_shared/wall/`; the browser (local mode, optimistic move, replaying `state.log`) and the Edge Function import the same files.
- **Bump `WALL_RULES`** (now 2, stored in each new state) when the same moves would give a different result. AI changes do **not** need it: AI moves are stored in `state.log` and `replay` only re-plays logged moves, so games in progress continue with the new AI. `WALL_AI` (2) is the AI's own version label.
- **Determinism**: `aiRng(state)` = seed + ply, so the server and local mode play the same AI moves. No `Math.random` / `Date.now` in `rules.ts` / `ai.ts`.
- **AI think time is added to my deadline** (`runAi` returns the summed think ms), so the 20 s clock is not eaten while the client shows the AI thinking.
- `paint` rebuilds the board only when its effect-free picture (`paintedSig`) changed, and passes `animate` only when the ply changed. Otherwise a server answer arriving after an optimistic move, or picking a piece, would replay or cut the effects.
- Same-name Realtime channel reuse (room → game) must wait for the previous `removeChannel` (`api.listen`).
- The first AI game shows `coachSheet` before the game is created, so the 20 s clock does not run while reading. The sheet stays open (button disabled) until the game exists — closing it early let a second tap create two games.
- Colours come only from `shared/theme.css`. `prefers-reduced-motion` (`calm()`) turns decorative motion off.
- Playwright: no endless transform animation on a clickable element. The board shake (`thud`) is a one-shot class on `.board-wrap`, removed after 620 ms; the endless win rays (`.rays`) have `pointer-events: none`. Effects are presentation only; they never change state.
- Board size (cell 90, margin 50 → 730 × 730 + 12 bottom) is repeated in `style.css` (`.board-wrap` ratio 730 / 742 and the `100cqh` width formula) — change them together.
- **The replay viewer reaches no record path, by construction.** `src/ui/replay.ts` imports only rules, `../replay`, `./board` and `./faces`: it cannot send a move, end a game, open the result popup, ask for a rematch, poll, listen, watch missions or write `localStorage`. `showReplay` (`app.ts`) mounts it through `setScreen`, whose cleanup stops the game screen's poller, ticker and Realtime listener first and sets that screen's `closed` flag (`pollNow` returns at once when it is set — a poll slower than the 2 s interval queues a follow-up read, and without the flag that read went out after the screen was left). The screen is `.screen.replay`, never `.screen.game`, so a late answer of the old screen is dropped too. `tests/replay.test.ts` pins all of this (import graph, banned words, the replay section of `app.ts`, the SQL file): when it fails, move the new code out of the viewer rather than loosening the test.
- **Faithful or nothing**: `buildReplay` refuses a state whose `rules` is not `WALL_RULES`, re-plays `state.log` with `rules.ts` and requires the rebuilt end state to equal the stored state in every field (`same`, key order ignored). Anything else shows `이 판은 다시 볼 수 없어요`; list rows of another rules version show `이전 버전` (disabled).
  - So a new `State` field, or a change in what `play` writes, without a `WALL_RULES` bump makes every older game refuse instead of showing a wrong replay. Bump the version, as the rule above already says.
  - Marks the server adds to a log entry after `play` (`t` think time, `x` slip) are copied through by name in `buildReplay`; add a new one there or AI games stop replaying.
  - How the game ended is read from the result, not from the last move. A resignation is not in the log at all: for `reason: 'leave'` the rebuilt last position gets the same `resign` before the comparison, and the viewer shows the position as it was when the player left. The game-ending third timeout is a log entry without a board move (`moveAt` → `null`): the last frame repeats the position.
- Leaving the replay of the game just finished re-enters `showGame(g, record, true)`: `quiet` skips the win / lose sound, the confetti and the `siawall:level` write, so they happen once per game. The popup's replay button is disabled while my rematch request is pending (a new game could start and my clock would run behind the viewer).
- `--rp-rest` (`style.css`) is the height of everything on the replay screen except the board (three values: default, `@container (min-height: 780px)`, `@media (max-height: 700px)`). Change it together with any padding, gap or font size there. The label `다시 보기 — 기록되지 않아요` must stay fully readable: it shrinks and may wrap, it is never ellipsized.

## What ships together

- A rules or server change: `_shared/wall/*` + Edge Function `wall-action` deploy (listed in `.github/workflows/deploy.yml`) + the client build. SQL goes first: `wall_record` still accepts a call with only `p_id`.
- A mission table change: `missions.ts` + a new migration that redefines the shared `_mission_const` with the new `wall` row.
- Replay: the migration that defines `wall_replay_list` / `wall_replay_get` + the client build. No Edge Function change and no rules change. Until the SQL is there the list sheet only says `불러오지 못했어요`; the result popup's replay needs no server.
- New art: `src/art/*.webp` + `spritecook-assets.json` + `art/spritecook/wall/build.py` (see `ASSETS.md`).
