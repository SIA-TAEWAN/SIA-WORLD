/**
 * 하루 미션 공용 틀 — 시아팡팡 · 시아스와이프 · 시아상자 · 시아트래픽 (게임마다 표는 _shared/<게임>/missions.ts).
 * 시아블록 · 시아과일 하루 미션과 같은 규칙이고 그 둘은 자기 파일을 그대로 쓴다 (_shared/block/missions.ts · _shared/fruit/missions.ts).
 *
 * 매일(한국 날짜) 쉬움 · 보통 · 어려움에서 하나씩, '<게임>-mission:<날짜>:<단계>' 의 FNV-1a 로 고른다 → 모든 기기 · 서버가 같은 3개.
 * SQL(20261207085547_puzzle_missions_cleanup.sql 의 _mission_const · _missions_of · _mission_add)에 같은 표 · 같은 고르기 · 같은 셈이 있다 —
 * 바꾸면 둘 다 (게임마다 tests/missions.test.ts · scripts/pg-missions.ts 가 확인).
 * 진행도는 서버가 다시 돌려 확인한 판의 통계만 그날 줄(game_missions)에 더한다. 미션 하나 10, 3개 다 깨면 20 더 (하루 최대 50).
 * 서버가 판을 다시 돌리지 않는 게임(서바이벌 · 디펜스)은 절반(5 · 10, 표의 pay = SQL _mission_pay), 모든 게임을 합쳐 하루 MISSION_DAY_CAP 까지
 *   (20261217031117_coin_economy_limits.sql — 넘으면 미션은 깬 것으로 남고 코인만 안 준다, 돌려주는 값에 capped).
 * Deno 규칙: 상대 경로 + .ts 확장자.
 */

/** 미션 하나 깨면 · 3개 다 깨면 더 (해피코인) */
export const MISSION_REWARD = 10;
export const MISSION_BONUS = 20;
/** 모든 게임의 미션 보상을 합친 하루 상한 (SQL _mission_day_cap 과 같다) */
export const MISSION_DAY_CAP = 150;
/** 판 하나 통계 값 상한 (SQL _mission_add 와 같다) */
export const STAT_CAP = 1_000_000_000;

/** 0 쉬움 · 1 보통 · 2 어려움 */
export type Tier = 0 | 1 | 2;
export const TIER_NAMES = ['쉬움', '보통', '어려움'] as const;

export interface Mission<K extends string = string> { id: string; tier: Tier; stat: K; need: number }

/** 게임 하나의 미션 표 */
export interface MissionTable<K extends string = string> {
  /** 게임 id (game_missions.game, 고르기 글자의 앞) */
  game: string;
  /** 판 통계 키. 하루 합계로 더하는 것 + 하루 중 가장 큰 값을 남기는 것(max) */
  stats: readonly K[];
  max: readonly K[];
  pool: readonly Mission<K>[];
  /** 화면 글 */
  text: (m: Pick<Mission<K>, 'stat' | 'need'>) => string;
  /** 미션 하나 · 3개 다 깼을 때 보상 (기본 MISSION_REWARD · MISSION_BONUS, SQL _mission_pay 와 같다) */
  reward: number;
  bonus: number;
}

export type Stats<K extends string = string> = Record<K, number>;

/** 표를 만든다: [id, 단계, 통계, 목표] 줄 */
export function makeTable<K extends string>(game: string, stats: readonly K[], max: readonly K[],
  rows: readonly (readonly [string, Tier, K, number])[], text: MissionTable<K>['text'], pay: { reward?: number; bonus?: number } = {}): MissionTable<K> {
  return { game, stats, max, pool: rows.map(([id, tier, stat, need]) => ({ id, tier, stat, need })), text,
    reward: pay.reward ?? MISSION_REWARD, bonus: pay.bonus ?? MISSION_BONUS };
}

/** FNV-1a 32비트 (ASCII 글자) — SQL _block_fnv 와 같다 */
export function fnv(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i) & 0xff; h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}

