/**
 * 엘리멘탈 소환사 아레나 (games/hsummon/PRD.md '아레나'): 다른 사람이 저장해 둔 방어 팀과 싸우는 비동기 PvP. 숫자는 모두 AR 한곳에.
 *
 *   들어가기 arFind → 상대 셋 (조금 낮은 · 비슷한 · 조금 높은 점수; 사람이 모자란 자리는 연습 상대(AI) 가 채운다)
 *   start ['arena', 번호] 가 씨앗 · 내 팀 · 상대 팀을 저장하고 입장권을 쓴다 → 기기가 싸워 입력 기록을 보낸다 →
 *   finish 가 처음부터 다시 돌려 승패 · 점수 · 보상을 정한다 (상대 팀은 여느 전투의 적처럼 ai 가 움직인다. 30턴을 넘기면 방어 쪽 승리).
 *
 * 점수는 서버의 표(hsummon_arena.rating)가 주인이다: 서버가 동작마다 지금 점수 · 방어 기록을 ctx.ar 로 주고, 규칙은 '몇 점 오르내리는지'(ArOp)만
 * 돌려준다 — 저장할 때 SQL(hsummon_commit_ar)이 그만큼만 더한다. 그래서 기기가 본 상태(JSON)를 어떻게 바꿔 보내도 점수는 바뀌지 않는다.
 * 테스트 모드(?local=1)는 ctx.ar 가 없다: 점수 · 주간 정산을 상태 안에서 같은 숫자로 처리하고, 상대는 모두 연습 상대다.
 *
 * 이 파일은 rules.ts 의 형(type)만 가져온다. rules.ts 가 이 파일의 함수를 부르고, 필요한 도우미는 H 로 넘겨준다 (서로 물고 물리지 않게).
 */
import { BOSSES, CHAR, GEAR, HS_RULES, K, KNIGHTS, MOBS, cutText, dayOf, frontRank, powerOf, seasonOf, weekOf, type Fight, type Spec } from './data.ts';
import { replay } from './battle.ts';
import { Rng } from './rng.ts';
import type { Char, HsState, Reward, Run } from './rules.ts';

/** ───── 아레나 숫자 (여기 한곳) ───── */
export const AR = {
  /** 열리는 때: 이 스테이지 수를 깬 뒤 (2-10 = 끝없는 탑과 같다) */
  open: 20,
  /** 하루 무료 입장 · 다이아로 더 사는 횟수 · 한 번 값 · 하루 무료 새로 고침 */
  free: 5, buyMax: 5, buyDia: 20, refresh: 5,
  /** 시작 점수 · 점수 범위. SQL hsummon_arena.rating 의 기본값 · check 와 같다 */
  start: 1000, min: 0, max: 9999,
  /**
   * 양쪽 공격 배율(%). 키운 팀끼리는 체력에 견줘 공격이 약해 그대로 두면 판이 길어지고 30턴을 넘겨 방어 쪽이 이기는 판이 많다
   * (scripts/arena-sim.ts: 배율 없이 평균 17 ~ 24턴 · 시간 초과 10 ~ 55%). 250% 에서 평균 7 ~ 12턴 · 시간 초과 5% 아래 — 한 턴에 끝나지도 않는다
   */
  atk: 250,
  /** 티어: 그 점수부터. SQL _hsummon_arena_tier 와 같다 (scripts/pg-hsummon.ts 가 견준다) */
  tiers: [{ n: '브론즈', min: 0 }, { n: '실버', min: 1100 }, { n: '골드', min: 1300 }, { n: '플래티넘', min: 1500 }, { n: '다이아', min: 1700 }, { n: '마스터', min: 1900 }],
  /** 점수 차(상대 − 나)가 [0] 이상이면: 이기면 +[1], 지면 −[2] */
  delta: [[150, 28, 8], [50, 24, 10], [-49, 20, 12], [-149, 16, 14], [-100000, 12, 16]] as [number, number, number][],
  /** 방어 팀이 그 점수대의 보통 팀(연습 상대)의 weakPct% 보다 약하면 '약한 방어': 이겨도 +weakGain 뿐 (일부러 약하게 둔 계정을 털어 올라가지 못하게) */
  weakPct: 60, weakGain: 5,
  /** 방어에 지면 공격자가 얻은 점수의 1/defDiv 만큼 잃는다 (방어에 이겨도 오르지는 않는다). 하루에 방어로 잃는 점수의 상한 — SQL 이 지킨다 */
  defDiv: 4, defDayCap: 15,
  /** 상대 고르기: 내 점수 ±near 가 '비슷한', near ~ far 가 '낮은 · 높은'. 연습 상대는 내 점수 + bot[자리] (±botJit) */
  near: 30, far: 150, bot: [-50, 0, 50], botJit: 10, botMin: 700,
  /** 한 판 보상: 아레나 코인 (이기면 winAc + 티어마다 tierAc · 지면 loseAc · 그날 첫 승리 +firstAc) · 골드 */
  winAc: 10, tierAc: 1, loseAc: 3, firstAc: 10, winGold: 3000, loseGold: 1000,
  /** 그 티어에 처음 오르면 받는 다이아 (계정에 한 번씩) */
  tierDia: [0, 30, 50, 80, 120, 200],
  /** 주간 승리 미션: need 번 이기면 */
  week: [{ need: 5, ac: 30, r: {} }, { need: 10, ac: 0, r: { dia: 30 } }, { need: 20, ac: 0, r: { tc: 1 } }] as { need: number; ac: number; r: Reward }[],
  /** 주간 정산: 그 주에 minFights 번 이상 싸운 사람에게 티어 보상 (weekR[티어]) + 순위 보상 (1 · 2 · 3등 rankDia, 4 ~ 10등 rank10). SQL _hsummon_arena_week_reward 와 같다 */
  minFights: 5,
  weekR: [{ dia: 20 }, { dia: 40 }, { dia: 60, tc: 1 }, { dia: 80, tc: 2 }, { dia: 100, tc: 3 }, { dia: 150, tc: 5 }] as Reward[],
  rankDia: [200, 150, 100], rank10: 50,
  /** 정산 뒤 점수: soft 를 넘는 만큼은 절반이 된다. SQL _hsummon_arena_soft 와 같다 */
  soft: 1300,
  /** 방어 기록을 몇 줄까지 보여 주나 */
  log: 10,
} as const;

