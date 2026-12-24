/**
 * 오래 걸리는 시뮬레이션 시험이 있는 패키지의 vitest 설정 조각. games/<게임>/vite.config.ts · games/vitest.config.ts 가 같이 쓴다.
 * 컴퓨터가 바쁠 때(여러 패키지를 한꺼번에 시험 · 다른 일이 CPU 를 쓰는 중) 혼자 돌리면 통과하는 시험이 깨지던 것을 막는다.
 * 시험이 확인하는 내용은 그대로다 — 얼마나 오래 걸려도 되는지와 몇 개를 한꺼번에 돌리는지만 정한다.
 */
import os from 'node:os';

/**
 * 시험 하나의 제한 시간. 시뮬레이션 시험은 기다림 없이 한 번에 도는 계산이라 vitest 가 중간에 멈추지 못한다:
 * 제한 시간은 멈춘 시험을 끊는 장치가 아니라 '다 돈 뒤에 느렸다고 실패로 적는' 값일 뿐이다.
 * 패키지 여덟 개를 한꺼번에 돌리면 혼자 1분쯤 걸리는 시험이 7~15분 걸리기도 한다 → 넉넉히 두고, 시험마다 따로 적던 30초 · 60초는 지웠다.
 */
export const TEST_TIMEOUT = 1_200_000;

/**
 * 시험 파일을 한꺼번에 도는 수. vitest 기본값은 코어 수 - 1 이라, 패키지 여럿을 같이 돌리면 코어의 몇 배가 한꺼번에 돈다.
 * GitHub 검사 기계(4코어 → 3)에서는 기본값과 같다. 시아의탑은 쓰지 않는다: 봇이 층을 오르는 파일이 많아 혼자 돌릴 때 두 배 가까이 느려진다.
 */
export const MAX_WORKERS = Math.max(1, Math.min(4, os.availableParallelism() - 1));

const RPC_TIMEOUT = /\[vitest-worker\]: Timeout calling "onTaskUpdate"/;

/**
 * 시험은 다 통과했는데 `[vitest-worker]: Timeout calling "onTaskUpdate"` 한 줄 때문에 npm test 가 1 로 끝나던 것을 막는다.
 *
 * 까닭 (vitest 3.2): 시험을 도는 쪽은 진행 상황을 보내고 답을 60초 기다린다 (바꿀 수 있는 설정이 없다).
 * 기다림 없이 60초 넘게 도는 시험이 그 사이에 시작되면, 답은 이미 와 있어도 읽지 못한 채 60초 타이머가 먼저 터진다
 * (Node 는 밀린 타이머를 받은 메시지보다 먼저 처리한다). 보낸 진행 상황은 이미 전해졌고 시험 결과도 그대로 집계된다 —
 * 잘못된 경보다. 이 한 가지 오류만 버리고 (버렸다고 한 줄 알린다), 다른 잡히지 않은 오류는 그대로 실패로 남긴다.
 */
export function quietRpcTimeout() {
  return {
    name: 'sia-quiet-rpc-timeout',
    configureVitest({ vitest }: { vitest: { state: { catchError(err: unknown, type: string): void } } }) {
      const state = vitest.state;
      const real = state.catchError.bind(state);
      let told = false;
      state.catchError = (err, type) => {
        if (RPC_TIMEOUT.test(String((err as { message?: unknown } | null)?.message ?? err))) {
          if (!told) console.warn('\n[시험 설정] 60초 넘게 도는 시험 때문에 생긴 vitest 진행 알림 시간 초과는 무시했어요 (scripts/vitest-load.ts)');
          told = true;
          return;
        }
        real(err, type);
      };
    },
  };
}
