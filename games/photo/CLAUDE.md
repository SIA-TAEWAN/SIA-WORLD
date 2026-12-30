# 타임 픽쳐 (games/photo)

One of the escape-room games of the 방탈출 group: photo studio: change the past inside photographs. Single player, first person, landscape. Everything about the page, the release steps and the save is the same as `games/castle/CLAUDE.md` — read that file.

- The game itself is **not in this repository**: Godot web export of the private `castle-escape` repository (shared code) with the private `escape-photo` (this game).
- Lobby: game id `photo`, box `photo-files`, channel `photo-lobby`. No ranking, no 해피코인, no missions, no achievements: only the `game_open:photo` row.
- `npm run build` fetches the release in `release.json` (`photo-web-<n>`) and checks its SHA-256 · `npm test`.
