/**
 * 엘리멘탈 소환사 인연 (games/hsummon/PRD.md '인연'): 캐릭터마다 짧은 이야기 세 편. 숫자는 모두 BOND 한곳에.
 *
 *   이야기는 그 캐릭터의 레벨로 열린다 (같은 캐릭터를 여럿 가졌으면 가장 높은 레벨). 차례대로만 읽는다.
 *   bond [캐릭터 id, 이야기 번호 0 … 2] 가 '읽었다'고 적고 다이아를 준다 — 캐릭터마다 · 이야기마다 한 번뿐이다.
 *   다시 읽기는 화면이 서버를 부르지 않고 그냥 보여 준다 (보상 없음).
 *   상태는 s.bond[캐릭터 id] = 읽은 이야기 수 (0 … 3). 저장된 JSON 안에 있어 SQL 은 없다.
 *
 * 글 (소개 · 인사 · 승리 · 필살기 대사 · 이야기) 은 규칙이 쓰지 않는다 — 글만 담은 bonds-text.ts 에 있고, 화면이 필요할 때 따로 받는다 (서버는 읽지 않는다).
 * 이 파일은 rules.ts 의 형(type)만 가져온다. rules.ts 가 이 파일의 함수를 부르고, 필요한 도우미는 H 로 넘겨준다 (서로 물고 물리지 않게 — arena.ts 와 같다).
 */
import { CHAR } from './data.ts';
import type { HsState, Reward } from './rules.ts';

/** ───── 인연 숫자 (여기 한곳) ───── */
export const BOND = {
  /**
   * 이야기가 열리는 레벨. 1 · 2 · 3단계의 한가운데다 (레벨 상한 20 · 40 · 60 — data.ts 의 K.lvCap).
   * 몬스터는 3단계(상한 60)가 끝이라 마지막 이야기도 60 을 넘지 않는다 → 어떤 캐릭터든 세 편을 모두 읽을 수 있다 (tests/bonds.test.ts 가 확인한다).
   */
  lv: [10, 30, 50],
  /** 처음 읽을 때의 다이아. 캐릭터 하나에 모두 30 (뽑기 한 번 값) — 한 번뿐인 수입이다: 53종을 다 읽으면 1,590 */
  dia: [5, 10, 15],
} as const;
/** 캐릭터마다 이야기 수 */
export const BOND_N = BOND.lv.length;

/** 이야기 하나의 상태: read 읽음 · ready 지금 읽을 수 있음 (새 이야기) · wait 레벨은 됐지만 앞 이야기를 먼저 · lock 레벨이 모자람 */
export type BondSt = 'read' | 'ready' | 'wait' | 'lock';
/** rules.ts 가 넘겨주는 도우미 (ArH 를 그대로 넘겨도 된다) */
export interface BondH { no(m: string): never; give(s: HsState, r: Reward): void }

/** CHAR 에 제 이름으로 있는 캐릭터 id 인가 ('constructor' 처럼 물려받은 이름을 거른다). Object.hasOwn 은 옛 브라우저에 없어 쓰지 않는다 — 이 파일은 화면도 읽는다 */
const known = (c: string): boolean => Object.prototype.hasOwnProperty.call(CHAR, c);

export const newBond = (): Record<string, number> => ({});
/** 저장된 값을 읽는다: 아는 캐릭터의 1 … 3 만 남긴다 (없거나 꼴이 다르면 빈 기록 — 옛 저장) */
export function cleanBond(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [c, v] of Object.entries(raw as Record<string, unknown>)) {
    const n = typeof v === 'number' && Number.isFinite(v) ? Math.min(BOND_N, Math.floor(v)) : 0;
    if (n > 0 && known(c)) out[c] = n;
  }
  return out;
}

/** 그 캐릭터의 인연 레벨: 가진 것 가운데 가장 높은 레벨 (없으면 0) */
export const bondLv = (s: HsState, c: string): number => s.chars.reduce((m, x) => (x.c === c && x.lv > m ? x.lv : m), 0);
/** 읽은 이야기 수 (0 … 3) */
export const bondRead = (s: HsState, c: string): number => { const n = s.bond?.[c]; return Number.isSafeInteger(n) && n > 0 ? Math.min(BOND_N, n) : 0; };
/** 읽은 이야기를 모두 더한 수 */
export const bondTotal = (s: HsState): number => Object.keys(s.bond ?? {}).reduce((a, c) => a + (known(c) ? bondRead(s, c) : 0), 0);
export function bondSt(s: HsState, c: string, i: number): BondSt {
  const n = bondRead(s, c);
  if (i < n) return 'read';
  if (bondLv(s, c) < BOND.lv[i]) return 'lock';
  return i === n ? 'ready' : 'wait';
}
/**
 * 새 이야기를 읽을 수 있는 캐릭터들: 종류마다 가장 레벨이 높은 한 명의 번호(u). 화면이 그 카드에 빨간 점을 단다.
 * 열리는 레벨이 뒤로 갈수록 높으므로 '다음에 읽을 이야기'의 레벨만 보면 된다.
 */
export function bondNews(s: HsState): number[] {
  const top = new Map<string, { u: number; lv: number }>();
  for (const x of s.chars) { const t = top.get(x.c); if (!t || x.lv > t.lv) top.set(x.c, { u: x.u, lv: x.lv }); }
  const out: number[] = [];
  for (const [c, t] of top) { const n = bondRead(s, c); if (n < BOND_N && t.lv >= BOND.lv[n]) out.push(t.u); }
  return out;
}
/** 읽을 새 이야기가 있나 (빨간 점) */
export const bondDot = (s: HsState): boolean => bondNews(s).length > 0;

/** bond [캐릭터 id, 이야기 번호]: 처음 읽은 것으로 적고 다이아를 준다 */
export function bondAction(s: HsState, args: unknown[], out: Record<string, unknown>, h: BondH): void {
  const c = args[0], i = args[1];
  if (typeof c !== 'string' || !known(c) || typeof i !== 'number' || !Number.isSafeInteger(i) || i < 0 || i >= BOND_N) return h.no('bad args');
  const lv = bondLv(s, c);
  if (!lv) h.no('no char');
  const n = bondRead(s, c);
  if (i < n) h.no('already');
  if (lv < BOND.lv[i]) h.no('locked');
  // 차례대로: 앞 이야기를 읽어야 다음 것을 읽는다
  if (i > n) h.no('not ready');
  s.bond = { ...(s.bond ?? {}), [c]: n + 1 };
  const r: Reward = { dia: BOND.dia[i] };
  h.give(s, r);
  out.reward = r;
  out.bond = { c, i };
}
