import { beforeEach } from 'vitest';

/**
 * 봇 시험은 한 개에 몇 초씩 쉬지 않고(동기) 돈다. 시험 사이의 await 는 마이크로태스크라서 일꾼이 vitest 와 메시지를 주고받지 못하고,
 * 합계 60초를 넘기면 `[vitest-worker]: Timeout calling "onTaskUpdate"` 로 (시험은 다 통과해도) npm test 가 실패한다.
 * 시험마다 setTimeout 으로 이벤트 루프를 한 바퀴 돌려 RPC 답을 받게 한다. describe 안에서 부른다.
 */
export const yieldBetweenTests = (): void => {
  beforeEach(() => new Promise<void>(r => setTimeout(r, 0)));
};
