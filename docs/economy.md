# 해피코인 economy

Read this before you add or change anything that pays, spends or counts 해피코인 (`wallets.sia_coins`).

**해피코인 1개 = 100원 값 (owner 2026-12-17) — treat every payout as money.**
Run the `economy-reviewer` subagent on a PR that touches this area.

## Ground rules

- A play is paid only from a server-verified result: a `*-finish` re-play, a `*-action` computed on the server, or the SQL range / time checks of the documented exceptions.
- `sia_coin_logs` means **"one finished play"**: per-play coins, play counts, the 15 s / 100-a-day limits and weekend / event judging read it. Rewards that are not a play (attendance, weekend, events, missions, league prizes, gifts, invites) add to `wallets.sia_coins` directly and never write `sia_coin_logs`.
- Every payout locks the wallet row first (`for update`) and is keyed so it can be paid once (run / day / week / mission / batch).
- A new reward table must be added to the coins sum in `_ach_stats` (latest: `20261225041238_hive_achievements.sql`), and a mission table also to `_mission_cleanup`.
- **A new way to pay or spend 해피코인 must show up in the player's coin history**: `my_coin_history` · the lists in `scripts/check-coin-sources.mjs` · the wording in `shared/coin-history.js` change together (코인 내역 below; `check-shared.sh` fails on a function that changes `wallets.sia_coins` and is not listed).
- Achievements pay nothing: `check_achievements()` only inserts into `user_achievements` (a title the player may wear, `set_title`). Per-game ones are rows of `_ach_defs()` over a value the server already keeps (e.g. 시아벌집 `hive_cleared` = `hive_profiles.stage − 1`; check `scripts/pg-hive-ach.ts` compares the wallet before and after).
- A new reward that needs no verified play must check `_reward_lock`.
- Weekly leagues and the daily 1st prize pay only when `_prize_min_players()` = 3 or more non-admin players are ranked, **counting and paying only accounts whose reward lock was clear when that day / week closed** (`_reward_lock_at(user, time)` — the daily cutoff or `_league_week_end(week)`, not the time of the settle run, because settles re-run for 3 days / 3 weeks; `20261224234105_sec_coin_lock.sql`; the ranking itself still shows everyone). `_reward_lock_at` mirrors `_reward_lock` (3 days, 10 plays, same games left out) — change both together; `scripts/pg-sec-accounts.ts` compares them. League: a locked account in places 1–3 gets nothing and its prize is not passed down. Daily 1st: the best record among unlocked accounts gets it.
- Admins are left out of every ranking and settlement.

## Per-play coin — `_grant_sia_coin(user, game, ref)`

Latest: `20261224234105_sec_coin_lock.sql`. Checks: `node --experimental-strip-types scripts/pg-coin-limits.ts <pglite folder>` · `scripts/pg-sec-accounts.ts`.

- 1 coin per finished play, at most 100 a KST day, 15 s since any other coin.
- A play is paid only if its run lasted `_coin_min_sec(game)` of server time, and that time is also the gap to the previous coin of the same game. A too-short play is neither paid nor marked.
- **Games the server does not re-play** (`_coin_unverified_games()`: survival · defense · dodge · fruit · openvillage 알바 · ace3d · edungeon · ebell — the same list `_reward_lock` leaves out of its play count) **pay no per-play coin while the account's `_reward_lock` is set**; the play is still recorded in `play_marks`. A new account must first unlock with 10 plays of re-played games + 3 days.
- `_coin_min_sec` (latest: `20261227093000_ebell.sql`):

  | Seconds | Games |
  |---|---|
  | 20 | walk · charge · finger |
  | 30 | bubble · war · ace · block · swipe · siege · fruit |
  | 60 | survival · defense · hduel · ace3d · edungeon · ebell · dodge (a lost run; a win or a 1:1 needs `minWinSec` of `_dodge_const`; coins of dodge are 60 s apart either way) |

