/** 시아던전 규칙 (화면 · 서버 공용) */
export * from './config.ts';
export * from './types.ts';
export { randInt, seedState } from './rng.ts';
export * from './chapters/index.ts';
export * from './chapters/endings.ts';
export { boltSpots, rainSpots, wallGap, wallLanes } from './foes.ts';
export {
  PROP_BODY, VIEW_W, bossPhase, bossStart, chapterOf, depthAt, laneOf, sectionIndexAt, sectionStart, spellMax, statuePos, yMinAt,
} from './core.ts';
export { PROP_HP, platesOf, waveGroups } from './stage.ts';
export { cloneState, createGame, step, type GameOptions } from './engine.ts';
export {
  LogWriter, ReplayError, chaptersCleared, combine, decodeCommands, decodeLog, encodeCommands, hashState, isOver, replay, replayInto, resultOf, split,
  type RunResult,
} from './replay.ts';
