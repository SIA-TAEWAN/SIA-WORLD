# 엘리멘탈 나이츠: 원소의 심연 (games/edungeon)

This file holds what is specific to this game. The repository-wide rules are in the root `CLAUDE.md`. The spec (Korean) is `PRD.md`; art and sound sources are in `ASSETS.md`.

3D hack-and-slash action RPG in Three.js, one to four players, portrait first (landscape and PC work). Lobby group `elemental`. **Not `games/dungeon`** (시아던전). Id and SQL prefix `edungeon`. Starts closed: `open: false` in `shared/games.js`, `game_open:edungeon` = false.

## How it works

- **State is on the server** (`edungeon-action` + `_shared/edungeon/rules.ts`, optimistic `version`): level, gear, gems, skills, shop, bounties, progress. The seed of a floor and everything it will drop are decided at `start`.
- **Combat runs on the device** at a fixed 60 Hz step (`src/sim/world.ts`) and is *not* re-played. `finish` sends only killed indexes, picked indexes, time, potions and won; `rules.ts` range-checks them against the stored run and the server's clock. So it follows the rules of the games that are not re-played: in `_coin_unverified_games`, not counted by `_reward_lock`, not in `_weekend_games`.
- **Plausibility of a finish** (`FAIR` in `rules.ts`, numbers are several times the best of 576 bot floors): kills fit the server's elapsed time and an account budget of 12 per second over runs (`st.work`), an abyss goal must be killable with that attack (`mobLife`, also used by `world.ts`), new floors and abyss records come at most one per 10 s (`st.step`, burst 5), boss rewards one per 8 s (`st.pace`). After a balance change that makes heroes much stronger, run `scripts/bot.ts` for all knights: an honest run must never get `bad result`.
- **Loot comes from an account seed** (`st.luck`): restarting a floor shows the same loot, and what was taken is rolled again from another stream (by how many times that index was taken), so chests of the next floor are never empty. Only the goblin's box is skipped, once per seed. The seed changes in `finish` when the floor is won or after 30 s, and in `start` when something was taken and it is 30 s old. `edungeon-action` never sends the seed to the client. Story time checks use the server's clock, not `ms`: a hidden page stops the device's time.
- 해피코인: 1 per run of ≥ 60 s with ≥ 10 kills (`K.coinMs`, `K.coinKills`; the same two numbers are in `edungeon_commit`, compared by `scripts/pg-edungeon.ts`).
- **Experience is decided at `finish`, shown early on the device**: `killXp` (experience of a list of kills) and `addXp` (level after adding it) in `rules.ts` are used by `finish` and by the fight screen's bar (`drawXp` in `app.ts`), so the preview and the result cannot differ. A level-up shown during a fight changes nothing in the world (stats and points come with the result); the text says so. `EARLY_XP` shortens levels 1–5 only (the first floor gives level 3 = the second skill); `cleanState` raises an older save whose experience is already past the new need, never lowers one.
- Ranking: `edungeon_ranking` — deepest 끝없는 심연 floor, then the shorter clear time.
- **Sound** (`src/sfx.ts`): recorded files shared with other Elemental games + sounds made in code (`MAKE`) + seven sounds of this game only (`src/snd/ed_*.mp3`; when one fails to load, the older sound in `ALT` plays) + 19 hit and skill sounds of this game (`src/snd/own/<name>.mp3`, volumes in `src/own.ts`: a file there replaces the sound of the same `sfx()` name, and until it is loaded the older one plays; kept out of `sfx.ts` because ebell borrows that file). Music goes through the shared `playBgm` unchanged: `bgm('main', region)` plays `shared/audio/bgm/edungeon/<fire|water|wind|earth|dark>/main.mp3` (fetched when the region is entered), the town (region 5) plays `town/main.mp3`, the title and the result screen play `edungeon/main.mp3`, a boss plays `boss.mp3`. A region without a file falls back to `main.mp3` (`__AREA_BGM__` in `vite.config.ts`, decided at build time: rebuild after adding a track). Sources, prompts and credits are in `ASSETS.md`
- An unsent result is kept on the device (`pending` in `src/net/api.ts`) and sent again at the next start; `finish` of the same run id is idempotent.

