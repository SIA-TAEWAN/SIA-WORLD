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
 *  - 탭이 가려지면 찾기를 쉰다: 서버의 내 줄이 죽은 줄이 되어 안 보는 사이에 판이 시작되지 않고, 돌아오면 같은 줄로 이어서 찾아 판이 시작된다
 *  - 잠깐 쉬고 돌아오면 기다린 시간을 이어 세고, 오래 (1분) 쉬고 돌아오면 0초부터 다시 센다
 *  - 찾는 동안 다른 창에서 시작한 판은 그대로 두고 찾기를 끝낸다 (2초마다 부르는 찾기가 그 판을 기권시키지 않는다).
 *    찾기의 첫 답을 못 받은 채 연결이 끊겼다 돌아와도 같다
 *  - 20초 규칙을 켜면 (&short=1 — 서버는 늘 이렇다): 시작 20초 안에 나가면 기록 없이 끝난다고 알리고 전적 · 점수가 그대로다,
 *    나가기 창을 열어 둔 사이에 그 시간이 지나면 안내가 '패배로 기록돼요'로 바뀌고 그때 나가면 정말 패배 · 점수가 기록된다,
 *    상대가 20초 안에 나가면 결과 창에 점수 줄 대신 까닭이 나온다
 * 짝짓기 · 점수 규칙 자체는 games/wall/tests/server.test.ts 와 games/wall/scripts/pg-check.ts 가 본다.
 * 테스트 모드의 기록은 기본으로 20초 규칙이 꺼져 있어서 바로 끝난 판도 점수가 바뀐다 (&short=1 이 켠다).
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

/** 테스트 모드의 '서버'(메모리 저장소)에 남은 줄 */
type StoreRow = { id: string; host: string; guest: string | null; status: string; quick: boolean; touched: number; started: number | null };
const rows = (page: Page) => page.evaluate(() => (window as unknown as { __wallRows: () => StoreRow[] }).__wallRows());
const statusOf = async (page: Page, id: string) => (await rows(page)).find((r) => r.id === id)?.status;
/** 다른 창 · 다른 기기에서 내가 한 일: 이 화면을 거치지 않고 같은 '서버'에 → 그 판의 id */
const elsewhere = (page: Page, action: string, args: Record<string, unknown>) => page.evaluate(
  async ([a, b]) => (await (window as unknown as { __wallAct: (a: string, b: unknown) => Promise<{ game: { id: string } }> }).__wallAct(a as string, b)).game.id,
  [action, args] as const,
);
/** 하던 방 · 판이 있어서 찾기가 끝났을 때의 알림 */
const STILL_OPEN = '아직 열려 있는 방이나 판이 있어서 찾기를 그만뒀어요';
/** 내가 찾는 중인 줄 (내 줄이거나 내가 들어가 있는 줄) */
const seeking = async (page: Page) => (await rows(page)).filter((r) => r.quick && r.status === 'waiting' && (r.host === 'local' || r.guest === 'local'));
/** 탭 보임 / 가림을 흉내 낸다 (visibilitychange) — 바꾼 직후의 찾은 시간 글 (#qsec) 을 돌려준다 */
const setHidden = (page: Page, hidden: boolean) => page.evaluate((h) => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
  document.dispatchEvent(new Event('visibilitychange'));
  return document.querySelector('#qsec')?.textContent ?? '';
}, hidden);
/**
 * 내 찾는 줄이 쉬는 중인가: 줄은 그대로 있고 (닫지 않는다) 상대도 없는데, 마지막으로 다녀간 때가 QUICK_STALE_MS (8초) 보다 전이다
 * = 죽은 줄 — 아무도 들어오지 못한다. 살아 있으면 false
 */
