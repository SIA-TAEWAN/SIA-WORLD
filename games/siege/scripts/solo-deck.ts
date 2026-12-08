import { START_HEROES, REGION_UNLOCK } from '../../../supabase/functions/_shared/siege/index.ts';

/** 봇이 지역 r 에서 쓰는 덱 6장: 그때까지 열린 영웅(기본 6 + 앞 지역 해금분) 가운데 이 순서로 */
export function soloDeckFor(region: number): string[] {
  const open = [...START_HEROES];
  for (let r = 1; r < region && r <= 6; r++) open.push(REGION_UNLOCK[r]);
  const pref = ['ox', 'tiger', 'rabbit', 'snake', 'sheep', 'dragon', 'dog', 'monkey', 'rat', 'horse', 'pig', 'rooster'];
  return pref.filter((h) => open.includes(h)).slice(0, 6);
}
