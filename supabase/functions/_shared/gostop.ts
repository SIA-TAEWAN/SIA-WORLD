/**
 * 시아고스톱 (3명 고스톱). 규칙은 맞고와 같은 엔진(matgo.ts)이고 인원에 따라 다른 숫자만 다르다 (matgo.ts hwatuRules):
 *   손패 7장 · 바닥 6장 · 더미 21장, 3점부터 고/스톱, 피박 5장 이하, 총통 · 삼뻑 승리는 3점.
 * 3명이라 달라지는 것 (matgo.ts 의 seats.length 갈래)
 * - 이긴 사람은 두 사람에게서 따로 받는다. 피박 · 광박은 그 박을 쓴 사람만 두 배.
 * - 독박: 고를 부르고 진 사람은 다른 사람 몫까지 혼자 낸다 (맞고의 고박 ×2 대신). 둘 다 불렀으면 나중에 부른 사람.
 * - 쪽 · 따닥 · 쓸 · 폭탄 · 뻑 먹기의 피와 뻑 보너스는 두 사람에게서 각각 받는다.
 */
import { hwatuEngine } from './matgo.ts';

/** 규칙 판: 같은 행동 목록의 결과가 달라지는 수정을 배포할 때마다 1씩 올린다 (matgo.ts MATGO_RULES 와 같은 뜻. 두 게임이 함께 바뀌면 둘 다) */
export const GOSTOP_RULES = 1;

export const gostop = hwatuEngine('gostop', 3, GOSTOP_RULES);
