/**
 * 엘리멘탈 소환사 이벤트의 모든 숫자와 기간 (games/hsummon/CLAUDE.md '이벤트'). 화면 · 테스트 모드 · 서버(hsummon-action)가 같은 파일을 쓴다.
 *
 *   1 주말 2배 · 2 오픈 기념 7일 출석 · 3 누적 뽑기 보상 · 4 탑 주간 순위 보상 (SQL 이 정산) · 5 쿠폰 (SQL 이 확인) · 6 복귀 보상
 *   7 픽업 (주간 로테이션 · 운영자가 여는 기간 한정 픽업)
 *
 * 시작 · 끝 시각은 서버 설정(app_settings 'hsummon_events', 관리자 RPC admin_hsummon_set_event · admin_hsummon_set_pickup)이 이 파일의 기본값을 덮어쓴다.
 * 서버가 동작마다 그 설정을 상태(state.evc)에 적어 주므로 화면은 상태만 보면 된다. 보상은 모두 서버 시각 · 서버 상태로만 준다.
 */
import { BOSSES, DAY_MS, dayOf, dowOf, pickupOf, weekOf } from './data.ts';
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
  /**
   * 7. 픽업 (캐릭터 뽑기의 전설 칸): 전설이 나왔을 때 픽업 보스일 몫 [분자, 분모].
   *    rot = 주간 로테이션 (data.ts pickupOf, 늘 돈다) · op = 운영자가 여는 기간 한정 픽업 (EvCfg.pick, 그 기간에는 로테이션 대신).
   *    등급 확률(K.rateBoss · rateKnight) · 천장 · 선택권은 그대로이고 전설 칸 안에서 나누는 몫만 다르다: 나머지 몫은 다른 보스들이 똑같이 나눈다.
   *    분모는 2의 거듭제곱으로 둔다 — 32비트 난수를 나눈 나머지에 치우침이 없어 화면에 적힌 숫자와 정확히 같다.
   *    maxDays = 운영자 픽업의 최대 기간. SQL admin_hsummon_set_pickup · 운영자 화면 HS_ADMIN.pickMaxDays 와 같아야 한다 (scripts/pg-hsummon.ts · tests/pickup.test.ts 가 견준다).
   *    days = 기간의 기본값 (운영자 화면의 끝 칸 · 테스트 모드 &evpick).
   */
  pick: { rot: [1, 2], op: [3, 4], maxDays: 60, days: 7 },
} as const;

/** 운영자 픽업: 캐릭터 · 시작 · 끝 (ms). c 가 '' 이면 꺼짐 (주간 로테이션만) */
export interface PickCfg { c: string; from: number; to: number }
/** 서버 설정으로 바뀌는 것: 오픈 출석 시작(ms) · 누적 뽑기 [시작, 끝](ms) · 운영자 픽업. 0 = 꺼짐 */
export interface EvCfg { open: number; pulls: [number, number]; pick: PickCfg }
export const pickOff = (): PickCfg => ({ c: '', from: 0, to: 0 });
export const evDefault = (): EvCfg => ({ open: EV.open.start, pulls: [EV.pulls.start, EV.pulls.end], pick: pickOff() });
/**
 * 픽업으로 올릴 수 있는 캐릭터 = 전설 보스 모두 (BOSSES). 픽업 몫은 뽑기의 전설 칸(K.rateBoss) 안에만 있다:
 * 기사(영웅 칸 17% 를 똑같이 나눠 10종일 때 하나에 1.7%, 10번째 확정 · 영웅 선택권으로도 얻는다)와 몬스터(일반 칸)에는 올릴 몫이 없다.
 * 보스가 늘면 여기는 그대로 따라가지만, 운영자 화면이 옮겨 적은 명단(shared/hsummon-admin.js HS_PICKUP)은 손으로 같이 늘린다
 * (tests/pickup.test.ts · scripts/pg-hsummon.ts 가 둘이 다르면 실패한다).
 */
export const PICKABLE: readonly string[] = BOSSES;
export const pickable = (id: unknown): id is string => typeof id === 'string' && PICKABLE.includes(id);
const ms = (v: unknown): number => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : 0);
/** 운영자 픽업 읽기: 올릴 수 없는 캐릭터 (모르는 글자 · 기사 · 몬스터) 나 이상한 기간이면 꺼짐. SQL 은 글자 꼴만 보므로 명단은 여기서 확인한다 */
function cleanPick(raw: unknown): PickCfg {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return pickOff();
  const p = raw as Record<string, unknown>;
  const a = ms(p.from), b = ms(p.to);
  return pickable(p.c) && a > 0 && b > a ? { c: p.c, from: a, to: b } : pickOff();
}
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
  return { open, pulls, pick: 'pick' in r ? cleanPick(r.pick) : d.pick };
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

/**
 * 지금의 픽업 보스 — 뽑기(rules.ts rollChar)와 화면(배너 · 확률 창)이 같이 쓰는 한 벌:
 * c 누구 · op 운영자 픽업인가 · 전설 칸에서의 몫 num / den · until 이 픽업이 바뀌는 시각(ms)
 */
export interface Featured { c: string; op: boolean; num: number; den: number; until: number }
/** 운영자 픽업이 켜져 있나: 올릴 수 있는 캐릭터이고 시작 ≤ 지금 < 끝 */
export const pickOn = (c: EvCfg, now: number): boolean => pickable(c.pick.c) && now >= c.pick.from && now < c.pick.to;
/** 운영자 픽업 기간이면 그 캐릭터 (몫 EV.pick.op), 아니면 그 주의 로테이션 (몫 EV.pick.rot) — 기간 밖에서는 예전과 똑같다 */
export function featured(c: EvCfg, now: number): Featured {
  if (pickOn(c, now)) return { c: c.pick.c, op: true, num: EV.pick.op[0], den: EV.pick.op[1], until: c.pick.to };
  // 로테이션은 이번 주가 끝날 때, 또는 그 전에 예약된 운영자 픽업이 시작할 때까지
  const end = weekEnd(now), soon = pickable(c.pick.c) && c.pick.from > now && c.pick.to > c.pick.from ? c.pick.from : end;
  return { c: pickupOf(weekOf(dayOf(now))), op: false, num: EV.pick.rot[0], den: EV.pick.rot[1], until: Math.min(end, soon) };
}
/**
 * 픽업의 표시 (누구 · 운영자 픽업인가 · 몫). 화면이 보여 준 픽업을 뽑기와 함께 보내고, 서버의 것과 다르면 뽑지 않는다 ('pickup changed')
 * — 화면에 적힌 확률과 다른 확률로 뽑히는 일이 없게.
 */
export const pickKey = (f: Featured): string => `${f.op ? 'op' : 'wk'}:${f.c}:${f.num}/${f.den}`;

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
