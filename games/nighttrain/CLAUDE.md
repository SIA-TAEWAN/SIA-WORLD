# 심야 열차 (games/nighttrain)

One of the escape-room games of the 방탈출 group: last train: search each station while the doors are open. Single player, first person, landscape. Everything about the page, the release steps and the save is the same as `games/castle/CLAUDE.md` — read that file.

- The game itself is **not in this repository**: Godot web export of the private `castle-escape` repository (shared code) with the private `escape-nighttrain` (this game).
- Lobby: game id `nighttrain`, box `nighttrain-files`, channel `nighttrain-lobby`. No ranking, no 해피코인, no missions, no achievements: only the `game_open:nighttrain` row.
- `npm run build` fetches the release in `release.json` (`nighttrain-web-<n>`) and checks its SHA-256 · `npm test`.
