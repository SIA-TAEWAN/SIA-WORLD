# 시아공성전 (games/siege)

Repository-wide rules are in the root `CLAUDE.md`. Spec: `PRD.md`. Art: `ASSETS.md`.

가로본능 lane siege battle: my castle on the left, the opponent's on the right, summoned zodiac heroes walk one lane (ground + air) and fight. Solo = 12 regions × 3 stages against a yokai castle, plus 무한 방어 and 오늘의 도전. 1:1 = quick match (Elo, ban phase) / friend room / AI practice, by lockstep (inputs only). Canvas 2D field + DOM HUD, no Phaser.

## Folder map

- `supabase/functions/_shared/siege/` — **the rules, one copy** for the browser (`src/rules.ts` re-exports), `siege-finish` and the scripts.
  - `data.ts` every number (heroes 13, yokai 9, bosses 12, `STAGE_POW` → `STAGES` 36, `ECON`, `TIERS`).
  - `sim.ts` (engine + yokai director; the top comment lists the tick order) · `replay.ts` · `ai.ts` (`SiegeAi`) · `modes.ts` (endless, daily) · `missions.ts` (15 daily missions) · `rng.ts` · `index.ts`.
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

- Edge Function `siege-finish`: `{kind:'solo', run, inputs}` / `{kind:'pvp', match, decks, skills, bans, inputs}`. Reads the run / match with the service role, answers 'old rules' (409) when its `rules` is not `SIEGE_RULES` (or a plain run of a version in `SIEGE_RULES_COMPAT`), re-plays, then calls `siege_finish_verified` / `siege_special_verified` (run `kind` daily · endless) / `siege_pvp_verified`. Mission stats come from the server's replay.
- **Rules version**: `SIEGE_RULES = 3`, `SIEGE_RULES_COMPAT = []`. Bump `SIEGE_RULES` **and** `rules` in a new `_siege_const()` migration whenever the same config + inputs can give a different result (any number in `data.ts`, tick order, targeting, director, AI). Old clients get a reload prompt; runs in flight get 'old rules'.
- `tests/sql.test.ts` compares the latest `_siege_const()` with `data.ts` (`ECON`, `SIEGE_RULES`, `TIERS`, costs). Change a number in `data.ts` → redefine `_siege_const()` in a new migration.
- Latest definitions:

| Object | Migration |
|---|---|
| `_siege_const` | `20261224011357_siege_rules3.sql` |
| `_siege_state`, `siege_start`, `siege_pvp_verified` (6 args; keeps the early-quit rule), `siege_save_skill`, `siege_special_start` / `_verified`, `siege_daily_ranking`, `siege_replay_list` / `_get`, `_siege_daily_seed`, tables `siege_daily` · `siege_replays`, view `siege_endless_ranking` | `20261223112024_siege_fun.sql` |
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
- Lockstep: input delay 4 ticks (grows to 12), a tick runs only when both sides' inputs are known, `hashState` compared every 100 ticks (mismatch = void, nothing reported). `forfeitPeer()` writes the silent peer's `quit` after 30 s. Both devices send the same merged log; the first valid report records the match.
- Hidden tab = no frames = no ticks and no messages (the other side waits, then wins).
- Guest view is mirrored (`FieldView.mirror`): own castle always left and blue. The HUD reads `sim.decks`, not the config (a `fixed` daily swaps the deck).
- Yokai / bosses have **one still picture each** (`src/art/side/`); walking is procedural in `draw.ts` `drawUnit` (hop with a landing squash, waddle tilt, air units flap, bosses slower). Real walk frames were not made.
- Effects (shake, confetti, number pop) are screen-only and off under `prefers-reduced-motion`.
- Playwright: no endless **transform** animation on a clickable element — the drum / jar buttons glow with `box-shadow` only.
- Game names stay plain DOM text (`brand.js`); other players' nicknames go under `data-nobrand`.
- `enterLandscape()` must be called synchronously inside the tap that starts play.

## Ship together

- A `data.ts` number → `SIEGE_RULES` + a new `_siege_const()` migration (`ECON` is checked by `tests/sql.test.ts`) + `npm run balance`.
- A new `MatchConfig` field → `siege-finish` body + the SQL that stores it + the local API in `api.ts`.
- A first-screen or start-button change → `e2e/tests/games.ts`.
