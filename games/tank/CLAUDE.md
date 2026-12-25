# 시아탱크 (games/tank)

Turn-based artillery, landscape only (가로본능 group). 14 tanks (12 zodiac + 고양이 `cat` + random-only 열두빛 `zodiac`), 3 weapons each, destructible bitmap terrain, wind, items, special walls, sudden death. Online rooms up to 4 over Supabase Realtime, AI 1:1, same-device 2P. Spec: `PRD.md`. Art and sound: `ASSETS.md`. Repository-wide rules are in the root `CLAUDE.md`.

## Folder map

| Where | What |
| --- | --- |
| `supabase/functions/_shared/tank/` | **All rules** (pure, shared with `tank-finish`): `terrain.ts`, `shot.ts` (`fly`, 60 fps fixed step), `match.ts` (`Match`), `sudden.ts`, `rng.ts`, `dmath.ts`, `ai.ts`, `replay.ts` (verification), `awards.ts`, `missions.ts`, `maps.ts`; numbers in `data/tanks.ts` · `weapons.ts` · `items.ts` |
| `src/game/*.ts` · `src/physics/*.ts` · `src/data/maps.ts` · `src/ai/ai.ts` | One-line re-exports of the shared rules. Client-only: `game/unlock.ts` (cat lock), `game/emote.ts`, `game/replayFeed.ts` (다시 보기: `recordOf`, `openReplay`, `ReplayFeed`), `ai/autoplay.ts` |
| `src/scenes/` | `GameScene.ts` (Phaser; replays `ShotResult` events), `art.ts`, `fx.ts`, `shells.ts` |
| `src/net/` | `backend.ts`, `supabase.ts` / `local.ts`, `lobby.ts`, `room.ts` (`CLIENT_VERSION`), `online.ts` (sync), `aiRecord.ts`, `world.ts` (runtime-loaded shared modules), `index.ts` (URL flags) |
| `src/ui/` | `app.ts` (saved settings, `launchGame` · `launchOver`), `offline.ts` (AI setup · result), `online.ts` (lobby · rooms), `replay.ts` (다시 보기 viewer), `hud.ts`, `shop.ts`, `missions.ts`, `manual.ts` (in-game help), `rank.ts`, `sfx.ts`, `music.ts` |
| `tests/` · `tools/` · `scripts/pg-check.ts` | vitest · balance tools · PGlite check |

## Commands

Run inside `games/tank`:

```bash
npm run dev      # http://localhost:5173/games/tank/ (vite.config.ts also serves the HAPPY WORLD root, so login works)
npm test         # engine rules + determinism (timeouts come from scripts/vitest-load.ts)
npm run build
npm run stats                         # per-tank average damage / miss % — deterministic; compare before/after a refactor
npm run balance:par -- 2 normal       # AI vs AI, every pairing, parallel
SUDDEN=30 npm run balance -- 2 easy   # with sudden death: long games / longest game
npm run duel -- hard normal 120       # AI difficulty vs difficulty; SHARD=i/n JSON=1 to split; OLD=<old ai.ts copy> … old:easy
npm run novice -- normal 120 normal   # clumsy-human bot vs AI <diff>, mode <normal|easy>
npm run pgcheck -- <pg folder>        # 185 + 187 + claim settle on PGlite (<pg folder> has @electric-sql/pglite ≥ 0.4); 114 / 114 pass (2026-12-25). Seeds come from the server, so a bot game is sometimes a draw or too short: the win / loss checks open games through `openDecided` / `openAi`, which retry until the game is decisive
```

URL flags: `?local=1` (no login / Supabase, localhost only; tabs of one browser talk to each other), `?l=<code>` (another lobby), `?cat=0` / `?cat=cond` (local mode: cat locked / progress condition not met). Dev builds expose `window.__match`. E2E start path: `#ai` → `#start` (landscape).

## Server side

The device never reports a winner or score. It sends the full turn log to the Edge Function `tank-finish`, which re-plays it (`replay.ts`).

