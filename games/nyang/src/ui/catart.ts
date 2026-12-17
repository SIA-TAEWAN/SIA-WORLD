/**
 * 고양이 그림: 자세 → 그림 표 하나로 고른다. 그림은 흰 고양이 하나(art/spritecook/poses → art/build.py → public/art/cat)이고,
 * 털 색은 처음 불러올 때 canvas 로 털 픽셀만 바꿔(game/recolor.ts) 색 × 자세별로 캐시한다.
 * 무늬(턱시도 · 삼색)는 털 색을 바꾸는 대신 자세마다 따로 그린 그림을 쓴다 (PATTERNS — public/art/cat/<무늬>/<자세>.webp,
 * art/pattern-build.py 가 흰 고양이 자세와 같은 크기 · 같은 윤곽으로 맞춰 만든다. 그래서 크기 · 기준점은 POSE_ART 그대로).
 */
import { COLOR, type ColorId, type PoseId } from '../data/balance';
import { POSE_ART } from '../data/poses.gen';
import { recolorFur } from '../game/recolor';

export type ArtName = keyof typeof POSE_ART;

/** 게임 속 자세 → 그림 (그림을 새로 받으면 이 표만 고친다) */
export const POSE_IMAGE = {
  sit: 'sit',
  blink: 'sit-blink',
  walk1: 'walk-1',
  walk2: 'walk-2',
  // 걷는 동안은 8칸 애니메이션 walkA0~7 (화면에서만 — 사진 · 서버에는 walk1 로 보낸다, photoPose). walk1 · walk2 는 앨범 · 행동 도감 그림
  walkA0: 'walk-a0',
  walkA1: 'walk-a1',
  walkA2: 'walk-a2',
  walkA3: 'walk-a3',
  walkA4: 'walk-a4',
  walkA5: 'walk-a5',
  walkA6: 'walk-a6',
  walkA7: 'walk-a7',
  loaf: 'loaf',
  sleep: 'sleep',
  eat: 'eat',
  drink: 'drink',
  stretch: 'stretch',
  pounce: 'pounce',
  jump: 'jump',
  beg: 'beg',
  knead: 'knead',
  belly: 'belly',
  // 츄르 핥기 8칸 (SpriteCook 애니메이션): 0 · 4 입 다묾, 1 · 3 · 5 · 7 벌림, 2 · 6 혀
  lick0: 'lick-0',
  lick1: 'lick-1',
  lick2: 'lick-2',
  lick3: 'lick-3',
  lick4: 'lick-4',
  lick5: 'lick-5',
  lick6: 'lick-6',
  lick7: 'lick-7',
  // 화난 앉기 (잠자리 자리싸움에 졌을 때) — 화면 전용: POSE_IDS(서버 · 사진 자세 목록)에는 없어 사진에는 sit 으로 남긴다 (photoPose)
  angry: 'angry',
} as const satisfies Record<PoseId | `walkA${0 | 1 | 2 | 3 | 4 | 5 | 6 | 7}` | 'angry', ArtName>;
/** 사진 · 서버에 남기는 자세 (화면에만 있는 걷기 8칸은 walk1, 화난 앉기는 sit 으로) */
export const photoPose = (p: string): string => (p.startsWith('walkA') ? 'walk1' : p === 'angry' ? 'sit' : p);
const WALK_CYCLE = ['walkA0', 'walkA1', 'walkA2', 'walkA3', 'walkA4', 'walkA5', 'walkA6', 'walkA7'] as const;
/** 걸음 번호 → 걷기 칸 (8칸 한 주기) */
export const walkPose = (n: number) => (Number.isFinite(n) ? WALK_CYCLE[((n % 8) + 8) % 8] : WALK_CYCLE[0]);
export const LICK_POSES = ['lick0', 'lick1', 'lick2', 'lick3', 'lick4', 'lick5', 'lick6', 'lick7'] as const;
export type Pose = keyof typeof POSE_IMAGE;
/**
 * 누른 뒤 지난 시간(ms) → 핥기 칸 (8fps). 음수 · NaN 도 0번 칸으로 —
 * requestAnimationFrame 이 주는 시각은 그 프레임의 시작이라, 같은 프레임 안에서 누른 때(performance.now())보다 몇 ms 이를 수 있다.
 * 2026-12-04: 그때 -1 % 8 = -1 → 없는 자세가 되어 방 그리기(frame)가 통째로 멈췄다 (츄르를 눌러도 반응 없음 · 말풍선 어긋남).
 */