- `_coin_play_ok` looks the run up from the ref (`run:<id>`); a new run-based game adds a row there. walk · bubble also need that much re-played game time. War 1:1 (`20261226123930_war_late_coin.sql`) counts from when both joined to when the **first** result arrived (`war_pvp_matches.claim_at`), never to when it was recorded: a result only the winner sent is recorded 12 hours later. A loser who sent his own result is measured to that one, and once the match row is gone (3 days) nothing is paid. The daily missions of a war 1:1 ask the same function per player.
- 시아서바이벌 · 시아디펜스 have no re-play (`20261217070732_survival_defense_coin_time.sql`, check `scripts/pg-survival-defense-coin.ts`): one coin per real 60 s of the same game; their refs are not `run:` so `_coin_play_ok` passes and each finish keeps its own 60 s test. A run enters the daily missions only if the server-measured time is at least run time / max speed (2) − 3 s (latest `survival_finish` · `defense_finish`: `20261217070733_survival_mission_time.sql` · `20261217070734_defense_mission_time.sql`).
- No coin: 백발백중 (`target`); a volleyball 1:1 the opponent left within 30 s of `live_at`; a war 1:1 shorter than 30 s (no missions either); a roulette spin whose bets pay on every result.
- `_walk_pay_owed` · `_bubble_pay_owed` · `_war_pay_owed` skip too-short runs.
- `knights_pay` answers `ok:false, reason:'ref'` when an order number is reused with a different amount (`20261224234105_sec_coin_lock.sql`). Games that pay differently: 엘리멘탈 나이츠 키우기 pays only its five daily missions, 1 coin each, capped at 5 a KST day in `idle_commit` (no `sia_coin_logs` → `plays: []`). 엘리멘탈 나이츠 never pays; it **spends** 해피코인 through `knights_wallet` / `knights_pay` (check `scripts/pg-knights-coin.ts`, `games/knights/CLAUDE.md`). 엘리멘탈 소환사 never pays either; it **spends** 해피코인 inside `hsummon_commit` through `_spend_sia_coin` (no `sia_coin_logs` → `plays: []`; check `scripts/pg-hsummon.ts`, `games/hsummon/CLAUDE.md`). Stage games (box · hive · bls · traffic …) pay 1 per first clear (their own `CLAUDE.md`). 엘리멘탈 나이츠: 원소의 심연 pays 1 for a run of 60 s or more with 10 or more kills (`edungeon_commit`, latest `20261227090000_edungeon_season.sql`); 엘리멘탈 나이츠: 멈춘 종 pays 1 for the first clear of a zone and for a boss win (`ebell_finish`, latest `20261227100000_ebell_challenge_clear.sql`) — both through `_grant_sia_coin`.

## New-account reward lock — `_reward_lock(user)`

`20261217065157_new_account_reward_lock.sql` (owner 2026-12-17, against farming coins with many accounts); latest `_reward_lock`: `20261227093000_ebell.sql`. Check: `node --experimental-strip-types scripts/pg-reward-lock.ts <pglite folder>`.

- Returns null, or `{ plays, needPlays, needDays, unlockAt }` while an account created after `_reward_lock_from()` (the deploy time; older accounts and admins are never locked) is younger than 3 days **or** has fewer than 10 finished plays.
- Finished plays = `sia_coin_logs` ∪ `play_marks`, one per game + ref. Plays of games the server does not re-play are not counted: survival · defense · dodge · fruit · openvillage · ace3d · edungeon · ebell.
- While locked, the coins that need no real play are held back:
  - `claim_attendance` pays 0 해피코인 (streak, 칩 · 냥 unchanged; returns `locked` once a day),
  - `weekend_event` does not grant (returns `locked`; paid on a later call in the same weekend once unlocked),
  - `community_event_claim` raises 'reward locked',
  - invite rewards wait (below).
