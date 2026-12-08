import type { LeaderId } from './data/balance';

/** HAPPY WORLD 최상위 (games/charge/ 에서 두 단계 위) */
const worldRoot = () => new URL('../../', document.baseURI);
/** 십이지·고양이 전신 그림 (shared/images/zodiac/full). 십이지 12종은 오른쪽을 보고, 고양이는 거의 정면 */
export const zodiacFullUrl = (id: LeaderId) => new URL(`shared/images/zodiac/full/${id}.webp`, worldRoot()).href;
/** 십이지·고양이 얼굴 그림 (shared/images/zodiac/face) */
export const zodiacFaceUrl = (id: LeaderId) => new URL(`shared/images/zodiac/face/${id}.webp`, worldRoot()).href;
/** webp 로 바꾼 불투명 큰 그림 (메인 그림 · 지역 바닥). 나머지는 256색 png 가 더 작아서 png 그대로 */
const WEBP_ART = new Set(['main', 'tile-field', 'tile-bamboo', 'tile-palace', 'tile-underworld']);
/** 게임 그림 (public/art/<이름>.png|webp, ASSETS.md). 요괴·보스·배경은 시아디펜스 그림을 그대로 쓴다 */
export const artUrl = (name: string) => `${import.meta.env.BASE_URL}art/${name}.${WEBP_ART.has(name) ? 'webp' : 'png'}`;
