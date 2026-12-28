# 시아보글 (games/bubble)

Repository-wide rules are in the root `CLAUDE.md`. Spec: `PRD.md`. Art: `ASSETS.md`. Two-player sync, WebRTC and the diagnostic log: `DUO.md` (read it before touching `src/duo/` or `src/net/`).

시아보글 is a one-screen bubble platformer in landscape (Phaser 3 + TS): trap 요괴 in bubbles, pop them, clear 96 rounds (12 regions × 8, every 8th a boss). Solo or two-player co-op in a room. Id / folder / SQL prefix `bubble`, ranking tab '🫧 보글', lobby group 가로본능, presence channel `bubble-lobby`. `shared/games.js` has `open: false`.

## Folder map

- `supabase/functions/_shared/bubble/` — rules, written once (re-exported by `src/rules.ts`): `config.ts` numbers, `engine.ts` (`createGame`, `step`), `types.ts` (`GameState`, JSON-safe), `rounds.ts` (generated), `validate.ts`, `replay.ts` (log, `replayChunk`, `hashState`), `missions.ts`, `rng.ts`.
- `supabase/functions/bubble-finish/` — re-plays a chunk and records it.
- `src/main.ts` — DOM menus over the canvas, login, start flow, chunks, result, first-run coach, duo watchdog.
- `src/scenes/` — `BootScene`, `TitleScene`, `PlayScene` (board 640×520 at x 160 in a 960×540 FIT canvas), `fx.ts` (pooled particles).
- `src/game/` — `run.ts` (60 Hz accumulator), `input.ts` (keys, touch, auto-fire), `chunks.ts` (`ChunkSender`).
- `src/ui/` — `touch.ts` + `joystick.ts`, `dpr.ts` (`RES`), `debug.ts`.
- `src/net/` — `api.ts` (Supabase / local, same interface), `world.ts` (loads `shared/*.js`), `local.ts` (dev flags), `sync.ts`, `p2p.ts`, `channel.ts`, `diag.ts`. `src/duo/` — rooms, waiting room, handshake, emotes.
- `src/assets.ts` — the only place art is named. `src/bot.ts` — simple auto player.

## Commands (dev port 5308)

- `npm test` — engine, rounds, SQL text (`tests/sql.test.ts`: `BUBBLE_RULES` = SQL), client, sync, p2p, diag, missions.
- `npm run build` · `npm run dev`.
- `npm run rounds [-- --dry]` — regenerate / check the 96 rounds.
- `npm run bot -- [runs] [region] [players]` — auto-play and re-play the logs (prints µs per tick).
- `npm run novice -- [runs] [--pro]` — first-run difficulty with a clumsy bot (the plain bot is no balance target).
- `npm run pgcheck -- <pg folder>` — all migrations on PGlite, then start / join / chunked finish / unlocks / coins / rankings / grants.
- `npm run diagcheck -- <pg folder>` — diagnostic log SQL and the three query files. `<pg folder>` has `@electric-sql/pglite` ≥ 0.4.

## URL flags and handles

`?local=1` works only on the dev server or localhost: no login, no Supabase, all regions and characters open, 500 coins. The rest need it unless marked.

- `&round=<1-96>` jump to a round (`&round=8` = boss) · `&region=<1-12>` start region (real runs always start at region 1) · `&seed=<n>`.
- `&bot=1` auto play · `&coins=<n>` · `&lock=1` only region 1 + 쥐 open.
- `&item=<kind>` an item in front of 1P (`ITEM_KINDS` in `net/local.ts`, e.g. `fireCross`, `diamond`, `clock`).
- `&duo=bot` 둘이 하기 with a bot partner, no room · `&lag=<ms>` delay the local room channel (WebRTC is not delayed).
- Any host: `?p2p=0` no direct connection · `?diag=0` no diagnostic log · `?debug=1` on-screen duo log · `?room=<code>` invite link.
- Local 둘이 하기 without `duo=bot` uses BroadcastChannel: open two tabs (each is a different test user).
- `window.__bubble` (local only): `state`, `sender`, `duo`. `window.__bubbleDiag` (local only): `rec`, `sent`.
- E2E (`e2e/tests/games.ts`): `['#solo', '#go']` and `?local=1&duo=bot` `['#duo', '#go']`, landscape.

## Server

- `bubble-finish` request `{ rules, runId, seq, log, final }` (host JWT). It resumes from `bubble_runs.state`, re-plays the chunk and saves the new state. 4xx `{ error }` (`old rules`, `stale seq` + server `seq`, `bad log`, `not host`, …); 5xx = retry the same chunk.
- A run is sent in chunks: at every region clear and at the end (`final`). Chunk caps `LIMITS` = SQL `_bubble_const`: 30 min of ticks, 200k chars; run 6 h; 8 h after start.
- Unlocks are saved per chunk for everyone in the run; best scores, endings and the coin only on the final chunk. Only the host sends; `seq` guards double sends.
- Rules version: `BUBBLE_RULES` in `config.ts` = `_bubble_const().rules` (now **8**). Bump both when the same seed + log gives a different result, including any change to a shipped round. Devices mid-run get `old rules`.

