import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, type Page } from '@playwright/test';

/**
 * 시아탱크 대기실 · 게임방의 차단: 같은 브라우저의 두 탭(테스트 모드 ?local=1 = BroadcastChannel 대기실)으로
 *  - 채팅의 이름을 누르면 그 사람 ID 로 프로필 창(shared/profile.js — 신고 · 차단 단추가 있는 곳)을 연다
 *  - 차단하면 그 사람이 한 말(앞서 온 것 포함)이 내 화면에서 사라지고 명단 · 방 목록에 🚫, 풀면 다시 보인다
 *  - 게임방: 차단한 사람의 말풍선 · 알림이 나오지 않는다 (상대 화면에는 내 말이 그대로 보인다 — 상대는 모른다)
 *  - 차단한 사람이 나갔다는 안내도 나오지 않는다
 * 테스트 모드에는 로그인이 없으므로 차단 목록 모듈(shared/blocks.js)과 프로필 모듈은 흉내로 바꿔 끼운다.
 * 진짜 차단 목록 모듈의 규칙은 lobby-support.spec.ts 가, 받는 쪽 규칙은 games/tank/tests/{lobby,room}.test.ts 가 본다.
 */
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SITE = process.env.SITE_DIR ? path.resolve(process.env.SITE_DIR) : path.join(REPO, '_site');
const built = fs.existsSync(path.join(SITE, 'games', 'tank', 'index.html'));

const FAKE_BLOCKS = `
const ids = new Set();
const fns = new Set();
window.__blocks = {
  loads: 0,
  set(id, on) { if (on) ids.add(id); else ids.delete(id); for (const f of [...fns]) f(); },
};
export async function loadBlocks() { window.__blocks.loads++; return { ids, names: new Set() }; }
export function isBlocked(id) { return typeof id === 'string' && ids.has(id); }
export function onBlocksChange(fn) { fns.add(fn); return () => fns.delete(fn); }
`;
const FAKE_PROFILE = `
window.__profiles = [];
export function openProfile(userId, opts) { window.__profiles.push({ userId, meId: opts ? opts.meId : null }); }
`;

type Win = { __blocks: { loads: number; set(id: string, on: boolean): void }; __profiles: { userId: string; meId: string | null }[] };

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e?.stack ?? e)));
  await page.route(/supabase\.co/, (r) => r.abort('internetdisconnected'));
  await page.routeWebSocket(/supabase\.co/, (ws) => ws.close());
  const js = (body: string) => ({ status: 200, contentType: 'text/javascript; charset=utf-8', body });
  await page.route(/\/shared\/blocks\.js(\?.*)?$/, (r) => r.fulfill(js(FAKE_BLOCKS)));
  await page.route(/\/shared\/profile\.js(\?.*)?$/, (r) => r.fulfill(js(FAKE_PROFILE)));
  await page.goto('/games/tank/index.html?local=1');
  await expect(page.locator('.screen.lobby')).toBeVisible({ timeout: 20_000 });
  return errors;
}
const myId = (p: Page) => p.evaluate(() => sessionStorage.getItem('siatank:cid') ?? '');
const setBlock = (p: Page, id: string, on: boolean) => p.evaluate(([i, o]) => (window as unknown as Win).__blocks.set(i as string, o as boolean), [id, on] as const);
const say = async (p: Page, form: string, text: string) => {
  await p.locator(`${form} input`).fill(text);
  await p.locator(`${form} input`).press('Enter');
};

