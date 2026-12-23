/**
 * 시아공성전 규칙 — 공개 API (브라우저 · Edge Function siege-finish · 밸런스 스크립트).
 * 설명은 games/siege/CLAUDE.md 'Public API'.
 */
export * from './data.ts';
export { Rng, mixSeed, rngStep } from './rng.ts';
export {
  ENDLESS, endlessPow, endlessRegen, endlessCap, endlessPool, endlessBoss, endlessCoins, DAILY_MODS, dailyDef, dailyScore,
  type DailyMod, type DailyDef,
} from './modes.ts';
export {
  ConfigError, checkConfig, createSim, stepSim, hashState, resultOf, mvpScore,
  placeUnit, endTicksOf, maxInputsOf, energyOf, energyMax, energyRegen, jarCost, fieldCount, summonBlock, drumReady, dirOf, toSub, toPx,
  type Side, type Input, type InputKind, type MatchConfig, type Sim, type Unit, type SimEvent, type HitKind, type HeroStats, type SiegeResult,
} from './sim.ts';
export { ReplayError, validateInputs, replay, runToEnd, groupInputs, type ReplayOutput } from './replay.ts';
export { SiegeAi, AI_LEVELS, MATCHUP, playAi, type AiLevel } from './ai.ts';
