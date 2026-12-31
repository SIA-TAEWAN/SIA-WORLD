# SQL conventions (`supabase/migrations/`)

Read this before you write a migration. Run the `migration-reviewer` subagent on a PR that has one.

## Files

- New files get a UTC timestamp name `<YYYYMMDDhhmmss>_<name>.sql`: `node scripts/new-migration.mjs <name>` (no number to agree on between sessions).
- The old three-digit files (`001_` … `201_`) stay as they are; never add a higher number. Sorted by file name, the numbered ones come first, then the timestamps. (Rules and the reason: top of `scripts/check-migrations.mjs`.)
- **Never edit a file that is already on `main`** (the `protect-migrations.mjs` hook refuses it). Add a new file.
- The deploy runs `supabase db push --include-all`, so production applies new files in **merge order**. `node scripts/check-migrations.mjs <base>` fails when a new file is named earlier than an existing file that defines the same function / view / table. Fix: merge `main`, rewrite on top of that definition, `node scripts/new-migration.mjs --bump` (renames your new files to now). A leftover numbered file above 201 on an old branch: `node scripts/new-migration.mjs --rename <file>`.
- pg_cron schedules are written in UTC; comment the intended KST time.

## Finding the latest definition

Functions are redefined with `create or replace`; the latest definition by file name wins. Before changing a function, find it and copy from there:

```bash
cd supabase/migrations
grep -lE "create (or replace )?function (public\.)?<name>\s*\(" *.sql | tail -1
```

Shared functions that many game migrations redefine (as of 2026-12-28 — verify with the command above, a newer game may have moved them):

| Function | Latest definition |
|---|---|
| `_mission_const` · `_weekend_games` | `20261223080556_hduel.sql` |
| `_reward_lock` · `_ach_firsts` · `_coin_min_sec` · `_coin_unverified_games` | `20261227093000_ebell.sql` |
| `mission_today` · `fruit_missions` | `20261225025137_lock_notice_firsts_disputes.sql` |
| `_grant_sia_coin` · `_reward_lock_at` · `_league_week_end` · `_mission_add` · `_fruit_mission_add` · `_daily_top_settle` · `_league_settle` · `_pleague_settle` · `knights_pay` · `dodge_league_begin` | `20261224234105_sec_coin_lock.sql` |
| `admin_reset_password` · `change_password` | `20261227090300_room_login_replay.sql` |
| `check_legacy` · `claim_legacy_records` | `20261224234103_sec_accounts.sql` |
| `_pleague_games` · `_duel_games` | `20261224234106_sec_fruit_league.sql` |
| `_weekend_auto_pick` | `20261224040137_weekend_skip_card_games.sql` |
| `_ach_defs` · `_ach_stats` | `20261225041238_hive_achievements.sql` |
| `my_coin_history` (redefined whenever a way to pay or spend 해피코인 is added — `docs/economy.md` 코인 내역) | `20261225090507_coin_history.sql` |
| `_coin_play_ok` · `_war_pvp_record` | `20261226123930_war_late_coin.sql` |
| `_mission_pay` · `_daily_top_games` · `_prize_min_players` | `20261217031117_coin_economy_limits.sql` |
| `roulette_pay` · `_invite_settle` | `20261218035941_review_2026_12_18.sql` |
| `lobby_feed` · `_pleague_stage` · `puzzle_league_start` | `20261215051434_bls.sql` |
| `_character_games` | `20261208030521_yokai.sql` |
| `_daily_games` | `20261208034706_daily_missions_shared.sql` |
| `claim_attendance` · `weekend_event` | `20261217065157_new_account_reward_lock.sql` |
| `apply_round_result` · `begin_round` · `_room_seats_ai` · card `create_room` / `join_room` · `_balance` · `_seat_count` · `_ai_min` · `refill` | `20261231120850_gostop.sql` |
| `_wallet_json` | `20261223080043_refill_5_per_day.sql` |
| `survival_finish` / `defense_finish` | `20261217070733_survival_mission_time.sql` / `20261217070734_defense_mission_time.sql` |
| `_delete_character` · `my_blocks` · `_support_cleanup` | `20261226152050_support_retention.sql` |
| `support_send` · `support_mine` · `support_seen` · `block_user` · `unblock_user` · `admin_support_list` · `admin_support_reply` | `20261225090732_support_block.sql` |
| `_rating_const` · `_rating_gain` · `_rating_tier` (quick-match rating shared by games — 시아벽바둑 · 시아대전 · 시아탱크; numbers mirrored in `supabase/functions/_shared/rating.ts`) | `20261225121802_wall_quick.sql` |
| Table `quick_seeks`, `_quick_const` · `_quick_fits` · `_quick_seek` · `_quick_open` (the quick-match queue shared by games — 시아대전 · 시아탱크; a game wraps them in its own `<game>_quick` / `<game>_quick_open` RPCs. Same state machine in TS: `supabase/functions/_shared/quick.ts`) | `20261225145711_war_quick.sql` |
| `duel_create` · `_duel_outcome` (차단 ↔ 도전장; the other `duel_*` / `_duel_*` functions are still in `20261210091849_duel.sql`, `_duel_games` above) | `20261225090732_support_block.sql` |

