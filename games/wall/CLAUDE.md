# 시아벽바둑 (games/wall)

A 2-player territory board game on a 7×7 board: move a piece 1–2 cells, then build a wall; the game ends when walls separate the two players' pieces and the bigger closed area wins. Modes: 1:1 rooms (invite link), quick match (빠른 대전: the server pairs two players of similar rating; the only games that move the rating) and AI (easy · normal · hard). Every move is checked and every AI move is played by the server. DOM + SVG, no canvas, portrait.

Repository-wide rules (deploy, SQL conventions, `shared/*.js`, adding a game) are in the root `CLAUDE.md`. Spec: `PRD.md`. Art: `ASSETS.md`. Board model, AI numbers and client behaviour: `NOTES.md` — read it before changing `rules.ts`, `ai.ts`, the move / animation flow in `app.ts`, or polling.

## Folder map

| Path | What |
| --- | --- |
| `supabase/functions/_shared/wall/rules.ts` | Board, `play` (one turn), `territory`, `autoMove` (timeout), `replay`. `WALL_RULES`, `TURN_MS`, `MAX_TIMEOUTS` |
| `…/_shared/wall/ai.ts` | `decideMove` → `{move, think, slip?}`, `STYLE` (per-level numbers), `aiRng(state)`, `WALL_AI` |
| `…/_shared/wall/server.ts` | `act(store, user, action, args)` — every action, including the quick-match pairing (`quick`); `Store` interface; `memoryStore` (local mode + tests, imitates the rating); time constants |
| `supabase/functions/_shared/rating.ts` | Quick-match rating shared by games (wall today; war · tank are meant to use it too): start 1000, K 32, tier table, `ratingGain`, pairing window (`pairFits`). Display, pairing and local mode only — SQL `_rating_*` decides the real numbers |
| `…/_shared/wall/missions.ts` | Daily mission table `MISSIONS`, `gameStats`, `recordStats` |
| `supabase/functions/wall-action/index.ts` | Edge Function: JWT → `wall_check` → `act` over table `wall_games` (service role) |
| `src/main.ts` | Login, lobby capacity (`LOBBY_MAX` 100), art preload, `startApp` |
| `src/net/api.ts` | `invoke('wall-action')` or local store; Realtime `listen` / `ping`; local bot; `replays()` · `replay(id)` (read-only SQL RPCs, see 'Replay') |
| `src/net/lobby.ts` | Lobby presence + capacity check (`LOBBY_MAX`; ends as soon as my own presence is in the list, else after 0.9 s) |
| `src/replay.ts` | Replay core, pure (imports only `rules.ts`): `buildReplay` (re-play `state.log`, refuse on any mismatch), the control reducer (`control`, `SPEEDS`, `stepDelay`), texts (`endText`, `whenText`), server-answer cleaning (`cleanLists`, `cleanGame`, `sourceOf`) |
| `src/ui/app.ts` | All screens (home · AI sheet · room sheet · waiting room · quick-match search `showQuick` · game · result · replay list sheet), polling, effects |
| `src/ui/replay.ts` | Replay viewer `mountReplay(root, src, hooks)`. Imports only rules, `../replay`, `./board`, `./faces` — never the api or `app.ts` |
| `src/ui/board.ts` | SVG board (730 × 742 units), walls, pieces, effects, hit testing (`hitOf`), `guideSvg`, `logoSvg` |
| `src/ui/art.ts` · `faces.ts` | Image loading with code-drawn fallback · zodiac faces |
| `tests/` | `rules.test.ts` (rules + AI), `server.test.ts` (rooms, turns, rematch, AI games, quick-match pairing and rating), `missions.test.ts`, `replay.test.ts` (rebuild = real game at every ply, refusals, viewer controls, import-graph / word scans that keep the viewer off every record path) |
| `scripts/` | `pg-check.ts` (SQL on PGlite), `card.html` · `card.ts` (lobby card, see `ASSETS.md`). The replay SQL check is at the repository root: `scripts/pg-wall-replay.ts` |

## Commands

Run inside `games/wall`.

