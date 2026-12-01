// 판 바닥 40가지 (PRD 12-1): 기존 게임의 바닥 그림을 판마다 돌아가며 깐다. 꾸미기만 (규칙 · 서버 검증과 상관없음).
// 그림은 복사하지 않고 원래 게임 폴더(games/<게임>/public/art)에서 빌드할 때 가져온다 (import.meta.glob ?url:
// 개발 서버 · 빌드된 사이트 둘 다 같은 주소 규칙으로 동작하고, 원래 게임 그림이 바뀌면 다음 빌드에 같이 바뀐다).
// 바닥 = FLOOR_ORDER[(판 번호 − 1) % 40]. 판을 덧붙여도 그대로 이어서 돌아간다.

export interface Floor {
  /** 번호 (1~40) */
  id: number;
  name: string;
  /** 저장소 최상위에서 본 그림 경로 */
  file: string;
  /** 이어 깔 때 그림 한 장이 차지하는 칸 수 (도트 바닥은 1 = 16px 한 칸을 판 한 칸에) */
  tile: number;
  /** 도트 그림: 시아의탑 타일 줄의 칸 1번(FLOOR, 16px)을 잘라 image-rendering: pixelated 로 키운다 */
  pixel?: boolean;
  /** 캐릭터 발밑 그림자 진하기 (0~1) · 칸 밝음/어두움 번갈이 진하기 · 칸 테두리 진하기 (바닥마다 조절) */
  shadow: number;
  checker: number;
  grid: number;
}

const D = { shadow: 0.32, checker: 0.07, grid: 0.16 };
const f = (id: number, name: string, file: string, tile: number, o: Partial<Floor> = {}): Floor => ({ id, name, file, tile, ...D, ...o });
const tower = (id: number, name: string, sheet: string): Floor => f(id, name, `games/tower/public/art/${sheet}.png`, 1, { pixel: true, checker: 0.05, grid: 0.12 });

/** 바닥 40가지 (PRD 12-1 표 그대로) */
export const FLOORS: readonly Floor[] = [
  f(1, '열두길 1구역 · 쥐의 들판', 'games/twelve/public/art/floor-r01.png', 2.5),
  f(2, '열두길 2구역 · 소의 논밭', 'games/twelve/public/art/floor-r02.png', 2.5),
  f(3, '열두길 3구역 · 호랑이 고개', 'games/twelve/public/art/floor-r03.png', 2.5),
  f(4, '열두길 4구역 · 토끼의 달동산', 'games/twelve/public/art/floor-r04.png', 2.5),
  f(5, '열두길 5구역 · 용의 연못', 'games/twelve/public/art/floor-r05.png', 2.5),
  f(6, '열두길 6구역 · 뱀의 늪', 'games/twelve/public/art/floor-r06.png', 2.5),
  f(7, '열두길 7구역 · 말의 성문', 'games/twelve/public/art/floor-r07.png', 2.5),
  f(8, '열두길 8구역 · 양의 뜰', 'games/twelve/public/art/floor-r08.png', 2.5),
  f(9, '열두길 9구역 · 원숭이의 누각', 'games/twelve/public/art/floor-r09.png', 2.5),
  f(10, '열두길 10구역 · 닭의 새벽길', 'games/twelve/public/art/floor-r10.png', 2.5),
  f(11, '열두길 11구역 · 개의 삼도천', 'games/twelve/public/art/floor-r11.png', 2.5, { shadow: 0.45 }),
  f(12, '열두길 12구역 · 돼지의 염라전', 'games/twelve/public/art/floor-r12.png', 2.5, { shadow: 0.45 }),
  f(13, '들판 바닥', 'games/defense/public/art/tile-field.png', 3),
  f(14, '대숲 바닥', 'games/defense/public/art/tile-bamboo.png', 3),
  f(15, '궁궐 바닥', 'games/defense/public/art/tile-palace.png', 3),
  f(16, '저승 바닥', 'games/defense/public/art/tile-underworld.png', 3, { shadow: 0.45 }),
  f(17, '돌격대 들판 길', 'games/charge/public/art/road-field.png', 3),
  f(18, '돌격대 대숲 길', 'games/charge/public/art/road-bamboo.png', 3),
  f(19, '돌격대 궁궐 길', 'games/charge/public/art/road-palace.png', 3),
  f(20, '돌격대 저승 길', 'games/charge/public/art/road-underworld.png', 3, { shadow: 0.45 }),
  f(21, '에이스 바다', 'games/ace/public/art/floor-sea.png', 3),
  f(22, '에이스 구름', 'games/ace/public/art/floor-cloud.png', 3, { grid: 0.2 }),
  f(23, '에이스 성', 'games/ace/public/art/floor-castle.png', 3),
  f(24, '에이스 용암', 'games/ace/public/art/floor-lava.png', 3, { shadow: 0.45 }),
  f(25, '마을 잔디', 'games/village/public/art/tile-grass.png', 2.5),
  f(26, '마을 풀밭', 'games/village/public/art/tile-meadow.png', 2.5),
  f(27, '마을 마당 흙', 'games/village/public/art/tile-yard.png', 2.5),
  f(28, '마을 잠긴 땅', 'games/village/public/art/tile-locked.png', 2.5),
  f(29, '집사 방 마루', 'games/nyang/public/art/world/floor.webp', 3),
  f(30, '집사 다락 마루', 'games/nyang/public/art/world/attic-floor.webp', 3),
  tower(31, '탑 돌 바닥', 'tiles'),
  tower(32, '탑 이끼 바닥', 'tiles-moss'),
  tower(33, '탑 서리 바닥', 'tiles-frost'),
  tower(34, '탑 구름 바닥', 'tiles-cloud'),
  tower(35, '탑 불씨 바닥', 'tiles-ember'),
  tower(36, '탑 번개 바닥', 'tiles-thunder'),
  tower(37, '탑 은하 바닥', 'tiles-galaxy'),
  tower(38, '탑 꽃 바닥', 'tiles-flower'),
  tower(39, '탑 폭풍 바닥', 'tiles-storm'),
  tower(40, '탑 소원 바닥', 'tiles-wish'),
];

