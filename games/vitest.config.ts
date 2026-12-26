import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
import { MAX_WORKERS, TEST_TIMEOUT } from '../scripts/vitest-load.ts';

// 규칙 엔진(supabase/functions/_shared/*.test.ts) 단위 테스트
export default defineConfig({
  test: {
    dir: fileURLToPath(new URL('../supabase/functions/_shared', import.meta.url)),
    include: ['**/*.test.ts'],
    // 무작위 수백 판 시험: 바쁜 컴퓨터에서도 깨지지 않게 — 제한 시간 · 한꺼번에 도는 수 (scripts/vitest-load.ts)
    testTimeout: TEST_TIMEOUT,
    maxWorkers: MAX_WORKERS,
  },
  server: { fs: { allow: ['..'] } },
});
