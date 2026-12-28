import { defineConfig, type Plugin } from 'vite';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';

/**
 * HAPPY WORLD 저장소 최상위 (games/ebell 에서 두 단계 위). import.meta.url 이 아니라 이 설정 파일이 있는 곳(process.cwd 가 아닌
 * vite 가 아는 패키지 폴더)에서 센다: vite 가 설정을 node_modules/.vite-temp 로 묶어 돌리면 import.meta.url 이 그쪽을 가리켜
 * /shared/*.js 를 못 찾고(소리·PWA 스크립트 404) 게임 HTML 을 대신 돌려주던 것.
 */
const worldOf = (root: string) => resolve(root, '../..');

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
 * 개발 서버를 배포와 같은 모양으로: 멈춘 종은 /games/ebell/, 나머지 주소(/index.html, /shared/...)는
 * HAPPY WORLD 최상위 파일을 그대로 보낸다. 그래서 로그인 화면·공통 모듈이 개발 중에도 똑같이 동작한다.
 */
function siaWorldDev(): Plugin {
  return {
    name: 'sia-world-dev',
    apply: 'serve',
    configureServer(server) {
      const WORLD = worldOf(server.config.root);
      server.middlewares.use(async (req, res, next) => {
        const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
        if (path.startsWith('/games/ebell/')) return next();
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

// 배포: https://<owner>.github.io/SIA-WORLD/games/ebell/ (상대 경로로 빌드해서 어느 주소에 올려도 동작)
export default defineConfig(({ command }) => ({
  base: command === 'serve' ? '/games/ebell/' : './',
  plugins: [siaWorldDev()],
  // 던전의 그래픽 코드도 이 패키지의 three 를 쓴다 (던전 패키지는 따로 설치하지 않는다)
  resolve: { alias: [{ find: /^three(\/.*)?$/, replacement: resolve(process.cwd(), 'node_modules/three') + '$1' }], dedupe: ['three'] },
  // 전용 곡(shared/audio/bgm/ebell/main.mp3)이 아직 없으면 엘리멘탈 나이츠: 원소의 심연 곡을 튼다. 파일을 넣고 다시 빌드하면 저절로 바뀐다
  // 시대 · 엔딩 곡(shared/audio/bgm/ebell/<곡>/main.mp3)은 있는 것만 튼다 (없는 곡은 main · boss 로)
  define: { __OWN_BGM__: JSON.stringify(existsSync(resolve(worldOf(process.cwd()), 'shared/audio/bgm/ebell/main.mp3'))), __BGM_KEYS__: JSON.stringify(['past', 'future', 'still', 'last', 'end'].filter((k) => existsSync(resolve(worldOf(process.cwd()), 'shared/audio/bgm/ebell', k, 'main.mp3')))) },

  // 모델 · 그래픽 코드는 games/edungeon 것을 같이 쓴다 → 저장소 최상위까지 읽게 한다
  server: { fs: { allow: [worldOf(process.cwd())] } },
  // 소리는 JS 에 base64 로 박지 않는다
  build: { chunkSizeWarningLimit: 2000, assetsInlineLimit: (file: string) => (/\.mp3$/.test(file) ? false : undefined) },
  test: { testTimeout: 60_000 },
}));
