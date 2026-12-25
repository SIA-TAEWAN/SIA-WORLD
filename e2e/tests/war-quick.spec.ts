import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, type Browser, type Page } from '@playwright/test';
import { cut, cuttable } from './cut';

/**
 * 시아대전 빠른 대전: 같은 브라우저의 두 탭(테스트 모드 ?local=1 — 찾는 줄은 IndexedDB, 방은 BroadcastChannel)으로
 * 혼자 찾다 그만두기 → 두 탭이 ⚡ 빠른 대전 → 방 · 진영 고르기 없이 바로 지도 → 한 탭 새로고침 → 같은 판으로 돌아옴 →
 * 항복 → 두 화면 모두 결과에 실력 점수 변화 → 둘 다 [다른 상대 찾기] → 다시 만나 둘째 판 → 점수가 한 번 더 바뀐다.
 * 둘째 판에서는 이긴 쪽의 첫 답을 '기다리는 중'으로 바꿔 (서버에서는 이긴 쪽 보고가 먼저 닿으면 그렇다), 결과 창이 다시 물어 점수 줄을 채우는지도 본다.
 *
 * 둘째 테스트: 상대 기기가 방에 보낸 '나갔다'(bye)만 믿고 판을 접지 않는다 — 접으면 내 보고가 없어, 상대 혼자 보낸 '내가 이김'이 기록된다.
 * 서버(테스트 모드에서는 같은 규칙의 흉내)가 그 판을 없던 일로 해 준 때만 접고, 그렇게 접은 판은 누구의 기록도 되지 않는다.
 *
 * 셋째 테스트: 판이 끝나는 순간 끊겼던 쪽. 이긴 쪽이 바로 다른 상대를 찾으러 나갔어도 끝을 받고, 이긴 쪽이 아주 떠났으면
 * 서버에 물어 끝난 판인 것을 안다 — 혼자 이어 가 이긴 것으로 보고하면 두 결과가 어긋나 기록이 사라진다. 끝난 방의 주소로는 들어가지 않는다.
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

type Duel = { sync: { gameId: string; host: boolean; duel: { acts: unknown[]; s: { pending: { k: string; side?: number } } }; me: number } } | null;
type War = { __war: { duel(): Duel } };
const acts = (p: Page) => p.evaluate(() => ((window as unknown as War).__war.duel()?.sync.duel.acts ?? []).length);
const state = (p: Page) => p.evaluate(() => JSON.stringify((window as unknown as War).__war.duel()?.sync.duel.s ?? null));
const gameId = (p: Page) => p.evaluate(() => (window as unknown as War).__war.duel()?.sync.gameId ?? '');
const myTurn = (p: Page) => p.evaluate(() => {
  const d = (window as unknown as War).__war.duel();
  return !!d && d.sync.duel.s.pending.k === 'orders' && d.sync.duel.s.pending.side === d.sync.me;
});
const isHost = (p: Page) => p.evaluate(() => (window as unknown as War).__war.duel()?.sync.host ?? false);
/** ⚡ 빠른 대전을 누른다 (처음이면 안내 창의 [상대 찾기]까지) */
async function seek(p: Page) {
  await p.click('#quickBtn');
  const go = p.locator('#qkGo');
  const finding = p.locator('#qkState');
  await expect(go.or(finding)).toBeVisible({ timeout: 10_000 });
  if (await go.isVisible()) await go.click();
}
/** 변조된 기기가 하는 일: 판이 선 뒤에 방에 '만나기를 그만뒀다'(bye)를 보낸다 (정상 화면은 판이 시작되기 전에만 보낸다) */
const sayBye = (p: Page) => p.evaluate(() => {
  type G = { room: { send(m: unknown): void }; ctx: { me: { id: string } } };
  const g = (window as unknown as { __war: { duel(): G } }).__war.duel();
  g.room.send({ t: 'bye', from: g.ctx.me.id });
});
async function resign(p: Page) {
  await p.click('#mMenu');
  await p.click('#mmResign');
  await expect(p.locator('#pop')).toContainText('실력 점수도 내려가요');
  await p.click('#rsYes');
}