/** 판 1부터 돌아가는 바닥 순서 (같은 게임 그림이 이웃한 판에 연달아 나오지 않게 섞은 순서, PRD 12-1) */
export const FLOOR_ORDER: readonly number[] = [
  1, 31, 21, 2, 13, 32, 25, 3, 17, 33, 4, 22, 34, 5, 14, 26, 35, 29, 6, 18,
  7, 36, 23, 8, 15, 37, 27, 9, 19, 38, 10, 24, 39, 11, 16, 28, 40, 30, 12, 20,
];

/** 시아의탑 타일 줄에서 바닥(FLOOR = 칸 1번) 자리와 크기 (px) */
export const TOWER_TILE = 16, TOWER_FLOOR_INDEX = 1;

/** 그 판의 바닥 */
export const floorOf = (stage: number): Floor => {
  const i = ((Math.max(1, Math.floor(stage)) - 1) % FLOOR_ORDER.length + FLOOR_ORDER.length) % FLOOR_ORDER.length;
  return FLOORS[FLOOR_ORDER[i] - 1];
};

// 빌드할 때 원래 게임 폴더의 그림 주소를 받아 둔다 (글자 그대로 적어야 Vite 가 찾는다)
const URLS = import.meta.glob([
  '../../../twelve/public/art/floor-r*.png',
  '../../../defense/public/art/tile-field.png', '../../../defense/public/art/tile-bamboo.png',
  '../../../defense/public/art/tile-palace.png', '../../../defense/public/art/tile-underworld.png',
  '../../../charge/public/art/road-field.png', '../../../charge/public/art/road-bamboo.png',
  '../../../charge/public/art/road-palace.png', '../../../charge/public/art/road-underworld.png',
  '../../../ace/public/art/floor-sea.png', '../../../ace/public/art/floor-cloud.png',
  '../../../ace/public/art/floor-castle.png', '../../../ace/public/art/floor-lava.png',
  '../../../village/public/art/tile-grass.png', '../../../village/public/art/tile-meadow.png',
  '../../../village/public/art/tile-yard.png', '../../../village/public/art/tile-locked.png',
  '../../../nyang/public/art/world/floor.webp', '../../../nyang/public/art/world/attic-floor.webp',
  '../../../tower/public/art/tiles.png', '../../../tower/public/art/tiles-*.png',
], { query: '?url', import: 'default', eager: true }) as Record<string, string>;