/** 아레나 상점: per w = 주마다 · s = 시즌(4주)마다 다시 찬다 */
export interface ShopItem { id: string; name: string; r: Reward; cost: number; max: number; per: 'w' | 's' }
export const AR_SHOP: ShopItem[] = [
  { id: 'tc', name: '캐릭터 뽑기권', r: { tc: 1 }, cost: 50, max: 3, per: 'w' },
  { id: 'tg', name: '장비 뽑기권', r: { tg: 1 }, cost: 40, max: 2, per: 'w' },
  { id: 'stone', name: '강화석 5개', r: { stone: 5 }, cost: 30, max: 4, per: 'w' },
  { id: 'exp', name: '경험치 물약 100', r: { exp: 100 }, cost: 12, max: 5, per: 'w' },
  { id: 'gold', name: '골드 10,000', r: { gold: 10000 }, cost: 12, max: 5, per: 'w' },
  { id: 'hsel', name: '영웅 선택권', r: { hsel: 1 }, cost: 500, max: 1, per: 's' },
  { id: 'pick', name: '전설 보스 선택권', r: { pick: 1 }, cost: 1000, max: 1, per: 's' },
];

/** 상대 한 명 (상태에 저장된다). id = 사람은 계정 번호, 연습 상대는 'bot:<씨앗>'. done 0 아직 · 1 이김 · 2 짐 */
export interface Opp { id: string; bot: number; n: string; r: number; pw: number; team: Spec[]; done: number }
/** 방어 기록 한 줄 (서버가 준다): win = 공격자가 이겼나 · d = 내 점수 변화 · v = 다시 볼 수 있으면 그 전투의 규칙 버전 */
export interface ArLog { i: number; n: string; r: number; win: boolean; d: number; at: number; v?: number }
/** 다시 보기: 전투의 입력만 (공격한 팀 my · 방어한 팀 foe · 씨앗 · 공격한 쪽의 명령). 지금 재생기로 다시 돌리므로 규칙 버전이 같아야 한다 */
export interface ArRec { rules: number; my: (Spec | null)[]; foe: Spec[]; seed: number; inputs: [number, number][] }
/** 화면에 넘기는 것: + 공격한 사람의 이름 · 공격자가 이겼나 · 내가 방어한 판인가 */
export interface ArReplay extends ArRec { n: string; win: boolean; mine: boolean }
export interface ArState {
  /** 아레나에 들어온 적이 있나 (그때부터 방어 팀이 다른 사람에게 보인다) */
  on: number;
  /** 점수 (서버에서는 표의 값을 동작마다 받아 적는다) · 가장 높았던 점수 · 보상을 받은 가장 높은 티어 */
  r: number; best: number; top: number;
  /** 아레나 코인 */
  ac: number;
  /** 오늘: 쓴 입장 · 산 입장 · 새로 고침 · 싸운 상대 · 첫 승리 */
  day: number; used: number; bought: number; rf: number; hit: string[]; fw: number;
  /** 이번 주: 승리 · 싸운 횟수 · 받은 주간 미션 · 주마다 차는 상점에서 산 수 */
  week: number; ww: number; wf: number; wg: number[]; bw: Record<string, number>;
  /** 시즌마다 차는 상점에서 산 수 */
  season: number; bs: Record<string, number>;
  /** 모두 합친 승 · 패 */
  w: number; l: number;
  /** 방어 팀 (캐릭터 번호; 비어 있으면 지금 팀) · 서버에 보이는 스냅숏과 전투력 */
  def: number[]; snap: Spec[]; pw: number;
  /** 지금 상대 셋 · 그 목록을 받은 날 */
  opp: Opp[]; od: number;
  /** 방어 기록 · 마지막으로 본 기록 번호 */
  log: ArLog[]; seen: number;
}
/** 서버가 동작마다 주는 것: 켜짐 · 내 점수(표에 줄이 없으면 null) · 방어 기록 · (arFind) 상대 후보 · (arRank) 순위 */
export interface ArCtx { on?: boolean; rating?: number | null; log?: unknown; pool?: unknown; rank?: unknown; replay?: unknown }
/** 저장할 때 SQL 이 할 일: 한 판의 결과 (def = 사람 상대의 계정 번호 · d = 내 점수 변화 · dd = 상대의 점수 변화) */
export interface ArOp { f: { def: string | null; win: boolean; d: number; dd: number } }
/** rules.ts 가 넘겨주는 도우미 */
export interface ArH {
  no: (m: string) => never; give: (s: HsState, r: Reward) => void; post: (s: HsState, t: string, r: Reward, now: number) => void;
  teamSpecs: (s: HsState) => (Spec | null)[]; specOf: (s: HsState, ch: Char) => Spec; charOf: (s: HsState, u: number) => Char | undefined;
}
export interface ArEnv { now: number; rnd: () => number; ar?: ArCtx }