/** 두 탭이 같은 판에 들어갈 때까지 (was = 앞 판의 번호) */
async function met(a: Page, b: Page, was = '') {
  await expect(a.locator('#map')).toBeVisible({ timeout: 30_000 });
  await expect(b.locator('#map')).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => { const g = await gameId(a); return g !== '' && g !== was && g === (await gameId(b)); }, { timeout: 10_000 }).toBe(true);
  return gameId(a);
}
/** 끊을 수 있는 두 탭을 열어 빠른 대전으로 만나게 한다 → 방장 자리의 탭 · 손님 자리의 탭 */
async function duel(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true });
  const a = await ctx.newPage();
  const b = await ctx.newPage();
  const errs = [await watch(a), await watch(b)];
  for (const p of [a, b]) await cuttable(p);
  await a.goto('/games/war/index.html?local=1&reset=1');
  await b.goto('/games/war/index.html?local=1');
  for (const p of [a, b]) { await p.click('#pvpBtn'); await seek(p); }
  const first = await met(a, b);
  return { ctx, errs, first, ...(await seats(a, b)) };
}
async function seats(a: Page, b: Page): Promise<{ host: Page; guest: Page }> {
  await expect.poll(async () => (await isHost(a)) !== (await isHost(b)), { timeout: 10_000 }).toBe(true);
  return (await isHost(a)) ? { host: a, guest: b } : { host: b, guest: a };
}

