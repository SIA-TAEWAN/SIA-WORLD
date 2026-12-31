import fs from 'node:fs';
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';

/**
 * 로비 🌟 해피코인 칸의 '📒 코인 내역' (shared/coin-history.js · SQL my_coin_history).
 * 운영 Supabase 에는 닿지 않는다: 로그인 세션을 localStorage 에 넣어 두고, supabase.co 로 가는 요청은 모두 여기서 대답한다
 * (my_profile · claim_attendance · my_coin_history 만 값이 있고 나머지는 빈 값). SQL 쪽 검사는 scripts/pg-coin-history.ts.
 * 화면 그림: SHOT_DIR=<폴더> 를 주면 창을 찍어 둔다.
 */

const SHOT_DIR = process.env.SHOT_DIR ? path.resolve(process.env.SHOT_DIR) : '';
const UID = '00000000-0000-4000-8000-000000000002';
const DAY = 86_400_000;

interface Row { d: string; k: string; c: number; g?: string; n?: number; r?: string; t?: string }
interface History { balance: number; days: number; from: string; to: string; got: number; spent: number; more: boolean; rows: Row[] }
/** history: my_coin_history 의 대답. fail: 그 대신 서버 오류. calls: 부른 횟수 · args: 받은 인자 · hold: 있으면 이것이 끝난 뒤에 대답한다 (늦게 오는 응답) */
interface Fake { history: History; fail: boolean; calls: number; args: unknown[]; hold?: Promise<void> }

/** 받은 합 · 쓴 합 · 지갑(= 받은 것 − 쓴 것, 새 계정)을 줄에서 계산해 응답을 만든다 */
function historyOf(rows: Row[], extra: Partial<History> = {}): History {
  const got = rows.filter((r) => r.c > 0).reduce((a, r) => a + r.c, 0);
  const spent = -rows.filter((r) => r.c < 0).reduce((a, r) => a + r.c, 0);
  return { balance: got - spent, days: 30, from: '2026-11-26', to: '2026-12-25', got, spent, more: false, rows, ...extra };
}

/** 사람이 쓴 글에 HTML · 게임 이름이 들어 있어도 글자 그대로 보여야 한다 */
const MEMO = '시아팡팡 오류 제보 감사 <img src=x onerror="window.__xss=1"> <b>굵게</b>';

