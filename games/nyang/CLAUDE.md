# 시아집사 (games/nyang)

Game-specific notes. Repository-wide rules (deploy, SQL conventions, `shared/*.js`, adding a game) are in the root `CLAUDE.md`. Spec: `PRD.md`. Art: `ASSETS.md`.

## What it is

One-player cat care game, portrait, DOM (no canvas engine). Adopt up to 4 cats, keep four needs up, raise love to level 10, grow flowers, decorate two rooms, take photos, visit neighbours. Time runs on the server clock while the game is closed.

## Folder map

| Path | What |
|---|---|
| `supabase/functions/_shared/nyang/rules.ts` · `balance.ts` | **The only copy of rules and numbers.** `src/game/rules.ts` · `src/data/balance.ts` just re-export them |
| `_shared/nyang/action.ts` | `ACTIONS` (27 actions) · `runAction` · `checkState` (integers only) |
| `_shared/nyang/state-json.ts` | `cleanState`: server JSON → `NyangState` (screen and function share it; keeps `flip`) |
| `supabase/functions/nyang-action/index.ts` | Edge Function: load → rules at server time → commit |
| `src/net/api.ts` | `NyangApi`: server (`act()`) and local (`?local=1`, localStorage `siaNyang:local`), dev flags, fake neighbours `NEIGHBOURS` |
| `src/game/visit.ts` | pure rules for 이웃집 구경 · 칭찬 (mirrors SQL 135) |
| `src/ui/room.ts` | main screen: room + veranda slide, bowls, litter, info sheet, hint line, bottom nav, summary, greeting |
| `src/ui/behavior.ts` · `mind.ts` · `path.ts` | what cats do (`think`, `PICKS`), one-cat-per-spot claims (`Claims`), grid A* around furniture |
| `src/ui/cat.ts` · `catart.ts` · `src/game/recolor.ts` | `CatActor`, pose → art table `POSE_IMAGE`, fur recolour, pattern sheets `PATTERNS` |
| `src/ui/deco.ts` · `furn-geo.ts` · `attic.ts` | 꾸미기 (`Furnishing`, `decoIssues`), mirror / art-overlap geometry, attic |
| `src/ui/veranda.ts` · `shop.ts` · `play.ts` · `treats.ts` · `album.ts` · `share.ts` · `adopt.ts` · `home-visit.ts` | garden, shop, play minigame, churu + brush, album + photo capture, photo save / share, shelter, neighbour view |
| `src/ui/fx.ts` | presentation-only effects (number roll, coin fly, level-up burst); skipped under reduced motion |
| `src/data/*.gen.ts` | generated — do not edit (`poses.gen.ts` · `world.gen.ts` from `art/build.py`, `furn-profile.gen.ts` from `scripts/furn-profile.py`) |

## Commands

Run in `games/nyang`. Dev port **5303** (`/games/nyang/`).

- `npm run dev` · `npm test` · `npm run build`
- `npm run pace` — love / 엽전 / adoption curve per personality × visits a day (`-- 2` = two visits only)
- PGlite check of the live path (load → rules → commit, all migrations, ≈1841 steps + grants · RLS · remaining function set):
  `npx vite-node scripts/pg-expect.ts > <pg>/nyang-expect.json && npx vite-node scripts/pg-action-check.ts -- <pg>`
  `<pg>` = a folder outside the repo with `@electric-sql/pglite` ≥ 0.4 (0.3.x has no pgcrypto bundle).

Run `npm test` + the PGlite check after any rules or SQL change.

## Dev flags (localhost / dev server only)

`?local=1` runs without login on the same `_shared/nyang` rules. Flags marked ¹ apply once and are removed from the address.

| Flag | Effect |
|---|---|
| `&time=10` | clock ×N (1–3600) |
| `&skip=6h`¹ | jump ahead (`s` `m` `h` `d`); `7h` shows the greeting, a day jump finds pattern kittens |
| `&reset=1`¹ | start over |
| `&love=7`¹ | first cat's love level |
| `&cats=4`¹ | adopt up to N at once |
| `&toys=1`¹ · `&churu=5`¹ · `&gift=1`¹ · `&coins=`¹ · `&sia=`¹ · `&seeds=`¹ | toys · churu per flavour · forced present · 엽전 · 해피코인 · seeds per kind |
| `&furn=1`¹ | all furniture + box + 3 sunflowers / roses |
| `&attic=1`¹ | open the attic with its 12 pieces and start there |
| `&pattern=tuxedo,calico` | pattern art by slot (`none` clears) |
| `&gallery=1` (`&pose=`) | every colour × pose sheet |
| `&visit=nb-1` | start in a fake neighbour's home (server mode: `?visit=<user id>`) |

