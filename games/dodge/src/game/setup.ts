/** 경기 준비: 리그 · 연습 · 대전의 MatchSetup 을 만든다 */
import { AI_LEVEL, AI_MATE, LEAGUE, leagueSkill, type Level } from './data.ts';
import type { MatchSetup } from './sim.ts';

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
