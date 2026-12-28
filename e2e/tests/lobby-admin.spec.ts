import { test, expect, type Page } from '@playwright/test';

/**
 * 로비에는 관리 도구가 없다 (2026-12-28 주인: 전부 운영자 페이지 — 다른 저장소의 docs/admin/index.html — 로 옮겼다).
 * 관리자에게는 안내 한 줄만 보이고, 로비는 관리자 전용 함수를 하나도 부르지 않는다.
 * 운영 Supabase 에는 닿지 않는다: 로그인 세션을 localStorage 에 넣어 두고, supabase.co 로 가는 요청은 모두 여기서 대답한다
 * (my_profile 로 관리자 여부, 나머지는 빈 값). 부른 함수 이름은 모두 적어 둔다.
 */

const UID = '00000000-0000-4000-8000-000000000001';
const DAY = 86_400_000;
const NOTE = '관리자 일은 운영자 페이지에서 해요.';
/** 로비에서 뺀 관리 화면의 자리 · 칸 (하나도 남아 있으면 안 된다) */
const OLD = [
  '#admin-box', '#admin-support', '#notice-form', '#notice-input', '#admin-games', '#admin-weekend', '#admin-hsummon',
  '#signup-guard-form', '#gift-form', '#gift-log', '#dispute-log', '#admin-accounts', '.hs-admin', '.wk-admin',
];
/** 관리자 전용 함수 (운영자 페이지만 부른다) */
const ADMIN_RPC = /^(admin_|set_app_setting$|set_signup_limits$|set_weekend_game$|set_puzzle_league_game$|set_league_game$|weekend_admin_info$|puzzle_league_admin_info$|league_admin_info$)/;

const iso = (ms: number) => new Date(ms).toISOString();

/** 로그인한 채로 로비를 연다 (관리자 여부는 my_profile 대답으로). 부른 함수 이름 · 받은 파일 주소를 돌려준다 */
async function openLobby(page: Page, isAdmin: boolean) {
  const calls: string[] = [];
  const files: string[] = [];
  page.on('request', (r) => files.push(r.url()));
  const user = { id: UID, aud: 'authenticated', role: 'authenticated', email: 'boss@sia-world.local', app_metadata: {}, user_metadata: {}, created_at: iso(Date.now() - DAY) };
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
    calls.push(rpc);
    if (rpc === 'my_profile') return json({ login_id: 'boss', nickname: '운영자', is_admin: isAdmin });
    return json(null);
  });
  await page.goto('/index.html');
  await expect(page.locator('#lobby-view')).toBeVisible({ timeout: 20_000 });
  return { calls, files };
}

test('관리자가 아니면 안내 줄도 관리 화면도 없다', async ({ page }) => {
  const { calls, files } = await openLobby(page, false);
  await page.waitForTimeout(1500);
  await expect(page.locator('#admin-note')).toBeHidden();
  for (const sel of OLD) await expect(page.locator(sel), sel).toHaveCount(0);
  expect(calls.filter((c) => ADMIN_RPC.test(c)), '관리자 전용 함수를 부르지 않는다').toEqual([]);
  expect(files.filter((u) => /-admin\.js/.test(u)), '운영 화면 파일을 받지 않는다').toEqual([]);
});

for (const [w, hgt] of [[360, 700], [1280, 800]] as const) {
  test(`관리자: 안내 한 줄만 보이고 예전 관리 화면은 하나도 없다 (${w}px)`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e?.stack ?? e)));
    const { calls, files } = await openLobby(page, true);
    const note = page.locator('#admin-note');
    await expect(note).toBeVisible();
    await expect(note).toHaveText(NOTE);
    expect(await note.locator('a, button, input, select').count(), '안내 줄에는 링크도 단추도 없다').toBe(0);
    await page.waitForTimeout(1500);
    for (const sel of OLD) await expect(page.locator(sel), sel).toHaveCount(0);
    await expect(page.getByText('관리자 설정')).toHaveCount(0);
    expect(calls.filter((c) => ADMIN_RPC.test(c)), '로비는 관리자 전용 함수를 부르지 않는다').toEqual([]);
    expect(files.filter((u) => /-admin\.js/.test(u)), '운영 화면 파일을 받지 않는다').toEqual([]);
    // 안내 줄이 화면 밖으로 넘치지 않는다
    const r = await note.evaluate((el) => { const b = el.getBoundingClientRect(); return { l: b.left, r: b.right, vw: document.documentElement.clientWidth }; });
    expect(r.l, '왼쪽으로 넘치지 않는다').toBeGreaterThanOrEqual(0);
    expect(r.r, '오른쪽으로 넘치지 않는다').toBeLessThanOrEqual(r.vw + 1);
    // 닫힌 게임을 보는 것은 그대로 (관리자 혜택): 게임 카드가 그려져 있다
    expect(await page.locator('#games .game-card').count(), '게임 카드').toBeGreaterThan(0);
    const ids = await page.evaluate(() => [...document.querySelectorAll('[id]')].map((x) => x.id));
    expect([...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))], '같은 id 를 가진 요소').toEqual([]);
    expect(errors, '잡히지 않은 오류').toEqual([]);
  });
}
