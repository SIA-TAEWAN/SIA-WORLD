/**
 * 필요한 전투력 (전투 준비 창의 오른쪽 숫자). 화면 없이도 돌아가는 계산만 둔다 (tests/need.test.ts 가 실제 전투로 확인한다).
 * 적의 능력치를 더한 '적 전투력'은 실제 승패와 맞지 않았다 — 지역 특성 · 보스의 능력 · 턴 제한은 능력치에 보이지 않는다
 * (하루씩 돌린 시뮬레이션의 기록: 내 숫자가 더 클 때의 실제 승률 25%, 작을 때 14%. 탑 41층 위는 더 커도 열에 아홉은 졌다).
 * 그래서 지금 팀으로 그 전투를 자동으로 미리 돌려 본다:
 *   · 팀의 체력 · 공격을 s% 로 바꿔 가며 NEED.n 판을 싸워, 절반 이상 이기는 가장 낮은 s 를 찾는다 (lo … hi 를 곱으로 반씩 좁힌다)
 *   · 필요한 전투력 = 그 s 를 곱한 팀의 전투력. s 가 100 이하면 지금 팀으로 반 넘게 이긴다는 뜻이다
 * 시드가 정해져 있어 같은 팀 · 같은 전투면 늘 같은 답이다. 진짜 전투의 시드는 시작할 때 서버가 정하므로 승패를 미리 아는 것은 아니다.
 * 아레나는 쓰지 않는다 (상대를 골라 이기는 길이 된다).
 */
import { autoPlay } from '../../../supabase/functions/_shared/hsummon/battle.ts';
import { powerOf, type Fight, type Spec } from '../../../supabase/functions/_shared/hsummon/data.ts';

/** n = 배율 하나에 싸워 보는 판 수 · steps = 반씩 좁히는 횟수 · lo … hi = 찾는 배율(%)의 범위. 많아야 n × (steps + 2) 판 */
export const NEED = { n: 12, steps: 5, lo: 40, hi: 300 } as const;
type Team = (Spec | null)[];
/** need = 필요한 전투력 · mine = 지금 팀의 전투력 · s = 찾은 배율(%) · over = hi% 로도 못 이긴다 (need 는 '그보다 더') */
export interface Need { need: number; mine: number; s: number; over: boolean }

const seedOf = (i: number): number => Math.imul(0x9e3779b1, i + 1) >>> 0;
const scaled = (my: Team, s: number): Team => my.map((x) => (x ? { ...x, hpM: s, atkM: s } : null));
const power = (my: Team): number => my.reduce((a, x) => a + (x ? powerOf(x) : 0), 0);

/**
 * 한 판 돌릴 때마다 쉬어 갈 수 있게 제너레이터로 둔다 (화면은 몇 ms 마다 숨을 돌린다 — 느린 휴대폰에서 창이 멈추지 않게).
 * next() 를 done 이 될 때까지 부르면 값이 나온다. 바로 답이 필요하면 needOf.
 */
export function* needRun(my: Team, f: Fight): Generator<void, Need, void> {
  const mine = power(my);
  if (!my.some(Boolean)) return { need: 0, mine, s: 100, over: false };
  /** s% 의 팀이 절반 이상 이기는가. 결판이 나면 남은 판은 돌리지 않는다 */
  const half = function* (s: number): Generator<void, boolean, void> {
    const team = scaled(my, s);
    let w = 0;
    for (let i = 0; i < NEED.n; i++) {
      if (autoPlay(team, f.waves, seedOf(i), { rule: f.rule }).result.win) w++;
      yield;
      if (w * 2 >= NEED.n) return true;
      if ((i + 1 - w) * 2 > NEED.n) return false;
    }
    return false;
  };
  let lo: number = NEED.lo, hi: number = NEED.hi;
  if (yield* half(100)) hi = 100;
  else {
    lo = 100;
    if (!(yield* half(NEED.hi))) return { need: power(scaled(my, NEED.hi)), mine, s: NEED.hi, over: true };
  }
  for (let i = 0; i < NEED.steps; i++) {
    const mid = Math.round(Math.sqrt(lo * hi));
    if (mid <= lo || mid >= hi) break;
    if (yield* half(mid)) hi = mid; else lo = mid;
  }
  return { need: power(scaled(my, hi)), mine, s: hi, over: false };
}
/** 끝까지 한 번에 */
export function needOf(my: Team, f: Fight): Need {
  const it = needRun(my, f);
  for (;;) { const r = it.next(); if (r.done) return r.value; }
}
