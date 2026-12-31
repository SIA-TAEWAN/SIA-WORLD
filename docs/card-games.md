# Card games: 맞고 · 고스톱 · 카지노 (separate page `cards/`)

> **Status (owner 2026-12-24): off the main lobby, kept playable on a separate page.**
> 시아맞고 (`matgo`), 시아고스톱 (`gostop`) and 시아카지노 (`casino`: 세븐포커 · 텍사스 홀덤 · 블랙잭 · 십이지신 룰렛) carry `hidden: true` in `shared/games.js`, so the main lobby shows nothing of them — no game card, ranking tab, league banner or feed line.
> Players reach them from `cards/index.html` (`…/SIA-WORLD/cards/`, shown as 해피월드 카지노), which has its own login screen on the same HAPPY WORLD accounts and session.
> They are **not closed**: `game_open:matgo` / `game_open:casino` stay as they are and the 카지노 주간리그 keeps running. Nothing was deleted — code, tables, Edge Functions and tests are all in use.
> The plan is to split them into a separate site later; this file is the one place that documents them until then.

Read this when you touch `cards/`, `games/matgo`, `games/gostop`, `games/casino`, `games/lib`, the card engines in `supabase/functions/_shared/`, `game-action` / `game-timeout`, or the wallet's 칩 · 냥.

## The page `cards/`

- `cards/index.html` — plain HTML + ES modules, no build step, like the lobby. `scripts/assemble-site.sh` copies `cards/` into `_site/`.
- Shows: the wallet chips, 맞고 · 고스톱 + the four casino games, the 카지노 주간리그 banner, and a ranking dialog limited to the card tabs.
- The card games' back navigation returns to `cards/`, not to the main lobby.
- It is a separate place called **해피월드 카지노** that shares only accounts and data with HAPPY WORLD (owner 2026-12-24). It has its own login screen ("해피월드 카지노 로그인"), sign-up and new-character screens, all calling `signIn` / `signUp` / `createCharacter` in `shared/auth.js` (same rules, same Supabase session — same origin, so a player logged in on one page is logged in on the other).
- No link leads from the main lobby to `cards/` or back. Every path of the card world stays in it: `loginUrl()` in `shared/auth.js` returns `cards/` for `cards/` itself and for hidden games (not logged in, logout, one-session kick), the closed-game screen links to it, and `worldHome()` in `games/lib/world.ts` / the back links in `games/lib/shell.ts` point to it. `cards/` honours `?redirect=` only for hidden-game pages.
- Helpers in `shared/games.js`: `CARDS_PATH`, `CARD_SITE`, `VISIBLE_GAMES`, `isHidden(id)`, `lobbyPath(game)`. Card-only lobby parts are switched by `LEAGUE_SHOWN` / `leagueShown` (`shared/league.js`) and `CARD_MONEY_SHOWN` (`shared/wallet.js`); the main lobby shows 해피코인 only.
- First-visit hint `#hint` (`.hint-card`): one line on what 칩 · 냥 are for and the free refill, closed for good with ✕ (`sia-cards-hint-closed:<user id>` in localStorage).
- The wallet pills say why '무료 충전' is off (balance still at or above the smallest room's entry, or today's refills used up), count a number up with a '+N' chip when it rises (`shared/coin-pop.js`: free refill, a league prize), and a failed wallet read shows '다시 시도' in `#w-note`. The login · sign-up · new-character buttons show a '…하는 중…' label while waiting.
- Not on `cards/`: attendance, invite bonus and the old 시아탱크 record takeover stay on the main lobby.
- The weekend event's automatic rotation skips matgo and casino (`20261224040137_weekend_skip_card_games.sql`).
- Checks: `scripts/check-shared.sh` covers the page's inline scripts and imports, `scripts/check-games.mjs` requires `cards/index.html` while a hidden game exists, and `e2e/tests/smoke.spec.ts` opens the casino login screen.

## Package and commands

`games/` itself is one Vite + TypeScript package (`games/package.json`, name `sia-world-cardgames`) for all five tables.

```bash
cd games
npm run dev                       # Vite dev server (default port 5173)
npm test                          # vitest; root is supabase/functions/_shared (games/vitest.config.ts)
npx vitest run matgo.test.ts      # one engine's tests
npm run build                     # tsc --noEmit && vite build  → games/dist (matgo · gostop · casino)
```