| Command | What |
| --- | --- |
| `npm run dev` | Vite on port **5313** (strict). Serves the repo root too, so `/index.html` and `/shared/…` work like production |
| `npm test` | vitest (this package has no vitest config file) |
| `npm run build` | `tsc --noEmit && vite build` |
| `npm run pgcheck -- <pg folder>` | Loads every migration into PGlite and checks `wall_check`, grants, optimistic lock, `wall_record` (win/loss, coin, draw, 20 s — the boundary equals `SHORT_MS` in `server.ts` —, easy, 30 a day), ranking view, and the quick-match rating: `_rating_const` · `_rating_gain` · `_rating_tier` equal `rating.ts`, rated only for quick games, the 10-a-day pair cap, floor at 0, `wall_rating_ranking` (admins left out). `<pg folder>` = a folder with `@electric-sql/pglite` ≥ 0.4 installed |
| `node --experimental-strip-types ../../scripts/pg-wall-replay.ts <pg folder>` | PGlite check of the replay RPCs as they are after every migration: grants, anon / other people's games refused, list contents and limits, top-10 changes, admins, and that reads change nothing. Run it after any migration that touches these functions (the vitest scan in `replay.test.ts` reads only the file `*_wall_replay.sql`) |

## URL flags and debug handles

| Flag | Effect |
| --- | --- |
| `?local=1` | No login, no server: the same `server.ts` runs on the device with `memoryStore`. Only on dev builds or `localhost` / `127.0.0.1` |
| `&name=<이름>` | Local user name (max 8 chars, default 시아) |
| `&bot=1` | Local bot opponent (`botStep`): joins my room — or my quick-match search — after 1 s, plays easy moves, accepts a rematch. It takes one step each time my screen calls the server, so it does nothing while my screen is not polling (my own turn, a resting search). In a quick match it can end up as the host (I entered its row); it plays either seat |
| `&botquit=<ms>` | With `bot=1`: the bot leaves the game `<ms>` after it started (a quick win for dev scripts; the E2E uses 1500) |
| `&short=1` | Local mode applies the 20-second rule like the server (`memoryStore(…, shortRule)`): a game that ends within `SHORT_MS` of its start is not recorded or rated. Off by default, so dev scripts and the E2E get a recorded result without waiting 20 s per game |
| `&lag=<ms>` | Simulated server latency in local mode (default 60, max 5000) |
| `?room=<id>` | Invite link: join that room at once |
| `window.__wall` | Local mode only: `{ state, me }` of the game on screen, for dev scripts (Playwright plays a whole game with it) |
| `window.__wallRows()` | Local mode only: the rows of the local store (`id, host, guest, status, quick, touched, started`) — lets the E2E check what a screen action left on the 'server' (a search row closed, resting, alive again) |

