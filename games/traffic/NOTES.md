# 시아트래픽 — detail notes

Overflow of `CLAUDE.md`. Read before touching `engine.ts`, `src/net/api.ts`, `src/net/resume.ts` or the league code.

## Data formats

- Level = `{ n, w, h, map, pieces, rocks, depth, score }`. `map` tokens: `<x><y><u|d|l|r|h|v><2|3>` (top-left cell; `h`/`v` = both-way) and `<x><y>#` rocks. Piece index = order in `map`, rocks not counted.
- Log = `'<piece><dir>'` joined by commas (`'0r,3u'`). Bumps are logged. Cap = pieces + `HEARTS` − 1 taps.
- `tap(st, piece, dir)` → `exit` (`dist`) · `bump` (`dist`, `blocker`, hearts −1, `failed` at 0) · `invalid` (`why`). `tapAt(st, x, y)` picks the direction from the tapped half of a both-way piece (middle cell → left/up).
- `friendOf(levelN, index, len)` = zodiac id of a piece (drawing only).

## Daily missions and puzzle league

- Missions: table in `_shared/traffic/missions.ts` (stats `clears` · `exits` · `big` · `perfect`), must equal `_mission_const('traffic')`. Only non-test clears count. Home card `#homeMissions`, result card, toast.
- League (never in local mode): `api.leagueStatus()` is non-null only when this week's game is traffic and its stage exists on the device. `api.leagueStart()` returns a test run with `league: true`. A league run has no 🔄 restart (R ignored). Its moves are kept under `<who>:league` in `resume.ts`, a kept league clear in `siatraffic:league-pending:<uid>` — both separate from normal play.
- League with hearts 0: nothing is sent. `api.leagueFail` stores the attempt's `startedAt` in `siatraffic:league-failed:<uid>` and calls `puzzle_league_forfeit('traffic')`. If that call was lost, the next `leagueStatus()` sees the same attempt still resumable and forfeits again.
- The result's `stage` / `cleared` of a league run are normal progress and must not be applied.

## Device storage keys

`sia:traffic:theme` · `sia:traffic:vibe` · `sia:traffic:today:<who>` · `sia:traffic:clean:<who>` · `siatraffic:pending:<uid>` · `siatraffic:resume:<who>` · `siatraffic:local`.

`sia:traffic:clean:<who>` (`src/ui/clean.ts`, display only, never sent): one character per stage, index = stage − 1 — `1` cleared without a bump, `0` cleared with a bump, `-` not cleared on this device. Written when a normal (non-test) stage is solved; read only up to the server's cleared count. A value that is not `[01-]*` or is longer than 2,000 characters is ignored.