test('대전 빠른 대전 — 두 탭이 짝이 되어 점수 판을 하고, 다른 상대 찾기로 다시 만난다', async ({ browser }) => {
  test.skip(!built, '_site/games/war 가 없음 (빌드 · assemble-site 먼저)');
  test.setTimeout(150_000);
  const ctx = await browser.newContext({ viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true });
  const a = await ctx.newPage();
  const b = await ctx.newPage();
  const errA = await watch(a);
  const errB = await watch(b);
  await a.goto('/games/war/index.html?local=1&reset=1');
  await b.goto('/games/war/index.html?local=1');

  // A: 1:1 대전 → 내 점수가 단추 아래에 → 혼자 찾다 그만둔다
  await a.click('#pvpBtn');
  await expect(a.locator('#quickMine')).toContainText('청동 1000');
  await seek(a);
  await expect(a.locator('#qkState')).toContainText('상대를 찾는 중', { timeout: 10_000 });
  await a.screenshot({ path: test.info().outputPath('seeking.png') });
  await a.click('#qkStop');
  await expect(a.locator('#overlay')).toBeHidden();
  await expect(a.locator('#pvpList')).toBeVisible();

  // 둘 다 찾는다 → 방 · 진영 고르기 없이 바로 지도
  await seek(a);
  await b.click('#pvpBtn');
  await seek(b);
  await expect(a.locator('#map')).toBeVisible({ timeout: 30_000 });
  await expect(b.locator('#map')).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await state(a)) === (await state(b)) && (await state(a)) !== 'null', { timeout: 10_000 }).toBe(true);
  const first = await gameId(a);
  expect(first).toMatch(/^q[0-9a-f]{20}:\d+$/);
  expect(await gameId(b)).toBe(first);
  // 판 중에는 주소에 방이 있다 (새로고침하면 바로 돌아온다)
  expect(new URL(a.url()).searchParams.get('room')).toBe(first.split(':')[0]);

  // 차례인 사람이 턴 끝 → 두 화면 모두 한 걸음
  const mover = (await myTurn(a)) ? a : b;
  await mover.waitForTimeout(1500);
  await mover.click('#endBtn');
  await expect.poll(() => acts(a), { timeout: 10_000 }).toBe(1);
  await expect.poll(() => acts(b), { timeout: 10_000 }).toBe(1);

  // B 새로고침 → 같은 판으로 돌아온다 (빠른 대전 판이라는 것도 그대로)
  await b.reload();
  await expect(b.locator('#map')).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => acts(b), { timeout: 15_000 }).toBe(1);
  await expect.poll(async () => (await state(a)) === (await state(b)), { timeout: 10_000 }).toBe(true);

  // B 항복 → 두 화면 모두 결과: 실력 점수 1000 → 1016 / 984
  await resign(b);
  await expect(a.locator('.result .big')).toHaveText('승리!', { timeout: 15_000 });
  await expect(b.locator('.result .big')).toHaveText('패배…', { timeout: 15_000 });
  await expect(a.locator('.result .rate')).toContainText('1000 → 1016', { timeout: 10_000 });
  await expect(a.locator('.result .rate')).toContainText('+16');
  await expect(b.locator('.result .rate')).toContainText('1000 → 984', { timeout: 10_000 });
  await expect(b.locator('.result .rate')).toContainText('-16');
  await expect(a.locator('#rsAgain')).toHaveText('⚡ 다른 상대 찾기');
  await expect(b.locator('#rsAgain')).toHaveText('⚡ 다른 상대 찾기');
  await a.screenshot({ path: test.info().outputPath('result-win.png') });
  // 끝난 방은 주소에서 지워진다
  expect(new URL(a.url()).searchParams.get('room')).toBeNull();

  // 둘 다 [다른 상대 찾기] → 방 목록 위에서 다시 찾다가 다시 만난다 (끝난 판의 짝을 다시 받지 않는다)
  await a.click('#rsAgain');
  await expect(a.locator('#qkState')).toBeVisible({ timeout: 10_000 });
  await expect(a.locator('#quickMine')).toContainText('1016', { timeout: 10_000 });
  await b.click('#rsAgain');
  await expect(a.locator('#map')).toBeVisible({ timeout: 30_000 });
  await expect(b.locator('#map')).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await gameId(a)) === (await gameId(b)) && (await gameId(a)) !== '', { timeout: 10_000 }).toBe(true);
  expect(await gameId(a)).not.toBe(first);
  expect((await gameId(a)).split(':')[0]).not.toBe(first.split(':')[0]);
  await expect.poll(async () => (await state(a)) === (await state(b)) && (await state(a)) !== 'null', { timeout: 10_000 }).toBe(true);

  // 이긴 쪽(B)의 첫 답을 '기다리는 중'으로 바꿔 둔다 — 테스트 모드는 바로 기록하지만, 서버는 이긴 쪽 보고가 먼저 닿으면 진 쪽 보고를 기다린다
  await b.evaluate(() => {
    type Api = { pvpFinish: (...a: unknown[]) => Promise<Record<string, unknown> | null> };
    const api = (window as unknown as { __war: { duel(): { ctx: { api: Api } } } }).__war.duel().ctx.api;
    const real = api.pvpFinish.bind(api);
    let n = 0;
    api.pvpFinish = async (...args) => {
      const r = await real(...args);
      return n++ === 0 && r ? { ...r, recorded: false, pending: true, gotCoin: false, rated: null } : r;
    };
  });

  // 이번에는 A 가 항복 → 점수가 한 번 더 (1016 이 984 에게 져서 17 을 잃는다)
  await resign(a);
  await expect(a.locator('.result .big')).toHaveText('패배…', { timeout: 15_000 });
  await expect(b.locator('.result .big')).toHaveText('승리!', { timeout: 15_000 });
  await expect(a.locator('.result .rate')).toContainText('1016 → 999', { timeout: 10_000 });
  // B: 처음에는 기다린다는 안내만, 몇 초 뒤 다시 물어 해피코인 · 점수 줄이 채워진다
  await expect(b.locator('.result')).toContainText('실력 점수는 이 판이 기록될 때 바뀌어요', { timeout: 10_000 });
  await expect(b.locator('.result .rate')).toHaveCount(0);
  await expect(b.locator('.result .rate')).toContainText('984 → 1001', { timeout: 20_000 });
  await expect(b.locator('.result .coin')).toContainText('해피코인 +1');
  await expect(b.locator('.result')).not.toContainText('상대 기록을 기다려요');
  await expect(b.locator('#rsAgain')).toHaveText('⚡ 다른 상대 찾기');

  // 나가기 → 처음 화면
  await a.click('#rsHome');
  await expect(a.locator('#title')).toBeVisible({ timeout: 10_000 });

  expect(errA, 'A 화면 오류').toEqual([]);
  expect(errB, 'B 화면 오류').toEqual([]);
  await ctx.close();
});

