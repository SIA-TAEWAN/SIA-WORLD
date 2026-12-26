# 시아대전 (games/war)

Landscape strategy-action game: 청군 vs 홍군 (zodiac armies) on a 17-region turn map, with real-time side-view battles and short action scenes (fort attack, train raid, and defending against both). Solo vs AI (easy / normal / hard), 1:1 rooms, or a rated quick match (빠른 대전: the server pairs two players of similar rating). Canvas 2D + DOM, no Phaser. Repository rules: root `CLAUDE.md`. Spec: `PRD.md`. Art: `ASSETS.md`.

**Read `NOTES.md` before changing the rules engine, the AI, the 1:1 protocol, quick match or the war SQL** — it has the engine contracts, the 1:1 message flow, the quick-match flow, the server match flow, measured balance numbers and known gaps.

## Folder map

| Path | What |
| --- | --- |
| `supabase/functions/_shared/war/` | Rules (pure TS, shared with the server): `config.ts` numbers, `map.ts`, `battle.ts`, `action.ts`, `ai.ts`, `run.ts` (solo), `duel.ts` (1:1), `log.ts`, `autobattle.ts` (old logs only), `missions.ts` |
| `supabase/functions/_shared/quick.ts` · `quick-search.ts` · `rating.ts` | Shared by games, not war-only: quick-match pairing in TS (`quickSeek` / `quickOpen` — the twin of SQL `_quick_seek` / `_quick_open`, used by local mode and tests); the device side without a screen (`createQuickSearch` = the 2 s polling loop, `normalizeQuick`, `settledResult`, the local-mode queue); the rating numbers (also 벽바둑) |
| `src/rules.ts` | Re-exports the rules for the client |
| `src/main.ts` | Login → presence `war-lobby` → `api.state()` → `startApp` |
| `src/net/api.ts` | `WarApi` (server) and `createLocalApi` (same contract on the device), URL flags |
| `src/net/rooms.ts` · `duelSync.ts` · `channel.ts` · `rejoin.ts` | 1:1 rooms, act / tick sync, transport, rejoin record |
| `src/net/quick.ts` | The war part of quick match: re-exports `_shared/quick-search.ts` and adds `quickServer` (the `PvpServer` of a paired room) |
| `src/ui/app.ts` | Screen flow, solo game loop, practice scenes, `window.__war` |
| `src/ui/mapview.ts` · `mapinfo.ts` | Map canvas; season / train strip, recruit popup, feed text |
| `src/ui/battle.ts` · `pilot.ts` | Battle screen; 🤖 자동 (`AutoAi`) and the remote seat |
| `src/ui/action.ts` | Fort / train / fortdef / traindef screen |
| `src/ui/pvp.ts` | Room list, waiting room, quick-match search popup, `DuelGame` (result popup with the rating line) |
| `src/ui/drills.ts` | 연습 (player practice, unrecorded): the drill list, its one-line texts, `DRILL_LABEL`, `drillScene` |
| `src/ui/draw.ts` · `src/assets.ts` | Canvas helpers; every art URL and anchor |
| `scripts/sweep.ts` · `scripts/pg-check.ts` | Balance sweep; SQL check on PGlite |
| `tests/quick-scenarios.ts` | One set of pairing scenarios, run against the TS (`tests/quick.test.ts`) **and** the SQL (`scripts/pg-check.ts`) |

## Commands

