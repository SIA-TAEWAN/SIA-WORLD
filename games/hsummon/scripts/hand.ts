/**
 * '손으로 하는 사람'을 흉내 낸 행동 고르기 — 보스 기믹에 제대로 대응한다. 자동 전투(Battle.ai)와 견주려고 만든 것이고 게임에는 들어가지 않는다
 * (scripts/sim-gm.ts · tests/gimmick.test.ts 가 쓴다). 기믹이 없는 판에서는 자동 전투와 똑같이 움직인다.
 *
 *   반사 태세: 체력이 절반 아래인 캐릭터는 보스를 건드리지 않는다 (아군 기술 · 부하 · 기본 공격). 나머지는 자동과 같다.
 *   원소 방패: 유리한 속성이면 가장 값싼 공격으로 바로 깬다. 못 깨는 캐릭터는 자동과 같다 (방패는 편성에서 푸는 문제다).
 *   힘 모으기: 보스의 게이지가 거의 차면 스킬 · 필살기를 아껴 두었다가, 모으는 동안 보스에게 써서 끊는다.
 */
import { isAllyTg, needsTarget, type BU, type Battle } from '../../../supabase/functions/_shared/hsummon/battle.ts';
import { basicOf, edge, type Skill } from '../../../supabase/functions/_shared/hsummon/data.ts';

export function handAi(b: Battle, u: BU): [number, number] {
  const auto = b.ai(u);
  const boss = b.alive(1).find((f) => f.gm.length > 0);
  if (!boss) return auto;
  const sk = (a: number): Skill => (a === 0 ? basicOf(u.def) : b.skillOf(u, a));
  const can = (a: number): boolean => (a === 1 ? b.canSkill(u) : a === 2 ? b.canUlt(u) : true);
  const hurts = (s: Skill): boolean => !isAllyTg(s.tg) && (s.mul ?? 0) > 0;
  /** 고를 수 있는 대상 가운데 조건에 맞는, 체력이 가장 낮은 적 */
  const aim = (a: number, ok: (f: BU) => boolean): number | null => {
    const s = sk(a);
    if (!needsTarget(s) || s.tg === 'row' || s.tg === 'chain') return null;
    const list = b.choices(u, s).filter(ok).sort((x, y) => x.hp * y.max - y.hp * x.max);
    return list.length ? list[0].i : null;
  };
  /** 보스를 건드리지 않는 행동: 아군 기술 → 부하에게 단일 공격 → (부하가 없으면) 가장 약한 기본 공격 */
  const around = (): [number, number] => {
    for (const a of [2, 1]) if (can(a) && isAllyTg(sk(a).tg)) return [a, b.pick(u, sk(a))];
    for (const a of [1, 0]) { if (!can(a)) continue; const t = aim(a, (f) => f !== boss); if (t !== null) return [a, t]; }
    return [0, b.pick(u, basicOf(u.def))];
  };
  // 반사: 체력이 절반 아래인 캐릭터만 보스를 피해 간다 (반사로는 쓰러지지 않지만, 깎인 체력으로 보스의 다음 공격을 맞는다). 나머지는 자동과 같다 — 자동도 반사 중인 보스 대신 부하를 고른다
  if (boss.reflect > 0) return u.hp * 100 < u.max * 50 ? around() : auto;
  // 방패: 깰 수 있는 캐릭터는 가장 값싼 공격으로 바로 깬다. 못 깨면 자동과 같다 (자동도 방패 두른 보스를 뒤로 미룬다) — 방패는 편성에서 푸는 문제다
  if (boss.ward > 0 && edge(u.elem, boss.elem) > 0) {
    for (const a of [0, 1]) { if (!can(a)) continue; const t = aim(a, (f) => f === boss); if (t !== null) return [a, t]; }
  }
  const cg = boss.gm.find((g) => g.k === 'charge');
  /** 그 행동이 보스를 맞히나 (고르는 기술은 보스를 고를 수 있을 때) */
  const onBoss = (a: number): number | null => {
    const s = sk(a);
    if (!can(a) || !hurts(s)) return null;
    if (needsTarget(s)) return b.choices(u, s).includes(boss) ? boss.i : null;
    if (s.tg === 'all') return -1;
    if (s.tg === 'front') return boss.slot < 2 || !b.alive(1).some((f) => f.slot < 2) ? -1 : null;
    return b.alive(1).length === 1 ? -1 : null;
  };
  if (cg && boss.charging) {
    // 모으는 중: 스킬 · 필살기로 보스를 맞혀 끊는다
    for (const a of [1, 2]) { const t = onBoss(a); if (t !== null) return [a, t]; }
    return auto;
  }
  // 보스가 곧 힘을 모은다 (게이지가 거의 찼다): 끊는 데 쓸 스킬 · 필살기를 아끼고 기본 공격만
  if (cg && !boss.charging && boss.gauge >= 85 && auto[0] >= 1 && hurts(sk(auto[0]))) return [0, b.pick(u, basicOf(u.def))];
  return auto;
}
/** 그 방침으로 한 판 */
export function playWith(b: Battle, policy: (b: Battle, u: BU) => [number, number]): { win: boolean; rounds: number; inputs: [number, number][] } {
  const inputs: [number, number][] = [];
  for (;;) {
    const u = b.turn();
    if (!u) break;
    const [a, t] = u.side === 0 ? policy(b, u) : b.ai(u);
    if (u.side === 0) inputs.push([a, t]);
    b.act(a, t);
  }
  const r = b.result();
  return { win: r.win, rounds: r.rounds, inputs };
}
