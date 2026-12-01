import { defineConfig, devices } from '@playwright/test';

// 배포할 모양 그대로 모은 _site/ (scripts/assemble-site.sh) 를 띄워 각 게임을 휴대폰 크기로 열어 본다.
// 사이트 폴더는 SITE_DIR 로 바꿀 수 있다.
const PORT = Number(process.env.E2E_PORT ?? 4173);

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
  projects: [{ name: 'phone', use: { browserName: 'chromium' } }],
  webServer: {
    command: `node serve.mjs ${process.env.SITE_DIR ?? '../_site'} ${PORT}`,
    url: `http://127.0.0.1:${PORT}/index.html`,
    reuseExistingServer: !process.env.CI,
    timeout: 20_000,
  },
});
