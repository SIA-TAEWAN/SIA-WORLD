# 엘리멘탈 나이츠 키우기 (games/idle)

Game-specific notes. Repository-wide rules are in the root `CLAUDE.md`. Spec: `PRD.md`. Art and sound: `ASSETS.md`.

Idle RPG, portrait, single player, lobby group 엘리멘탈. Up to four element knights fight on their own; the player trains, equips, picks the lead, presses ultimates and collects what piled up while away. One `stage` number per player: a boss every 10 stages, a region boss every 20, six regions × 20 stages repeating as 어려움 / 악몽 after 120. State is computed on the server (root `CLAUDE.md` 'Server rules for a new game', option 2; model `games/nyang`).

## Folder map

| Path | What |
| --- | --- |
| `supabase/functions/_shared/idle/` | Rules, shared with the server: `balance.ts` (every number `B`, regions, `EXP`, relics, achievements, `powi`), `rules.ts` (`IdleState`, `advance`, `runAction`, `bossOutcome`, `cleanState`, `ACTIONS`), `rng.ts` (seeded; the seed is in the state) |
| `src/main.ts` | Login or `?local=1`, title screen, sound (`makeSfx`: `public/sfx/<name>.mp3`, this game's own under `sfx/idle/`), BGM `main` / `boss` + this game's own `region` (region boss) / `dungeon` |
| `src/net/api.ts` | `IdleApi`: server or localStorage (`sia:idle:local`), local test options |
| `src/game/store.ts` | `Store`: predicted state, optimistic actions sent one at a time (held repeats merged into one call), ping every 30 s (none while hidden) |
| `src/game/batch.ts` | `mergeArgs` / `canBatch`: which queued actions merge into one server call (train · enhance · master · relic) and their count caps |
| `src/battle/scene.ts` | Phaser view of the predicted state (top half); `createBattle` → `BattleApi` |
| `src/battle/rig.ts` | Knight skeleton, ported from the original `knight_rig.gd` |
| `src/battle/fx.ts` | Effect building blocks for the scene: a pool of reused effect images (`take` / `free` / `go`, capped at 110 particles · 170 in all), particles (`bits`: out · up · fall · line · sweep), projectiles with trails (`shot`), rings, pillars, smoke, claw marks. `CALM` (`prefers-reduced-motion`) turns off shake · flash · hit-stop and cuts particles to a third. Per-element looks are `ELEM_FX` in `scene.ts` |
| `src/util/synth.ts` | Low thumps made in code (Web Audio, no files): `thud` (crit) · `slam` (skill · ultimate) · `boom` (boss finisher), layered under the recorded hit sounds. Played through `makeSfx` as `'syn:<name>'` |
| `src/ui/app.ts` | HTML: top strip, action row, five tabs, popups |
| `src/ui/more.ts` | Ult buttons, wisp, dungeon popup, 보상 hub (임무 · 출석 · 업적 · 도감), relics, mastery |
| `src/ui/juice.ts` | DOM effects layer `#juice` |
| `src/ui/coach.ts` | First-visit guide: dark cover with a hole over the thing to press, a finger picture and a guide spirit on the bubble (`art/show/hand` · `guide`, fetched when the guide first shows; the code-drawn finger stays if the picture fails), one lesson at a time (`nextLesson`), 'show again' tour (`replaySteps`), remembered in `sia:idle:coach` |
| `src/ui/toasts.ts` | The one notice strip `#toast` as a queue (`makeToasts`, `pushToast`): notices show one after another, duplicates dropped |
| `src/util/petshow.ts` | Which pets follow the party (`sia:idle:petshow`, this device only) |
| `src/util/warm.ts` | `WARM`: pictures of the tabs and popups, fetched at low priority from the title screen (`warmArt`). Must list every file in `art/icons`, `items`, `knights`, `skills` and the stage-1 pets — `tests/warm.test.ts` checks it against the folders |

## Commands

Dev server: `npm run dev` (port 5319, served at `/games/idle/`).

- `npm test` — rules (`tests/rules.test.ts`), the preload list (`tests/warm.test.ts`), the generated extras (`tests/extra.test.ts`), call merging (`tests/batch.test.ts`), the notice queue (`tests/toasts.test.ts`) and the guide's choice of lessons (`tests/coach.test.ts`). `npm run build` — `tsc --noEmit` + Vite.
- `node scripts/pace.ts` — 90 simulated days on the real rules. Run after changing any number in `balance.ts` and update `PRD.md` '예상 진행' (target: within 20% of the table).
- `node scripts/tune.ts '[{"klRate":0.05}]'` — overrides of `B` over five seeds, prints medians. Results swing with the day of each rebirth; use this before settling a number.
- `node --experimental-strip-types scripts/pg-idle.ts <pglite folder>` (repository root) — the migration on PGlite: version conflict, 12 h cap, 5 coins a day, ranking, permissions.

## Local test

`?local=1` (dev server or localhost only): no login, no server, saved in localStorage. Options, applied once on load:

`&reset=1` · `&skip=6h` (s/m/h) · `&stage=57` · `&level=50` · `&gold=100000` · `&knights=4` · `&boss=1` (lost to this decade's boss) · `&pets=1` · `&gear=30` · `&time=10` (clock ×10) · `&shards=50` · `&books=20` · `&wisp=1` · `&dex=1` · `&coach=1` (show the first-visit guide as on a new device, even in an automated browser) · `&coach=2` (same, but keep what this device has already learned)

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
- The scene is a pure view: `acc` under the walk part = walking, the rest = fighting, `total` going up = a kill. Hit-stop (`stop`) and the boss-finisher slow motion (`slow`) only slow the scene — its `dt` plus `tweens.timeScale` / `time.timeScale`, set from `pace` every frame — never the store clock.
- Hit feel (`scene.ts`): the strength ladder is the `HIT` table (basic < crit < skill < ult; basic has no hit-stop) and `finisher()` for a boss kill (stop → slow motion → camera pulled toward the boss, driven by `fin` in real time, plus `navigator.vibrate`). `freeze` refuses a short stop within `STOP_GAP` of the last one, so four knights' crits cannot stretch the attack rhythm. Monster squash is `sq` / `sqT` on `Foe`; the knight's wind-up and step is `off` / `hitIn` / `lunge` on `Hero` (the rig itself is not changed: hduel and hsummon use it). Damage numbers are pooled (`texts`, cap `TEXT_MAX`) and spread over five lanes. All of it is off under `CALM`.
- Sound (`makeSfx` in `main.ts`): `sfx(name, rate?, vol?)` — `rate` shifts pitch (`preservesPitch = false`), per-name repeat gaps are `SFX_GAP` (keep them: the game is left on for hours), and `'syn:…'` names go to `util/synth.ts`.
- Region backgrounds (`art/fields/<1~6>_*.webp`) are tiled sideways (`TileSprite`), so their left and right edges must meet: `scripts/seamless.py` overlaps them (`LAP` in `copy-art.py`). Never drop in a picture that has not been through it.
- Dungeon show: `BattleApi.dungeon(kind, lv)` draws a made-up winning fight (5.6 s, `skipDungeon()` ends it) on the dungeon background while real hunting goes on underneath; `more.ts` sends the `dungeon` action only afterwards.
- 자동 궁극기 is the client pressing `ult` when ready (needs the 지휘관의 잔 relic; `autoUlt`), not while the tab is hidden.
- Title screen `#title` doubles as the loading screen. The battle is created only after `#startBtn` is pressed: while `#app` is hidden its size is unknown.
- Loading (keep it this way): `src/main.ts` must not import `./battle/scene` statically — Phaser is a separate chunk fetched (together with sound, the API module and the font) while the login check runs, and awaited after `#startBtn`. The scene preloads only the common effect pictures and those of the current knights' elements; the rest (ultimate pictures, a new knight's element) is warmed in the background by `warmFx` and fetched through `ready()` on first use — an effect whose picture is not there yet is skipped for that frame. `refresh` in `app.ts` (every 0.2 s) does nothing while the tab is hidden.
- Never put an endless `transform` animation on a clickable element (Playwright waits forever for it to be 'stable'). Animate a child, a pseudo-element or `filter`.
- Juice (`juice.ts`, scene effects) is presentation only; reduced under `prefers-reduced-motion`.
- Nothing may cover the tabs right after `#startBtn` in the E2E: it clicks `#tabKnight` → `#tabGear` → `#tabTrain` at once. The first-visit guide (`coach.ts`) covers the screen, so it never starts by itself when `navigator.webdriver` is true (Playwright); `&coach=1` / `&coach=2` in local mode override that for manual checks. Do not add another cover that shows right after start without the same guard.
- First-visit guide (`coach.ts`): driven from `refresh` (`coach.tick`). A lesson starts only when no popup is open; while a popup or a dungeon show is up the cover hides and resumes afterwards. A 'press' step ends when the state shows the press happened (`done`), a 'read' step by its button. Four invisible blockers around the hole stop every other tap; the cover is `z-index` 45, under `.overlay` (50). An account that has already progressed (`progressed`) gets every lesson marked as learned on a new device. Lessons are found by selectors (`#panel [data-train="atk"]`, `#tabGear`, `#panel [data-best]`, `#bossBtn`, `#rewardBtn`): change them together with the markup.
- Hold to repeat (`REPEAT` in `app.ts`: train · enh · feed · master · relic): the panel is redrawn after every action, so the held button is looked up again by its `data-*` selector (`selOf`) each time; the click that follows a hold is dropped (`heldAt`). Every repeat is one `store.do`, applied on the device at once, but `Store` merges repeats of the same button that are still waiting to be sent into one server call with a count (`batch.ts`: train · enhance · master · relic; it waits `QUIET_MS` after the last press, `MAX_MS` at most, and not at all once another action is queued behind or the tab is hidden). Because the reply comes later, `act` in `app.ts` sparkles on `store.accepted` for these, not on the reply.
- Count argument: `train [kind, n]`, `enhance [slot, n]`, `master [knight, n]`, `relic [i, n]`. The rules check cost and cap before every single step; a first step that fails is refused, a later one just stops. A missing or odd `n` means 1, so an older client still works, and a newer client against an older server only gets one step and is corrected by the reply. `B.rules` was not bumped for this (the same call gives the same result as before).
- Notices go through one queue (`toasts.ts`; both `toast` in `app.ts` and `showToast`): never write to `#toast` directly, or a notice is covered the moment the next one arrives.
- `celebrate` (`juice.ts`) keeps the big text below `.stageplate` and uses the small size (`.jz-cheer.sm`) when the battle area is under 300 px high or 350 px wide.
- Notices drawn from state changes in `refresh` (`app.ts`): a gear drop (bag grew — silent for 1.5 s after any pressed action, `quietUntil`), overflow sold (`s.sold`), boss rewards, newly opened 던전 · 환생 (`seenDungeon` / `seenRebirth`, set from the state at load so old players are not told again).
- Generated extras (Scenario, `scripts/make-extra.py`, ids and prompts in `ASSETS.md`): `public/art/show/` (rebirth pillar, pet-growth wreath, guide finger and spirit, four status marks), `public/sfx/idle/` (drop, drop_rare, bag_full, merge), `public/bgm/{region,dungeon}/main.mp3`. All are optional at run time (each has a fallback) and none is fetched on the title screen; `tests/extra.test.ts` checks names and sizes. Keep this game's own sounds out of `public/sfx/` itself: hduel and hsummon import `sfx/*.mp3` wholesale.
- The two own BGM tracks play through the shared player by passing a path as the game name (`playBgm('../../../games/idle/bgm/region', 'main')`, resolved from `shared/audio/bgm/`), after a `HEAD` check that the file is there. If `shared/sound.js` ever validates game names, move the tracks to `shared/audio/bgm/idle/`.
- Status marks (`ST_MARK` in `scene.ts`: burn · slow · stun · taunt by element) are a picture over the monster when a skill lands — the rules have no such effects.
- Frames, buttons, dialogs and the tab bar are plain CSS in `src/skin/skin.css`, shared with `games/hduel` (same look as `games/hsummon`). `src/style.css` holds only this game's screens. Do not put relative URLs in CSS variables.

## Decisions that differ from the other games

- Look: the cream / parchment skin of `games/hsummon` with the Jua font (Pretendard for small text and ★). After adding Korean text run `games/hsummon/scripts/make-font.py <Jua TTF> --skin`. Follow `PRD.md` '화면 디자인 규칙'.
- Separate from the original game (`games/knights` / the `elemental-knights` repository): no shared accounts, database, currency or items. Only pictures, sounds, names and element rules are copied.
- The extras (ult, wisp, attendance, dungeon, achievements, dex, relics, mastery, trade) pay no 해피코인 and live in the same state JSON, no extra SQL.

## Ship together

- `balance.ts` / `rules.ts` change → client build and `idle-action` deploy (same files; the deploy puts the function out before the pages, which the count argument relies on), `B.rules` if results change, the '예상 진행' table if pace changes.
- Coin cap → `B.coinDay` and `_idle_coin_day()` (new migration) must stay equal.
- Art is rebuilt by `scripts/copy-art.py` (`ASSETS.md`); never edit the original game's repository.