/** 종류가 섞인 응답 (서버가 주는 순서: 날짜 내림차순, 같은 날은 종류 순서 · 판은 게임 id 순서) */
const MIXED: Row[] = [
  { d: '2026-12-25', k: 'attend', n: 7, c: 110 },
  { d: '2026-12-25', k: 'gift', t: MEMO, c: 500 },
  { d: '2026-12-25', k: 'gift', c: 30 },
  { d: '2026-12-25', k: 'invite', r: 'inviter', n: 2, c: 100 },
  { d: '2026-12-25', k: 'event', t: '크리스마스 함께 이벤트', c: 80 },
  { d: '2026-12-25', k: 'weekend', g: 'pang', c: 100 },
  { d: '2026-12-25', k: 'league', n: 2, c: 100 },
  { d: '2026-12-25', k: 'pleague', g: 'block', n: 1, c: 200 },
  { d: '2026-12-25', k: 'top', g: 'running', c: 50 },
  { d: '2026-12-25', k: 'mission', g: 'fruit', c: 35 },
  { d: '2026-12-25', k: 'mission', g: 'idle', c: 3 },
  // 숨긴 게임(카지노의 블랙잭 · 포커, 맞고)의 판은 이름 없이 한 줄로 모인다
  { d: '2026-12-25', k: 'play', g: 'blackjack', n: 4, c: 4 },
  { d: '2026-12-25', k: 'play', g: 'matgo', n: 5, c: 5 },
  { d: '2026-12-25', k: 'play', g: 'pang', n: 3, c: 3 },
  { d: '2026-12-25', k: 'play', g: 'poker', n: 3, c: 3 },
  { d: '2026-12-25', k: 'play', g: 'race', n: 1, c: 1 },
  { d: '2026-12-25', k: 'spend', g: 'shop', r: 'emoji-star', c: -80 },
  { d: '2026-12-25', k: 'spend', g: 'knights', r: '6f1c2a34-0000-4000-8000-00000000abcd', c: -30 },
  { d: '2026-12-24', k: 'invite', r: 'invitee', c: 100 },
  { d: '2026-12-24', k: 'weekend', g: 'casino', c: 100 }, // 관리자가 숨긴 게임을 주말 게임으로 골랐던 주: 이름 없이
  { d: '2026-12-24', k: 'play', g: 'target', n: 2, c: 2 }, // 목록에 없는 예전 게임
  { d: '2026-12-24', k: 'spend', g: 'character', r: 'tank:cat', c: -80 },
  { d: '2026-12-24', k: 'spend', g: 'pang', r: 'theme:night', c: -40 },
  { d: '2026-12-24', k: 'spend', g: 'village', r: 'land:2', c: -8 },
  { d: '2026-12-24', k: 'spend', g: 'village', r: 'special:pavilion', c: -20 },
  { d: '2026-12-24', k: 'spend', g: 'openvillage', r: 'landmark:3', c: -50 },
  { d: '2026-12-24', k: 'spend', g: 'openvillage', r: 'paint:4', c: -5 },
  { d: '2026-12-24', k: 'spend', g: 'nyang', r: 'buy:3', c: -10 },
  { d: '2026-12-24', k: 'spend', g: 'tower', r: 'look:1', c: -24 },
  { d: '2026-12-24', k: 'spend', g: 'hsummon', r: 'v12', c: -100 },
  { d: '2026-12-24', k: 'spend', g: 'mystery', r: 'x:1', c: -7 }, // 모르는 게임
  { d: '2026-12-24', k: 'spend', g: 'race', r: 'odd', c: -3 }, // 아는 게임의 모르는 모양
  { d: '2026-11-26', k: 'attend', n: 1, c: 10 },
  { d: '2026-11-26', k: 'future_kind', c: 5 }, // 화면이 아직 모르는 종류: 빼지 않는다
];

/** 화면에 보여야 하는 줄: [글, 작은 글, 금액] (게임 이름은 shared/brand.js 가 '해피' 로 바꾼 뒤) */
const WANT: Record<string, [string, string, string][]> = {
  '오늘 · 12월 25일 (금)': [
    ['출석 보상', '연속 7일째', '받음 +110'],
    ['운영자 선물', MEMO, '받음 +500'],
    ['운영자 선물', '', '받음 +30'],
    ['친구 초대 보상', '친구 2명', '받음 +100'],
    ['함께 이벤트 보상', '크리스마스 함께 이벤트', '받음 +80'],
    ['주말 이벤트 보상', '해피팡팡', '받음 +100'],
    ['주간리그 2등 상금', '', '받음 +100'],
    ['퍼즐 주간리그 1등 상금', '해피블록', '받음 +200'],
    ['오늘의 도전 1위 보상', '해피레이스', '받음 +50'],
    ['미션 보상', '해피과일', '받음 +35'],
    ['미션 보상', '엘리멘탈 나이츠 키우기', '받음 +3'],
    ['해피팡팡 3판', '', '받음 +3'],
    ['해피레이스 1판', '', '받음 +1'],
    ['다른 게임 12판', '', '받음 +12'],
    ['꾸미기 상점', '닉네임 장식 · 별', '씀 −80'],
    ['엘리멘탈 나이츠 상점', '', '씀 −30'],
  ],
  '어제 · 12월 24일 (목)': [
    ['초대로 가입한 보상', '', '받음 +100'],
    ['주말 이벤트 보상', '', '받음 +100'],
    ['다른 게임 2판', '', '받음 +2'],
    ['캐릭터 열기', '고양이 · 해피탱크', '씀 −80'],
    ['해피팡팡 테마', '', '씀 −40'],
    ['해피마을 땅 넓히기', '', '씀 −8'],
    ['해피마을 특별 건물', '', '씀 −20'],
    ['오픈빌리지 랜드마크', '', '씀 −50'],
    ['오픈빌리지 건물 색 바꾸기', '', '씀 −5'],
    ['해피집사 상점', '', '씀 −10'],
    ['해피의탑 외형 바꾸기', '', '씀 −24'],
    ['엘리멘탈 소환사 상점', '', '씀 −100'],
    ['해피코인 사용', '', '씀 −7'],
    ['해피레이스에서 사용', '', '씀 −3'],
  ],
  '11월 26일 (목)': [
    ['출석 보상', '', '받음 +10'],
    ['해피코인 받음', '', '받음 +5'],
  ],
};

