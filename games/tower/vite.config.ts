import type { Plugin } from 'vite';
import { configDefaults, defineConfig } from 'vitest/config';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TEST_TIMEOUT, quietRpcTimeout } from '../../scripts/vitest-load.ts';

/** HAPPY WORLD 저장소 최상위 (games/tower 에서 두 단계 위) */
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
 * 개발 서버를 배포와 같은 모양으로: 시아의탑은 /games/tower/, 나머지 주소(/index.html, /shared/...)는
 * HAPPY WORLD 최상위 파일을 그대로 보낸다. 그래서 로그인 화면·공통 모듈이 개발 중에도 똑같이 동작한다.
 */
function siaWorldDev(): Plugin {
  return {
    name: 'sia-world-dev',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
        if (path.startsWith('/games/tower/')) return next();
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

// 배포: https://<owner>.github.io/SIA-WORLD/games/tower/ (상대 경로로 빌드해서 어느 주소에 올려도 동작)
// 그림 주소 뒤에 붙이는 빌드 판본 (src/art/load.ts): 배포(GitHub Actions)에서는 커밋 해시, 그 밖에는 빌드 시각
const BUILD = (process.env.GITHUB_SHA ?? '').slice(0, 12) || Date.now().toString(36);

export default defineConfig(({ command }) => ({
  base: command === 'serve' ? '/games/tower/' : './',
  plugins: [siaWorldDev(), quietRpcTimeout()],
  define: { __TOWER_BUILD__: JSON.stringify(BUILD) },
  build: { chunkSizeWarningLimit: 2000 },
  // 봇이 실제로 층을 오르는 시험(한 파일 1~2분)은 GitHub 검사에서 시아의탑이 직접 바뀐 PR 에서만 돈다 (ci.yml SLOW_TESTS).
  // 내 컴퓨터의 npm test 는 늘 전부 돈다.
  // 시험: 바쁜 컴퓨터에서도 깨지지 않게 — 제한 시간 · vitest 의 잘못된 경보 (scripts/vitest-load.ts)
  test: {
    testTimeout: TEST_TIMEOUT,
    exclude: process.env.CI && !process.env.SLOW_TESTS
      ? [...configDefaults.exclude, 'tests/bot.test.ts', 'tests/climb*.test.ts', 'tests/novice.test.ts']
      : configDefaults.exclude,
  },
}));