export const AR_ACTIONS = ['arFind', 'arDef', 'arBuy', 'arShop', 'arWeek', 'arSeen', 'arRank', 'arReplay'] as const;
export const isArAction = (a: string): boolean => (AR_ACTIONS as readonly string[]).includes(a);

const n0 = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const int0 = (v: unknown, lo: number, hi: number): number => Math.min(hi, Math.max(lo, Math.floor(n0(v))));
const clampR = (r: number): number => Math.min(AR.max, Math.max(AR.min, Math.floor(r)));

export function newAr(now: number): ArState {
  const day = dayOf(now), week = weekOf(day);
  return {
    on: 0, r: AR.start, best: AR.start, top: 0, ac: 0,
    day, used: 0, bought: 0, rf: 0, hit: [], fw: 0,
    week, ww: 0, wf: 0, wg: [], bw: {},
    season: seasonOf(week), bs: {},
    w: 0, l: 0, def: [0, 0, 0, 0], snap: [], pw: 0, opp: [], od: 0, log: [], seen: 0,
  };
}
/** 전투에 쓸 수 있는 꼴로: 아는 캐릭터 · 범위 안의 수 · 아는 장비만 (적 전용 칸은 버린다) */
export function cleanSpec(raw: unknown): Spec | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const c = typeof r.c === 'string' ? r.c : '';
  if (!CHAR[c]) return null;
  const gear: [string, number][] = [];
  if (Array.isArray(r.gear)) for (const g of r.gear.slice(0, 3)) if (Array.isArray(g) && typeof g[0] === 'string' && GEAR[g[0]]) gear.push([g[0], int0(g[1], 0, K.maxPlus)]);
  return { c, st: int0(r.st, 1, CHAR[c].kind === 'mob' ? 3 : 4), lv: int0(r.lv, 1, K.lvCap[3]), tr: int0(r.tr, 0, K.maxTr), gear, dex: int0(r.dex, 0, 1000), ...(r.bd ? { bd: 1 } : {}) };
}
const cleanTeam = (raw: unknown): Spec[] => {
  const out: Spec[] = [];
  const seen = new Set<string>();
  if (Array.isArray(raw)) for (const x of raw.slice(0, K.team)) { const s = cleanSpec(x); if (s && !seen.has(s.c)) { seen.add(s.c); out.push(s); } }
  return out;
};
const cleanOpp = (raw: unknown): Opp | null => {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const team = cleanTeam(r.team);
  const id = typeof r.id === 'string' ? r.id.slice(0, 40) : '';
  if (!id || !team.length) return null;
  return { id, bot: r.bot ? 1 : 0, n: cutText(r.n, 20) || '이름 없음', r: clampR(n0(r.r)), pw: teamPower(team), team, done: int0(r.done, 0, 2) };
};
const cleanLog = (raw: unknown): ArLog[] => {
  const out: ArLog[] = [];
  if (Array.isArray(raw)) for (const x of raw.slice(0, AR.log)) {
    if (!x || typeof x !== 'object') continue;
    const r = x as Record<string, unknown>;
    out.push({ i: int0(r.i, 0, Number.MAX_SAFE_INTEGER), n: cutText(r.n, 20), r: clampR(n0(r.r)), win: !!r.win, d: int0(r.d, -99, 99), at: n0(r.at), ...(int0(r.v, 0, 1e6) ? { v: int0(r.v, 0, 1e6) } : {}) });
  }
  return out;
};
const cleanBuy = (raw: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  if (raw && typeof raw === 'object') for (const it of AR_SHOP) { const v = int0((raw as Record<string, unknown>)[it.id], 0, it.max); if (v) out[it.id] = v; }
  return out;
};
/** 저장된 아레나 상태를 읽는다 (옛 저장에는 없다 — 새 것으로) */
export function cleanAr(raw: unknown, now: number): ArState {
  const b = newAr(now);
  if (!raw || typeof raw !== 'object') return b;
  const r = raw as Record<string, unknown>;
  const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 60) : []);
  return {
    on: r.on ? 1 : 0, r: clampR(r.r === undefined ? AR.start : n0(r.r)), best: clampR(r.best === undefined ? AR.start : n0(r.best)), top: int0(r.top, 0, AR.tiers.length - 1),
    ac: int0(r.ac, 0, 9_999_999),
    day: int0(r.day ?? b.day, 0, 1e7), used: int0(r.used, 0, 999), bought: int0(r.bought, 0, AR.buyMax), rf: int0(r.rf, 0, 999), hit: ids(r.hit), fw: r.fw ? 1 : 0,
    week: int0(r.week ?? b.week, 0, 1e7), ww: int0(r.ww, 0, 9999), wf: int0(r.wf, 0, 9999),
    wg: Array.isArray(r.wg) ? r.wg.filter((x): x is number => Number.isSafeInteger(x) && x >= 0 && x < AR.week.length) : [], bw: cleanBuy(r.bw),
    season: int0(r.season ?? b.season, 0, 1e7), bs: cleanBuy(r.bs),
    w: int0(r.w, 0, 9_999_999), l: int0(r.l, 0, 9_999_999),
    def: Array.isArray(r.def) && r.def.length === K.team ? r.def.map((x) => int0(x, 0, Number.MAX_SAFE_INTEGER)) : [0, 0, 0, 0],
    snap: cleanTeam(r.snap), pw: int0(r.pw, 0, 100_000_000),
    opp: Array.isArray(r.opp) ? r.opp.map(cleanOpp).filter((x): x is Opp => !!x).slice(0, 3) : [], od: int0(r.od, 0, 1e7),
    log: cleanLog(r.log), seen: int0(r.seen, 0, Number.MAX_SAFE_INTEGER),
  };
}

