import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, type Browser, type Page } from '@playwright/test';

/**
 * 시아탱크 대기실 · 게임방의 차단: 같은 브라우저의 두 탭(테스트 모드 ?local=1 = BroadcastChannel 대기실)으로
 *  - 채팅의 이름을 누르면 그 사람 ID 로 프로필 창(shared/profile.js — 신고 · 차단 단추가 있는 곳)을 연다
 *    · 말에 적힌 보낸 사람이 접속자 명단과 맞지 않으면(꾸민 말) 이름은 글자만 — 엉뚱한 사람의 프로필을 열지 않는다
 *    · 나간 사람이 앞서 한 말에서는 계속 열 수 있다
 *  - 차단하면 그 사람이 한 말(앞서 온 것 포함)이 내 화면에서 사라지고 명단 · 방 목록에 🚫, 풀면 다시 보인다
 *  - 게임방: 차단한 사람의 말풍선 · 알림이 나오지 않는다 (상대 화면에는 내 말이 그대로 보인다 — 상대는 모른다)
 *    · 자리의 이름 단추는 내용이 같은 다시 그리기에서 바뀌지 않는다 (누르는 사이 바뀌면 눌러지지 않는다)
 *  - 차단한 사람이 나갔다는 안내도 나오지 않는다
 *  - 판이 시작되면 열어 둔 프로필 창이 닫히고, 말을 받은 뒤에 차단한 사람의 줄이 게임 중 채팅에 나오지 않는다
 * 테스트 모드에는 로그인이 없으므로 차단 목록 모듈(shared/blocks.js)과 프로필 모듈은 흉내로 바꿔 끼운다.
 * 진짜 차단 목록 모듈의 규칙은 lobby-support.spec.ts 가, 받는 쪽 규칙은 games/tank/tests/{lobby,room,spaced}.test.ts 가 본다.
 */
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SITE = process.env.SITE_DIR ? path.resolve(process.env.SITE_DIR) : path.join(REPO, '_site');
const built = fs.existsSync(path.join(SITE, 'games', 'tank', 'index.html'));

const FAKE_BLOCKS = `
const ids = new Set(window.__preBlocked || []);
const fns = new Set();
window.__blocks = {
  loads: 0,
  loaded: true,
  at: performance.now(),
  set(id, on) { if (on) ids.add(id); else ids.delete(id); for (const f of [...fns]) f(); },
};
export async function loadBlocks() { window.__blocks.loads++; return { ids, names: new Set() }; }
export function blocksLoaded() { return window.__blocks.loaded; }
export function isBlocked(id) { return typeof id === 'string' && ids.has(id); }
export function onBlocksChange(fn) { fns.add(fn); return () => fns.delete(fn); }
`;
const FAKE_PROFILE = `
window.__profiles = [];
window.__profileClosed = 0;
export function openProfile(userId, opts) {
  window.__profiles.push({ userId, meId: opts ? opts.meId : null });
  let closed = false;
  return () => { if (!closed) { closed = true; window.__profileClosed++; } };
}
`;

type Win = {
  __blocks: { loads: number; loaded: boolean; at: number; set(id: string, on: boolean): void };
  __preBlocked?: string[];
  __blockedAt?: number;
  __profiles: { userId: string; meId: string | null }[];
  __profileClosed: number;
  __forge?: BroadcastChannel;
};
type Marked = HTMLElement & { __kept?: boolean; __old?: boolean };