Latest definitions:

| Object | Migration |
| --- | --- |
| Tables, `bubble_state`, `_cat_progress_bubble`, `game_open:bubble` | `153_bubble.sql` (read its header) |
| `bubble_start(character, start_region, mode)`, `bubble_join(run, character)` | `189_require_open.sql` |
| `bubble_finish_verified` (9 args, service role only) | `20261208070354_bubble_missions.sql` |
| `_bubble_const` | `20261213005408_bubble_rules8.sql` |
| `bubble_solo_ranking`, `bubble_duo_ranking` | `20261210133708_ranking_no_admin.sql` |
| `_bubble_pay_owed` | `20261217031117_coin_economy_limits.sql` |
| `_coin_min_sec` (bubble 30 s; shared, redefined often — grep) | `20261224234105_sec_coin_lock.sql` |
| `bubble_profiles.max_round`, `_village_game_stats` | `20261207063222_bubble_max_round.sql` |
| `bubble_diag_logs`, `bubble_diag_put`, cleanup cron | `20261207020831_bubble_diag_logs.sql` |

- `max_round` = highest round of any finished solo run. `best_solo_round` = round of the best-score run (ranking). Achievements and village monuments read `greatest(max_round, best_solo_round)`.
- 하루 미션: `MissionTally` counts from each tick's `events` (`replayChunk` `onStep` hook); each chunk's increase goes as `p_stats` = [1P, 2P] to `_mission_add('bubble', …)` (runs / score only on the final chunk).

## Invariants and gotchas

- Rules are integers only: 1 tile = `TILE` 256 units, `SIN64` table, mulberry32 rng. No floats, no `Math.sin`, no `Math.random` in `_shared/bubble/`.
- `rounds.ts` is generated by `scripts/roundgen.ts`. Never edit it by hand.
- `hashState` hashes `events` too. Do not add fields to events for the screen; `PlayScene` compares with `livesSeen` instead.
- What `Input.read()` returns goes into the log. Auto-fire is done there (FIRE only on ticks a press can fire), so it needs no rules bump.
- `PlayScene` measures frame time itself (`performance.now()`); Phaser's smoothed delta made slow devices play in slow motion.
- A sent chunk is pinned (same content on every retry of that seq). `stale seq` with server seq = ours + 1 counts as delivered; other 4xx = `dead`.
- iPhone Safari: `#game` is `position:fixed; height:100dvh`, and `game.scale.refresh()` runs on resize / rotate, again after 150 and 600 ms.
- Solo only: the Phaser loop sleeps behind the pause popup and the solo result (`restLoop` / `wakeLoop` in `main.ts`); `enterPlay` and `toTitleScene` wake it. Anything new that changes scenes or needs the canvas to redraw must call `wakeLoop()` first. Duo never sleeps (the host keeps stepping).
- Start-up (`main.ts`): `bubble_state` and the owned characters (reads only) are fetched while the presence channel is being joined. Only reads may start before the capacity check.
- `enterLandscape()` must be called synchronously in the tap that starts a run (`#go`, 다시 하기).
- Realtime presence is rate-limited by the server. Never call `track` in a loop or per frame; go through `TrackPacer` (`DUO.md`).
- Do not change how duo messages travel without a test on two real phones (`DUO.md`).
- Effects (particles, banners, shakes, pixelfx, the 2026-12-24 juice) are render-only and read `events`; `CALM` (`prefers-reduced-motion`) skips the added bursts.
- Polish pass (2026-12-28, CSS + `openRankFrom` in `main.ts`): character cards, ← 뒤로, the mission pill and the chat button react to a press; 🏆 랭킹 shows a spinning ring (`.btn.wait`) while the ranking loads; '🏅 최고 기록!' pops once (`newBest`). `.seat.empty .wait` in the duo waiting room is a different, older class — keep the ring rule scoped to `.btn`.
- Playwright: no endless transform animation on a clickable element. Menu animations (`popIn`, `fadeIn`) run once.
- Screen text and buttons are HTML (`shared/brand.js` renames the game); the canvas holds pictures only.

## Ship together

- Rule change: `config.ts` `BUBBLE_RULES` + a migration redefining `_bubble_const` + `bubble-finish` deploy + client build.
- Round change: `npm run rounds`, commit `rounds.ts`, and the rule bump above.
- New `bubble_finish_verified` args: migration + `bubble-finish` + `scripts/pg-check.ts`.

## 진단 기록

Owner says "기록 확인해줘" → run the read-only queries in `scripts/diag/`. Commands and the event-kind table: `DUO.md` → 진단 기록.