export const lickPose = (ms: number): Pose => LICK_POSES[Math.floor(Math.max(0, ms || 0) / 125) % LICK_POSES.length];

/** 그림 주소 (배포는 상대 경로라 문서 주소 기준으로 만든다) */
export const artUrl = (rel: string) => new URL(rel, document.baseURI).href;

const cache = new Map<string, Promise<string>>();
/**
 * 그림 해상도 배율 (5단계 성능): 방에서는 고양이를 원본(약 400px)의 30% 안팎으로 그린다. 원본 그대로면 고양이 4마리가
 * 매 장면 큰 그림을 줄여 그리느라 느린 기기에서 버벅여서, 화면 크기 × 기기 픽셀 배율 × 1.2 만큼만 만든 그림을 쓴다 (1 = 원본).
 */
let artScale = 1;
export function setArtScale(k: number) {
  const old = artScale;
  artScale = Math.max(0.2, Math.min(1, Math.ceil(k * 10) / 10));
  if (old === artScale || old >= 1) return;
  // 옛 배율로 만든 그림은 버린다 (화면에 남은 그림이 새 그림으로 바뀔 때까지 조금 기다렸다가 objectURL 을 놓아준다)
  for (const [key, p] of [...cache]) {
    if (!key.endsWith(`:${old}`)) continue;
    cache.delete(key);
    setTimeout(() => void p.then((u) => u.startsWith('blob:') && URL.revokeObjectURL(u), () => undefined), 5000);
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((ok, bad) => {
    const im = new Image();
    im.decoding = 'async';
    im.onload = () => ok(im);
    im.onerror = () => bad(new Error(`art ${src}`));
    im.src = src;
  });
}

/**
 * 무늬 (화면 전용 표 — 무늬 id 는 nyang_cats.pattern 에 들어가는 글자). 무늬가 있는 고양이는 털 색(color)과 상관없이 무늬 그림으로 그린다.
 * 모르는 무늬 id 는 무늬 없음으로 본다 (털 색만).
 */
export const PATTERNS = {
  tuxedo: { name: '턱시도', desc: '검정 바탕에 흰 가슴 · 발 · 입가' },
  calico: { name: '삼색', desc: '흰 바탕에 치즈 · 검정 얼룩' },
} as const;
export type PatternId = keyof typeof PATTERNS;
export const PATTERN_IDS = Object.keys(PATTERNS) as PatternId[];
export const isPattern = (v: unknown): v is PatternId => typeof v === 'string' && Object.prototype.hasOwnProperty.call(PATTERNS, v);
/** 무늬 이름 (도감 · 앨범 등에 쓸 한글 이름. 무늬가 없으면 빈 글자) */
export const patternName = (pattern: string | null | undefined): string => (isPattern(pattern) ? PATTERNS[pattern].name : '');

/** 무늬 그림에만 있는 걷기 칸 (흰 고양이는 8칸 애니메이션을 쓰느라 안 쓰는 walk-3 · walk-4). 크기 · 기준점은 walk-2 와 같게 만든다 */
export type PatternArt = ArtName | 'walk-3' | 'walk-4';
/** 무늬 고양이의 걷기 한 주기 (4칸, 흰 고양이 8칸의 두 칸마다 한 칸): walk-1 → 2 → 4 → 3 */
const PATTERN_WALK: readonly { pose: 'walk1' | 'walk2'; file: PatternArt }[] = [
  { pose: 'walk1', file: 'walk-1' },
  { pose: 'walk2', file: 'walk-2' },
  { pose: 'walk2', file: 'walk-4' },
  { pose: 'walk2', file: 'walk-3' },
];
/**
 * 무늬 고양이가 실제로 쓰는 자세 · 그림. 무늬 그림은 자세 17장뿐이라 (걷기 8칸 · 츄르 핥기 8칸은 아직 없다)
 *  - 걷기 8칸(walkA0~7) → 걷기 4칸 (pose = 크기 · 기준점을 가져올 자세, file = 그림)
 *  - 핥기 8칸(lick0~7) → 조르기(beg) 한 장
 * 무늬가 없으면 그대로 돌려준다.
 */
export function patternPose(pattern: string | null, pose: Pose): { pose: Pose; file: PatternArt } {
  if (isPattern(pattern)) {
    if (pose.startsWith('walkA')) return PATTERN_WALK[(Number(pose.slice(5)) >> 1) & 3];
    if (pose.startsWith('lick')) return { pose: 'beg', file: 'beg' };
  }
  return { pose, file: POSE_IMAGE[pose] };
}

/** 털 색(또는 무늬)을 입힌 그림의 주소 (같은 색 · 무늬 · 자세는 한 번만 만든다). 흰색에 무늬가 없으면 원본 그대로 */
export function catArt(color: ColorId, art: PatternArt, pattern: string | null = null, scale = 1): Promise<string> {
  const k = Math.min(1, scale);
  const pat = isPattern(pattern) ? pattern : null;
  // 무늬 그림에 없는 칸(걷기 8칸 · 핥기)을 달라고 하면 같은 무늬의 가까운 자세로 (patternPose 를 거치지 않은 호출)
  if (pat && (art.startsWith('walk-a') || art.startsWith('lick-'))) art = art.startsWith('lick-') ? 'beg' : 'walk-1';
  // 무늬 없는 고양이에게는 walk-3 · walk-4 그림이 없다
  if (!pat && (art === 'walk-3' || art === 'walk-4')) art = 'walk-2';
  const key = `${pat ? '' : color}:${pat ?? ''}:${art}:${k}`;
  let p = cache.get(key);
  if (p) return p;
  const src = artUrl(pat ? `art/cat/${pat}/${art}.webp` : `art/cat/${art}.webp`);
  p = (async () => {
    if ((pat || color === 'white') && k >= 1) return src;
    const im = await loadImage(src);
    const cv = document.createElement('canvas');
    cv.width = im.naturalWidth;
    cv.height = im.naturalHeight;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    if (!ctx) return src;
    ctx.drawImage(im, 0, 0);
    if (!pat && color !== 'white') {
      try {
        const data = ctx.getImageData(0, 0, cv.width, cv.height);
        recolorFur(data.data, cv.width, cv.height, (COLOR[color] ?? COLOR.white).rgb);
        ctx.putImageData(data, 0, 0);
      } catch {
        return src;
      }
    }
    if (k < 1) {
      // 털 색을 바꾼 뒤에 줄인다 (경계 판정은 원본 크기에서)
      const sm = document.createElement('canvas');
      sm.width = Math.max(1, Math.round(cv.width * k));
      sm.height = Math.max(1, Math.round(cv.height * k));
      const c2 = sm.getContext('2d');
      if (c2) {
        c2.imageSmoothingQuality = 'high';
        c2.drawImage(cv, 0, 0, sm.width, sm.height);
        const blob = await new Promise<Blob | null>((r) => sm.toBlob(r, 'image/png'));
        return blob ? URL.createObjectURL(blob) : sm.toDataURL('image/png');
      }
    }
    const blob = await new Promise<Blob | null>((r) => cv.toBlob(r, 'image/png'));
    return blob ? URL.createObjectURL(blob) : cv.toDataURL('image/png');
  })();
  p.catch(() => cache.delete(key));
  cache.set(key, p);
  return p;
}

/** 한 색(무늬)의 모든 자세를 미리 만들어 둔다 (자세를 바꿀 때 깜빡이지 않게) */
export async function preloadColor(color: ColorId, pattern: string | null = null, scale = 1): Promise<void> {
  const arts: PatternArt[] = isPattern(pattern)
    ? [...(Object.keys(POSE_ART) as ArtName[]).filter((a) => !a.startsWith('walk-a') && !a.startsWith('lick-')), 'walk-3', 'walk-4']
    : (Object.keys(POSE_ART) as ArtName[]);
  await Promise.all(arts.map((a) => catArt(color, a, pattern, scale).catch(() => '')));
}
/** 방에서 쓰는 배율 (setArtScale) */
export const roomArtScale = () => artScale;
