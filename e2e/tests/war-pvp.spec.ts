import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, type Page } from '@playwright/test';

/**
 * 시아대전 1:1 대전: 같은 브라우저의 두 탭(테스트 모드 ?local=1 = BroadcastChannel 방)으로
 * 방 만들기 → 방 목록에서 들어가기 → 진영 고르기 · 준비 → 지도 → 턴 끝이 두 화면에 똑같이 →
 * 한 탭 새로고침 → 대전으로 돌아와 같은 지도 상태 → 턴 끝 → 항복 → 두 화면 모두 결과.
 */
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SITE = process.env.SITE_DIR ? path.resolve(process.env.SITE_DIR) : path.join(REPO, '_site');
const built = fs.existsSync(path.join(SITE, 'games', 'war', 'index.html'));

async function watch(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e?.stack ?? e)));
  await page.route(/supabase\.co/, (r) => r.abort('internetdisconnected'));
  await page.routeWebSocket(/supabase\.co/, (ws) => ws.close());
  return errors;
}

type Duel = { sync: { duel: { acts: unknown[]; s: { pending: { k: string; side?: number } } }; me: number } } | null;
const acts = (p: Page) => p.evaluate(() => ((window as unknown as { __war: { duel(): Duel } }).__war.duel()?.sync.duel.acts ?? []).length);
const state = (p: Page) => p.evaluate(() => JSON.stringify((window as unknown as { __war: { duel(): Duel } }).__war.duel()?.sync.duel.s ?? null));
const myTurn = (p: Page) => p.evaluate(() => {
  const d = (window as unknown as { __war: { duel(): Duel } }).__war.duel();
  return !!d && d.sync.duel.s.pending.k === 'orders' && d.sync.duel.s.pending.side === d.sync.me;
});

test('대전 1:1 — 두 탭이 방에서 만나 같은 판을 한다', async ({ browser }) => {
  test.skip(!built, '_site/games/war 가 없음 (빌드 · assemble-site 먼저)');
  test.setTimeout(90_000);
  const ctx = await browser.newContext({ viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true });
  const a = await ctx.newPage();
  const b = await ctx.newPage();
  const errA = await watch(a);
  const errB = await watch(b);
  await a.goto('/games/war/index.html?local=1&reset=1');
  await b.goto('/games/war/index.html?local=1');

  // A: 방 만들기 → 청군 → 준비
  await a.click('#pvpBtn');
  await a.fill('#roomName', '테스트방');
  await a.click('#makeRoom');
  await a.click('#rSides button[data-s="0"]');
  await a.click('#rReady');

  // B: 방 목록에서 들어가기 → 청군은 막혀 있다 → 홍군 → 준비
  await b.click('#pvpBtn');
  await b.locator('.roomrow', { hasText: '테스트방' }).click({ timeout: 15_000 });
  await expect(b.locator('#rSides button[data-s="0"]')).toBeDisabled({ timeout: 10_000 });
  await b.click('#rSides button[data-s="1"]');
  await b.click('#rReady');

  // 둘 다 지도
  await expect(a.locator('#map')).toBeVisible({ timeout: 15_000 });
  await expect(b.locator('#map')).toBeVisible({ timeout: 15_000 });
  await expect.poll(async () => (await state(a)) === (await state(b)) && (await state(a)) !== 'null', { timeout: 10_000 }).toBe(true);

  // 차례인 사람이 턴 끝 → 두 화면 모두 한 걸음
  const first = (await myTurn(a)) ? a : b;
  await first.waitForTimeout(1500);
  await first.click('#endBtn');
  await expect.poll(() => acts(a), { timeout: 10_000 }).toBe(1);
  await expect.poll(() => acts(b), { timeout: 10_000 }).toBe(1);
  expect(await state(a)).toBe(await state(b));

  // B 새로고침 → 같은 방 링크로 다시 열려 대전으로 돌아온다 (상대에게 기록을 받아 같은 지도 상태)
  await b.reload();
  await expect(b.locator('#map')).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => acts(b), { timeout: 15_000 }).toBe(1);
  await expect.poll(async () => (await state(a)) === (await state(b)), { timeout: 10_000 }).toBe(true);
  // A 는 상대가 돌아왔으니 끊김 시계가 없다
  await expect(a.locator('#mClock')).not.toContainText('상대', { timeout: 10_000 });
  // 돌아온 B 의 차례면 B 가, 아니면 A 가 턴 끝 → 두 화면 모두 한 걸음 더
  const second = (await myTurn(b)) ? b : a;
  await second.waitForTimeout(800);
  await second.click('#endBtn');
  await expect.poll(() => acts(a), { timeout: 10_000 }).toBe(2);
  await expect.poll(() => acts(b), { timeout: 10_000 }).toBe(2);
  expect(await state(a)).toBe(await state(b));
  await b.screenshot({ path: test.info().outputPath('rejoined-map.png') });

  // B(손님) 항복 → 두 화면 모두 결과
  await b.click('#mMenu');
  await b.click('#mmResign');
  await b.click('#rsYes');
  await expect(a.locator('.result .big')).toHaveText('승리!', { timeout: 15_000 });
  await expect(b.locator('.result .big')).toHaveText('패배…', { timeout: 15_000 });
  // 기록 (테스트 모드: 이 기기 저장소에 한 번만)
  await expect(a.locator('.result')).toContainText('1:1 대전 1승', { timeout: 10_000 });

  // 방으로 돌아오기
  await a.click('#rsAgain');
  await expect(a.locator('#pvpRoom')).toBeVisible();

  expect(errA, 'A 화면 오류').toEqual([]);
  expect(errB, 'B 화면 오류').toEqual([]);
  await ctx.close();
});