/** 본 로비에 나오면 안 되는 이름 (games.js 의 hidden 게임과 그 안의 게임) */
const HIDDEN_NAMES = /맞고|고스톱|카지노|포커|홀덤|블랙잭|룰렛|matgo|gostop|casino|poker|holdem|blackjack|roulette/i;

const iso = (ms: number) => new Date(ms).toISOString();
const fmt = (n: number) => n.toLocaleString('ko-KR');

/** 로그인한 채로 로비를 열고 🌟 해피코인 칸을 펼친다 */
async function openLobby(page: Page, f: Fake) {
  const user = { id: UID, aud: 'authenticated', role: 'authenticated', email: 'happy@sia-world.local', app_metadata: {}, user_metadata: {}, created_at: iso(Date.now() - 40 * DAY) };
  await page.addInitScript(([u]) => {
    const exp = Math.floor(Date.now() / 1000) + 86400;
    const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
    // 서명은 아무도 확인하지 않는다 (요청이 모두 테스트 안에서 끝난다)
    const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: (u as { id: string }).id, role: 'authenticated', exp })}.x`;
    localStorage.setItem('sia-world-auth', JSON.stringify({ access_token: token, refresh_token: 'r', token_type: 'bearer', expires_in: 86400, expires_at: exp, user: u }));
  }, [user]);
  await page.routeWebSocket(/supabase\.co/, (ws) => ws.close());
  await page.route(/supabase\.co/, async (route) => {
    const url = new URL(route.request().url());
    const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (url.pathname.startsWith('/auth/v1/')) return json(url.pathname.endsWith('/user') ? user : {});
    const rpc = /^\/rest\/v1\/rpc\/(\w+)$/.exec(url.pathname)?.[1];
    if (!rpc) return json([]);
    if (rpc === 'my_profile') return json({ login_id: 'happy', nickname: '별이', is_admin: false });
    // 오늘 출석은 이미 받은 지갑 (로비의 숫자 850 — 내역을 읽으면 그 값으로 맞춰진다)
    if (rpc === 'claim_attendance') return json({ granted: false, siaDaily: 0, siaBonus: 0, siaGot: 0, streak: 3, chips: 10000, nyang: 10000, siaCoins: 850, chipsRefillsLeft: 5, nyangRefillsLeft: 5 });
    if (rpc === 'my_coin_history') {
      f.calls++;
      let args: unknown = null;
      try { args = route.request().postDataJSON(); } catch { /* 인자 없음 */ }
      f.args.push(args);
      if (f.hold) await f.hold;
      return f.fail ? json({ code: 'P0001', message: 'boom', details: null, hint: null }, 400) : json(f.history);
    }
    return json(null);
  });
  await page.goto('/index.html');
  await expect(page.locator('#lobby-view')).toBeVisible({ timeout: 20_000 });
  await page.locator('#folds').getByRole('button', { name: /해피코인/ }).click();
  await expect(page.locator('#coinlog-btn')).toBeVisible();
}

const dim = (page: Page) => page.locator('#coinlog-dim');
const dialog = (page: Page) => page.getByRole('dialog', { name: '📒 해피코인 내역' });
const openBtn = (page: Page) => page.getByRole('button', { name: '📒 코인 내역' });
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
async function shot(page: Page, name: string) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}-${page.viewportSize()!.width}.png`) });
}

