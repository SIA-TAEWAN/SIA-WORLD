/**
 * 잡몹 그림 묶음 (2026-11-30). 판정 · 체력은 그대로, 그림만 스테이지 지역에 맞춘다.
 * 그림: public/art/enemy-small-<look>.webp · enemy-medium-<look>.webp (art/build.py 의 enemies-s · enemies-m 시트)
 */
export type SmallLook = 'sea' | 'forest' | 'sky' | 'sand' | 'fire' | 'castle';
export type MediumLook = 'sea' | 'forest' | 'sky' | 'sand' | 'fire';
export const SMALL_LOOKS: SmallLook[] = ['sea', 'forest', 'sky', 'sand', 'fire', 'castle'];
export const MEDIUM_LOOKS: MediumLook[] = ['sea', 'forest', 'sky', 'sand', 'fire'];

/** 스테이지 번호 → 소형 · 중형 그림 (1 해안 · 2 바다 / 3 대숲 · 4 벚꽃 · 6 늪 / 5 구름 · 8 고원 / 7 사막 · 9 얼음 / 10 폐허 · 11 화산 / 12 요괴 하늘성) */
const BY_STAGE: Record<number, [SmallLook, MediumLook]> = {
  1: ['sea', 'sea'], 2: ['sea', 'sea'],
  3: ['forest', 'forest'], 4: ['forest', 'forest'], 6: ['forest', 'forest'],
  5: ['sky', 'sky'], 8: ['sky', 'sky'],
  7: ['sand', 'sand'], 9: ['sand', 'sand'],
  10: ['fire', 'fire'], 11: ['fire', 'fire'], 12: ['castle', 'fire'],
};

/** 이 스테이지의 묶음. 0(보스 러시 · 끝없는 모드)이면 null — 편대 번호로 돌려 쓴다 */
export function stageLook(id: number | undefined): [SmallLook, MediumLook] | null {
  return (id && BY_STAGE[id]) || null;
}

/** 끝없는 모드 · 보스 러시: 편대 8개마다 다음 묶음으로 (한 마리는 살아 있는 동안 같은 그림) */
export function groupLook(group: number): [SmallLook, MediumLook] {
  const i = Math.floor(Math.max(0, group) / 8);
  return [SMALL_LOOKS[i % SMALL_LOOKS.length], MEDIUM_LOOKS[i % MEDIUM_LOOKS.length]];
}
