import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, type Page } from '@playwright/test';
import { cut, cuttable, cutWhen } from './cut';
import { E2E_GAME } from '../../games/tank/tests/e2eSeeds';

/**
 * 시아탱크 빠른 대전: 같은 브라우저의 두 탭(테스트 모드 ?local=1 — 찾는 줄 · 빠른 대전 방 · 판 · 점수는 IndexedDB, 방 채널은 BroadcastChannel).
 *
 * 첫째 테스트: 혼자 찾다 그만두기 → 두 탭이 ⚡ 빠른 대전 → 방 화면 없이 바로 판 → 판을 끝까지 → 두 화면의 결과에 실력 점수 변화 →
 * 둘 다 [다른 상대 찾기] → 다시 만나 둘째 판 → 한 탭 새로고침 → 같은 판으로 돌아옴 → 다시 들어가는 중에 통신이 끊겨도 이어지면 돌아옴 →
 * [나가기]의 확인 글에 빠른 대전 안내 →
 * 나간 사람은 그 판에 붙들리지 않고 다시 찾을 수 있다.
 * 둘째 테스트: 마지막 턴 바로 앞에서 끊긴 쪽. 이어지면 끝을 본 상대에게서(이미 다른 상대를 찾으러 나갔어도), 그 상대가 창을 닫았으면 서버에서 결과를 받는다.
 *
 * 판은 키보드로 끝까지 둔다: 차례인 사람이 걸어가다 맵 아래로 떨어지면 끝난다 — 그런 씨앗을 골라 두었다
 * (games/tank/tests/e2eSeeds.ts. 규칙이 바뀌어 안 맞게 되면 그 옆의 시험이 알려 준다). 사람이 두는 것과 같은 길이라 턴 기록이 그대로 남고,
 * 결과는 테스트 모드의 서버 흉내가 그 기록을 다시 돌려 정한다 (games/tank/src/net/localQuick.ts — 같은 약속의 진짜 SQL 은 games/tank/scripts/pg-check.ts 가 본다).
 */
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SITE = process.env.SITE_DIR ? path.resolve(process.env.SITE_DIR) : path.join(REPO, '_site');
const built = fs.existsSync(path.join(SITE, 'games', 'tank', 'index.html'));
/** 두 탭이 함께 그린다 → 화면은 1배로 (휴대폰의 2.6배로 그리면 바쁜 컴퓨터에서 초당 서너 장까지 떨어져 판이 몇 배 느리게 간다) */
const SCREEN = { viewport: { width: 915, height: 412 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true };
/** 판의 시간은 그린 장면을 따라 흐른다 → 컴퓨터가 바쁘면 늦다. 판을 기다리는 곳은 넉넉히 */
const SLOW = { timeout: 45_000 };

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e?.stack ?? e)));
  await page.route(/supabase\.co/, (r) => r.abort('internetdisconnected'));
  await page.routeWebSocket(/supabase\.co/, (ws) => ws.close());
  await page.goto('/games/tank/index.html?local=1');
  await expect(page.locator('.screen.lobby')).toBeVisible({ timeout: 20_000 });
  return errors;
}
/** 판 화면 (온라인 판에만 있는 게임 중 채팅 단추) */
const hud = (p: Page) => p.locator('.game-chat .gc-btn');
const result = (p: Page) => p.locator('.result-card');
/** ⚡ 빠른 대전 → 안내 창의 [상대 찾기] */
async function seek(p: Page) {
  await p.click('#quick');
  await p.click('#qk-go');
}
/**
 * 이 탭이 여는 판의 씨앗을 고른 것들 가운데 하나로 한다 (false = 원래대로). 진짜 서버는 씨앗을 스스로 정하지만 테스트 모드에서는 판을 여는 기기가 Math.random 으로 뽑는다
 * (rng.ts randomSeed) → 그 값이 고른 씨앗들 가운데 하나가 되게 한다. 짝의 code 도 Math.random 으로 만들므로 한 값으로 굳히지 않는다
 */
