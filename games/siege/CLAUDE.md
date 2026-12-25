# 시아공성전 (games/siege)

Repository-wide rules are in the root `CLAUDE.md`. Spec: `PRD.md`. Art: `ASSETS.md`.

가로본능 lane siege battle: my castle on the left, the opponent's on the right, summoned zodiac heroes walk one lane (ground + air) and fight. Solo = 12 regions × 3 stages against a yokai castle, plus 무한 방어 and 오늘의 도전. 1:1 = quick match (Elo, ban phase) / friend room / AI practice, by lockstep (inputs only). Canvas 2D field + DOM HUD, no Phaser.

## Folder map

- `supabase/functions/_shared/siege/` — **the rules, one copy** for the browser (`src/rules.ts` re-exports), `siege-finish` and the scripts.
  - `data.ts` every number (heroes 13, yokai 9, bosses 12, `STAGE_POW` → `STAGES` 36, `ECON`, `TIERS`).
  - `sim.ts` (engine + yokai director; the top comment lists the tick order) · `replay.ts` · `ai.ts` (`SiegeAi`) · `modes.ts` (endless, daily) · `missions.ts` (15 daily missions) · `pvp.ts` (`checkPvpReport`, used by `siege-finish` only — not exported from `index.ts`) · `rng.ts` · `index.ts`.
- `src/net/`: `api.ts` (`SiegeApi`, `createLocalApi`, `LOCAL_FLAGS`, unsent-finish queue `localStorage siege:pending:<uid>`), `lockstep.ts`, `room.ts` (`Room`, `QuickSearch`, `botFactory`), `channel.ts`, `world.ts` (runtime imports of `shared/*.js`).
- `src/progress.ts` state shape + lock rules (same as SQL) · `src/assets.ts` every picture address.
- `src/ui/`: `app.ts` (menu screens, ban phase, special modes), `battle.ts` (`runBattle`: solo / ai / pvp / replay), `draw.ts` (`FieldView`), `coach.ts`, `hero.ts`, `dom.ts`.
- `tests/` vitest. Timeout comes from `vite.config.ts` (`testTimeout`), not per test.

## Commands (dev port 5316)

| Command | What |
|---|---|
| `npm run dev` / `npm test` / `npm run build` | dev server / vitest / `tsc --noEmit && vite build` |
| `npm run balance` | hero win rates, duels, solo sweep (lowest clearing level per region). `-- --pvp-only \| --mono-only \| --pairs-only \| --solo-only`, `--solo-seeds 3 --threads N` |
| `npm run pgcheck -- <folder with @electric-sql/pglite>` | all migrations in PGlite, then the whole SQL flow |
| `node --experimental-strip-types scripts/modes.ts --pvp N --endless N --daily N` | skills · endless · daily sweep |
| `… scripts/novice.ts [stages] [seeds] [lv]` | beginner bot |
| `… scripts/calibrate.ts --seeds 12 --target 9` | stage-power search — **see the warning under Balance** |
| `… scripts/golden.ts` | rewrites `tests/fixtures/rules1.json` — only when starting a new compat baseline |

## Dev URL flags (`?local=1`, localhost only — no login, store in `localStorage siege:local`)

`&reset=1` · `&coins=N` · `&lv=N` (all hero levels) · `&all=1` (all stages ★3 + all heroes) · `&cat=1` · `&stage=1-3` (straight into that stage) · `&ai=easy|normal|hard` (straight into AI practice) · `&bot=1` (friend room with a bot guest: the whole lockstep path in one tab) · `&bot=1&ban=1` (with the ban phase). `?room=<code>` is the real friend-room link. Two local tabs pair through 빠른 대전.

E2E (`e2e/tests/games.ts`) has five siege entries (solo, bot 1:1, endless, daily, ban) that click `#soloBtn` · `button.stage` · `#goBtn` · `#roomReady` · `#endlessBtn` · `#dailyBtn` · `.bancard`.

## Public API (`_shared/siege/index.ts`)

