import { defineConfig, type Plugin } from 'vite';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** HAPPY WORLD 저장소 최상위 (games/card 에서 두 단계 위) */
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
 * 개발 서버를 배포와 같은 모양으로: 시아카드배틀은 /games/card/, 나머지 주소(/index.html, /shared/...)는
 * HAPPY WORLD 최상위 파일을 그대로 보낸다. 그래서 로그인 화면·공통 모듈이 개발 중에도 똑같이 동작한다.
 */
function siaWorldDev(): Plugin {
  return {
    name: 'sia-world-dev',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
        if (path.startsWith('/games/card/')) return next();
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

// 배포: https://<owner>.github.io/SIA-WORLD/games/card/ (상대 경로로 빌드해서 어느 주소에 올려도 동작)
// 그림 주소 뒤에 붙이는 빌드 판본 (src/art/load.ts): 배포(GitHub Actions)에서는 커밋 해시, 그 밖에는 빌드 시각
const BUILD = (process.env.GITHUB_SHA ?? '').slice(0, 12) || Date.now().toString(36);

// 전투 화면(캔버스)에 그리는 한글 — Jua 글꼴의 글자 범위 파일을 미리 받는 데 쓴다 (src/main.ts)
const CANVAS_SRC = [
  'src/scenes/BattleScene.ts',
  '../../supabase/functions/_shared/card/text.ts',
  ...['cards', 'enemies', 'relics', 'potions', 'heroes'].map((n) => `../../supabase/functions/_shared/card/data/${n}.ts`),
];
const CANVAS_CHARS = [
  ...new Set(CANVAS_SRC.map((f) => readFileSync(fileURLToPath(new URL(f, import.meta.url)), 'utf8')).join('').match(/[\uac00-\ud7a3]/g) ?? []),
].join('');

export default defineConfig(({ command }) => ({
  base: command === 'serve' ? '/games/card/' : './',
  plugins: [siaWorldDev()],
  define: { __CARD_BUILD__: JSON.stringify(BUILD), __CARD_CANVAS_CHARS__: JSON.stringify(CANVAS_CHARS) },
  build: { chunkSizeWarningLimit: 2000 },
}));