Each game's own latest-migration map is in its `games/<folder>/CLAUDE.md`.

## Conventions

- State-changing access goes through `security definer` functions with `set search_path`, explicit `revoke ... from public, anon, authenticated` / `grant`, and RLS on tables. Clients do not write tables directly.
- `*_finish_verified` and the save functions of `*-action` are granted to `service_role` only.
- `20261227090100_grants_reset.sql` (2026-12-27) set the `anon` / `authenticated` privileges on every table, view, sequence and function back to exactly what the migrations give on an empty database (it starts from `revoke all` and re-grants from a generated list; `service_role` untouched). A new table or function still states its own `revoke` / `grant`.
- Never trust an id from the client for "who": use `auth.uid()`.
- Shared economy tables: `wallets` (게임 화폐 + 해피코인 via `_grant_sia_coin`), `app_settings` (`game_open:<id>` flags, lobby caps, event / league switches), `user_sessions` (one session per account).
- A function that changes `wallets.sia_coins` must be in the lists of `scripts/check-coin-sources.mjs` and its record table must be read by `my_coin_history` (the player's coin history); `scripts/check-shared.sh` fails otherwise (`docs/economy.md` 코인 내역).
- A new game inserts its `game_open:<id>` row, and every start / join / resume RPC calls `_require_open('<id>')` first (`189_require_open.sql`; check `scripts/pg-require-open.ts`).
- Rule numbers are not copied into SQL — only a rules version number (`docs/new-game.md`). The documented exceptions keep small mirrored lists and a check script that compares them (e.g. `scripts/pg-nickname-words.ts`, `games/wall/scripts/pg-check.ts` for the quick-match rating numbers `_rating_const` · `_rating_gain` · `_rating_tier` = `_shared/rating.ts`, and `games/war/scripts/pg-check.ts` for the quick-match queue: `_quick_const` · `_quick_fits` = `_shared/quick.ts` · `_shared/rating.ts`, and `_quick_seek` · `_quick_open` against the TS twin by running one scenario set, `games/war/tests/quick-scenarios.ts`, on both). `_tank_const('client')` = 시아탱크's `CLIENT_VERSION` and `_war_pvp_const('proto')` = 시아대전's `PVP_PROTO` are compared by vitest (`games/tank/tests/quick-sql.test.ts`, `games/war/tests/quick-sql.test.ts`, which read the newest definition from the migration files), because CI does not run the PGlite checks.
- **Rankings leave admins out** (`20261210133708_ranking_no_admin.sql`, check `scripts/pg-ranking-no-admin.ts`): ranking views / functions join `public.rank_profiles` (= `profiles` where not `is_admin`, no client access) instead of `profiles`; tank boards read the views `tank_points_ranking` · `tank_target_ranking`; `_ach_firsts` gives admins 0. A new ranking joins `rank_profiles` too.
- `admin_reset_password(user)` sets a random 10-character temporary password and returns it once (`20261224234103_sec_accounts.sql`; it used to set the login id). `change_password` refuses a new password equal to the login id (`'password is id'`). Both end the account's logins through `_end_sessions` (`20261227090300_room_login_replay.sql`: a change keeps the device that made it, a reset keeps none). The legacy 시아탱크 password checks `check_legacy` (anon) / `claim_legacy_records` count wrong tries per hour in `legacy_pw_attempts` (helpers `_legacy_pw_fail` · `_legacy_pw_limited`, limits `_legacy_pw_max_client()` · `_legacy_pw_max_name()`): 10 per caller (`_legacy_pw_client()`: `cf-connecting-ip`, else the first `x-forwarded-for` address of `request.headers`, hashed with `_signup_ip_hash`; no address = one shared key) and 100 per legacy id, then answer `'limit'` / 0; a correct password is never counted. Check: `scripts/pg-sec-accounts.ts`.
- Admin rights are given only by SQL (`profiles.is_admin`); there is no RPC to give or take them (owner 2026-12-18). `admin_list_accounts()` also returns `is_admin`.
- **A new table must reference `profiles(id)` or `auth.users(id)` with `on delete cascade`** — see 캐릭터 삭제 below.
- `pvp_disputes` (`20261224234417_pvp_disputes.sql`, no client access): one row per player and game (`tank` · `war` · `volleyball` · `siege`) counting matches that were not recorded because the two devices' reports disagreed. `_pvp_dispute_add(game, users, ref)` is called by the four report functions (`tank_match_report_verified` · `war_pvp_report_verified` · `volleyball_record_verified` · `siege_pvp_report_verified`). Admins read it in the lobby (관리자 설정 → ⚖️ 기록되지 않은 대전) through the read-only `admin_pvp_disputes(p_limit)` (`20261225025137_lock_notice_firsts_disputes.sql`: `'not admin'` for anyone else, at most 50 rows of nickname · game · n · last time; check `scripts/pg-lock-notice.ts`), or in the SQL editor (which also shows `last_ref`).
- `support_tickets` · `user_blocks` (`20261225090732_support_block.sql`, no client access; check `scripts/pg-support.ts`): 문의 · 신고 and 차단 (`docs/lobby.md`).
  - Players: `support_send(p_kind, p_body, p_game, p_target, p_reason)` · `support_mine()` · `support_seen(p_until)` · `block_user(p_user)` · `unblock_user(p_user)` · `my_blocks()`. A login without a character gets `'need login'` from `support_send` and `block_user`; the other four just find no rows.
  - Admins (operator page): `admin_support_list(p_status default 'open', p_limit default 50)` and `admin_support_reply(p_id, p_reply, p_done default true)`; the same check as `admin_pvp_disputes` (`'need login'`, then `'not admin'`).
  - The limits are in SQL (5 tickets a KST day, 30 s apart, one report per target a day, body and reply ≤ 500, 100 blocks) and mirrored for the screens in `SUPPORT` (`shared/support.js`) and `BLOCK_MAX` (`shared/blocks.js`) — change them together (the check script compares them, and sends every kind / reason id the screen lists).
  - `user_blocks` is read in four other places: `edungeon_party` (`20261226140000_edungeon_party.sql`: joining another player's 엘리멘탈 나이츠: 원소의 심연 run answers as if there were no such run while either blocks the other), `_quick_seek` (the shared quick-match queue — 시아대전 · 시아탱크; a blocked pair is never picked, either direction; the pick runs under the game's queue lock, not under a lock `block_user` takes, so a block arriving while two people are being paired does not undo that pair), the Edge Function `wall-action` (service role; 시아벽바둑's quick-match pairing skips a blocked pair, either direction — a block arriving while two people are being paired is not locked against, that one game is played) and `duel_create`, which refuses a blocked pair (`'duel blocked'`, either direction). `block_user` also voids the pending duels that person sent and the blocker has not started (`duels.void_at`, which `_duel_outcome` reads first) — `docs/lobby.md` 차단. Everything else is hidden by the screens only. Another function that should refuse a blocked pair (a room invite, another game's quick match) has to check the table itself, under a lock `block_user` also takes if a block arriving at that moment matters.
  - `support_tickets.target` is `on delete set null`, not cascade (like `daily_top_rewards.user_id`): a report outlives the reported character for the operator, and the trigger `support_tickets_target_gone` clears `target_name` with it. `user_id` cascades. `user_blocks.user_id` → `profiles` and `user_blocks.blocked` → `auth.users` both cascade, but `_delete_character` keeps the `blocked` side (`20261226152050_support_retention.sql`).
  - Tickets are deleted 365 days after their last event: `_support_cleanup(p_days)`, cron `sia-support-cleanup` (05:20 KST).

## PGlite checks

Migrations are checked in a real Postgres (PGlite) by scripts, run from the repository root:

```bash
node --experimental-strip-types scripts/pg-<topic>.ts <pglite folder>
```

- Site-wide: `scripts/pg-*.ts` — admin-ops · ai-bankroll · auto-close · character-delete · coin-gift · coin-history · coin-limits · community-event · duel · feed · gostop · hive-ach · invite · knights-coin · league · lock-notice · missions · nickname-words · puzzle-league · ranking-no-admin · require-open · reward-lock · sec-accounts · signup-guard · support · survival-defense-coin · weekend-ach, and the game ones kept at the root: ace-replay · ace3d · ov-fun · wall-replay. The ones for the Elemental games are in their private repositories (`SIA-TAEWAN/elemental-<folder>`, `scripts/pg-*.ts`): run them there after a migration that touches those games.
- Per game: `games/<folder>/scripts/pg-check.ts` (or `pg-action-check.ts` for the `*-action` games); how to run them is in that game's `CLAUDE.md`.
- A check that signs users up should back-date `profiles.created_at`, or the new-account reward lock applies (`scripts/pg-weekend-ach.ts` shows how) — locked accounts get no attendance / event coins, no per-play coin of the games the server does not re-play, and no ranking prize.

## Sign-up limits

`20261217061216_signup_guard.sql` (owner 2026-12-17, against scripted / AI sign-ups). Check: `scripts/pg-signup-guard.ts`.

- The Supabase Auth **Before User Created** hook calls `_signup_check(email, ip)`. **The hook is enabled by hand in the dashboard** (Authentication → Hooks → Postgres function `public.hook_before_user_created`); it is not in any migration — re-enable it after moving the project.
- Limits: only `<id>@sia-world.local` emails; 3 accounts per IP per 24 h (`signup_ip_day`; IPv6 by /64); 5 per hour (`signup_hour`) and 20 per 24 h (`signup_day`) over the whole site.
- The numbers are in `app_settings`; admin `set_signup_limits(ip_day, hour, day)` / `admin_signup_guard()` (operator page → 가입 제한: three numbers + recent sign-up counts; no helper in `shared/auth.js` any more).
- It counts accounts actually created (a `signup_log` row whose `profiles` row appeared afterwards; a failed request counts for 60 s only), stores the IP as a hash for 3 days, and lets sign-ups through if the check itself throws.
- The hook answers `signup_ip_limit` · `signup_hour_limit` · `signup_day_limit` · `signup_bad_email`, worded in `signUp` in `shared/auth.js`.

## 닉네임 규칙 · 욕설 필터

`20261218054649_nickname_words.sql` (owner 2026-12-18; the same list and rules as Elemental Knights `balance.words`). Check: `scripts/pg-nickname-words.ts`.

- The `profiles` trigger `_profiles_nickname_rules` checks a nickname only when it is new or changed, so sign-up, `set_nickname` and `create_my_character` all pass through it; existing nicknames stay.
  - digits only, or one character 4 times in a row → `bad nickname`;
  - a word of `_bad_words()` / `_bad_name_words()` inside it (digits removed, lower case) → `bad nickname word`.
- Room names (`rooms` · `game_rooms`), village names and cat names are not refused: `_mask_name_column` triggers store them with the bad words starred by `_mask_words` (up to 2 digits / symbols between the letters still match, spaces do not).
- The device checks first with `nicknameProblem` in `shared/auth.js`, whose `BAD_WORDS` · `NAME_ONLY_WORDS` must equal the SQL lists (the check script compares them).
- Change the list with a new migration that redefines the two functions.

## 캐릭터 삭제

`20261217070123_character_delete.sql` (owner 2026-12-17; the latest `_delete_character` is in `20261226152050_support_retention.sql`). Check: `scripts/pg-character-delete.ts`.

- Wipes everything of a player including the nickname, keeping only the login (`auth.users`). There is no account deletion.
- **Self-deletion is switched off** (owner 2026-12-17, `20261217080649_character_self_delete_off.sql`): `delete_my_character` raises 'delete disabled' unless `app_settings` `character_self_delete` is true, and the lobby link is hidden. Only the admin deletion is in use. Before switching it back on, read `docs/lobby.md` (문의 · 신고 · 차단 → Retention): a deletion unlinks the reports about that player (the blocks against them stay).
- `delete_my_character(password)` (password checked like `change_password`; not admins; once per 24 h via `character_resets`) and `admin_delete_character(user)` (admins only, never an admin target) both call `_delete_character(user, by_admin)`, in this order:
  1. lock the profile;
  2. card rooms (`_leave`, empty rooms deleted; 'in game' while a non-roulette hand with other humans is running);
  3. 'AI <nick>' seats become zodiac AI (stack kept) and leave `ai_used`;
  4. tank `rooms` / `tank_matches` (no FK; only the player is taken out — host handed on, the match row kept so the others still get their result; `daily_top_rewards.user_id` is `set null` so a paid day is not paid again);
  5. volleyball claims;
  6. 오픈빌리지 shared world (`ov_world.state` items · seen · joined · mail · net and others' `by`, version bumped);
  7. **every one-column `on delete cascade` FK to `auth.users(id)`, found in `pg_constraint` at run time** (`user_blocks` left out: blocks against the player follow the login; race_rounds kept with `created_by` moved to another runner when someone else ran it);
  8. `delete from profiles` (cascades the FK tables);
  9. a `character_resets` row.
- **A new table must reference `profiles(id)` or `auth.users(id)` with cascade.** A user-like column without an FK (user_id · host · guest · owner · `_by` …) fails the check script unless it is cleaned in `_delete_character` and listed in the script's `NO_FK_OK`.
- `create_my_character(nickname)` makes the new `profiles` row (same rules / errors as `set_nickname`); `login_id_taken` also looks at `auth.users`.
- Client (`shared/auth.js`): `deleteMyCharacter` (then best-effort removes `nyang-photos/<uid>/` files — SQL can't; admin deletions leave them), `needsCharacter`, `createCharacter`; `signIn` throws `AuthError.needCharacter` (login kept) when there is no profile.
- Lobby: nickname dialog '🗑️ 캐릭터 삭제' → `#del-dim`; `#char-view` after deleting / after such a login / on boot. The admin deletion (`admin_delete_character`) is a button on the operator page, not in the lobby.

## RPCs called from outside this repository

`20261218014428_admin_ops.sql` (owner 2026-12-18). Check: `scripts/pg-admin-ops.ts`.

- The Elemental Knights admin page (another repository's static HTML, logged in to this Supabase project as an admin account) calls admin RPCs directly: the 게임 소식 functions (`docs/lobby.md`), `admin_list_accounts()` and the other `admin_*` functions. Their names, arguments and error words are a contract with that page — don't rename them.
- **That page is the only admin screen** (owner 2026-12-28; `docs/admin/index.html` there, 해피월드 menu). Nothing in this repository's client calls these any more, so a search here finds no caller — they are still in use: `admin_support_list` · `admin_support_reply`, `set_app_setting` (`notice`, `game_open:<id>`, `tank_lobby_max`), `admin_game_activity`, `weekend_admin_info` · `set_weekend_game`, `puzzle_league_admin_info` · `set_puzzle_league_game`, `league_admin_info` · `set_league_game`, `admin_hsummon_*`, `admin_signup_guard` · `set_signup_limits`, `admin_send_coins` · `admin_coin_gifts`, `admin_pvp_disputes`, `admin_list_accounts` · `admin_reset_password` · `admin_delete_character`. Changing a name, an argument, a returned field or an error word needs the same change on that page.
- 엘리멘탈 나이츠 (other repository, own Supabase project) calls `knights_wallet(p_refs)` / `knights_pay(p_ref, p_amount)` with the player's token to spend 해피코인 (`games/knights/CLAUDE.md`, check `scripts/pg-knights-coin.ts`).
