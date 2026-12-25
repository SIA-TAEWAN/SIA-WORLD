/**
 * 엘리멘탈 소환사 이벤트의 모든 숫자와 기간 (games/hsummon/CLAUDE.md '이벤트'). 화면 · 테스트 모드 · 서버(hsummon-action)가 같은 파일을 쓴다.
 *
 *   1 주말 2배 · 2 오픈 기념 7일 출석 · 3 누적 뽑기 보상 · 4 탑 주간 순위 보상 (SQL 이 정산) · 5 쿠폰 (SQL 이 확인) · 6 복귀 보상
 *
 * 시작 · 끝 시각은 서버 설정(app_settings 'hsummon_events', 관리자 RPC admin_hsummon_set_event)이 이 파일의 기본값을 덮어쓴다.
 * 서버가 동작마다 그 설정을 상태(state.evc)에 적어 주므로 화면은 상태만 보면 된다. 보상은 모두 서버 시각 · 서버 상태로만 준다.
 */
import { DAY_MS, dayOf, dowOf } from './data.ts';
import type { Reward } from './rules.ts';

/** ───── 이벤트 숫자 (여기 한곳) ───── */
export const EV = {
  /** 1. 주말 2배: 토 · 일(게임의 하루 = 새벽 5시 KST)에 일일 던전 보상 배율. 그날은 골드 · 경험치 던전도 열린다 */
  weekend: { mul: 2 },
  /**
   * 2. 오픈 기념 7일 출석: start(ms, 0 = 꺼짐)부터 days 일(게임의 하루) 동안 하루 한 번, 받은 횟수대로 rewards 를 준다.
   *    기본값은 꺼짐 — 게임을 여는 날 관리자 RPC 로 켠다 (배포 없이). 마지막 날은 전설 보스 선택권.
   */
  open: {
    start: 0, days: 14,
    rewards: [{ dia: 30 }, { gold: 10000 }, { tc: 2 }, { exp: 300 }, { dia: 50 }, { tc: 3 }, { pick: 1 }] as Reward[],
  },
  /** 3. 누적 뽑기: start ~ end(ms) 사이에 다이아 · 뽑기권으로 뽑은 횟수(캐릭터 + 장비). 끝난 뒤 graceDays 일까지는 받기만 된다 */
  pulls: {
    start: 0, end: 0, graceDays: 3,
    steps: [{ need: 30, r: { tc: 3 } }, { need: 60, r: { tc: 5 } }, { need: 100, r: { hsel: 1, stone: 10 } }] as { need: number; r: Reward }[],
  },
  /** 4. 탑 주간 순위 (다이아): [그 등수까지, 다이아]. SQL _hsummon_week_prize 와 같아야 한다 (scripts/pg-hsummon.ts 가 견준다) */
  tower: { prizes: [[1, 100], [2, 70], [3, 50], [10, 20]] as [number, number][] },
  /** 5. 쿠폰 · 서버 우편 한 통의 상한. SQL _hsummon_reward_cap 과 같아야 한다 (scripts/pg-hsummon.ts 가 견준다) */
  coupon: { cap: { dia: 1000, gold: 1_000_000, exp: 5000, stone: 100, tc: 30, tg: 30, hsel: 1, pick: 1 }, minLen: 4, maxLen: 24 },
  /** 6. 복귀: days 일(게임의 하루) 넘게 쉬다 돌아오면 우편 한 통. 한 번 받으면 coolDays 일 동안은 다시 없다 */
  back: { days: 7, coolDays: 30, r: { dia: 100, tc: 5, gold: 30000 } as Reward },
} as const;

