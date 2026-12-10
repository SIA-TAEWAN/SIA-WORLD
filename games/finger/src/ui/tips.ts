import { canSpecial, type RunState, type SimEvent } from '../sim';
import type { FingerProfile } from '../game/progress';

/**
 * 처음 하는 사람을 위한 판 위 안내 (화면만 — 규칙 · 서버와 무관).
 *  · 한 번씩만 뜨는 짧은 말풍선 (기기에 본 것을 남긴다: localStorage TIPS_KEY)
 *  · HUD 턴 글: 별 기준 턴(par)과 판의 상한(maxTurns)을 따로 보여 준다
 *  · 1-1 을 한 번도 안 깬 사람(isNewbie)은 첫 두 턴에 힌트 길이 무료로 보이고, '당겼다 놓으세요' 안내가 첫 발까지 남는다
 */

export type TipId = 'wall' | 'combo' | 'special' | 'fast';

export const TIP_TEXT: Record<TipId, string> = {
  wall: '🧱 벽에 튕기면 요괴를 여러 번 맞힐 수 있어요',
  combo: '🤝 날아가다 아군을 스치면 우정 콤보!',
  special: '✨ 필살기 준비 완료! 아래 버튼을 켜고 쏘세요',
  fast: '⏩ 날아가는 동안 화면을 누르고 있으면 빨리 가요',
};

export const TIPS_KEY = 'sia:finger:tips';

/** 이미 본 말풍선 (저장소를 못 쓰면 이번 화면에서만 기억) */
export function tipMemory(store: Pick<Storage, 'getItem' | 'setItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null) {
  let seen = new Set<string>();
  try {
    const raw = JSON.parse(store?.getItem(TIPS_KEY) ?? '[]') as unknown;
    if (Array.isArray(raw)) seen = new Set(raw.filter((v): v is string => typeof v === 'string'));
  } catch {
    // 깨진 값은 처음부터
  }
  return {
    has: (id: TipId) => seen.has(id),
    mark(id: TipId) {
      seen.add(id);
      try {
        store?.setItem(TIPS_KEY, JSON.stringify([...seen]));
      } catch {
        // 저장 못 하면 이번 화면에서만
      }
    },
  };
}

/** 이번 이벤트 묶음 · 판 상태에서 띄울 만한 말풍선 (아직 안 본 것만 · 하나만) */
export function tipFor(ev: SimEvent[], s: RunState, has: (id: TipId) => boolean): TipId | null {
  const want: TipId[] = [];
  for (const e of ev) {
    if (e.t === 'wall') want.push('wall');
    else if (e.t === 'combo') want.push('combo');
    // 첫 발은 조준에 집중하게 두고, 세 번째 발부터 알린다
    else if (e.t === 'shot' && s.turn >= 3) want.push('fast');
  }
  if (s.phase === 'aim' && canSpecial(s)) want.push('special');
  return want.find((id) => !has(id)) ?? null;
}

/** 이 판의 마지막 몇 턴부터 남은 턴을 경고한다 */
export const TURNS_WARN = 10;

/**
 * HUD 턴 글. 스테이지: '턴 12 · ★19턴 안' → par 를 넘으면 '턴 21' (빨갛게 하지 않는다: 깨는 데는 문제없다)
 * → 상한이 TURNS_WARN 턴 남으면 '남은 턴 8' (이때만 경고 색). 끝없는 탑(par 0)은 '턴 12/200'.
 */
export function hudTurns(turn: number, par: number, maxTurns: number): { text: string; warn: boolean } {
  const left = maxTurns - turn;
  if (left <= TURNS_WARN) return { text: `남은 턴 ${Math.max(0, left)}`, warn: true };
  if (par <= 0) return { text: `턴 ${turn}/${maxTurns}`, warn: false };
  return { text: turn < par ? `턴 ${turn} · ★${par}턴 안` : `턴 ${turn}`, warn: false };
}

/** 1-1 을 한 번도 깨지 않았다 (첫 판 안내 · 무료 힌트) */
export const isNewbie = (p: FingerProfile) => !p.stages['1-1'];

/** 첫 판에 무료로 힌트 길을 보여 주는 턴 수 */
export const FREE_HINT_TURNS = 2;
