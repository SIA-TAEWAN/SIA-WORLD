import type { CharId } from './data/balance';

/** HAPPY WORLD 최상위 (games/survival/ 에서 두 단계 위) */
const worldRoot = () => new URL('../../', document.baseURI);
/** 십이지 전신 그림 (shared/images/zodiac/full). 12종 모두 오른쪽을 본다 */
export const zodiacFullUrl = (id: CharId) => new URL(`shared/images/zodiac/full/${id}.webp`, worldRoot()).href;
/** 십이지 얼굴 그림 (shared/images/zodiac/face) */
export const zodiacFaceUrl = (id: CharId) => new URL(`shared/images/zodiac/face/${id}.webp`, worldRoot()).href;
/**
 * 공용 옆모습 동작 시트 (shared/images/side, 960×384 · 192px 칸 5×2 · 오른쪽을 본다).
 * 칸: 0 서기 · 1~4 달리기 · 5 뛰어오름 · 6 떨어짐 · 7 맞기 · 8 공격 · 9 매달리기 (art/spritecook/side/notes.json)
 */
export const sideUrl = (id: CharId) => new URL(`shared/images/side/${id}.png`, worldRoot()).href;
/** 게임 그림 (public/art/<이름>.png, ASSETS.md). 메인 화면·도감에서 쓴다 */
export const artUrl = (name: string) => `${import.meta.env.BASE_URL}art/${name}.png`;
