/** pg-expect.ts · pg-action-check.ts 가 같이 쓰는 정해진 id (pg-expect.ts 를 import 하면 그 스크립트가 돌기 때문에 따로 둔다) */
export const HALL = { a: '00000000-0000-4000-8000-0000000000a1', m: '00000000-0000-4000-8000-0000000000a2' } as const;
/** 없는 건물 · 없는 마을 (모양은 uuid) */
export const NO_ID = '00000000-0000-4000-8000-00000000dead';
/** 사용자 id 자리 (a · m 자신, 칭찬받는 이웃 b) — pg-action-check.ts 가 실제 사용자 id 로 바꾼다 */
export const ME = { a: '00000000-0000-4000-8000-0000000000e1', m: '00000000-0000-4000-8000-0000000000e2' } as const;
export const B = '00000000-0000-4000-8000-0000000000eb';
/** 하루 칭찬 수를 채울 이웃 다섯 (pg-action-check.ts 가 마을을 만들어 둔다) */
export const NEIGHBORS = [1, 2, 3, 4, 5].map((i) => `00000000-0000-4000-8000-0000000000c${i}`);
