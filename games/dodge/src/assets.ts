/**
 * 시아피구 그림 주소 (목록은 ASSETS.md):
 *  - 시아피구 전용 그림 src/art/*.webp (SpriteCook, art/build.py 가 만든다 — 배경 · 공 · 요괴 동작 · 필살슛 꼬리 · 맞음 효과 · 필살 맞음 효과 · 컷인 집중선 · 아이콘 · 트로피)
 *  - 십이지 · 고양이: 공용 옆모습 동작 시트 shared/images/side/<id>.png (960×384, 192px 칸 5×2, 오른쪽을 봄) — 실행 중에 부른다
 *    칸: 0 서기 · 1~4 달리기 · 5 뛰어오르기 · 6 떨어지기 · 7 맞음 · 8 공격(던지기) · 9 매달리기(받기 — 두 팔을 듦). 발끝 y 186, 서 있는 키 168
 *  - 컷인 얼굴: shared/images/zodiac/face/<id>.webp
 *  - 요괴: 시아열두길 public/art 의 e-* · b-* (왼쪽을 봄) — 빌드할 때 가져온다 (import.meta.glob)
 *  못 불러오면 코드로 그린 동그라미 얼굴로 대신한다 (scene.ts).
 */
const worldRoot = () => new URL('../../', document.baseURI);
export const sideUrl = (id: string) => new URL(`shared/images/side/${id}.png`, worldRoot()).href;
export const faceUrl = (id: string) => new URL(`shared/images/zodiac/face/${id}.webp`, worldRoot()).href;
/** pixelfx 효과 그림 (shared/images/pixelfx, 실행 중 주소) */
export const pfxUrl = (name: string) => new URL(`shared/images/pixelfx/${name}.webp`, worldRoot()).href;
export const fullUrl = (id: string) => new URL(`shared/images/zodiac/full/${id}.webp`, worldRoot()).href;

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

/** 시아피구 전용 그림 (src/art, 빌드할 때 가져온다). 없는 이름은 null → 코드 그림 */
const ART = import.meta.glob('./art/*.webp', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
export const artUrl = (name: string): string | null => ART[`./art/${name}.webp`] ?? null;
/** 요괴 동작 시트 (2026-12-18 부터 요괴 30명 모두; 없는 id 는 null → 한 장 그림): 가로 4칸 = 달리기 1 · 달리기 2 · 던지기 · 맞음, 왼쪽을 봄. 칸 크기는 art/build.py 와 같다 (unit = 서 있는 키 H 에 해당하는 px) */
export const capUrl = (id: string): string | null => artUrl(`cap-${id}`);
export const CAP = { w: 288, h: 240, feet: 228, unit: 190, run: [0, 1], attack: 2, hurt: 3 } as const;
/** 요괴 서기 · 받기 · 점프 · 숙이기 시트 (2026-12-18, 요괴 30명; 없으면 null → 원래 한 장 그림): 가로 4칸, 왼쪽을 봄. 배율은 CAP 과 같다 (unit), 점프 칸이 커서 칸이 더 높다 */
export const actUrl = (id: string): string | null => artUrl(`act-${id}`);
export const ACT = { w: 288, h: 300, feet: 288, unit: 190, stand: 0, catch: 1, jump: 2, duck: 3 } as const;
/** 요괴 걷기 시트 (2026-12-18 3차, 요괴 30명; 없으면 null → 달리기 2칸을 천천히): 가로 4칸, 왼쪽을 봄. 칸 · 배율은 CAP 과 같다 */
export const walkUrl = (id: string): string | null => artUrl(`walk-${id}`);
export const WALK = { w: 288, h: 240, feet: 228, unit: 190, frames: 4 } as const;
/** 맞음 별 · 탈락 먼지 · 받기 반짝 hitfx.webp: 4칸 × 3줄 (줄 = hit · out · catch), 칸 192 */
export const HIT_FX = { cell: 192, frames: 4, hit: 0, out: 1, catch: 2 } as const;
/** 필살슛이 맞았을 때의 효과 spfx.webp (2026-12-18 3차): 4칸 × 5줄, 칸 · 칸 수는 HIT_FX 와 같다 (줄 = 폭발 · 땅울림 · 기절 · 얼음 · 물보라) */
export const SP_FX = { boom: 0, quake: 1, zap: 2, frost: 3, splash: 4 } as const;
/**
 * 필살슛 꼬리 시트 shotfx.webp (십이지 · 고양이 9×3 칸) · shotfx2.webp (요괴 9×7 칸): 오른쪽으로 날아가는 모양 (머리가 오른쪽).
 * head · lead = 공이 놓이는 자리 (칸 왼쪽에서부터의 비율): 보통은 머리 속(head), 머리에 물건이 그려진 꼬리는 오른쪽 끝(lead)
 */
export const SHOT_FX = { cell: 160, cols: 9, yokai: 26, head: 0.8, lead: 0.98 } as const;
/** 배경 그림에서 벽과 바닥이 만나는 높이 (위에서부터의 비율) */
export const BG_HORIZON = 516 / 768;
/** 배경 그림에서 관중석이 시작하는 높이 (그 위는 창문 · 지붕 — 벽 띠가 낮은 화면에서는 안 그린다) */
export const BG_STANDS = 125 / 768;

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