localStorage keys: `siawall:level`, `siawall:coached`, `siawall:local-missions`.
E2E start path (`e2e/tests/games.ts`): `#ai → #start → #coachGo → svg.board`. Quick match has its own specs: `e2e/tests/wall-quick.spec.ts` (search → game → result with the rating line → search again; leaving costs rating; a hidden tab rests the search — my row goes dead, nothing starts, the same row goes on when I come back; the counter continues after a short rest and restarts after a minute (Playwright's fake clock); with `&short=1` the leave dialog and the result of a game shorter than 20 s) and `e2e/tests/lobby-wall-rating.spec.ts` (the lobby ranking dialog's 승수 / ⚡ 실력 점수 switch, Supabase answered by the test).

## Server

- **Edge Function `wall-action`** (`{ action, args }`, user JWT). Actions: `lobby` · `create` · `join` · `opts` · `start` · `ai` · `quick` · `state` · `timeout` · `move` (`ply` must match) · `leave` · `rematch`.
- `wall_check(user)` (open check; admins pass when closed) runs only for actions that start something. `state` · `move` · `timeout` · `leave` skip it (`IN_GAME`), so a game in progress can finish after the game is closed.
- `save` updates only when `version` matches; `server.ts` retries up to 5 times. Verified tokens are cached 15 s and nicknames 5 min per instance; for `quick` (called every 2 s while searching) the `wall_check` answer is cached 10 s per user (`OPEN_TTL_MS`), and `quick { stop | rest }` skips the check (it only closes or rests my search row — that must work after the game was closed too).
- The client never reads `wall_games` directly.
- Starting or joining a game closes my other open games (a playing one is resigned and gets `x:<me>` in `rematch`, like `leave`).

Time constants (`TURN_MS` 20 s, `GRACE_MS`, `ROOM_STALE_MS`, `INVITE_STALE_MS`, `REMATCH_MS`, `RECORD_RETRY_MS`, `PER_DAY` 30, the quick-match `QUICK_*`): table in `NOTES.md`.

Latest SQL definitions:

| Object | Migration |
| --- | --- |
| Tables `wall_games` · `wall_rankings`, `wall_check`, `_wall_add`, `wall_ai_today`, `game_open:wall` (false) | `20261205143037_wall.sql` |
| View `wall_ranking` | `20261210133708_ranking_no_admin.sql` |
| `_wall_mission_stats` | `20261208070356_wall_missions.sql` |
| `wall_record(p_id, p_stats)` (+ `rated` in its result), `_wall_rate`, `_wall_rate_skip`, view `wall_rating_ranking`, columns `wall_games.quick_at` · `rated`, `wall_rankings.rating` · `rated_wins` · `rated_losses` · `rating_at`, index `wall_games_quick_done_idx`, shared `_rating_const` · `_rating_gain` · `_rating_tier` | `20261225121802_wall_quick.sql` |
| `_mission_const('wall')` row (shared function) | `20261223080556_hduel.sql` (latest `_mission_const` today; grep before editing) |
| `wall_replay_list()`, `wall_replay_get(p_id)`, `_wall_replay_top()`, `_wall_replay_min_plies()`, index `wall_games_pvp_done_idx` | `20261225053102_wall_replay.sql` |

- **Records** (`wall_record`, service role, once per game via `recorded`): not recorded when shorter than 20 s, a draw, or AI easy. AI normal / hard count up to 30 a day (`counted`); 1:1 has no daily limit. Win/loss goes to `wall_rankings`. 해피코인 (`_grant_sia_coin('wall', 'pvp:'|'ai:'<id>)`), `_count_play` and daily missions go only to players who stayed to the end: the leaver and the loser by 3 timeouts get only the loss.
- If `wall_record` fails (the Edge Function logs and swallows the error) the game stays `done` with `recorded = false`. `state` / `timeout` / `rematch` on that game and `lobby` (`Store.unrecorded`, my done games of the last day) retry it. `Row.recorded` is read-only; `save` never writes it.
- Rematch: AI = new game at once. 1:1 = both vote → new row, the old row's `next_id` points to it; if linking conflicts, the new row is cancelled (`dropped`) so no orphan 'playing' game remains.
- Missions: `server.ts` passes `recordStats(row)` to `Store.record(id, stats)`; `wall_record` calls `_mission_add('wall')` only for players it pays and returns `missions: { <user>: view }`. Without stats SQL counts games + wins only.

### Quick match (빠른 대전) and rating (실력 점수)

The only automatic pairing in this game, and the only games that change the rating. 해피코인 is untouched: a quick game is an ordinary 1:1 game for `wall_record` (one `_grant_sia_coin('wall', 'pvp:<id>')` per player who stayed), nothing extra is paid for rating or rank.

- **A search is a row.** Every searching player owns one `wall_games` row with `status 'waiting'` and `quick_at` = when the search began (`quick_at is null` = a room or AI game). The search screen calls `quick` every `QUICK_POLL_MS` (2 s) and the server decides on each call (steps (가)–(마) in `server.ts`):
  1. My quick game is already `playing` → reply with the game.
  2. I sit in someone's row waiting for their confirmation → keep waiting until `deadline`; after it, leave the row, mark it dead (`touched_at` just older than `QUICK_STALE_MS`) and search again in a new row that **keeps that row's `quick_at`** (the wait the pairing was made under — the longer of the two — so a host who walked away does not cost me my turn and my widened window). That holds only while the deadline is at most `QUICK_KEEP_MS` old (`keptSince`): a later return means I did not call either, and the new row counts from now — the same rule as for my own dead row, also when I step out by `rest`.
  3. Someone sits in my row → start the game if I call within `QUICK_CONFIRM_MS` (6 s) of their joining, otherwise put them out and go on. **A game starts only when the host confirms**, so both devices were alive seconds before the first clock starts.
  4. Pick: among live rows (`touched_at` within `QUICK_STALE_MS` 8 s) of people who started **before me** — only the later searcher picks, so two people never enter each other's rows — skip anyone blocked in either direction (`user_blocks`), require `pairFits` (rating gap ≤ 150, ≤ 400 after 30 s, anyone after 50 s; the longer wait of the two counts), take the closest rating, then the oldest. My own row is cancelled first (nobody can enter it meanwhile — I am never paired in two rows), then I become the guest with `deadline = now + QUICK_CONFIRM_MS`. If that second save loses (someone else got in, or the host just wrote its touch) **my own row is restored** with its `quick_at`, and the call runs again.
  5. Nobody: create my row, or touch it (at most every `QUICK_TOUCH_MS` 3 s).
- **A dead row comes back; an old one restarts.** My own row that I have not called for `QUICK_STALE_MS` is dead (nobody enters it) and lives again on my next call. Within `QUICK_KEEP_MS` (60 s) of its `touched_at` it keeps `quick_at` — my waited time and my turn; later the search counts from now (`quick_at` is rewritten). Kept forever, yesterday's row would mean a day of waiting — any rating gap accepted at once, and nobody 'older' than me left to pick.
- **`quick { stop: true }`** stops searching (그만 찾기): my search rows are cancelled and I step out of a row I entered.
- **`quick { rest: true }`** rests the search (the tab was hidden): my own row is made dead at once (`touched_at` just older than `QUICK_STALE_MS`; a row that is already dead is not written again, so repeated rests do not stretch the keep window) and I step out of a row I entered, so its host cannot start a game I am not watching. Stepping out leaves **a dead row of my own that keeps that row's `quick_at`** (`keptSince`; my own row was cancelled when I entered; without it, coming back would start from zero). My row with a guest in it is left as it is — the game starts only if I come back and call in time.
- Neither touches a game that already started (the reply carries that game; the screen decides), and — unlike starting a search — both leave rooms and AI games alone. `stop` never creates a row; `rest` only the one above.
- A quick row is not a room: `lobby` leaves it out of the room list and out of `active` (a quick game in play is in `active`), and `join` · `opts` · `start` refuse it — an invite link or a hand-written call cannot choose the opponent. Options are fixed (`QUICK_OPTS`: random first, no wall breaking).
- **Only the call that starts a search closes my other open games** (like `create` / `ai`: a playing one is resigned). The screen sends `quick { start: true }` until the server has answered once, but no later than `QUICK_START_MS` (20 s: one request that hangs until `FN_TIMEOUT_MS`, and a retry) after the press, then `{ start: false }` — a phone that lost its first answer and comes back minutes later must not close what was started elsewhere meanwhile. A continuing call that finds a room or another game of mine means it was opened in another window or on another device meanwhile: that game is left alone, my search rows are closed as by `stop`, and the answer is `{ elsewhere: true }` → the screen goes home with a toast. (Closing on every call resigned the game being played in the other window within 2 s.) A call without `start` — an old tab — still closes every time. When the starting call loses the save of an old game to a move made at that very moment (`closeOld` → false) it runs again: no later call would close that game.
- `leave` on a search row cancels it (host) or steps out of it (guest).
- **Rating** is decided only by SQL, inside `wall_record`, right after the game went into the win/loss record: `_wall_rate` (winner +g, loser −g, g = `_rating_gain` ≥ 1, 16 between equals, never below 0). So a game shorter than 20 s or a draw changes nothing, and a loss by leaving or by 3 timeouts counts. Leaving a quick game in its first 20 s therefore costs nothing — the same rule as every other mode, and the leave dialog says so (`SHORT_MS`; the text is re-evaluated while the dialog is open and stops promising 'no record' `LEAVE_MARGIN_MS` 3 s before the boundary, because the server judges by when the leave arrives); an owner decision would be needed to rate an early leave. Rooms, rematches and AI games are never rated — **a rematch of a quick game is a friendly game** (`quick_at` null), and the same two people are rated at most `RATED_PAIR_DAY` (10) times a KST day (`rated = {"skip":"pair"}` after that; record and coin as usual). Both stop two people who know each other from trading points.
- The result is written on the game (`wall_games.rated`: `{"by": [[host before, after], [guest before, after]]}` or `{"skip": "short" | "draw" | "pair" | "gone"}` — by seat, never a user id, so a deleted character leaves no id in the other player's row) so both devices read the same thing through `view` (`View.rated`); the result popup keeps polling up to `RATE_WAIT_MS` (20 s) while a quick game has no `rated` yet. `save` never writes `rated` or `recorded`.
- The numbers live twice on purpose and are compared by `npm run pgcheck`: `_shared/rating.ts` (display, pairing, local mode) and SQL `_rating_const` · `_rating_gain` · `_rating_tier`. Change them together, in a new migration. 시아대전 uses the same numbers (and `PAIR_WINDOW` · `PAIR_WIDEN_MS` for its SQL queue): its `npm run pgcheck` compares `_quick_fits` = `pairFits` and its rating results = `ratedAfter`, so a change must keep both games' checks green.
- Ranking: view `wall_rating_ranking` (players with at least one rated game; admins left out through `rank_profiles` — an admin's rating still moves, it is just not listed). The lobby ranking dialog's 벽바둑 tab switches between 승수 and ⚡ 실력 점수 (`shared/ranking-dialog.js`, `WALL_MODES`).
- Client: `showQuick` (`app.ts`) — polls while the tab is visible and listens on the row's Realtime channel. A hidden tab or `pagehide` **rests** the search: it sends `quick { rest: true }` at once, so no game starts while nobody is looking; coming back polls at once — after the rest requests were answered (`rests`, waited for at most `REST_WAIT_MS` 1.5 s), because requests are not guaranteed to arrive in the order they were sent and a late rest would undo the resumed search — and the search goes on in the same row (after a rest of about a minute the counter restarts, as the server's does). It gives up after `QUICK_GIVE_UP_MS` (180 s). `그만 찾기` waits for the request in flight, then sends `quick { stop: true }`; a game that started in that very moment is left at once (it ends unrecorded). A first-time player sees `coachSheet` before the search starts. In the result popup of a quick game the main button is `⚡ 다른 상대 찾기`; 재대결 is labelled `(점수 없이)`.
- Known limits:
  - A game can still start in the instant between my last `quick` call and my tab being hidden (the host confirmed before my rest arrived, or the browser dropped the request of a closing tab). It then runs without me: three timeouts later it is a rated loss. Resting on hidden shrinks this to a request race; it cannot remove it.
  - A guest put out by a host who returned late (after the confirmation deadline, before the guest's own next call), and a guest whose host pressed 그만 찾기, start over with a new `quick_at`.
  - `wall_check` is cached 10 s for `quick`: a game closed by an admin can still pair people for that long (a deleted character cannot create or enter a row — `host` / `guest` reference `profiles`).
  - `memoryStore` applies the 20-second rule only with `shortRule` (`?short=1`), so local mode by default rates a very short game.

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
- Quick match / rating: the migration (columns `quick_at` · `rated`, `_rating_*`, `wall_record`) + `wall-action` (it reads and writes `quick_at`, reads `user_blocks` and `wall_rankings.rating`) + the client build + `shared/ranking-dialog.js`, in one push. A rating number change: `_shared/rating.ts` + a new migration redefining `_rating_const` / `_rating_gain` (checked by `npm run pgcheck`).
- A mission table change: `missions.ts` + a new migration that redefines the shared `_mission_const` with the new `wall` row.
- Replay: the migration that defines `wall_replay_list` / `wall_replay_get` + the client build. No Edge Function change and no rules change. Until the SQL is there the list sheet only says `불러오지 못했어요`; the result popup's replay needs no server.
- New art: `src/art/*.webp` + `spritecook-assets.json` + `art/spritecook/wall/build.py` (see `ASSETS.md`).
