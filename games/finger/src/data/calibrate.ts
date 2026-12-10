import { choose, type PilotOptions } from '../game/autopilot';
import { NOVICE_SEEDS, decent, novice } from '../game/human';
import { buildConfigFrom, createRun, playShot, resultOf, stageOf, type HeroId, type RunResult, type RunState, type ShotInput, type StageDef } from '../sim';
import { ATK_FROM, ATK_MIN, ATK_STEP, CALIB_PILOT, HP_FLOOR, NOVICE_HP_KEEP, NOVICE_HP_STEP, NOVICE_MIN_WINS, PAR_OVER_AUTO, PAR_UNDER, TURN_GOAL, atkMulOf, expectLevel, partyFor } from './balance';
import { stageFrom, type Calib, type Layout } from './stagegen';

/**
 * 밸런스 보정 (npm run calib · tests/balance.test.ts): 보통 사람 흉내(game/human.ts)를 예상 레벨에 두고 스테이지를 끝까지 둔다.
 * 판 안에 무작위가 없으므로 같은 스테이지·파티·레벨·플레이어면 결과가 늘 같다.
 */

export type Pilot = (s: RunState) => ShotInput;

export interface PlayOpts {
  level: number;
  party: HeroId[];
  pilot?: PilotOptions;
}

/** 플레이어 pick 으로 한 판 */
export function playWith(st: StageDef, level: number, party: HeroId[], pick: Pilot): RunResult {
  const levels = Object.fromEntries(party.map((id) => [id, level])) as Partial<Record<HeroId, number>>;
  const s = createRun(buildConfigFrom(st, { party, levels, upgrades: {} }));
  while (s.phase === 'aim') playShot(s, pick(s));
  return resultOf(s);
}

/** 자동 조종으로 한 판 */
export const autoPlay = (st: StageDef, o: PlayOpts): RunResult => playWith(st, o.level, o.party, (s) => choose(s, o.pilot));

/** 보정 기준 통과: 깼고 · 목표 턴 안 · 쓰러진 대원 1명 이하 */
export const passes = (r: RunResult, boss: boolean) => r.cleared && r.turns <= (boss ? TURN_GOAL.boss : TURN_GOAL.normal) && r.fallen <= 1;

