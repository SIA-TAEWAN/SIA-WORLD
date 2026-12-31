# Shared client modules (`shared/*.js`)

Read this when a game uses, or you change, one of the shared modules: game names, landscape handling, characters, lost-picture guard, PWA, realtime rooms, blocks and the 문의 · 신고 dialogs.

- `shared/*.js` are plain ES modules **loaded at runtime by every game, not bundled**, so all games share one login session (and one `pwa.js`). A change affects every game at once, including pages built weeks ago.
- A few are bundled at build time instead because they hold no shared state: `shared/missions-ui.js`, `shared/gl-guard.js`, `shared/canvas-guard.js`, `shared/pixelfx.js`, `shared/phaser-touch.js`, `shared/stale-reload.js` — and `shared/theme.js` · `shared/season.js` in the games that import them from `src/`.
- `scripts/check-shared.sh` checks syntax, named imports between modules and types (`CLAUDE.md` 'Deploy').

## Game names — `shared/brand.js`

- Once the logged-in user is known (`getCurrentUser`), every on-screen game name from `games.js` is shown with '해피' instead of '시아' (시아집사 → 해피집사, 시아탱크 → 해피탱크). Fixed to '해피' for everyone by `auth.js` (owner 2026-12-23).
- It rewrites DOM text nodes + `document.title` with a MutationObserver. HAPPY WORLD · 해피월드 · 해피코인, inputs and canvas text stay as they are.
- **Keep game names as plain DOM text** so this keeps working.
- Text the brand must not touch (other people's nicknames, village names) goes under an element with `data-nobrand`. `fixNode` remembers what it wrote (`written` WeakMap) so a nickname containing '시아' or a game name can't loop the observer.
- Games named without '시아' from the start are untouched: 엘리멘탈 나이츠 · 엘리멘탈 나이츠 키우기 · 엘리멘탈 듀얼 · 엘리멘탈 소환사 · 엘리멘탈 나이츠: 원소의 심연 · 엘리멘탈 나이츠: 멈춘 종 · 오픈빌리지 · 해피에이스 3D (never write '시아에이스 3D').

## Login — `shared/auth.js`

- `requireLogin()` is called by every game page: it returns the user or sends the browser to the lobby with a `redirect` back, records the visit (`log_game_visit`), shows 게임 소식 (`docs/lobby.md`) and sends closed games and profile-less sessions back to the lobby.
- Login ids are stored as `<id>@sia-world.local` emails; players only ever see the id. One session per account (`user_sessions`).
- Id `LOGIN_ID_RE` = `^[a-z0-9]{4,16}$`; nickname `NICKNAME_RE` = 한글 · 영문 · 숫자 2–8자. A wrong id or password gets one message for both.
- `redirect` is followed only when it is a relative path inside HAPPY WORLD (`safeRedirect`: anything starting with a scheme, `/` or containing a backslash goes to the lobby).
- All paths in the site are relative (`./shared/…`, `../../shared/…`): the site is served under `/SIA-WORLD/`.
- Nicknames change only through `set_nickname` (`changeNickname`). Rules and the word filter: `docs/sql-conventions.md`.

## Landscape games — `shared/orientation.js`

Used by the 가로본능 group (`GROUPS` `landscape`) and by the two landscape games of the 엘리멘탈 group (`knights` · `ebell`), by 시아고스톱 (`landscape` in `games/lib/hwatu.ts` → `useLandscape` in `shell.ts`), and by the 방탈출 and 미연시 games (`shared/godot-page/`, `games/christmas`). Loaded at runtime because it imports `./pwa.js`.

- `mountLandscape({ when, zIndex, home })` covers the page with a '📱 휴대폰을 가로로 돌려주세요' card while a touch device is held upright, with a '← 뒤로가기' button (back to where the player came from inside the site, else the lobby, or `home` when given), and shows the iPhone Safari '홈 화면에 추가' hint once in landscape.
- No CSS rotation — it would break Phaser touch coordinates.
- `enterLandscape()` (call synchronously inside the start button's tap) does fullscreen + `screen.orientation.lock('landscape')` on Android, silently ignoring failures.
- `exitLandscape()` (also on `pagehide`) unlocks and leaves fullscreen so the lobby is upright again.
- `manifest.webmanifest` stays `"orientation": "any"`.
- Model: tank wires it in `src/main.ts` (`#start` taps, the HAPPY WORLD link) and lays out the HUD / menus for short landscape screens at the end of `src/style.css`.

## Characters — `shared/zodiac.js`, `shared/characters.js`

- The 12 zodiac characters are in `shared/zodiac.js`. `shared/characters.js` holds characters outside the 12: 고양이 (`cat`).
- The cat is unlocked **per game** for 80 해피코인 from that game's character-select screen (마을: 13번째 주민), only after that game's progress condition: `buyCharacter(game, id)` → `buy_character` (`071_characters.sql`).
- Each game migration defines `_cat_progress_<game>(uuid)` → `{have, need}`; play counts for games without records go to `character_play_counts` via `_count_play`.
- Game start RPCs check characters with `_check_character(user, id, game)` ('bad character' / 'locked character').
- A new character-select game must: do the same check, add its id to `_character_games` (latest: `20261208030521_yokai.sql`) and `CHARACTER_GAMES`, define `_cat_progress_<game>`, and show the lock + buy button via `loadOwnedCharacters(game)`.
- The lobby shows no cat card (owner 2026-12-18: the friend-invite card took that place).

## Lost pictures after a long background — `shared/gl-guard.js`

Phones throw away the GPU memory of a backgrounded tab: 2D canvases (Phaser canvas-texture sources, off-screen art caches, minimaps) come back transparent and the WebGL context is lost, so Phaser re-uploads blank textures.

- On `visibilitychange` → hidden the guard copies the canvases to `ImageData`; on return / `restorewebgl` it puts them back into any canvas that went blank and re-uploads the textures. No scene restart, the run is kept. WebGL that never returns → '다시 불러오기' card.
- **Every Phaser game calls `guardGl(game, { canvases?, onRestored? })` right after `new Phaser.Game`** (next to `fixStaleTouches` from `shared/phaser-touch.js`); extra HTML canvases such as a minimap go in `canvases`.
- **Every Canvas 2D game has `import '../../../shared/canvas-guard.js'` as the first line of `src/main.ts`** (tracks every 2D canvas from then on).
- `scripts/check-games.mjs` enforces both. 시아에이스 is left out (`GL_GUARD_OWN`; fixed inside its own package).
- `e2e/tests/games.ts` `glLoss: true` (탑 · 카드배틀 · 팡팡) wipes the canvases, loses WebGL and checks they come back.

## PWA

One app for the whole site.

- `manifest.webmanifest`, `sw.js` (root scope) and `offline.html` live at the root.
- `__SW_VERSION__` in `sw.js` is replaced with the commit hash by `scripts/assemble-site.sh` (called from `deploy.yml` with `$GITHUB_SHA`), so every deploy installs a new worker and drops old caches.
- `shared/pwa.js` registers the worker and shows the "새 버전이 있어요" banner and install hints.
- `shared/stale-reload.js` (`reloadOnStaleChunk()`, bundled, called once from a game's main): a tab left open across a deploy reloads once when a lazily loaded chunk with an old hash 404s (not while offline, not twice within 30 s).
- Caching: pages and `shared/*.js|css` are network-first; hashed assets, images, sounds and fonts are cache-first; Supabase and non-GET requests are never cached.
- On localhost the worker registers only with `?pwa=1`.
- Icons: `scripts/make-app-icons.py` → `shared/images/app/`.
- Every game `index.html` carries the PWA head block: manifest + apple-touch-icon links, theme-color + 3 app metas, `<script type="module" src="…/shared/pwa.js" vite-ignore>`. Copy it from `games/tank/index.html`, fixing the relative path (`check-games.mjs` checks it).

## Production paths

- Production builds use `base: './'`. A relative `url(...)` put into a CSS custom property (`style="--bg:url(art/x.png)"`) resolves against the built CSS file in `assets/` and 404s, while `npm run dev` (absolute base) hides it.
- Pass a full address: `new URL(rel, location.href).href` (as pang `mapBg`, finger / card `artUrl` do). The E2E test fails on such a 404.
- Many games (walk · war · bubble · dungeon · 열두길 · 레이스 · 배구 …) load the shared side-view sheets `shared/images/side/` and region backgrounds `shared/images/regions/` at runtime.

## Realtime rooms

- 탱크 and 배구 use Supabase Realtime Presence / Broadcast rooms with a host-authoritative, fixed-timestep simulation kept in pure modules with vitest tests.
- **A hidden tab must not stay host.** Tank marks presence `away`; in the waiting room every device on the room screen sends `touch_room`, and only a visible device on the room screen (`isSweeper`) removes dropped players. Keep this in mind when adding host-only duties.
- Presence channels per game come from `GAMES[].channels`; the name a game gives `enterGame` must match.

## 차단 · 문의 · 신고 — `shared/blocks.js`, `shared/support.js`

Tables, RPCs, limits, what a block hides and what it cannot: `docs/lobby.md` (문의 · 신고 · 차단).

- `blocks.js` is the small data module (it imports only `supabase.js`):
  - `loadBlocks()` → `{ ids: Set, names: Set }` — reads `my_blocks()` once per page and account, then answers from the cache (`{ fresh: true }` reads again). **It never throws**: logged out or unreadable = empty sets.
    - When the session itself cannot be read (an expired token that could not be refreshed) the owner is unknown and the current list is **kept** — emptying it would show every blocked person again for a moment. Only a definite other account or logout clears it.
    - An answer of `my_blocks` that was requested before a block / unblock finished is thrown away and read again (a slow read must not bring back the person just blocked).
  - `isBlocked(id?, name?)` — synchronous, `false` until the list has loaded, so a screen need not wait for it: it draws, and redraws from `onBlocksChange(fn)` (returns the unsubscribe function; called when the list is read and after a block / unblock).
  - `blockUser(id)` / `unblockUser(id)` update the cache and notify; `openBlockList()` opens the list dialog (it fetches `support.js`).
  - Also exported: `blockedList()` · `blocksLoaded()` · `BLOCK_MAX` · `BLOCK_HIDES` (what a block hides) · `BLOCK_STOPS` (what the server refuses: 도전장 · 빠른 대전 pairing · 원소의 심연 같이 하기) · `blockErrorText`.
- `support.js` holds both dialogs — `openSupport({ kind?, target?, game?, tab? })` and `openBlockListDialog()`. The admin list is not here: it is on the operator page (other repository, `docs/admin/index.html`).
- The open dialog closes and the half-written text is dropped when the person goes away: on Supabase's `SIGNED_OUT`, and on the window event `sia:user-gone` that the lobby fires when its user is cleared (logout, or an account changed in another tab).
- **Fetch them on demand.** `profile.js` (in every game through the ranking dialog) and `duel.js` (imported at runtime by pang · block · swipe · fruit) reach these modules with `import()` only: `profile.js` gets `blocks.js` when another player's profile is opened and `support.js` on the 🚨 신고 press; `duel.js` gets `blocks.js` inside `mountDuel` / `openDuelDialog`. `feed.js` is lobby-only and imports `blocks.js` statically. Keep it that way so a game's first screen does not grow.
- **Games that filter with it**: 시아탱크 only (the one free chat). `games/tank/src/net/world.ts` loads `blocks.js` when the tank lobby opens (`initBlocks`; read again on lobby entry and when the tab becomes visible, at least 30 s apart — a request inside that time is deferred, not dropped — and at once while `blocksLoaded()` is false) and opens `profile.js` from a name in its people list, chat or room seats (`openWorldProfile`). What it hides and what it only marks: `games/tank/CLAUDE.md` 차단. A game added later should follow the same shape: load on entry, filter when drawing (or drop on receipt for transient messages, and drop what was already received when the list changes), redraw on `onBlocksChange`, and make a name a profile button only for an id the game has seen in its own member list.
- Game pages have no `shared/theme.css`, so `support.js` writes its colours as hex values (as `profile.js` does).
- Dialog layers: ranking dialog 1000 < profile 1100 < support / block list 1150. The support dialogs mark their backdrop with `data-sia-modal`, and `profile.js` leaves Esc alone while such an element exists, so one Esc closes only the top dialog. A new dialog that can open above the profile dialog marks its backdrop the same way.
- Text a player wrote (ticket body, nickname, reply) goes in with `textContent` — never `innerHTML` — and under `data-nobrand`.
- A game that shows other players' text or names (chat, room list, waiting list) filters with `isBlocked` and redraws on `onBlocksChange`; the snippet is in `docs/lobby.md`. Only 시아탱크 does so far (above).

## Numbers that go up — `shared/coin-pop.js`

Loaded at runtime by the lobby and `cards/` only (no game imports it). It injects its own small CSS and falls back to plain text under `prefers-reduced-motion`.

- `coinGain(el, from, to, { fmt?, anchor?, sound? })` — when `to > from`: counts the text of `el` up in 0.6 s, bumps it, floats a '+N' chip over `anchor` and calls `sound`; otherwise (first paint, same or lower value) it only writes the text. Returns whether it animated.
- `countUp(el, from, to, fmt?)` and `floatGain(anchor, text)` are the two parts on their own. The chip is appended **inside** `anchor` and only the chip moves, so a clickable anchor stays 'stable' for Playwright.

## Mission card — `shared/missions-ui.js` (bundled)

The 🎯 오늘의 미션 card is bundled into the games that import it, so a change reaches a game only with its next build. The '🎯 미션 보상 해피코인 +N' line (`.mgain`) pops in once (`siaMisGain`, off under reduced motion); rows cleared this run still flash (`.mrow.fresh`).

## Sound settings

Every game's ⚙️ button opens the shared `openSoundSettings()` dialog in `shared/sound.js` (`docs/art-and-sound.md`).
