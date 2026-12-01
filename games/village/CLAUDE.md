# 시아마을 (games/village)

This file holds what is specific to this game. The repository-wide rules (deploy, SQL conventions, shared/*.js, adding a game) are in the root `CLAUDE.md`.

## Commands

Run inside `games/village` (`npm run dev` · `npm test` · `npm run build` as everywhere).

- `games/village`: all resource changes are server RPCs computed with server time (`047`, `049`–`054`); the same rules live in `src/game/rules.ts` for local mode and preview, and `tests/sql.test.ts` checks the SQL tables against `src/data`. `npm run pace` simulates the growth curve, `npm run sqlrows` prints SQL rows from the data files.