- Per-play coins and missions of re-played games are not locked. The daily missions counted from device-reported stats — survival · defense (`_mission_add`) and fruit incl. 수박 팡 (`_fruit_mission_add`) — pay 0 while locked: the mission still counts as done and the result carries `locked: true`; `mission_today` and `fruit_missions()` carry the same flag for the home card (`20261225025137_lock_notice_firsts_disputes.sql`). Per-play coins of the games the server does not re-play **are** held back (`_grant_sia_coin`, above), and so are the ranking prizes (weekly leagues, daily 1st).
- Wording: `rewardLockText` in `shared/attendance.js` (attendance · weekend · invite cards).
- **What the player is told** (`20261225025137_lock_notice_firsts_disputes.sql`, check `scripts/pg-lock-notice.ts`): `my_reward_lock()` (read-only, `auth.uid()` only, no argument) returns the caller's own `_reward_lock` value or null. The lobby reads it after attendance and shows `rewardLockNotice` (`shared/attendance.js`) in `#w-lock` inside the 🌟 해피코인 fold while locked: the unlock condition with progress, what is not paid meanwhile, and that the eight games' plays don't count (the count in that wording follows `LOCK_SKIP_GAMES`). The mission cards of survival · defense (`MISSION_LOCK_TEXT` in `shared/missions-ui.js`) and fruit (`games/fruit/src/ui/missions.ts`) show one line when the server says `locked`. dodge · ace3d · openvillage · edungeon · ebell have no mission card, so only the lobby tells them. Keep the game list in `LOCK_SKIP_GAMES` (`shared/attendance.js`) equal to `_coin_unverified_games()`.
- PGlite checks that sign users up should back-date `profiles.created_at` (see `scripts/pg-weekend-ach.ts`).

## Attendance and weekend event

- Attendance (`20261207020547_attendance_coins.sql`, `claim_attendance`): 10 해피코인 a KST day + 100 on every 7th day of a streak. Card: `shared/attendance.js`.
- Weekend event (`20261207020548_weekend_event.sql`, `weekend_event()`): Sat–Sun, one game, one finished play → 100 (once a weekend). Judged from `sia_coin_logs` / `character_play_counts` / `play_marks` (no per-game hook).
- The weekend game rotates weekly over the **open** games in `_weekend_games()` (latest: `20261223080556_hduel.sql`; 키우기 games, 해피에이스 3D, 엘리멘탈 나이츠: 원소의 심연 and 엘리멘탈 나이츠: 멈춘 종 are not in it), skipping matgo and casino (`_weekend_auto_pick`, `20261224040137_weekend_skip_card_games.sql`), or is set by the admin (`set_weekend_game`: auto / off / id, `app_settings.weekend_game`). A new game with per-play 해피코인 joins with a row there — id, its `sia_coin_logs` ids, order (해피에이스 3D did not: device-reported results, `games/ace3d/CLAUDE.md`).
- Banner: `shared/weekend.js`, mounted by `shared/rewards.js`. The game picker (`weekend_admin_info` · `set_weekend_game`) is on the operator page (other repository, `docs/admin/index.html`). Check: `scripts/pg-weekend-ach.ts`.

## 함께 이벤트 (community event)

`20261210091828_community_event.sql` + `shared/community-event.js`. Check: `node --experimental-strip-types scripts/pg-community-event.ts <pglite folder>`.

- Everyone fills one goal together. One row of `community_events` (id, name, `from_day` / `to_day` / `claim_until` KST inclusive, `goals` / `rewards` jsonb, `min_gifts`, `day_cap`) is one event.
- First event `xmas2026`: 12/10–12/31, claim until 1/7, goals 400 · 1000 · 1800 → 30 · 50 · 100.
- Tune or add an event with a new migration that updates / inserts that row only.
- A gift = one finished play judged like the weekend event (`sia_coin_logs` + `play_marks` for the `_weekend_games()` ids; a late coin whose `play_marks` row is earlier is not counted again), admins excluded, at most `day_cap` per person per KST day (`_community_gifts`).
- `community_event_status()` → events running, or ended with something left for me to claim (total, tiers, mine, claimed, top 5 nicknames).
- `community_event_claim(event)` pays every reached, unclaimed tier at once if I have `min_gifts`+ (wallet row locked, `community_event_claims` PK (event, user, tier)); counted in `_ach_stats` coins.

## 하루 미션 (daily missions)

Shared framework: `20261207085547_puzzle_missions_cleanup.sql`. Check: `node --experimental-strip-types scripts/pg-missions.ts <pg folder>`.