// ── 값 읽기 (화면도 쓴다) ──
export const arOpen = (s: HsState): boolean => s.stars[AR.open - 1] > 0;
export const tierOf = (r: number): number => { let t = 0; for (let i = 0; i < AR.tiers.length; i++) if (r >= AR.tiers[i].min) t = i; return t; };
export const teamPower = (team: (Spec | null)[]): number => team.reduce((a, x) => a + (x ? powerOf(x) : 0), 0);
export const arTickets = (s: HsState): number => Math.max(0, AR.free + s.ar.bought - s.ar.used);
export const arRefreshLeft = (s: HsState): number => Math.max(0, AR.refresh - s.ar.rf);
/** 정산 뒤의 점수 */
export const softReset = (r: number): number => (r > AR.soft ? AR.soft + Math.floor((r - AR.soft) / 2) : r);
/** 이기면 · 지면 바뀌는 점수 (지는 쪽은 음수). weak = 약한 방어 */
export function arDelta(my: number, opp: number, weak = false): { win: number; lose: number } {
  const gap = opp - my;
  const row = AR.delta.find((x) => gap >= x[0]) ?? AR.delta[AR.delta.length - 1];
  return { win: weak ? AR.weakGain : row[1], lose: -Math.min(row[2], Math.max(0, my - AR.min)) };
}
/** 방어에 졌을 때 방어자가 잃는 점수 (음수 또는 0) */
export const defDelta = (gain: number): number => -Math.floor(gain / AR.defDiv);
/** 주간 정산 보상: 티어 + 순위 (place 0 = 순위 밖) */
export function weekReward(tier: number, place: number): Reward {
  const t = AR.weekR[Math.min(Math.max(tier, 0), AR.weekR.length - 1)];
  const extra = place >= 1 && place <= 3 ? AR.rankDia[place - 1] : place >= 4 && place <= 10 ? AR.rank10 : 0;
  const r: Reward = { dia: (t.dia ?? 0) + extra };
  if (t.tc) r.tc = t.tc;
  return r;
}
/** 상점에서 그 물건을 이번 주 · 시즌에 몇 개 샀나 */
export const shopBought = (s: HsState, it: ShopItem): number => n0((it.per === 'w' ? s.ar.bw : s.ar.bs)[it.id]);
/** 내 방어 팀 (정해 둔 것이 없거나 모두 사라졌으면 지금 팀) */
export function defUnits(s: HsState, h: Pick<ArH, 'charOf'>): number[] {
  const mine = s.ar.def.map((u) => (u && h.charOf(s, u) ? u : 0));
  return mine.some(Boolean) ? mine : s.team.slice();
}

