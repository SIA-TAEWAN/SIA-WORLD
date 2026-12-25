# 시아마을 — feature notes

Overflow of `CLAUDE.md`: how each feature is saved and drawn, and the owner decisions behind some numbers. Rules and numbers themselves are in `PRD.md` and `supabase/functions/_shared/village/`.

## 1. Save paths in `village-action`

| Action | Reads | Saves with | Notes |
|---|---|---|---|
| Most actions | `village_load(user, stats)` | `village_commit(user, version, t, state, action, spend, spend_ref, entry)` | `stats` (other games' records) are read only for `state` [true] (entry) and `monuments`, not for the 1-minute reload. A non-entry `state` that changed nothing (`unchanged`) and spends nothing is not saved |
| `praise` [target] | same | `village_praise_commit(user, version, t, state, target, points)` | Locks both rows (smaller user id first). SQL-only rejections: `'no village'`, `'already praised'`, `'praise limit'`. Adds the `village_praises` row and the target's `praise_count`, `prosperity`, `version` |
| `seori` [target, building] · `seori_look` [target] | + `village_load_target(user)` (returns `null`, never creates a village) | `village_seori_commit(user, version, t, state, target, target_version, target_state)` | Checks **both** versions. The target is saved with `p_action 'seori_victim'`. `seori_look` saves nothing |
| `fest_give` · `fest_claim` · `fest_look` | + `village_fest_info` (totals, `ActionCtx.fest`) | `village_fest_commit` (village + gift in one transaction) | Month = KST `yyyymm`. Admins are not counted |
| `admin_set_state` | — | `village_commit` | The only action for which `village_commit` deletes building rows |

- All of these functions are service-role only. Clients cannot `select` `village_profiles` directly (`20261205064616_village_hide_cast.sql`).
- `village_commit` with `p_entry` sets an admin account's 엽전 and 해피코인 to 10,000 on entry. That is SQL, not a rule.
- The answer keeps the old RPC shape: state plus `id` · `harvest` · `sold` · `gift` · `stats` · `claimed` · `seori` · `visit` · `cast` · `fish` · `gain` · `fest`.
- The PGlite check covers every action, two-user praise, the two-version seori conflict, permissions, and the list of functions that may exist.

## 2. 서리

- The roll (0–99) is drawn once per request with `crypto.getRandomValues` and reused on retries.
- `seoriBlock` order: self → already raided → seori limit → need coin → too small → raided enough. Then: no building · nothing to take · storage full.
- Stealable buildings are data-driven: `canSeoriType` = has `product` or a recipe. A new processing building joins by getting a recipe. `NO_SEORI` = coin · fish.
- Stored per village: `seori_day` / `seori_done` / `seori_wins`, `raid_day` / `raid_n`, `news` (newest first, `CONST.news_max`). `_village_json` also sends the owner's `nickname`; `_village_visit_json` sends `seoriWins`, `fishDex`, `specDex` counts and each building's `accAt`.
- Both villages are settled to the later of the two read times before the rule runs.
- Screen: in a visit the scene shows only [서리] bubbles (`scene.setSeori`), never harvest bubbles. `seoriBusy` removes the other bubbles after the first tap. While visiting, the 1-minute reload of the own village is skipped; `endVisit` reloads once. News "seen" mark: `localStorage siavillage:newsSeen:<user id>`.
- Tests: `tests/seori.test.ts`; PGlite user `r` in `pg-expect.ts` (steps carry `roll` and the victim's expected state).

## 3. 낚시

- `fish_cast` [lake id] stores `profile.fishCast` `{ lake, at, bite, fish }`. The function draws the fish roll and the bite delay. `hideCast` blanks `fish` in every answer.
- `fish_reel` [dt]: `dt` is measured on the device from receiving the cast answer to the tap. Success is judged on `dt` (`bite ≤ dt ≤ bite + window`). Server time is only a sanity check, because network latency is always inside it: `(dt − bite) − fish_early ≤ now − (at + bite) ≤ window + fish_late_max`. `fish_late_max` is 6,000 ms to absorb cold starts and conflict retries. The cast is cleared either way.
- Energy: `settle` calls `fishBank` first, which writes energy up to now and keeps `fishAt` = now while full. So a second lake (or losing one) changes the maximum without an instant refill.
- December (KST): 빙어 takes 20%p from 붕어; `ROLL_ORDER` keeps the other fish on the same roll ranges.
- Screen: `lakeBox` → `startFishing` overlay. The reel bypasses the action queue. Auto-miss fires at `bite + window + 1.2 s`. A `MutationObserver` ends fishing however the overlay is removed. A level-up waits in `levelWait` until fishing ends. Local mode sets the cast's `at` to `now − dt`.
- Tests: `tests/fish.test.ts`; the December fishing block at the end of `pg-expect.ts`.

## 4. 특산품, 과일, building rules

- `craft(id, n, recipe?)` stores `b.recipe` only for types with more than one recipe (장독대).
- Ripening (`RIPEN_SEC`, 수박밭): `collect` skips an unripe building, so 보관 and 업그레이드 drop the unripe fruit (`askLoss` warns). The scene swaps to the `ripeKey` texture.
- Favourite-specialty and fish asks appear only when the village can make the item now (`canMakeRes`); otherwise a normal ask is generated.
- 특산품 도감 `profile.specDex` fills when a finished batch is collected; fish 도감 `fishDex` when caught. Prize decor goes to storage once.
- Decor direction `village_buildings.dir` (0–2): 돌담 0 horizontal · 1 left vertical · 2 right vertical (separate art); other decor 0 as drawn · 1 mirrored (`flipOf`).
- The specialty shops have `FREE_N` = their maximum, so they never pay the ×1.3 growth.

## 5. 마을 일 (`fun.ts`, `fun-data.ts`, `siege.ts`)

- Saved in one jsonb column `village_profiles.fun` (≤ 16,000 bytes) = `profile.fun`; `cleanFun` guards the shape. `funTick` (called by `settle`) brings guests and quarrels by the clock.
- Actions: `guest_pick` [0|1|2, guest id shown] · `story_read` [id] · `quarrel_end` ['a'|'b'|'cake', a, b shown] · `guard_on` · `trip_go` [place, crew] · `trip_back` · `siege_fight` [stage, [[id, x, y]…]] · `fest_look` · `fest_give` [n] · `fest_claim` ['now'|'old'].
- The seed of `guest_pick` / `trip_back` / `siege_fight` comes from the function (`ActionCtx.seed`).
- 요괴 습격: the server runs `runSiege` and answers win + seed + `lv`. The screen replays the same `Siege` class in `src/scenes/raid.ts`. The new state is applied only when the replay ends (`raidEnd`); reloads are skipped meanwhile.
- Sheet: `src/ui/events.ts` (tabs 손님 · 지키기 · 탐험 · 이야기 · 축제); buttons go through `eventClick` in `src/ui/village.ts`.
- Tests: `tests/fun.test.ts`.

## 6. Loading

- `main.ts` is a small boot chunk. The village UI + Phaser chunk is fetched with `import('./ui/village')` from the first line. `index.html` has `modulepreload` for the shared login modules.
- After login, the lobby check (`enterLobby`) and the first village read run in parallel. A player bounced by the cap has therefore already run one entry read — accepted.
- `enterLobby`: when the presence list containing me arrives it waits `GRACE_MS` 300 more, with `SETTLE_MS` 900 as the upper bound. `seen` = device clock + last measured server offset (`clockOffset`, `localStorage siavillage:clockOffset`). `tests/lobby.test.ts`.
- Art is fetched in parts (`art-files.ts`): before the scene only `artKeysFor(village)` = `BASE_ART` (everything that is not a building picture, plus `b-tree-1`) + the standing buildings' current looks. `showVillage` waits for fonts and `artUrls()` (at most `PREFETCH_WAIT_MS` 15 s), shows `.field-loading` with a percentage, and keeps the screen `booting` (menus disabled) until the scene's `onReady`.
- The rest loads after `create`, two at a time (`artCold`). A building whose picture is not there yet goes through `scene.artKey(key)`: a code drawing under `fb:<key>` now, the file through the urgent queue (`artHot`), then `swapArt`. Failed files stay code-drawn (`artFailed`).
- Visits call `scene.ensureArt(artKeysFor(thatVillage), 1500)` first.
- If the scene is not ready within `BOOT_WAIT_MS` 60 s the loading mark becomes 다시 시도.
- Reload throttle (2026-12-25, `ui/village.ts`): the periodic tick does nothing while `document.hidden`; on becoming visible `reload()` / `loadInbox()` run only when the last reply / inbox read is older than `FRESH_MS` (30 s).
- Small pictures in sheets (`art()`) are plain file URLs with `loading="lazy"`, falling back to code drawings on error.

## 7. Residents on screen

- Walkers use the shared side-view sheet `shared/images/side/<id>.png` (192 px cells, faces right, feet at y = 186; spec in `art/spritecook/side/notes.json` at the repo root). `poseWalker` picks the cell: run1–4 every `WALK_FRAME_MS` 145 ms, idle at rest, attack ↔ idle at a workplace, jumpUp → jumpDown for `scene.cheer(id?)`.
- Movement is `src/scenes/walk.ts` (`stepWalk`, `faceLeft`; `tests/walk.test.ts`).
- If the sheet fails to load (or has fewer than 10 cells) the walker falls back to `shared/images/zodiac/full/<id>.png` moved in code.

## 8. Owner decisions and tuning facts

| Date | Decision |
|---|---|
| 2026-12-03 | `MARKET_LIMIT` doubled: upgrade coin was blocked by the market limit while materials piled up |
| 2026-12-06 | `STORAGE_CAP` doubled (300 … 6,000): buildings bank 12 h but a warehouse filled in 3–5 h. `HALL_CAP` unchanged |
| 2026-12-07 | Every upgradable building must have a level effect (주민 집 coin %, 사당 affinity %, 지신 문 prosperity) |
| 2026-12-07 | 30 monuments for the 15 later games (20 / 40 points each pair) |
| 2026-12-09 | `mon_card5` needs card mastery 2 (was 5) |
| 2026-12-15 | 마을 일: nothing is lost by missing or losing, and no 해피코인 is paid out |

- Pace target: level 30 in about two months without 해피코인. After the 163 review `npm run pace` gave 58.0 days on 8×8 and 57.0 with `PACE_LAND=1`. The land run is sensitive to `extra_exp_pct` (70 → 46 days): re-run both after changing exp, prices or goals.
- The first 15 minutes were simulated on 2026-12-10 (goal follower, one action per 5 s): level 2 ≈ 1 min 10 s, level 3 ≈ 4 min, market at 7.5 min, never short of resources.
- A new village's first three asks are identical. A player who serves them before the level-2 goal "주민의 부탁을 들어주세요" finds all three slots resting for 20 min; the goal row shows `⏳ n분 뒤` (`askWait`) instead of changing the rule.
- `public/art` (263 files, about 3.1 MB) is already palette PNG; lossless WebP saved only 11% when measured on 2026-12-07, so it stays PNG.
