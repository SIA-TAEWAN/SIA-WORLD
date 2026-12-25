import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, type Page } from '@playwright/test';
import { cut, cuttable, hide, skew } from './cut';

/**
 * 시아대전 1:1 대전: 같은 브라우저의 두 탭(테스트 모드 ?local=1 = BroadcastChannel 방)으로
 * 방 만들기 → 방 목록에서 들어가기 → 진영 고르기 · 준비 → 지도 → 턴 끝이 두 화면에 똑같이 →
 * 한 탭 새로고침 → 대전으로 돌아와 같은 지도 상태 → 턴 끝 → 항복 → 두 화면 모두 결과.
 *
 * 둘째 테스트: 끊겼다 돌아온 방장은 그동안의 판을 받고, 방장은 남아 있던 상대가 그대로 맡는다. 그사이 상대도 화면을 가렸다 돌아왔고
 * 그 기기의 시계가 앞서 있어, 방에 들어온 순서로는 돌아온 사람이 먼저다. (전투 중의 같은 상황은 war-pvp-battle.spec.ts)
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

type Duel = { sync: { host: boolean; rejoining: boolean; duel: { acts: unknown[]; s: { pending: { k: string; side?: number } } }; me: number } } | null;
const acts = (p: Page) => p.evaluate(() => ((window as unknown as { __war: { duel(): Duel } }).__war.duel()?.sync.duel.acts ?? []).length);
const state = (p: Page) => p.evaluate(() => JSON.stringify((window as unknown as { __war: { duel(): Duel } }).__war.duel()?.sync.duel.s ?? null));
const myTurn = (p: Page) => p.evaluate(() => {
  const d = (window as unknown as { __war: { duel(): Duel } }).__war.duel();
  return !!d && d.sync.duel.s.pending.k === 'orders' && d.sync.duel.s.pending.side === d.sync.me;
});

const isHost = (p: Page) => p.evaluate(() => (window as unknown as { __war: { duel(): Duel } }).__war.duel()?.sync.host ?? false);
const asking = (p: Page) => p.evaluate(() => (window as unknown as { __war: { duel(): Duel } }).__war.duel()?.sync.rejoining ?? false);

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

test('대전 1:1 — 끊겼다 돌아온 방장은 그동안의 판을 받고, 방장은 남아 있던 상대가 그대로 맡는다', async ({ browser }) => {
  test.skip(!built, '_site/games/war 가 없음 (빌드 · assemble-site 먼저)');
  test.setTimeout(90_000);
  const ctx = await browser.newContext({ viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true });
  const h = await ctx.newPage();
  const g = await ctx.newPage();
  const errH = await watch(h);
  const errG = await watch(g);
  for (const p of [h, g]) await cuttable(p);
  await skew(g, 90_000);
  await h.goto('/games/war/index.html?local=1&reset=1');
  await g.goto('/games/war/index.html?local=1');
  await h.click('#pvpBtn');
  await h.fill('#roomName', '끊김방');
  await h.click('#makeRoom');
  await h.click('#rSides button[data-s="0"]');
  await h.click('#rReady');
  await g.click('#pvpBtn');
  await g.locator('.roomrow', { hasText: '끊김방' }).click({ timeout: 15_000 });
  await g.click('#rSides button[data-s="1"]');
  await g.click('#rReady');
  await expect(h.locator('#map')).toBeVisible({ timeout: 15_000 });
  await expect(g.locator('#map')).toBeVisible({ timeout: 15_000 });
  await expect.poll(async () => [await isHost(h), await isHost(g)], { timeout: 10_000 }).toEqual([true, false]);

  // 손님의 차례에서 시작한다
  if (await myTurn(h)) { await h.waitForTimeout(1500); await h.click('#endBtn'); }
  await expect.poll(() => myTurn(g), { timeout: 10_000 }).toBe(true);
  const n = await acts(g);

  // 방장이 끊긴다 → 손님이 방장을 넘겨받는다
  await cut(h, 'both');
  await expect.poll(() => isHost(g), { timeout: 10_000 }).toBe(true);
  // 그 손님도 화면을 가렸다 돌아온다: 답할 상대가 없으니 서버에 물어보고, 아직 열린 판이라 자기 기록으로 이어 간다
  await hide(g, true);
  await expect.poll(() => isHost(g), { timeout: 5_000 }).toBe(false);
  await hide(g, false);
  await expect(g.locator('#mHint')).toContainText('상대와 판을 맞추는 중', { timeout: 5_000 });
  await expect.poll(async () => (await asking(g)) === false && (await isHost(g)), { timeout: 10_000 }).toBe(true);
  await g.click('#endBtn');
  await expect.poll(() => acts(g), { timeout: 10_000 }).toBe(n + 1);
  expect(await acts(h)).toBe(n);

  // 끊겼던 방장이 돌아온다: 그동안의 결정을 받고, 방장은 넘겨 둔다
  await cut(h, null);
  await expect.poll(() => acts(h), { timeout: 10_000 }).toBe(n + 1);
  await expect.poll(async () => [await isHost(h), await isHost(g)], { timeout: 10_000 }).toEqual([false, true]);
  await h.waitForTimeout(1500);
  expect([await isHost(h), await isHost(g)]).toEqual([false, true]);
  expect(await state(h)).toBe(await state(g));
  // 그대로 이어서 둔다 (누구 차례인지는 씨앗이 정한다: 짝수 턴은 반대 진영이 먼저)
  const next = (await myTurn(h)) ? h : g;
  await expect.poll(() => myTurn(next), { timeout: 10_000 }).toBe(true);
  await next.click('#endBtn');
  await expect.poll(async () => [await acts(h), await acts(g)], { timeout: 10_000 }).toEqual([n + 2, n + 2]);
  expect(await state(h)).toBe(await state(g));

  expect(errH, '화면 오류').toEqual([]);
  expect(errG, '화면 오류').toEqual([]);
  await ctx.close();
});