// ── 연습 상대 (AI) ──
const BOT_A = ['떠돌이', '새벽의', '숲속의', '모래바람', '눈보라', '한밤의', '화산의', '천공의', '이름 없는', '수련 중인', '변방의', '골목의'];
const BOT_B = ['수련생', '용병', '검사', '사냥꾼', '마법사', '방랑자', '견습 기사', '모험가', '길잡이', '파수꾼'];
export const botName = (seed: number): string => { const g = new Rng(seed ^ 0x5bd1e995); return BOT_A[g.int(BOT_A.length)] + ' ' + BOT_B[g.int(BOT_B.length)]; };
/** 그 점수대 연습 상대의 레벨: 1000점 = 18, 1900점 = 80 */
export const botLevel = (rating: number): number => Math.min(K.lvCap[3], Math.max(5, 18 + Math.floor(((rating - AR.start) * 62) / 900)));
function botGear(lv: number, rating: number): [string, number][] {
  if (lv <= K.gearOpen) return [];
  if (lv <= 30) return [['w_c1', 0], ['a_c1', 0], ['x_c1', 0]];
  if (lv <= 50) return [['w_r1', 0], ['a_c1', 2], ['x_c1', 2]];
  if (lv <= 70) return [['w_r1', 3], ['a_r1', 3], ['x_r1', 3]];
  if (rating < AR.tiers[5].min) return [['w_r1', 5], ['a_r1', 5], ['x_r1', 5]];
  const p = Math.min(K.maxPlus, Math.floor((rating - AR.tiers[5].min) / 80));
  return [['w_l1', p], ['a_l2', p], ['x_l1', p]];
}
/** 씨앗과 점수로 정해지는 연습 상대 팀 (같은 씨앗 · 점수면 늘 같다). 점수가 높을수록 레벨 · 단계 · 장비가 오르고 기사 · 보스가 늘어난다 */
export function botTeam(seed: number, rating: number): Spec[] {
  const g = new Rng(seed);
  const lv = botLevel(rating);
  const t = tierOf(rating);
  // 티어마다 [기사, 보스] 수, 나머지는 몬스터
  const [kn, bo] = [[1, 0], [2, 0], [3, 0], [3, 1], [2, 2], [2, 2]][t];
  const take = (list: string[], n: number, out: string[]): void => {
    const pool = list.filter((c) => !out.includes(c));
    for (let i = 0; i < n && pool.length; i++) out.push(pool.splice(g.int(pool.length), 1)[0]);
  };
  const ids: string[] = [];
  take(KNIGHTS, kn, ids); take(BOSSES, bo, ids); take(MOBS, K.team - ids.length, ids);
  ids.sort((a, b) => frontRank(a) - frontRank(b));
  const tr = rating >= AR.tiers[5].min ? Math.min(K.maxTr, Math.floor((rating - AR.tiers[5].min) / 80)) : 0;
  return ids.map((c) => {
    const l = Math.max(1, lv - g.int(3));
    const st = l > K.lvCap[2] ? 4 : l > K.lvCap[1] ? 3 : l > K.lvCap[0] ? 2 : 1;
    return { c, st: Math.min(st, CHAR[c].kind === 'mob' ? 3 : 4), lv: l, tr: CHAR[c].kind === 'mob' ? 0 : tr, gear: botGear(l, rating), dex: Math.min(120, 10 + l) };
  });
}
/** 그 점수대의 보통 팀 전투력 ('약한 방어'를 가르는 기준) */
export const refPower = (rating: number): number => teamPower(botTeam(7, rating));
export const isWeak = (o: Pick<Opp, 'bot' | 'r' | 'pw'>): boolean => !o.bot && o.pw * 100 < refPower(o.r) * AR.weakPct;
function botOpp(seed: number, rating: number): Opp {
  const r = clampR(Math.max(AR.botMin, rating));
  const team = botTeam(seed, r);
  return { id: 'bot:' + (seed >>> 0), bot: 1, n: botName(seed), r, pw: teamPower(team), team, done: 0 };
}
/**
 * 상대 셋을 고른다: [조금 낮은 · 비슷한 · 조금 높은]. 서버가 준 후보(pool) 가운데 그 점수대에 있고 오늘 아직 안 싸운 사람을 먼저 쓰고,
 * 없는 자리는 연습 상대가 채운다. pool 은 서버(SQL)가 만든 것이지만 꼴을 다시 확인한다.
 */