- Games in the framework (`_mission_const`, latest: `20261223080556_hduel.sql`): pang · swipe · box · traffic · ace · walk · card · hive · race · charge · finger · tower · twelve · wall · war · siege · tank · bubble · dungeon · yokai · volleyball · survival · defense · bls · hduel.
- Own mission tables, same idea: 시아블록 (`block_missions.coins`, `games/block/CLAUDE.md`), 시아과일 (`fruit_missions.coins` + `melon_coins`: 수박 팡 5 a pop, 3 a day; `games/fruit/CLAUDE.md`), 엘리멘탈 나이츠 키우기 (`idle_coin_days`).
- No missions: 마을 · 집사 · 오픈빌리지 · 피구 · 해피에이스 3D · 엘리멘탈 나이츠 · 엘리멘탈 소환사 · 엘리멘탈 나이츠: 원소의 심연 · 엘리멘탈 나이츠: 멈춘 종 · 맞고 · 카지노.
- Pieces:
  - table `game_missions (user_id, game, day, stats, done, bonus, coins)`;
  - `_mission_const(game)` — pool · stats · max-stats, generated from `supabase/functions/_shared/<game>/missions.ts`, which uses `_shared/missions.ts` `makeTable`;
  - `_missions_of(game, day)` — one easy / normal / hard per KST day by `_block_fnv('<game>-mission:<day>:<tier>')`;
  - `_mission_add(game, user, stats)` (latest `20261224234105_sec_coin_lock.sql`, as is `_fruit_mission_add`) — called only from that game's `*_finish_verified` (server-verified runs), wallet row locked first;
  - `mission_today(game)` for the card (latest `20261225025137_lock_notice_firsts_disputes.sql`: adds `locked` while the reward lock holds this game's mission coins).
- Pay: 10 per mission + 20 when all three, max 50 a day per game. Mission coins of all games together stop at `_mission_day_cap()` = 150 a KST day (`_mission_day_left`; the mission still counts as done, the result carries `capped`).
- Games whose stats come from the device pay half (`_mission_pay`): survival · defense 5 + 10, fruit 5 · 10 · 수박 팡 5.
- Exceptions to "verified runs only": 시아서바이벌 `survival_finish` and 시아디펜스 `defense_finish` have no re-play and count only values their SQL already range-checks (owner 2026-12-08: all server-checked games get missions, casual anti-cheat).
- Verified finishes take a trailing `p_stats`. 카드배틀 sends cumulative stats per act upload and SQL counts only the increase via `card_runs.mission_stats`.
- Screen: `shared/missions-ui.js` (bundled at build time: `missionsHtml`, `createMissionStore`, `renderHomeMissions`) on the home / map and result, toast during play (`createMissionWatch` in `supabase/functions/_shared/missions.ts`; block · fruit have their own in `src/ui/missions.ts`). `?local=1` keeps progress on the device (`addRun`).
- A new game joins with: a `_shared/<game>/missions.ts` table, a `when '<game>'` row in a redefined `_mission_const`, and a `_mission_add` call in its verified finish.
- Cleanup: pg_cron `sia-mission-cleanup` (19:45 UTC = 04:45 KST daily) runs `_mission_cleanup(35)`: rows of `block_missions` · `fruit_missions` · `game_missions` older than 35 days (KST) are deleted after their coins (fruit: `coins + melon_coins`) are added to `mission_coin_totals (user_id, game, coins)`. `_ach_stats` coins = remaining mission rows + `mission_coin_totals`, so achievements don't drop.

## 관리자 해피코인 보내기 (admin gift)

`20261217082758_admin_coin_gift.sql` (owner 2026-12-17). Check: `node --experimental-strip-types scripts/pg-coin-gift.ts <pglite folder>`.

- Sent from the operator page (other repository, `docs/admin/index.html`, 해피월드 menu); the lobby has no send form.
- `admin_send_coins(user | null = everyone but admins, coins 1–1000, memo ≤ 60, batch uuid made by the screen)` — the same batch again pays nothing and returns `again`.
- Adds straight to `wallets.sia_coins` (wallet row locked); **not** in `_ach_stats` coins — a gift is not earned.
- One `coin_gifts` row per receiver (`batch` = one send; RLS, no client access). `admin_coin_gifts(limit)` = recent sends for the admin list.
- `coin_gift_notices()` shows each gift once in the lobby (`shared/coin-gift.js`).

## 친구 초대 (invite event)

`20261218004232_invite_event.sql` + `shared/invite.js` (owner 2026-12-18); latest `_invite_settle`: `20261218035941_review_2026_12_18.sql`. Check: `node --experimental-strip-types scripts/pg-invite.ts <pglite folder>`.

- My link = lobby address + `?inv=<code>` (`invite_codes`, made on the first `invite_status()`).
- The lobby stores the code (`rememberInvite`, `localStorage` `sia:inv`), opens the sign-up screen and calls `invite_accept(code)` right after `signUp`.
- Accepted only for a profile younger than 24 h that was never reset, not an admin, not yourself, once per account; 'invite full' when the inviter already has 5 (paid + waiting; `invite_codes.paid` never goes down).
- Inviter 50 · invitee 100 해피코인 (`_invite_const`), paid to both together by `_invite_settle` (inside `invite_status()`, whichever of the two opens the lobby) **only once the invitee's and the inviter's `_reward_lock` are clear** (3 days + 10 verified plays).
- Not in `_ach_stats` coins.
- Lobby card (`#invite-slot`, `inviteCard` · `inviteNotice`): the count, who is waiting, the copy-link button.

## 코인 내역 (coin history)

`20261225090507_coin_history.sql` + `shared/coin-history.js` (lobby 🌟 해피코인 fold → 📒 코인 내역, `docs/lobby.md`). Checks: `node --experimental-strip-types scripts/pg-coin-history.ts <pglite folder>` · `node scripts/check-coin-sources.mjs` (part of `scripts/check-shared.sh`).

- Read-only: a player sees, by date, when and why 해피코인 came in and went out over the last 30 KST days (today included). Nothing here pays or spends, and no pay / spend function was changed for it.
- `my_coin_history()` — no argument, `auth.uid()` only (`need login` without one), `stable` + `security definer`, granted to `authenticated` only. It never creates a wallet row.
- Returns `{ balance, days: 30, from, to, got, spent, more, rows }`. A row is `{ d, k, c, g?, n?, r?, t? }`: `d` KST date, `k` kind, `c` coins (+ received, − spent, never 0). Rows are sorted by date descending, then in the order of the table.
- `got` / `spent` are the sums of the whole window. Spends are one row each, cut at the newest 200 (`more: true`; `spent` still counts all of them).
- **No row carries another player's id or nickname** (an invite row has only the amount and the side).

| `k` | Function that pays / spends | Read from | Extra values |
|---|---|---|---|
| `attend` | `claim_attendance` | `attendance_logs.sia_bonus` (everything attendance paid that day: 10 + 100 on a 7th streak day, 0 while reward-locked) | `n` streak |
| `gift` | `admin_send_coins` | `coin_gifts.coins`, one row per gift | `t` memo (when not empty) |
| `invite` | `_invite_settle` | `invites.inviter_coins` (summed per day) · `invitee_coins` | `r` `inviter` (+ `n` friends that day) / `invitee` |
| `event` | `community_event_claim` | `community_event_claims.coins`, summed per event and day | `t` event name |
| `weekend` | `weekend_event` | `weekend_claims.coins` | `g` game |
| `league` | `_league_settle` | `league_prizes.coins` (카지노 주간리그) | `n` place — no game |
| `pleague` | `_pleague_settle` | `pleague_prizes.coins` | `g` game · `n` place |
| `top` | `_daily_top_settle` | `daily_top_rewards.coins` | `g` daily-top name (`running` for 시아레이스) |
| `mission` | `_mission_add` · `_block_mission_add` · `_fruit_mission_add` · `idle_commit` | `game_missions.coins` · `block_missions.coins` · `fruit_missions.coins + melon_coins` · `idle_coin_days.coins` (that day's total per game) | `g` game |
| `play` | `_grant_sia_coin` | `sia_coin_logs.amount`, summed per day and game | `g` `sia_coin_logs.game` · `n` plays |
| `spend` | `_spend_sia_coin` (the only way to spend) | `sia_coin_spends.amount`, one row per spend | `g` where · `r` ref |

- The date is the KST day the coins reached the wallet: a prize, a daily-top reward, an invite or a gift is dated by its settle / send time, not by the day played. Mission and attendance rows use their `day`.
- Why 30 days: mission rows are deleted after 35 days (`_mission_cleanup`); every other record table is kept, so a 30-day window is always complete.
- Not in the history:
  - admin test fills — nine game functions set an **admin** account's wallet to 10,000 when it enters the game (`card_state` · `charge_profile` · `defense_profile` · `finger_profile` · `nyang_commit` · `survival_profile` · `tower_state` · `twelve_commit` · `village_commit`); that is an overwrite, not income, so an admin's history does not add up to the wallet;
  - the one-off 20 % refund of `175_coin_discount.sql`, which lowered `sia_coin_spends.amount` in the same statement, so the spend rows already show the new prices.
- Rows of a deleted character are gone with it. `invites` rows also go when the *other* side's character is deleted, so an inviter's +50 line can disappear while the coins stay.
- `sum(rows.c)` equals `wallets.sia_coins` for an account whose every coin event is inside the window and `more` is false. `scripts/pg-coin-history.ts` checks exactly that on a fresh account after running the real pay / spend function of every kind (plus permissions, other players' rows, the 30-day edge, the 200 cut, and that reading changes no table).
- **A new pay or spend path changes three places together**:
  1. `my_coin_history` — a new migration that redefines it to read the path's record table;
  2. `scripts/check-coin-sources.mjs` — `COVERED` (function → kind) and `RECORD` (function → record table);
  3. `shared/coin-history.js` — the `KIND` table (the wording of a row).
- `scripts/check-coin-sources.mjs` reads every migration in file-name order, keeps the latest definition of each function (it follows `create or replace`, `drop function`, `alter function … rename to` and functions created inside a `do` block) and fails when:
  - a function that changes `wallets.sia_coins` is in neither `COVERED` nor `NOT_HISTORY`, or a listed one no longer does;
  - a `NOT_HISTORY` function does anything but `sia_coins = 10000` under an `is_admin` check;
  - a statement outside functions changes `sia_coins` and its file is not in `ONE_OFF`;
  - a `COVERED` function no longer writes its record table, or `my_coin_history` no longer reads it;
  - the kinds of `COVERED`, the `'k'` values `my_coin_history` emits and the keys of `KIND` differ; `my_coin_history` takes an argument or contains a write.
  It reads text only (`--list` prints what it found): it cannot see an amount, or an already-listed function that starts paying more without a record — run `pg-coin-history.ts` after changing a pay function.
- Screen wording (`shared/coin-history.js`): game names come from `games.js` as plain text. A game hidden on this page (`isHidden`: 맞고 · 카지노 in the lobby) or an unknown id is never named, **and its rows are never dropped** (the sum must stay equal to the wallet): its per-play rows become one `다른 게임 N판` line a day, 카지노 주간리그 is `주간리그 N등 상금`, other kinds lose only the small game line. A spend is worded from `(game, ref)` (`spendText`; an unknown shape is `<게임>에서 사용`). Text from the server (gift memo, event name) is inserted with `textContent` only; the memo sits under `data-nobrand`.

## Other payouts (described elsewhere)

- 오늘의 도전 1위 50, 퍼즐 주간리그 200 · 100 · 50, 도전장 (no reward of any kind): `docs/daily-and-leagues.md`.
- 카지노 주간리그 200 · 100 · 50, per-hand coins of the card games, 칩 · 냥 refills: `docs/card-games.md` (separate page `cards/`).
- 고양이 캐릭터 80 해피코인 per game: `docs/client.md`. Themes and shop items: each game's `CLAUDE.md`, `shared/shop.js`.