for (const [w, hgt] of [[360, 700], [1280, 800]] as const) {
  test(`코인 내역: 종류가 섞인 응답 → 날짜 묶음 · 줄 · 합계 (${w}px)`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e?.stack ?? e)));
    const f: Fake = { history: historyOf(MIXED), fail: false, calls: 0, args: [] };
    let fetched = false;
    page.on('request', (r) => { if (r.url().includes('coin-history.js')) fetched = true; });
    await openLobby(page, f);

    // 단추를 누르기 전에는 파일도 받지 않고 서버도 부르지 않는다
    await expect(dim(page)).toBeHidden();
    await expect(page.locator('#w-coins')).toHaveText('850');
    expect(fetched, '누르기 전에는 화면 파일을 받지 않는다').toBe(false);
    expect(f.calls).toBe(0);
    expect(await noOverflow(page), '칸을 펼친 로비: 가로 스크롤 없음').toBe(true);
    await shot(page, '0-fold');

    await openBtn(page).click();
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page).locator('.ch-day').first()).toBeVisible({ timeout: 15_000 });
    expect(f.calls).toBe(1);
    expect(f.args[0] ?? {}, '사람을 인자로 보내지 않는다 (서버가 auth.uid() 만 본다)').toEqual({});

    // 맨 위: 지금 해피코인 · 최근 30일에 받은 것 / 쓴 것 (서버가 센 값)
    const h = f.history;
    await expect(dialog(page).locator('.ch-now')).toHaveText(`지금 해피코인🌟 ${fmt(h.balance)}`);
    await expect(dialog(page).locator('.ch-range')).toHaveText(`최근 30일 · 받은 +${fmt(h.got)} · 쓴 −${fmt(h.spent)}`);
    // 로비의 지갑 숫자도 방금 읽은 값으로
    await expect(page.locator('#w-coins')).toHaveText(fmt(h.balance));
    await expect(page.locator('#fold-coins')).toHaveText(fmt(h.balance));

    // 날짜 묶음과 줄 (순서까지)
    const days = dialog(page).locator('.ch-day');
    await expect(days.locator('h3')).toHaveText(Object.keys(WANT));
    for (const [i, [label, lines]] of Object.entries(WANT).entries()) {
      const rows = days.nth(i).locator('.ch-row');
      await expect(rows.locator('.ch-text'), label).toHaveText(lines.map(([text]) => text));
      await expect(rows.locator('.ch-amt'), label).toHaveText(lines.map(([, , amt]) => amt));
      const subs = await rows.evaluateAll((els) => els.map((el) => el.querySelector('small')?.textContent ?? ''));
      expect(subs, `${label} 작은 글`).toEqual(lines.map(([, sub]) => sub));
      // 받은 줄 · 쓴 줄은 부호와 같은 쪽 표시를 단다 (색만으로 가르지 않는다)
      const sides = await rows.evaluateAll((els) => els.map((el) => (el.classList.contains('spent') ? '씀' : el.classList.contains('got') ? '받음' : '?')));
      expect(sides, `${label} 받음 · 씀`).toEqual(lines.map(([, , amt]) => amt.split(' ')[0]));
    }
    // 줄을 하나도 버리지 않았다: 화면의 금액을 모두 더하면 지갑 (숨긴 게임 · 모르는 종류 포함)
    const shown = await dialog(page).locator('.ch-amt').evaluateAll((els) => els.map((el) => Number((el.lastChild?.textContent ?? '').replace('−', '-').replace(/[+,]/g, ''))));
    expect(shown.reduce((a, b) => a + b, 0), '화면 금액의 합 = 지갑').toBe(h.balance);
    expect(shown.filter((c) => c > 0).reduce((a, b) => a + b, 0)).toBe(h.got);

    // 숨긴 게임의 이름은 창에도, 로비 어디에도 없다
    expect(await dim(page).innerText(), '창의 글').not.toMatch(HIDDEN_NAMES);
    expect(await page.locator('body').innerText(), '로비의 글').not.toMatch(HIDDEN_NAMES);

    // 서버에서 온 글은 글자로만: 요소가 생기지 않고 스크립트도 돌지 않는다. 사람이 쓴 메모는 쓴 그대로 (게임 이름도 바꾸지 않는다)
    const quote = dialog(page).locator('.ch-quote');
    await expect(quote).toHaveCount(1);
    await expect(quote).toHaveText(MEMO);
    await expect(quote).toHaveAttribute('data-nobrand', '');
    await expect(dialog(page).locator('.ch-what img, .ch-what b, .ch-what script')).toHaveCount(0);
    await expect(dialog(page).locator('img:not(.ch-face)')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss), '서버 글자를 HTML 로 넣지 않는다').toBeUndefined();
    // 게임 이름은 그냥 글자다 (data-nobrand 아래가 아니라서 brand.js 가 '해피' 로 바꿨다)
    expect(await dialog(page).locator('.ch-text').first().evaluate((el) => !!el.closest('[data-nobrand]'))).toBe(false);

    // 범위 안내 (맨 아래) · 잘렸다는 안내는 없다
    await expect(dialog(page).locator('.ch-note')).toHaveText(['최근 30일 내역이에요 (11월 26일 ~ 12월 25일)']);

    // 좁은 화면에서도 넘치거나 잘리지 않는다: 가로 스크롤 없음 · 목록이 옆으로 밀리지 않음 · 금액 알약이 창 안에
    expect(await noOverflow(page), '가로 스크롤 없음').toBe(true);
    const fit = await dialog(page).evaluate((box) => {
      const list = box.querySelector('.ch-list')!;
      const edge = list.getBoundingClientRect();
      const out = [...box.querySelectorAll('.ch-amt, .ch-what, .ch-sum, .ch-day h3')].filter((el) => {
        const r = el.getBoundingClientRect();
        return r.left < edge.left - 0.5 || r.right > edge.right + 0.5 || r.width <= 0;
      }).length;
      const b = box.getBoundingClientRect();
      return { out, sideways: list.scrollWidth > list.clientWidth, inView: b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight, scrolls: list.scrollHeight > list.clientHeight };
    });
    expect(fit, '창 안에 다 들어온다 (긴 목록은 위아래로만 넘긴다)').toEqual({ out: 0, sideways: false, inView: true, scrolls: true });
    // 화면에 붙은 ⚙️ 단추가 닫기 단추를 가리지 않는다
    const covered = await page.evaluate(() => {
      const a = document.getElementById('coinlog-close')!.getBoundingClientRect();
      const b = document.getElementById('sia-sound-btn')?.getBoundingClientRect();
      return !!b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    });
    expect(covered, '⚙️ 단추와 닫기 단추가 겹치지 않는다').toBe(false);
    await shot(page, '1-mixed');
    if (SHOT_DIR) {
      await dialog(page).locator('.ch-list').evaluate((el) => { el.scrollTop = el.scrollHeight; });
      await shot(page, '2-mixed-end');
    }

    // 닫기 세 가지: Esc · 바깥 누르기 · 닫기 단추 — 닫으면 초점이 단추로 돌아온다
    await expect(dialog(page).getByRole('button', { name: '닫기' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dim(page)).toBeHidden();
    await expect(openBtn(page)).toBeFocused();

    await openBtn(page).click();
    await expect(dialog(page).locator('.ch-day').first()).toBeVisible();
    await dialog(page).locator('.ch-row').first().click(); // 창 안을 눌러도 닫히지 않고, 그 뒤에도 Esc 가 듣는다
    await expect(dim(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dim(page)).toBeHidden();
    await expect(openBtn(page)).toBeFocused();

    await openBtn(page).click();
    await expect(dialog(page).locator('.ch-day').first()).toBeVisible();
    await dim(page).click({ position: { x: 4, y: 4 } });
    await expect(dim(page)).toBeHidden();
    await expect(openBtn(page)).toBeFocused();

    await openBtn(page).click();
    await expect(dialog(page).locator('.ch-day').first()).toBeVisible();
    await dialog(page).getByRole('button', { name: '닫기' }).click();
    await expect(dim(page)).toBeHidden();
    await expect(openBtn(page)).toBeFocused();
    // 열 때마다 새로 읽고, 닫으면 줄을 지운다
    expect(f.calls).toBe(4);
    await expect(page.locator('#coinlog-body')).toBeEmpty();
    expect(errors, '잡히지 않은 오류').toEqual([]);
  });
}

