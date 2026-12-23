/**
 * 판 밖 진행 (siege_state 모양) · 판 열림 조건 · 이름표. 서버(SQL)와 같은 판단을 화면이 미리 보여 주는 데만 쓴다
 * (진짜 검사는 siege_start). 테스트 모드(net/api.ts 의 로컬 저장)도 같은 함수로 판단한다.
 */
import { ECON, HERO, REGIONS, REGION_UNLOCK, START_HEROES, STAGES, UPGRADE_KEYS, isSkill, type SkillId, type Upgrades } from './rules.ts';

export interface SiegeState {
  coins: number;
  levels: Record<string, number>;
  upgrades: Upgrades;
  /** 쓸 수 있는 영웅 (처음 6 + 지역 해금; 고양이는 따로 — loadOwnedCharacters) */
  unlocked: string[];
  /** 덱 3개 × 6 */
  decks: string[][];
  /** 판 id → 가장 많이 받은 별 (깬 판만) */
  stages: Record<string, number>;
  totalStars: number;
  cleared: number;
  codex: { foes: string[]; bosses: string[] };
  rating: number;
  tier: string;
  wins: number;
  losses: number;
  draws: number;
  pvpToday: number;
  rules: number;
  /** 고른 성 필살기 (천둥 북 · 얼음 종 · 보급 나팔) */
  skill: SkillId;
  /** 무한 방어: 가장 오래 버틴 틱 · 오늘 받은 엽전 */
  endlessBest: number;
  endlessToday: number;
  /** 오늘의 도전: 날짜(KST) · 그날 씨앗 · 내 최고 점수(없으면 null) · 한 판 수 · 받은 엽전 */
  daily: { day: string; seed: number; best: number | null; plays: number; coins: number };
}

export const DEFAULT_DECKS: string[][] = [
  ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake'],
  ['rat', 'tiger', 'rabbit', 'snake', 'ox', 'dragon'],
  ['ox', 'rabbit', 'dragon', 'snake', 'rat', 'tiger'],
];

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || d);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** 서버가 준 jsonb → SiegeState (빠진 값은 기본) */
export function normalizeState(d: unknown): SiegeState {
  const o = (d ?? {}) as Record<string, unknown>;
  const levels: Record<string, number> = {};
  const lv = (o.levels ?? {}) as Record<string, unknown>;
  for (const id of Object.keys(HERO)) levels[id] = Math.max(1, Math.min(12, Math.floor(num(lv[id], 1))));
  const up = (o.upgrades ?? {}) as Record<string, unknown>;
  const upgrades = {} as Upgrades;
  for (const k of UPGRADE_KEYS) upgrades[k] = Math.max(0, Math.min(5, Math.floor(num(up[k]))));
  let decks = Array.isArray(o.decks) ? (o.decks as unknown[]).map(strs) : [];
  decks = [0, 1, 2].map((i) => (decks[i]?.length === 6 && new Set(decks[i]).size === 6 ? decks[i] : DEFAULT_DECKS[i].slice()));
  const st = (o.stages ?? {}) as Record<string, unknown>;
  const stages: Record<string, number> = {};
  for (const s of STAGES) if (st[s.id] != null) stages[s.id] = Math.max(0, Math.min(3, Math.floor(num(st[s.id]))));
  const cx = (o.codex ?? {}) as Record<string, unknown>;
  const unlocked = strs(o.unlocked);
  return {
    coins: Math.max(0, Math.floor(num(o.coins))),
    levels,
    upgrades,
    unlocked: unlocked.length ? unlocked : START_HEROES.slice(),
    decks,
    stages,
    totalStars: Math.floor(num(o.total_stars ?? o.totalStars, Object.values(stages).reduce((a, b) => a + b, 0))),
    cleared: Math.floor(num(o.cleared, Object.keys(stages).length)),
    codex: { foes: strs(cx.foes), bosses: strs(cx.bosses) },
    rating: Math.floor(num(o.rating, 1000)),
    tier: typeof o.tier === 'string' ? o.tier : '',
    wins: Math.floor(num(o.wins)),
    losses: Math.floor(num(o.losses)),
    draws: Math.floor(num(o.draws)),
    pvpToday: Math.floor(num(o.pvp_today ?? o.pvpToday)),
    rules: Math.floor(num(o.rules)),
    skill: isSkill(o.skill) ? o.skill : 'drum',
    endlessBest: Math.max(0, Math.floor(num(o.endless_best ?? o.endlessBest))),
    endlessToday: Math.max(0, Math.floor(num(o.endless_today ?? o.endlessToday))),
    daily: normalizeDaily(o.daily),
  };
}

