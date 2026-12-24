/**
 * 뼈대 자료를 적어 두는 곳. games/hduel/src/board/looks.ts 가 부르는 registerRigs 를 빌드 설정 (vite.config.ts 의 lazyPhaser) 이
 * 이 파일로 돌린다 — 진짜 registerRigs 는 Phaser 를 끌고 오는 games/idle/src/battle/rig.ts 에 있고, 그것은 전투 묶음과 함께 나중에 온다.
 * 전투 화면 (scene.ts) 이 올 때 여기 쌓인 것을 진짜에게 넘긴다.
 */
const queue: unknown[] = [];
export function registerRigs(extra: unknown): void { queue.push(extra); }
/** 쌓인 것을 꺼낸다 (한 번 꺼내면 비워진다) */
export const pendingRigs = (): unknown[] => queue.splice(0);
