import { defineConfig, normalizePath, type Plugin } from 'vite';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * HAPPY WORLD 저장소 최상위 (games/hsummon 에서 두 단계 위). import.meta.url 이 아니라 이 설정 파일이 있는 곳(process.cwd 가 아닌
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
 * 개발 서버를 배포와 같은 모양으로: 해피소환사는 /games/hsummon/, 나머지 주소(/index.html, /shared/...)는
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
        if (path.startsWith('/games/hsummon/')) return next();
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

/**
 * 첫 화면을 가볍게: Phaser (약 1.2 MB) 는 전투 화면 (src/battle/scene.ts) 과 함께 따로 묶여, 첫 전투 전에 뒤에서 받는다 (src/ui/fight.ts 의 loadScene).
 * 걸림돌은 하나 — 그림 주소를 주는 games/hduel/src/board/looks.ts 가 뼈대 (games/idle/src/battle/rig.ts → phaser) 의 registerRigs 를 부른다.
 * 그 한 줄만 이 게임의 src/battle/rig-queue.ts 로 돌려 적어 두었다가, 전투 묶음이 올 때 진짜 registerRigs 에 넘긴다 (scene.ts 맨 위).
 * looks.ts 가 rig.ts 에서 다른 것을 더 가져오게 되면 빌드가 '없는 export' 로 멈추고, 그래도 Phaser 가 첫 묶음에 들어가면 아래 검사가 멈춘다.
 */
function lazyPhaser(): Plugin {
  let stub = '';
  return {
    name: 'hsummon-lazy-phaser',
    enforce: 'pre',
    configResolved(c) { stub = normalizePath(resolve(c.root, 'src/battle/rig-queue.ts')); },
    resolveId(source, importer) {
      if (importer && /\/hduel\/src\/board\/looks\.ts$/.test(normalizePath(importer.split('?')[0])) && /idle\/src\/battle\/rig(\.ts)?$/.test(source)) return stub;
      return null;
    },
    generateBundle(_o, bundle) {
      const seen = new Set<string>();
      const walk = (name: string): void => {
        const c = bundle[name];
        if (!c || c.type !== 'chunk' || seen.has(name)) return;
        seen.add(name);
        if (Object.keys(c.modules).some((id) => /\/node_modules\/phaser\//.test(normalizePath(id)))) this.error(`Phaser 가 첫 화면 묶음 (${name}) 에 들어갔어요 — vite.config.ts 의 lazyPhaser 를 보세요`);
        c.imports.forEach(walk);
      };
      for (const [name, c] of Object.entries(bundle)) if (c.type === 'chunk' && c.isEntry) walk(name);
    },
  };
}

/**
 * public/ 의 그림 · 소리는 코드가 import.meta.glob 으로 가져가 해시 붙은 파일 (assets/) 로 나간다 → public 을 통째로 또 복사하면 같은 파일이 두 번 실린다.
 * 그래서 복사는 끄고 (build.copyPublicDir: false), 주소가 정해져 있어야 하는 것만 그 자리에 둔다: 불러오는 화면의 키 그림 (index.html 의 인라인 CSS · KEY_PIC) 과 파비콘.
 */
const FIXED_PUBLIC = ['art/ui/key.webp', 'art/ui/gacha.webp'];
function fixedPublic(): Plugin {
  let root = '';
  return {
    name: 'hsummon-fixed-public',
    apply: 'build',
    configResolved(c) { root = c.root; },
    generateBundle() {
      for (const f of FIXED_PUBLIC) this.emitFile({ type: 'asset', fileName: f, source: readFileSync(resolve(root, 'public', f)) });
    },
    // 굵은 글꼴은 첫 화면이 기다리는 것 (main.ts) → 스크립트와 나란히 받게 미리 알린다
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const font = Object.keys(ctx.bundle ?? {}).find((f) => /Pretendard-Bold-[\w-]+\.woff2$/.test(f));
        return font ? [{ tag: 'link', attrs: { rel: 'preload', as: 'font', type: 'font/woff2', href: './' + font, crossorigin: '' }, injectTo: 'head' }] : [];
      },
    },
  };
}

// 배포: https://<owner>.github.io/SIA-WORLD/games/hsummon/ (상대 경로로 빌드해서 어느 주소에 올려도 동작)
export default defineConfig(({ command }) => ({
  base: command === 'serve' ? '/games/hsummon/' : './',
  plugins: [siaWorldDev(), lazyPhaser(), fixedPublic()],
  // 기사 뼈대(games/idle/src/battle/rig.ts)를 가져다 쓴다: 그 파일의 phaser 도 이 패키지 것으로 (CI 는 패키지마다 따로 설치한다)
  resolve: { dedupe: ['phaser'] },
  // 규칙은 supabase/functions/_shared/hsummon 에 있다 (서버와 같이 쓴다) → 저장소 최상위까지 읽게 한다
  server: { fs: { allow: [worldOf(fileURLToPath(new URL('.', import.meta.url))), worldOf(process.cwd())] } },
  // 소리는 JS 에 base64 로 박지 않는다 (작은 mp3 스무 개가 71 kB 를 차지하던 것). 4 kB 가 안 되는 아이콘 그림은 그대로 박는다 (요청이 줄어든다)
  build: { chunkSizeWarningLimit: 2000, copyPublicDir: false, assetsInlineLimit: (file: string) => (/\.mp3$/.test(file) ? false : undefined) },
  test: { testTimeout: 60_000 },
}));