const resting = async (page: Page) => {
  const mine = await seeking(page);
  const now = await page.evaluate(() => Date.now());
  return mine.length === 1 && mine[0].host === 'local' && !mine[0].guest && now - mine[0].touched > 8000;
};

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
    // 봇이 들어오기 전에 그만둔다: 홈으로 돌아오고 하던 판이 없다 — 서버의 내 줄도 닫혔다 (아무도 들어오지 못한다)
    await expect.poll(async () => (await seeking(page)).length).toBe(1);
    await page.click('#out');
    await expect(page.locator('#quick')).toBeVisible();
    await expect(page.locator('.room-item.resume')).toHaveCount(0);
    expect(await seeking(page)).toEqual([]);
    expect((await rows(page)).map((r) => r.status)).toEqual(['cancelled']);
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

  test('탭이 가려지면 찾기를 쉰다: 안 보는 사이에는 판이 시작되지 않고, 돌아오면 같은 줄로 이어서 찾아 판이 시작된다', async ({ page }) => {
    const errors = await open(page, 'bot=1');
    await page.evaluate(() => localStorage.setItem('siawall:coached', '1'));
    // 찾기를 누르자마자 가린다 (봇은 내 줄이 1초가 되어야 들어온다 — 그 전에 쉬게 한다).
    // 보낸 첫 요청의 답이 쉬는 중에 와도 그 답이 만든 줄까지 쉬게 된다
    await page.click('#quick');
    const atHide = await setHidden(page, true);
    await expect.poll(() => resting(page)).toBe(true);
    const [row] = await seeking(page);
    // 봇이 들어오고도 남을 시간 동안 가려 둔다: 화면은 그대로 (시계도 멈춘다), 판도 봇의 줄도 생기지 않는다
    await page.waitForTimeout(3200);
    await expect(page.locator('.screen.quick')).toBeVisible();
    await expect(page.locator('#qsec')).toHaveText(atHide);
    expect(await resting(page)).toBe(true);
    expect((await rows(page)).map((r) => r.id)).toEqual([row.id]);
    // 돌아왔다: 잠깐 쉰 것이라 기다린 시간을 이어 센다 (3초 넘게 쉬었다) → 같은 줄이 다시 살아나 봇과 짝이 되고 판이 시작된다
    expect(Number.parseInt(await setHidden(page, false), 10)).toBeGreaterThanOrEqual(3);
    await expect(page.locator('#qopp')).toHaveText('찾는 중…');
    await expect(page.locator('.screen.game svg.board')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.tag.quick')).toBeVisible();
    expect((await rows(page)).filter((r) => r.status === 'playing').map((r) => r.id)).toEqual([row.id]);
    expect(errors).toEqual([]);
  });

  test('쉬는 동안 서버의 내 줄은 죽은 줄이다 · 잠깐 쉬고 돌아오면 이어서 세고, 오래 (1분) 쉬고 돌아오면 0초부터 다시 센다', async ({ page }) => {
    // 시계를 손으로 돌린다 (설치한 뒤에도 시간은 그대로 흐르고, fastForward 가 건너뛴다)
    await page.clock.install();
    const errors = await open(page, '');
    await page.evaluate(() => localStorage.setItem('siawall:coached', '1'));
    const sec = page.locator('#qsec');
    const note = page.locator('#qnote');
    await page.click('#quick');
    await expect.poll(async () => (await seeking(page)).length).toBe(1);
    const [row] = await seeking(page);
    expect(await resting(page)).toBe(false);
    // 5초를 찾았다
    await page.clock.fastForward(5000);
    await expect(sec).toHaveText(/^[5-7]초$/);
    // 가린다: 서버의 내 줄이 죽은 줄이 된다 (닫지는 않는다). 20초를 쉰다 — 화면의 시계는 그대로다
    const atHide = await setHidden(page, true);
    await expect.poll(() => resting(page)).toBe(true);
    await page.clock.fastForward(20_000);
    await expect(sec).toHaveText(atHide);
    expect(await resting(page)).toBe(true);
    // 돌아왔다 (QUICK_KEEP_MS 안): 기다린 시간을 이어 센다 — 25초쯤. 같은 줄이 다시 살아난다 (새 줄을 만들지 않는다)
    expect(Number.parseInt(await setHidden(page, false), 10)).toBeGreaterThanOrEqual(25);
    await expect.poll(() => resting(page)).toBe(false);
    expect((await rows(page)).map((r) => [r.id, r.status])).toEqual([[row.id, 'waiting']]);
    // 20초를 넘게 찾았으니 '찾는 사람이 적어요' 안내로 바뀐다
    await expect(note).toContainText('지금은 찾는 사람이 적어요');
    // 다시 가리고 1분을 쉰다 (QUICK_KEEP_MS 를 넘겼다) → 돌아오면 0초부터, 안내도 처음 글로
    await setHidden(page, true);
    await expect.poll(() => resting(page)).toBe(true);
    await page.clock.fastForward(60_000);
    expect(await setHidden(page, false)).toBe('0초');
    await expect(note).toContainText('비슷한 실력의 상대를 찾고 있어요');
    await expect.poll(() => resting(page)).toBe(false);
    expect((await rows(page)).map((r) => [r.id, r.status])).toEqual([[row.id, 'waiting']]);
    await expect(page.locator('.screen.quick')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('찾는 동안 다른 창에서 판을 시작하면 그 판은 그대로 두고 찾기를 끝낸다 · ⚡ 를 새로 누르면 하던 판을 정리한다', async ({ page }) => {
    const errors = await open(page, '');
    await page.evaluate(() => localStorage.setItem('siawall:coached', '1'));
    await page.click('#quick');
    await expect.poll(async () => (await seeking(page)).length).toBe(1);
    const ai = await elsewhere(page, 'ai', { level: 'easy' });
    // 다음 부름 (2초 안): 홈으로 돌아오며 까닭을 알린다. 그 판은 두던 그대로이고 찾는 줄은 남지 않는다
    await expect(page.locator('.screen.home')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('body')).toContainText(STILL_OPEN);
    expect(await statusOf(page, ai)).toBe('playing');
    expect(await seeking(page)).toEqual([]);
    await expect(page.locator('.room-item.resume')).toHaveAttribute('data-id', ai);
    // 직접 ⚡ 를 누른 것은 새로 시작하는 것이다: 하던 판을 정리하고 찾는다 (방 만들기 · AI 대전과 같다)
    await page.click('#quick');
    await expect.poll(async () => (await seeking(page)).length).toBe(1);
    expect(await statusOf(page, ai)).toBe('done');
    await page.waitForTimeout(2500);
    await expect(page.locator('.screen.quick')).toBeVisible();
    // 다른 창에서 만든 방도 그대로 둔다
    const room = await elsewhere(page, 'create', {});
    await expect(page.locator('.screen.home')).toBeVisible({ timeout: 10_000 });
    expect(await statusOf(page, room)).toBe('waiting');
    expect(await seeking(page)).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('찾기의 첫 답을 못 받은 채 끊겼다 돌아와도 그 사이 다른 기기에서 시작한 판을 닫지 않는다 · 곧 다시 닿으면 하던 판을 정리하고 찾는다', async ({ page }) => {
    // 시계를 손으로 돌린다 (설치한 뒤에도 시간은 그대로 흐르고, fastForward 가 건너뛴다)
    await page.clock.install();
    const errors = await open(page, '');
    await page.evaluate(() => localStorage.setItem('siawall:coached', '1'));
    const lose = (what?: 'request' | 'answer') => page.evaluate((w) => { (window as unknown as { __wallLose?: string }).__wallLose = w; }, what);
    // 서버는 찾기를 받았는데 답이 오지 않는다. 그 사이 다른 기기에서 AI 판을 시작했다
    await lose('answer');
    await page.click('#quick');
    await expect.poll(async () => (await seeking(page)).length).toBe(1);
    await lose('request');
    const ai = await elsewhere(page, 'ai', { level: 'easy' });
    await page.clock.fastForward(21_000);
    await expect(page.locator('.screen.quick'), '끊긴 동안에는 계속 찾는 화면이다').toBeVisible();
    // 다시 닿았다: 그 판은 그대로 두고 찾기를 끝낸다
    await lose();
    await expect(page.locator('.screen.home')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('body')).toContainText(STILL_OPEN);
    expect(await statusOf(page, ai)).toBe('playing');
    expect(await seeking(page)).toEqual([]);

    // 첫 요청이 답 없이 끊긴 것(15초까지 기다린다)만으로는 다시 '시작'이다: 하던 판을 정리하고 찾는다
    await lose('request');
    await page.click('#quick');
    await page.clock.fastForward(16_000);
    expect(await statusOf(page, ai)).toBe('playing');
    await lose();
    await expect.poll(() => statusOf(page, ai), { timeout: 8_000 }).toBe('done');
    await expect.poll(async () => (await seeking(page)).length).toBe(1);
    await expect(page.locator('.screen.quick')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('20초 규칙(&short=1): 시작 20초 안에 나가면 기록 없이 끝난다고 알리고, 전적 · 점수가 그대로다', async ({ page }) => {
    const errors = await open(page, 'bot=1&short=1');
    await page.evaluate(() => localStorage.setItem('siawall:coached', '1'));
    await page.click('#quick');
    await expect(page.locator('.screen.game svg.board')).toBeVisible({ timeout: 15_000 });
    await page.click('#leave');
    const what = page.locator('.sheet #leaveWhat');
    await expect(what).toContainText('지금 나가면 기록 없이 끝나요');
    await expect(what).toContainText('20초가 지나면 패배로 기록돼요 (실력 점수도 내려가요)');
    await page.click('.sheet #yes');
    // 홈: 진 판도, 점수 판도 없다
    await expect(page.locator('#quick')).toBeVisible();
    await expect(page.locator('#qrate')).toHaveText('내 실력 점수 🥉 청동 1000');
    await expect(page.locator('.stat.lose b')).toHaveText('0');
    expect(errors).toEqual([]);
  });

  test('20초 규칙(&short=1): 나가기 창을 열어 둔 사이에 시간이 지나면 안내가 바뀌고, 그때 나가면 패배 · 점수가 기록된다', async ({ page }) => {
    // 시계를 손으로 돌린다 (설치한 뒤에도 시간은 그대로 흐르고, fastForward 가 건너뛴다)
    await page.clock.install();
    const errors = await open(page, 'bot=1&short=1');
    await page.evaluate(() => localStorage.setItem('siawall:coached', '1'));
    await page.click('#quick');
    await expect(page.locator('.screen.game svg.board')).toBeVisible({ timeout: 15_000 });
    await page.click('#leave');
    const what = page.locator('.sheet #leaveWhat');
    await expect(what).toContainText('지금 나가면 기록 없이 끝나요');
    const started = (await rows(page)).find((r) => r.status === 'playing')!.started!;
    // 창을 열어 둔 채 시간이 간다 (시계를 그 시각에 멈춰 놓고 본다). 시작한 지 16.5초: 아직 '기록 없이'
    await page.clock.pauseAt(started + 16_500);
    await expect(what).toContainText('지금 나가면 기록 없이 끝나요');
    // 17.5초: 20초가 되기 3초 전부터는 '기록 없이'라고 하지 않는다 (누른 것이 서버에 닿을 때는 20초가 지나 있을 수 있다)
    await page.clock.pauseAt(started + 17_500);
    await expect(what).toHaveText('지금 나가면 패배로 기록돼요 (실력 점수도 내려가요).');
    // 20초를 넘겨서 나간다: 알린 대로 패배와 점수가 기록된다 (1000 → 984)
    await page.clock.pauseAt(started + 20_500);
    await expect(what).toHaveText('지금 나가면 패배로 기록돼요 (실력 점수도 내려가요).');
    await page.clock.resume();
    await page.click('.sheet #yes');
    await expect(page.locator('#quick')).toBeVisible();
    await expect(page.locator('#qrate')).toHaveText('내 실력 점수 🪨 돌 984 · 1판');
    await expect(page.locator('.stat.lose b')).toHaveText('1');
    expect(errors).toEqual([]);
  });

  test('20초 규칙(&short=1): 상대가 20초 안에 나가면 결과 창에 점수 줄 대신 까닭이 나온다', async ({ page }) => {
    const errors = await open(page, 'bot=1&botquit=1500&short=1');
    await page.evaluate(() => localStorage.setItem('siawall:coached', '1'));
    await page.click('#quick');
    await expect(page.locator('.screen.game svg.board')).toBeVisible({ timeout: 15_000 });
    const result = page.locator('.result-wrap .result');
    const can = page.locator('svg.board rect.cell.can').first();
    await expect(can.or(result)).toBeVisible({ timeout: 10_000 });
    if (!(await result.isVisible())) await can.click({ force: true });
    await expect(result).toBeVisible({ timeout: 15_000 });
    await expect(result.locator('.ribbon')).toHaveText('이겼어요!');
    await expect(result.locator('#resRate .note')).toHaveText('20초 안에 끝난 판은 기록하지 않아요 (실력 점수도 그대로예요)');
    await expect(result.locator('#resRate .rate')).toHaveCount(0);
    await expect(result.locator('#requeue')).toBeVisible();
    // 홈: 이긴 판도, 점수 판도 없다
    await result.locator('#home').click();
    await expect(page.locator('#quick')).toBeVisible();
    await expect(page.locator('#qrate')).toHaveText('내 실력 점수 🥉 청동 1000');
    await expect(page.locator('.stat.win b')).toHaveText('0');
    expect(errors).toEqual([]);
  });
});
