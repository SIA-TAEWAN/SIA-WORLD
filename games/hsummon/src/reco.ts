/**
 * 추천 편성 (PRD '편의 기능'). 화면 없이도 돌아가는 계산만 둔다 (tests/reco.test.ts 가 실제 전투로 확인한다).
 * 캐릭터 종류마다 가장 센 한 명만 보고, 점수 = 전투력 × (1 + 그 전투의 적에 대한 상성 평균 × K.edge%).
 * 그 전투의 보스에 맞서기 좋은 캐릭터 (BOSS_HINT.pick) 는 점수를 RECO.counter% 더 쳐 준다.
 * 점수가 높은 순서로 넷을 고르되 역할을 맞춘다:
 *   · 딜러(근접 · 빠른 · 원거리)가 둘 이상 — 탱커 · 지원 · 제어는 합쳐서 둘까지 (탱커만 서넛이면 30턴 안에 못 끝낸다)
 *   · 지원 · 제어가 하나도 없으면, 바꿀 자리 점수의 RECO.helper% 이상인 지원 · 제어를 하나 넣는다
 *   · 앞줄에 설 근접(원거리가 아닌 역할)이 하나는 있게 한다
 */
import { BOSS_HINT, CHAR, K, ROLE, edge, frontRank, powerOf, type Fight } from '../../../supabase/functions/_shared/hsummon/data.ts';
import { specOf, type HsState } from '../../../supabase/functions/_shared/hsummon/rules.ts';

export const RECO = { nonDealers: 2, helper: 70, counter: 10 } as const;
interface Cand { u: number; c: string; score: number }
const role = (x: Cand): string => CHAR[x.c].role;
const isTank = (x: Cand): boolean => role(x) === 'tank';
const isHelper = (x: Cand): boolean => role(x) === 'support' || role(x) === 'control';
const isDealer = (x: Cand): boolean => !isTank(x) && !isHelper(x);
const isMelee = (x: Cand): boolean => !ROLE[CHAR[x.c].role].ranged;

/** 팀 네 칸의 캐릭터 번호 (모자라면 0). 같은 상태 · 같은 전투면 늘 같은 답 */
export function recommend(s: HsState, f: Fight): number[] {
  const foes = f.waves.flat().map((x) => CHAR[x.c].elem);
  const bossC = f.waves.flat().find((x) => x.boss)?.c;
  const counter = (bossC && BOSS_HINT[bossC]?.pick) || [];
  const best = new Map<string, Cand>();
  for (const ch of s.chars) {
    if (!CHAR[ch.c]) continue;
    const e = CHAR[ch.c].elem;
    const adv = foes.reduce((a, fe) => a + edge(e, fe) - edge(fe, e), 0) / Math.max(1, foes.length * 2);
    const score = Math.floor((powerOf(specOf(s, ch)) * (100 + Math.round(K.edge * adv)) * (100 + (counter.includes(ch.c) ? RECO.counter : 0))) / 10000);
    const old = best.get(ch.c);
    if (!old || score > old.score) best.set(ch.c, { u: ch.u, c: ch.c, score });
  }
  const all = [...best.values()].sort((a, z) => z.score - a.score || a.u - z.u);
  const pick: Cand[] = [];
  for (const x of all) {
    if (pick.length >= K.team) break;
    if (!isDealer(x) && pick.filter((p) => !isDealer(p)).length >= RECO.nonDealers) continue;
    pick.push(x);
  }
  // 딜러가 모자란 계정: 남은 자리는 점수 순서로
  for (const x of all) { if (pick.length >= K.team) break; if (!pick.includes(x)) pick.push(x); }
  // pick 은 늘 점수가 높은 순서. 뒤에서부터 = 가장 약한 자리
  const weakest = (ok: (x: Cand) => boolean): number => { for (let i = pick.length - 1; i >= 0; i--) if (ok(pick[i])) return i; return -1; };
  const put = (i: number, x: Cand): void => { pick[i] = x; pick.sort((a, z) => z.score - a.score || a.u - z.u); };
  if (pick.length >= K.team && !pick.some(isHelper)) {
    const cand = all.find((x) => isHelper(x) && !pick.includes(x));
    // 둘째 탱커 자리 → 셋째부터의 딜러 자리 (딜러 둘과 하나뿐인 근접은 남긴다)
    let i = pick.filter(isTank).length > 1 ? weakest(isTank) : -1;
    if (i < 0 && pick.filter(isDealer).length > 2) i = weakest((x) => isDealer(x) && !(isMelee(x) && pick.filter(isMelee).length === 1));
    if (cand && i >= 0 && cand.score * 100 >= pick[i].score * RECO.helper) put(i, cand);
  }
  if (pick.length >= K.team && !pick.some(isMelee)) {
    const cand = all.find((x) => isMelee(x) && !pick.includes(x));
    const i = weakest((x) => !isHelper(x) || pick.filter(isHelper).length > 1);
    if (cand && i >= 0) put(i, cand);
  }
  pick.sort((a, z) => frontRank(a.c) - frontRank(z.c));
  const team = pick.map((x) => x.u);
  while (team.length < K.team) team.push(0);
  return team;
}
