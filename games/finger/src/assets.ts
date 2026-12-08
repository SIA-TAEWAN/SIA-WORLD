import type { HeroId } from './sim';

/** HAPPY WORLD 최상위 (games/finger/ 에서 두 단계 위) */
const worldRoot = () => new URL('../../', document.baseURI);
/** 십이지 얼굴 그림 (shared/images/zodiac/face) — 파티 줄 구슬 안에 넣는다 */
export const zodiacFaceUrl = (id: HeroId) => new URL(`shared/images/zodiac/face/${id}.webp`, worldRoot()).href;
/** 십이지 전신 그림 (shared/images/zodiac/full) — 판 위 대원 */
export const zodiacFullUrl = (id: HeroId) => new URL(`shared/images/zodiac/full/${id}.webp`, worldRoot()).href;
/** 게임 그림 (public/art/<이름>.png|webp, ASSETS.md). 요괴·보스·바닥은 시아디펜스·시아돌격대 그림을 그대로 쓴다 */
/** webp 로 바꾼 불투명 큰 그림 (메인 그림 · 판 밖 화면 배경, art/build.py 의 WIDE). 나머지는 256색 png 가 더 작거나 다른 게임이 png 로 가져다 써서 png 그대로 */
export const WEBP_ART: ReadonlySet<string> = new Set(['main', 'bg-field', 'bg-bamboo', 'bg-palace', 'bg-underworld', 'bg-tower']);
/** 그림 주소 (페이지 기준 전체 주소 — 배포 빌드는 base './' 라 상대 주소를 CSS 변수에 넣으면 assets/ 기준으로 풀려 404) */
export const artUrl = (name: string) => {
  const rel = `${import.meta.env.BASE_URL}art/${name}.${WEBP_ART.has(name) ? 'webp' : 'png'}`;
  return typeof location !== 'undefined' ? new URL(rel, location.href).href : rel;
};
/** 로비 카드 그림 (shared/images/card-finger.webp, 있는 그림 합성) — 전용 메인 그림이 없을 때 메인 화면에 쓴다 */
export const cardUrl = () => new URL('shared/images/card-finger.webp', worldRoot()).href;
