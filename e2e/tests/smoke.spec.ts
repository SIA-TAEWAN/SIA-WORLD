import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, type Page } from '@playwright/test';
import { GAMES } from './games';

/**
 * 게임마다 '배포된 모양 그대로' 열어서 확인한다.
 *  - 잡히지 않은 오류(pageerror) 0개
 *  - 우리 사이트 파일 요청이 404/500 으로 실패하지 않을 것 (CSS 변수 속 상대 url 같은 빌드에서만 생기는 문제)
 *  - 화면에 뭔가 그려질 것 (canvas 또는 보이는 버튼)
 *  - games.ts 에 start 가 있으면 시작 버튼을 눌러 몇 초 돌려 보고 다시 확인
 * Supabase 요청은 막는다 (운영 DB 에 닿지 않게). 대부분의 게임은 ?local=1 로 로그인 없이 돈다.
 */

// 어느 폴더에서 돌려도 같은 곳을 보도록 이 파일 기준 (e2e/tests → 저장소 맨 위)
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SITE = process.env.SITE_DIR ? path.resolve(process.env.SITE_DIR) : path.join(REPO, '_site');

const built = (dir: string) => fs.existsSync(path.join(SITE, 'games', dir, 'index.html'));

/**
 * 일부러 '있는지 물어보는' 요청 — 없으면 다른 것으로 대신한다.
 * 효과음(shared/sound.js: 파일이 없으면 ZzFX), 배경음(bgmTries: boss → main → common/main, 새 게임은 .gitkeep 만 있다)
 */
const OPTIONAL = [/^\/shared\/sounds\//, /^\/shared\/audio\/bgm\//];

async function watch(page: Page) {
  const errors: string[] = [];
  const broken: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e?.stack ?? e)));
  page.on('response', (r) => {
    const u = new URL(r.url());
    if (u.hostname === '127.0.0.1' && r.status() >= 400 && !OPTIONAL.some((re) => re.test(u.pathname))) broken.push(`${r.status()} ${u.pathname}`);
  });
  page.on('requestfailed', (r) => {
    const u = new URL(r.url());
    if (u.hostname === '127.0.0.1' && r.failure()?.errorText !== 'net::ERR_ABORTED') broken.push(`failed ${u.pathname}`);
  });
  // 운영 Supabase 에는 닿지 않는다 (HTTP 와 Realtime 웹소켓 모두). 막힌 요청은 '네트워크 오류'로 처리돼 화면이 알아서 다룬다.
  await page.route(/supabase\.co/, (r) => r.abort('internetdisconnected'));
  await page.routeWebSocket(/supabase\.co/, (ws) => ws.close());
  return { errors, broken };
}

/** 화면에 무언가 그려졌는지: 크기 있는 canvas, 또는 보이는 버튼/링크 */
async function somethingDrawn(page: Page) {
  return page.evaluate(() => {
    const big = (el: Element) => {
      const r = el.getBoundingClientRect();
      return r.width > 40 && r.height > 40;
    };
    if ([...document.querySelectorAll('canvas')].some(big)) return true;
    return [...document.querySelectorAll('button, a, [role=button]')].some((el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
    });
  });
}

test('모든 게임 패키지가 스모크 테스트 목록(games.ts)에 있다', () => {
  // games/<g>/package.json 이 있는 폴더 = 배포되는 게임. 맞고·카지노는 games/ 패키지 하나라 matgo · casino 로 본다
  const pkgs = fs.readdirSync(path.join(REPO, 'games')).filter((d) => fs.existsSync(path.join(REPO, 'games', d, 'package.json')));
  const listed = new Set(GAMES.map((g) => g.dir));
  expect(pkgs.filter((d) => !listed.has(d)), 'e2e/tests/games.ts 에 없는 게임').toEqual([]);
});

test('로비 (로그인 화면)', async ({ page }) => {
  const seen = await watch(page);
  await page.goto('/index.html');
  await page.waitForTimeout(2000);
  expect(await somethingDrawn(page), '로비 화면이 비어 있어요').toBe(true);
  expect(seen.errors, '잡히지 않은 오류').toEqual([]);
  expect(seen.broken, '실패한 사이트 파일 요청').toEqual([]);
});

// PR 검사: 이번에 빌드한 패키지 목록 (["games/tank", "games", …]) — 그 게임은 건너뛰면 안 된다
const REQUIRED: string[] = (() => { try { return JSON.parse(process.env.E2E_REQUIRE || '[]'); } catch { return []; } })();
const required = (dir: string) => REQUIRED.includes(dir === 'matgo' || dir === 'casino' ? 'games' : `games/${dir}`);

for (const g of GAMES) {
  test(`${g.name} (${g.dir})`, async ({ page }, info) => {
    // 배포(E2E_REQUIRE_ALL=1)에서는 모든 게임이 있어야 하고, PR 검사에서는 빌드한 게임만 본다
    if (process.env.E2E_REQUIRE_ALL || required(g.dir)) expect(built(g.dir), `${g.dir} 빌드 결과가 _site 에 없어요`).toBe(true);
    else test.skip(!built(g.dir), `${g.dir} 가 빌드돼 있지 않아요`);
    if (g.landscape) await page.setViewportSize({ width: 915, height: 412 });
    const seen = await watch(page);
    await page.goto(`/games/${g.dir}/${g.query ?? '?local=1'}`);
    await page.waitForLoadState('load');
    await page.waitForTimeout(g.settle ?? 2500);
    await info.attach('처음 화면', { body: await page.screenshot(), contentType: 'image/png' });
    expect(await somethingDrawn(page), '화면이 비어 있어요').toBe(true);
    expect(seen.errors, '잡히지 않은 오류 (처음 화면)').toEqual([]);

    for (const step of g.start ?? []) {
      const el = page.locator(step).first();
      await el.waitFor({ state: 'visible', timeout: 10_000 });
      await el.click();
      await page.waitForTimeout(600);
    }
    if (g.start?.length) {
      await page.waitForTimeout(g.play ?? 3000);
      await info.attach('시작한 뒤', { body: await page.screenshot(), contentType: 'image/png' });
      expect(seen.errors, '잡히지 않은 오류 (시작한 뒤)').toEqual([]);
    }
    expect(seen.broken, '실패한 사이트 파일 요청').toEqual([]);
  });
}