const luck = (p: Page, on: boolean) => p.evaluate((list) => {
  const w = window as unknown as { __random?: () => number };
  const real = (w.__random ??= Math.random);
  Math.random = list ? () => (list[Math.floor(real() * list.length)] + 0.5) / 0xffffffff : real;
}, on ? E2E_GAME.seeds : null);
/** 두 탭이 만나 판이 열렸다 (방 화면 없이 바로) */
async function met(a: Page, b: Page) {
  for (const p of [a, b]) await expect(hud(p)).toBeVisible(SLOW);
  for (const p of [a, b]) await expect(p.locator('.quick-modal')).toHaveCount(0);
  for (const p of [a, b]) await luck(p, false);
}
/** 지금 차례인 쪽 (쏜 탄이 날아가고 차례가 바뀌는 몇 초 동안은 아무도 아니다) */
async function onTurn(a: Page, b: Page): Promise<Page> {
  for (const t0 = Date.now(); Date.now() - t0 < SLOW.timeout; await a.waitForTimeout(100)) {
    for (const p of [a, b]) if (await p.locator('.hud.my-turn').count()) return p;
  }
  throw new Error('차례가 오지 않는다');
}
/** 한 발: 파워 리미터를 맞추고 그 힘이 꽉 찰 때까지 스페이스를 눌렀다 뗀다 */
async function shoot(p: Page) {
  const g = (await p.locator('.gauge.power').boundingBox())!;
  await p.mouse.click(g.x + (g.width * E2E_GAME.power) / 100, g.y + g.height / 2);
  await expect(p.locator('.limit-label')).toContainText(`≤${E2E_GAME.power}`);
  await p.keyboard.down('Space');
  await expect(p.locator('.power-fill')).toHaveAttribute('style', new RegExp(`width: ${E2E_GAME.power}%`), SLOW);
  await p.keyboard.up('Space');
  await expect(p.locator('.hud.my-turn')).toHaveCount(0, SLOW);
}
/** 걸어가다 맵 아래로 떨어진다 → 그 턴에 져서 판이 끝난다 */
async function walkOff(p: Page) {
  const key = E2E_GAME.dir > 0 ? 'ArrowRight' : 'ArrowLeft';
  await p.keyboard.down(key);
  await expect(result(p)).toBeVisible(SLOW);
  await p.keyboard.up(key);
}
/** 결과 화면의 실력 점수 줄: 'up' | 'down' | 'same' | 'note' + 글 */
const rate = (p: Page) => p.evaluate(() => {
  const el = document.querySelector('#rate .rate');
  if (!el) return '';
  const kind = ['up', 'down', 'same', 'note'].find((k) => el.classList.contains(k)) ?? '?';
  return `${kind}: ${(el.textContent ?? '').replace(/\s+/g, ' ').trim()}`;
});