export function pickOpps(my: number, pool: unknown, hit: string[], rnd: () => number): Opp[] {
  const cands: Opp[] = [];
  if (Array.isArray(pool)) for (const x of pool.slice(0, 40)) {
    const o = cleanOpp({ ...(x as object), bot: 0, done: 0 });
    if (o && !o.id.startsWith('bot:') && !hit.includes(o.id) && !cands.some((c) => c.id === o.id)) cands.push(o);
  }
  const bands: [number, number][] = [[my - AR.far, my - AR.near - 1], [my - AR.near, my + AR.near], [my + AR.near + 1, my + AR.far]];
  const out: Opp[] = [];
  bands.forEach(([lo, hi], i) => {
    const fit = cands.filter((c) => c.r >= lo && c.r <= hi && !out.some((o) => o.id === c.id));
    if (fit.length) { out.push(fit[rnd() % fit.length]); return; }
    const seed = rnd() >>> 0;
    out.push(botOpp(seed, my + AR.bot[i] + (rnd() % (AR.botJit * 2 + 1)) - AR.botJit));
  });
  return out;
}

// ── 상태 바꾸기 ──
/** 하루 · 주 · 시즌 넘기기, 서버가 준 점수 · 방어 기록 받아 적기. 모든 동작이 먼저 부른다 */
export function arAdvance(s: HsState, env: ArEnv, h: ArH): void {
  const a = s.ar;
  const day = dayOf(env.now), week = weekOf(day), season = seasonOf(week);
  if (day !== a.day) { a.day = day; a.used = 0; a.bought = 0; a.rf = 0; a.hit = []; a.fw = 0; }
  if (week !== a.week) {
    // 테스트 모드에는 서버의 정산이 없다: 같은 숫자로 여기서 한다 (지난주에 충분히 싸웠으면 티어 보상 우편, 점수는 줄어든다)
    if (!env.ar && a.on) {
      if (a.wf >= AR.minFights) h.post(s, '아레나 주간 보상 (' + AR.tiers[tierOf(a.r)].n + ')', weekReward(tierOf(a.r), 0), env.now);
      a.r = softReset(a.r);
    }
    a.week = week; a.ww = 0; a.wf = 0; a.wg = []; a.bw = {};
  }
  if (season !== a.season) { a.season = season; a.bs = {}; }
  if (env.ar) {
    // 표에 줄이 아직 없으면 (한 판도 안 싸웠고 방어 팀도 안 올라갔다) 시작 점수
    a.r = typeof env.ar.rating === 'number' ? clampR(env.ar.rating) : AR.start;
    if (env.ar.log !== undefined) a.log = cleanLog(env.ar.log);
  }
  if (a.r > a.best) a.best = a.r;
}
/** 방어 팀 스냅숏을 지금 능력치로 다시 만든다 (레벨을 올리면 방어 팀도 따라 세진다). 모든 동작의 끝에 부른다 */
export function arSync(s: HsState, h: ArH): void {
  const a = s.ar;
  if (!a.on) return;
  const snap: Spec[] = [];
  for (const u of defUnits(s, h)) { const ch = u ? h.charOf(s, u) : undefined; if (ch) snap.push(h.specOf(s, ch)); }
  a.snap = snap; a.pw = teamPower(snap);
}
const needOpen = (s: HsState, env: ArEnv, h: ArH): void => {
  if (!s.starter) h.no('need starter');
  if (!arOpen(s)) h.no('locked');
  if (env.ar && env.ar.on === false) h.no('arena off');
};
/** 한 판을 끝낸다: 점수 · 보상 · 기록. SQL 이 할 일(ArOp)을 돌려준다 */
function settle(s: HsState, run: Run, win: boolean, out: Record<string, unknown>, h: ArH): ArOp {
  const a = s.ar;
  const o = run.opp ?? { id: '', bot: 1, n: '', r: a.r, pw: 0 };
  const weak = isWeak(o);
  const dl = arDelta(a.r, o.r, weak);
  const d = win ? dl.win : dl.lose;
  const r0 = a.r, t0 = tierOf(r0);
  a.r = clampR(a.r + d);
  if (a.r > a.best) a.best = a.r;
  const t1 = tierOf(a.r);
  const first = win && !a.fw;
  const ac = win ? AR.winAc + t0 * AR.tierAc + (first ? AR.firstAc : 0) : AR.loseAc;
  const rew: Reward = { gold: win ? AR.winGold : AR.loseGold };
  let tierDia = 0;
  if (win) { a.w++; a.ww++; a.fw = 1; } else a.l++;
  if (win && t1 > a.top) { for (let i = a.top + 1; i <= t1; i++) tierDia += AR.tierDia[i]; a.top = t1; rew.dia = tierDia; }
  a.wf++;
  a.ac += ac;
  h.give(s, rew);
  const slot = a.opp.find((x) => x.id === o.id);
  if (slot) slot.done = win ? 1 : 2;
  out.arena = { win, d, r0, r1: a.r, t0, t1, up: t1 > t0, tierDia, ac, first, weak, name: o.n, bot: !!o.bot, reward: rew };
  return { f: { def: o.bot ? null : o.id, win, d, dd: win ? defDelta(dl.win) : 0 } };
}
/** start ['arena', 번호]: 입장권을 쓰고 씨앗 · 두 팀을 저장한다 */
export function arStart(s: HsState, args: unknown[], env: ArEnv, h: ArH): void {
  needOpen(s, env, h);
  const a = s.ar;
  const i = Number(args[1]);
  const o = Number.isInteger(i) ? a.opp[i] : undefined;
  if (!a.on || !o || a.od !== a.day) h.no('no opponent');
  if (o!.done || a.hit.includes(o!.id)) h.no('already');
  if (arTickets(s) < 1) h.no('no entry');
  const my = h.teamSpecs(s);
  if (!my.some(Boolean)) h.no('empty team');
  a.used++;
  a.hit.push(o!.id);
  if (a.hit.length > 60) a.hit.splice(0, a.hit.length - 60);
  const hp = (x: Spec): Spec => ({ ...x, atkM: AR.atk });
  s.run = {
    k: 'arena', id: i, tier: 0, seed: env.rnd() >>> 0, my: my.map((x) => (x ? hp(x) : null)), at: env.now, v: HS_RULES,
    foe: o!.team.map((x) => ({ ...hp(x), pas: true })), opp: { id: o!.id, bot: o!.bot, n: o!.n, r: o!.r, pw: o!.pw },
  };
}
/** 아레나 전투의 적: 상대의 방어 팀 한 번 */
export const arFight = (run: Run): Fight => ({ waves: [run.foe ?? []], rule: '', boss: false, duel: true });
/** finish: 입력 기록을 다시 돌려 승패를 정한다. 기록이 맞지 않으면 진 것으로 친다 (틀린 기록으로 패배를 피하지 못하게) */
export function arFinish(s: HsState, run: Run, inputs: unknown, out: Record<string, unknown>, h: ArH): ArOp {
  const res = run.foe && run.foe.length ? replay(run.my, [run.foe], run.seed, { duel: true }, inputs) : null;
  if (!res) out.bad = true;
  else { out.rounds = res.rounds; out.deaths = res.deaths; s.cnt.ults = n0(s.cnt.ults) + res.ults; }
  const win = !!res && res.win;
  out.win = win;
  return settle(s, run, win, out, h);
}
/** 방금 끝난 판의 다시 보기 입력 (사람과 싸운 판만 — SQL 이 상대의 방어 기록에 붙인다). arFinish 가 다시 돌려 확인한 뒤에만 부른다. 재생 (replay) 이 읽은 것과 같은 숫자로 적는다 */
export const arRec = (run: Run, inputs: unknown): ArRec | undefined =>
  run.opp && !run.opp.bot && run.foe && Array.isArray(inputs) ? { rules: run.v, my: run.my, foe: run.foe, seed: run.seed, inputs: inputs.map((x: unknown[]) => [Number(x[0]), Number(x[1])]) } : undefined;
