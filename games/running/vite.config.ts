/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAX_WORKERS, TEST_TIMEOUT, quietRpcTimeout } from '../../scripts/vitest-load.ts';

/** HAPPY WORLD 저장소 최상위 (games/running 에서 두 단계 위) */
const WORLD = fileURLToPath(new URL('../..', import.meta.url));

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
};

/**
 * 개발 서버를 배포와 같은 모양으로: 시아레이스는 /games/running/, 나머지 주소(/index.html, /shared/...)는
 * HAPPY WORLD 최상위 파일을 그대로 보낸다. 그래서 로그인 화면·공통 모듈이 개발 중에도 똑같이 동작한다.
 */
function siaWorldDev(): Plugin {
  return {
    name: 'sia-world-dev',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
        if (path.startsWith('/games/running/')) return next();
        const file = resolve(WORLD, `.${path.endsWith('/') ? `${path}index.html` : path}`);
        if (!file.startsWith(resolve(WORLD) + sep)) return next();
        try {
          const body = await readFile(file);
          res.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream');
          res.end(body);
        } catch {
          next();
        }
      });
    },
  };
}

// 배포: https://<owner>.github.io/SIA-WORLD/games/running/ (상대 경로로 빌드해서 어느 주소에 올려도 동작)
export default defineConfig(({ command }) => ({
  base: command === 'serve' ? '/games/running/' : './',
  plugins: [siaWorldDev(), quietRpcTimeout()],
  // 규칙(달리기 계산 · 트랙 · 검증)은 supabase/functions/_shared/race 에 있다 (서버 race-finish 와 같이 쓴다) → 저장소 최상위까지 읽게 한다
  server: { fs: { allow: [WORLD, resolve(process.cwd(), '../..')] } },
  build: { chunkSizeWarningLimit: 2000 },
  // 시험: 바쁜 컴퓨터에서도 깨지지 않게 — 제한 시간 · 한꺼번에 도는 수 · vitest 의 잘못된 경보 (scripts/vitest-load.ts)
  test: { testTimeout: TEST_TIMEOUT, maxWorkers: MAX_WORKERS },
}));