- **Online** (mode `match`): `start_game` picks the seed (client `p_seed` ignored), normalizes seats (`_tank_clean_seat`) and stores `tank_matches`. `replayRoom` → `tank_match_report_verified`. A losing-team claim records at once. A winners-only claim is `pending` and is settled (`_tank_match_due`; `_tank_match_settle_due` runs from cron `sia-tank-settle` every minute and from any tank RPC) only after `pending_min` (3 min) **and** one of: every human who has not reported left the match himself (`tank_quit`, self only, stored in `tank_matches.quit`), or the match is older than `settle_min` (60 min; the rules alone allow longer matches — 113 turns with 2 players, up to 238 turns, ~48 s each — so no bound under 60 min can be proved; the sums are in the migration header). Only the confirmed 나가기 button calls `tank_quit` (`backend.quitGame(…, true)`); being kicked by a room message (`taken` / `takeover` / `snap denied`), a failed rejoin, stale-room cleanup and old tabs call the unchanged `quit_game`, which never marks `quit` — room messages can be forged, so a kick must not count as leaving. `start_game`'s `on conflict … do update` branch (189) does not reset `quit` / `coin_owed`; it never runs because `game_no` grows on every start. The room going back to waiting is not a signal — any member can call `end_game`. Differing claims → `disputed`, nothing recorded, and each claimant gets +1 in `pvp_disputes` (service-only table; the two logs cannot show who lied, because turns never pass through the server — a player's own moves in his own report can be rewritten after the fact just as the other's moves can be invented). Draws, matches under 20 s and claims with more turns than seconds since the start (`turn_ms` 1000) are not recorded ('too fast'). Wins/losses go to every seat; coin, cat play count and missions only to reporters (`_tank_match_pay`). A reporter whose coin was refused only by the 15 s coin gap at the moment the match was recorded (typically the absent winner at a cron settle) is kept in `tank_matches.coin_owed` (`_tank_match_owe`) and paid by the next cron run (`_tank_match_pay_owed`, up to one day; one coin per match — `sia_coin_logs` is unique on user, game, ref). `end_game` only returns the room to waiting.
- **AI 1:1** 보통 · 어려움 + mode 일반 (mode `ai`): `tank_ai_start` gives the seed; no seed → played unrecorded. `replayAi` re-plays my turns and **re-runs the AI** (`Rng(seed ^ AI_RNG_SALT)`), rejecting any AI turn that differs. At most `AI_TURNS_PER_CALL` (10) AI turns per call; the rest resumes from `ai_matches.progress` (`backend.finishAi` loops while `{ more: true }`). Then `ai_match_finish_verified` (shared with 시아배구; daily 30). Leaving = `tank_ai_forfeit` (loss after 20 s, else deleted).
- **백발백중** (mode `target`): `tank_target_start` → `replayTarget` → `tank_target_finish_verified`. Taken out of the game 2026-12-07 (owner): hidden from map pickers (`!MAPS[id].practice`), ranking and achievements; engine and SQL stay for old records.
- **`TANK_RULES` (`replay.ts`) = SQL `_tank_const('rules')`**, both 2; checked by `tests/verify.test.ts`. Bump both, and `CLIENT_VERSION`, when the same log would give a different result — including any change to the AI's choices in `ai.ts`. `SKILL` numbers of every difficulty count: the 쉬움 AI also fills online seats.
- **하루 미션**: table `_shared/tank/missions.ts`, stats from `missionStats` on the server re-play. Counted for verified AI 1:1 (win or loss; not draws / admin setups) and online rooms. Does not affect `TANK_RULES`.
- Not covered: the inputs themselves (a modified client can aim perfectly). Broadcast `from` can be forged — the real guard is the re-play.

Latest definitions (check again before changing — later files win):

