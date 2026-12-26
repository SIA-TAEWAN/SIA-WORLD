import fs from 'node:fs';
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';

/**
 * 로비 '관리자 설정' 의 엘리멘탈 소환사 이벤트 · 기간 한정 픽업 · 쿠폰 (shared/hsummon-admin.js).
 * 운영 Supabase 에는 닿지 않는다: 로그인 세션을 localStorage 에 넣어 두고, supabase.co 로 가는 요청은 모두 여기서 대답한다
 * (my_profile 로 관리자 여부, admin_hsummon_* 여섯 함수는 아래의 작은 가짜 서버가 SQL 과 같은 말로 대답, 나머지는 빈 값).
 * 화면 그림: SHOT_DIR=<폴더> 를 주면 360×700 · 1280×800 으로 찍어 둔다.
 */

const SHOT_DIR = process.env.SHOT_DIR ? path.resolve(process.env.SHOT_DIR) : '';
const UID = '00000000-0000-4000-8000-000000000001';
const DAY = 86_400_000;

interface Coupon { code: string; title: string; reward: Record<string, number>; startsAt: string; expiresAt: string; maxUses: number | null; used: number }
/** pick: 기간 한정 픽업. null = 서버 설정에 아직 칸이 없다 (픽업을 한 번도 정하지 않음) */
interface Fake { open: number; pulls: [number, number]; pick: { c: string; from: number; to: number } | null; coupons: Coupon[]; calls: { name: string; args: any }[]; fail: Record<string, string> }

const iso = (ms: number) => new Date(ms).toISOString();
function fakeServer(): Fake {
  const now = Date.now();
  return {
    open: 0, pulls: [0, 0], pick: null, calls: [], fail: {},
    coupons: [
      { code: 'HAPPY-OPEN-7Q2M', title: '오픈 축하 쿠폰', reward: { dia: 100, tc: 3 }, startsAt: iso(now - 2 * DAY), expiresAt: iso(now + 20 * DAY), maxUses: null, used: 37 },
      { code: 'FIRST-100-K8WZ', title: '선착순 100명', reward: { gold: 50000, stone: 10, pick: 1 }, startsAt: iso(now + 3 * DAY), expiresAt: iso(now + 10 * DAY), maxUses: 100, used: 0 },
      { code: 'XMAS-2026-GIFT', title: '크리스마스 선물', reward: { dia: 300 }, startsAt: iso(now - 30 * DAY), expiresAt: iso(now - DAY), maxUses: 500, used: 412 },
    ],
  };
}
/** admin_hsummon_* 를 SQL(20261224165927_hsummon_events.sql · 20261225050753_hsummon_pickup.sql)과 같은 말로 대답한다. 오류는 { error } */
function answer(f: Fake, name: string, a: any): { data?: unknown; error?: string } {
  f.calls.push({ name, args: a });
  if (f.fail[name]) return { error: f.fail[name] };
  const ev = () => ({ open: f.open, pulls: f.pulls, ...(f.pick ? { pick: f.pick } : {}) });
  if (name === 'admin_hsummon_events') return { data: ev() };
  if (name === 'admin_hsummon_set_pickup') {
    if (a.p_char == null || (a.p_from == null && a.p_to == null)) f.pick = { c: '', from: 0, to: 0 };
    else {
      if (!/^[a-z0-9_]{1,40}$/.test(a.p_char)) return { error: 'bad char' };
      const from = a.p_from ? Date.parse(a.p_from) : 0, to = a.p_to ? Date.parse(a.p_to) : 0;
      if (!from || !to || to <= from || to <= Date.now() || to - from > 60 * DAY) return { error: 'bad period' };
      f.pick = { c: a.p_char, from, to };
    }
    return { data: ev() };
  }
  if (name === 'admin_hsummon_coupons') return { data: f.coupons };
  if (name === 'admin_hsummon_set_event') {
    const from = a.p_from ? Date.parse(a.p_from) : 0, to = a.p_to ? Date.parse(a.p_to) : 0;
    if (a.p_key === 'open') {
      if (from && ![0, from].includes(f.open)) return { error: 'turn off first' };
      f.open = from;
    } else if (!from) f.pulls = [0, 0];
    else {
      if (to <= from || to - from > 90 * DAY) return { error: 'bad value' };
      if (![0, from].includes(f.pulls[0])) return { error: 'turn off first' };
      f.pulls = [from, to];
    }
    return { data: ev() };
  }
  if (name === 'admin_hsummon_coupon') {
    if (f.coupons.some((c) => c.code === a.p_code)) return { error: 'coupon exists' };
    const c: Coupon = { code: a.p_code, title: a.p_title, reward: a.p_reward, startsAt: a.p_starts ?? iso(Date.now()), expiresAt: a.p_expires, maxUses: a.p_max_uses, used: 0 };
    f.coupons.unshift(c);
    return { data: c };
  }
  if (name === 'admin_hsummon_coupon_off') {
    const c = f.coupons.find((x) => x.code === a.p_code);
    if (!c) return { error: 'no coupon' };
    c.expiresAt = iso(Date.now() - 1000);
    return { data: f.coupons };
  }
  return { data: null };
}

