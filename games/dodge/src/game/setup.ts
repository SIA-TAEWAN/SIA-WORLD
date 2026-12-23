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
  /** 연승전: 빠진 채 시작하는 내 선수 */
  out?: string[];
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

/**
 * 연승전의 팀 순서: 빠진 선수(out)는 내야 뒤쪽 자리로 보내 처음부터 탈락 상태로 두고, 외야에는 늘 뛸 수 있는 선수를 둔다
 * (원래 외야 선수가 빠졌으면 남은 선수 중 마지막이 외야). 돌려주는 members 는 [내야 3, 외야 1].
 */
export function streakLineup(team: string[], out: string[]): string[] {
  const gone = team.filter((c) => out.includes(c)).slice(0, 2); // 많아야 둘 (내야 한 명 + 외야 한 명은 남는다)
  const alive = team.filter((c) => !gone.includes(c));
  const outf = alive.includes(team[3]) ? team[3] : alive[alive.length - 1];
  return [...alive.filter((c) => c !== outf), ...gone, outf];
}

/** 연승전 경기: 리그 요괴 팀 stage 와 단계 level 로 (서버가 정한다), 내 팀은 out 선수가 빠진 채 */
export function streakSetup(level: Level, stage: number, o: SetupOpts): MatchSetup {
  const s = leagueSetup(level, stage, o);
  const out = (o.out ?? []).filter((c) => o.myTeam.includes(c)).slice(0, 2);
  s.teams[0].members = streakLineup(o.myTeam, out);
  s.teams[0].out = out;
  // 쉬움 앞 팀의 받기 도움은 리그 첫걸음용 — 연승전에는 떨어진 공 대신 줍기만
  s.assist = { fetch: true, catchK: 1, minT: 0 };
  return s;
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
