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
| `src/net/api.ts` | `invoke('wall-action')` or local store; Realtime `listen` / `ping`; local bot |
| `src/net/lobby.ts` | Lobby presence + capacity check (`LOBBY_MAX`; ends as soon as my own presence is in the list, else after 0.9 s) |
| `src/ui/app.ts` | All screens (home · AI sheet · room sheet · waiting room · game · result), polling, effects |
| `src/ui/board.ts` | SVG board (730 × 742 units), walls, pieces, effects, hit testing (`hitOf`), `guideSvg`, `logoSvg` |
| `src/ui/art.ts` · `faces.ts` | Image loading with code-drawn fallback · zodiac faces |
| `tests/` | `rules.test.ts` (rules + AI), `server.test.ts` (rooms, turns, rematch, AI games), `missions.test.ts` |
| `scripts/` | `pg-check.ts` (SQL on PGlite), `card.html` · `card.ts` (lobby card, see `ASSETS.md`) |

## Commands

Run inside `games/wall`.

| Command | What |
| --- | --- |
| `npm run dev` | Vite on port **5313** (strict). Serves the repo root too, so `/index.html` and `/shared/…` work like production |
| `npm test` | vitest (this package has no vitest config file) |
| `npm run build` | `tsc --noEmit && vite build` |
| `npm run pgcheck -- <pg folder>` | Loads every migration into PGlite and checks `wall_check`, grants, optimistic lock, `wall_record` (win/loss, coin, draw, 20 s, easy, 30 a day), ranking view. `<pg folder>` = a folder with `@electric-sql/pglite` ≥ 0.4 installed |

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

- **Records** (`wall_record`, service role, once per game via `recorded`): not recorded when shorter than 20 s, a draw, or AI easy. AI normal / hard count up to 30 a day (`counted`); 1:1 has no daily limit. Win/loss goes to `wall_rankings`. 해피코인 (`_grant_sia_coin('wall', 'pvp:'|'ai:'<id>)`), `_count_play` and daily missions go only to players who stayed to the end: the leaver and the loser by 3 timeouts get only the loss.
- If `wall_record` fails (the Edge Function logs and swallows the error) the game stays `done` with `recorded = false`. `state` / `timeout` / `rematch` on that game and `lobby` (`Store.unrecorded`, my done games of the last day) retry it. `Row.recorded` is read-only; `save` never writes it.
- Rematch: AI = new game at once. 1:1 = both vote → new row, the old row's `next_id` points to it; if linking conflicts, the new row is cancelled (`dropped`) so no orphan 'playing' game remains.
- Missions: `server.ts` passes `recordStats(row)` to `Store.record(id, stats)`; `wall_record` calls `_mission_add('wall')` only for players it pays and returns `missions: { <user>: view }`. Without stats SQL counts games + wins only.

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

## What ships together

- A rules or server change: `_shared/wall/*` + Edge Function `wall-action` deploy (listed in `.github/workflows/deploy.yml`) + the client build. SQL goes first: `wall_record` still accepts a call with only `p_id`.
- A mission table change: `missions.ts` + a new migration that redefines the shared `_mission_const` with the new `wall` row.
- New art: `src/art/*.webp` + `spritecook-assets.json` + `art/spritecook/wall/build.py` (see `ASSETS.md`).
