/**
 * 엔딩 (PRD 「목숨·이어하기·점수·랭킹·시아코인」 — 지나온 길에 따라 엔딩 그림 한 장이 바뀐다).
 * 갈림길 4번 중 이야기가 크게 갈리는 두 곳으로 정한다: 3장 (달나라 / 동굴) × 6장 (산속 사원 / 장터 지붕) = 4가지.
 * 2장 (외양간 / 대나무숲) · 5장 (초원 / 구름 목장) 은 그림 속 작은 장식만 바꾸면 되게 `extra` 로 같이 준다.
 * 둘이 함께 (지켜보는 사람 없이) 최종 보스를 깨면 진짜 엔딩 — 같은 그림에 trueLine 한 줄을 더한다 (GameState.trueEnd).
 */

export interface EndingDef {
  id: string;
  title: string;
  /** 그림: 지역 배경 (shared/images/regions/<bg>.webp) 위에 파티 */
  bg: string;
  lines: readonly string[];
  /** 진짜 엔딩 (둘이 함께) 에 더하는 한 줄 */
  trueLine: string;
}

export const ENDINGS: Readonly<Record<string, EndingDef>> = {
  'moon-shrine': {
    id: 'moon-shrine', title: '달빛 사원의 종소리', bg: 'r09',
    lines: ['그림자 용이 사라지자 요괴 궁궐에 아침 해가 들었어요.', '달나라 토끼들과 산속 사원 원숭이들이 종을 울리며 모험가를 배웅했어요.', '십이지 땅에 다시 평화가 찾아왔어요!'],
    trueLine: '두 모험가가 함께 친 마지막 종소리는 달까지 울려 퍼졌대요.',
  },
  'moon-roof': {
    id: 'moon-roof', title: '달맞이 장터 잔치', bg: 'r10',
    lines: ['그림자 용이 사라지자 요괴 궁궐에 아침 해가 들었어요.', '장터 지붕 위에서 달맞이 잔치가 열리고, 닭 마을 사람들이 떡을 나눠 주었어요.', '십이지 땅에 다시 평화가 찾아왔어요!'],
    trueLine: '두 모험가는 잔치 맨 앞자리에서 나란히 떡을 먹었대요.',
  },
  'cave-shrine': {
    id: 'cave-shrine', title: '빛을 되찾은 검', bg: 'r06',
    lines: ['그림자 용이 사라지자 요괴 궁궐에 아침 해가 들었어요.', '어두운 동굴과 산속 사원을 지나온 모험가의 무기가 환하게 빛났어요.', '십이지 땅에 다시 평화가 찾아왔어요!'],
    trueLine: '두 모험가의 무기가 함께 빛나며 동굴 끝까지 밝혀 주었대요.',
  },
  'cave-roof': {
    id: 'cave-roof', title: '동굴에서 장터까지', bg: 'r12',
    lines: ['그림자 용이 사라지자 요괴 궁궐에 아침 해가 들었어요.', '동굴 끝에서 장터 지붕까지, 모험가가 지나온 길마다 등불이 켜졌어요.', '십이지 땅에 다시 평화가 찾아왔어요!'],
    trueLine: '두 모험가가 지나온 길에는 등불이 두 줄로 켜졌대요.',
  },
};

/** 지나온 길 (GameState.path) → 엔딩 id */
export function endingOf(path: readonly string[]): string {
  const a = path.includes('snake') ? 'cave' : 'moon';
  const b = path.includes('rooster') ? 'roof' : 'shrine';
  return `${a}-${b}`;
}

/** 엔딩 그림의 작은 장식 (2장 · 5장에 고른 길): 외양간 → 소, 대나무숲 → 호랑이, 초원 → 말, 구름 목장 → 양 */
export function endingExtra(path: readonly string[]): string[] {
  return [path.includes('tiger') ? 'tiger' : 'ox', path.includes('sheep') ? 'sheep' : 'horse'];
}