test('탱크: 차단한 사람의 채팅 · 말풍선 · 들고 난 안내가 내 화면에 나오지 않고, 이름을 누르면 프로필을 연다', async ({ browser }) => {
  test.skip(!built, '_site/games/tank 가 없음 (빌드 · assemble-site 먼저)');
  test.setTimeout(90_000);
  const ctx = await browser.newContext({ viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true });
  const a = await ctx.newPage();
  const b = await ctx.newPage();
  const errA = await open(a);
  const errB = await open(b);
  const [idA, idB] = [await myId(a), await myId(b)];
  expect(idA).not.toBe(idB);
  // 테스트 모드의 이름 (P + 숫자) — 끝에서 '나갔어요' 안내를 찾을 때 쓴다
  const nameB = (await b.evaluate(() => document.querySelector('.who-me')?.textContent ?? '')).replace(/님$/, '').trim();
  expect(nameB).toMatch(/^P\d+$/);

  // 두 탭이 서로 보인다. 차단 목록은 대기실에 들어올 때 한 번 읽는다
  const people = (p: Page) => p.locator('#people li');
  await expect(people(a)).toHaveCount(2, { timeout: 15_000 });
  await expect(people(b)).toHaveCount(2, { timeout: 15_000 });
  await expect.poll(() => a.evaluate(() => (window as unknown as Win).__blocks?.loads ?? 0)).toBe(1);
  const liB = a.locator(`#people li:has(button.who-btn[data-uid="${idB}"])`);
  await expect(liB).toHaveCount(1);
  await expect(liB).not.toHaveClass(/blocked/);
  // 나 자신은 누를 수 없다 (글자만)
  await expect(a.locator('#people li.me button.who-btn')).toHaveCount(0);

  // B 가 말한다 → A 화면에 보이고, 이름은 그 사람 프로필을 여는 단추
  const LOBBY = '.people-card .chat-form';
  const logA = a.locator('.chat-log');
  await say(b, LOBBY, '안녕 반가워');
  const line = logA.locator('p', { hasText: '안녕 반가워' });
  await expect(line).toHaveCount(1);
  await line.locator(`button.who-btn[data-uid="${idB}"]`).click();
  await expect.poll(() => a.evaluate(() => (window as unknown as Win).__profiles)).toEqual([{ userId: idB, meId: idA }]);
  // 명단의 이름도 같은 창을 연다
  await liB.locator('button.who-btn').click();
  await expect.poll(() => a.evaluate(() => (window as unknown as Win).__profiles.length)).toBe(2);
  // 내가 한 말의 이름은 단추가 아니다
  await say(a, LOBBY, '나도 반가워');
  await expect(logA.locator('p', { hasText: '나도 반가워' }).locator('button')).toHaveCount(0);

  // 차단 → 앞서 온 말까지 사라지고 명단에 🚫 (지우지는 않는다)
  await setBlock(a, idB, true);
  await expect(line).toHaveCount(0);
  await expect(liB).toHaveClass(/blocked/);
  await expect(liB).toContainText('🚫 차단');
  await expect(people(a)).toHaveCount(2);
  await expect(logA.locator('p', { hasText: '나도 반가워' })).toHaveCount(1);
  // 차단한 뒤에 온 말도 나오지 않는다. B 화면에는 그대로 (B 는 모른다)
  await say(b, LOBBY, '두 번째 말');
  await expect(b.locator('.chat-log p', { hasText: '두 번째 말' })).toHaveCount(1);
  await say(a, LOBBY, '세 번째는 내 말');
  await expect(logA.locator('p', { hasText: '세 번째는 내 말' })).toHaveCount(1);
  await expect(logA.locator('p', { hasText: '두 번째 말' })).toHaveCount(0);
  await expect(b.locator('.chat-log p', { hasText: '세 번째는 내 말' })).toHaveCount(1);
  // 풀면 받은 말이 다시 보인다 → 다시 차단
  await setBlock(a, idB, false);
  await expect(line).toHaveCount(1);
  await expect(logA.locator('p', { hasText: '두 번째 말' })).toHaveCount(1);
  await expect(liB).not.toHaveClass(/blocked/);
  await setBlock(a, idB, true);
  await expect(logA.locator('p', { hasText: '두 번째 말' })).toHaveCount(0);

  // B 가 방을 만든다 → A 의 방 목록에 표시
  await b.click('#create');
  await expect(b.locator('.screen.room')).toBeVisible({ timeout: 15_000 });
  const row = a.locator('.room-row');
  await expect(row).toHaveCount(1, { timeout: 15_000 });
  await expect(row).toHaveClass(/has-blocked/);
  await expect(row).toContainText('🚫 차단한 사람이 있는 방이에요');
  await setBlock(a, idB, false);
  await expect(row).not.toHaveClass(/has-blocked/);
  await expect(row).not.toContainText('차단한 사람');
  await setBlock(a, idB, true);
  await expect(row).toHaveClass(/has-blocked/);

  // A 가 그 방에 들어간다 (막지는 않는다) → 자리에 🚫, 말풍선은 나오지 않는다
  await row.getByRole('button', { name: '입장' }).click();
  await expect(a.locator('.screen.room')).toBeVisible({ timeout: 15_000 });
  const slotB = a.locator(`.pslot[data-pid="${idB}"]`);
  await expect(slotB).toHaveClass(/blocked/);
  await expect(slotB.locator('.pi.blk')).toHaveText('🚫 차단한 사람');
  // 좁은 자리에서도 글자가 잘리지 않는다 (이름 줄은 한 줄 · 말줄임이라 따로 둔다)
  expect(await slotB.locator('.pi.blk').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await expect(b.locator(`.pslot[data-pid="${idA}"]`)).toHaveCount(1, { timeout: 15_000 });
  // 말풍선은 다음에 다시 그릴 때 지워지므로, 잠깐이라도 떴는지를 지켜본다 (받는 자리에서 버리는지)
  await a.evaluate((pid) => {
    const w = window as unknown as { __sayB: string[] };
    w.__sayB = [];
    new MutationObserver(() => {
      const el = document.querySelector(`.pslot[data-pid="${pid}"] .say`);
      if (el) w.__sayB.push(el.textContent ?? '');
    }).observe(document.body, { childList: true, subtree: true });
  }, idB);
  const sayB = () => a.evaluate(() => [...new Set((window as unknown as { __sayB: string[] }).__sayB)]);
  await say(b, '.say-form', '방에서 하는 말');
  await expect(b.locator(`.pslot[data-pid="${idB}"] .say`)).toContainText('방에서 하는 말');
  // 내 말은 상대 화면에 그대로 보인다 — 이 말이 건너갔다면 앞의 말도 이미 건너왔다
  await say(a, '.say-form', '내 말은 보여요');
  await expect(b.locator(`.pslot[data-pid="${idA}"] .say`)).toContainText('내 말은 보여요');
  await expect(slotB.locator('.say')).toHaveCount(0);
  await expect(a.locator('.page-toast', { hasText: '방에서 하는 말' })).toHaveCount(0);
  expect(await sayB(), '차단한 사람의 말풍선은 잠깐도 뜨지 않는다').toEqual([]);
  // 자리의 이름을 눌러도 프로필 창 (여기서 차단을 풀 수 있다)
  await slotB.locator('button.who-btn').click();
  await expect.poll(() => a.evaluate(() => (window as unknown as Win).__profiles.at(-1))).toEqual({ userId: idB, meId: idA });
  // 풀면 그 뒤의 말은 말풍선으로 나온다
  await setBlock(a, idB, false);
  await expect(slotB).not.toHaveClass(/blocked/);
  await say(b, '.say-form', '이제 보이는 말');
  await expect(slotB.locator('.say')).toContainText('이제 보이는 말');
  expect(await sayB()).toEqual(['이제 보이는 말']);

  // 대기실로 돌아와 다시 차단 → B 가 나가도 '나갔어요' 안내가 나오지 않는다. 풀면 그 안내가 보인다
  await a.click('#leave');
  await expect(a.locator('.screen.lobby')).toBeVisible({ timeout: 15_000 });
  await setBlock(a, idB, true);
  await b.close();
  await expect(people(a)).toHaveCount(1, { timeout: 15_000 });
  const gone = a.locator('.chat-log p.sys', { hasText: `${nameB} 님이 나갔어요` });
  await expect(gone).toHaveCount(0);
  await setBlock(a, idB, false);
  await expect(gone).toHaveCount(1);

  expect(errA, 'A 화면 오류').toEqual([]);
  expect(errB, 'B 화면 오류').toEqual([]);
  await ctx.close();
});
