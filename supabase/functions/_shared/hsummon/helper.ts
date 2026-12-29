/**
 * 도우미: 다른 소환사가 내놓은 대표 캐릭터 하나를 스테이지에 데려간다 (games/hsummon/PRD.md '도우미').
 *
 *   hpFind → 후보 셋 (서버가 준 사람, 모자라면 용병(AI)) 이 상태에 저장된다 → start ['stage', 번호, 난이도, 후보 번호]
 *   기기가 보내는 것은 후보의 번호뿐이다: 능력치는 서버가 상태에 넣어 둔 것만 전투에 들어간다. 스테이지에서만 되고 아레나 · 주간 보스 · 탑 · 던전 · 오늘의 도전은 안 된다.
 *   내 대표 (snap) 는 동작마다 지금 능력치로 다시 만들고, 저장할 때 SQL (_hsummon_lend_put) 이 표로 옮겨 적는다.
 *   하루 횟수 · 차단 · 빌려준 쪽의 보상은 SQL (_hsummon_lend_use) 이 한 번 더 지킨다.
 *
 * arena.ts 처럼 rules.ts 의 형만 가져온다 (도우미 함수는 HpH 로 받는다).
 */
import { GEAR, K, STAGES, cutText, frontRank, powerOf, type Spec } from './data.ts';
import { AR, botName, botTeam, cleanSpec } from './arena.ts';
import type { Char, HsState } from './rules.ts';

/**
 * open = 이 스테이지를 깨면 열린다 (1-10) · tries = 하루에 빌리는 횟수 · list = 후보 수 · gap = 빌린 캐릭터의 레벨은 내 가장 높은 레벨 + gap 까지
 * reward · pay = 빌려준 쪽이 받는 것과 하루에 몇 통까지 (SQL _hsummon_lend_use 와 같다)
 */
export const HP = { open: 10, tries: 3, list: 3, gap: 0, reward: { gold: 2000 }, pay: 3 } as const;
/** i = 후보의 번호 (사람은 1 이상, 용병은 −1 …) */
export interface Helper { i: number; n: string; s: Spec }
export interface HpState {
  /** 대표로 내놓은 내 캐릭터 (0 = 가장 센 캐릭터를 알아서) · 내놓지 않기 */
  u: number; off: number;
  /** 오늘 빌린 횟수 · 후보와 그 후보를 받은 날 */
  day: number; used: number; list: Helper[]; od: number;
  /** 다른 사람에게 나가는 것: 대표의 능력치 · 진행도 (깬 스테이지 수) */
  snap: Spec | null; prog: number;
}
export interface HpH { no: (m: string) => never; specOf: (s: HsState, ch: Char) => Spec; charOf: (s: HsState, u: number) => Char | undefined }
export const HP_ACTIONS = ['hpFind', 'hpSet'] as const;