test('탱크 빠른 대전 — 두 탭이 짝이 되어 점수 판을 하고, 다른 상대 찾기로 다시 만난다', async ({ browser }) => {
  test.skip(!built, '_site/games/tank 가 없음 (빌드 · assemble-site 먼저)');
  test.setTimeout(240_000);
  const ctx = await browser.newContext(SCREEN);
  const a = await ctx.newPage();
  const b = await ctx.newPage();
  const errA = await open(a);
  const errB = await open(b);

  // 혼자 찾다가 그만둔다: 안내 창(규칙 · 내 탱크 고르기) → 찾기 창 → [그만 찾기]
  await a.click('#quick');
  await expect(a.locator('.quick-box')).toContainText('실력 점수');
  await expect(a.locator('.quick-box')).toContainText('아이템 없이');
  await expect(a.locator('#qk-tank button.sel')).toHaveAttribute('data-v', E2E_GAME.tank);
  await a.click('#qk-tank button[data-v="rabbit"]');
  await expect(a.locator('#qk-tank button.sel')).toHaveCount(1);
  await expect(a.locator('#qk-tank button.sel')).toHaveAttribute('data-v', 'rabbit');
  // 열두빛은 고르는 칸이 없다 (랜덤으로만 나온다) · 고른 탱크는 이 기기에 남는다
  await expect(a.locator('#qk-tank button[data-v="zodiac"]')).toHaveCount(0);
  expect(await a.evaluate(() => JSON.parse(localStorage.getItem('siatank:v1') ?? '{}').tank)).toBe('rabbit');
  await a.click(`#qk-tank button[data-v="${E2E_GAME.tank}"]`);
  await a.click('#qk-go');
  await expect(a.locator('#qk-state')).toContainText('상대를 찾는 중');
  await expect(a.locator('#qk-mine')).toContainText('1000', { timeout: 10_000 });
  await a.click('#qk-stop');
  await expect(a.locator('.quick-modal')).toHaveCount(0);
  await expect(a.locator('.screen.lobby')).toBeVisible();
  // 그만둔 사람과는 짝이 되지 않는다: B 혼자 찾으면 기다린다
  for (const p of [a, b]) await luck(p, true);
  await seek(b);
  await expect(b.locator('#qk-state')).toContainText('상대를 찾는 중');
  await b.waitForTimeout(3000);
  await expect(b.locator('#qk-state')).toContainText('상대를 찾는 중');
  // 빠른 대전 방은 게임방 목록에 나오지 않는다
  await expect(a.locator('#rooms .room-row')).toHaveCount(0);

  // A 도 찾는다 → 방 화면 없이 바로 판
  await seek(a);
  await met(a, b);

  // 한 번씩 쏘고, 다시 차례가 된 쪽이 걸어서 떨어진다 → 두 화면 모두 결과 화면
  const loser = await onTurn(a, b);
  const winner = loser === a ? b : a;
  await shoot(loser);
  expect(await onTurn(a, b), '번갈아 둔다').toBe(winner);
  await shoot(winner);
  expect(await onTurn(a, b), '번갈아 둔다').toBe(loser);
  await walkOff(loser);
  for (const p of [a, b]) {
    await expect(result(p)).toBeVisible(SLOW);
    // '게임방으로'(한 판 더)가 없다: 나가거나 새 상대를 찾는다
    await expect(p.locator('.result-card #again')).toHaveText('⚡ 다른 상대 찾기');
    await expect(p.locator('.result-card #home')).toHaveText('나가기');
    await expect(p.locator('.result-card')).not.toContainText('게임방으로');
    await expect(p.locator('.result-card .hint')).toContainText('빠른 대전은 아이템 없이');
  }
  // 실력 점수 줄: 진 쪽 결과가 닿으면 판이 기록되고 두 사람의 점수가 한 번 움직인다 (1000 대 1000 → +16 / −16).
  // 이긴 쪽 결과가 먼저 닿았으면 '기다리는 중'이었다가, 결과 화면이 다시 물어 채운다
  await expect.poll(() => rate(winner), { timeout: 25_000 }).toBe('up: ⚡ 실력 점수 1000 → 1016 +16 청동');
  await expect.poll(() => rate(loser), { timeout: 25_000 }).toBe('down: ⚡ 실력 점수 1000 → 984 -16 돌');

  // 둘 다 [다른 상대 찾기] → 대기실을 거쳐 바로 찾기 → 다시 만나 둘째 판
  await a.click('.result-card #again');
  await expect(a.locator('#qk-state')).toBeVisible({ timeout: 15_000 });
  await b.click('.result-card #again');
  await met(a, b);

  // 새로고침한 기기는 하던 판으로 돌아온다 (빠른 대전 방은 대기실 목록에 없어 서버에 따로 묻는다)
  await b.reload();
  await expect(hud(b)).toBeVisible(SLOW);
  await expect(b.locator('.screen.lobby')).toHaveCount(0);

  // 다시 들어가는 바로 그때 통신이 끊겼다: 판 상태도 서버의 답도 오지 않는다. 그 판에서 나간 것으로 하지 않고 (AI 가 대신 둔 결과가 나 모르게 점수에 들어간다),
  // 대기실에서 서버에 다시 묻다가 이어지면 그 판으로 돌아간다
  await cuttable(b);
  await cutWhen(b, '다시 들어가는 중');
  await b.reload();
  await expect(b.locator('.page-toast')).toContainText('연결되면 하던 판으로', { timeout: 30_000 });
  await expect(b.locator('.screen.lobby')).toBeVisible();
  await cut(b, null);
  await expect(hud(b)).toBeVisible(SLOW);
  await expect(b.locator('.screen.lobby')).toHaveCount(0);

  // 게임 중 [나가기]: 확인 글에 빠른 대전 안내가 붙는다 → 나가면 대기실
  let asked = '';
  a.once('dialog', (d) => {
    asked = d.message();
    void d.accept();
  });
  await a.click('.hud-top button.quit');
  await expect(a.locator('.screen.lobby')).toBeVisible({ timeout: 15_000 });
  expect(asked).toContain('AI가 대신 조종');
  expect(asked).toContain('빠른 대전: 나가도 판은 끝까지 가고');
  // 나간 사람은 그 판에 붙들리지 않는다: 다시 찾으면 보통 찾기다 (점수는 첫 판 것 그대로)
  await seek(a);
  await expect(a.locator('#qk-state')).toContainText('상대를 찾는 중');
  await expect(a.locator('#qk-mine')).toContainText(winner === a ? '1016' : '984', { timeout: 10_000 });
  await a.waitForTimeout(2500);
  await expect(a.locator('#qk-state')).toContainText('상대를 찾는 중');
  await a.click('#qk-stop');
  await expect(a.locator('.quick-modal')).toHaveCount(0);
  // 남은 사람의 판은 그대로 간다
  await expect(hud(b)).toBeVisible();

  expect(errA, 'A 화면 오류').toEqual([]);
  expect(errB, 'B 화면 오류').toEqual([]);
  await ctx.close();
});