Console (local mode): `__nyang.act(slot, 'tower' | 'groom' | 'sleep:<furniture id>' …)`, `__nyang.room('attic' | 'living')`, `__nyang.grid()`, `__nyang.clear()`.

## Server side

Every state change is one call to Edge Function `nyang-action` with `{ action, args }`:
`nyang_load(user)` → `runAction` (server time) → `nyang_commit(user, version, t, state, spend, entry)`. Both SQL functions are service-role only. `nyang_commit` uses an optimistic lock on `nyang_profiles.version`; on `'conflict'` the function retries (4 attempts). Rule rejections return 400 `{ error }` (`RuleError` text). The periodic reload (`state` with `false`) skips `nyang_commit` when the rules changed nothing, no 해피코인 is due (`siaDue` 0) and every cat was saved within `LOVE_SAVE_SEC` (600 s); the screen still gets the computed state.

There is **no rules-version constant and no SQL copy of the rules**. A rules or balance change needs no migration.

Latest definitions:

| Thing | File |
|---|---|
| tables `nyang_profiles` · `nyang_cats` · `nyang_pots` · `nyang_album`, `_nyang_pay`, `_nyang_now`, `_nyang_day` | `123_nyang.sql` (`nyang_profiles` columns added by 134 · 135 · 137 · 20261218014025) |
| `nyang_load` | `189_require_open.sql` (137 + `_require_open`) |
| `nyang_commit`, `_nyang_json` | `20261218014025_nyang_release.sql` |
| `nyang_praises`, `nyang_visit`, `nyang_praise`, `nyang_praise_inbox`, `nyang_praise_seen`, `_nyang_visit_json`, `_nyang_praise_per_day` | `135_nyang_visit.sql` |
| `_nyang_room_items` | `147_nyang_drop_old_rpcs.sql` (also dropped every old per-action RPC and rule helper) |
| view `nyang_ranking` | `20261210133708_ranking_no_admin.sql` |
| Storage bucket `nyang-photos` + policies | `20261207013004_nyang_photos.sql`, policies re-created in `20261208061254_seoul_restore_auth_storage.sql` |

What SQL still does: storage, grants / RLS, spending 해피코인 (`spend` → `_spend_sia_coin`, ref `buy:<buySeq>`), paying due 해피코인 (`_nyang_pay` → `_grant_sia_coin(user,'nyang','care:<n>')`; unpaid ones wait in `sia_due`), `love_at` for the ranking, admin accounts reset to 10,000 엽전 / 해피코인 on entry, visit / praise, the ranking view.

**Values copied in SQL** (visit / praise only) — changing one needs a new migration; `tests/sql.test.ts` compares them:
`DEFAULT_ITEMS` · `BASE_FURNITURE` · box ownership via `toy:box` (`_nyang_room_items`), `BASE_STYLE` (`_nyang_visit_json`), `PRAISE_PER_DAY` 5 · `PRAISE_LIST_MAX` 20 (`_nyang_praise_per_day` · `nyang_praise_inbox`).

`tests/sql.test.ts` `FILES` lists 123 · 126 · 134 · 135 · 136 · 137 · 147 · 20261218014025; add a new migration there when it redefines a nyang function. Its `KEEP` list must equal the one in `scripts/pg-action-check.ts`.

## Adding or changing things

- New action: `ACTIONS` (`action.ts`) + client `act()` in `api.ts` + steps in `scripts/pg-expect.ts`. No SQL unless it touches money or new tables / columns.
- New state field: `rules.ts` + `state-json.ts` + (if stored) `_nyang_json` / `nyang_commit` in a new migration. For the release columns `nyang_commit` coalesces a missing field to the stored value, so an older Edge Function cannot wipe it — do the same for new ones.
- Balance-only invariants (pot prices, blocked cells, attic shop items, churu price, free basic food, `attic_need`) are in `tests/balance.test.ts`.
- First screen or start button changes: update `e2e/tests/games.ts` (`button.kitten`, `#adoptGo`).