- No `?local=1`: without login the pages send the browser away, so the E2E smoke test only checks that `matgo`, `gostop` and `casino` open without errors.
- Pages: `games/matgo/`, `games/gostop/` (landscape only), `games/casino/` (game select) and `games/casino/{poker,holdem,blackjack,roulette}/`; each has `index.html` + `main.ts`.
- Shared shell: `games/lib/` — `shell.ts` (table UI), `hwatu.ts` (the one table screen of 맞고 and 고스톱; the two `main.ts` only pass the engine, title and manual), `fx.ts` (timing + win effects), `cards.ts`, `emote.ts`, `extras.ts`, `manuals.ts`, `solo-play.ts`, `world.ts` (loads `shared/*.js` at runtime), `style.css`.
- In `shared/games.js` 카지노 is one game (`casino`: one `game_open` flag, one visit id, play ids `poker` · `holdem` · `blackjack` · `roulette`) with four `parts`.

## Engines and the round runner

- An engine implements the `Engine` interface in `_shared/engine.ts`: pure TypeScript, JSON-serialisable state, all randomness through the passed `Rng`, relative imports with `.ts` extensions (Deno rule). The same engine files are imported by the browser.
- Engines: `matgo.ts` (rules for 2 and 3 players), `gostop.ts` (the 3-player engine made by `hwatuEngine` in `matgo.ts`), `poker.ts`, `holdem.ts`, `blackjack.ts`, `roulette.ts` (registered in `engines.ts`); shared `hand-eval.ts` (poker / holdem hand ranking) and `pots.ts` (side pots); `*-rewind.ts` build the intermediate frames for replays. Each has a `.test.ts` next to it.
- `_shared/runner.ts` (`Runner`):
  - loads room / seats / deck through the `Store` interface (`store.ts` = Supabase; tests use an in-memory store);
  - applies actions, plays AI seats, saves with optimistic locking on `game_decks.version`;
  - publishes `game_states.public_state` + per-seat `game_private.hand`;
  - settles through SQL RPCs (`apply_round_result`, `finish_round`).
