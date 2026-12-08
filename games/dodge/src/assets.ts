/**
 * 시아피구 그림 주소. 새 그림 없이 기존 그림만 쓴다 (나중에 그릴 것은 ASSETS.md):
 *  - 십이지 · 고양이: 공용 옆모습 동작 시트 shared/images/side/<id>.png (960×384, 192px 칸 5×2, 오른쪽을 봄) — 실행 중에 부른다
 *    칸: 0 서기 · 1~4 달리기 · 5 뛰어오르기 · 6 떨어지기 · 7 맞음 · 8 공격(던지기) · 9 매달리기(받기 — 두 팔을 듦). 발끝 y 186, 서 있는 키 168
 *  - 컷인 얼굴: shared/images/zodiac/face/<id>.png
 *  - 요괴: 시아열두길 public/art 의 e-* · b-* (왼쪽을 봄) — 빌드할 때 가져온다 (import.meta.glob)
 *  못 불러오면 코드로 그린 동그라미 얼굴로 대신한다 (scene.ts).
 */
const worldRoot = () => new URL('../../', document.baseURI);
export const sideUrl = (id: string) => new URL(`shared/images/side/${id}.png`, worldRoot()).href;
export const faceUrl = (id: string) => new URL(`shared/images/zodiac/face/${id}.png`, worldRoot()).href;
/** pixelfx 효과 그림 (shared/images/pixelfx, 실행 중 주소) */
export const pfxUrl = (name: string) => new URL(`shared/images/pixelfx/${name}.webp`, worldRoot()).href;
export const fullUrl = (id: string) => new URL(`shared/images/zodiac/full/${id}.png`, worldRoot()).href;

const YOKAI_ART = import.meta.glob([
  '../../twelve/public/art/b-gumiho.png',
  '../../twelve/public/art/b-jangsanbeom.png',
  '../../twelve/public/art/b-reaper.png',
  '../../twelve/public/art/b-yeomra.png',
  '../../twelve/public/art/e-acorn.png',
  '../../twelve/public/art/e-bamboo.png',
  '../../twelve/public/art/e-bomber.png',
  '../../twelve/public/art/e-catfish.png',
  '../../twelve/public/art/e-club.png',
  '../../twelve/public/art/e-ferryman.png',
  '../../twelve/public/art/e-firecart.png',
  '../../twelve/public/art/e-fox.png',
  '../../twelve/public/art/e-fox-elite.png',
  '../../twelve/public/art/e-guard.png',
  '../../twelve/public/art/e-guard-elite.png',
  '../../twelve/public/art/e-imp.png',
  '../../twelve/public/art/e-lynx.png',
  '../../twelve/public/art/e-lynx-elite.png',
  '../../twelve/public/art/e-mud.png',
  '../../twelve/public/art/e-shade.png',
  '../../twelve/public/art/e-skeleton.png',
  '../../twelve/public/art/e-skeleton-elite.png',
  '../../twelve/public/art/e-sleeper.png',
  '../../twelve/public/art/e-spirit.png',
  '../../twelve/public/art/e-spirit-elite.png',
  '../../twelve/public/art/e-toad.png',
  '../../twelve/public/art/e-water.png',
  '../../twelve/public/art/e-wisp.png',
  '../../twelve/public/art/e-wisp-elite.png',
  '../../twelve/public/art/e-yaksha.png',
], {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>;
export const yokaiUrl = (img: string): string | null => YOKAI_ART[`../../twelve/public/art/${img}.png`] ?? null;

export const SIDE = { idle: 0, run: [1, 2, 3, 4], jumpUp: 5, jumpDown: 6, hurt: 7, attack: 8, hang: 9 } as const;
export const SIDE_CELL = 192;
export const SIDE_FEET = 186;

const cache = new Map<string, HTMLImageElement | null>();
const waiting = new Map<string, Promise<HTMLImageElement | null>>();
/** 그림을 불러 둔다 (실패하면 null — 코드 그림으로 대신) */
export function loadImg(url: string | null): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  if (cache.has(url)) return Promise.resolve(cache.get(url)!);
  let p = waiting.get(url);
  if (!p) {
    p = new Promise((res) => {
      const im = new Image();
      im.decoding = 'async';
      im.onload = () => { cache.set(url, im); res(im); };
      im.onerror = () => { cache.set(url, null); res(null); };
      im.src = url;
    });
    waiting.set(url, p);
  }
  return p;
}
/** 불러 둔 그림 (아직이면 null) */
export const img = (url: string | null): HTMLImageElement | null => (url ? (cache.get(url) ?? null) : null);