/** 그날('YYYY-MM-DD')의 미션 3개 (쉬움 · 보통 · 어려움) */
export function missionsOf<K extends string>(t: MissionTable<K>, day: string): Mission<K>[] {
  return ([0, 1, 2] as Tier[]).map(tier => {
    const list = t.pool.filter(m => m.tier === tier);
    return list[fnv(`${t.game}-mission:${day}:${tier}`) % list.length];
  });
}

export const emptyStats = <K extends string>(t: MissionTable<K>): Stats<K> => Object.fromEntries(t.stats.map(k => [k, 0])) as Stats<K>;

/** 판 하나 값: 숫자가 아니면 0, 음수 0, 소수 버림, 상한 */
export const clampStat = (v: unknown): number => Math.min(STAT_CAP, Math.max(0, Math.floor(Number(v) || 0)));

/** 그날 통계 + 판 통계 (SQL _mission_add 와 같은 셈) */
export function mergeStats<K extends string>(t: MissionTable<K>, day: Partial<Record<K, number>>, run: Partial<Record<K, number>>): Stats<K> {
  const out = emptyStats(t);
  for (const k of t.stats) {
    const a = Math.max(0, Math.floor(Number(day[k]) || 0)), b = clampStat(run[k]);
    out[k] = t.max.includes(k) ? Math.max(a, b) : a + b;
  }
  return out;
}

/** SQL _mission_const('<게임>') 과 같아야 하는 값 */
export const missionConst = <K extends string>(t: MissionTable<K>) => ({
  reward: MISSION_REWARD,
  bonus: MISSION_BONUS,
  stats: [...t.stats],
  max: [...t.max],
  pool: t.pool.map(m => [m.id, m.tier, m.stat, m.need]),
});

// ---------- 화면에 보낼 모양 (SQL _mission_view 와 같다) ----------

export interface MissionRow { id: string; tier: Tier; stat: string; need: number; have: number; done: boolean }
export interface MissionView {
  day: string;
  list: MissionRow[];
  bonus: boolean;
  /** 오늘 받은 미션 코인 */
  coins: number;
  /** 이번 판으로 받은 코인 */
  gained: number;
  /** 이번 판으로 깬 미션 id */
  newly: string[];
  /** 오늘 미션 코인 상한(MISSION_DAY_CAP)에 걸려 이번 보상을 다 받지 못했다 */
  capped?: boolean;
  /** 새 계정 보상 잠금 동안이라 이 게임의 미션 코인이 0 이다 (서버가 판을 다시 돌리지 않는 게임만, SQL _mission_add · mission_today) */
  locked?: boolean;
}

export function missionView<K extends string>(t: MissionTable<K>, day: string, stats: Partial<Record<K, number>>, done: readonly string[],
  bonus: boolean, coins: number, gained: number, newly: string[]): MissionView {
  return {
    day, bonus, coins, gained, newly,
    list: missionsOf(t, day).map(m => ({ ...m, have: Math.max(0, Math.floor(Number(stats[m.stat]) || 0)), done: done.includes(m.id) })),
  };
}

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** 서버 값 → MissionView (모양이 틀리면 null). 모르는 미션(새 버전 서버)은 서버가 준 통계 · 목표 그대로 */
export function normalizeMissions<K extends string>(t: MissionTable<K>, d: unknown): MissionView | null {
  if (!d || typeof d !== 'object') return null;
  const o = d as Record<string, unknown>;
  if (typeof o.day !== 'string' || !Array.isArray(o.list)) return null;
  const list: MissionRow[] = [];
  for (const x of o.list as Record<string, unknown>[]) {
    if (!x || typeof x.id !== 'string') continue;
    const known = t.pool.find(m => m.id === x.id);
    const stat = typeof x.stat === 'string' ? x.stat : known?.stat;
    if (!stat) continue;
    const tier = num(x.tier, known?.tier ?? 0);
    list.push({ id: x.id, tier: (tier === 1 || tier === 2 ? tier : 0) as Tier, stat, need: Math.max(1, num(x.need, known?.need ?? 1)), have: Math.max(0, num(x.have)), done: x.done === true });
  }
  return {
    day: o.day, list, bonus: o.bonus === true, coins: num(o.coins), gained: num(o.gained),
    newly: Array.isArray(o.newly) ? o.newly.filter((v): v is string => typeof v === 'string') : [],
    ...(o.capped === true ? { capped: true } : {}),
    ...(o.locked === true ? { locked: true } : {}),
  };
}