- `npm run dev` — port **5309** (strict). The game is at `/games/war/`.
- `npm test` — vitest. Timeout is `testTimeout: 60_000` in `vite.config.ts` (this package does not use `scripts/vitest-load.ts`).
- `npm run build` — `tsc --noEmit` + vite build.
- `npm run sweep -- [n]` — balance tables ①–⑩ (list in `NOTES.md`). `MAPN=400 npm run sweep -- 0` runs only the map-balance part ⑧.
- `npm run pgcheck -- <pg folder>` — runs every migration on PGlite and checks the war SQL. `<pg folder>` has `@electric-sql/pglite` ≥ 0.4.
- E2E: `e2e/tests/games.ts` line `dir: 'war'`; `e2e/tests/war-pvp.spec.ts` (① room → map → reload + rejoin → resign ② the host is cut off, the guest hides and comes back meanwhile, the old host returns and stays guest ③ the host is cut off between the last battle tick and the result: the guest settles the battle ④ both away: the one who reloaded gives up and leaves the popup open, the other returns and plays on, the first comes back from the title); `e2e/tests/war-quick.spec.ts` (① two tabs: search → stop → pair → map → reload + rejoin → resign → rating line → ⚡ 다른 상대 찾기 → second game ② a forged `bye` does not fold an old game, folds a fresh one only through the server, and the sender's lone win is then refused ③ the loser is cut off at the last moment: gets the result from the winner who already left the room, or from the server when the winner closed the page; the address of a finished quick room opens the room list); `war-pvp-battle.spec.ts` only with `WAR_PVP_BATTLE=1` (`seed=5`: a battle comes first; the same cut in the middle of a battle). `e2e/tests/cut.ts` fakes a lost connection (`cut`), a hidden tab (`hide`) and a device clock that runs ahead (`skew`): **two tabs share one clock, so test anything that orders players by device time with `skew`**. The lobby ranking board is in `e2e/tests/lobby-wall-rating.spec.ts`.

## Dev URL flags

`?local=1` works only on localhost / dev builds. Everything else below needs it, except `room` and `lag`.

| Flag | Effect |
| --- | --- |
| `local=1` | No login, records on this device. Two tabs of one browser can play 1:1 (BroadcastChannel) |
| `seed=<n>` · `reset=1` · `coins=<n>` · `cat=1` | Fixed seed (solo, and the 1:1 matches this tab opens) · wipe local data · set coins · own the cat |
| `try=battle\|fort\|train\|fortdef\|traindef\|map` | Practice scene straight from boot |
| `terrain=field\|forest\|mountain\|river` · `fort=1` | For `try=battle`: terrain · enemy holds a fort |
| `diff=easy\|normal\|hard` · `capital=1` | For action scenes: difficulty · capital fort (`fort` / `fortdef`) |
| `side=0\|1` · `general=<zodiac\|cat>` | My side and general (art checks) |
| `room=<code>` | Open that 1:1 room (also without local) |
| `lag=<ms>` | Local channel delay |

In local mode `window.__war` = `{ game(), map(), reach(id), duel(), battle(), action() }`. `duel().botStep()` plays one AI move in a 1:1 game.

## Server

- Edge Function `supabase/functions/war-finish/index.ts`. Solo: `{rules, runId, log}` → reads `war_runs`, re-plays with `verifySolo`, calls `war_finish_verified`. 1:1: `{mode:'pvp', rules, room:'<code>:<no>', log}` → reads seed and players from `war_pvp_matches`, `checkPvpReport`, calls `war_pvp_report_verified`.
- Rules version: `WAR_RULES` = **7** in `config.ts`, must equal `_war_const().rules`. `WAR_RULES_OK` = [6, 7] (rules-6 solo saves replay with the old AI).
- **Bump `WAR_RULES`** (and `_war_const` in a new migration) whenever the same seed + inputs give a different result. That includes the enemy `MapAi` / `BattleAi` (war-finish re-plays them). It does not include `AutoAi` (its bits are recorded), drawing, or mission tables.
- `game_open:war` is closed by default (`shared/games.js` `open: false`).

Latest definition of each SQL object (`supabase/migrations/`):

| Object | File |
| --- | --- |
| Tables `war_profiles` · `war_runs` · `war_pvp_results`, `war_save`, `_cat_progress_war` | `156_war.sql` (header = contract) |
| `_war_const` | `20261207052538_war_rules7_ai.sql` |
| `war_start` · `war_load` | `189_require_open.sql` |
| Table `war_pvp_matches` (columns `quick_at` · `rated` · `rated_at` added by `20261225145711_war_quick.sql`) | `178_war_pvp_match.sql` |
| `war_state` · `war_pvp_open` · `_war_pvp_open` · `war_pvp_report_verified` (a disputed match adds 1 to `pvp_disputes` for both players, or for the one who changed his own claim) | `20261225145711_war_quick.sql` (header = the quick-match contract) |
| `_war_pvp_record` (daily missions count only for a player whose match was long enough, by the shared `_coin_play_ok` in the same file) | `20261226123930_war_late_coin.sql` |
| `war_pvp_void` (undo a match that only just opened; a host's void counts in `war_profiles.void_n` · `void_at`), `war_pvp_join` (a quick match can be joined for `quick_join_sec` 30 s only), `war_pvp_status` (how a match ended, for its two players), `_war_pvp_const` (+ `void_sec` · `quick_join_sec` · `proto`) | `20261225145711_war_quick.sql` |
| Quick match: `war_quick` · `war_quick_open` · `_war_rate`, view `war_rating_ranking`, columns `war_profiles.rating` · `rated_wins` · `rated_losses` · `rating_at` | `20261225145711_war_quick.sql` |
| Shared queue (시아탱크 uses it too — a change to it changes both games): table `quick_seeks`, `_quick_const` · `_quick_fits` · `_quick_seek` · `_quick_open` | `20261225145711_war_quick.sql` |
| Shared rating numbers `_rating_const` · `_rating_gain` · `_rating_tier` | `20261225121802_wall_quick.sql` |
| `war_finish_verified` · `_war_pvp_missions` | `20261208070407_war_missions.sql` |
| `pvp_disputes` · `_pvp_dispute_add` (service-only; shared with siege · tank · volleyball) | `20261224234417_pvp_disputes.sql` |
| `war_pvp_record_verified` (internal only) | `169_war_pvp_owed.sql` |
| `_war_pvp_settle` | `20261207073856_war_pvp_settle_wait_longer.sql` |
| `_war_pay_owed` | `20261217031117_coin_economy_limits.sql` |
| View `war_ranking` | `20261210133708_ranking_no_admin.sql` |
| Shared: `_mission_const('war')`, `_coin_min_sec('war')` = 30, `_character_price('cat')` = 80 | `git grep` the newest definition before editing |

## Invariants and gotchas

- **Determinism**: every sim is integer, 60 ticks/s, positions in FP (1/16 px), integer sine table `SIN1024`. No `Math.random`, `Date` or float trig in the rules. Randomness only through the seeded `Rng`. The browser and Deno must re-play bit for bit.
- Rules files follow Deno imports: relative paths with `.ts`.
- New AI behaviour goes behind `gen >= 2` (`aiGenOf(rules)`); gen 1 must stay bit-identical. `tests/human-ai.test.ts` pins it with fingerprints.
- `SoloOptions.aiActions` is a constructor option, never part of the setup, so a log cannot switch defenses to dice.
- Mid-game saves start with `['v', rules]` (`packSaved` / `unpackSaved`). A save of a version not in `WAR_RULES_OK` is not resumed. SQL `logChars` 600000 (on `jsonb::text`) pairs with client `LOG_CAP.json` 400000.
- 1:1 rooms pair only on equal `ROOM_VERSION` = `WAR_RULES × 100 + PVP_PROTO`. Change `PVP_PROTO` when the messages change without a rules bump — together with `_war_pvp_const('proto')` in a new migration, in the same push: `war_quick` refuses any other version ('old rules' → reload popup). `tests/quick-sql.test.ts` compares both with the newest migration (CI does not run `pgcheck`).
- 1:1 seed and players come from the server (`war_pvp_open` / `war_pvp_join`); war-finish ignores those fields in the request body.
- Drawing never changes the sim: lane stagger, cavalry falls, roof `PROFILE`, screen shake, flash, confetti, region flash and count-up are render-only. They are skipped under `prefers-reduced-motion`.
- Loading / drawing (2026-12-25): the map canvas draws only while the map screen is shown — `MapView.setActive(on)` (`mapview.ts`) stops / restarts its ticker. Solo: `app.ts` `show()` calls `mapView?.setActive(s === 'map')`. 1:1: `pvp.ts` turns it off when a battle or action view opens and on again in `closeView`. A new screen over the map, or a new way back to it, must call it, or the map stays frozen (or keeps drawing behind the battle).
- Keep writing emoji in code. `watchEmojiArt()` swaps them for `icon-*` pictures; it never touches inputs or `data-nobrand` text.
- `public/art/horse.png` stays PNG — `games/dungeon` imports it. Everything else there is `.webp`.
- `src/main.ts` line 1 must import `shared/canvas-guard.js` (`scripts/check-games.mjs` checks it).
- Playwright: no endless `transform` animation on a clickable element (the click never becomes stable). `.endbtn.glow` pulses its shadow, not its transform.
- Local 1:1: `pvpJoin` re-reads the match up to 10 × 100 ms, because the host tab's `localStorage` write can arrive after the `start` broadcast.
- **Never end a 1:1 game on a room message alone** (`refuse`, `bye`, or a new one). A game that ends without this device's report leaves the server match to the other side: a lone '내가 이김' settles into record, rating and coin 12 h later. Go through `WarRoom.dropGame()` — it folds only when `war_pvp_void` deleted the match (unjoined, or joined ≤ 30 s ago with no report of mine; `PVP_VOID_MS` = SQL `void_sec`). A server match this device opened or joined but will not play goes through `unuse`. Details: `NOTES.md` §3. `tests/rooms.test.ts` and the second test of `e2e/tests/war-quick.spec.ts` pin it.
- **A device takes another device's `start` only when it is not in a game, is ready, and both players are the room's two seats** (`WarRoom.applyStart` · `wanted`); otherwise it answers `refuse` and never joins the server match. `room.current` must always be the game on screen — `dropGame` asks the server about `current`, so a `start` taken mid-game would let a forged second match fold the real one without a report. Two cases wait instead of refusing: a repeated `start` of the match this device is already joining, and a sender who is not in the presence list yet (`holdStart`, 5 s; a held `start` that is given up is always refused, never dropped silently). Keep this guard when the start path changes (`tests/rooms.test.ts`).
- **A device that was away never plays on from its own record before asking** (hidden tab · lost connection · frozen ≥ 3 s, `pvp.ts` `back`): it is a guest until the opponent's `sync` arrives (`DuelSync.reask`), then stands behind that opponent (`WarRoom.standBehind(id, at)`, `at` = the answerer's own entry time carried in `sync`) — do not order the two by the presence list alone, it can be stale or empty right after a reconnect. No answer for 4 s → ask the server (`war_pvp_status`): only `'open'` (or `'claimed'` after < 1 min away, `CLAIM_TRUST_MS`) lets it go on alone. Playing on in a finished match reports a second result and turns the winner's record into `disputed`. Since the returning player no longer takes the host seat back, anything only the host does must also be done by a device that becomes host later (`settleBattle`), and a device that gives up must leave the room at once (`stopWaiting`). Flow: `NOTES.md` §3 'Coming back'.
- **연습 is never recorded** (2026-12-25): title `#drillBtn` (or 📖 하는 법 → `#helpDrill`) → `openDrills()` → `startDrill()` in the `// ---------- 연습 (처음 화면` section of `app.ts`. It runs the normal `startBattle` / `runAction` scenes with `drill` set and `game` still `null`: no `api.*` call, no run id, no `localStorage` write for the scene, and the only end callback is `endDrill`. `doAct` and `finishGame` also return while `drill` is set. Keep it that way — `tests/drills.test.ts` scans that section for server / record calls (keep the section header text). `BattleHooks.practice` stops a practice battle from marking the first-battle hint as seen or starting on 🤖 자동. The dev flag `try=` (`practice()`) is a separate path; `try=map` starts a real local game and is deliberately not in `DRILLS`.
- A battle can be disposed while its first-battle hint is still up (연습 그만하기 from the pause popup, which sits outside `#battle`). `showHint` in `battle.ts` therefore registers its own clean-up in `off`: `dispose()` clears the 15 s timer, removes the `pointerdown` listener and hides `#bHint` **without** calling `done` — otherwise the disposed battle's '전투 준비!' banner, sound and draw loop start later on another screen. Anything else a `Battle*` view schedules (timers, listeners outside `bind`) must be pushed to `off` the same way.
- Title menu: `#pvpBtn` and `#drillBtn` share `.menu .pair`, one row on screens up to 520 px high, so the menu is no taller than before the practice button. The practice label is `#drillTag` inside `#battle` (under `.bhint`); action drills write it as the second line of `#aTitle` instead, because a floating tag would cover the hero on the wall in 요새 지키기.

## Quick match (빠른 대전) — rules to keep

Flow and messages: `NOTES.md` §3. Contract: the header of `20261225145711_war_quick.sql`.

- **SQL pairs, TS mirrors.** `war_quick` → `_quick_seek` is the only thing that pairs real players. `_shared/quick.ts` is the same state machine for `?local=1` and tests. They are kept equal by **one scenario set run against both** (`tests/quick-scenarios.ts`: vitest → TS, `npm run pgcheck` → SQL). Change both and add a scenario; waits in a scenario must stay far from a boundary (the SQL run uses the real clock).
- Numbers live twice on purpose and `npm run pgcheck` compares them: `_quick_const()` = `QUICK_*` (`_shared/quick.ts`) + `PAIR_WINDOW` · `PAIR_WIDEN_MS` (`_shared/rating.ts`), `_quick_fits` = `pairFits`, `_rating_gain` = `ratedAfter`. The screen's own numbers must stay inside the server's: `QUICK_POLL_MS × 3 < staleMs`, `QUICK_MEET_MS + 2 polls < meetMs` (`_shared/quick-search.ts`; also checked).
- **A quick game is an ordinary 1:1 match with `war_pvp_matches.quick_at` set, and only `war_quick_open` sets it.** `war_pvp_open` (rooms, invite links) passes null, so a room game is never rated and nobody can pick a rated opponent. `quickServer` opens only the paired code, peer and seat; the server checks the same in `_quick_open`.
- **Rating changes only in SQL, in `_war_pvp_record`, right after the match went into the win / loss record** (`_war_rate`): winner +g, loser −g (`_rating_gain`, 16 between equals, never below 0). So a resignation or a disconnect is a rated loss; a draw or a disputed match changes nothing; a match only the winner reported is rated when it is settled (about 12 h later). The same two players are rated 10 times a KST day (`_rating_const().pairPerDay`), later games write `rated = {"skip":"pair"}`. `rated` is `{"by": [[blue before, after], [red before, after]]}` — by seat, never a user id.
- **해피코인 are untouched**: a quick game pays exactly what a room game pays (`war_pvp_record_verified`, 1 coin, same limits). Rating never pays.
- `war_quick` with `p_how` `'stop'` / `'rest'` skips `_require_open` on purpose (a closed game must still let a player leave the queue); searching and `war_quick_open` call it first.
- Client rules (`pvp.ts`): a new search always sends `stop` first; a hidden tab **rests** (`rest`) so no game starts while nobody looks, and `pagehide` stops; a quick room (`quickCode`) is never put in the room list — `roomsFrom` also drops such codes (`isQuickCode`: `q` + 20 hex) from anyone — and its waiting room is never drawn; the game puts `?room=<code>` in the address (reload → rejoin, `SavedMatch.quick`) and removes it at the end, and opening the address of a finished one shows the room list; the result buttons are 나가기 / ⚡ 다른 상대 찾기 (no 한 판 더 — a rematch would be a chosen opponent).
- `{t:'bye', from}` is a room message used only in quick rooms (the player who gives up while meeting tells the other, who fails the pair at once instead of waiting 12 s; if the other's game had already opened it folds only after the server voided the match — `dropGame`, see 'Never end a 1:1 game on a room message alone'). Old tabs never enter a quick room, so `PVP_PROTO` did not change. Any message both room kinds must understand still needs a bump.
- Ranking: view `war_rating_ranking` has the same columns as `wall_rating_ranking` (the lobby reads both with `getRatingRanking`); admins are left out through `rank_profiles`, their rating still moves.
- Local mode keeps the queue in IndexedDB (`siawar-quick`, a write transaction = the lock) so two tabs pair; it has no blocks and no per-day caps.

## Ship together

- Rule change: `_shared/war/*` + `WAR_RULES` + new migration with `_war_const` + deploy `war-finish` + this game's build. Old tabs get 'old rules' (409) and a reload message.
- Mission table change: `_shared/war/missions.ts` + the shared `_mission_const` row.
- New prop art: file in `public/art/` + entry in `src/assets.ts` (+ `ASSETS.md`).
- Site wiring lives outside this folder: `shared/games.js` (group 가로본능, channel `war-lobby`), `shared/ranking-dialog.js` (tab '⚔️ 대전', modes `pvp` · `rating` · `hard`), `shared/characters.js` `CHARACTER_GAMES`, `.github/workflows/deploy.yml`, `e2e/tests/games.ts`, `shared/audio/bgm/war/`.
