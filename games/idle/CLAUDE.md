# 엘리멘탈 나이츠 키우기 (games/idle)

Game-specific notes. Repository-wide rules are in the root `CLAUDE.md`. Spec: `PRD.md`. Art and sound: `ASSETS.md`.

Idle RPG, portrait, single player, lobby group 엘리멘탈. Up to four element knights fight on their own; the player trains, equips, picks the lead, presses ultimates and collects what piled up while away. One `stage` number per player: a boss every 10 stages, a region boss every 20, six regions × 20 stages repeating as 어려움 / 악몽 after 120. State is computed on the server (root `CLAUDE.md` 'Server rules for a new game', option 2; model `games/nyang`).

## Folder map

| Path | What |
| --- | --- |
| `supabase/functions/_shared/idle/` | Rules, shared with the server: `balance.ts` (every number `B`, regions, `EXP`, relics, achievements, `powi`), `rules.ts` (`IdleState`, `advance`, `runAction`, `bossOutcome`, `cleanState`, `ACTIONS`), `rng.ts` (seeded; the seed is in the state) |
| `src/main.ts` | Login or `?local=1`, title screen, sound, BGM `main` / `boss` |
| `src/net/api.ts` | `IdleApi`: server or localStorage (`sia:idle:local`), local test options |
| `src/game/store.ts` | `Store`: predicted state, optimistic actions sent one at a time, ping every 30 s (none while hidden) |
| `src/battle/scene.ts` | Phaser view of the predicted state (top half); `createBattle` → `BattleApi` |
| `src/battle/rig.ts` | Knight skeleton, ported from the original `knight_rig.gd` |
| `src/battle/fx.ts` | Effect building blocks for the scene: a pool of reused effect images (`take` / `free` / `go`, capped at 110 particles · 170 in all), particles (`bits`: out · up · fall · line · sweep), projectiles with trails (`shot`), rings, pillars, smoke, claw marks. `CALM` (`prefers-reduced-motion`) turns off shake · flash · hit-stop and cuts particles to a third. Per-element looks are `ELEM_FX` in `scene.ts` |
| `src/ui/app.ts` | HTML: top strip, action row, five tabs, popups |
| `src/ui/more.ts` | Ult buttons, wisp, dungeon popup, 보상 hub (임무 · 출석 · 업적 · 도감), relics, mastery |
| `src/ui/juice.ts` | DOM effects layer `#juice` |
| `src/util/petshow.ts` | Which pets follow the party (`sia:idle:petshow`, this device only) |
| `src/util/warm.ts` | `WARM`: pictures of the tabs and popups, fetched at low priority from the title screen (`warmArt`). Must list every file in `art/icons`, `items`, `knights`, `skills` and the stage-1 pets — `tests/warm.test.ts` checks it against the folders |

## Commands

Dev server: `npm run dev` (port 5319, served at `/games/idle/`).

- `npm test` — rules (`tests/rules.test.ts`) and the preload list (`tests/warm.test.ts`). `npm run build` — `tsc --noEmit` + Vite.
- `node scripts/pace.ts` — 90 simulated days on the real rules. Run after changing any number in `balance.ts` and update `PRD.md` '예상 진행' (target: within 20% of the table).
- `node scripts/tune.ts '[{"klRate":0.05}]'` — overrides of `B` over five seeds, prints medians. Results swing with the day of each rebirth; use this before settling a number.
- `node --experimental-strip-types scripts/pg-idle.ts <pglite folder>` (repository root) — the migration on PGlite: version conflict, 12 h cap, 5 coins a day, ranking, permissions.

## Local test

`?local=1` (dev server or localhost only): no login, no server, saved in localStorage. Options, applied once on load:

