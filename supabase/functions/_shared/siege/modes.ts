/**
 * 시아공성전 새 방식 두 가지의 판 정의 — 무한 방어(endless) · 오늘의 도전(daily). 시뮬(sim.ts) · 화면 · siege-finish 가 같이 쓴다.
 * 숫자를 바꿔 같은 입력이 다른 결과를 내면 SIEGE_RULES 를 올린다 (data.ts 와 같은 규칙).
 *
 * 무한 방어: 혼자하기처럼 0편만 입력. 요괴 성은 부서지지 않고, 30초(물결)마다 요괴가 세지고 많아지며 4물결마다 보스가 걸어 나온다.
 *   내 성이 무너진 틱 = 점수 (그만두면 그 틱). 영웅 레벨 · 공통 강화 적용. 연장전 없음, ENDLESS.maxTicks 에서 끝.
 * 오늘의 도전: 그날의 씨앗 하나에서 지역 · 판 · 특수 조건을 고른다 (dailyDef). 모두 같은 조건이 되도록
 *   영웅 레벨은 그 지역 번호로 고정, 공통 강화는 쓰지 않는다. 점수 = dailyScore (높을수록 좋음).
 */
import { END_TICKS, FOE_ORDER, HERO_IDS, REGIONS, STAGE, type StageDef } from './data.ts';
import { Rng, mixSeed } from './rng.ts';

// ─── 무한 방어 ───────────────────────────────────────────────

export const ENDLESS = {
  /** 가장 오래 버틸 수 있는 틱 (20분) — 이 틱에 끝나고, 이 틱 이후의 입력은 거절 */
  maxTicks: 24_000,
  maxInputs: 12_000,
  /** 물결 하나 (30초) */
  waveTicks: 600,
  /** 요괴 · 보스 체력 · 공격 배율 % = powBase + powPerWave × w + powPerWave2 × w² (w = 0 부터) */
  powBase: 85,
  powPerWave: 8,
  powPerWave2: 1,
  /** 요괴 기운 차오름 (밀리/틱) = regenBase + regenPerWave × w */
  regenBase: 100,
  regenPerWave: 16,
  start: 20_000,
  /** 요괴 수 한도 = min(capMax, capBase + w) */
  capBase: 24,
  capMax: 40,
  /** 이 물결 수마다 보스 (지역 순서대로 돌아가며) */
  bossEvery: 4,
  /** 요괴 성 화살 · 북 (북은 drumFromWave 물결부터) */
  arrowDmg: 20,
  drumFromWave: 4,
  bg: 'r12',
} as const;

/** 물결 w(0부터)의 요괴 세기 % */
export const endlessPow = (w: number): number => ENDLESS.powBase + ENDLESS.powPerWave * w + ENDLESS.powPerWave2 * w * w;
export const endlessRegen = (w: number): number => ENDLESS.regenBase + ENDLESS.regenPerWave * w;
export const endlessCap = (w: number): number => Math.min(ENDLESS.capMax, ENDLESS.capBase + w);
/** 물결 w 에 나오는 요괴와 무게 (물결마다 한 종씩 는다) */
export function endlessPool(w: number): (readonly [string, number])[] {
  const avail = FOE_ORDER.slice(0, Math.min(FOE_ORDER.length, 2 + w));
  return avail.map((id) => [id, id === 'imp' ? 6 : id === 'wisp' ? 4 : 3] as const);
}
/** 물결 w 에 나오는 보스 id (없으면 null) */
export function endlessBoss(w: number): string | null {
  if (w <= 0 || w % ENDLESS.bossEvery !== 0) return null;
  return REGIONS[(w / ENDLESS.bossEvery - 1) % REGIONS.length].boss;
}
/** 무한 방어 엽전 (하루 한도는 서버 · 기기가 따로 센다) */
export const endlessCoins = (ticks: number, perCoin: number): number => Math.floor(Math.max(0, ticks) / perCoin);

// ─── 오늘의 도전 ─────────────────────────────────────────────

export type DailyMod = 'energy2' | 'sky' | 'fixed' | 'swarm' | 'giant';
export const DAILY_MODS: readonly { id: DailyMod; name: string; icon: string; desc: string }[] = [
  { id: 'energy2', name: '기운 두 배', icon: '✨', desc: '내 기운이 두 배로 차올라요. 요괴도 훨씬 많이 몰려와요' },
  { id: 'sky', name: '하늘 요괴 떼', icon: '🦊', desc: '여우불이 하늘로 잔뜩 날아와요. 하늘을 칠 수 있는 영웅을 챙겨요' },
  { id: 'fixed', name: '정해진 덱', icon: '🎴', desc: '모두 같은 덱으로 겨뤄요. 덱은 오늘 정해져 있어요' },
  { id: 'swarm', name: '요괴 물량', icon: '👺', desc: '약한 요괴가 끝없이 쏟아져요. 범위 공격이 좋아요' },
  { id: 'giant', name: '거대 요괴', icon: '👹', desc: '요괴 수는 적지만 하나하나가 아주 세요' },
];

export interface DailyDef {
  mod: DailyMod;
  region: number;
  /** 모든 영웅의 레벨 (그 지역 번호) */
  level: number;
  /** 정해진 덱 (mod = fixed 일 때만) */
  deck: string[] | null;
  /** 내 기운 차오름 배율 % */
  regenPct: number;
  stage: StageDef;
}

/** 그날의 씨앗 → 판 정의. 같은 씨앗이면 어느 기기 · 서버에서나 같다 */
export function dailyDef(seed: number): DailyDef {
  const rng = new Rng(mixSeed(seed >>> 0, 4242));
  const mod = DAILY_MODS[rng.int(0, DAILY_MODS.length - 1)].id;
  const region = rng.int(2, 9);
  const sub = rng.int(1, 2);
  const base = STAGE[`${region}-${sub}`];
  let pool = base.pool.slice();
  let regen = base.regen;
  let pow = base.pow;
  let regenPct = 100;
  let deck: string[] | null = null;
  if (mod === 'energy2') {
    regenPct = 200;
    regen = Math.floor((regen * 200) / 100);
  } else if (mod === 'sky') {
    pool = pool.filter(([id]) => id !== 'fox');
    pool.push(['fox', 14]);
  } else if (mod === 'fixed') {
    const ids = HERO_IDS.filter((h) => h !== 'cat');
    for (let i = ids.length - 1; i > 0; i--) {
      const j = rng.int(0, i);
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    deck = ids.slice(0, 6);
  } else if (mod === 'swarm') {
    pow = Math.floor((pow * 65) / 100);
    regen = Math.floor((regen * 190) / 100);
  } else {
    pow = Math.floor((pow * 125) / 100);
    regen = Math.floor((regen * 80) / 100);
  }
  const stage: StageDef = { ...base, id: 'daily', name: '오늘의 도전', pool, regen, pow, boss: undefined };
  return { mod, region, level: region, deck, regenPct, stage };
}

/**
 * 오늘의 도전 점수 (높을수록 좋음). 이기면 10000 + 남은 내 성 체력 % × 50 + 남은 시간(틱), 지면 요괴 성에 준 피해 % × 50.
 */
export function dailyScore(r: { winner: number; ticks: number; castle: readonly (readonly [number, number])[] }): number {
  const [hp0, max0] = r.castle[0];
  const [hp1, max1] = r.castle[1];
  if (r.winner === 0) return 10_000 + Math.floor((Math.max(0, hp0) * 100) / Math.max(1, max0)) * 50 + Math.max(0, END_TICKS - r.ticks);
  return Math.floor(((max1 - Math.max(0, hp1)) * 5000) / Math.max(1, max1));
}
