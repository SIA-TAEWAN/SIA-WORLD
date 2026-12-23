// 판 그림 (움직이지 않는 것): 둘레 길(테마) · 판 바닥(floors.ts, 판마다) · 판 테두리 · 바위 · 바깥 장식.
// 캔버스 = 판 칸(w × h, 칸 S) 둘레에 폭 R 인 길. 판 칸 (c, r) 의 왼쪽 위 = (R + c·S, R + r·S).
// 조각(친구 줄) 은 app.ts 가 매 프레임 그 위에 그린다 (drawPiece).
import { heads, type Board, type Dir, type Piece } from '../rules.ts';
import { drawFriend, type Pose } from './art.ts';
import { paintFloor, type Floor } from './floors.ts';
import type { Theme } from './themes.ts';

type Ctx = CanvasRenderingContext2D;

/** 길 폭 (칸의 몇 배) */
export const ROAD = 0.9;
/** 대장 · 아기 그림 칸 크기 (칸의 몇 배): 보이는 몸이 대장 ≈ 칸 1.2배, 아기 ≈ 칸만큼 */
export const LEAD_SIZE = 1.36, BABY_SIZE = 1.12;
/** 발 위치: 칸 가운데에서 아래로 */
export const FOOT_Y = 0.34;

export interface Geo { S: number; R: number; W: number; H: number }
export const geoOf = (b: { w: number; h: number }, S: number): Geo => {
  const R = Math.round(S * ROAD);
  return { S, R, W: b.w * S + R * 2, H: b.h * S + R * 2 };
};

/** 길 · 바닥 · 테두리 · 바위 · 바깥 장식 (판 · 칸 크기 · 테마 · 그림이 바뀔 때만) */
export function paintStatic(x: Ctx, b: Board, g: Geo, th: Theme, fl: Floor, onLoad?: () => void) {
  const { S, R, W, H } = g;
  th.road(x, W, H, R, S);
  th.deco(x, W, H, R);
  // 판 그림자 + 바닥
  x.fillStyle = 'rgba(0,0,0,.22)'; x.fillRect(R + 2, R + 4, b.w * S, b.h * S);
  paintFloor(x, fl, R, R, b.w, b.h, S, onLoad);
  th.edge(x, R, R, b.w * S, b.h * S, S);
  b.rocks.forEach((cell, i) => th.rock(x, R + (cell % b.w + 0.5) * S, R + (Math.floor(cell / b.w) + 0.5) * S, S, i));
}

/** 방향 → [칸, 줄] 변화 */
export const VEC: Record<Dir, [number, number]> = { u: [0, -1], d: [0, 1], l: [-1, 0], r: [1, 0] };

/** 친구 한 마리의 그림 정보 (줄 안 k 번째) */
export interface Member { k: number; cell: number; lead: boolean; face: Dir | 'front' }
/** 조각의 친구들: 대장(머리) 칸 · 바라보는 쪽. 양쪽 줄은 양 끝이 대장, 가운데 아기는 앞을 본다 */
export function membersOf(p: Piece): Member[] {
  const hd = heads(p);
  return p.cells.map((cell, k) => {
    const h = hd.find(q => q.cell === cell);
    if (h) return { k, cell, lead: true, face: h.dir };
    return { k, cell, lead: false, face: p.dir === 'both' ? 'front' : p.dir };
  });
}

export interface PieceLook {
  /** 줄 전체가 dir 쪽으로 off 칸 옮겨짐 */
  dir?: Dir;
  off?: number;
  /** 모두 dir 을 바라봄 (나가는 중 · 부딪히러 가는 중) */
  turn?: boolean;
  /** 걷는 중 (걷기 A · B 번갈아) */
  walk?: boolean;
  /** 대장이 공격 칸 (부딪힘) */
  attack?: boolean;
  /** 들썩임 박자 (줄마다 어긋나게) */
  bobPhase?: number;
  /** 흔들림 (막은 쪽) */
  wobble?: number;
  /** 출발 폴짝 0~1 (발을 기준으로 위로 늘어난다) */
  hop?: number;
  alpha?: number;
}

/** 그릴 것 하나 (발 y 순서로 정렬해서 그린다) */
export interface Sprite { y: number; draw: () => void }

/** 조각 하나의 친구들을 그릴 목록에 넣는다 */
export function pushPiece(out: Sprite[], x: Ctx, b: Board, g: Geo, p: Piece, id: string, look: PieceLook, T: number, shadow: number) {
  const { S, R } = g;
  const [dx, dy] = look.dir ? VEC[look.dir] : [0, 0];
  const off = look.off ?? 0;
  const ms = membersOf(p);
  ms.forEach(m => {
    const face: Dir | 'front' = look.turn && look.dir ? look.dir : m.face;
    const step = look.walk ? Math.floor(T * 8 + m.k * 0.5) % 2 : -1;
    const frame: Pose['frame'] = look.attack && m.lead && (!look.dir || m.face === look.dir || p.dir !== 'both') ? 'attack' : step === 0 ? 'walkA' : step === 1 ? 'walkB' : 'stand';
    // 가만히 있을 때 살짝 들썩임 (줄마다 · 친구마다 박자 어긋나게)
    const bob = look.walk ? Math.abs(Math.sin(T * 14 + m.k)) * S * 0.04 : Math.max(0, Math.sin(T * 3.2 + (look.bobPhase ?? 0) + m.k * 0.7)) * S * 0.035;
    const wob = look.wobble ? Math.sin(T * 60) * look.wobble * S * 0.06 : 0;
    const cx = R + (m.cell % b.w + 0.5 + dx * off) * S + wob;
    const fy = R + (Math.floor(m.cell / b.w) + 0.5 + dy * off) * S + S * FOOT_Y;
    const size = S * (m.lead ? LEAD_SIZE : BABY_SIZE);
    const hop = look.hop ?? 0;
    out.push({ y: fy, draw: () => {
      if (!hop) { drawFriend(x, id, cx, fy - bob, size, { face, frame }, shadow, look.alpha ?? 1); return; }
      x.save(); x.translate(cx, fy); x.scale(1 - hop * 0.12, 1 + hop * 0.2); x.translate(-cx, -fy);
      drawFriend(x, id, cx, fy - bob - hop * S * 0.1, size, { face, frame }, shadow, look.alpha ?? 1);
      x.restore();
    } });
  });
}
