/**
 * 시아요괴행 카메라 (화면 · 판 공용). 판(sim.ts)이 틱마다 s.cx · s.cy 를 이 함수로 옮긴다 — 요괴가 깨어나는 범위가
 * 카메라에 달려 있어서 화면도 같은 값을 그대로 쓴다 (넓은 폰은 1280 창 밖 = 지나온 길 · 어둡게, 앞은 더 보이지 않는다).
 *   가로: 플레이어가 창 왼쪽에서 CAMERA.left ~ right px 사이에 있게. 맵 양 끝에서 멈춤.
 *   보스 방: 잠기면 창이 방 왼쪽(room.x0)으로 lockSpeed px/틱 씩 다가가 멈춘다.
 *   세로: 맵이 720 보다 낮으면 바닥에 맞춤 (위가 조금 빔). 높은 맵(5맵 세로 구간)은 top ~ bottom 사이에 있게 따라간다.
 */
import { CAMERA, VIEW_H, VIEW_W } from './config.ts';
import type { World } from './map.ts';

export interface Cam { x: number; y: number }

const clampX = (w: World, x: number) => Math.max(0, Math.min(w.wpx - VIEW_W, x));
const clampY = (w: World, y: number) => (w.hpx <= VIEW_H ? w.hpx - VIEW_H : Math.max(0, Math.min(w.hpx - VIEW_H, y)));

/** 플레이어 (px) 가 처음 보일 때의 카메라 */
export function cameraStart(w: World, px: number, py: number): Cam {
  return { x: clampX(w, px - CAMERA.left), y: clampY(w, py - Math.floor((CAMERA.top + CAMERA.bottom) / 2)) };
}

/** 한 틱 따라가기. locked = 보스 방에 잠김 */
export function followCamera(w: World, cam: Cam, px: number, py: number, locked: boolean): void {
  if (locked && w.room) {
    const d = w.room.x0 - cam.x;
    cam.x += Math.max(-CAMERA.lockSpeed, Math.min(CAMERA.lockSpeed, d));
  } else {
    if (px - cam.x > CAMERA.right) cam.x = px - CAMERA.right;
    else if (px - cam.x < CAMERA.left) cam.x = px - CAMERA.left;
    cam.x = clampX(w, cam.x);
  }
  if (py - cam.y > CAMERA.bottom) cam.y = py - CAMERA.bottom;
  else if (py - cam.y < CAMERA.top) cam.y = py - CAMERA.top;
  cam.y = clampY(w, cam.y);
}
