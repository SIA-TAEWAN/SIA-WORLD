import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, type Page } from '@playwright/test';

/**
 * 게임 안에서 뜬 문의 · 신고 창 (shared/support.js): 랭킹 줄 → 프로필 → 🚨 신고 로 어느 게임에서든 열린다.
 * 게임은 window 에서 키를 듣고 몇몇은 키의 기본 동작까지 막는다 → 글 칸에 글자가 그대로 써지고, 뒤의 판은 움직이지 않아야 한다.
 *  - 에이스 (Phaser): 장면이 만들어지면 W · A · S · D · 방향키를 게임이 잡아 둔다 — 글 칸에서는 글자이고 커서다
 *  - 탱크: 글을 쓰는 동안 판이 시작될 수 있다 (쓰던 글을 지우지 않게 창을 그대로 둔다).
 *    글을 쓰는 동안 무기가 바뀌지 않고, 쓰던 칸을 다시 눌러도 이어서 쓸 수 있고, 닫으면 키가 다시 판의 것이다
 * 창 자체의 키 규칙은 lobby-support.spec.ts 가 본다. 운영 Supabase 에는 닿지 않는다.
 */
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SITE = process.env.SITE_DIR ? path.resolve(process.env.SITE_DIR) : path.join(REPO, '_site');
const built = (dir: string) => fs.existsSync(path.join(SITE, 'games', dir, 'index.html'));
const BAD = '00000000-0000-4000-8000-0000000000b1';

async function open(page: Page, dir: string) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e?.stack ?? e)));
  await page.route(/supabase\.co/, (r) => r.abort('internetdisconnected'));
  await page.routeWebSocket(/supabase\.co/, (ws) => ws.close());
  await page.goto(`/games/${dir}/index.html?local=1`);
  return errors;
}
/** 프로필 창의 🚨 신고 가 부르는 모양 그대로 (테스트 모드에는 로그인이 없어 랭킹 줄이 없다). 게임 주소에서 저장소 뿌리는 두 칸 위다 */
async function openReport(page: Page) {
  await page.evaluate(async (id) => {
    const m = await import(new URL('../../shared/support.js', location.href).href);
    m.openSupport({ kind: 'report', target: { id, name: '나쁜이' } });
  }, BAD);
  const dlg = page.getByRole('dialog', { name: '문의 · 신고' });
  await expect(dlg).toBeVisible();
  return { dlg, text: dlg.getByLabel('보낼 글') };
}

test('에이스: 게임이 잡아 둔 키(W · A · S · D · 방향키)도 신고 글 칸에 그대로 써진다', async ({ page }) => {
  test.skip(!built('ace'), '_site/games/ace 가 없음 (빌드 · assemble-site 먼저)');
  const errors = await open(page, 'ace');
  // 장면이 만들어져 게임이 키를 잡을 때까지: 첫 화면의 바탕에서 누른 A 의 기본 동작이 막히면 잡은 것이다
  await expect.poll(() => page.evaluate(() => !document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', code: 'KeyA', keyCode: 65, bubbles: true, cancelable: true }))), { timeout: 30_000 }).toBe(true);
  const { text } = await openReport(page);
  await text.click();
  await page.keyboard.type('was dASD x');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('W');
  await expect(text).toHaveValue('was dASD Wx');
  expect(errors, '잡히지 않은 오류').toEqual([]);
});

test('탱크: 판 위에 뜬 신고 창에 글을 쓰는 동안 판이 움직이지 않고, 쓰던 칸을 다시 눌러도 이어서 쓴다', async ({ browser }) => {
  test.skip(!built('tank'), '_site/games/tank 가 없음 (빌드 · assemble-site 먼저)');
  test.setTimeout(120_000);
  const ctx = await browser.newContext({ viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const errors = await open(page, 'tank');
  await page.click('#ai');
  await page.click('#start');
  // 내 차례가 되어 무기 2번을 골랐다 (1 · 2 · 3 키)
  const on = page.locator('.slots.weapons .slot').nth(1);
  await expect(async () => {
    await page.keyboard.press('Digit2');
    await expect(on).toHaveClass(/\bsel\b/, { timeout: 300 });
  }).toPass({ timeout: 60_000 });

  const { dlg, text } = await openReport(page);
  await text.click();
  await page.keyboard.type('1 3 q 1');
  await expect(text).toHaveValue('1 3 q 1');
  await expect(on, '글 속의 숫자가 무기를 바꾸지 않는다').toHaveClass(/\bsel\b/);
  // 쓰던 칸을 다시 누른다 (커서를 옮기려고): 게임이 포커스를 풀지 않는다
  await text.click();
  await page.waitForTimeout(100);
  await expect(text).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.type(' ok');
  await expect(text).toHaveValue('1 3 q 1 ok');
  // 닫으면 키는 다시 판의 것이다
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveCount(0);
  await expect(async () => {
    await page.keyboard.press('Digit1');
    await expect(page.locator('.slots.weapons .slot').nth(0)).toHaveClass(/\bsel\b/, { timeout: 300 });
  }).toPass({ timeout: 60_000 });
  expect(errors, '잡히지 않은 오류').toEqual([]);
  await ctx.close();
});