- `MatchConfig { mode: 'solo'|'pvp', seed, stage?, decks, levels?, upgrades?, skills?, bans?, endless?, daily? }` — levels / upgrades: solo side 0 only; `bans`: pvp only.
- `Input = [tick, side, 'summon'|'jar'|'drum'|'quit', slot?]`, ticks non-decreasing. Solo sends side 0 only (the yokai side comes from the seed). The castle skill always uses kind `'drum'`.
- `replay(cfg, inputs)` validates and runs to the end; it throws `ReplayError` (`bad inputs` · `bad input` · `out of order` · `past end` · `bad slot` · `side` · `too many`) or `ConfigError`. An input the rules don't allow right now (cooldown, no energy, full field, jar at max, skill not charged, banned slot) is **ignored** with a `denied` event; inputs after the end are counted in `lateInputs`.
- Limits: `END_TICKS` 4800 / `MAX_INPUTS` 6000; endless 24000 / 12000 (`endTicksOf` / `maxInputsOf`).
- HUD helpers judge like the sim (`energyOf`, `jarCost`, `summonBlock`, `drumReady`, `fieldCount`). The screen reads `Sim` / `SimEvent` and never mutates them.

## Server

- Edge Function `siege-finish`: `{kind:'solo', run, inputs}` / `{kind:'pvp', match, inputs, bans}` (also `{…, void:true}` and `{…, check:true}`). Reads the run / match with the service role, answers 'old rules' (409) when its `rules` is not `SIEGE_RULES` (or a plain run of a version in `SIEGE_RULES_COMPAT`), re-plays, then calls `siege_finish_verified` / `siege_special_verified` (run `kind` daily · endless) / `siege_pvp_report_verified`. Mission stats come from the server's replay.
- **1:1 is recorded from two reports** (2026-12-25, same scheme as 시아대전; `20261224234203_siege_pvp_two_reports.sql`, check in `scripts/pg-check.ts`):
  - Decks and skills live on the server. The host calls `siege_pvp_open(opp, mode, deck, skill, opp_deck, opp_skill)` (own deck checked for ownership; the opponent's as seen in the room), the guest calls `siege_pvp_join(match, deck, skill)` and must send exactly what the host wrote (`bad deck` / `bad skill`, ownership checked), and gets the stored `decks` / `skills` back to build the sim. `siege-finish` re-plays with `siege_matches.decks` / `skills` only and ignores any deck in the body. A match without stored decks (opened the old way) answers 'old rules'.
  - Each device sends the merged input log + the bans (bans are agreed between the devices, so they are part of the claim). `siege_pvp_report_verified`: the **loser's** report or **two equal reports** (winner + bans) record the match once (`_siege_pvp_record`: Elo, wins, 엽전, 해피코인, replay, missions for both); a **winner-only / draw-only** report waits (`pending`) and pays nothing; different reports, a changed claim or a `void` report = `disputed`, nothing paid, no Elo.
  - A waiting claim is recorded by `_siege_pvp_settle(user)` once `claim_at` is 3 min old **and** `joined_at` is 15 min old (`_siege_pvp_const`), called from `siege_state` · `siege_pvp_open` · `siege_pvp_report_verified` — no cron. **One match per call / transaction** (each record locks both players' profile rows). A `void` or a different report arriving any time before that record makes it `disputed`.
  - **A participant's invalid report becomes that player's `void`** (`checkPvpReport` → `void: true` for replay / ban errors; `siege-finish` also does it after SQL 'too fast' / 'bad result'): otherwise an opponent could make the honest report invalid (input flood) and have a solo win claim recorded. The client sends `void` too after a final 4xx (`voidAfterReject` in `api.ts`).
  - Same pair, quick matches: only the first `rated_pair_day` (10) per KST day move Elo / wins / losses (`deltas[].rated`); later ones still pay 엽전 / 해피코인 / missions. This limits Elo trading by instant quits between two accounts.
  - Disputes are counted per user: `siege_pvp_report_verified` calls `_pvp_dispute_add('siege', array[host, guest], 'pvp:<id>')` (table `pvp_disputes`, `20261224234417_pvp_disputes.sql`; read it in the SQL editor to find accounts that keep disputing).
  - A device concedes after its own absence (hidden or offline ≥ 30 s) only when the peer's confirmed tick advanced meanwhile — a player who was already waiting for a vanished opponent and looked away does not lose. The client sends a void after a rejected finish only when the rejection came from our function (`{ error }` body), never for a gateway 4xx.
  - A report whose replay is longer than the time since `joined_at` (`ticks > seconds × tps`) is refused with 'too fast'.
  - Early quit (< 600 ticks) is unchanged: no 엽전 / 해피코인, but wins / losses / Elo are kept — only for a match recorded by the rules above.
  - Client: `finishPvp` sends inputs + bans; `voidPvp` after a hash mismatch or a match that never started; on `pending` the result screen says so and asks again with `pvpStatus` a few times (`PVP_RECHECK_MS`); the rest arrives with the next `siege_state`.
- **Rules version**: `SIEGE_RULES = 3`, `SIEGE_RULES_COMPAT = []`. Bump `SIEGE_RULES` **and** `rules` in a new `_siege_const()` migration whenever the same config + inputs can give a different result (any number in `data.ts`, tick order, targeting, director, AI). Old clients get a reload prompt; runs in flight get 'old rules'.
- `tests/sql.test.ts` compares the latest `_siege_const()` with `data.ts` (`ECON`, `SIEGE_RULES`, `TIERS`, costs). Change a number in `data.ts` → redefine `_siege_const()` in a new migration.
- Latest definitions:

| Object | Migration |
|---|---|
| `_siege_const` | `20261224011357_siege_rules3.sql` |
| `siege_state` (+ settle), `siege_pvp_open` (6 args), `siege_pvp_join` (3 args), `siege_pvp_report_verified`, `_siege_pvp_record` (the payout; keeps the early-quit rule), `_siege_pvp_settle`, `_siege_pvp_const`, `_siege_deck_shape`, `_siege_bans`, `siege_matches.claim_*` · status `disputed`. `siege_pvp_verified` and the old open / join signatures are dropped | `20261224234203_siege_pvp_two_reports.sql` |
| `_siege_state`, `siege_start`, `siege_save_skill`, `siege_special_start` / `_verified`, `siege_daily_ranking`, `siege_replay_list` / `_get`, `_siege_daily_seed`, tables `siege_daily` · `siege_replays`, view `siege_endless_ranking` | `20261223112024_siege_fun.sql` |
| `siege_finish_verified` (with `p_stats`) | `20261208070414_siege_missions.sql` |
| everything else `siege_*` / `_siege_*`, `_cat_progress_siege`, tables `siege_profiles` · `siege_stages` · `siege_runs` · `siege_matches`, views `siege_stage_ranking` · `siege_pvp_ranking` | `20261208022333_siege.sql` |
| `_character_games` | `20261208030521_yokai.sql` |
| `_weekend_games`, `_mission_const` (the `siege` row) | `20261223080556_hduel.sql` |

- 오늘의 도전 is the game's own table + ranking, **not** the shared daily framework (`_daily_games` / `_daily_top_games`): no 해피코인 prize. Special modes pay 엽전 only (owner 2026-12-17: no new 해피코인 payout).
- Ranking tabs: `siege` 🏯 공성 (stars; has a '무한 방어' switch) and `siegepvp` ⚔️ 공성대전 (quick matches only).

## Balance

- `STAGE_POW` (36 numbers) came from `calibrate.ts` (bot at level = region wins 9 of 12, minus 3 / 2 / 0 per sub-stage); region 1 was lowered by hand to 150 · 150 · 95.
- **2026-12-24 (rules 3): the last row (regions 9–12) was raised by hand**, so the bot's lowest clearing level went from 7 · 7 · 10 · 7 to 9 · 10 · 11 · 11 (target ≈ region number). **Running `calibrate.ts` again and pasting its output would overwrite 9–12 with easier values** — keep the last row unless that is intended.
- `tests/fixtures/rules1.json` is stale (9-3, 12-3) and the two replay tests in `tests/compat.test.ts` skip while `SIEGE_RULES_COMPAT` is empty. To keep a later version compatible with rules 3: re-record with `golden.ts`, put 3 in the list, point the tests at it.
- Targets: every hero 40–60 % in random-deck hard-vs-hard; region N clears at hero level ≈ N; region 1 with no upgrades. The coach and the loss tip push 단지 first because a beginner's wall (2-1) is the jar, not levels.

## Invariants and gotchas

- Rule code: integers only, `+ − × ÷ Math.floor/min/max/abs/imul`, all randomness through the seeded `Rng` — bit-identical on iPhone Safari, Chrome and Deno. Never read art or screen size from rules; lane length (2400 px) never depends on the screen.
- All damage of a tick is decided from the tick-start state; inputs inside a tick are sorted canonically (side, then quit → drum → jar → summon by slot), so arrival order never matters.
- Lockstep: input delay 4 ticks (grows to 12), a tick runs only when both sides' inputs are known, `hashState` compared every 100 ticks (mismatch = void, nothing reported). `forfeitPeer()` writes the silent peer's `quit` after 30 s. Both devices send the same merged log and the server compares the two reports (Server → 1:1). After a hash mismatch the device sends `void`, so the other side's report alone is never recorded.
- Peer timeout (30 s) counts **no progress of the peer's confirmed tick** (`Lockstep.lastProgress`, reset while this device is not waiting for the peer) — `ls` without a higher `h`, hashes and emotes do not reset it.
- Peer inputs are capped (`SIDE_INPUT_MAX` = `MAX_INPUTS / 2 − 1` per message and per match; own inputs too): overflow = void, so the merged log never exceeds the server's `MAX_INPUTS`.
- Hidden tab = no frames = no ticks and no messages (the other side waits, then wins). A device that was itself hidden or offline (`PvpLink.online`, `navigator.onLine`) for ≥ 30 s **concedes** when it comes back — only if the peer's confirmed tick advanced while it was away (`ls.theirH` in `battle.ts`; a player who was already waiting for a vanished opponent does not lose) — (`Lockstep.concede()` → its own quit → loser report) instead of forfeiting the peer. It never concedes just because the opponent already claimed — that would let a fake claim + stall win.
- Guest view is mirrored (`FieldView.mirror`): own castle always left and blue. The HUD reads `sim.decks`, not the config (a `fixed` daily swaps the deck).
- Yokai / bosses have **one still picture each** (`src/art/side/`); walking is procedural in `draw.ts` `drawUnit` (hop with a landing squash, waddle tilt, air units flap, bosses slower). Real walk frames were not made.
- Effects (shake, confetti, number pop) are screen-only and off under `prefers-reduced-motion`.
- Playwright: no endless **transform** animation on a clickable element — the drum / jar buttons glow with `box-shadow` only.
- Game names stay plain DOM text (`brand.js`); other players' nicknames go under `data-nobrand`.
- `enterLandscape()` must be called synchronously inside the tap that starts play.
- Loading / drawing (2026-12-25): `src/main.ts` starts `getApi` and the first `state()` while the lobby-capacity check runs, but **not** when `api.pending()` > 0 — `state()` first uploads kept finishes, and a player refused for a full lobby must not upload; then it is called after the check. Reads may start during the capacity wait, uploads only after it. The home screen's `state()` on returning to the tab runs at most once per 30 s (`stateAt` in `app.ts`). `ui/hero.ts` keeps one `HeroArt` per hero and loads the full picture only after the side sheet failed (`imgFailed`).

## Ship together

- A `data.ts` number → `SIEGE_RULES` + a new `_siege_const()` migration (`ECON` is checked by `tests/sql.test.ts`) + `npm run balance`.
- A new `MatchConfig` field → `siege-finish` body + the SQL that stores it + the local API in `api.ts`. For 1:1 it must be stored at `siege_pvp_open` / `siege_pvp_join` (or compared between the two reports like `bans`), never taken from one report.
- 1:1 contract (`siege_pvp_open` / `_join` arguments, `siege-finish` pvp body, `PvpFinish` flags) → SQL + `siege-finish` + `api.ts` + `app.ts` in one push.
- A first-screen or start-button change → `e2e/tests/games.ts`.