test('코인 내역: 내역이 없으면 빈 상태', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  const f: Fake = { history: historyOf([], { balance: 850 }), fail: false, calls: 0, args: [] };
  await openLobby(page, f);
  await openBtn(page).click();
  await expect(dialog(page).locator('.ch-empty')).toContainText('아직 내역이 없어요', { timeout: 15_000 });
  await expect(dialog(page).locator('.ch-day')).toHaveCount(0);
  await expect(dialog(page).locator('.ch-now')).toHaveText('지금 해피코인🌟 850');
  await expect(dialog(page).locator('.ch-range')).toHaveText('최근 30일 · 받은 0 · 쓴 0');
  await expect(dialog(page).locator('.ch-note')).toHaveText(['최근 30일 내역이에요 (11월 26일 ~ 12월 25일)']);
  expect(await noOverflow(page), '가로 스크롤 없음').toBe(true);
  await shot(page, '3-empty');
});

test('코인 내역: 쓴 줄이 잘렸으면 안내 한 줄', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  const rows: Row[] = [
    { d: '2026-12-25', k: 'play', g: 'pang', n: 2, c: 2 },
    { d: '2026-12-25', k: 'spend', g: 'pang', r: 'theme:night', c: -40 },
    { d: '2026-12-24', k: 'spend', g: 'tower', r: 'look:3', c: -24 },
  ];
  // 서버는 쓴 줄을 가장 최근 것만 주고(more), 합은 전부 센다 → 쓴 합이 줄의 합보다 크다
  const f: Fake = { history: historyOf(rows, { more: true, spent: 904, balance: 98 }), fail: false, calls: 0, args: [] };
  await openLobby(page, f);
  await openBtn(page).click();
  await expect(dialog(page).locator('.ch-note.more')).toHaveText('쓴 내역이 많아 가장 최근 2건만 보여요. 위의 합계는 기간 전체를 센 값이에요', { timeout: 15_000 });
  await expect(dialog(page).locator('.ch-range')).toHaveText('최근 30일 · 받은 +2 · 쓴 −904');
  await expect(dialog(page).locator('.ch-note')).toHaveCount(2);
  expect(await noOverflow(page), '가로 스크롤 없음').toBe(true);
  await shot(page, '4-more');
});

