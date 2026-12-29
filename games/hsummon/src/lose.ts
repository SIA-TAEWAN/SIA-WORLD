/**
 * 졌을 때의 안내 (전투 결과 창): 끝난 전투판을 읽어 '왜 졌는지' 를 많아야 세 줄로, 줄마다 고치러 갈 곳 (성장 · 편성 · 장비) 과 함께 돌려준다.
 * 화면 없이 돌아가는 계산만 둔다 (tests/lose.test.ts). 숫자를 지어내지 않는다 — 전투판과 내 캐릭터에서 읽은 것만 쓴다.
 * 앞에 오는 것일수록 그 판에서 더 뚜렷했던 까닭이다 (점수 순).
 */
import type { Battle } from '../../../supabase/functions/_shared/hsummon/battle.ts';
import { CHAR, ELEM_NAME, GM_INFO, K, edge, maxStage, wardBreakers } from '../../../supabase/functions/_shared/hsummon/data.ts';

export type LoseGo = 'grow' | 'team' | 'gear';
/** ic = 아이콘 이름 · text = 까닭 · fix = 해 볼 일 · go = 갈 곳 · u = 그 화면에서 열 캐릭터 (없으면 0) */
export interface LoseTip { id: string; ic: string; text: string; fix: string; go: LoseGo; u: number }
/** foeLv = 그 전투의 적 레벨 (모르면 0) · team = 내 팀 (cap = 지금 별에서의 레벨 상한 · empty = 빈 장비 칸) · spareGear = 아무도 안 낀 장비가 있다 */
export interface LoseInfo { foeLv: number; team: { u: number; c: string; lv: number; cap: number; empty: number }[]; gearOpen: boolean; spareGear: boolean }