/** blocksDelayMs: 차단 목록 모듈을 이만큼 늦게 준다 (화면을 먼저 그린 뒤에 모듈이 오는 경우) */
async function open(page: Page, blocksDelayMs = 0) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e?.stack ?? e)));
  await page.route(/supabase\.co/, (r) => r.abort('internetdisconnected'));
  await page.routeWebSocket(/supabase\.co/, (ws) => ws.close());
  const js = (body: string) => ({ status: 200, contentType: 'text/javascript; charset=utf-8', body });
  await page.route(/\/shared\/blocks\.js(\?.*)?$/, async (r) => {
    if (blocksDelayMs) await new Promise((done) => setTimeout(done, blocksDelayMs));
    await r.fulfill(js(FAKE_BLOCKS)).catch(() => undefined); // 기다리는 사이 화면이 닫혔으면 그만
  });
  await page.route(/\/shared\/profile\.js(\?.*)?$/, (r) => r.fulfill(js(FAKE_PROFILE)));
  await page.goto('/games/tank/index.html?local=1');
  await expect(page.locator('.screen.lobby')).toBeVisible({ timeout: 20_000 });
  return errors;
}
async function twoTabs(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true });
  const a = await ctx.newPage();
  const b = await ctx.newPage();
  const errA = await open(a);
  const errB = await open(b);
  const [idA, idB] = [await myId(a), await myId(b)];
  expect(idA).not.toBe(idB);
  // 테스트 모드의 이름 (P + 숫자)
  const nameB = (await b.evaluate(() => document.querySelector('.who-me')?.textContent ?? '')).replace(/님$/, '').trim();
  expect(nameB).toMatch(/^P\d+$/);
  // 두 탭이 서로 보인다
  await expect(a.locator('#people li')).toHaveCount(2, { timeout: 15_000 });
  await expect(b.locator('#people li')).toHaveCount(2, { timeout: 15_000 });
  return { ctx, a, b, errA, errB, idA, idB, nameB };
}
const myId = (p: Page) => p.evaluate(() => sessionStorage.getItem('siatank:cid') ?? '');
const setBlock = (p: Page, id: string, on: boolean) => p.evaluate(([i, o]) => (window as unknown as Win).__blocks.set(i as string, o as boolean), [id, on] as const);
const say = async (p: Page, form: string, text: string) => {
  await p.locator(`${form} input`).fill(text);
  await p.locator(`${form} input`).press('Enter');
};
/** 대기실 채널에 채팅 메시지를 직접 싣는다 (고친 프로그램이 보낸 사람을 꾸며 보내는 경우) */
const forge = (p: Page, msg: Record<string, unknown>) =>
  p.evaluate((m) => {
    const w = window as unknown as Win;
    w.__forge ??= new BroadcastChannel('siatank:lobby:main');
    w.__forge.postMessage({ k: 'forger', type: 'msg', msg: m });
  }, msg);
const GHOST = '99999999-9999-4999-8999-999999999999';

