import type { ZodiacId } from './game/constants';

/** SIA WORLD 최상위 (games/volleyball/ 에서 두 단계 위) */
const worldRoot = () => new URL('../../', document.baseURI);
/** 십이지 전신 그림 (shared/images/zodiac/full) */
export const zodiacFullUrl = (id: ZodiacId) => new URL(`shared/images/zodiac/full/${id}.png`, worldRoot()).href;
/** 십이지 얼굴 그림 (shared/images/zodiac/face) */
export const zodiacFaceUrl = (id: ZodiacId) => new URL(`shared/images/zodiac/face/${id}.png`, worldRoot()).href;
/** 이 게임의 SpriteCook 그림 (public/art). CSS 변수에 넣어도 안 깨지게 전체 주소로 만든다 */
export const artUrl = (file: string) => new URL(`${import.meta.env.BASE_URL}art/${file}`, location.href).href;
