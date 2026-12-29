import { defineConfig, devices } from '@playwright/test';
import { GAMES } from './tests/games';

// 배포할 모양 그대로 모은 _site/ (scripts/assemble-site.sh) 를 띄워 각 게임을 휴대폰 크기로 열어 본다.
// 사이트 폴더는 SITE_DIR 로 바꿀 수 있다.
const PORT = Number(process.env.E2E_PORT ?? 4173);

// 묶음(project)이 다르면 브라우저도 다르다: own 게임은 저마다 제 묶음에서 돌고, 나머지는 모두 phone 에서 돈다
const OWN = GAMES.filter((g) => g.own).map((g) => ({ dir: g.dir, only: new RegExp(`\\(${g.dir}\\)`) }));

export default defineConfig({
  testDir: 'tests',
  timeout: 60_000,
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  retries: 0, // 한 번 실패한 화면 오류를 재시도로 숨기지 않는다
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    ...devices['Pixel 7'],
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'phone', use: { browserName: 'chromium' }, grepInvert: OWN.map((o) => o.only) },
    ...OWN.map((o) => ({ name: `phone-${o.dir}`, use: { browserName: 'chromium' as const }, grep: o.only })),
  ],
  webServer: {
    command: `node serve.mjs ${process.env.SITE_DIR ?? '../_site'} ${PORT}`,
    url: `http://127.0.0.1:${PORT}/index.html`,
    reuseExistingServer: !process.env.CI,
    timeout: 20_000,
  },
});
