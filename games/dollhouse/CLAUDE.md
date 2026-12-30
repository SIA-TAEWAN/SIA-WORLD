# 인형의 집 (games/dollhouse)

One of the escape-room games of the 방탈출 group: a model house that changes the real rooms. Single player, first person, landscape. Everything about the page, the release steps and the save is the same as `games/castle/CLAUDE.md` — read that file.

- The game itself is **not in this repository**: Godot web export of the private `castle-escape` repository (shared code) with the private `escape-dollhouse` (this game).
- Lobby: game id `dollhouse`, box `dollhouse-files`, channel `dollhouse-lobby`. No ranking, no 해피코인, no missions, no achievements: only the `game_open:dollhouse` row.
- `npm run build` fetches the release in `release.json` (`dollhouse-web-<n>`) and checks its SHA-256 · `npm test`.
