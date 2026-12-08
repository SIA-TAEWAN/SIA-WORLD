/**
 * 시아요괴행 카메라 (화면 · 판 공용). 판(sim.ts)이 틱마다 s.cx · s.cy 를 이 함수로 옮긴다 — 요괴가 깨어나는 범위가
 * 카메라에 달려 있어서 화면도 같은 값을 그대로 쓴다 (넓은 폰은 VIEW_W 창 밖 = 지나온 길 · 어둡게, 앞은 더 보이지 않는다).
 *   가로: 플레이어가 창 왼쪽에서 CAMERA.left ~ right px 사이에 있게. 맵 양 끝에서 멈춤.
 *   보스 방 (ROOM_W 1280 > 창 896): 잠기면 플레이어와 보스의 가운데가 창 가운데에 오도록 (방 안으로 자름) lockSpeed px/틱 씩
 *     다가간다. 플레이어는 늘 창 가장자리에서 lockEdge px 안쪽. 보스가 창 밖이면 화면이 가장자리에 표시를 그린다 (scene.ts).
 *   세로: 맵이 VIEW_H 보다 낮으면 바닥에 맞춤 (위가 조금 빔). 높으면 서 있을 때 발이 top ~ bottom 사이에 오도록 천천히,
 *     공중에서는 airTop ~ airBottom 을 넘을 때만 따라간다 (점프로 화면이 흔들리지 않게).
 */
import { CAMERA, VIEW_H, VIEW_W } from './config.ts';
import type { World } from './map.ts';

export interface Cam { x: number; y: number }

const clampX = (w: World, x: number) => Math.max(0, Math.min(w.wpx - VIEW_W, x));
const clampY = (w: World, y: number) => (w.hpx <= VIEW_H ? w.hpx - VIEW_H : Math.max(0, Math.min(w.hpx - VIEW_H, y)));

/** 플레이어 (px) 가 처음 보일 때의 카메라 (발이 세로 따라가기 범위의 아래 끝 = 땅에 서 있을 때 자리) */
export function cameraStart(w: World, px: number, py: number): Cam {
  return { x: clampX(w, px - CAMERA.left), y: clampY(w, py - CAMERA.bottom) };
}

/** 보스 방에서 카메라가 가려는 x */
function lockTarget(w: World, px: number, bx: number): number {
  const room = w.room!;
  const mid = bx >= 0 ? Math.floor((px + bx) / 2) : px;
  let x = mid - VIEW_W / 2;
  x = Math.max(px - (VIEW_W - CAMERA.lockEdge), Math.min(px - CAMERA.lockEdge, x));
  return Math.max(room.x0, Math.min(Math.max(room.x0, room.x1 - VIEW_W), x));
}

/** 한 틱 따라가기. locked = 보스 방에 잠김, bx = 보스 x (px, 없으면 -1), grounded = 땅 · 사다리 위 */
export function followCamera(w: World, cam: Cam, px: number, py: number, locked: boolean, bx = -1, grounded = true): void {
  if (locked && w.room) {
    const d = lockTarget(w, px, bx) - cam.x;
    cam.x += Math.max(-CAMERA.lockSpeed, Math.min(CAMERA.lockSpeed, d));
    // 플레이어는 늘 창 안쪽
    cam.x = Math.max(px - (VIEW_W - CAMERA.lockEdge), Math.min(px - CAMERA.lockEdge, cam.x));
    // 그래도 방 밖은 보이지 않게 (방 안이 먼저: 왼쪽 벽에 붙으면 플레이어가 lockEdge 보다 가장자리에 올 수 있다)
    const room = w.room;
    cam.x = Math.max(room.x0, Math.min(Math.max(room.x0, room.x1 - VIEW_W), cam.x));
    cam.x = clampX(w, cam.x);
  } else {
    if (px - cam.x > CAMERA.right) cam.x = px - CAMERA.right;
    else if (px - cam.x < CAMERA.left) cam.x = px - CAMERA.left;
    cam.x = clampX(w, cam.x);
  }
  if (grounded) {
    // 서 있을 때만 천천히 맞춘다 (점프 · 떨어지는 중에는 그대로 → 2층에서 뛰어도 1층이 화면 밖으로 밀리지 않는다)
    let ty = cam.y;
    if (py - ty > CAMERA.bottom) ty = py - CAMERA.bottom;
    else if (py - ty < CAMERA.top) ty = py - CAMERA.top;
    ty = clampY(w, ty);
    cam.y += Math.max(-CAMERA.ySpeed, Math.min(CAMERA.ySpeed, ty - cam.y));
  }
  if (py - cam.y > CAMERA.airBottom) cam.y = py - CAMERA.airBottom;
  else if (py - cam.y < CAMERA.airTop) cam.y = py - CAMERA.airTop;
  cam.y = clampY(w, cam.y);
}