test('코인 내역: 불러오지 못하면 알리고 다시 시도', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e?.stack ?? e)));
  const f: Fake = { history: historyOf(MIXED), fail: true, calls: 0, args: [] };
  await openLobby(page, f);

  // ① 화면 파일을 못 받은 때 (끊긴 망): 창은 뜨고, 알림과 다시 시도
  let blockFile = true;
  await page.route(/\/shared\/coin-history\.js/, (route) => (blockFile ? route.abort() : route.continue()));
  await openBtn(page).click();
  await expect(dialog(page).getByRole('alert')).toHaveText('불러오지 못했어요', { timeout: 15_000 });
  const retry = dialog(page).getByRole('button', { name: '다시 시도' });
  await expect(retry).toBeVisible();
  await expect(dialog(page).locator('.ch-day')).toHaveCount(0);
  expect(f.calls, '파일이 없으면 서버도 부르지 않는다').toBe(0);
  await shot(page, '5-failed');

  // ② 파일은 받았지만 서버가 오류를 준 때: 같은 알림
  blockFile = false;
  await retry.click();
  await expect.poll(() => f.calls).toBe(1);
  await expect(dialog(page).getByRole('alert')).toHaveText('불러오지 못했어요');
  await expect(dialog(page).locator('.ch-day')).toHaveCount(0);
  // 다시 시도를 누른 뒤에도 초점이 창 안에 있다 (Esc 가 듣는다)
  expect(await page.evaluate(() => !!document.activeElement?.closest('#coinlog-dim'))).toBe(true);

  // ③ 다시 시도 → 내역이 나온다
  f.fail = false;
  await dialog(page).getByRole('button', { name: '다시 시도' }).click();
  await expect(dialog(page).locator('.ch-day')).toHaveCount(3, { timeout: 15_000 });
  await expect(dialog(page).getByRole('alert')).toHaveCount(0);
  await expect(dialog(page).getByRole('button', { name: '다시 시도' })).toHaveCount(0);
  expect(f.calls).toBe(2);
  await page.keyboard.press('Escape');
  await expect(dim(page)).toBeHidden();
  await expect(openBtn(page)).toBeFocused();
  expect(errors, '잡히지 않은 오류').toEqual([]);
});

