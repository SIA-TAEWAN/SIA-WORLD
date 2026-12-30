# 꿈속 편의점 (games/dreammart)

One of the escape-room games of the 방탈출 group: dream shop with strange customers. Single player, first person, landscape. Everything about the page, the release steps and the save is the same as `games/castle/CLAUDE.md` — read that file.

- The game itself is **not in this repository**: Godot web export of the private `castle-escape` repository (shared code) with the private `escape-dreammart` (this game).
- Lobby: game id `dreammart`, box `dreammart-files`, channel `dreammart-lobby`. No ranking, no 해피코인, no missions, no achievements: only the `game_open:dreammart` row.
- `npm run build` fetches the release in `release.json` (`dreammart-web-<n>`) and checks its SHA-256 · `npm test`.