test('탱크: 차단한 사람의 채팅 · 말풍선 · 들고 난 안내가 내 화면에 나오지 않고, 이름을 누르면 프로필을 연다', async ({ browser }) => {
  test.skip(!built, '_site/games/tank 가 없음 (빌드 · assemble-site 먼저)');
  test.setTimeout(120_000);
  const { ctx, a, b, errA, errB, idA, idB, nameB } = await twoTabs(browser);

  // 차단 목록은 대기실에 들어올 때 한 번 읽는다
  const people = (p: Page) => p.locator('#people li');
  const loads = () => a.evaluate(() => (window as unknown as Win).__blocks?.loads ?? 0);
  await expect.poll(loads).toBe(1);
  // 그 읽기가 실패해 목록이 없는 채라면, 탭이 다시 보일 때 간격을 두지 않고 바로 다시 읽는다
  await a.evaluate(() => {
    (window as unknown as Win).__blocks.loaded = false;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(loads).toBe(2);
  await a.evaluate(() => {
    (window as unknown as Win).__blocks.loaded = true;
  });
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

  // 꾸민 말: 말에 적힌 보낸 사람이 접속자 명단과 맞지 않으면 이름은 글자만 (엉뚱한 사람의 프로필 · 신고로 가지 않는다)
  await forge(b, { t: 'chat', name: nameB, text: '꾸민 말 하나', from: GHOST }); // 명단에 없는 ID
  await forge(b, { t: 'chat', name: '다른이름', text: '꾸민 말 둘', from: idB }); // 남의 ID 에 다른 이름
  await forge(b, { t: 'chat', name: nameB, text: '꾸민 말 셋' }); // ID 없음 (예전 탭도 이렇게 보낸다)
  for (const t of ['꾸민 말 하나', '꾸민 말 둘', '꾸민 말 셋']) {
    const forged = logA.locator('p', { hasText: t });
    await expect(forged).toHaveCount(1);
    await expect(forged.locator('button')).toHaveCount(0);
  }
  // 진짜로 보낸 말의 단추는 그대로
  await expect(line.locator(`button.who-btn[data-uid="${idB}"]`)).toHaveCount(1);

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

  // 자리의 이름 단추는 내용이 같은 다시 그리기에서 바뀌지 않는다 (접속 신호 · 방 목록 읽기 때마다 그리므로, 바뀌면 누르는 사이 눌림이 사라진다).
  // 대기실 채팅 한 줄 → 대기실 세션이 알림 → 게임방 화면을 다시 그린다. 제목은 그릴 때마다 새로 넣으므로 그렸는지는 제목으로 안다.
  // (연결 확인 표시가 걷히는 등 자리 내용이 정말 바뀌는 때와 겹칠 수 있어, 겹치지 않은 한 번을 기다린다)
  await expect(async () => {
    await a.evaluate((pid) => {
      (document.querySelector(`.pslot[data-pid="${pid}"] button.who-btn`) as Marked).__kept = true;
      (document.querySelector('#title small') as Marked).__old = true;
    }, idB);
    await forge(b, { t: 'chat', name: 'X', text: '다시 그리기' });
    await expect.poll(() => a.evaluate(() => !(document.querySelector('#title small') as Marked | null)?.__old), { timeout: 3_000 }).toBe(true);
    expect(await a.evaluate((pid) => !!(document.querySelector(`.pslot[data-pid="${pid}"] button.who-btn`) as Marked | null)?.__kept, idB)).toBe(true);
  }).toPass({ timeout: 20_000 });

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
  // 나간 사람이 앞서 한 말에서는 계속 프로필(신고 · 차단)을 열 수 있다
  await expect(line).toHaveCount(1);
  await expect(line.locator(`button.who-btn[data-uid="${idB}"]`)).toHaveCount(1);
  const opened = await a.evaluate(() => (window as unknown as Win).__profiles.length);
  await line.locator(`button.who-btn[data-uid="${idB}"]`).click();
  await expect.poll(() => a.evaluate(() => (window as unknown as Win).__profiles.length)).toBe(opened + 1);

  expect(errA, 'A 화면 오류').toEqual([]);
  expect(errB, 'B 화면 오류').toEqual([]);
  await ctx.close();
});

test('탱크: 판이 시작되면 열어 둔 프로필 창이 닫히고, 말을 받은 뒤에 차단한 사람의 줄은 게임 중 채팅에 나오지 않는다', async ({ browser }) => {
  test.skip(!built, '_site/games/tank 가 없음 (빌드 · assemble-site 먼저)');
  test.setTimeout(120_000);
  const { ctx, a, b, errA, errB, idA, idB } = await twoTabs(browser);

  // B 가 방을 만들고 A 가 들어간다
  await b.click('#create');
  await expect(b.locator('.screen.room')).toBeVisible({ timeout: 15_000 });
  const row = a.locator('.room-row');
  await expect(row).toHaveCount(1, { timeout: 15_000 });
  await row.getByRole('button', { name: '입장' }).click();
  await expect(a.locator('.screen.room')).toBeVisible({ timeout: 15_000 });
  const slotB = a.locator(`.pslot[data-pid="${idB}"]`);
  await expect(b.locator(`.pslot[data-pid="${idA}"]`)).toHaveCount(1, { timeout: 15_000 });

  // B 가 말한다 (아직 차단 전 → A 화면에 말풍선) → A 가 그 자리의 이름을 눌러 프로필을 열고, 거기서 차단한다
  await say(b, '.say-form', '차단 전에 한 말');
  await expect(slotB.locator('.say')).toContainText('차단 전에 한 말');
  await slotB.locator('button.who-btn').click();
  await expect.poll(() => a.evaluate(() => (window as unknown as Win).__profiles)).toEqual([{ userId: idB, meId: idA }]);
  await setBlock(a, idB, true);
  await expect(slotB).toHaveClass(/blocked/);
  // 떠 있던 말풍선도 바로 사라진다
  await expect(slotB.locator('.say')).toHaveCount(0);
  expect(await a.evaluate(() => (window as unknown as Win).__profileClosed)).toBe(0);

  // A 레디 → B(방장) 시작 → 두 화면에 판이 뜬다
  await a.click('#start');
  await expect(b.locator('#start')).toBeEnabled({ timeout: 15_000 });
  await b.click('#start');
  const chatBtn = (p: Page) => p.locator('.game-chat .gc-btn');
  await expect(chatBtn(a)).toBeVisible({ timeout: 40_000 });
  await expect(chatBtn(b)).toBeVisible({ timeout: 40_000 });
  // 프로필 창을 연 채였다 → 판을 가리지 않게 닫혔다
  await expect.poll(() => a.evaluate(() => (window as unknown as Win).__profileClosed)).toBe(1);

  // 게임 중 채팅은 최근 6줄을 다시 보여 준다 → 차단하기 전에 받은 말도, 차단한 뒤의 말도 나오지 않는다
  const gameSay = async (p: Page, text: string) => {
    await chatBtn(p).click();
    await p.locator('.game-chat .gc-form input').fill(text);
    await p.locator('.game-chat .gc-form input').press('Enter');
  };
  const logA = a.locator('.game-chat .gc-log');
  const logB = b.locator('.game-chat .gc-log');
  await gameSay(b, '게임 중 상대 말');
  await expect(logB.locator('p', { hasText: '게임 중 상대 말' })).toHaveCount(1);
  await gameSay(a, '게임 중 내 말');
  await expect(logA.locator('p', { hasText: '게임 중 내 말' })).toHaveCount(1);
  // 내 말은 상대 화면에 보인다 — 이 말이 건너갔다면 앞의 상대 말도 이미 건너왔다
  await expect(logB.locator('p', { hasText: '게임 중 내 말' })).toHaveCount(1);
  await expect(logA).not.toContainText('차단 전에 한 말');
  await expect(logA).not.toContainText('게임 중 상대 말');
  // 상대 화면에는 자기가 한 말이 다 남아 있다 (상대는 모른다)
  await expect(logB).toContainText('차단 전에 한 말');

  expect(errA, 'A 화면 오류').toEqual([]);
  expect(errB, 'B 화면 오류').toEqual([]);
  await ctx.close();
});

test('탱크: 차단 목록 모듈이 화면보다 늦게 와도, 받자마자 그려 둔 화면에 차단을 적용한다', async ({ browser }) => {
  test.skip(!built, '_site/games/tank 가 없음 (빌드 · assemble-site 먼저)');
  test.setTimeout(90_000);
  const ctx = await browser.newContext({ viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true });
  const b = await ctx.newPage();
  const errB = await open(b);
  const idB = await myId(b);
  // A: 이 페이지는 B 를 차단한 목록을 이미 갖고 있다 (같은 모듈을 쓰는 프로필 창이 먼저 읽어 둔 경우) — 새로 읽어도 목록이 같아 모듈은 알리지 않는다.
  // 모듈은 3초 뒤에 온다 → 그 전에 대기실은 B 를 차단 표시 없이 그려 둔다
  const a = await ctx.newPage();
  await a.addInitScript((id) => {
    (window as unknown as Win).__preBlocked = [id];
  }, idB);
  const errA = await open(a, 3_000);
  const liB = a.locator(`#people li:has(button.who-btn[data-uid="${idB}"])`);
  await expect(liB).toHaveCount(1, { timeout: 15_000 });
  await a.evaluate((uid) => {
    const w = window as unknown as Win;
    const check = () => {
      if (w.__blockedAt === undefined && document.querySelector(`#people li.blocked button.who-btn[data-uid="${uid}"]`)) w.__blockedAt = performance.now();
    };
    new MutationObserver(check).observe(document.body, { childList: true, subtree: true, attributes: true });
    check();
  }, idB);
  await expect(liB).toHaveClass(/blocked/, { timeout: 15_000 });
  // 다른 일(방 목록 읽기 등)로 다시 그려질 때까지 기다린 것이 아니라, 모듈을 받은 그때 그렸다
  const gap = await a.evaluate(() => {
    const w = window as unknown as Win;
    return (w.__blockedAt ?? Infinity) - w.__blocks.at;
  });
  expect(gap, '모듈을 받은 뒤 차단 표시가 나오기까지 (ms)').toBeLessThan(1_500);

  expect(errA, 'A 화면 오류').toEqual([]);
  expect(errB, 'B 화면 오류').toEqual([]);
  await ctx.close();
});
