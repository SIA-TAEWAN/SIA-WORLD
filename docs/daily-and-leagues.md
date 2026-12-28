# 오늘의 도전 · 퍼즐 주간리그 · 도전장

Read this when you touch a game's daily run, the puzzle weekly league, or the 1:1 도전장 — or a `*_finish_verified` of a game that takes part in one of them (each has a branch there that must survive a redefinition).

The 카지노 주간리그 is in `docs/card-games.md`.

## How a special run is kept apart

All three work the same way: a start RPC inserts a normal row into `<game>_runs` with a marker column (`daily` = day, `league` = week, `duel` = id); the game's **unchanged** `*-finish` Edge Function re-plays it; the latest `<game>_finish_verified` sees the marker and sends the result only to `_daily_record` / `_pleague_record` / `_duel_record`.

- A league or duel run gives no stars, best, progress, weekly board, missions or per-play 해피코인. `_mark_play` still records it as a finished play (weekend event).
- A daily run gives no stars, best, progress or weekly board either, but it **does** pay the per-play 해피코인 (`_grant_sia_coin`, same limits) and counts for the 하루 미션 like a normal run (every daily game's latest finish does both; 카드배틀's coin is per cleared act as in its other modes).
- When you redefine a `<game>_finish_verified`, start from its latest definition so these branches are not lost (`migration-reviewer` checks this).

## 오늘의 도전 (daily)

`082_daily.sql` + `shared/daily.js`.

- **Entry buttons are hidden since 2026-12-10**: `DAILY_ON = false` in `shared/daily.js` and the `.daily-entry` rule at the end of `shared/theme.css`. 시아레이스 is not affected (its daily is the game). To turn it back on, remove that CSS rule, set `DAILY_ON` to true and widen `_daily_top_games()` together.
- Tables / functions: `daily_scores`, internal `_daily_record` (score is always "higher is better"), `daily_today()`, `daily_ranking(game, day)`.
- Client: `dailyTodayStrict` for runs that record to the server; `dailySeed` / `dailyPick` build the day's conditions from the date string on every device.
- Games (`_daily_games()`, latest `20261208034706_daily_missions_shared.sql` = `DAILY_GAMES`): running · survival · charge · finger · defense · card · block · swipe · fruit · ace · walk. A new game joins by adding itself to both.
- Each game records only from its own server-validated result; daily runs give no stars / unlocks / stage records.
  - race · survival · charge · finger · defense: `083`–`087` migrations.
  - block · swipe · fruit (`20261207020549_daily_more_games.sql`): `<game>_daily_start()` stores the run with the day's shared seed `_daily_seed(game, day)`; the finish returns `daily { day, best, place, total, improved, late }`.
  - ace (`20261208033418_ace_daily_missions.sql`): endless mode on 보통 with the day's ship (`_ace_daily_ship`, same as `dailyPick`) and seed; `ace_daily_start()` / `ace_daily_today()`.
  - walk (`20261208032947_walk_daily_missions.sql`): an endless course from the day's seed, no life cost; `walk_daily_start(character, rules)`.
- Ranking: '오늘의 도전' button at the end of the ranking dialog's `.amodes` / `.wmodes` rows.
- 1위 보상 (`20261207020550_daily_top_reward.sql`, limits in `20261217031117_coin_economy_limits.sql`):
  - pg_cron `sia-daily-top` at 00:10 KST pays the previous day's 1st (score desc, then earliest `best_at`) 50 해피코인 per daily game into `daily_top_rewards` (one row per game + day). After that `_daily_record` returns `late` and no longer records that day.
  - Only the dailies shown on screen are paid: `_daily_top_games()` = running only while `DAILY_ON` is false.
  - Only on days with `_prize_min_players()` = 3 or more non-admin players, counting only records made before `_daily_top_cutoff(day)` (the next day 00:10 KST).
  - Only accounts whose new-account reward lock was clear at that day's cutoff (`_reward_lock_at(user, _daily_top_cutoff(day))`, not at settle time — the settle re-looks at 3 days) are counted and paid: the best record among them gets the prize (`20261224234105_sec_coin_lock.sql`).
  - The lobby shows unseen rewards once (`daily_top_notices()`, `shared/daily-top.js`).

## 퍼즐 주간리그 (pleague)

`20261207094056_puzzle_league.sql` + `shared/puzzle-league.js`. Check: `node --experimental-strip-types scripts/pg-puzzle-league.ts <pglite folder>`.