export function loseTips(b: Battle, info: LoseInfo, max = 3): LoseTip[] {
  const out: (LoseTip & { w: number })[] = [];
  const mine = b.units.filter((u) => u.side === 0);
  const foes = b.units.filter((u) => u.side === 1);
  const boss = foes.find((u) => u.boss) ?? foes.filter((u) => !u.dead).sort((x, y) => y.max - x.max)[0] ?? foes[0];
  const team = info.team;
  if (!mine.length || !boss) return [];
  const low = team.length ? [...team].sort((x, y) => x.lv - y.lv)[0] : null;
  // 보스 기믹: 끊지 못한 필살기 · 반사에 깎인 체력 · 못 깬 방패
  const gm = boss.gm.map((g) => g.k);
  if (gm.includes('charge') && b.tally.bossUlts >= 1 && b.tally.breaks === 0)
    out.push({ w: 90, id: 'charge', ic: 'ult', text: `보스의 필살기를 ${b.tally.bossUlts}번 맞았어요`, fix: GM_INFO.charge.tip, go: 'team', u: 0 });
  const myHp = mine.reduce((a, u) => a + u.max, 0);
  if (gm.includes('reflect') && b.tally.reflected * 100 >= myHp * 25)
    out.push({ w: 80, id: 'reflect', ic: 'def', text: '반사 태세에 체력을 많이 잃었어요', fix: '태세 중에는 부하를 치거나 회복해요', go: 'team', u: 0 });
  const breakers = wardBreakers(boss.c);
  if (gm.includes('ward') && b.tally.warded >= 4 && !mine.some((u) => breakers.includes(u.elem)))
    out.push({ w: 85, id: 'ward', ic: 'def', text: '보스의 원소 방패를 깨지 못했어요', fix: `${breakers.map((e) => ELEM_NAME[e]).join(' · ')} 속성을 한 명 넣어요`, go: 'team', u: 0 });
  // 레벨: 적보다 낮다
  const avg = team.length ? Math.round(team.reduce((a, x) => a + x.lv, 0) / team.length) : 0;
  if (info.foeLv > 0 && low && avg + 2 <= info.foeLv) {
    // 갈 곳: 레벨을 올릴 수 있는 캐릭터 → 별을 더 올릴 수 있는 캐릭터 → 둘 다 없으면 편성 (다 자란 몬스터로 데려가지 않게)
    const byLv = [...team].sort((x, y) => x.lv - y.lv);
    const up = byLv.find((x) => x.lv < x.cap), star = byLv.find((x) => x.cap < K.lvCap[maxStage(CHAR[x.c]) - 1]);
    out.push({ w: 60 + Math.min(30, (info.foeLv - avg) * 3), id: 'level', ic: 'promote', text: `팀 레벨이 적보다 ${info.foeLv - avg} 낮아요 (평균 ${avg})`,
      fix: up ? '레벨을 올려요' : star ? '별을 올리면 레벨 상한이 늘어요' : '더 높이 자라는 캐릭터를 넣어요', go: up || star ? 'grow' : 'team', u: (up ?? star)?.u ?? 0 });
  }
  // 속성: 보스에게 불리한 캐릭터가 둘 이상이거나, 유리한 캐릭터가 없다
  const weak = mine.filter((u) => edge(u.elem, boss.elem) < 0).length;
  const strong = mine.filter((u) => edge(u.elem, boss.elem) > 0).length;
  const bn = ELEM_NAME[boss.elem];
  if (weak >= 2) out.push({ w: 70 + weak * 5, id: 'elem', ic: 'reco', text: `${bn} 속성 적에게 불리한 캐릭터가 ${weak}명이에요`, fix: `${wardBreakers(boss.c).map((e) => ELEM_NAME[e]).join(' · ')} 속성이 유리해요`, go: 'team', u: 0 });
  else if (strong === 0 && mine.length >= 3 && !out.some((x) => x.id === 'ward')) out.push({ w: 50, id: 'elem', ic: 'reco', text: `${bn} 속성 적에게 유리한 캐릭터가 없어요`, fix: `${wardBreakers(boss.c).map((e) => ELEM_NAME[e]).join(' · ')} 속성이 유리해요`, go: 'team', u: 0 });
  // 장비: 빈 칸
  const empty = team.reduce((a, x) => a + x.empty, 0);
  const bare = team.find((x) => x.empty > 0);
  if (info.gearOpen && bare && empty >= 2) out.push({ w: info.spareGear ? 75 : 40, id: 'gear', ic: 'weapon', text: `장비 빈 칸이 ${empty}개 있어요`, fix: info.spareGear ? '가방에 남는 장비가 있어요' : '던전 · 상점에서 장비를 얻어요', go: 'gear', u: bare.u });
  // 시간이 모자랐다 (내 편이 살아 있는데 졌다) · 일찍 무너졌다
  const alive = mine.filter((u) => !u.dead).length;
  if (alive > 0) out.push({ w: 65, id: 'time', ic: 'speed', text: `${b.roundLimit}턴 안에 끝내지 못했어요`, fix: '공격 역할을 늘리거나 무기를 강화해요', go: info.gearOpen ? 'gear' : 'grow', u: low?.u ?? 0 });
  else {
    const roles = mine.map((u) => CHAR[u.c].role);
    if (!roles.includes('support')) out.push({ w: 55, id: 'heal', ic: 'support', text: '회복해 줄 지원 역할이 없어요', fix: '지원 한 명을 넣어 보세요', go: 'team', u: 0 });
    else if (!roles.includes('tank')) out.push({ w: 45, id: 'tank', ic: 'def', text: '앞에서 막아 줄 탱커가 없어요', fix: '탱커를 앞줄에 세워 보세요', go: 'team', u: 0 });
  }
  if (mine.length < 4 && team.length < 4) out.push({ w: 95, id: 'slot', ic: 'guild', text: `팀에 빈 자리가 ${4 - mine.length}개 있어요`, fix: '네 명을 다 채워요', go: 'team', u: 0 });
  return out.sort((x, y) => y.w - x.w).slice(0, max).map(({ w: _w, ...x }) => x);
}
