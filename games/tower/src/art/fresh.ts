/**
 * 그림 캐시 캔버스가 휴대폰에 비워졌으면 다시 만든다.
 *
 * 휴대폰은 백그라운드에서 GPU 메모리를 거둬 가며 화면 밖 2D 캔버스(타일 시트 · 적 시트 · 캐릭터 레이어)를 투명하게 비운다.
 * 판 중에는 shared/gl-guard.js(guardGl)가 텍스처로 올라간 캔버스를 지키지만, 처음 화면 · 메뉴(Phaser 게임이 없다)나
 * 텍스처로 올라가지 않은 캐시(다른 구역의 테마 타일 · 다른 모습의 레이어)는 아무도 지키지 않는다 → 빈 갈색 바닥 · 투명한 주인공.
 * 그래서 캐시에서 꺼낼 때, 탭이 가려졌다 돌아온 뒤 처음 꺼내는 캔버스면 비었는지(알파가 모두 0 · 컨텍스트를 잃음) 보고
 * 비었으면 버리고 새로 만든다. 한 번 가려질 때마다 캔버스당 한 번만 본다 (매번 읽으면 느리다).
 */

type Blank = (cv: HTMLCanvasElement) => boolean;

/** 탭이 가려진 횟수 (늘면 캐시 캔버스를 한 번씩 다시 본다) */
let gen = 0;
/** 캔버스 → 마지막으로 본(또는 만든) 때의 gen */
const seen = new WeakMap<object, number>();

/** 탭이 가려졌다 (시험에서도 부른다) */
export function markHidden() {
  gen++;
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') markHidden();
  });
}

/** 방금 만든 캔버스: 이번 gen 에는 보지 않는다 */
function mark<T>(cv: T): T {
  if (cv && typeof cv === 'object') seen.set(cv, gen);
  return cv;
}
/** 가려졌다 돌아온 뒤 처음 보는 캔버스면 비었는지 본다 */
function wiped(cv: HTMLCanvasElement, blank: Blank): boolean {
  if (seen.get(cv) === gen) return false;
  seen.set(cv, gen);
  return blank(cv);
}

/** 읽기용 캔버스 (원본을 직접 getImageData 하면 크롬이 그 캔버스를 느린 CPU 그리기로 바꿀 수 있어 옮겨 읽는다 — gl-guard 와 같은 방법) */
let scratch: CanvasRenderingContext2D | null = null;
/** 캔버스가 비었나: 컨텍스트를 잃었거나 모든 점의 알파가 0 */
export function isBlank(cv: HTMLCanvasElement): boolean {
  if (!cv.width || !cv.height) return false;
  const g = cv.getContext('2d');
  if (!g) return false;
  const lost = (g as unknown as { isContextLost?: () => boolean }).isContextLost;
  if (lost && lost.call(g)) return true;
  scratch ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!scratch) return false;
  const s = scratch.canvas;
  s.width = cv.width;
  s.height = cv.height;
  try {
    scratch.drawImage(cv, 0, 0);
    const a = scratch.getImageData(0, 0, cv.width, cv.height).data;
    for (let i = 3; i < a.length; i += 4) if (a[i]) return false;
    return true;
  } catch {
    return false; // 못 읽는 캔버스는 그대로 쓴다
  } finally {
    s.width = s.height = 0; // 읽기용 메모리를 바로 놓는다
  }
}

/**
 * 비동기로 만드는 캔버스 캐시 (값이 null 이면 그대로 — '파일 없음'). 꺼낼 때 비어 버린 캔버스는 다시 만든다.
 * 같은 열쇠를 동시에 꺼내도 다시 만들기는 한 번이다.
 */
export function freshCache<T extends HTMLCanvasElement | null>(blank: Blank = isBlank) {
  const map = new Map<string, Promise<T>>();
  const refill = (key: string, make: () => Promise<T>) => {
    const q = make().then(mark);
    map.set(key, q);
    return q;
  };
  return (key: string, make: () => Promise<T>): Promise<T> => {
    const p = map.get(key);
    if (!p) return refill(key, make);
    return p.then((v) => {
      const now = map.get(key)!;
      if (now !== p) return now; // 그 사이 다른 쪽이 이미 다시 만들었다
      return v && wiped(v, blank) ? refill(key, make) : v;
    });
  };
}

/** 바로 만드는 캔버스 캐시 (2등신 결과처럼). 꺼낼 때 비어 버린 캔버스는 다시 만든다 */
export function freshSyncCache(blank: Blank = isBlank) {
  const map = new Map<string, HTMLCanvasElement>();
  return (key: string, make: () => HTMLCanvasElement): HTMLCanvasElement => {
    const v = map.get(key);
    if (v && !wiped(v, blank)) return v;
    const out = mark(make());
    map.set(key, out);
    return out;
  };
}
