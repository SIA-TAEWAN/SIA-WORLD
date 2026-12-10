/** 경기 준비: 리그 · 연습 · 대전의 MatchSetup 을 만든다 */
import { AI_LEVEL, AI_MATE, LEAGUE, leagueSkill, type Level } from './data.ts';
import type { Assist, MatchSetup } from './sim.ts';

/**
 * 리그 쉬움 첫 팀들에서 내가 조종하는 선수의 받기 여유 배수 (첫 3분 검토 2026-12-10).
 * 서툰 사람 봇(`npm run novice`)이 꼬마 도깨비단(쉬움)을 12% 만 이겼다 — 공이 날아오면 내가 조종하는 선수가
 * 늘 그 목표라 받기 · 피하기를 전부 사람이 해야 해서. 전체 난이도는 그대로, 쉬움 1~HELP_STAGES 팀만.
 */
export const HELP_CATCH_K = 2;
/** 같은 팀들에서 상대 공이 날아오는 가장 짧은 시간 (틱, 0.8초) — 가까이서 던진 공은 0.45초면 닿아 반응이 느리면 못 본다 */
export const HELP_MIN_T = 48;
export const HELP_STAGES = 2;
/** 리그 도움: 떨어진 공 대신 줍기는 언제나, 받기 여유는 쉬움 앞 팀만 */
export function leagueAssist(level: Level, stage: number): Assist {
  const help = level === 'easy' && stage <= HELP_STAGES;
  return { fetch: true, catchK: help ? HELP_CATCH_K : 1, minT: help ? HELP_MIN_T : 0 };
}

export interface SetupOpts {
  seed: number;
  myTeam: string[];
  cutin?: 'full' | 'short' | 'off';
  ticks?: number;
}

/** 리그 경기: 나(팀 0) vs 요괴 팀 stage(1~8) */
export function leagueSetup(level: Level, stage: number, o: SetupOpts): MatchSetup {
  const t = LEAGUE[stage - 1];
  return {
    seed: o.seed,
    human: [true, false],
    cutin: o.cutin,
    ticks: o.ticks,
    assist: leagueAssist(level, stage),
    teams: [
      { members: o.myTeam, skill: AI_MATE, name: '우리 팀' },
      { members: [...t.members], skill: leagueSkill(level, stage), trait: t.trait, name: t.name },
    ],
  };
}

/** 연습: 나 vs 십이지 AI 팀 (난이도) */
export function practiceSetup(level: Level, oppTeam: string[], o: SetupOpts): MatchSetup {
  return {
    seed: o.seed,
    human: [true, false],
    cutin: o.cutin,
    ticks: o.ticks,
    assist: { fetch: true, catchK: 1, minT: 0 },
    teams: [
      { members: o.myTeam, skill: AI_MATE, name: '우리 팀' },
      { members: oppTeam, skill: AI_LEVEL[level], name: `AI 팀 (${level === 'easy' ? '쉬움' : level === 'normal' ? '보통' : '어려움'})` },
    ],
  };
}

/** 대전: 방장 = 팀 0 (왼쪽), 손님 = 팀 1 */
export function pvpSetup(seed: number, a: { team: string[]; name: string }, b: { team: string[]; name: string }, cutin: 'full' | 'short' | 'off' = 'full'): MatchSetup {
  return {
    seed,
    human: [true, true],
    cutin,
    teams: [
      { members: a.team, skill: AI_MATE, name: a.name },
      { members: b.team, skill: AI_MATE, name: b.name },
    ],
  };
}