test("대전 빠른 대전 — 상대가 보낸 '나갔다'는 말만 믿고 판을 접지 않는다", async ({ browser }) => {
  test.skip(!built, '_site/games/war 가 없음 (빌드 · assemble-site 먼저)');
  test.setTimeout(150_000);
  const ctx = await browser.newContext({ viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true });
  const a = await ctx.newPage();
  const b = await ctx.newPage();
  const errA = await watch(a);
  const errB = await watch(b);
  await a.goto('/games/war/index.html?local=1&reset=1');
  await b.goto('/games/war/index.html?local=1');
  await a.click('#pvpBtn');
  await seek(a);
  await b.click('#pvpBtn');
  await seek(b);
  await expect(a.locator('#map')).toBeVisible({ timeout: 30_000 });
  await expect(b.locator('#map')).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await gameId(a)) !== '' && (await gameId(a)) === (await gameId(b)), { timeout: 10_000 }).toBe(true);
  const first = await gameId(a);

  // ① 판이 선 지 30초가 지난 뒤의 'bye': 서버가 그 판을 무르지 않는다 → A 의 판은 그대로 간다
  await a.evaluate((room) => {
    const raw = JSON.parse(localStorage.getItem('siawar:local')!);
    raw.pvpMatches[room].joinedAt -= 31_000;
    localStorage.setItem('siawar:local', JSON.stringify(raw));
  }, first);
  await sayBye(b);
  await a.waitForTimeout(2500);
  expect(await gameId(a)).toBe(first);
  await expect(a.locator('#map')).toBeVisible();
  await expect(a.locator('#qkState')).toBeHidden();
  // 그 판은 끝까지 가서 점수에 들어간다
  await resign(b);
  await expect(a.locator('.result .rate')).toContainText('1000 → 1016', { timeout: 15_000 });
  await expect(b.locator('.result .rate')).toContainText('1000 → 984', { timeout: 15_000 });

  // ② 둘째 판: 막 선 판에서 B 가 'bye' 를 보낸다 → A 는 서버에 물어 그 판을 없던 일로 하고 다른 상대를 찾는다
  await a.click('#rsAgain');
  await expect(a.locator('#qkState')).toBeVisible({ timeout: 10_000 });
  await b.click('#rsAgain');
  await expect(a.locator('#map')).toBeVisible({ timeout: 30_000 });
  await expect(b.locator('#map')).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await gameId(a)) !== '' && (await gameId(a)) !== first && (await gameId(a)) === (await gameId(b)), { timeout: 10_000 }).toBe(true);
  const second = await gameId(a);
  await sayBye(b);
  await expect(a.locator('#qkState')).toBeVisible({ timeout: 15_000 });
  expect(await gameId(a)).toBe('');
  // B 가 혼자 보내는 '내가 이김'(상대가 끊겨서 졌다는 기록)은 기록되지 않는다: 그 판은 서버에 없다. 두 사람의 점수도 그대로다
  const forged = await b.evaluate(async (room) => {
    type Api = { pvpFinish(r: unknown, me: string): Promise<unknown>; state(): Promise<{ rating: number; ratedWins: number; pvpWins: number }> };
    type G = { ctx: { api: Api; me: { id: string } }; sync: { me: number }; start: { seed: number; players: { id: string; side: number }[] } };
    const g = (window as unknown as { __war: { duel(): G } }).__war.duel();
    const players = [0, 1].map((s) => g.start.players.find((p) => p.side === s)!.id);
    const answer = await g.ctx.api.pvpFinish({ room, seed: g.start.seed, players, log: [['q', 1 - g.sync.me]] }, g.ctx.me.id);
    return { answer, mine: await g.ctx.api.state() };
  }, second);
  expect(forged.answer).toMatchObject({ recorded: false, error: 'no game' });
  expect(forged.mine).toMatchObject({ rating: 984, ratedWins: 0, pvpWins: 0 });
  await expect(a.locator('#quickMine')).toContainText('1016');

  expect(errA, 'A 화면 오류').toEqual([]);
  expect(errB, 'B 화면 오류').toEqual([]);
  await ctx.close();
});

