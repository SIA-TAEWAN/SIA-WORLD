# 오픈빌리지 (games/openvillage)

One shared land (30×30 cells, growing outward) where every player builds their own buildings: farm → city → future → landmarks, part-time jobs (알바) in neighbours' shops, stealing (서리) with a 30 s catch window, abandoned-building demolition, a co-built festival tower and a daily event. The server runs every action. Repository-wide rules are in the root `CLAUDE.md`. Spec: `PRD.md`. Art: `ASSETS.md`.

## Folder map

| Path | What |
| --- | --- |
| `supabase/functions/_shared/openvillage/data.ts` | every number and list (`CONST`, buildings by stage, `DECOS`, `MONSTERS`, trophies, KST helpers, weather) |
| `…/rules.ts` | types (`World`, `Profile`, `Placed`) + all rule functions, `settle`, `josa` |
| `…/action.ts` | `ACTIONS` table, `runAction`, `mustSaveWorld` |
| `…/state-json.ts` | `cleanWorld` / `cleanProfile` (stored JSON → state, defaults for old saves) |
| `supabase/functions/openvillage-action/index.ts` | the Edge Function |
| `src/main.ts` | login, lobby channel, start |
| `src/net/api.ts` | `createSupabaseApi`, local mode + bots, `reasonText` (Korean refusal texts) |
| `src/net/lobby.ts` | presence channel `openvillage-lobby` (max 100), `heist` broadcast |
| `src/ui/app.ts` | HUD, sheets, flows, tutorial bar, 30 s polling |
| `src/ui/map.ts` | canvas map: pan / pinch / wheel, tap a cell |
| `src/ui/minigames.ts` | 4 알바 games (score 0–100, trusted from the device, bounded by the daily limit) |
| `src/ui/art.ts` | art lookup (`import.meta.glob`) + code-drawn fallbacks |
| `src/ui/walkers.ts` · `src/ui/fx.ts` | walking residents · screen effects (presentation only) |
| `tests/` | `rules.test.ts`, `fun.test.ts` (heist · revenge · week · marks · coop · event · trophy · old saves), `save.test.ts` (when the World is saved / sent) |
| `art/build.py` · `spritecook-assets.json` | sheets → `src/art/*.webp` (see `ASSETS.md`) |

## Commands

Run inside `games/openvillage`: `npm run dev` (port 5312, page at `/games/openvillage/`) · `npm test` · `npm run build`.

SQL check (PGlite ≥ 0.4 installed in some folder): from the repository root, `node --experimental-strip-types scripts/pg-ov-fun.ts <pglite folder>` — weekly views, `ov_load` trophy + names, rules → `ov_commit` → `ov_load` round trip, grants, no 해피코인.

## Dev flags

- `?local=1` (dev server / localhost only): no login, same rules on this device, saved in `localStorage` `openvillage:local` (delete the key to start over).
  - Bots: `bot1` · `bot2` online, `bot3` away 4 days (a 폐가 to demolish).
  - 해피코인 1000, every 몬스터 game at 50 plays, all trophy conditions met, joined 4 days ago (서리 works at once).
  - `bot1` robs my fullest building 1 minute after entering, then every 5 minutes (`botHeist`) so 잡기 · 복수 can be tried.
- `?name=<up to 8 chars>`: local nickname.
- Other `localStorage` keys: `openvillage:device` (device id for the second-account check), `openvillage:newsSeen:<me>`. No debug handles on `window`.

## Server side

