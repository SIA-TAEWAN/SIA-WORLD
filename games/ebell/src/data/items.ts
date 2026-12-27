/** 장신구: 능력치보다 효과 중심. 기사마다 2개를 낀다 (sim/rules.ts 의 accOf 가 값을 읽는다) */
import type { Acc } from './types.ts';

export const ACCS: Acc[] = [
  { id: 'slide', name: '미끄럼 장화', text: '슬라이딩 거리 +30%' },
  { id: 'gauge', name: '맞물린 톱니', text: '교대 게이지가 25% 빨리 찬다' },
  { id: 'rest', name: '깊은 숨 목걸이', text: '쉬는 기사의 회복 +50%' },
  { id: 'cross', name: '엇갈린 시곗바늘', text: '엇갈림이 0.5초 더 간다' },
  { id: 'air', name: '깃털 귀걸이', text: '공중 공격 피해 +20%' },
  { id: 'dive', name: '무거운 징', text: '내려베기 범위 +30%' },
  { id: 'potion', name: '꿀 병', text: '물약 회복 +30%' },
  { id: 'guard', name: '종 조각 부적', text: '받는 피해 −12%' },
  { id: 'cool', name: '식은 모래시계', text: '스킬 대기 −15%' },
  { id: 'chain', name: '세 번째 고리', text: '3타째 피해 +25%' },
  { id: 'veil', name: '틈의 장막', text: '교대 직후 무적 +0.2초' },
  { id: 'lucky', name: '네 잎 브로치', text: '강화 재료를 하나 더 얻는다' },
  { id: 'full', name: '아침 종 반지', text: '체력이 가득일 때 피해 +15%' },
  { id: 'brink', name: '저녁 종 반지', text: '체력이 30% 아래일 때 피해 +25%' },
];
export const ACC_IDS = ACCS.map((a) => a.id);