- Screens from the same module: lobby banner · prize notice (through `shared/rewards.js`), the 🧩 퍼즐리그 tab in `shared/ranking-dialog.js`, and the in-game home card · one-attempt confirm · result line (loaded at runtime by the puzzle games).
- A week is Mon 00:00–Sun 24:00 KST. Tables `pleague_weeks` · `pleague_entries` · `pleague_prizes`.
- **시아과일 is out of the league** (`20261224234106_sec_fruit_league.sql`: its score is the device's claim, only bounded): `_pleague_games()` no longer has it, so it is never picked, the admin cannot pick it and `puzzle_league_start('fruit')` raises 'bad game'. A fruit week that was already running with entries when this shipped stays fruit: nobody new can start (the start buttons are hidden for `old` games and 'bad game' has its own wording), places are recorded, and **`_pleague_settle` pays no prize for a week whose game is not in `_pleague_games()`** (unverified scores). Past fruit weeks keep their rows; `PUZZLE_LEAGUE_GAMES.fruit` stays in `shared/puzzle-league.js` with `old: true` for showing them.
- The week's game — pang · block · box · swipe · traffic · hive · bls — = hash of the week date (`_pleague_pick`), never last week's game, closed games (`game_open:<id>` false) skipped.
- Admin `set_puzzle_league_game` (with `puzzle_league_admin_info`; the picker is on the operator page (other repository elemental-knights, `docs/admin/index.html`, 해피월드 menu), names and arguments are a contract with it): auto | off stay in `app_settings 'puzzle_league_game'`; a picked game is this week only and only before anyone has started ('league started').
- Same board for everyone: stage ranges pang 11–120 · box 11–60 · traffic 11–100 · hive 11–120 · bls 11–100 (`_pleague_stage`, latest `20261215051434_bls.sql`; no unlock needed) and the seed `_daily_seed('pleague:<game>', week)`.
- **One attempt per player per week** (owner):
  - `puzzle_league_start(game)` creates the run in `<game>_runs` (`league` = week) and the `pleague_entries` row. box / traffic / hive / bls runs are `test = true` so their unchanged finish functions re-play the run's stage.
  - A second call raises 'league played', except box / traffic / hive / bls return the same unfinished run (`resume`, time keeps running).
  - Abandoned = attempt used, no record. `puzzle_league_forfeit(game)` ends it without a record (traffic calls it when the hearts run out, so the run can't be resumed with fresh hearts).
- The finish returns `league { recorded, score, timeMs, moves, place, total, late }`.
  - Score games: block · swipe · pang record the server's re-played score (pang also when the stage is lost). (A fruit league run started before the removal still records when its checks pass.)
  - box · traffic · hive · bls: time = server time from start to finish; ties → fewer steps / taps / turns, then earlier.
- Settlement: pg_cron `sia-pleague-weekly` Mon 00:20 KST → `_pleague_settle_due()`: admins excluded, 200 · 100 · 50 to `wallets.sia_coins` (only with 3 or more ranked players whose reward lock was clear when the week ended — `_reward_lock_at(user, _league_week_end(week))`; a locked account in the top 3 keeps its place but gets no prize, and the prize is not passed down), `pleague_prizes` (shown once via `puzzle_league_notices`), counted in `_ach_stats` coins and in `league_wins` / `league_top3` together with the casino league.

## 도전장 (duel)

`20261210091849_duel.sql` + `shared/duel.js`. Check: `node --experimental-strip-types scripts/pg-duel.ts <pglite folder>`.

- A 1:1 asynchronous match on the same board between two players: block · swipe · pang (`_duel_games`, latest `20261224234106_sec_fruit_league.sql`; the send list in `shared/duel.js` is `DUEL_GAMES` without the `old` rows). 시아과일 was removed (device-claimed score); fruit duels already sent can still be played.
- Not to be confused with 엘리멘탈 듀얼 (`games/hduel`, SQL prefix `hduel_`), which is a game.
- Lobby card and result notices are mounted by `mountDuel` at the end of `shared/rewards.js`; the game side is loaded at runtime via `loadDuel` / `takeDuelParam` in each game's `src/net/world.ts`.
- `duel_create(game, to)` picks the seed (pang also a stage 11–120, no unlock needed) and stores a `duels` row (from / to sides: run, started, finished, score, seen). Limits: not yourself, one pending duel per pair + game (either direction), 5 pending sent per player, `_require_open`, and **not while either player blocks the other** (`duel blocked`).
- 차단 (`docs/lobby.md` 문의 · 신고 · 차단): `duel_create` and `_duel_outcome` are redefined in `20261225090732_support_block.sql`, which also adds `duels.void_at`. `block_user` sets it on every pending duel the blocked person sent that the blocker has not started. A duel with `void_at` is **void whatever was played** and gives no notice to either side, so 'void' now has two meanings: nobody played before the deadline, or voided by a block (the sender may have played; the finish still records the run and shows '⌛ 무효'). Check: the last section of `scripts/pg-support.ts`.
- `duel_start(id)` = one attempt per side ('duel played'); inserts the run with `duel` = id. The finish returns `duel { recorded, late, result, me, them, opponent … }` (fruit: a failed check = 0, pang: a lost stage still scores).
- **No 해피코인 or reward of any kind** (owner — so two friends can't farm each other); not in rankings or achievements.
- Outcome is computed on read (`_duel_outcome`, no cron):
  - `void_at` set → void (above), before anything else;
  - a side is done when finished, or started and unfinished for 3 h / past the deadline (= 0);
  - both done → higher score wins, equal = draw;
  - after 3 days (`expires_at`) the side that never started forfeits; neither = void.
- The opponent's score stays hidden until my side is done.
- `duel_notices()` shows each finished duel once per side; `duel_list()` = received · sent (pending) · recent + 승패무; `duel_users()` = everyone but me (admins too).
- Game screens open with `?duel=<id>`: confirm (one attempt) → start → result line `duelResultEl`. `?local=1` has no duels.