/** 저장소 경로(games/…) → 빌드된 그림 주소 (없으면 null) */
export const urlOfFile = (file: string): string | null => URLS['../../../' + file.replace(/^games\//, '')] ?? null;

const cache = new Map<number, HTMLImageElement | null>();
const waiters = new Map<number, (() => void)[]>();
/**
 * 바닥 그림 (불러오는 중이거나 못 불러왔으면 null). 다 불러오면 onLoad 를 부른다 (판 그림을 다시 그리게).
 */
export function floorImage(fl: Floor, onLoad?: () => void): HTMLImageElement | null {
  const got = cache.get(fl.id);
  if (got !== undefined) {
    if (got && got.complete && got.naturalWidth) return got;
    // 아직 불러오는 중: 다 오면 이 그림도 다시 그리게
    if (got && onLoad) { const w = waiters.get(fl.id) ?? []; if (!w.includes(onLoad)) w.push(onLoad); waiters.set(fl.id, w); }
    return null;
  }
  const url = urlOfFile(fl.file);
  if (!url || typeof Image === 'undefined') { cache.set(fl.id, null); return null; }
  const im = new Image();
  cache.set(fl.id, im);
  if (onLoad) waiters.set(fl.id, [onLoad]);
  const done = () => { const w = waiters.get(fl.id) ?? []; waiters.delete(fl.id); for (const fn of w) fn(); };
  im.onload = done;
  im.onerror = () => { cache.set(fl.id, null); done(); };
  im.src = url;
  return null;
}
/** 다음 판 바닥을 미리 불러 둔다 */
export const preloadFloor = (stage: number) => { floorImage(floorOf(stage)); };

/**
 * 판 칸 전체(x0, y0 부터 w × h 칸, 칸 S)에 바닥을 깐다. 그림이 없으면 바닥마다 다른 색으로 대신.
 * 칸은 옅은 밝음 · 어두움 번갈이 + 가는 테두리로만 구별한다 (모든 바닥 같은 방식).
 */
export function paintFloor(x: CanvasRenderingContext2D, fl: Floor, x0: number, y0: number, w: number, h: number, S: number, onLoad?: () => void) {
  const im = floorImage(fl, onLoad);
  const W = w * S, H = h * S;
  x.save();
  x.beginPath(); x.rect(x0, y0, W, H); x.clip();
  if (im && fl.pixel) {
    x.imageSmoothingEnabled = false;
    const sx = TOWER_FLOOR_INDEX * TOWER_TILE;
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) x.drawImage(im, sx, 0, TOWER_TILE, TOWER_TILE, x0 + c * S, y0 + r * S, S + 0.5, S + 0.5);
    x.imageSmoothingEnabled = true;
  } else if (im) {
    const T = fl.tile * S, th = T * (im.naturalHeight / im.naturalWidth);
    for (let yy = 0; yy < H; yy += th) for (let xx = 0; xx < W; xx += T) x.drawImage(im, x0 + xx, y0 + yy, T + 0.5, th + 0.5);
  } else {
    x.fillStyle = `hsl(${(fl.id * 47) % 360} 35% 62%)`; x.fillRect(x0, y0, W, H);
  }
  // 칸 밝음 · 어두움 번갈이 + 가는 테두리
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    x.fillStyle = (r + c) % 2 ? `rgba(0,0,0,${fl.checker})` : `rgba(255,255,255,${fl.checker})`;
    x.fillRect(x0 + c * S, y0 + r * S, S, S);
  }
  x.strokeStyle = `rgba(42,26,16,${fl.grid})`; x.lineWidth = 1;
  x.beginPath();
  for (let c = 1; c < w; c++) { x.moveTo(x0 + c * S + 0.5, y0); x.lineTo(x0 + c * S + 0.5, y0 + H); }
  for (let r = 1; r < h; r++) { x.moveTo(x0, y0 + r * S + 0.5); x.lineTo(x0 + W, y0 + r * S + 0.5); }
  x.stroke();
  x.restore();
}