- Clients receive state via Realtime `postgres_changes`. The deck and other players' hands never reach a browser (except 맞고 · 고스톱, below).
- Edge Functions: `game-action` (every player action, user JWT) and `game-timeout` (no JWT; called by pg_cron `cron_tick()` for passed deadlines, left seats and stuck rooms). Turn limit `TURN_MS` = 20 s (a lone human: `SOLO_DEADLINE_MS` 30 min).
- Seats a player left mid-hand (`left_game`): the Runner plays them with `engine.leftAction` (blackjack: sit out / stand) or `engine.timeout` when `leftUsesTimeout` (poker, hold'em: check else fold), otherwise AI. **Seats that sat out are left out of `settle().deltas`**, because `apply_round_result` grants 해피코인 to every seat present in `deltas`.

## Rules at a glance

The engines and their tests are the source of truth; this is only orientation.

- Rooms (`shared/room.js`, `game_rooms` · `room_seats`): name, optional password, base unit 100 / 500 / 1,000; minimum entry = base × 50. Poker · holdem · blackjack: host + 3 AI; 맞고: host + 1 AI; 고스톱: host + 2 AI; a human joining replaces an AI. Everyone ready → auto start. 룰렛 has no AI.
- 맞고: 화투 48장, 2 players, 고 / 스톱 from 7 points; a loss is capped at the loser's stack.
- 고스톱 (`gostop`, 2026-12-31): the same engine with 3 players — the numbers that differ are only in `hwatuRules` (`matgo.ts`): 7 cards each, 6 on the floor, 21 in the pile, 고 / 스톱 from 3 points, 피박 at 1–5 pi, 총통 · 삼뻑 win with 3 points.
  - Stolen pi and 뻑 bonuses come from each of the two opponents.
  - Each loser pays separately; 피박 · 광박 double only that loser's share (`summary.payers`). 독박 replaces 고박: a loser who had called 고 pays both shares (the last caller when both had).
  - Changing a rule in `matgo.ts` changes both games: bump `MATGO_RULES` and `GOSTOP_RULES` as each is affected.
- 세븐포커: ante = base unit, 4 cards → discard 1 → open 1, then to the 7th (hidden) card; at most `MAX_RAISES` = 3 raises a round; side pots; ties by rank then suit.
- 텍사스 홀덤: no-limit, up to 4 players, table stakes = the whole wallet; no suit ranking (split pot).
- 블랙잭: `DECKS` = 6, reshuffle when a quarter of the shoe is left (`CUT`), bet up to base × `MAX_BET_MULT` (100).
- 십이지신 룰렛: 12-slot wheel; 띠 ×12 · 이웃 두 칸 ×6 · 계절 ×4 · 음양 ×2 (fair payouts); bets are confirmed once per round, settled by `roulette_pay` (latest `20261218035941_review_2026_12_18.sql`). A spin whose bets pay on every result gets no 해피코인.
- Look, card art, chips and motion timings: `DESIGN.md` §7–8.

## Table shell — `games/lib/shell.ts`

- The shared table UI for all five games: room screen, state intake, the replay director (`runQueue`: plays new `events` one step at a time, optional `rewind` frames from `*-rewind.ts`), cut-ins, result box → table cleanup (`tidy`) → ready.
- Each game supplies a `GameUI` object in its `main.ts`.
- **Changes to the shell must be checked against every game**, not just the one being worked on.
- Room list screen (`showLobby`): a failed room-list read shows the reason with a '다시 시도' button (`#rooms-retry`); choosing a 기본 단위 the wallet cannot enter (the one marked ⚠) writes the reason into `#c-hint` right away; the unit and avatar buttons have a pressed state.
- Timing (deal gap, AI / human gaps, result hold, count-up) and the shared win effects (pooled star · confetti particles, ring, flash, small shake in three levels `win` · `big` · `jackpot`) live in `games/lib/fx.ts` (`FX`). The hwatu tables add their own effects in `games/lib/hwatu-fx.ts` (one 2D canvas + DOM words over the page, because the Phaser table is redrawn on every state): `updatePlan` in `hwatu.ts` puts every event on one timeline (`cutinAt`, `planFx`) so that no cut-in replaces another or covers moving cards. A replay step asks for an effect with `ReplayStep.fx`, a cut-in with `GameUI.cutinFx`.
- The shell loads `shared/sound.js` and `shared/season.js` at runtime (season off on the table page); `mountSoundButton()` is its ⚙️ button.
- 게임 소식 popups show only on the room list (pages opened with `?room=` / `?league=` go straight into play).

## 맞고 · 고스톱 run on the device first

`_shared/solo.ts`, `games/lib/solo-play.ts`.

- State carries `solo: { seed, n }` and `soloStep` makes every step deterministic on server and client.
- One human + AI: the client plays the whole round and sends only the human actions (`replay`); the server re-plays them, playing the AI itself, and settles.
- Two or three humans (`solo.duo`; the name is from the 2-player days): each client applies its own action immediately, broadcasts it on the room channel, and sends `act` with `n` in the background; the server stays the referee.
- 고스톱 with two humans + 1 AI: nobody broadcasts for the AI seat — every client and the server play it with the same `soloStep` (`autoSeat` in `solo-play.ts`). When one of three humans leaves, that seat is played the same way; when only one human is left, the client syncs and goes on as a solo round.
- Turn time with two or three humans: 20 s plus `STEP_SHOW_MS` per step and `EVENT_SHOW_MS` per event since the last save (and the deal), at most `MAX_SHOW_MS` more (`runner.ts` `advance`). The next player's screen first shows those steps, so without it the server would play for them while their bar still had time left.
- All clients hold the full state (deck and opponents' hands) — this trade-off was chosen deliberately by the owner.
- When a rules change makes the same action list produce a different result, bump `MATGO_RULES` in `supabase/functions/_shared/matgo.ts` (older tabs then get a reload prompt).

## Money: 칩 · 냥

- `wallets.chips` (카지노) and `wallets.nyang` (맞고 · 고스톱: one shared balance and ranking; SQL asks `_card_currency(game)`, and `_card_open_id(game)` for the `game_open` switch); only server functions change them. Rankings: chips / nyang held (admins left out).
- Attendance gives chips + nyang once a KST day along with the 해피코인 (`claim_attendance`).
- Free refill (`refill`, latest `20261231120850_gostop.sql`): 5 times a KST day per currency (owner 2026-12-23), 30,000 at a time, only while the balance is below the room's minimum entry (default 5,000) and below 10,000; admins unlimited.
- Per-hand 해피코인 goes through `apply_round_result` → `_grant_sia_coin` like any other play (`docs/economy.md`).

### AI seats keep their money for the life of the room

`20261213040548_ai_bankroll.sql`. Check: `node --experimental-strip-types scripts/pg-ai-bankroll.ts <pglite folder>`.

- Trigger `_room_seats_ai` names an AI seat 'AI <nickname>' after the highest player in that game's ranking (chips / matgo nyang, `rank_profiles`) who is not in the room, has ≥ base × 50 and is not in `game_rooms.ai_used` (already used here or left this room), with that person's real money as `room_seats.ai_stack`. Their wallet is never touched.
- Nobody left → a zodiac AI with max(base × 200, richest human).
- `apply_round_result` adds the AI deltas to `ai_stack` (cut like human wins when a poker / holdem loser was short).
- `begin_round` replaces seats below `_ai_min` (holdem 2 × base, matgo 7 × base, gostop 6 × base, else base; latest `20261231120850_gostop.sql`), still unset, or named after someone now in the room.
- A human taking or leaving a seat clears it; a human joining also re-picks any AI seat named after them.
- The Runner passes `ai_stack` as the AI seat's `stack` (null = the engine's old rule: poker / blackjack / matgo unlimited, holdem virtual). League rooms and roulette keep `ai_stack` null. The shell's `seatBank` shows it.

### 고스톱 money

Check: `node --experimental-strip-types scripts/pg-gostop.ts <pglite folder>`. `20261231120850_gostop.sql` has the latest `create_room` · `join_room` · `_card_create_room_unchecked` · `begin_round` · `apply_round_result` · `_room_seats_ai` · `_balance` · `_seat_count` · `_ai_min` · `refill`. No league, no missions and no achievements of its own; the per-round 해피코인 is the same `_grant_sia_coin` path as 맞고 (100 a day over all games, 15 s apart).

## 카지노 주간리그 (league)

`20261207050049_casino_weekly_league.sql` + `shared/league.js`. Check: `node --experimental-strip-types scripts/pg-league.ts <pglite folder>`.

- Screens: banner · prize notice (now on `cards/`), and the '🏆 카지노 주간리그' mode on the casino and matgo ranking tabs.
- A week is Mon 00:00–Sun 24:00 KST; one game per week, auto order poker → holdem → blackjack from the base week 2026-12-07 (`_league_auto_game`, `20261227090200_tank_room_league.sql`). Matgo is no longer a league game (it was added by `20261207074431_league_matgo.sql`); its league code stays for a week that was already opened with it.
- Admin `set_league_game` (with `league_admin_info`; the picker is on the operator page (other repository elemental-knights, `docs/admin/index.html`, 해피월드 menu), names and arguments are a contract with it): auto | off stay in `app_settings 'league_game'`; a picked game applies to this week only (`league_weeks.picked_by='admin'`) and only before anyone has played ('league started').
- Joining gives 30,000 league chips (`20261216053531_league_chips_30000.sql`; `league_entries`, separate from the wallet), max 10 hands, no refill. Below `_league_min_chips` (100, holdem 200, matgo 700 = 7점 × 100) = over.
- `league_enter(game, avatar)` makes a league room (`game_rooms.league_week`, me + 3 AI — matgo me + 1 AI —, unknown password; `listRooms` in `shared/room.js` hides them). The table opens it from `games/casino/<game>/?league=1` or `games/matgo/?league=1`.
- In a matgo week the league chips are shown as 냥 (`LEAGUE_GAMES[game].unit`), and `league_enter` / `league_status.open` check `game_open:matgo` instead of casino.
- Solo matgo (device play → `replay`) settles through the same `apply_round_result` league branch; the matgo engine caps a loss at the stack, which in a league room is the league chips.
- The Runner reads the engine stack from `store.leagueStacks`; `begin_round` / `apply_round_result` branch on `league_week` (`_league_can_play` / `_league_apply`: league chips + plays only, no wallet, no 해피코인 per hand — `_mark_play` keeps the weekend-event 'played' check). A hand left mid-way counts.
- Ranking: chips desc → fewer hands → earlier `reached_at`. Admins are left out of every ranking (status, board, settlement).
- Settlement: pg_cron `sia-league-weekly` Mon 00:15 KST runs `_league_settle_due()`: `final_place`, 200 · 100 · 50 to `wallets.sia_coins` (only in a week with 3 or more ranked players, `_prize_min_players`, counting and paying only accounts whose new-account reward lock was clear when the week ended — `_reward_lock_at(user, _league_week_end(week))`, latest `_league_settle` in `20261224234105_sec_coin_lock.sql`; a locked account in the top 3 keeps its place but gets no prize and the prize is not passed down, `docs/economy.md`; not `sia_coin_logs`), `league_prizes` (shown once via `league_notices`, counted in `_ach_stats` coins · `league_wins` · `league_top3`).

## Still shared with the rest of the site

Leaving the main lobby did not cut these ties; keep them in mind until the split:

- `_weekend_games()` and the 함께 이벤트 still list `matgo` and `casino` play ids.
- Character deletion walks card rooms and AI seats (`docs/sql-conventions.md`).
- Room names go through the bad-word mask (`game_rooms`).
- `_ach_stats` counts league prizes; `league_wins` / `league_top3` are shared with the puzzle league.
- BGM folders `shared/audio/bgm/matgo` (맞고 · 고스톱 both play it; the `gostop` folder is only a placeholder) and `casino`; card art under `shared/images/hwatu/`, `shared/images/cards/`, `shared/images/casino/`.