| Thing | Migration |
| --- | --- |
| `start_game` · `tank_target_start` · `tank_ai_start` (`_require_open('tank')`) | `189_require_open.sql` |
| `tank_matches` · `end_game` · `_tank_match_record` · cron `sia-tank-settle` · `_tank_clean_seat` · `_tank_check_player` · `_valid_player` · `_tank_item_price` · `tank_target_finish_verified` | `185_tank_verify.sql` |
| `_tank_match_pay` | `20261208070324_tank_missions.sql` |
| `tank_match_report_verified` · `_tank_const` (`settle_min` · `turn_ms`) · `_tank_match_due` · `_tank_match_settle_due` · `_tank_match_settle` · `tank_quit` · `tank_matches.quit` · `_tank_match_owe` · `_tank_match_pay_owed` · `tank_matches.coin_owed` | `20261224234418_tank_claim_settle.sql` |
| `pvp_disputes` · `_pvp_dispute_add` (shared with siege · war · volleyball) | `20261224234417_pvp_disputes.sql` |
| `tank_ai_forfeit` · `tank_ai_progress_verified` · `ai_match_finish` (refuses tank) | `187_tank_ai_verify.sql` |
| `ai_match_finish_verified` | `20261208070754_volleyball_missions.sql` |
| `ai_matches` table (`per_day` 30) | `056_ai_matches.sql` |
| `ai_match_start` body (callable only via wrappers since `20261205064959_ai_match_start_internal.sql`) · `_cat_progress_tank` (30 plays) | `072_cat_versus.sql` |
| points fixed at 1,000; ranking by wins/losses | `035_tank_fixed_points.sql` |

## Invariants and gotchas