## Invariants and gotchas

- All time is server seconds; needs are not stored but computed from the last-care record (`settle` gives the same result however the interval is split). Numbers in state are integers (`checkState` refuses NaN / fractions).
- Randomness in rules is the deterministic `mix(seq, k)`; shelter kittens and pattern days depend only on the KST day (same for everyone).
- Daily caps compare the KST day with `<`, so a clock going backwards never reopens them.
- Cold: the "at floor for `sick_sec`" timer starts from `max(floor time, wellAt)`; without it a cured cat fell ill again at once.
- A cat's identity in `nyang_commit` is slot + `adopted_at` + name + colour + personality. Releasing renumbers slots from 1; photos' `slot` / `mate.slot` follow and a moved cat keeps its `love_at`.
- Furniture lives in one room only: `place` drops it from the attic layout and `place_attic` from the living room. Layout items may carry `flip: true`; only the art is mirrored (`.mirror`), use spots are mirrored through `furn-geo.ts`. `zodiac_shelf` cannot flip (`NO_FLIP`).
- 꾸미기 refuses art that overlaps a same-row neighbour (`artClashes`, tolerance `ART_TOL`) and blocks saving when bowls or litter are unreachable (`checkReach`). Old saved layouts that break this are still drawn.
- Pattern (`tuxedo` · `calico`) is looks only. A pattern cat is drawn from its own sheet whatever its `color`, and falls back to the plain colour if the file fails to load. Album rows store no pattern: a redrawn photo uses the current cat of that slot.
- The screen drops late states (older server `now`).
- Presents are rolled only on entry (`state(true)`), never while the screen stays open.
- Loading / drawing (2026-12-25): `src/main.ts` starts `getApi()` during the lobby-capacity wait, but `api.state(true)` (it records the entry) stays after the verdict so a refused player is not recorded as entered. `ui/room.ts` skips the 60 s refresh while the tab is hidden and, on return, re-asks only when the last reply is older than 30 s (`ui/home-visit.ts` has the same 30 s rule). `ui/catart.ts` builds only `FIRST_ART` (sit + walk cycle) up front; the other poses go through one shared `restQueue`, one sheet at a time, dropped when the room scale changes. Visit / praise RPCs wait at most `FN_TIMEOUT_MS` (20 s).
- Photos: `captureRoom` (`modern-screenshot`, JPEG ≈640 px) uploads to the private bucket `nyang-photos/<user>/<photo id>.jpg` (512 KB, JPEG only). PGlite has no `storage` schema, so that migration skips itself there. The album falls back to a redraw from `nyang_album` fields. Deleting a photo or releasing a cat also removes the files.
- Photo save / share (2026-12-25): the photo viewer's `[data-share]` button (`ui/album.ts` `photoPng` + `ui/share.ts`, `tests/share.test.ts`). Only on a tap: the visible `.photo.big` element (picture + caption: behaviour · cat name · date) is rasterised to PNG with the already-bundled `modern-screenshot` (`domToBlob`) — one path for both captured JPEGs and CSS-redrawn photos. The captured picture is fetched by us first and handed in through `fetchFn` (a failed fetch fails the share instead of producing a blank image); `style.position: 'relative'` is required because the library strips the root's `position` and the absolutely placed floor / cat / caption would shift by the border. Then `navigator.share({ files })` when `canShare` accepts the file (no `title` / `text` / `url`), else `<a download>` of a `blob:` URL. `AbortError` = cancelled, silent; `NotAllowedError` after the render wait = keep the file and ask for one more tap (`'again'`). Nothing is uploaded; the file name is `happy-jipsa-photo-<id>.png`. Text in the PNG uses the device font (`font: false`, as `captureRoom`).
- Playwright: no endless `transform` animation on a clickable element. Buttons do not animate their own transform; the "needs care" wobble is on the inner `.pic`.
- 키우기 games are excluded from the auto-close (`_auto_close_excluded`, `20261207085853_game_auto_close.sql`).
- Waiting mark: `act()` in `src/net/api.ts` adds `body.nyang-wait` when a server call takes over 0.7 s (a small spinner at the top, `style.css`) and removes it when the last pending call ends.

## Ship together

- Rules in `_shared/nyang/` change the client bundle and `nyang-action` in the same push.
- A stored state field, or a value copied in SQL: migration + rules + client in one push.
