# 시아벽바둑 (games/wall)

This file holds what is specific to this game. The repository-wide rules (deploy, SQL conventions, shared/*.js, adding a game) are in the root `CLAUDE.md`. Spec: `PRD.md`. Art: `ASSETS.md` (everything is drawn in code — no image files except the lobby card).

## Commands

Run inside `games/wall`: `npm run dev` (port 5313) · `npm test` · `npm run build`. `?local=1` runs without login: the same `server.ts` on this device with an in-memory store (`?name=` sets the name). Only AI games can actually be played there (a 1:1 room waits forever).

## Structure

- **Rules live once in `supabase/functions/_shared/wall/`** (CLAUDE.md 'state computed on the server'): `rules.ts` (board, `play` — one turn, `territory`, timeouts, `replay`), `ai.ts` (`decide` easy · normal · hard, `aiRng(state)` = seed + ply so the server and local mode play the same moves), `server.ts` (`act(store, user, action, args)` — every action, with the `Store` interface; `memoryStore` for local mode and tests), `rng.ts`. Tests: `tests/rules.test.ts` (rules + AI strength/speed), `tests/server.test.ts` (rooms, turns, timeouts, leave, rematch, AI games).
- **Board**: 7×7 cells (`c = y*7+x`), 84 inner edges (0..41 vertical edges between `(x,y)`/`(x+1,y)` = `y*6+x`, 42..83 horizontal = `42+y*7+x`); `walls[e]` = 0 / 1 (seat 0) / 2 (seat 1). Pieces `pieces[seat] = [c, c]`. Placement order 1번 → 2번 → 2번 → 1번 (`placeTurn`), 1번 = `state.first` (options: random by seed / host / guest).
- **A turn** is one `Move` `{k:'move', p, to, w, b?}` — optional break (`b`, once per player when `opts.breaker`, a wall touching one of my pieces), move 0–2 steps (`reach`), then a required wall on a free side of the destination. `{k:'timeout'}` = the server plays for you: the piece stays, a seeded-random wall next to one of your pieces; `MAX_TIMEOUTS` (3) in a row loses (added so an absent player can't stall a game). The game ends when no region holds pieces of both players; score = cells of regions holding only my pieces; equal = draw. A player who cannot move is skipped.
- **Edge Function `wall-action`** (`{ action, args }`, user JWT): `wall_check(user)` (open check — admins pass when closed — and server time), then `act` with a Store over the `wall_games` table (service role; `save` updates only when `version` matches → `server.ts` retries up to 5 times). Actions: `lobby` (open rooms whose host polled within 40 s, my active game, stats) · `create` · `join` · `opts` · `start` · `ai` (easy · normal · hard; AI = seat 1, answers inside the same call) · `state` / `timeout` (both settle overdue turns: anyone reading after `deadline + 1.5 s` makes the late player time out) · `move` (`ply` must match) · `leave` (waiting: host closes / guest leaves; playing: resign) · `rematch` (AI: new game at once; 1:1: both press → new row, old row's `next_id` points to it).
- Starting or joining a game closes my other open games (a playing one is resigned).
- **Records** (`wall_record(id)`, service role, once per game via `recorded`): like 시아탱크 — games shorter than 20 s, draws and AI easy are not recorded; AI normal/hard counts up to 30 a day (KST, `counted`); win/loss into `wall_rankings`; 시아코인 (`_grant_sia_coin('wall', 'pvp:'|'ai:'<id>)`) + `_count_play` to everyone who stayed to the end (the leaver gets only the loss). Ranking view `wall_ranking`, tab `wall` in `shared/ranking-dialog.js`.
- Client: `src/net/api.ts` (invoke + local), `src/ui/app.ts` (home · AI sheet · room sheet · waiting room · game · result; polls `state` every 1.2 s on the opponent's turn / while waiting for a rematch, 1.5 s in the waiting room, 3 s on the home room list), `src/ui/board.ts` (SVG board, hit testing). Invite link = `?room=<id>`.

## Server checks to remember

Migration `20261205143037_wall.sql` (tables, `wall_check`, `wall_record`, `wall_ai_today`, view `wall_ranking`, `game_open:wall` = false). The client never reads the table directly. If a rules change makes the same moves give a different result, bump `WALL_RULES` (stored in each new state).