- **Determinism**: in `_shared/tank` never use `Math.sin/cos/atan2/exp/pow/hypot` or `** 2`; use `dmath.ts` (`dsin` · `dcos` · `datan2` · `dexp` · `dpow` · `dhypot` · `sq`). `tests/determinism-scan.test.ts` scans the folder. All randomness through the seeded `Rng`. `.ts` import extensions, no DOM.
- **`CLIENT_VERSION` (`src/net/room.ts`, now 6)**: every device in a room computes the same shots. Any change that makes the same inputs give a different result must bump it and add a line to its comment; older devices then get a reload prompt. Rule-changing features turn on only when `allAtLeast(...)` says every device knows them (`SUDDEN_VERSION`).
- **AI turn order** must be identical in `GameScene.updateAi`, `aiTurn` (`replay.ts`) and `tests/bot.ts`: decideMove → steps until one fails → fell? null : decideShot → fire. AI thinking time and barrel peeks are render-only (`Math.random`). Persona = `personaOf` (hash of seed + seat, no Rng draw).
- **Turn log** (`TurnLog`): `applyTurn` is the canonical order; `GameScene.applyDueItems` follows it for remote turns. A host timeout record (`input: null`) carries the `used` / `usedAt` already applied. `OnlineGame` keeps the first record per turn.
- **Room messages**: a human tank's turn is accepted only from that player's device; timeouts and AI turns only from host candidates (`OnlineGame.turnFrom`); future-turn records wait in `GameScene.early`; a message without `from` is never trusted. A takeover (`takeover`, the `taken` list on `sync`) is accepted only from host candidates, also when it names me. The host sends a turn-result fingerprint; differing devices take its full state. A hidden tab stops being host.
- **Seats**: `roomSetups` / `roomMap` / `roomOptions` / `cleanTank` (zodiac or unknown → tiger) / `cleanItems` (3 slots, 1,000 points, over-budget dropped from the end) are shared by devices and server; SQL prices in `_tank_item_price` must equal `items.ts`.
- **Weapon slots**: weapon 1 is `behavior: 'normal'` for every tank (`tests/engine.test.ts`), 2 is the special, 3 the 필살기. No shot falls straight down mid-flight.
- **Accepted exception**: 몽실이's weapon 1 `sheep_wool` is `normal` but leaves a `cloud` zone that stops tanks from moving (`Match.inCloud`). Kept on purpose.
- **Damage** goes through one `splash` helper (explosions and the 진흙탄 `pig_mud` build): falloff to 0 at `radius`, direct hit × `DIRECT_BONUS`.
- **Presentation only** (no effect on the sim or the log): K.O. slow-motion (tween time only), winners' hop, result count-up, `Hud.coach` tips. `GameScene.finish` plays `sfx.lose()` + lose music when the player lost.
- **다시 보기 (replay of the match just finished, viewer only; 2026-12-25).** `🎬 다시 보기` on the result screen (AI 1:1 · same-device 2P · online rooms) replays the match from what the device still holds in memory: `MatchSummary.replay` = `recordOf(match, log, speed)` (the match's own construction parameters, the full turn log, the end winner and `stateHash`). Nothing is stored or sent; it is gone once the result screen is left or the page reloads.
  - **Where it is not offered**: `GameScene.log === null` (the device resumed or resynced from a snapshot whose sender had no complete log — `completeLog` — or a turn advanced without a record), 백발백중, and matches that end without a result screen (나가기, kicked after a takeover). Host, guests and the backup-host device all keep the log from turn 1 (`logTurn` runs for every turn, local or remote), and a host that has the log sends it with the snapshot, so a rejoined device normally has it too.
  - **`recordOf` must never throw**: `GameScene.finish` calls it before it schedules `cfg.onEnd`, so an exception there would leave the match without a result screen (and 나가기 does nothing in phase `over`). A log taken from another device's snapshot is checked for turn numbers only (`completeLog`), so its records can have any shape: `recordOf` returns `null` for one it cannot copy, and a well-shaped but wrong one is refused later by `openReplay`.
  - `src/game/replayFeed.ts` is pure (rules only). `openReplay` dry-runs the log with `applyTurn` in `GameScene.nextTurn`'s order and returns a feed factory only when the end (winner + `stateHash`) equals the real match; the dry run also marks the state right after each `startTurn` and right after each turn's computation, and the screen checks both on every turn (`ReplayFeed.next` / `check`) and the end again (`matches`). Any mismatch → `이 판은 다시 볼 수 없어요` and back to the result screen, never a wrong ending.
  - `src/ui/replay.ts` runs the real `GameScene` + HUD with `cfg.replay` and a fake `NetHooks` that is connected to nothing: `turnStarted` hands the scene that turn's record (`onRemoteTurn`, after `takeover` for a record flagged `ai` — the same as `applyTurn`), `turnDone` checks the hash, `frozen()` is the pause, the send hooks do nothing. Its `onEnd` (end popup or refusal) and `onQuit` (close) are its own functions, so the real ones in `offline.ts` / `online.ts` (finish, forfeit, `endGame`, `quitGame`, missions, records) cannot run, and it imports no net / mission / record / storage module. `tests/replayFeed.test.ts` scans this file, the scene guards and the two `offerReplay(s.replay)` call sites — extend its banned list when a new result path appears.
  - Scene guards under `cfg.replay`: `controlOf` → `'remote'` for every tank (no human input, no AI decision), `onControl` and emotes ignored, `viewer()` null, 나가기 closes without `confirm`, `finish()` plays no win / lose music or sfx and builds no `MatchSummary.replay`, `coachShot` skips `coachSeen()` (the scene's only localStorage write). `setRate` (1× · 2× · 4× of the match's own speed) and `setPaused` (Clock + TweenManager `paused`; the scene stays active, so the K.O. slow-motion timer still restores the tween speed) work only in a replay. Speed never changes the result: the turn is computed from the record, speed only scales presentation.
  - The result screen is never redrawn: `launchOver` (`ui/app.ts`) hides `#app` and boots the game over it without touching `innerHTML` or the screen cleanup, `closeOver` shows it again. `screen()` and `launchGame()` call `dropOver()` first, so any other screen or a new match closes an open replay. The replay HUD is the normal one with `.hud.replay` (`style.css`, last block): touch pad, emotes, turn timer and coach hidden; the label sits in `.timer-box` with the water chip to its right (under it on windows narrower than 560 px).
- **차단 (blocks; 2026-12-25).** The lobby and rooms use the HAPPY WORLD block list (`shared/blocks.js`, loaded at runtime by `net/world.ts`: `initBlocks` · `isBlocked` · `onBlocks`; `openWorldProfile` opens `shared/profile.js`, where 🚨 신고 and 🚫 차단 live). What a block does everywhere else: `docs/lobby.md` 차단.
  - **Lobby chat** keeps every message and filters when drawing (`visibleChat` in `net/lobby.ts`): blocking hides the earlier messages at once and unblocking shows them again. 들어왔어요 · 나갔어요 notices carry `about` (that member's id) and are hidden the same way. Chat messages carry `from` (the sender's id); one without it (an older tab) is matched by nickname.
  - **Rooms** drop a blocked sender's chat and emotes on receipt (`RoomSession.muted`, set to `isBlocked` in `ui/online.ts`) — bubbles, the in-game chat and the toast all read the same `rs.chat`, so there is one place to filter. Match messages (turn records …) are never filtered: a block does not change the match.
  - Blocked people are **not removed** from the people list, room rows or seats: the name is dimmed and marked 🚫 and a room row says '차단한 사람이 있는 방이에요', so the player sees whom a room would put them with. Nothing stops the two from joining the same room; the host can still kick.
  - Names in the people list, lobby chat and room seats are buttons (`whoBtn` · `bindWho`, class `.who-btn`) that open the profile dialog. None for myself, and none for an id that is not a UUID.
  - The sender id and name are what the sending device wrote (Broadcast can be forged): this hides ordinary players' messages and is not a guard against a modified client.
  - `initBlocks()` reads the list again, at most every 30 s (`BLOCKS_REFRESH_MS`), when the lobby is entered or the tab becomes visible (a block made in the HAPPY WORLD lobby tab). The screens redraw through `onBlocks` → `lobby.repaint()`. If the shared module cannot be loaded nobody is hidden and the game goes on.
  - `?local=1` has no login, so the list is empty there; `e2e/tests/tank-blocks.spec.ts` (two tabs) swaps in fake `shared/blocks.js` · `shared/profile.js`, and `tests/lobby.test.ts` · `tests/room.test.ts` cover the two filters.
- **New players**: an empty `siatank:v1` (`firstVisit` in `ui/app.ts`) starts on AI 쉬움 + mode 초보.
- **Styling**: tank does not load `shared/theme.css`; mission card tokens and the short-landscape layout are at the end of `src/style.css`. Landscape: `src/main.ts` wires `mountLandscape` / `enterLandscape` (on `.start-bar #start` taps) / `exitLandscape` (HAPPY WORLD link) from `shared/orientation.js`.
- **Shell art**: every name in `SHELL_LOOKS` (`shells.ts`) needs `public/shells/<name>.webp`.
- **Loading / drawing** (2026-12-25): the lobby's 8 s room-list poll (`net/lobby.ts`) is skipped while the tab is hidden or `lobby.busy()` is true (`ui/online.ts` sets `sess.busy = () => !!online`, a game on screen); `watchRooms` still reports changes, the tab becoming visible reads once, and the screen must call `sess.refetch()` when a game ends. Every RPC / table read in `net/supabase.ts` goes through `timed` (`RPC_TIMEOUT_MS` 10 s, then it throws like a network failure) — wrap new reads too. Lobby entry runs `getLobbyMax` + channel join together and pre-reads `listRooms` (read only, dropped when the lobby is full); `initUnlock` runs alongside from `main.ts` and `showLobby` waits for it at most 4 s; the ranking arrives after the first paint (`sess.repaint()`).
- Playwright: no endless transform animation on a clickable element.

## Ship together

- Rule or number change: `_shared/tank/**` + `TANK_RULES` + a new migration redefining `_tank_const` + `CLIENT_VERSION` + the fingerprint in `tests/verify.test.ts`. The `tank-finish` function deploys with the same push.
- Item price change: `items.ts` + `_tank_item_price`.
- Cat condition: `CAT_NEED` (`game/unlock.ts`) = `_cat_progress_tank` (`tests/unlock.test.ts`).