/** 로그인한 채로 로비를 연다 (관리자 여부는 my_profile 대답으로) */
async function openLobby(page: Page, f: Fake, isAdmin: boolean) {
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
    if (rpc === 'my_profile') return json({ login_id: 'boss', nickname: '운영자', is_admin: isAdmin });
    if (!rpc.startsWith('admin_hsummon_')) return json(null);
    let args: any = {};
    try { args = route.request().postDataJSON() ?? {}; } catch { /* 인자 없음 */ }
    const r = answer(f, rpc, args);
    return r.error ? json({ code: 'P0001', message: r.error, details: null, hint: null }, 400) : json(r.data);
  });
  await page.goto('/index.html');
  await expect(page.locator('#lobby-view')).toBeVisible({ timeout: 20_000 });
}

const box = (page: Page) => page.locator('#admin-hsummon .hs-admin');
/** '한 번 더' 확인까지 누른다 */
async function twice(page: Page, scope: string, label: string) {
  await page.locator(scope).getByRole('button', { name: label }).click();
  await page.locator(scope).getByRole('button', { name: '한 번 더' }).click();
}
async function shot(page: Page, name: string) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await box(page).scrollIntoViewIfNeeded();
  const vp = page.viewportSize()!;
  await box(page).screenshot({ path: path.join(SHOT_DIR, `${name}-${vp.width}.png`) });
}

test('관리자가 아니면 엘리멘탈 소환사 운영 칸이 없다', async ({ page }) => {
  const f = fakeServer();
  let fetched = false;
  page.on('request', (r) => { if (r.url().includes('hsummon-admin.js')) fetched = true; });
  await openLobby(page, f, false);
  await page.waitForTimeout(1500);
  await expect(page.locator('#admin-box')).toBeHidden();
  await expect(page.locator('#admin-hsummon')).toBeEmpty();
  expect(fetched, '운영 화면 파일을 받지 않는다').toBe(false);
  expect(f.calls, '운영자 함수를 부르지 않는다').toEqual([]);
});

