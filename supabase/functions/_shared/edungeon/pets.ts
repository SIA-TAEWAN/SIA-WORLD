/** 펫 다섯: 지역 보스의 알에서 나온다. 차례 = 지역 번호 (저장이 번호로 적으므로 순서를 바꾸지 않는다) */
import type { Elem, OptId } from './data.ts';

/** o: 별 하나마다 오르는 능력. far: 멀리서 친다 */
export const PETS: { n: string; elem: Elem; o: [OptId, number]; far: boolean }[] = [
  { n: '아기 스핑크스', elem: 'fire', o: ['atk', 2], far: false },
  { n: '꼬마 킹 슬라임', elem: 'water', o: ['hp', 2], far: false },
  { n: '아기 드래곤', elem: 'wind', o: ['crit', 1], far: true },
  { n: '꼬마 탑지기', elem: 'earth', o: ['gold', 4], far: true },
  { n: '아기 별지기', elem: 'dark', o: ['skill', 2], far: true },
];
export const PET = {
  /** 별의 끝 · 알 하나가 되는 조각 */ stars: 5, need: 20,
  /** 난이도마다: 알이 나올 확률(%) · 알이 희귀한 색일 확률(%) · 알이 아닐 때의 조각 수 */ egg: [10, 14, 18], rare: [0, 20, 35], bits: [2, 3, 4],
  /** 별이 다 찬 펫의 알 대신 받는 강화 조각 */ dust: 60,
  /** 한 번 칠 때 기사 공격력의 몇 배 (별 1 … 5) · 몇 초마다 */ m: [0.3, 0.36, 0.42, 0.48, 0.55], every: 1.6,
} as const;