test('탱크 빠른 대전 — 마지막 턴에 끊긴 쪽도 결과를 받고, 이미 끝난 판을 혼자 이어 가지 않는다', async ({ browser }) => {
  test.skip(!built, '_site/games/tank 가 없음 (빌드 · assemble-site 먼저)');
  test.setTimeout(240_000);
  const ctx = await browser.newContext(SCREEN);
  const a = await ctx.newPage();
  const b = await ctx.newPage();
  await cuttable(a);
  await cuttable(b);
  const errA = await open(a);
  const errB = await open(b);

  /** 첫 차례인 쪽이 걸어서 맵 아래로 떨어져 진다. 그 바로 앞에 상대의 연결을 끊는다 → [끝을 본 쪽 (졌다), 끝을 놓친 쪽 (이겼다 · 아직 끊겨 있다)] */
  const fall = async (): Promise<[Page, Page]> => {
    const saw = await onTurn(a, b);
    const missed = saw === a ? b : a;
    await cut(missed, 'in');
    await walkOff(saw);
    return [saw, missed];
  };

  for (const p of [a, b]) await luck(p, true);
  await seek(a);
  await seek(b);
  await met(a, b);

  // 첫 판: 끝을 본 쪽은 점수 줄을 보자마자 다른 상대를 찾으러 나간다 (찾기 창은 바로 뜬다). 끊긴 쪽은 판에 멈춰 있다
  const [saw, missed] = await fall();
  await expect.poll(() => rate(saw), { timeout: 20_000 }).toBe('down: ⚡ 실력 점수 1000 → 984 -16 돌');
  const ending = await result(saw).locator('h2').innerText();
  for (const p of [a, b]) await luck(p, true);
  await saw.click('.result-card #again');
  await expect(saw.locator('#qk-state')).toContainText('상대를 찾는 중', { timeout: 5000 });
  await missed.waitForTimeout(2500);
  await expect(result(missed)).toHaveCount(0);
  await expect(hud(missed)).toBeVisible();
  // 이어지자 놓친 마지막 턴을 받아 같은 끝을 보고, 스스로 결과를 보내 점수 줄을 받는다
  await cut(missed, null);
  await expect(result(missed)).toBeVisible(SLOW);
  await expect(result(missed).locator('h2')).toHaveText(ending);
  await expect.poll(() => rate(missed), { timeout: 20_000 }).toBe('up: ⚡ 실력 점수 1000 → 1016 +16 청동');

  // 둘째 판: 이번에는 끝을 본 쪽이 창을 닫아 버렸다 → 답할 상대가 없다. 서버에 물어 끝난 판인 것을 알고 대기실로 나온다
  await missed.click('.result-card #again');
  await met(a, b);
  const [gone, back] = await fall();
  await expect.poll(() => rate(gone), { timeout: 20_000 }).toContain('down: ⚡ 실력 점수');
  await gone.close({ runBeforeUnload: false });
  await cut(back, null);
  const note = back.locator('.late-modal');
  await expect(note).toContainText('이긴 판이에요', SLOW);
  await expect(note).toContainText('승리로 전적과 실력 점수에 반영됐어요');
  await expect(back.locator('.screen.lobby')).toBeVisible();
  await note.locator('button').click();
  await expect(note).toHaveCount(0);
  // 끝난 판에 붙들리지 않는다: 다시 찾을 수 있다
  await seek(back);
  await expect(back.locator('#qk-state')).toContainText('상대를 찾는 중');
  await back.click('#qk-stop');
  await expect(back.locator('.quick-modal')).toHaveCount(0);

  expect(errA, 'A 화면 오류').toEqual([]);
  expect(errB, 'B 화면 오류').toEqual([]);
  await ctx.close();
});