for (const [w, hgt] of [[360, 700], [1280, 800]] as const) {
  test(`엘리멘탈 소환사 이벤트 · 픽업 · 쿠폰 운영 (${w}px)`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e?.stack ?? e)));
    const f = fakeServer();
    await openLobby(page, f, true);
    await expect(box(page)).toBeVisible({ timeout: 15_000 });

    // 처음: 둘 다 꺼짐, 쿠폰 세 개 (사용 중 · 예약 · 끝남)
    const open = page.locator('#admin-hsummon .row[data-ev="open"]'), pulls = page.locator('#admin-hsummon .row[data-ev="pulls"]');
    await expect(open).toContainText('오픈 기념 출석 · 꺼짐');
    await expect(pulls).toContainText('누적 뽑기 · 꺼짐');
    await expect(box(page).locator('.warn')).toContainText('다른 시작 시각으로 켜면 모두 처음부터 다시 받아요');
    const c1 = page.locator('#admin-hsummon .row[data-coupon="HAPPY-OPEN-7Q2M"]');
    await expect(c1).toContainText('사용 중');
    await expect(c1).toContainText('오픈 축하 쿠폰 — 다이아 100 · 캐릭터 뽑기권 3');
    await expect(c1).toContainText('사용 37번 (제한 없음)');
    await expect(page.locator('#admin-hsummon .row[data-coupon="FIRST-100-K8WZ"]')).toContainText('예약됨');
    await expect(page.locator('#admin-hsummon .row[data-coupon="FIRST-100-K8WZ"]')).toContainText('사용 0 / 100');
    const gone = page.locator('#admin-hsummon .row[data-coupon="XMAS-2026-GIFT"]');
    await expect(gone).toContainText('끝남');
    await expect(gone.getByRole('button')).toHaveCount(0);
    // 보상 칸은 서버가 받는 8가지만, 오픈 출석의 기본 시작은 새벽 5시
    await expect(box(page).locator('fieldset input')).toHaveCount(8);
    const openForm = 'form[data-ev="open"]', pullsForm = 'form[data-ev="pulls"]', cpForm = 'form[data-form="coupon"]';
    expect(await page.locator(`${openForm} input`).inputValue()).toMatch(/T05:00$/);
    // 가로로 넘치지 않는다
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), '가로 스크롤 없음').toBe(true);
    await shot(page, '1-first');

    // 오픈 출석: 한 번 누르면 묻기만 하고(경고 포함) 서버를 부르지 않는다 → 한 번 더 누르면 시작
    await page.locator(openForm).getByRole('button', { name: '시작' }).click();
    const evHint = box(page).locator('.hint').first();
    await expect(evHint).toContainText('모두 처음부터 다시 받아요');
    expect(f.calls.filter((c) => c.name === 'admin_hsummon_set_event')).toHaveLength(0);
    await shot(page, '2-open-confirm');
    await page.locator(openForm).getByRole('button', { name: '한 번 더' }).click();
    await expect(open).toContainText('오픈 기념 출석 · 예약됨');
    await expect(evHint).toContainText('오픈 기념 출석을 예약했어요');
    expect(f.open % 3_600_000, '정각').toBe(0);
    expect(new Date(f.open + 9 * 3_600_000).getUTCHours(), '한국 시간 새벽 5시로 보낸다').toBe(5);
    await expect(page.locator(openForm)).toHaveCount(0); // 켜져 있으면 시작 칸이 없다 (끄기만)

    // 누적 뽑기: 90일 넘으면 화면에서 막는다 → 고쳐서 시작 (이미 지난 시각 = 진행 중)
    const at = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 16);
    await page.locator(`${pullsForm} input`).nth(0).fill(at(Date.now() - DAY));
    await page.locator(`${pullsForm} input`).nth(1).fill(at(Date.now() + 100 * DAY));
    await page.locator(pullsForm).getByRole('button', { name: '시작' }).click();
    await expect(evHint).toContainText('최대 90일');
    await expect(evHint).toHaveClass(/bad/);
    await page.locator(`${pullsForm} input`).nth(1).fill(at(Date.now() + 13 * DAY));
    await twice(page, pullsForm, '시작');
    await expect(pulls).toContainText('누적 뽑기 · 진행 중');
    await expect(pulls).toContainText('받기는 3일 더');
    await shot(page, '3-events-on');

    // 다른 곳에서 이미 다른 시각으로 켜 둔 경우: 서버의 'turn off first' 를 쉬운 말로, 화면은 서버 값으로 다시 맞춘다
    await twice(page, '.row[data-ev="open"]', '끄기');
    await expect(open).toContainText('오픈 기념 출석 · 꺼짐');
    await expect(evHint).toContainText('오픈 기념 출석을 껐어요');
    const elsewhere = Date.now() - 2 * DAY;
    f.open = elsewhere;
    await twice(page, openForm, '시작');
    await expect(evHint).toContainText('먼저 끄고 다시 시작해 주세요');
    await expect(evHint).toHaveClass(/bad/);
    await expect(open).toContainText('오픈 기념 출석 · 진행 중');
    expect(f.open, '거절된 뒤 서버 값은 그대로').toBe(elsewhere);
    await shot(page, '4-turn-off-first');
    await twice(page, '.row[data-ev="pulls"]', '끄기');
    await expect(pulls).toContainText('누적 뽑기 · 꺼짐');

    // 기간 한정 픽업: 처음에는 꺼짐 (서버 설정에 칸이 아직 없다) · 지금 도는 주간 픽업을 알려 준다 · 보스는 명단(HS_PICKUP)에서만 고른다
    const pick = page.locator('#admin-hsummon .row[data-ev="pick"]'), pkForm = 'form[data-form="pickup"]';
    const pkHint = box(page).locator('.hint').nth(1);
    const pkSet = () => f.calls.filter((c) => c.name === 'admin_hsummon_set_pickup');
    const save = () => page.locator(pkForm).getByRole('button', { name: '저장' }).click();
    const pk0 = Math.floor(Date.now() / 60_000) * 60_000; // 입력칸은 분 단위: 기준 시각을 한 번만 잡아 기간이 정확히 맞게
    await expect(pick).toContainText('기간 한정 픽업 · 꺼짐');
    await expect(pick).toContainText('주간 픽업: ');
    await expect(pick.getByRole('button')).toHaveCount(0);
    // 고르기 + 전설 보스 모두 (화면이 받은 모듈의 명단 그대로 — 보스가 늘어도 이 검사는 고치지 않는다)
    // (글자로 넘긴다: 함수로 넘기면 테스트를 옮겨 적는 과정이 import() 를 바꿔 버릴 수 있다)
    const roster = await page.evaluate("import(new URL('./shared/hsummon-admin.js', location.href).href).then((m) => m.HS_PICKUP)") as [string, string][];
    expect(roster.length).toBeGreaterThanOrEqual(10);
    await expect(page.locator(`${pkForm} select option`)).toHaveText(['고르기', ...roster.map(([, name]) => name)]);
    expect(await page.locator(`${pkForm} select option`).evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value))).toEqual(['', ...roster.map(([id]) => id)]);
    await expect(page.locator(`${pkForm} select`)).toHaveValue('');
    expect(await page.locator(`${pkForm} input`).nth(0).inputValue()).toMatch(/T05:00$/);
    // 보스를 고르지 않거나 60일을 넘으면 화면에서 막는다 (서버를 부르지 않는다)
    await save();
    await expect(pkHint).toContainText('픽업 보스를 골라 주세요');
    await expect(pkHint).toHaveClass(/bad/);
    await page.locator(`${pkForm} select`).selectOption('b_dragon');
    await page.locator(`${pkForm} input`).nth(0).fill(at(pk0 - DAY));
    await page.locator(`${pkForm} input`).nth(1).fill(at(pk0 + 70 * DAY));
    await save();
    await expect(pkHint).toContainText('최대 60일');
    await page.locator(`${pkForm} input`).nth(1).fill(at(pk0 - 3_600_000));
    await save();
    await expect(pkHint).toContainText('이미 지났어요');
    expect(pkSet(), '검사에서 걸리면 서버를 부르지 않는다').toHaveLength(0);
    // 한 번 누르면 묻기만 (무엇이 어떻게 되는지) → 한 번 더 누르면 저장. 이미 지난 시작 = 바로 진행 중
    await page.locator(`${pkForm} input`).nth(1).fill(at(pk0 + 6 * DAY));
    await save();
    await expect(pkHint).toContainText('서리 드래곤 픽업: ');
    await expect(pkHint).toContainText('전설의 75%');
    await expect(pkHint).toContainText('바로 시작');
    await expect(pkHint).not.toHaveClass(/bad/);
    expect(pkSet()).toHaveLength(0);
    await shot(page, 'p1-pickup-confirm');
    await page.locator(pkForm).getByRole('button', { name: '한 번 더' }).click();
    await expect(pick).toContainText('기간 한정 픽업 · 진행 중');
    await expect(pick).toContainText('서리 드래곤 · ');
    await expect(pick).toContainText('끝나면 주간 픽업으로 돌아가요');
    await expect(pkHint).toContainText('서리 드래곤 픽업을 시작했어요');
    expect(pkSet()).toHaveLength(1);
    expect(pkSet()[0].args.p_char).toBe('b_dragon');
    expect(Date.parse(pkSet()[0].args.p_to) - Date.parse(pkSet()[0].args.p_from), '한국 시간 입력을 그대로 보낸다 (분 단위)').toBe(7 * DAY);
    expect(f.pick).toMatchObject({ c: 'b_dragon' });
    // 진행 중에도 저장 칸이 있고 (끄지 않고 바로 바꿀 수 있다) 저장된 값이 채워져 있다
    await expect(page.locator(`${pkForm} select`)).toHaveValue('b_dragon');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), '가로 스크롤 없음').toBe(true);
    await shot(page, 'p2-pickup-on');
    // 다른 보스로 바꾸기: 지금 것이 바뀐다고 알려 준다. 서버가 거절하면 쉬운 말로, 고르던 값은 남고 지금 모습은 서버 값 그대로
    await page.locator(`${pkForm} select`).selectOption('b_sky');
    await save();
    await expect(pkHint).toContainText('지금 저장된 서리 드래곤 픽업은 이것으로 바뀌어요');
    f.fail.admin_hsummon_set_pickup = 'bad period';
    await page.locator(pkForm).getByRole('button', { name: '한 번 더' }).click();
    await expect(pkHint).toContainText('픽업 기간을 다시 확인해 주세요');
    await expect(pkHint).toHaveClass(/bad/);
    await expect(page.locator(`${pkForm} select`)).toHaveValue('b_sky');
    await expect(pick).toContainText('서리 드래곤 · ');
    delete f.fail.admin_hsummon_set_pickup;
    await twice(page, pkForm, '저장');
    await expect(pick).toContainText('천공의 군주 · ');
    await expect(pkHint).toContainText('천공의 군주 픽업을 시작했어요');
    // 예약 (시작이 뒤)
    await page.locator(`${pkForm} input`).nth(0).fill(at(pk0 + 2 * DAY));
    await page.locator(`${pkForm} input`).nth(1).fill(at(pk0 + 9 * DAY));
    await twice(page, pkForm, '저장');
    await expect(pick).toContainText('기간 한정 픽업 · 예약됨');
    await expect(pkHint).toContainText('천공의 군주 픽업을 예약했어요');
    await shot(page, 'p3-pickup-soon');
    // 끄기: 셋 다 null 로 보낸다
    await twice(page, '.row[data-ev="pick"]', '끄기');
    await expect(pick).toContainText('기간 한정 픽업 · 꺼짐');
    await expect(pkHint).toContainText('기간 한정 픽업을 껐어요');
    expect(pkSet().at(-1)!.args).toEqual({ p_char: null, p_from: null, p_to: null });
    expect(f.pick).toEqual({ c: '', from: 0, to: 0 });
    await expect(page.locator(`${pkForm} select`)).toHaveValue('');
    // 오픈 출석 · 누적 뽑기의 글은 그대로 첫 번째 안내 칸에 있다 (픽업의 글과 섞이지 않는다)
    await expect(evHint).toContainText('누적 뽑기를 껐어요');

    // 쿠폰 만들기: 빈 칸 · 짧은 글자 · 상한 초과 · 보상 없음은 화면에서 막는다
    const cpHint = box(page).locator('.hint').last();
    const make = () => page.locator(cpForm).getByRole('button', { name: '쿠폰 만들기' }).click();
    const made = () => f.calls.filter((c) => c.name === 'admin_hsummon_coupon');
    await make();
    await expect(cpHint).toContainText('쿠폰 글자는 영어 대문자');
    await page.locator(`${cpForm} input`).first().fill('abc123');
    await make();
    await expect(cpHint).toContainText('너무 짧아요');
    await page.locator(cpForm).getByRole('button', { name: '무작위 만들기' }).click();
    const code = await page.locator(`${cpForm} input`).first().inputValue();
    expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    await make();
    await expect(cpHint).toContainText('우편 제목은 1~40자');
    await page.getByPlaceholder('예: 오픈 축하 쿠폰').fill('새해 선물');
    await make();
    await expect(cpHint).toContainText('보상을 하나 이상');
    await page.locator('input[data-reward="dia"]').fill('1001');
    await make();
    await expect(cpHint).toContainText('다이아: 1부터 1,000까지');
    await expect(cpHint).toHaveClass(/bad/);
    await shot(page, '5-coupon-invalid');
    expect(made(), '검사에서 걸리면 서버를 부르지 않는다').toHaveLength(0);
    await page.locator('input[data-reward="dia"]').fill('200');
    await page.locator('input[data-reward="tc"]').fill('5');
    await page.getByPlaceholder('제한 없음').fill('50');
    await make();
    await expect(cpHint).toContainText(`쿠폰 ${code} — 다이아 200 · 캐릭터 뽑기권 5`);
    await expect(cpHint).toContainText('선착순 50번');
    await shot(page, '6-coupon-confirm');
    await page.locator(cpForm).getByRole('button', { name: '한 번 더' }).click();
    await expect(cpHint).toContainText('만들었어요');
    expect(made()).toHaveLength(1);
    expect(made()[0].args).toMatchObject({ p_code: code, p_title: '새해 선물', p_reward: { dia: 200, tc: 5 }, p_max_uses: 50, p_starts: null });
    const mine = page.locator(`#admin-hsummon .row[data-coupon="${code}"]`);
    await expect(mine).toContainText('사용 중');
    await expect(mine).toContainText('사용 0 / 50');
    await expect(page.locator(`${cpForm} input`).first()).toHaveValue('');

    // 같은 글자로 또: 화면이 먼저 막고, 서버가 거절해도 쉬운 말로
    await page.locator(`${cpForm} input`).first().fill(code);
    await page.getByPlaceholder('예: 오픈 축하 쿠폰').fill('또');
    await page.locator('input[data-reward="gold"]').fill('1000');
    await make();
    await expect(cpHint).toContainText('이미 있는 쿠폰 글자예요');
    f.fail.admin_hsummon_coupon = 'bad expiry';
    await page.locator(`${cpForm} input`).first().fill('SERVER-SAYS-NO-01');
    await twice(page, cpForm, '쿠폰 만들기');
    await expect(cpHint).toContainText('끝나는 때를 다시 확인해 주세요');
    await expect(cpHint).toHaveClass(/bad/);
    delete f.fail.admin_hsummon_coupon;

    // 쿠폰 중지
    await twice(page, '.row[data-coupon="HAPPY-OPEN-7Q2M"]', '중지');
    await expect(c1).toContainText('끝남');
    await expect(c1.getByRole('button')).toHaveCount(0);
    await expect(cpHint).toContainText('쿠폰 HAPPY-OPEN-7Q2M: 멈췄어요');
    expect(f.calls.filter((c) => c.name === 'admin_hsummon_coupon_off').map((c) => c.args.p_code)).toEqual(['HAPPY-OPEN-7Q2M']);
    await shot(page, '7-after');
    if (SHOT_DIR) await page.screenshot({ path: path.join(SHOT_DIR, `8-page-${w}.png`), fullPage: true });

    // 서버에 닿지 못하면 (읽기 실패) 칸 대신 다시 불러오기만
    f.fail.admin_hsummon_events = 'boom';
    await page.reload();
    await expect(page.locator('#admin-hsummon')).toContainText('이벤트 설정을 읽지 못했어요', { timeout: 20_000 });
    await expect(page.locator('#admin-hsummon form')).toHaveCount(0);
    delete f.fail.admin_hsummon_events;
    // 그사이 다른 곳(SQL 편집기)에서 픽업으로 쓸 수 없는 값이 들어간 경우: 꺼짐이 아니라 '잘못된 값' 으로 알려 주고, 끄기로 지운다
    f.pick = { c: '<img src=x onerror="window.__xss=1">', from: Date.now() - DAY, to: Date.now() + DAY };
    await page.locator('#admin-hsummon').getByRole('button', { name: '다시 불러오기' }).click();
    await expect(box(page).locator('form[data-form="coupon"]')).toBeVisible();
    await expect(pick).toContainText('기간 한정 픽업 · 잘못된 값');
    await expect(pick).toContainText('게임에서는 꺼진 것으로 돌아요');
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss), '서버 글자를 HTML 로 넣지 않는다').toBeUndefined();
    await expect(box(page).locator('img')).toHaveCount(0);
    await shot(page, 'p4-pickup-bad');
    await twice(page, '.row[data-ev="pick"]', '끄기');
    await expect(pick).toContainText('기간 한정 픽업 · 꺼짐');
    expect(errors, '잡히지 않은 오류').toEqual([]);
  });
}

