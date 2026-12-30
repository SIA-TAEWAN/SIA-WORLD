# 워크 오버타임 (games/overtime)

One of the escape-room games of the 방탈출 group: comic office you cannot leave. Single player, first person, landscape. Everything about the page, the release steps and the save is the same as `games/castle/CLAUDE.md` — read that file.

- The game itself is **not in this repository**: Godot web export of the private `castle-escape` repository (shared code) with the private `escape-overtime` (this game).
- Lobby: game id `overtime`, box `overtime-files`, channel `overtime-lobby`. No ranking, no 해피코인, no missions, no achievements: only the `game_open:overtime` row.
- `npm run build` fetches the release in `release.json` (`overtime-web-<n>`) and checks its SHA-256 · `npm test`.