- **Two states.** `World` = the one shared land (`ov_world`, a single row: items · `seen` · `joined` · `mail` · `net` · `week` · `wanted` · `coop` · `event`). `Profile` = mine (`ov_profiles.state`). An action changes only the caller's Profile and the World. What happens to other people goes into `World.mail[them]`; their next `settle` moves it into their Profile.
- **Edge Function `openvillage-action`**: `ov_load(user)` → `runAction` with server time and `crypto.randomUUID` ids → `ov_commit(...)`. `ov_commit` locks profile then world and checks both versions; `'conflict'` → reload and retry, up to 6 times.
- **World is saved only when `worldChanged`** (`mustSaveWorld`). Not saved: changes that are only finished jobs (`finishJobs` depends only on the item, the time and the owner's stored `seen`) and/or my `seen`. Exception: a `seen` older than 1 hour is written. An action that touches a just-finished item again is saved.
- **Version polling**: the client sends `worldVersion`; if this request did not save the World and the stored version equals it, the reply has `world: null` and the client keeps its World and runs `finishJobs` on it. A mismatch re-fetches with `state`, never repeating the action.
- Replies carry only my own `World.mail` and an empty `net`. One log line per request: `openvillage-action <action> world=<chars> tries=<n> saved=<bool> sent=<bool>`.
- **해피코인**: landmarks (`landmark:<seq>`) and paint (`paint:<seq>`) spend through `_spend_sia_coin`; each 알바 grants one through `_grant_sia_coin('openvillage', 'alba:<day>:<n>')` (reply `coinGot: false` when refused: the 15 s limit, or — since `20261224234105_sec_coin_lock.sql`, openvillage is in `_coin_unverified_games()` — always while the account's new-account reward lock is set, `docs/economy.md`). Nothing else pays or spends 해피코인.
- **Second accounts**: the function stores salted SHA-256 tags (12 hex) of the device id and the IP in `World.net[user]` (up to 4 device tags + the latest IP tag). `sameNet(owner)` blocks 서리 · 알바 · 흔적 · demolishing a 폐가 between accounts sharing a tag. Device id and `x-forwarded-for` come from the client, so this stops only casual second accounts.
- **Trophies / plays**: `ov_load` reads plays of defense / survival / card / dungeon from `sia_coin_logs` and trophy stats from `dodge_profiles.league` / `siege_profiles`.
- No rules-version constant: nothing is replayed. Changing the JSON shape needs only `state-json.ts` (new fields optional or defaulted so old saves open — tested in `fun.test.ts`); SQL stores it as is.

Latest definitions (by migration file):

| What | File |
| --- | --- |
| tables `ov_world` · `ov_profiles`, `ov_commit`, `game_open:openvillage` = false | `20261205053830_openvillage.sql` |
| `ov_load` | `20261223112725_ov_trophy_load.sql` |
| view `ov_ranking` (dev desc, `dev_at` asc; no admins; unseen 3 days left out) | `20261210133708_ranking_no_admin.sql` |
| views `ov_week_seori` · `ov_week_caught`, `_ov_week_now()` | `20261223111857_ov_week_ranking.sql` |
| `_delete_character` (shared; cleans items · seen · joined · mail · net) | `20261226152050_support_retention.sql` |

Ranking tab `openvillage` in `shared/ranking-dialog.js`; the two weekly views are modes of that tab and are not in 전체랭킹.

## Invariants and gotchas

- **Rules live once** in `_shared/openvillage/`; the client imports them directly. Everything in `settle` must be deterministic (whoever loads first writes the same thing): no `Math.random`, daily things come from `dayHash(kstDay)`. Screen-only code (`walkers.ts`, `fx.ts`) may use `Math.random`.
- `settle` order: `rollWeek` → `finishJobs` → `finishHeists` → mail → new day (attendance, upkeep) → expire hearts → `startCoop` → `rollEvent` → recount.
- **Time**: server time everywhere (`api.now()` = device clock + offset). KST day for limits, weather, weekday sale, event hours.
- The World is stringified once in `runAction` and the clone parsed from that string — do not add another full clone (the World is large).
- Placement: an item covers `size × size` from its top-left; a 재건축 to a bigger type covers the new size while building. `free()` refuses the reserved coop site.
- Upgrade completion moves `acc` forward so the amount already accumulated keeps its old-level value.
- Dev is recomputed on every settle: my items' `dev` + `profile.keep`. Stage unlocks never close.
- `taken` > 0 = robbed until the owner collects. Ruined owners (3 days unseen) stop accruing.
- The `festival` building is owned by `VILLAGE_OWNER` (`'*'`): never a ruin, no income, cannot be demolished / robbed / rebuilt.
- The `heist` broadcast is only a notice; the screen also finds heists from the World at every poll and the server judges by `heist.at`. The server does not check where the player is looking for `grab` / `trade`.
- Wording: particles after a name go through `josa(word, '이', '가')` — never write '이(가)' by hand; amounts are written without a particle. Other people's names go under `data-nobrand`.
- Loading / drawing (2026-12-25): `ui/map.ts` keeps its draw lists (`listItems` · `listRoads` · `listSolid`) and rebuilds them only when the World object or `o.rev()` changes (`app.ts` passes `rev: () => snap`). `net/api.ts` keeps the same World object on a `world: null` reply and changes it in place, so anything that changes the World must replace `snap` (or the map keeps drawing the old lists).
- Playwright: no endless transform animation on a clickable element (buttons do not animate their own transform).
- Known gap: `_delete_character` does not clean `week` / `wanted` / `coop.donors` / `marks` / `event.by`; a deleted id stays until it ages out. The views join `rank_profiles` and the screen shows '이웃' for an unknown id.

## Ship together

- `data.ts` / `rules.ts` / `action.ts` / `state-json.ts` are used by both the client build and `openvillage-action` — one push deploys both.
- A new action: add it to `ACTIONS`, add its refusal reasons to `reasonText` in `src/net/api.ts`, and its `out` key to `OUT_KEYS`.
- A number change in `data.ts`: update the tables in `PRD.md`.
- A new building / decor id: add its sheet cell to `SHEET` in `art/build.py` (or it is code-drawn).
