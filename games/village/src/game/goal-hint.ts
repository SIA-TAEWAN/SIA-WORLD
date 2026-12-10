import { BUILDING, BUILDINGS, isProp, isReward, type BuildingType } from '../data/buildings';
import { josa, type GoalDef } from '../data/goals';
import { canHarvest, canHaveMore, canPay, countOf, inSeason, nextCost, slotFree, standing, upgradeGate, type Building, type VillageState } from './rules';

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

/** 모자란 자원을 어디서 얻는지 (쌀 → 논, 나무 → 벌목장, 돌 → 채석장, 엽전 → 장터 · 부탁) */
function lackWhere(s: VillageState, t: BuildingType): string {
  const c = nextCost(s, t);
  const r = s.profile.resources;
  const fields: string[] = [];
  if (r.rice < c.rice) fields.push('논');
  if (r.wood < c.wood) fields.push('벌목장');
  if (r.stone < c.stone) fields.push('채석장');
  const parts: string[] = [];
  if (fields.length) parts.push(`${fields.join(' · ')} 위의 방울을 눌러 거두고`);
  if (r.coin < c.coin) parts.push(countOf(s, 'market') > 0 ? '장터에서 남는 자원을 팔거나 부탁을 들어주어 엽전을 모으면' : '주민의 부탁을 들어주어 엽전을 모으면');
  else if (parts.length) parts[parts.length - 1] = parts[parts.length - 1].replace(/거두고$/, '거두면');
  return `자원이 모자라요. ${parts.join(', ')}`;
}

/** 짓기 목록을 열고 그 건물 줄을 짚는다 (값 · 짓는 칸이 모자라면 그 까닭을 말한다) */
function buildHint(s: VillageState, t: BuildingType): GoalHint {
  const tab = BUILDING[t].kind === 'deco' ? 'deco' : 'main';
  let tip = `${name(t)} 줄의 [짓기]를 누르고 빈 칸에 놓아요`;
  if (BUILDING[t].buildSec > 0 && !slotFree(s)) tip = '짓는 칸이 다 찼어요. 짓던 것이 끝나면 지을 수 있어요';
  else if (!canPay(s.profile, nextCost(s, t))) tip = `${lackWhere(s, t)} ${eul(t)} 지을 수 있어요`;
  return { go: { to: 'build', tab, focus: t }, tip };
}

/** 가장 높은 레벨의 그 건물 (서 있는 것) */
const best = (s: VillageState, t: BuildingType) =>
  s.buildings.filter((b) => b.type === t && standing(b)).sort((a, b) => b.level - a.level)[0] ?? null;

/** 그 건물 판을 열고 업그레이드를 막는 까닭 (없으면 [업그레이드]를 누르라고) */
function upgradeHint(s: VillageState, b: Building): GoalHint {
  const gate = upgradeGate(s, b);
  if (gate === 'hall level') return { go: { to: 'building', id: b.id }, tip: '마을 회관 레벨을 먼저 올려야 해요' };
  if (gate === 'village level') return { go: { to: 'building', id: b.id }, tip: '마을 레벨이 더 오르면 올릴 수 있어요' };
  return { go: { to: 'building', id: b.id }, tip: `[업그레이드]를 눌러 ${name(b.type)} 레벨을 올려요` };
}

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
      // 올리는 중인 것이 끝나면 목표 레벨에 닿을 때만 기다린다 (아니면 다른 것을 올려야 한다)
      if (s.buildings.some((b) => b.type === t && b.state === 'upgrading' && b.level + 1 >= d.n)) return { go: { to: null }, tip: `${name(t!)} 레벨을 올리는 중이에요. 끝나면 [보상 받기]가 떠요` };
      const b = best(s, t!);
      if (!b) return buildHint(s, t!);
      // 올리는 중인 것은 또 올릴 수 없다: 쉬고 있는 것 가운데 가장 높은 것, 모두 올리는 중이면 끝난 뒤에 한 번 더
      const idle = s.buildings.filter((v) => v.type === t && standing(v) && v.state !== 'upgrading').sort((x, y) => y.level - x.level)[0];
      if (!idle) return { go: { to: 'building', id: b.id }, tip: `${name(t!)} 레벨을 올리는 중이에요. 끝나면 한 번 더 올려야 해요` };
      return upgradeHint(s, idle);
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
    case 'deco': {
      // 소품(점수 0)은 목표에 세지 않는다: 지금 놓을 수 있는 가장 싼 '소품 아닌' 장식 줄을 짚는다
      const total = (x: BuildingType) => { const c = nextCost(s, x); return c.rice + c.wood + c.stone + c.coin; };
      const pick = BUILDINGS.filter((b) => b.kind === 'deco' && !isProp(b.id) && !isReward(b.id) && b.sia === 0 && canHaveMore(s, b.id) && inSeason(b.id, now))
        .sort((a, b) => total(a.id) - total(b.id))[0];
      return { go: { to: 'build', tab: 'deco', focus: pick?.id ?? null }, tip: '장식 탭에서 엽전으로 장식물을 놓아요 (작은 소품은 세지 않아요)' };
    }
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
