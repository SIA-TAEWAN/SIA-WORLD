/**
 * 타격감의 눈금 (화면 꾸밈만 정한다 — 규칙 · 결과에는 닿지 않는다).
 * 타격 하나 (세기 · 치명타 · 상성 · 마무리) → 멈칫 · 흔들림 · 화면 밀림 · 진동 · 소리. 단계는 둔탁 0 < 기본 공격 1 < 스킬 · 치명타 2 < 필살기 3.
 * 시간은 모두 ×1 기준 ms — 배속만큼 줄이는 것은 쓰는 쪽 (fx/core.ts 의 freeze · shake, scene.ts) 이 한다.
 */
export interface HitIn {
  /** 0 기본 공격 · 1 스킬 · 2 필살기 */
  a: number;
  crit: boolean;
  /** 상성: + 유리 (약점) · − 불리 (저항) */
  edge: number;
  /** 피해 ÷ 맞은 쪽의 최대 체력 */
  share: number;
  /** 이 타격으로 쓰러진다 */
  kill: boolean;
  /** 같은 행동의 타격이 바로 이어진다 (연타 · 쓸어 치기의 중간) */
  more: boolean;
  /** 보호막이 다 받아 냈다 */
  guard: boolean;
  /** 이 행동의 몇 번째 타격인가 (0 부터): 연타는 음이 조금씩 올라간다 */
  n: number;
}
export interface Feel {
  tier: 0 | 1 | 2 | 3;
  /** 무게 0 … 1 (피해가 클수록) */
  k: number;
  /** 멈칫 (ms) */
  stop: number;
  /** 화면 흔들림 (카메라 너비의 비율) 과 길이 (ms) */
  shake: number; shakeMs: number;
  /** 때린 방향으로 화면이 밀리는 정도 (유닛 키의 배수) */
  kick: number;
  /** 진동 (ms, 0 = 없음) */
  vib: number | number[];
  /** 소리: [이름, 음높이 배율, 크기 배율] */
  snd: [string, number, number][];
}
const semi = (n: number): number => 2 ** (n / 12);

export function feelOf(h: HitIn): Feel {
  const k = Math.max(0, Math.min(1, h.share * 3));
  const dull = h.guard || (h.edge < 0 && !h.crit);
  const tier: Feel['tier'] = dull ? 0 : h.a === 2 ? 3 : h.a === 1 || h.crit ? 2 : 1;
  const weak = h.edge > 0 && !dull;
  // 연타의 중간: 짧게 끊어 치는 맛만 (마지막 한 대에 제대로 멈춘다)
  let stop = tier === 0 ? 30 : tier === 1 ? 45 + 15 * k : tier === 2 ? 80 + 40 * k : 110 + 40 * k;
  if (weak) stop += 12;
  if (h.kill) stop += 30;
  if (h.more) stop = tier >= 2 ? 26 : 16;
  let shake = tier === 0 ? 0 : tier === 1 ? 0.0012 + 0.0018 * k : tier === 2 ? 0.004 + 0.004 * k : 0.007 + 0.006 * k;
  if (h.crit && tier === 3) shake += 0.002;
  if (h.more) shake *= 0.6;
  const shakeMs = tier <= 1 ? 110 : tier === 2 ? 170 : 240;
  const kick = tier === 0 ? 0.02 : tier === 1 ? 0.04 + 0.03 * k : tier === 2 ? 0.08 + 0.05 * k : 0.12 + 0.06 * k;
  let vib: number | number[] = tier === 0 ? 0 : tier === 1 ? (h.more ? 0 : 8) : tier === 2 ? (h.crit ? 24 : 16) : 32;
  if (h.kill && !h.more && typeof vib === 'number' && vib > 0) vib = [vib, 30, 28];
  // 소리: 원작의 타격음은 낮은 '쿵' 뿐이라 날카로운 '탁' (hit_snap) 을 얹는다 — 기본 공격은 가볍게, 스킬은 제 크기, 필살기는 더 낮고 크게.
  // 치명타 소리는 높기만 해서 낮은 hit_heavy 를 받친다. 연타는 한 대마다 반음씩 올라간다
  const up = semi(Math.min(h.n, 5));
  const snd: Feel['snd'] = [];
  if (dull) snd.push(['hit_block', h.guard ? 1.12 : 1, 1]);
  else if (h.crit) snd.push(['crit', 1, 1], ['hit_heavy', tier === 3 ? 0.85 : 1, 0.7]);
  else if (tier === 3) snd.push(['hit_heavy', up, 1], ['hit_snap', 0.85, 1.15]);
  else if (tier === 2) snd.push(['hit', 0.94 * up, 1], ['hit_snap', up, 1]);
  else snd.push(['hit', up, 1], ['hit_snap', 1.12 * up, 0.6]);
  if (weak) snd.push(['hit_weak', 1, 1]);
  return { tier, k, stop, shake, shakeMs, kick, vib, snd };
}

/** 쓰러질 때의 진동 (적 · 보스). 아군이 쓰러지면 짧게 두 번 */
export const dieVib = (boss: boolean, mine: boolean): number[] => (boss ? [40, 40, 90] : mine ? [18, 40, 18] : [14]);