test('관리자: 가입 제한 저장 — 페이지를 새로 읽지 않고 서버에 적는다', async ({ page }) => {
  // 이 양식이 가입 화면의 양식과 같은 id(#signup-form)를 쓰던 때에는 저장 처리가 가입 양식에 붙어,
  // 저장을 누르면 아무것도 적지 않고 페이지만 새로 읽혔다 (양식의 기본 동작). 양식마다 id 가 하나뿐인지도 함께 본다
  await page.setViewportSize({ width: 360, height: 700 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e?.stack ?? e)));
  const f = fakeServer();
  await openLobby(page, f, true);
  const saved: unknown[] = [];
  const guard = (ipDay: number, hour: number, day: number) => ({ hour, day, ipDay, lastHour: 2, lastDay: 9, requests: 14 });
  // 뒤에 건 길이 먼저 대답한다 (openLobby 의 길은 이 둘에 null 을 준다)
  await page.route(/supabase\.co\/rest\/v1\/rpc\/set_signup_limits$/, async (route) => {
    const a = route.request().postDataJSON();
    saved.push(a);
    await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(guard(a.p_ip_day, a.p_hour, a.p_day)) });
  });
  await expect(page.locator('#admin-box')).toBeVisible();
  await page.locator('#signup-hour').fill('30');
  await page.locator('#signup-day').fill('200');
  await page.locator('#signup-ip').fill('5');
  await page.evaluate(() => { (window as unknown as { __kept: number }).__kept = 1; });
  await page.locator('#signup-save').click();
  await expect(page.locator('#signup-hint')).toContainText('저장했어요');
  expect(saved, '서버에 적은 값').toEqual([{ p_ip_day: 5, p_hour: 30, p_day: 200 }]);
  expect(await page.evaluate(() => (window as unknown as { __kept?: number }).__kept), '페이지를 새로 읽지 않았다').toBe(1);
  expect(new URL(page.url()).search, '주소에 물음표가 붙지 않았다').toBe('');
  const ids = await page.evaluate(() => [...document.querySelectorAll('[id]')].map((x) => x.id));
  expect([...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))], '같은 id 를 가진 요소').toEqual([]);
  expect(errors, '잡히지 않은 오류').toEqual([]);
});