/** 저장된 다시 보기를 읽는다. 규칙 버전이 다르면 같은 전투가 되지 않으므로 'old rules' */
export function readReplay(raw: unknown, no: ArH['no']): ArReplay {
  const r = (raw && typeof raw === 'object' ? raw : no('no replay')) as Record<string, unknown>;
  if (r.rules !== HS_RULES) no('old rules');
  // 전투가 쓰는 칸만: 공격 배율과 (방어 쪽의) 고유 능력 표시는 시작할 때 붙인 그대로 둔다
  const spec = (x: unknown): Spec | null => { const s = cleanSpec(x), y = x as Spec; return s ? { ...s, ...(typeof y.atkM === 'number' ? { atkM: int0(y.atkM, 1, 1000) } : {}), ...(y.pas ? { pas: true } : {}) } : null; };
  const list = (v: unknown): (Spec | null)[] => (Array.isArray(v) ? v.slice(0, K.team).map(spec) : []);
  const inputs = (Array.isArray(r.inputs) ? r.inputs : []).slice(0, 4000).map((x): [number, number] => (Array.isArray(x) ? [n0(x[0]), n0(x[1])] : [-1, -1]));
  return { rules: HS_RULES, my: list(r.my), foe: list(r.foe).filter((x): x is Spec => !!x), seed: n0(r.seed) >>> 0, inputs, n: cutText(r.n, 20), win: !!r.win, mine: !!r.mine };
}
/** 싸우다 나가거나 (quit) 끝내지 않고 다른 전투를 시작하면 진 것으로 친다 */
export function arForfeit(s: HsState, out: Record<string, unknown>, h: ArH): ArOp | undefined {
  const run = s.run;
  if (!run || run.k !== 'arena') return undefined;
  s.run = null;
  const o: Record<string, unknown> = {};
  const op = settle(s, run, false, o, h);
  out.forfeit = o.arena;
  return op;
}
/** 아레나 동작 (ar…). 아는 동작이 아니면 'bad action' */
export function arAction(s: HsState, action: string, args: unknown[], env: ArEnv, out: Record<string, unknown>, h: ArH): void {
  const a = s.ar;
  needOpen(s, env, h);
  switch (action) {
    case 'arFind': {
      const force = args[0] === 1 || args[0] === true;
      const stale = !a.opp.length || a.od !== a.day || a.opp.every((o) => o.done);
      a.on = 1;
      if (!stale && !force) break;
      if (!stale) { if (arRefreshLeft(s) < 1) h.no('no entry'); a.rf++; }
      a.opp = pickOpps(a.r, env.ar?.pool, a.hit, env.rnd);
      a.od = a.day;
      break;
    }
    case 'arDef': {
      const t = Array.isArray(args[0]) ? args[0].map((v) => Number(v) || 0) : h.no('bad args');
      if (t.length !== K.team) h.no('bad args');
      const seen = new Set<string>();
      for (const u of t) {
        if (!u) continue;
        const ch = h.charOf(s, u) ?? h.no('no char');
        if (seen.has(ch.c)) h.no('same char');
        seen.add(ch.c);
      }
      if (!seen.size) h.no('empty team');
      a.def = t; a.on = 1;
      break;
    }
    case 'arBuy': {
      if (a.bought >= AR.buyMax) h.no('no entry');
      if (s.dia < AR.buyDia) h.no('no dia');
      s.dia -= AR.buyDia; a.bought++;
      break;
    }
    case 'arShop': {
      const it = AR_SHOP.find((x) => x.id === args[0]) ?? h.no('bad args');
      const book = it.per === 'w' ? a.bw : a.bs;
      if (n0(book[it.id]) >= it.max) h.no('sold out');
      if (a.ac < it.cost) h.no('no arena coin');
      a.ac -= it.cost; book[it.id] = n0(book[it.id]) + 1;
      const r = { ...it.r };
      h.give(s, r); out.reward = r;
      break;
    }
    case 'arWeek': {
      const i = Number(args[0]);
      const step = (Number.isInteger(i) ? AR.week[i] : undefined) ?? h.no('bad args');
      if (a.wg.includes(i)) h.no('already');
      if (a.ww < step.need) h.no('not ready');
      a.wg.push(i); a.ac += step.ac;
      const r = { ...step.r };
      h.give(s, r); out.reward = r; out.ac = step.ac;
      break;
    }
    case 'arSeen': { a.seen = a.log.reduce((m, x) => Math.max(m, x.i), a.seen); break; }
    case 'arRank': {
      // 서버: SQL 이 만든 순위를 그대로 (연습 상대는 순위에 없다). 테스트 모드: 나 혼자
      out.rank = env.ar ? env.ar.rank ?? null : { rows: a.w + a.l > 0 ? [{ place: 1, n: '나', r: a.r, w: a.w, team: a.snap.map((x) => x.c + ':' + x.st), me: true }] : [], me: a.w + a.l > 0 ? { place: 1, r: a.r } : null, total: a.w + a.l > 0 ? 1 : 0 };
      break;
    }
    // 방어 전투 다시 보기: 서버(SQL hsummon_arena_replay)가 본인 것인지 확인하고 준 것 (읽기만)
    case 'arReplay': out.replay = readReplay(env.ar ? env.ar.replay : args[1], h.no); break;
    default: h.no('bad action');
  }
}
/** 받을 것 · 볼 것이 있나 (빨간 점) */
export function arDot(s: HsState): boolean {
  if (!s.starter || !arOpen(s)) return false;
  const a = s.ar;
  return AR.week.some((x, i) => a.ww >= x.need && !a.wg.includes(i)) || a.log.some((x) => x.i > a.seen);
}