function normalizeDaily(d: unknown): SiegeState['daily'] {
  const o = (d ?? {}) as Record<string, unknown>;
  return {
    day: typeof o.day === 'string' ? o.day : '',
    seed: Math.floor(num(o.seed)) >>> 0,
    best: o.best == null ? null : Math.max(0, Math.floor(num(o.best))),
    plays: Math.max(0, Math.floor(num(o.plays))),
    coins: Math.max(0, Math.floor(num(o.coins))),
  };
}

/** 오늘의 도전 · 무한 방어가 열렸는지 (null = 열림) — SQL siege_special_start 와 같은 조건 */
export const dailyLock = (s: SiegeState): string | null => (s.stages[`${ECON.dailyRegion}-3`] == null ? `혼자하기 ${ECON.dailyRegion}지역 보스를 깨면 열려요` : null);
export const endlessLock = (s: SiegeState): string | null => (s.stages[`${ECON.endlessRegion}-3`] == null ? `혼자하기 ${ECON.endlessRegion}지역 보스를 깨면 열려요` : null);

/** 지역 r 에 들어가려면 모아야 하는 별 (SQL 과 같은 값) */
export const regionStarsNeed = (r: number) => (r - 1) * 5;

/** 지역이 열렸는지 + 안 열렸으면 까닭 */
export function regionLock(s: SiegeState, r: number): string | null {
  if (r <= 1) return null;
  if (s.stages[`${r - 1}-3`] == null) return `${r - 1}지역 보스를 깨면 열려요`;
  if (s.totalStars < regionStarsNeed(r)) return `별 ${regionStarsNeed(r)}개가 필요해요 (지금 ${s.totalStars}개)`;
  return null;
}

/** 판이 열렸는지 (null = 열림) */
export function stageLock(s: SiegeState, id: string): string | null {
  const [r, sub] = id.split('-').map(Number);
  const rl = regionLock(s, r);
  if (rl) return rl;
  if (sub > 1 && s.stages[`${r}-${sub - 1}`] == null) return `${r}-${sub - 1} 판을 깨면 열려요`;
  return null;
}

/** 다음에 할 판 (열린 판 중 안 깬 첫 판, 없으면 마지막 열린 판) */
export function nextStage(s: SiegeState): string {
  let last = '1-1';
  for (const st of STAGES) {
    if (stageLock(s, st.id)) break;
    last = st.id;
    if (s.stages[st.id] == null) return st.id;
  }
  return last;
}

/** 깬 지역 수 (보스 판) */
export const regionsCleared = (s: SiegeState) => REGIONS.filter((r) => s.stages[`${r.no}-3`] != null).length;

/** 영웅을 쓸 수 있는가 (고양이는 산 경우) */
export const heroOpen = (s: SiegeState, id: string, catOwned: boolean) => (id === 'cat' ? catOwned : s.unlocked.includes(id));

/** 잠긴 영웅의 열리는 조건 글 */
export function heroLockText(id: string): string {
  const h = HERO[id];
  if (!h) return '';
  if (h.unlock === 'cat') return '해피코인으로 열어요 (혼자하기 3지역을 깬 뒤)';
  if (typeof h.unlock === 'number') return `혼자하기 ${h.unlock}지역을 깨면 열려요`;
  return '';
}

export { REGION_UNLOCK };

/** 캐릭터 이름 (DESIGN.md 6장) */
export const NICK: Record<string, string> = {
  rat: '찍찍이', ox: '우직이', tiger: '어흥이', rabbit: '깡총이', dragon: '여의룡', snake: '스르르', horse: '따각이', sheep: '몽실이',
  monkey: '재롱이', rooster: '꼬꼬댁', dog: '멍뭉이', pig: '꿀꿀이', cat: '야옹이',
};

export const UPGRADE_INFO: Record<keyof Upgrades, { name: string; icon: string; per: string }> = {
  castle: { name: '성 체력', icon: '🏯', per: '+5%' },
  energy: { name: '시작 기운', icon: '✨', per: '+5%' },
  regen: { name: '기운 차오름', icon: '🌀', per: '+3%' },
  drum: { name: '필살기 충전', icon: '🥁', per: '−3%' },
  coin: { name: '엽전 획득', icon: '🪙', per: '+5%' },
};

/** 틱 → 'm:ss' */
export const clock = (ticks: number) => {
  const s = Math.max(0, Math.ceil(ticks / 20));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