/** 서버 설정으로 바뀌는 것: 오픈 출석 시작(ms) · 누적 뽑기 [시작, 끝](ms). 0 = 꺼짐 */
export interface EvCfg { open: number; pulls: [number, number] }
export const evDefault = (): EvCfg => ({ open: EV.open.start, pulls: [EV.pulls.start, EV.pulls.end] });
const ms = (v: unknown): number => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : 0);
/** 설정 읽기 (서버 app_settings · 저장된 상태): 없는 칸은 기본값, 이상한 값은 꺼짐 */
export function cleanCfg(raw: unknown): EvCfg {
  const d = evDefault();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Record<string, unknown>;
  const open = 'open' in r ? ms(r.open) : d.open;
  let pulls = d.pulls;
  if ('pulls' in r) {
    const a = Array.isArray(r.pulls) ? ms(r.pulls[0]) : 0, b = Array.isArray(r.pulls) ? ms(r.pulls[1]) : 0;
    pulls = a > 0 && b > a ? [a, b] : [0, 0];
  }
  return { open, pulls };
}

/** 게임의 하루 d 가 시작하는 시각(ms): 새벽 5시 KST */
export const dayStart = (day: number): number => day * DAY_MS - 4 * 3_600_000;
export const isWeekend = (day: number): boolean => dowOf(day) === 0 || dowOf(day) === 6;
/** 던전 보상 배율 (주말 2배) */
export const dgMul = (day: number): number => (isWeekend(day) ? EV.weekend.mul : 1);
/** 다음 주말이 시작하는 시각 (지금이 주말이면 이번 주말이 끝나는 시각) */
export function weekendEdge(now: number): number {
  let d = dayOf(now);
  const on = isWeekend(d);
  while (isWeekend(d) === on) d++;
  return dayStart(d);
}
/** 이번 주(월요일 새벽 5시에 바뀜)가 끝나는 시각 */
export function weekEnd(now: number): number {
  let d = dayOf(now) + 1;
  while (dowOf(d) !== 1) d++;
  return dayStart(d);
}

/** 오픈 출석: 켜져 있나 · 끝나는 시각 */
export const openEnd = (c: EvCfg): number => (c.open > 0 ? dayStart(dayOf(c.open) + EV.open.days) : 0);
export const openOn = (c: EvCfg, now: number): boolean => c.open > 0 && now >= c.open && now < openEnd(c);
/** 누적 뽑기: 세는 동안 · 받을 수 있는 동안 (끝난 뒤 며칠 더) */
export const pullsOn = (c: EvCfg, now: number): boolean => c.pulls[0] > 0 && now >= c.pulls[0] && now < c.pulls[1];
export const pullsClaimEnd = (c: EvCfg): number => (c.pulls[0] > 0 ? c.pulls[1] + EV.pulls.graceDays * DAY_MS : 0);
export const pullsClaimOn = (c: EvCfg, now: number): boolean => c.pulls[0] > 0 && now >= c.pulls[0] && now < pullsClaimEnd(c);
/** 탑 주간 순위의 다이아 */
export const towerPrize = (place: number): number => (place >= 1 ? EV.tower.prizes.find(([upTo]) => place <= upTo)?.[1] ?? 0 : 0);

/** 서버 우편 · 쿠폰의 보상을 읽는다: 아는 칸만, 양의 정수만, 상한까지 */
export function cleanReward(raw: unknown): Reward {
  const out: Reward = {};
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Record<string, unknown>;
  for (const k of Object.keys(EV.coupon.cap) as (keyof typeof EV.coupon.cap)[]) {
    const v = typeof r[k] === 'number' && Number.isFinite(r[k]) ? Math.floor(r[k] as number) : 0;
    if (v > 0) out[k] = Math.min(v, EV.coupon.cap[k]);
  }
  return out;
}
/** 쿠폰 글자: 대문자 · 숫자 · '-' 4 ~ 24자. 맞지 않으면 '' */
export function couponCode(raw: unknown): string {
  const c = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  return c.length >= EV.coupon.minLen && c.length <= EV.coupon.maxLen && /^[A-Z0-9-]+$/.test(c) ? c : '';
}