const n0 = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const int0 = (v: unknown, lo: number, hi: number): number => Math.min(hi, Math.max(lo, Math.floor(n0(v))));
const cleanHelper = (raw: unknown): Helper | null => {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const s = cleanSpec(r.s);
  return s && Number.isSafeInteger(r.i) && r.i !== 0 ? { i: r.i as number, n: cutText(r.n, 20) || '이름 없음', s } : null;
};
export function cleanHp(raw: unknown, day: number): HpState {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    u: int0(r.u, 0, Number.MAX_SAFE_INTEGER), off: r.off ? 1 : 0,
    day, used: r.day === day ? int0(r.used, 0, HP.tries) : 0,
    list: Array.isArray(r.list) ? r.list.map(cleanHelper).filter((x): x is Helper => !!x).slice(0, HP.list) : [], od: int0(r.od, 0, 1e7),
    snap: cleanSpec(r.snap), prog: int0(r.prog, 0, 3 * STAGES),
  };
}
export const hpOpen = (s: Pick<HsState, 'stars'>): boolean => s.stars[HP.open - 1] > 0;
export const hpLeft = (s: HsState): number => HP.tries - cleanHp(s.hp, s.day).used;
/** 내 대표 캐릭터: 고른 것, 없으면 (사라졌으면) 가장 센 것 */
export function hpRep(s: HsState, h: Pick<HpH, 'specOf' | 'charOf'>): Char | undefined {
  const mine = s.hp?.u ? h.charOf(s, s.hp.u) : undefined;
  if (mine) return mine;
  let best: Char | undefined, pw = -1;
  for (const c of s.chars) { const p = powerOf(h.specOf(s, c)); if (p > pw) { pw = p; best = c; } }
  return best;
}
/** 내 수준: 가장 높은 레벨 · 칸 (무기 · 방어구 · 장신구) 마다 가진 것 가운데 가장 좋은 장비 · 도감 칸 수 */
export interface HpTop { lv: number; gear: ([string, number] | undefined)[]; dex: number }
/** 장비의 좋고 나쁨: 등급이 먼저, 같으면 강화 */
const gearRank = (id: string, plus: number): number => GEAR[id].grade * 100 + plus;
export function hpTop(s: HsState, h: Pick<HpH, 'specOf'>): HpTop {
  const gear: HpTop['gear'] = [undefined, undefined, undefined];
  for (const g of s.gears) { const k = GEAR[g.g].slot, b = gear[k]; if (!b || gearRank(g.g, g.p) > gearRank(b[0], b[1])) gear[k] = [g.g, g.p]; }
  return { lv: topLv(s), gear, dex: s.chars.length ? h.specOf(s, s.chars[0]).dex ?? 0 : 0 };
}
/**
 * 빌린 캐릭터는 내 수준까지만 (한 명이 스테이지를 다 깨 주지 않게).
 * 레벨: 내 가장 높은 레벨 + HP.gap 까지, 단계 · 초월도 그 레벨에서 될 수 있는 만큼.
 * 장비: 칸마다 내 가장 좋은 것까지 — 등급이 같으면 강화만 낮추고, 등급이 더 높으면 내 것으로 바꾸고, 내가 그 칸의 장비가 없으면 뺀다. 도감 보너스: 내 칸 수까지.
 */