/** 미션 글 (모르는 통계면 목표 숫자만) */
export function rowText<K extends string>(t: MissionTable<K>, m: Pick<MissionRow, 'stat' | 'need'>): string {
  return (t.stats as readonly string[]).includes(m.stat) ? t.text({ stat: m.stat as K, need: m.need }) : `목표 ${m.need.toLocaleString('ko-KR')}`;
}

// ---------- 테스트 모드(?local=1) 기기 저장 ----------

export interface LocalMissions { day: string; stats: Record<string, number>; done: string[]; bonus: boolean; coins: number }

/** 저장된 오늘 줄 (날이 바뀌었으면 빈 줄) */
export function localDay(saved: LocalMissions | null | undefined, day: string): LocalMissions {
  return saved && saved.day === day && typeof saved.stats === 'object' && Array.isArray(saved.done)
    ? saved : { day, stats: {}, done: [], bonus: false, coins: 0 };
}

/** 확인된 판 하나를 그날 줄에 더한다 (서버 _mission_add 와 같은 셈). m 을 고치고, 받은 코인과 화면 모양을 돌려준다 */
export function addRun<K extends string>(t: MissionTable<K>, m: LocalMissions, run: Partial<Record<K, number>>): { gain: number; view: MissionView } {
  const stats = mergeStats(t, m.stats as Partial<Record<K, number>>, run);
  const newly: string[] = [];
  let gain = 0;
  for (const x of missionsOf(t, m.day)) if (!m.done.includes(x.id) && stats[x.stat] >= x.need) { m.done.push(x.id); newly.push(x.id); gain += t.reward; }
  if (m.done.length >= 3 && !m.bonus) { m.bonus = true; gain += t.bonus; }
  m.stats = stats; m.coins += gain;
  return { gain, view: missionView(t, m.day, stats, m.done, m.bonus, m.coins, gain, newly) };
}

/** 한국 날짜 'YYYY-MM-DD' (SQL _daily_day() 와 같은 하루) */
export const kstDay = (ms: number): string => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);

/**
 * 판 중 알림: 판을 시작할 때의 오늘 진행(base) + 이 판의 통계(지금까지)로 목표에 닿은 미션을 한 번씩 알린다.
 * 'runs' 처럼 판이 끝나야 늘어나는 값은 판 통계에 넣지 않으면 결과 창에서만 보인다.
 */
export function createMissionWatch<K extends string>(t: MissionTable<K>, base: MissionView | null, onDone: (m: MissionRow) => void) {
  const told = new Set(base?.list.filter(m => m.done).map(m => m.id) ?? []);
  return {
    /** 앞 판의 서버 결과가 늦게 왔을 때: 그 진행을 기준으로 (같은 날일 때만) */
    rebase(v: MissionView) {
      if (!base || v.day !== base.day) return;
      base = v;
      for (const m of v.list) if (m.done) told.add(m.id);
    },
    /** 이 판의 지금까지 통계 */
    update(run: Partial<Record<K, number>>) {
      if (!base) return;
      for (const m of base.list) {
        if (told.has(m.id) || !(t.stats as readonly string[]).includes(m.stat)) continue;
        const r = clampStat(run[m.stat as K]);
        const have = (t.max as readonly string[]).includes(m.stat) ? Math.max(m.have, r) : m.have + r;
        if (have >= m.need) { told.add(m.id); onDone(m); }
      }
    },
  };
}
