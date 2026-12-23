/**
 * 실제 규칙(supabase/functions/_shared/idle)으로 돌린 진행 속도 (PRD '예상 진행' 표와 견준다).
 *   node scripts/pace.ts            (games/idle 에서)
 * 사람 흉내: 들어오면 방치 보상을 받고, 좋은 장비를 끼고 합성 · 강화하고, 공격 · 체력을 싼 것부터 훈련하고, 선봉을 추천으로 바꾸고,
 * 보스에 다시 도전한다. 하루 넘게 막혀 있고 환생할 수 있으면 환생한다 (골드 → 경험치 → 장비 순서로 고른다).
 */
import { B, ELEMS, STRONG, critCost, stageElem, trainCost } from '../../../supabase/functions/_shared/idle/balance.ts';
import { RuleError, canRebirth, knightSlots, newState, runAction, type ActionId, type IdleState } from '../../../supabase/functions/_shared/idle/rules.ts';

const DAY = 86_400_000;
const JOIN = ['fire', 'wind', 'water', 'earth'] as const;

function act(s: IdleState, a: ActionId, args: unknown[] = []): boolean {
  const copy: IdleState = JSON.parse(JSON.stringify(s));
  try {
    runAction(copy, a, args, s.at);
  } catch (e) {
    if (e instanceof RuleError) return false;
    throw e;
  }
  Object.assign(s, copy);
  return true;
}
function manage(s: IdleState): void {
  while (s.knights.length < knightSlots(s)) act(s, 'pick', [JOIN[s.knights.length]]);
  const foe = stageElem(s.stage);
  const good = s.knights.findIndex((k) => STRONG[k] === foe);
  if (good >= 0 && good !== s.lead) act(s, 'lead', [good]);
  if (s.bag.length) { act(s, 'mergeAll'); act(s, 'equipBest'); }
  for (let i = 0; i < 6; i++) if (s.pets[i] > 0 && s.pets[i] < 3 && s.food > 0) act(s, 'feed', [i]);
  for (let guard = 0; guard < 400; guard++) {
    // 강화는 훈련 한 번 값의 3배보다 쌀 때만
    const cheap = Math.min(trainCost(s.train.atk), trainCost(s.train.hp));
    let did = false;
    for (let i = 0; i < 6; i++) if (s.equip[i] && s.enh[i] < B.enhMax && B.enhCost[s.enh[i]] < cheap * 3 && act(s, 'enhance', [i])) did = true;
    if (s.train.crit < B.critMaxN && critCost(s.train.crit) < cheap && act(s, 'train', ['crit', 1])) did = true;
    if (act(s, 'train', [trainCost(s.train.atk) <= trainCost(s.train.hp) ? 'atk' : 'hp', 1])) did = true;
    if (!did) break;
  }
  if (s.boss === 2 && !s.fight) act(s, 'boss');
}

export function simulate(opt: { days?: number; onlineMin?: number; visits?: number; rebirth?: boolean } = {}) {
  const days = opt.days ?? 90;
  const onlineMin = opt.onlineMin ?? 30;
  const visits = opt.visits ?? 2;
  const t0 = 1_800_000_000_000;
  const s = newState(t0, 12345);
  const first: Record<number, number> = {};
  const levels: number[] = [];
  const births: number[] = [];
  let lastUp = 0;
  let top = 1;
  const picks = ['gold', 'exp', 'gear'];
  for (let day = 0; day < days; day++) {
    for (let v = 0; v < visits; v++) {
      const start = t0 + day * DAY + (v * DAY) / visits;
      if (start > s.at) runAction(s, 'ping', [], start);
      if (s.pending.sec > 0) act(s, 'claim');
      const sec = ((day === 0 ? 60 : onlineMin) * 60) / visits; // 첫날은 1시간
      for (let t = 0; t < sec; t += 30) {
        runAction(s, 'ping', [], s.at + 30_000);
        if (t % 60 === 0) manage(s);
        if (s.stage > top) {
          for (let c = top; c < s.stage; c++) if (c % 20 === 0 && !first[c]) first[c] = day + 1;
          top = s.stage;
          lastUp = day;
        }
      }
      manage(s);
      if ((opt.rebirth ?? true) && canRebirth(s) && day - lastUp >= 1 && act(s, 'rebirth', [picks[births.length % 3]])) {
        births.push(day + 1);
        top = s.stage;
        lastUp = day;
        for (let t = 0; t < 300; t += 30) { runAction(s, 'ping', [], s.at + 30_000); manage(s); }
      }
    }
    levels.push(s.level);
  }
  return { first, levels, births, state: s };
}

if (process.argv[1]?.endsWith('pace.ts')) {
  void ELEMS;
  for (const [name, opt] of [
    ['하루 2번, 모두 30분', {}],
    ['하루 2번, 모두 10분', { onlineMin: 10 }],
    ['하루 1번, 10분', { onlineMin: 10, visits: 1 }],
    ['환생을 안 함, 30분', { rebirth: false }],
  ] as const) {
    const { first, levels, births, state } = simulate(opt);
    const d = [40, 60, 80, 100, 120].map((n) => `${n}: ${first[n] ? `${first[n]}일` : '못 깸'}`).join(' · ');
    const lv = [10, 50, 80, 99].map((n) => { const i = levels.findIndex((x) => x >= n); return `Lv${n} ${i < 0 ? '-' : i + 1}일`; }).join(' · ');
    console.log(`${name} | ${d} | 환생 ${births.length}번 | ${lv} | 90일째 ${state.best}스테이지 Lv${state.level}`);
  }
}