- **Pets**: five baby bosses (`_shared/edungeon/pets.ts`, append only, index = region). A killed boss gives an egg or shards (`hatch` in `rules.ts`, rolled at `finish`, never at `start`: the device could see it and restart); the first region 1 boss always gives an egg, 20 shards make an egg, repeats raise stars (max 5), nightmare and hell can give a rare colour. `pets` is shared by the characters, `pet` / `petc` is per character. `World.pal` walks beside the knight and hits only awake mobs. Models are `art/pet-<i>` (`more3d.ts`; the boss made small stands in when a file fails, `loadPal` in `boss3d.ts`); after changing one run `scripts/portraits.mjs`. Pets are not sold and not in the gamble
- **Classes**: six (`ELEMS` = four knights + `lightning` archer + `dark` mage), male or female per class (`look`), two own weapon kinds each (`Kind.who` / `arm` in `gear.ts`). Six character slots (`slot`, `alts`): the character in play lies flat in the state, the others are kept as `Char`; bag, gear, level, tree and progress are per character, `stash` (25) is shared. Six skills per class, four carried (`load`; the fourth from level `K.slot4`). Armor of the class's family (`fam`, `MASTERY` in `gear.ts`) in the five body slots gives the mastery passive; set pieces fit every class. Gems, regions and monsters use the four `CORE` elements only.
- **Monster variety** (`_shared/edungeon/foes.ts`): two variants per role (`VARY`, index saved in `MobSpot.v`), monsters of other regions in nightmare and hell (`kin`), special floors (`RULES`, `Floor.rule`), extra boss moves (`bossMoves`). Leap and mortar variants have their own models. All come from the floor seed with their own `Rng`, so both sides agree. Every skill shows a tell first; one monster hits at most once per 0.3 s (`bitAt`).
- **Gems** (`GEM_FX` / `gemOpt(key, slot)` in `data.ts`): the same gem gives a different option by where it is socketed — weapon and off-hand = offence, the five armour slots = defence and survival only (never attack or crit), neck and rings = utility (`gemPlace`). `Item.j` keeps only the gem key and the effect is computed when read (`statsOf`, the gem windows, the bot all call `gemOpt`), so changing the table needs no migration of saved items; an unknown key gives nothing. Recipes (`WORDS`) still take gems as material and are not affected.
- **Potions**: health and mana, three each (`K.potions`, `K.manas`); `World.autoDrink` with the levels in `set.hpot` / `set.mpot` (0 = off). `pots` in the result counts both.
- **Admin accounts** (`profiles.is_admin`, read by `edungeon-action` → `Ctx.admin`; never taken from the device): auto-hunt and 1–5× speed buttons in a fight (`gm` in `src/ui/app.ts`, `set.auto` / `set.fast`; always 1× in co-op), `FAST` in `rules.ts` widens the time checks of `finish` by the same factor, and gold, dust, gems and myth shards are filled up (`fill`) whenever `ping`, `slot` or `finish` runs: the server looks up the account only for these three.
- **Crafting, myth, season** (`_shared/edungeon/season.ts`): 섞기 / 조합식 / 신화 at the smith, mythic grade 5 (rolled at `finish`), eight-week seasons. **A season never resets anything** (owner's decision): characters, items, stash and claimed journey steps stay; only the season's power (`TIDES`, for every character) and the season ranking (`edungeon_season_ranking`, `season.best`) change. `SEASON.at` must equal the date written twice in the SQL, in `_edungeon_season()` and in the view `edungeon_season_ranking` (compared by `scripts/pg-edungeon.ts`): set all of them to the opening day with a new migration.

## Co-op (같이 하기)

- **Rooms** (`src/net/party.ts`): a story floor opens a room by itself (`set.room` 모두 / 친구만 / 혼자). The lobby is the Realtime channel `edungeon-rooms`, a room is `edungeon:<code>` (max 4). Data goes over a WebRTC DataChannel (`p2p.ts`), over the room channel when that fails (`relay`, few messages per second). Players connected directly can see each other's IP address, as in 시아던전 and 시아보글.
- **Server**: action `join` with the other player's run id. `edungeon_party` (service role) returns only region, floor, difficulty and seed; the drops of the joiner are rolled apart. A joined run that is too short counts as not won. Combat results stay range-checked per player.
- **Sync** (`src/net/coop.ts`): every device decides its own hero (moves, hits taken, potions) and is never corrected. The host simulates monsters, guests interpolate with an adaptive delay (`Clock`). Hits, deaths and boss warnings are numbered items that are resent until acknowledged; positions are not resent. The host is the highest `term`, then the smaller id; when it leaves or hides, the next one takes over from its own copy.
- `World` stays playable alone: `allies`, `guest`, `mul`, `hits`, `cues` are empty or neutral then. Nothing may stop the world while `together.live` (menus, boss entrance, slow motion).
- Everything received from another device is validated and clamped (`readInfo`, `goodCue`, `goodEv`, `fit` with `LIM`, `readFloor`); names go through `esc`. A new field in `Ev`, `Shot`, `Zone` or `Tell` that travels needs a range in `LIM`, or it is dropped.
- `Seat.v` grows with every change: an older presence state never replaces a newer one or brings back someone who left. `party.shut` closes the door (floor over, or alone and paused).

## Folder map

| File | What |
|---|---|
| `supabase/functions/_shared/edungeon/data.ts` | All numbers and names: regions, monsters, skills, grades, slots, `DIFFS`, `K` |
| `…/tree.ts` | Skill tree (same nodes per class, same shape for all), stat points, recommended order. Saved by node index: never reorder |
| `…/gear.ts` | Item kinds, legendary effects, seven sets. Saved by index: only append. No level requirement to wear gear (owner's decision), but stat requirements (`Kind.q`, `needOf` in `rules.ts`). Diablo 2 style bases: five per kind × three grades = 15 tiers (`BASES`, `tierOf` in `data.ts`; names are not saved), a light and a heavy base per weapon (`HEAVY`, `BASE_MOD`, `Item.h`), socket limit per base (`sockMax`), legendaries and set pieces on fixed bases (`uniqAt`, `setBase`), upgrade to the next grade (`upgradeTo` in `rules.ts`) |
| `…/floor.ts` · `rng.ts` | Floor from a seed · seeded random |
| `…/rules.ts` | `newState`, `cleanState`, `runAction`, `statsOf` |
| `src/sim/world.ts` | Combat (no Three.js, no DOM); `events` are drained by the UI for effects and sound |
| `src/sim/bot.ts` · `gait.ts` | Bot for tests, balance and `&auto=1` · foot placement without sliding |
| `src/gfx/view.ts` | Full-resolution antialiased canvas (pixel ratio ≤ 2, ≤ 1,800 px tall), HUD canvas, quality levels |
| `src/gfx/post.ts` · `mirror.ts` | Finish of the picture, also used by `games/ebell`. `Post`: the scene is drawn to the screen as before, copied, and drawn again with bloom, colour grade (`GRADE`) and dark corners; off at `View.level` ≥ 2. `Mirror`: the scene once more at half size from under the floor, read by the wet floor (`wetFloor`, clearer and darker in puddles) and the pools (`wetMat`); only at level 0. `air.ts` (`Post.air`): light seen in the air, drawn at quarter size — slanted beams from the ceiling and a halo around the nearest 8 lamps; strength per region in `AIR` of `stage.ts`, almost none over dark pixels so the empty space outside the map stays black. `view.fancy = false` shows the plain picture |
| `src/gfx/stone.ts` | Floor, brick and wall-top textures drawn in code; the same picture is also the bump map (`BUMP` in `stage.ts`), left out when the floor is built at level ≥ 2 |
| `src/gfx/hero3d.ts` | Generated class models (`art/knight-<elem>-<m,f>`), clips shared by all twelve bodies (`art/knight-moves.glb`), weapon in hand, cape. `knight.ts` has the weapon shapes and the stand-in while a model loads |
| `src/gfx/boss3d.ts` | Generated boss models: bones are planted by vertex position at load, poses are shared with the code-made fallback in `models.ts` (`drawBoss` in `view.ts`) |
| `src/gfx/mob3d.ts` | Generated monster models (`art/mob-<region>-<role>`, a trailing `2` or `3` = the model of a variant, see `ALT`; a variant whose file is missing is a tint of the base model), drawn instanced by `Herd` in `kit.ts`; no bones, legs and sway are planted per vertex (`LOOKS`) |
| `src/gfx/more3d.ts` | Models added later, fetched only when they appear: 30 variants (`art/foe-*`, eight of them ebell's foe files), nightmare and hell bosses (`art/wild-<region><n or h>`), pets (`art/pet-<i>`), each with its own `Look` or `Rig`. Imported only by `view.ts`: ebell borrows `mob3d.ts` and `boss3d.ts`, so put dungeon-only files here, not there |
| `src/gfx/prop3d.ts` | Generated props, buildings, townspeople, weapons and summons (`art/prop-<name>.glb`, picture shared per kit). Size, facing and grip in `PROPS`; `prop()` / `many()` show the code shape until the file arrives. Convert raw files with `scripts/knight-glb.mjs mob` or `kit` |
| `src/gfx/{knight,models,stage,land,fx,kit}.ts` | Models built in code, floors, ground cover · rugs · wall decoration per region and room theme (`land.ts`), effects, toon material |
| `src/ui/app.ts` | Title → town → floor choice → fight → result, input, game loop |
| `src/keys.ts` · `src/ui/keymap.ts` | PC key bindings of this game (`localStorage` `sia:edungeon:keys`) · the shared part: rules of rebinding and the grid that edits them (also used by `games/ebell`). Never write a key name as fixed text: `keyOf(act)` |
| `src/ui/panels.ts` · `core.ts` · `forge.ts` | Windows (bag, smith, shop, stash, skills, bounties, gate, settings) · shared pieces · the enhance and upgrade window |
| `src/ui/talk.ts` · `guide.ts` | Town talk and boss lines · one-time tips by level |
| `src/ui/gearart.ts` | Painted icons (`art/ic-<name>.webp`, 144 px) for gear, stats, quests, gems and shrines; set pieces are tinted by CSS filter (`--t`) |
| `src/ui/together.ts` | Co-op side of the screens: room list, ally chips, invite link, joins `party` + `coop` to the running world |
| `src/net/coop.ts` · `party.ts` · `channel.ts` · `p2p.ts` | Sync of a floor · rooms · Realtime or local-tab channel · WebRTC |
| `src/net/{api,local,world}.ts` | `ServerApi` / local mode, shared modules loaded at runtime |

Hit feel (2026-12-28): presentation only, never in `sim/`. `onEv` counts the hits, crits and kills of one frame and `impact()` in `app.ts` picks one strength for the frame (0 plain hit · 1 crit, kill or third swing · 2 three or more kills, or a crit kill · 3 elite kill): camera kick (`view.kick`) and zoom (`view.punch`), edge flash (`#edge`), vibration, layered code-made sounds (`t_thud` · `t_crit` · `t_kill` · `t_big` · `t_hurt` in `sfx.ts`), and a hold that only skips `view.render` for 34–100 ms after the frame of the hit was drawn (the world keeps stepping; the older `World.stop` is untouched). Kick, zoom and edge flash follow `set.shake` and `calm`; vibration follows `set.vib`. Corpses fly away from the knight and chunks are limited to six kills per frame (`chunks` in `view.ts`). A burst of many effects must not create objects on the spot: `Fx.warm` keeps several meshes of each flash shape ready, and the six small meteors of the 별똥별 season (`starfall`) do not stop the world (six stops in 0.7 s looked like stutter).

Loot: gear of the auto-pick grade and above is pulled from 2.6 tiles; gear below it is picked when the knight passes within 1.2 tiles, or pulled by a tap (`stepLoot`). Nothing is left behind for a full bag: the server melts the overflow at `finish`. Chests open by walking up to them.

Feedback rules of the screens (keep them when adding one): every tappable thing has an `:active` look (one list at the end of `style.css`: add a new kind of button there); `body.busy` (set by `act` in `core.ts` and by `finish` in `app.ts`) shows the ring `#wait` after 0.35 s; a button that does nothing says why in a toast (`locked` · `nomana` in `onEv`, `noPot`, `openLv` in `app.ts`); the result window animates only on its first draw (`.res.go`); the bag's see-through window (`.sheet.see`) hides `#town` and `#guide`. `settings()` can reset the one-time tips (`set.tut`, `set.seen` without the `t<slot>.` talk keys).

Look: dark stone, ember gold, Jua font. Smooth, crisp 3D: no pixelation and no dark outlines (owner's decision); shapes read by soft shading plus rim light (`RIM` in `kit.ts`). Triangle limits (knight 8,000 · monster 5,000 · prop 7,000 · boss 12,000) are checked in `tests/gfx.test.ts`.

## SQL

`*_edungeon.sql`, `*_edungeon_party.sql` (`edungeon_party`, for `join`) and `*_edungeon_season.sql` (season columns, `edungeon_season_ranking`): tables `edungeon_profiles` · `edungeon_runs`, `edungeon_load` · `edungeon_commit` (service role only), view `edungeon_ranking`.

## Commands (run in `games/edungeon`)

```bash
npm run dev        # port 5323 → http://localhost:5323/games/edungeon/?local=1
node scripts/card.mjs   # lobby card (shared/images/card-edungeon.png) and title pictures (src/art/title-*.webp) from the game's own models; needs the dev server
node scripts/portraits.mjs   # menu pictures (src/art/pic-*.webp) from the game's own models; needs the dev server; rerun after changing a model
npm test           # co-op over simulated networks, rooms, rules, floors, combat, foot sliding, bot clear, model sizes
npm run build
node --experimental-strip-types scripts/bot.ts fire 60 1 0      # balance (ARM=1 for the second weapon): class, runs, seed, highest difficulty (0–2), abyss runs
# from the repository root
node --experimental-strip-types scripts/pg-edungeon.ts <pglite folder>
```

`sim/`, `_shared/` and `scripts/` are run by Node's type stripping: no parameter properties or enums there.

## Local-mode flags (`?local=1`, dev server or localhost only)

Co-op: open two tabs with different `&me=aa` · `&name=시아`; `&room=<code>` joins; `&lag=50&jitter=60&loss=2` (ms, ms, %) spoils the tab channel, `&p2p=0` forces the relay.

`&reset=1` · `&lv=30` · `&gold=` · `&dust=` · `&clear=5` (floors cleared, 5 per region, 25 = all of 보통) · `&load=1234` (carried skills) · `&gear=0…5` · `&set=0…6` (all pieces of that set) · `&shard=` · `&rule=1…6` (special floor) · `&gems=1` · `&knight=water` · `&sex=f` · `&arm=1` (second weapon) · `&depth=12` · `&seed=7` · `&go=1.5` (region.floor[.difficulty], only open floors) · `&go=abyss` · `&auto=1` (bot plays) · `&speed=4` · `&admin=1` (as an admin account). In the console `__ed` holds the running world and view.