test('대전 빠른 대전 — 끝나는 순간 끊긴 쪽도 결과를 받고, 이미 끝난 판을 혼자 이어 가지 않는다', async ({ browser }) => {
  test.skip(!built, '_site/games/war 가 없음 (빌드 · assemble-site 먼저)');
  test.setTimeout(150_000);
  const { ctx, errs, first, host: win, guest: lose } = await duel(browser);

  // 손님의 항복은 방장에게 닿았는데, 끝났다는 답을 받기 전에 끊겼다. 이긴 쪽은 결과를 보자마자 다른 상대를 찾으러 나간다
  await cut(lose, 'in');
  await resign(lose);
  await expect(win.locator('.result .big')).toHaveText('승리!', { timeout: 15_000 });
  await win.click('#rsAgain');
  await expect(win.locator('#qkState')).toBeVisible({ timeout: 10_000 });
  await expect(lose.locator('#mHint')).toContainText('연결이 끊겼어요');
  await expect(lose.locator('.result')).toHaveCount(0);
  // 다시 이어지자 끝을 받는다 (이긴 쪽이 화면은 떠났지만 채널을 잠깐 열어 두었다)
  await cut(lose, null);
  await expect(lose.locator('.result .big')).toHaveText('패배…', { timeout: 10_000 });
  await expect(lose.locator('.result .rate')).toContainText('1000 → 984', { timeout: 10_000 });

  // 둘째 판: 이번에는 이긴 쪽이 창을 닫아 버렸다 → 답할 상대가 없다. 서버에 물어 끝난 판인 것을 알고 그만둔다
  await lose.click('#rsAgain');
  await met(win, lose, first);
  const { host: gone, guest: back } = await seats(win, lose);
  await cut(back, 'in');
  await resign(back);
  await expect(gone.locator('.result .big')).toHaveText('승리!', { timeout: 15_000 });
  await expect(gone.locator('.result .rate')).toBeVisible({ timeout: 10_000 });
  await gone.close({ runBeforeUnload: false });
  await cut(back, null);
  await expect(back.locator('#pop')).toContainText('이미 끝난 판이에요', { timeout: 15_000 });
  await expect(back.locator('#pop')).toContainText('패배로 기록됐어요');
  await back.click('#rjOk');
  await expect(back.locator('#title')).toBeVisible({ timeout: 10_000 });
  // 끝난 판이니 '대전으로 돌아가기'도 없다
  await expect(back.locator('#rejoinBtn')).toBeHidden();

  // 끝난 빠른 대전 방의 주소를 열면: 대기실 대신 방 목록이 뜨고 주소도 지워진다
  await back.goto(`/games/war/index.html?local=1&room=${first.split(':')[0]}`);
  await expect(back.locator('#pvpList')).toBeVisible({ timeout: 15_000 });
  await expect(back.locator('#pvpRoom')).toBeHidden();
  await expect.poll(() => new URL(back.url()).searchParams.get('room')).toBeNull();

  expect(errs, '화면 오류').toEqual([[], []]);
  await ctx.close();
});