`&reset=1` · `&skip=6h` (s/m/h) · `&stage=57` · `&level=50` · `&gold=100000` · `&knights=4` · `&boss=1` (lost to this decade's boss) · `&pets=1` · `&gear=30` · `&time=10` (clock ×10) · `&shards=50` · `&books=20` · `&wisp=1` · `&dex=1`

There is no `window` debug handle. E2E clicks `#startBtn` first (`e2e/tests/games.ts`).

## Server

- Edge Function `idle-action`: `{ action, args }` with the user's JWT → `{ state, now, paid, sia }`. Flow: `idle_load` → `runAction` at the server's `now` → `idle_commit` (optimistic `version`; 'conflict' retried up to 4 times, then 503 'busy'). A rule refusal is 400 with the `RuleError` text.
- SQL: everything is in `20261223053558_idle.sql` (the latest definition of all of it except `_ach_stats`, which later files redefine — now `20261225041238_hive_achievements.sql`; copy from the latest): `idle_profiles` (state jsonb, version, best_stage, best_at), `idle_coin_days`, `_idle_coin_day()` = 5, `idle_load`, `idle_commit`, view `idle_ranking` (best stage − 1, no admins), `game_open:idle` (default false), and `_ach_stats` (adds `idle_coin_days`, `idle_stage`). Both functions are service-role only; the device cannot touch the tables.
- 해피코인: `runAction` returns how many daily missions finished in this call; `idle_commit` caps the KST day at `_idle_coin_day()` whatever it is sent and pays straight into `wallets.sia_coins`. No `sia_coin_logs` row → `plays: []` in `shared/games.js`, out of the weekend / community events.
- Rules version: `B.rules` in `balance.ts` (now 3). Bump it when the same state and time would give a different result. Saved states are read through `cleanState`, so every new state field needs a default there.

## Invariants and gotchas

- Rules use only + − × ÷ and `Math.floor`. No `Math.pow` / `sin`: powers go through `powi`. Randomness only from the state's seed (`rngStep`).
- `advance(s, now)` is a closed form of elapsed time, not a tick loop. A gap ≤ `B.onlineGapMs` (60 s) is online hunting; a longer one is 60 s online + the rest into `pending` at `B.idleRate`, capped at `idleCap(s)`. A clock going backwards is ignored. Any split of the same time span must give the same result: `hunt` cuts at `buff.until` for that reason.
- A boss fight is decided when it starts (`fight { start, end, win, why }`) and resolved by the first `advance` after `end`. An ult rewrites it from `fight.from` with `left` / `my` / `inc`, and `replan` decides `end` and `win` again. A fight with `inc` 0 (old save) cannot be changed.
- `boss` works on any stage: off a boss stage it jumps to the decade's boss with `fight.back` / `backKills`, and a loss puts the player back.
- Idle time, dungeons and attendance ignore wisp buffs (`NOBUFF`). Idle kills never fill a mission.
- `kill` picks the dex slot by `total % 3`, the same monster the scene shows (`foeWanted` in `scene.ts`). Change both together.
- The scene is a pure view: `acc` under the walk part = walking, the rest = fighting, `total` going up = a kill. Hit-stop only slows the scene's `dt` (`stop`), never the store clock.
- Region backgrounds (`art/fields/<1~6>_*.webp`) are tiled sideways (`TileSprite`), so their left and right edges must meet: `scripts/seamless.py` overlaps them (`LAP` in `copy-art.py`). Never drop in a picture that has not been through it.
- Dungeon show: `BattleApi.dungeon(kind, lv)` draws a made-up winning fight (5.6 s, `skipDungeon()` ends it) on the dungeon background while real hunting goes on underneath; `more.ts` sends the `dungeon` action only afterwards.
- 자동 궁극기 is the client pressing `ult` when ready (needs the 지휘관의 잔 relic; `autoUlt`), not while the tab is hidden.
- Title screen `#title` doubles as the loading screen. The battle is created only after `#startBtn` is pressed: while `#app` is hidden its size is unknown.
- Loading (keep it this way): `src/main.ts` must not import `./battle/scene` statically — Phaser is a separate chunk fetched (together with sound, the API module and the font) while the login check runs, and awaited after `#startBtn`. The scene preloads only the common effect pictures and those of the current knights' elements; the rest (ultimate pictures, a new knight's element) is warmed in the background by `warmFx` and fetched through `ready()` on first use — an effect whose picture is not there yet is skipped for that frame. `refresh` in `app.ts` (every 0.2 s) does nothing while the tab is hidden.
- Never put an endless `transform` animation on a clickable element (Playwright waits forever for it to be 'stable'). Animate a child, a pseudo-element or `filter`.
- Juice (`juice.ts`, scene effects) is presentation only; reduced under `prefers-reduced-motion`.
- Nothing may cover the tabs right after `#startBtn`: the E2E clicks `#tabKnight` → `#tabGear` → `#tabTrain` at once. That is why the first-visit guide is a list at the top of the train tab (`.guide`, gone after three trainings), not a popup.
- Hold to repeat (`REPEAT` in `app.ts`: train · enh · feed · master · relic): the panel is redrawn after every action, so the held button is looked up again by its `data-*` selector (`selOf`) each time; the click that follows a hold is dropped (`heldAt`). Every repeat is one `store.do` (one server call), so keep the interval at 150 ms or slower.
- Notices drawn from state changes in `refresh` (`app.ts`): a gear drop (bag grew — silent for 1.5 s after any pressed action, `quietUntil`), overflow sold (`s.sold`), boss rewards, newly opened 던전 · 환생 (`seenDungeon` / `seenRebirth`, set from the state at load so old players are not told again).
- Frames, buttons, dialogs and the tab bar are plain CSS in `src/skin/skin.css`, shared with `games/hduel` (same look as `games/hsummon`). `src/style.css` holds only this game's screens. Do not put relative URLs in CSS variables.

## Decisions that differ from the other games

- Look: the cream / parchment skin of `games/hsummon` with the Jua font (Pretendard for small text and ★). After adding Korean text run `games/hsummon/scripts/make-font.py <Jua TTF> --skin`. Follow `PRD.md` '화면 디자인 규칙'.
- Separate from the original game (`games/knights` / the `elemental-knights` repository): no shared accounts, database, currency or items. Only pictures, sounds, names and element rules are copied.
- The extras (ult, wisp, attendance, dungeon, achievements, dex, relics, mastery, trade) pay no 해피코인 and live in the same state JSON, no extra SQL.

## Ship together

- `balance.ts` / `rules.ts` change → client build and `idle-action` deploy (same files), `B.rules` if results change, the '예상 진행' table if pace changes.
- Coin cap → `B.coinDay` and `_idle_coin_day()` (new migration) must stay equal.
- Art is rebuilt by `scripts/copy-art.py` (`ASSETS.md`); never edit the original game's repository.
