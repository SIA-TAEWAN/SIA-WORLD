import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, type Page } from '@playwright/test';

/**
 * 시아벽바둑 빠른 대전 (⚡): 테스트 모드(?local=1)의 봇 상대(&bot=1)와 배포된 모양 그대로 한 바퀴.
 *  - 홈의 ⚡ 빠른 대전 단추 안에 내 실력 점수가 있다
 *  - 처음 하는 사람은 규칙 안내를 먼저 본다 → 상대 찾기 화면 → 봇과 짝이 되어 판이 시작된다 (⚡ 표시)
 *  - 상대가 나가면 결과 창에 실력 점수 줄(1000 → 1016 +16)과 [다른 상대 찾기] 단추가 나온다
 *  - ⚡ 다른 상대 찾기 → 다시 찾기 화면 → 그만 찾기 → 홈의 실력 점수가 바뀌어 있다
 *  - 찾다가 그만두면 홈으로 돌아온다 · 판에서 나가면 진 것으로 쳐서 점수가 내려간다 (1000 → 984)
 * 짝짓기 · 점수 규칙 자체는 games/wall/tests/server.test.ts 와 games/wall/scripts/pg-check.ts 가 본다.
 * 테스트 모드의 기록에는 20초 규칙이 없어서 (SQL 에만 있다) 바로 끝난 판도 점수가 바뀐다.
 */
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SITE = process.env.SITE_DIR ? path.resolve(process.env.SITE_DIR) : path.join(REPO, '_site');
const built = fs.existsSync(path.join(SITE, 'games', 'wall', 'index.html'));

async function open(page: Page, query: string) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e?.stack ?? e)));
  // 운영 Supabase 에는 닿지 않는다
  await page.route(/supabase\.co/, (r) => r.abort('internetdisconnected'));
  await page.routeWebSocket(/supabase\.co/, (ws) => ws.close());
  await page.goto(`/games/wall/?local=1&${query}`);
  await expect(page.locator('#quick')).toBeVisible();
  return errors;
}

test.describe('시아벽바둑 빠른 대전', () => {
  test.skip(!built, '벽바둑 빌드가 _site 에 없어요 (games/wall 을 빌드하고 scripts/assemble-site.sh)');

  test('찾기 → 봇과 짝 → 상대가 나감 → 결과에 실력 점수 → 다른 상대 찾기 → 그만 찾기 → 홈의 점수', async ({ page }) => {
    const errors = await open(page, 'bot=1&botquit=1500');
    // 내 실력 점수는 빠른 대전 단추 안에 (처음에는 1000)
    await expect(page.locator('#qrate')).toHaveText('내 실력 점수 🥉 청동 1000');

    // 처음 하는 사람: 규칙 안내가 먼저
    await page.click('#quick');
    await expect(page.locator('#coachGo')).toBeVisible();
    await page.click('#coachGo');
    await expect(page.locator('.screen.quick')).toBeVisible();
    await expect(page.locator('#qopp')).toHaveText('찾는 중…');
    await expect(page.locator('.screen.quick .rules')).toContainText('실력 점수');

    // 봇과 짝이 되어 판이 시작된다
    await expect(page.locator('.screen.game svg.board')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.tag.quick')).toHaveText('⚡ 빠른 대전');

    // 내가 먼저면 말을 하나 놓는다 (상대 차례가 되어야 화면이 판을 다시 읽는다 — 테스트 모드에는 알림이 없다).
    // 봇은 판이 시작되고 1.5초 뒤에 나간다
    const result = page.locator('.result-wrap .result');
    const can = page.locator('svg.board rect.cell.can').first();
    await expect(can.or(result)).toBeVisible({ timeout: 10_000 });
    if (!(await result.isVisible())) await can.click({ force: true });

    await expect(result).toBeVisible({ timeout: 15_000 });
    await expect(result.locator('.ribbon')).toHaveText('이겼어요!');
    await expect(result.locator('.why')).toHaveText('상대가 나갔어요');
    const line = result.locator('#resRate .rate');
    await expect(line).toHaveClass(/\bup\b/);
    await expect(line).toContainText('실력 점수 1000 → 1016');
    await expect(line).toContainText('+16');
    await expect(line).toContainText('청동');
    await expect(result.locator('#requeue')).toHaveText('⚡ 다른 상대 찾기');
    // 창이 길어도 잘리지 않는다: 맨 아래 줄까지 스크롤해서 볼 수 있다
    await result.locator('#see').scrollIntoViewIfNeeded();
    await expect(result.locator('#see')).toBeInViewport({ ratio: 1 });

    // 다른 상대 찾기 → 다시 찾는 화면 (이번에는 규칙 안내 없이 바로)
    await result.locator('#requeue').click();
    await expect(page.locator('.screen.quick')).toBeVisible();
    await expect(page.locator('#coachGo')).toHaveCount(0);

    // 그만 찾기 → 홈: 점수가 바뀌어 있다
    await page.click('#out');
    await expect(page.locator('#quick')).toBeVisible();
    await expect(page.locator('#qrate')).toHaveText('내 실력 점수 🥉 청동 1016 · 1판');
    expect(errors).toEqual([]);
  });

  test('찾다가 그만두면 홈으로 · 판에서 나가면 진 것으로 쳐서 점수가 내려간다', async ({ page }) => {
    const errors = await open(page, 'bot=1');
    // 규칙 안내를 이미 본 사람
    await page.evaluate(() => localStorage.setItem('siawall:coached', '1'));
    await page.click('#quick');
    await expect(page.locator('.screen.quick')).toBeVisible();
    await expect(page.locator('#coachGo')).toHaveCount(0);
    // 봇이 들어오기 전에 그만둔다: 홈으로 돌아오고 하던 판이 없다
    await page.click('#out');
    await expect(page.locator('#quick')).toBeVisible();
    await expect(page.locator('.room-item.resume')).toHaveCount(0);
    await expect(page.locator('#qrate')).toHaveText('내 실력 점수 🥉 청동 1000');

    // 다시 찾아서 판이 시작되면 나간다 (나가기 안내에 점수 이야기가 있다)
    await page.click('#quick');
    await expect(page.locator('.screen.game svg.board')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.tag.quick')).toBeVisible();
    await page.click('#leave');
    await expect(page.locator('.sheet')).toContainText('실력 점수도 내려가요');
    await page.click('.sheet #yes');

    // 홈: 진 판으로 점수가 내려가 있다 (1000 → 984 = 돌)
    await expect(page.locator('#quick')).toBeVisible();
    await expect(page.locator('#qrate')).toHaveText('내 실력 점수 🪨 돌 984 · 1판');
    await expect(page.locator('.stat.lose b')).toHaveText('1');
    expect(errors).toEqual([]);
  });
});
