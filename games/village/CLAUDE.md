# 시아마을 (games/village)

Only what is specific to this game. Repository-wide rules (deploy, SQL conventions, `shared/*.js`, adding a game) are in the root `CLAUDE.md`.

An idle village builder (Phaser 3, portrait 720×1280, login required). The player builds on a square grid, harvests what buildings bank over real time, serves requests of the 12 zodiac residents (+ a bought cat) and raises 번영도 for the ranking. Other villages can be visited, praised and raided (서리). The server is the truth: every state change runs the shared rules on server time.

- Spec and numbers: `PRD.md`. Art and sound: `ASSETS.md`.
- Per-feature server and screen details (praise / 서리 / fishing / 마을 일 save paths, loading pipeline, walkers, pace targets): `NOTES.md` — read it before touching one of those.

## Folder map

| Path | What |
|---|---|
| `supabase/functions/_shared/village/` | **The rules, once.** `rules.ts` (state, settle, every rule), `action.ts` (`ACTIONS`, `runAction`), `balance.ts` · `buildings.ts` · `residents.ts` · `goals.ts` · `monuments.ts` (numbers and tables), `fun-data.ts` · `fun.ts` · `siege.ts` (마을 일), `state-json.ts` (server JSON → state) |
| `supabase/functions/village-action/index.ts` | The only Edge Function |
| `src/game/rules.ts` · `fun.ts`, `src/data/*.ts` | Re-exports of the shared files (screen code imports these paths). `src/data/showcase.ts` = the 전시 마을, `src/game/goal-hint.ts` = where a goal tap leads |
| `src/main.ts` | Small boot chunk: login, lobby cap (`net/lobby.ts`, 30), first load, art prefetch |
| `src/net/api.ts` | `act()` calls to `village-action`, the SQL RPCs that remain, and the whole local mode |
| `src/ui/village.ts` | The screen (HUD, sheets, all buttons). `events.ts` = 마을 일 sheet, `fx.ts` = effects, `icons.ts`, `vsound.ts`, `people.ts` |
| `src/scenes/` | `VillageScene.ts` (field), `raid.ts` (요괴 습격 replay), `art-files.ts` (file list, prefetch — no Phaser), `art.ts` (code-drawn fallbacks), `walk.ts`, `sky.ts` |
| `art/` | `sheets/*.png` SpriteCook originals, `build.py` → `public/art/*.png` |
| `scripts/` | `pace.ts`, `sqlrows.ts`, `siege-sweep.ts`, `pg-expect.ts` · `pg-action-check.ts` · `pg-ids.ts` |

## Commands (run in `games/village`)

| Command | What |
|---|---|
| `npm run dev` | Vite on port **5294** (strict), served at `/games/village/`; other paths serve the repo root |
| `npm test` | vitest (timeouts and workers come from the repository-root `scripts/vitest-load.ts` — no per-test timeout arguments) |
| `npm run build` | `tsc --noEmit && vite build` |
| `npm run pace [-- days visits minutes]` | Growth simulation with the real rules. Env switches `PACE_LAND=1`, `PACE_CAT`, `PACE_SKIP`, `PACE_EXP/UP/COIN/MKT/DIV/EXTRA/GROW/FRUIT` are explained at the top of `scripts/pace.ts` |
| `npm run sqlrows` | Prints the SQL `values` rows for `_village_residents` / `_village_monument_defs` from the data files |
| `npx vite-node scripts/siege-sweep.ts` | Best 요괴 습격 stage per village level (bare / equipped) |
| `npx vite-node scripts/pg-expect.ts > <pg>/village-expect.json && npx vite-node scripts/pg-action-check.ts -- <pg>` | PGlite check: replays every action through `village_load` → `runAction` → the commit functions on real Postgres and compares each step. `<pg>` = a folder with `@electric-sql/pglite` ≥ 0.4 |

After a rules or SQL change run `npm test` **and** the PGlite check.

## Dev URL flags

`?local=1` works only on the dev server or localhost (`LOCAL_MODE` in `api.ts`): no login, same rules, saved in this browser. All flags below need it.

| Flag | Effect |
|---|---|
| `name=` | Nickname (8 chars) |
| `fresh=1` | Reset the saved village |
| `rice=` `wood=` … (any `RES_IDS` key) · `sia=` | Set a resource · 해피코인 |
| `lv=` · `land=0..6` · `aff=` · `goal=` | Village level · land stage · every resident's affinity points · goal index |
| `town=1` · `town=showcase` | A grown village · the 전시 마을 |
| `cat=1` / `0` / `cond` | Cat owned / not owned, condition met / not met |
| `praised=n` | n freshly received praises |
| `fast=n` | Time runs n× |
| `mon=stat:n,…` | Other games' records for monuments (`STAT_IDS`) |
| `admin=1` | Behave like an admin account |
| `hour=22` | Fix the KST hour for the sky |
| `visit=<user id>` | Open that village's visit after the scene is ready (works without `local` too) |

