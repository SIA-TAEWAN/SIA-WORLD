import { BUILDING, type BuildingType } from '../data/buildings';
import { josa, type GoalDef } from '../data/goals';
import { canHarvest, canPay, countOf, nextCost, slotFree, standing, upgradeGate, type VillageState } from './rules';

/**
 * 마을 목표를 눌렀을 때 (아직 못 했을 때) 갈 곳과 한 줄 도움말 — 첫 3분 검토 (2026-12-10).
 * 예전에는 목표 문구를 토스트로 한 번 더 보여 주기만 해서, 처음 온 사람이 무엇을 눌러야 하는지 알 수 없었다.
 * 화면만: 규칙은 바꾸지 않는다 (읽기만 한다).
 */
export type GoalGo =
  | { to: 'build'; tab: 'main' | 'deco'; focus: BuildingType | null }
  | { to: 'building'; id: string }
  | { to: 'requests' }
  | { to: 'residents' }
  | { to: null };

export interface GoalHint {
  go: GoalGo;
  tip: string;
}

const name = (t: BuildingType) => BUILDING[t].name;
const eul = (t: BuildingType) => `${name(t)}${josa(name(t), '을', '를')}`;

/** 짓기 목록을 열고 그 건물 줄을 짚는다 (값 · 짓는 칸이 모자라면 그 까닭을 말한다) */
function buildHint(s: VillageState, t: BuildingType): GoalHint {
  const tab = BUILDING[t].kind === 'deco' ? 'deco' : 'main';
  let tip = `${name(t)} 줄의 [짓기]를 누르고 빈 칸에 놓아요`;
  if (BUILDING[t].buildSec > 0 && !slotFree(s)) tip = '짓는 칸이 다 찼어요. 짓던 것이 끝나면 지을 수 있어요';
  else if (!canPay(s.profile, nextCost(s, t))) tip = `자원이 모자라요. 논 · 벌목장 위의 방울을 눌러 거두면 ${eul(t)} 지을 수 있어요`;
  return { go: { to: 'build', tab, focus: t }, tip };
}

/** 가장 높은 레벨의 그 건물 (서 있는 것) */
const best = (s: VillageState, t: BuildingType) =>
  s.buildings.filter((b) => b.type === t && standing(b)).sort((a, b) => b.level - a.level)[0] ?? null;

export function goalHint(s: VillageState, d: GoalDef, now: number, fmt: (sec: number) => string): GoalHint {
  const t = d.type || null;
  switch (d.kind) {
    case 'build': {
      // 마지막 한 채를 짓는 중이면 기다리기만 하면 된다
      if (countOf(s, t!) >= d.n) return { go: { to: null }, tip: `${name(t!)} 짓는 중이에요. 다 지으면 [보상 받기]가 떠요` };
      return buildHint(s, t!);
    }
    case 'resident': {
      const houses = countOf(s, 'house');
      if (houses < d.n) return buildHint(s, 'house');
      if (s.buildings.some((b) => b.type === 'house' && b.state === 'building')) return { go: { to: null }, tip: '주민 집을 짓는 중이에요. 다 지으면 주민이 이사 와요' };
      return { go: { to: 'residents' }, tip: '마을 레벨이 오르면 빈 집에 새 주민이 이사 와요' };
    }
    case 'upgrade': {
      if (s.buildings.some((b) => b.type === t && b.state === 'upgrading')) return { go: { to: null }, tip: `${name(t!)} 레벨을 올리는 중이에요. 끝나면 [보상 받기]가 떠요` };
      const b = best(s, t!);
      if (!b) return buildHint(s, t!);
      const gate = upgradeGate(s, b);
      if (gate === 'hall level') return { go: { to: 'building', id: b.id }, tip: '마을 회관 레벨을 먼저 올려야 해요' };
      if (gate === 'village level') return { go: { to: 'building', id: b.id }, tip: '마을 레벨이 더 오르면 올릴 수 있어요' };
      return { go: { to: 'building', id: b.id }, tip: `[업그레이드]를 눌러 ${name(t!)} 레벨을 올려요` };
    }
    case 'craft': {
      const b = best(s, t!);
      if (!b) return buildHint(s, t!);
      return { go: { to: 'building', id: b.id }, tip: '재료를 넣어 만들고, 다 되면 건물 위의 방울을 눌러 거둬요' };
    }
    case 'sell': {
      const b = best(s, 'market');
      if (!b) return buildHint(s, 'market');
      return { go: { to: 'building', id: b.id }, tip: '장터에서 남는 쌀이나 나무를 팔아요' };
    }
    case 'deco':
      return { go: { to: 'build', tab: 'deco', focus: null }, tip: '장식 탭에서 엽전으로 장식물을 놓아요' };
    case 'request': {
      if (s.residents.length === 0) return buildHint(s, 'house');
      const open = s.requests.filter((q) => q.state === 'open' && q.res !== '');
      if (open.length > 0) return { go: { to: 'requests' }, tip: '부탁한 자원을 모아 [들어주기]를 눌러요' };
      // 부탁 칸이 다 쉬는 중: 다음 부탁이 언제 오는지 (그동안 할 일)
      const next = Math.min(...s.requests.map((q) => q.readyAt));
      const left = Number.isFinite(next) ? Math.max(0, (next - now) / 1000) : 0;
      return { go: { to: 'requests' }, tip: left > 0 ? `다음 부탁은 ${fmt(left)} 뒤에 와요. 그동안 짓기 · 수확을 해 두세요` : '곧 새 부탁이 와요' };
    }
    case 'assign':
      return { go: { to: 'residents' }, tip: '주민을 골라 잘하는 일터에 배치해요' };
    case 'harvest':
      if (s.buildings.some((b) => canHarvest(s, b, now))) return { go: { to: null }, tip: '건물 위에 뜬 방울을 누르면 거둬요 (손가락으로 쓸면 한꺼번에)' };
      return { go: { to: null }, tip: '논 · 벌목장에 자원이 쌓이면 위에 방울이 떠요. 그 방울을 눌러 거둬요' };
    case 'level':
      return { go: { to: null }, tip: '짓고 · 올리고 · 거두고 · 부탁을 들어주면 경험치가 쌓여요' };
  }
}