test('코인 내역: 닫은 뒤 늦게 온 응답은 버리고, 창을 연 채 로그아웃되면 닫고 줄을 지운다', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e?.stack ?? e)));
  let release = () => {};
  const f: Fake = { history: historyOf(MIXED), fail: false, calls: 0, args: [], hold: new Promise<void>((r) => { release = r; }) };
  await openLobby(page, f);

  // ① 응답이 오기 전에 닫는다 → 늦게 온 응답이 닫힌 창에 줄을 그리지 않고, 로비의 지갑 숫자도 바꾸지 않는다
  await openBtn(page).click();
  await expect(page.locator('#coinlog-body')).toHaveText('불러오는 중…');
  await expect.poll(() => f.calls).toBe(1);
  await page.keyboard.press('Escape');
  await expect(dim(page)).toBeHidden();
  release();
  f.hold = undefined;
  await page.waitForTimeout(400);
  await expect(page.locator('#coinlog-body')).toBeEmpty();
  await expect(page.locator('#w-coins')).toHaveText('850');

  // ② 창을 연 채 로그아웃 (다른 탭에서 로그아웃된 때 · 뒤로 가기로 돌아왔더니 다른 계정일 때와 같은 정리: stopWorld → clearWallet).
  //    로그아웃 단추는 창에 가려 손으로는 누를 수 없어 처리만 부른다 — 처리의 첫 줄이 정리라서 누른 그 자리에서 창이 닫혀 있어야 한다
  await openBtn(page).click();
  await expect(dialog(page).locator('.ch-day').first()).toBeVisible({ timeout: 15_000 });
  const after = await page.evaluate(() => {
    (document.getElementById('logout') as HTMLButtonElement).click();
    return {
      hidden: document.getElementById('coinlog-dim')!.classList.contains('hidden'),
      rows: document.getElementById('coinlog-body')!.childElementCount,
      coins: document.getElementById('w-coins')!.textContent,
    };
  });
  expect(after, '앞 사람의 내역 · 지갑 숫자가 남지 않는다').toEqual({ hidden: true, rows: 0, coins: '-' });
  expect(errors, '잡히지 않은 오류').toEqual([]);
});