In local mode `window.__village = { state, api, scene, game }`. Festival totals are simulated.

## Server

- One Edge Function, `village-action`: body `{ action, args }`. It loads with `village_load(user, stats)`, runs `runAction` with server time, new building ids from `crypto.randomUUID` and server-drawn randomness (`ActionCtx.roll` / `bite` / `seed`), then saves with `village_commit` — except a plain `state` read (the 1-minute reload, not entry) that changed nothing and spends nothing, which is not saved — (optimistic lock on `village_profiles.version`; `'conflict'` → reload and retry, up to 4 times). Rule rejections are 400 `{ error }`.
- There is **no rules-version constant**. Client and function import the same files, so a rules change ships by deploying both from the same commit.
- SQL keeps only storage, permissions and money (`_spend_sia_coin`, refs `special:<type>` · `land:<stage>`), plus two ordered lists that must match the data files: `_village_residents()` and `_village_monument_defs()`. Numbers that also live in SQL: the `resources` column default (= `START_RES`) and `_village_praise_per_day()` (= `CONST.praise_per_day`). `tests/sql.test.ts` checks all of these.
- Still plain SQL RPCs: `village_visit`, `village_praise_inbox` / `village_praise_seen`, view `village_ranking`, `village_admin_villages`, `buy_character('village','cat')`.

Latest definition of each object:

| Object | Migration |
|---|---|
| `village_load` | `189_require_open.sql` |
| `village_commit`, `_village_json`, `village_fest_commit`, `village_fest_info`, table `village_fest_gifts`, column `village_profiles.fun` | `20261215093652_village_fun.sql` |
| `village_seori_commit`, `village_load_target`, resource keys / `spec_dex` / fishing / seori columns | `163_village_update.sql` |
| `_village_visit_json` | `165_village_review.sql` |
| `village_praise_commit`, `_village_praise_per_day` | `148_village_drop_old_rpcs.sql` |
| `_village_monument_defs` | `20261209055327_village_monument_card2.sql` |
| `_village_game_stats` | `20261207063222_bubble_max_round.sql` |
| `_village_residents` | `077_cat_village.sql` |
| `_cat_progress_village` | `131_village_wall_dir.sql` |
| `village_ranking` (view, admins excluded) | `063_village_admin_free.sql` |
| `village_visit` | `052_village_ranking.sql` |
| `village_praise_inbox`, `village_praise_seen` | `091_village_praise_inbox.sql` |
| `village_admin_villages` (view) | `064_village_admin_visit.sql` |
| Client `select` on `village_profiles` revoked | `20261205064616_village_hide_cast.sql` |
| Village-name word mask trigger | `20261218054649_nickname_words.sql` |

## Invariants and gotchas

- **Change rules only in `_shared/village/`.** No randomness or clock inside rules: time is the `now` argument, rolls come through `ActionCtx`. Never let the device decide a roll.
- `siege.ts` is replayed on the screen (`raid.ts`) from the server's seed, with integer milli-cells at 10 ticks/s. Client and function must run the same `siege.ts`.
- `village_commit` merges every numeric resource key and upserts every building row per action. A new resource needs only the column default and check; props are capped at `PROP_TOTAL` because of the upsert cost.
- Show and charge prices with `nextCost(s, type)` / `upCost(s, b)`, not the raw table (the ×1.3 growth past `FREE_N`).
- `special` is 된장. The id is kept for saved villages, asks and logs.
- `fish_cast` answers are passed through `hideCast`; the device must never learn the fish before reeling.
- A new upgradable type needs a level effect (`tests/upgrade-effects.test.ts` fails otherwise). A new building without a PNG goes into `NO_FILE` (`art.ts`).
- A new action goes into `ACTIONS`, the `act()` call in `api.ts`, and `pg-expect.ts`.
- A new resident or monument: add the data row, run `npm run sqlrows`, paste into a new migration (see the map above), add art.
- Effects (`fx.ts`, rolling resource numbers, confetti, raid camera shake) are presentation only and skip under `prefers-reduced-motion`. Buttons do not animate their own `transform` — Playwright cannot click an element with an endless transform animation.
- E2E smoke starts on `text=짓기` (`e2e/tests/games.ts`).

## Ships together

- Rules change → client build + `village-action` deploy from the same commit.
- New resource / column → migration + `state-json.ts` + `balance.ts`.