export function hpCap(x: Spec, top: HpTop): Spec {
  const y = lvCapped(x, top.lv);
  const gear: [string, number][] = [];
  for (const [id, plus] of x.gear ?? []) {
    const b = GEAR[id] && top.gear[GEAR[id].slot];
    if (b) gear.push(gearRank(id, plus) <= gearRank(b[0], b[1]) ? [id, plus] : GEAR[id].grade === GEAR[b[0]].grade ? [id, b[1]] : [b[0], b[1]]);
  }
  return { ...y, gear, dex: Math.min(x.dex ?? 0, top.dex) };
}
function lvCapped(x: Spec, top: number): Spec {
  const lv = Math.min(x.lv ?? 1, top + HP.gap);
  if (lv === x.lv) return x;
  const st = 1 + K.lvCap.slice(0, 3).filter((c) => lv >= c).length;
  return { ...x, lv, st: Math.min(x.st, st), tr: lv >= K.trLv ? x.tr : 0 };
}
const topLv = (s: HsState): number => s.chars.reduce((a, c) => Math.max(a, c.lv), 1);
/** 용병: 내 레벨에 맞춘 연습 상대의 기사 하나 */
function merc(i: number, seed: number, top: number): Helper {
  const rating = Math.max(AR.botMin, Math.min(AR.max, AR.start + Math.round(((top - 18) * 900) / 62)));
  return { i: -1 - i, n: botName(seed), s: lvCapped(botTeam(seed, rating)[0], top - HP.gap) };
}
/** 내 팀에 도우미를 넣는다: 같은 캐릭터가 있으면 그 자리, 빈자리가 있으면 거기, 없으면 가장 약한 자리. 앞줄 차례로 다시 선다. u = 캐릭터 번호 (도우미는 0 → 경험치가 없다) */
export function hpJoin(s: HsState, x: Helper, h: Pick<HpH, 'specOf' | 'charOf'>): { my: (Spec | null)[]; u: number[]; at: number } | null {
  const row: { p: Spec | null; u: number; help?: boolean }[] = s.team.map((u) => { const ch = u ? h.charOf(s, u) : undefined; return ch ? { p: h.specOf(s, ch), u } : { p: null, u: 0 }; });
  const help = { p: hpCap(x.s, hpTop(s, h)), u: 0, help: true };
  let at = row.findIndex((r) => r.p?.c === x.s.c);
  if (at < 0) at = row.findIndex((r) => !r.p);
  if (at < 0) { at = 0; row.forEach((r, i) => { if (powerOf(r.p!) < powerOf(row[at].p!)) at = i; }); }
  row[at] = help;
  // 내 캐릭터가 한 명은 있어야 한다
  if (!row.some((r) => r.u)) return null;
  const rank = (r: { p: Spec | null }): number => (r.p ? frontRank(r.p.c) : 99);
  row.sort((a, b) => rank(a) - rank(b));
  return { my: row.map((r) => r.p), u: row.map((r) => r.u), at: row.findIndex((r) => r.help) };
}
/** 동작의 끝마다: 내 대표를 지금 능력치로 (도우미 창을 연 적이 있을 때만) */
export function hpSync(s: HsState, h: HpH): void {
  if (!s.hp) return;
  const rep = s.hp.off ? undefined : hpRep(s, h);
  s.hp.snap = rep ? h.specOf(s, rep) : null;
  s.hp.prog = [s.stars, s.hstars, s.xstars].reduce((a, l) => a + l.filter((x) => x > 0).length, 0);
}
export function hpAction(s: HsState, action: string, args: unknown[], env: { rnd: () => number; pool?: unknown }, h: HpH): void {
  if (!s.starter) h.no('need starter');
  if (!hpOpen(s)) h.no('locked');
  const hp = (s.hp = cleanHp(s.hp, s.day));
  if (action === 'hpSet') {
    // 0 보다 크면 그 캐릭터, 0 은 알아서, −1 은 내놓지 않기
    const u = Number(args[0]);
    if (!Number.isSafeInteger(u) || u < -1) h.no('bad args');
    if (u > 0 && !h.charOf(s, u)) h.no('no char');
    hp.off = u < 0 ? 1 : 0; hp.u = Math.max(0, u);
    return;
  }
  // 후보는 하루에 한 번 정한다. args[0] = 1: 후보가 사라졌을 때 다시
  if (hp.od === s.day && hp.list.length && args[0] !== 1) return;
  const list: Helper[] = [];
  if (Array.isArray(env.pool)) for (const x of env.pool.slice(0, 40)) {
    const p = cleanHelper(x);
    if (list.length < HP.list && p && p.i > 0 && !list.some((y) => y.i === p.i || y.s.c === p.s.c)) list.push(p);
  }
  for (let k = 0; list.length < HP.list && k < 30; k++) { const m = merc(list.length, env.rnd() >>> 0, topLv(s)); if (!list.some((y) => y.s.c === m.s.c)) list.push(m); }
  hp.list = list; hp.od = s.day;
}
/** start 가 부른다: 후보를 확인하고 한 번 쓴다. 사람이면 SQL 이 할 일 (번호) 을 돌려준다 */
export function hpUse(s: HsState, ref: unknown, h: HpH): { my: (Spec | null)[]; u: number[]; n: string; at: number; lend?: number } {
  if (!hpOpen(s)) h.no('locked');
  const hp = (s.hp = cleanHp(s.hp, s.day));
  if (hp.used >= HP.tries) h.no('no entry');
  const x = (hp.od === s.day ? hp.list.find((y) => y.i === ref) : undefined) ?? h.no('no helper');
  const j = hpJoin(s, x, h) ?? h.no('empty team');
  hp.used++;
  return { ...j, n: x.n, ...(x.i > 0 ? { lend: x.i } : {}) };
}