/** 지역 기준(예상 레벨 · 파티)으로 한 판: 보통 사람 · 자동 조종 · 초보(씨앗) · 레벨 1 보통 사람 */
export function playAt(st: StageDef, who: 'decent' | 'auto' | 'one' | { novice: number }): RunResult {
  const party = partyFor(st.region);
  const lv = expectLevel(st.region);
  if (who === 'decent') return playWith(st, lv, party, decent);
  if (who === 'auto') return playWith(st, lv, party, (s) => choose(s, CALIB_PILOT));
  if (who === 'one') return playWith(st, 1, party, decent);
  return playWith(st, lv, party, novice(who.novice));
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/** 별 기준 턴: 보통 사람 턴 − PAR_UNDER, 자동 조종 턴 + PAR_OVER_AUTO 보다는 길게, 12~30 */
export const parOf = (decentTurns: number, autoTurns: number) => Math.min(30, Math.max(12, autoTurns + PAR_OVER_AUTO, decentTurns - PAR_UNDER));

/** 공격 배율 atk 에서 passes 를 만족하는 가장 큰 요괴 체력 배율 (곱셈 단계로 올리고 내린 뒤 이분 탐색). 못 찾으면 0 */
function searchHp(start: number, atk: number | undefined, test: (hp: number, atk: number | undefined) => boolean): number {
  let lo = 0;
  let hi = 0;
  let h = round2(Math.max(HP_FLOOR, start));
  if (test(h, atk)) {
    lo = h;
    for (let i = 0; i < 8; i++) {
      h = round2(h * 1.25);
      if (!test(h, atk)) {
        hi = h;
        break;
      }
      lo = h;
    }
    if (!hi) hi = round2(lo * 1.25);
  } else {
    hi = h;
    for (let i = 0; i < 10; i++) {
      h = round2(h / 1.25);
      if (h < HP_FLOOR) break;
      if (test(h, atk)) {
        lo = h;
        break;
      }
      hi = h;
    }
    if (!lo) return 0;
  }
  for (let i = 0; i < 4 && hi - lo > 0.02; i++) {
    const mid = round2(Math.sqrt(lo * hi));
    if (mid <= lo || mid >= hi) break;
    if (test(mid, atk)) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** 초보 씨앗 셋 중 깨는 수 (40턴 상한 안) */
export const noviceWins = (st: StageDef) => NOVICE_SEEDS.filter((n) => playAt(st, { novice: n }).cleared).length;

/**
 * 한 스테이지 보정:
 *  1) 보통 사람이 예상 레벨에서 passes 를 만족하는 가장 큰 요괴 체력 배율을 찾는다
 *  2) 초보 씨앗 셋 중 NOVICE_MIN_WINS 이상이 깨지 못하면 체력을 NOVICE_HP_STEP 씩 (1)의 NOVICE_HP_KEEP 배까지 덜어 본다
 *  3) 그래도 안 되면 ATK_FROM 지역부터는 요괴 공격을 ATK_STEP 씩 (ATK_MIN 배까지) 덜어 내고 1)부터 다시
 *     (1)을 어떤 체력(HP_FLOOR 이상)으로도 못 맞춰도 공격을 덜어 낸다)
 * 별 기준 턴 = parOf(보통 사람 턴, 자동 조종 턴)
 */
export function calibrate(l: Layout, start: Calib, log: (m: string) => void = () => {}): Calib & { turnsDecent: number; turnsAuto: number; evals: number } {
  const boss = l.no === 5;
  let evals = 0;
  const test = (hp: number, atk: number | undefined) => {
    evals++;
    const r = playAt(stageFrom(l, { hp, par: 99, atk }), 'decent');
    log(`  ${l.id} hp ${hp}${atk !== undefined ? ` atk ${atk}` : ''} → ${r.cleared ? '클리어' : '실패'} ${r.turns}턴 쓰러짐 ${r.fallen}`);
    return passes(r, boss);
  };
  const base = atkMulOf(l.region);
  const atks: (number | undefined)[] = [undefined];
  if (l.region >= ATK_FROM) for (let a = round2(base * ATK_STEP); a >= round2(base * ATK_MIN) - 1e-9; a = round2(a * ATK_STEP)) atks.push(a);
  let pick: { hp: number; atk: number | undefined } | null = null;
  for (const atk of atks) {
    const hp = searchHp(start.hp, atk, test);
    if (!hp) continue;
    let h = hp;
    let ok = false;
    for (;;) {
      evals += NOVICE_SEEDS.length;
      // 체력을 덜어도 보통 사람 기준은 그대로 지켜야 한다 (판 안 흐름이 바뀌어 오히려 길어지기도 한다)
      if (noviceWins(stageFrom(l, { hp: h, par: 99, atk })) >= NOVICE_MIN_WINS && (h === hp || test(h, atk))) {
        ok = true;
        break;
      }
      const next = round2(h / NOVICE_HP_STEP);
      if (next < Math.max(HP_FLOOR, hp * NOVICE_HP_KEEP)) break;
      h = next;
    }
    pick = { hp: ok ? h : hp, atk };
    if (ok) break;
  }
  const hp = pick?.hp ?? HP_FLOOR;
  const atk = pick ? pick.atk : atks[atks.length - 1];
  const st = stageFrom(l, { hp, par: 99, atk });
  const rd = playAt(st, 'decent');
  const ra = playAt(st, 'auto');
  evals += 2;
  const par = parOf(rd.cleared ? rd.turns : 40, ra.cleared ? ra.turns : 40);
  return { hp, par, ...(atk !== undefined ? { atk } : {}), turnsDecent: rd.turns, turnsAuto: ra.turns, evals };
}

/** 지금 데이터의 스테이지 하나를 자동 조종 · 보통 사람 · 초보 셋 · 레벨 1 보통 사람으로 */
export function report(id: string) {
  const st = stageOf(id)!;
  return {
    id,
    par: st.par,
    auto: playAt(st, 'auto'),
    decent: playAt(st, 'decent'),
    novice: NOVICE_SEEDS.map((n) => playAt(st, { novice: n })),
    one: playAt(st, 'one'),
  };
}
