import fs from 'node:fs';
import path from 'node:path';
import { test, expect, type Locator, type Page, type WebSocketRoute } from '@playwright/test';

/**
 * 로비의 문의 · 신고 · 차단 (shared/support.js · shared/blocks.js · shared/support-admin.js · 프로필 창의 신고 · 차단 단추).
 * 운영 Supabase 에는 닿지 않는다 (lobby-admin.spec.ts 와 같은 방식): 로그인 세션을 localStorage 에 넣어 두고,
 * supabase.co 로 가는 요청은 모두 여기서 대답한다 — 아래의 작은 가짜 서버가 20261225090732_support_block.sql 과 같은 말로 대답한다
 * (진짜 SQL 은 scripts/pg-support.ts 가 PGlite 로 확인한다. 여기는 화면만 본다. 가짜 서버의 '하루' 는 24시간으로 어림한다).
 * 접속 중 목록은 실시간(웹소켓)이라, 그 시험에서만 Phoenix 채널을 흉내 내어 사람을 올려 둔다.
 * 화면 그림: SHOT_DIR=<폴더> 를 주면 찍어 둔다.
 */

const SHOT_DIR = process.env.SHOT_DIR ? path.resolve(process.env.SHOT_DIR) : '';
const ME = '00000000-0000-4000-8000-000000000001';
const BAD = '00000000-0000-4000-8000-0000000000b1';
const PAL = '00000000-0000-4000-8000-0000000000c2';
const ODD = '00000000-0000-4000-8000-0000000000d3';
/** 글자로만 보여야 하는 글 (요소가 되면 그림을 못 읽어 window.__xss 가 생긴다) */
const XSS = '<img src=x onerror="window.__xss=1">';
const DAY = 86_400_000;
const HOUR = 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString();

interface Ticket {
  id: number; user: string; kind: string; game: string | null; target: string | null; target_name: string | null; reason: string | null;
  body: string; at: number; status: 'open' | 'done'; reply: string | null; replied_at: number | null; seen_at: number | null;
}
interface Fake {
  me: string; admin: boolean;
  /** id → 닉네임 */
  users: Record<string, string>;
  tickets: Ticket[]; nextId: number;
  blocks: { id: string; at: number }[];
  /** 관리자가 열어 둔 게임 (app_settings 'game_open:<id>' = true) */
  open: string[];
  duels: unknown; duelNotices: unknown[]; duelUsers: unknown[]; feed: unknown[]; reacts: unknown[];
  calls: { name: string; args: any }[]; fail: Record<string, string>;
  /** support_mine 의 답을 만든 바로 뒤에 한 번 부른다 (읽기와 '본 것으로 적기' 사이에 답이 달리는 경우를 만든다) */
  onMine?: () => void;
}
function fakeServer(over: Partial<Fake> = {}): Fake {
  return {
    me: ME, admin: false,
    users: { [ME]: '테스터', [BAD]: '나쁜이', [PAL]: '착한이', [ODD]: XSS },
    tickets: [], nextId: 1, blocks: [], open: ['pang', 'block', 'swipe'],
    duels: null, duelNotices: [], duelUsers: [], feed: [], reacts: [],
    calls: [], fail: {},
    ...over,
  };
}
const ticket = (t: Partial<Ticket> & Pick<Ticket, 'id' | 'user' | 'kind' | 'body' | 'at'>): Ticket => ({
  game: null, target: null, target_name: null, reason: null, status: 'open', reply: null, replied_at: null, seen_at: null, ...t,
});
const callsOf = (f: Fake, name: string) => f.calls.filter((c) => c.name === name).map((c) => c.args);

/** 이 시험이 대답하는 함수들. 모르는 함수는 null (→ 빈 값으로 대답) */
function answer(f: Fake, name: string, a: any): { data?: unknown; error?: string } | null {
  const known = ['support_send', 'support_mine', 'support_seen', 'my_blocks', 'block_user', 'unblock_user', 'get_public_profiles', 'get_profile',
    'admin_support_list', 'admin_support_reply', 'duel_list', 'duel_notices', 'duel_users', 'duel_create', 'lobby_feed', 'feed_reaction_notices'];
  if (!known.includes(name)) return null;
  f.calls.push({ name, args: a });
  if (f.fail[name]) return { error: f.fail[name] };
  const now = Date.now();
  const at = (ms: number | null) => (ms == null ? null : iso(ms));
  if (name === 'support_send') {
    if (!['ask', 'bug', 'idea', 'report'].includes(a.p_kind)) return { error: 'bad kind' };
    const body = String(a.p_body ?? '').trim();
    if ([...body].length < 5 || [...body].length > 500) return { error: 'bad body' };
    const report = a.p_kind === 'report';
    if (report) {
      if (!a.p_target) return { error: 'need target' };
      if (a.p_target === f.me) return { error: 'report self' };
      if (!f.users[a.p_target]) return { error: 'no user' };
      if (!['chat', 'cheat', 'name', 'etc'].includes(a.p_reason)) return { error: 'bad reason' };
    }
    const mine = f.tickets.filter((t) => t.user === f.me);
    if (mine.some((t) => now - t.at < 30_000)) return { error: 'support wait' };
    if (report && mine.some((t) => t.kind === 'report' && t.target === a.p_target && now - t.at < DAY)) return { error: 'already reported' };
    if (mine.filter((t) => now - t.at < DAY).length >= 5) return { error: 'support limit' };
    const t = ticket({
      id: f.nextId++, user: f.me, kind: a.p_kind, body, at: now, game: a.p_game ?? null,
      target: report ? a.p_target : null, target_name: report ? f.users[a.p_target] : null, reason: report ? a.p_reason : null,
    });
    f.tickets.push(t);
    return { data: { id: t.id } };
  }
  if (name === 'support_mine') {
    const act = (t: Ticket) => Math.max(t.at, t.replied_at ?? 0);
    const list = f.tickets.filter((t) => t.user === f.me).sort((x, y) => act(y) - act(x)).slice(0, 30).map((t) => ({
      id: t.id, kind: t.kind, game: t.game, target_name: t.target_name, reason: t.reason, body: t.body, at: iso(t.at), status: t.status,
      reply: t.reply, replied_at: at(t.replied_at), unseen: t.reply != null && t.seen_at == null,
    }));
    const fresh = f.tickets.filter((t) => t.user === f.me && t.reply != null && t.seen_at == null);
    const data = { list, unseen: fresh.length, until: fresh.length ? iso(Math.max(...fresh.map((t) => t.replied_at ?? t.at))) : null };
    f.onMine?.();
    return { data };
  }
  // until 까지 달린 답만 본 것으로 적는다 (20261225090732_support_block.sql support_seen)
  if (name === 'support_seen') {
    const until = typeof a.p_until === 'string' ? Date.parse(a.p_until) : NaN;
    const fresh = () => f.tickets.filter((t) => t.user === f.me && t.reply != null && t.seen_at == null);
    const rows = Number.isFinite(until) ? fresh().filter((t) => (t.replied_at ?? t.at) <= until) : [];
    for (const t of rows) t.seen_at = now;
    return { data: { seen: rows.length, unseen: fresh().length } };
  }
  if (name === 'my_blocks') return { data: f.blocks.map((b) => ({ id: b.id, name: f.users[b.id] ?? '', at: iso(b.at) })) };
  if (name === 'block_user') {
    if (!a.p_user || !f.users[a.p_user]) return { error: 'no user' };
    if (a.p_user === f.me) return { error: 'block self' };
    let b = f.blocks.find((x) => x.id === a.p_user);
    if (!b) {
      if (f.blocks.length >= 100) return { error: 'block limit' };
      b = { id: a.p_user, at: now };
      f.blocks.unshift(b);
    }
    return { data: { id: b.id, name: f.users[b.id], at: iso(b.at) } };
  }
  if (name === 'unblock_user') {
    const n = f.blocks.length;
    f.blocks = f.blocks.filter((x) => x.id !== a.p_user);
    return { data: f.blocks.length < n };
  }
  if (name === 'get_public_profiles') {
    const ids: string[] = a.p_ids ?? [], names: string[] = a.p_names ?? [];
    return { data: Object.entries(f.users).filter(([id, n]) => ids.includes(id) || names.includes(n)).map(([id, nickname]) => ({ id, nickname, title: null, character: null, style: {} })) };
  }
  if (name === 'get_profile') {
    const nickname = f.users[a.p_user];
    if (!nickname) return { data: null };
    const me = a.p_user === f.me;
    return { data: { id: a.p_user, nickname, me, title: null, character: null, style: {}, earned: [], stats: {}, firsts: 0, list: me ? [] : null, cat: false } };
  }
  if (name === 'admin_support_list') {
    if (!f.admin) return { error: 'not admin' };
    if (!['open', 'done'].includes(a.p_status)) return { error: 'bad status' };
    const rows = f.tickets.filter((t) => t.status === a.p_status)
      .sort((x, y) => (a.p_status === 'open' ? x.at - y.at : (y.replied_at ?? y.at) - (x.replied_at ?? x.at)))
      .slice(0, Math.min(100, Math.max(1, Number(a.p_limit) || 50)));
    const about = (id: string | null) => f.tickets.filter((t) => t.kind === 'report' && id && t.target === id && now - t.at < 30 * DAY);
    return {
      data: {
        open: f.tickets.filter((t) => t.status === 'open').length,
        list: rows.map((t) => ({
          id: t.id, kind: t.kind, game: t.game, reason: t.reason, body: t.body, at: iso(t.at), status: t.status, reply: t.reply, replied_at: at(t.replied_at),
          seen: t.seen_at != null, user: t.user, name: f.users[t.user] ?? null, target: t.target, target_name: t.target ? f.users[t.target] ?? null : null,
          target_was: t.target_name, reports: t.kind === 'report' ? about(t.target).length : null,
          reporters: t.kind === 'report' ? new Set(about(t.target).map((x) => x.user)).size : null,
        })),
      },
    };
  }
  if (name === 'admin_support_reply') {
    if (!f.admin) return { error: 'not admin' };
    const reply = String(a.p_reply ?? '').trim() || null;
    if (reply && [...reply].length > 500) return { error: 'bad reply' };
    const t = f.tickets.find((x) => x.id === Number(a.p_id));
    if (!t) return { error: 'no ticket' };
    if (reply) { t.reply = reply; t.replied_at = now; t.seen_at = null; }
    t.status = a.p_done === false ? 'open' : 'done';
    return { data: { id: t.id, status: t.status, reply: t.reply, replied_at: at(t.replied_at) } };
  }
  if (name === 'duel_list') return { data: f.duels };
  // 서버는 이 둘을 '본 것으로' 적고 한 번만 준다
  if (name === 'duel_notices') { const d = f.duelNotices; f.duelNotices = []; return { data: d }; }
  if (name === 'feed_reaction_notices') { const d = f.reacts; f.reacts = []; return { data: d }; }
  if (name === 'duel_users') return { data: f.duelUsers };
  // 이 시험의 '착한이' 는 나를 차단한 사람이다: 서버는 누가 차단했는지 말하지 않고 거절만 한다 (20261225090732_support_block.sql)
  if (name === 'duel_create') return a.p_to === PAL ? { error: 'duel blocked' } : { data: { id: 'd-new', game: a.p_game, stage: null } };
  if (name === 'lobby_feed') return { data: f.feed };
  return null;
}

/**
 * Phoenix 채널 흉내 (supabase realtime): 어느 채널이든 들어가게 해 주고, 로비 채널(world-lobby)에는 people(id → 닉네임)을 올려 둔다.
 * 글자 한 줄이 배열([join_ref, ref, topic, event, payload])로 오면 배열로, 객체로 오면 객체로 대답한다 (클라이언트 버전마다 다르다).
 */
function fakeRealtime(ws: WebSocketRoute, people: Record<string, string>) {
  const keys = new Map<string, string>(); // 채널 → 내 presence 열쇠
  let n = 0;
  ws.onMessage((raw) => {
    if (typeof raw !== 'string') return;
    let m: any;
    try { m = JSON.parse(raw); } catch { return; }
    const arr = Array.isArray(m);
    const [joinRef, ref, topic, event, payload] = arr ? m : [m.join_ref, m.ref, m.topic, m.event, m.payload];
    const send = (ev: string, pl: unknown, r: string | null) =>
      ws.send(JSON.stringify(arr ? [joinRef ?? null, r, topic, ev, pl] : { topic, event: ev, payload: pl, ref: r, join_ref: joinRef ?? null }));
    const ok = (response: unknown = {}) => send('phx_reply', { status: 'ok', response }, ref);
    if (event === 'phx_join') {
      const key = payload?.config?.presence?.key;
      if (typeof key === 'string' && key) keys.set(topic, key);
      ok({ postgres_changes: [] });
      const state = topic === 'realtime:world-lobby'
        ? Object.fromEntries(Object.entries(people).map(([id, name]) => [id, { metas: [{ phx_ref: `p${++n}`, meta: { name, seen: 1 } }] }]))
        : {};
      send('presence_state', state, null);
      return;
    }
    ok();
    if (event === 'presence' && payload?.event === 'track') {
      const key = keys.get(topic);
      if (key) send('presence_diff', { joins: { [key]: { metas: [{ phx_ref: `p${++n}`, ...payload.payload }] } }, leaves: {} }, null);
    }
  });
}

/** 로그인한 채로 로비를 연다. people 을 주면 그 사람들이 로비에 접속해 있는 것으로 (실시간 흉내) */
async function openLobby(page: Page, f: Fake, opts: { people?: Record<string, string> } = {}) {
  const user = { id: f.me, aud: 'authenticated', role: 'authenticated', email: 'tester@sia-world.local', app_metadata: {}, user_metadata: {}, created_at: iso(Date.now() - DAY) };
  await page.addInitScript(([u]) => {
    const exp = Math.floor(Date.now() / 1000) + 86400;
    const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
    // 서명은 아무도 확인하지 않는다 (요청이 모두 테스트 안에서 끝난다)
    const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: (u as { id: string }).id, role: 'authenticated', exp })}.x`;
    localStorage.setItem('sia-world-auth', JSON.stringify({ access_token: token, refresh_token: 'r', token_type: 'bearer', expires_in: 86400, expires_at: exp, user: u }));
  }, [user]);
  await page.routeWebSocket(/supabase\.co/, (ws) => (opts.people ? fakeRealtime(ws, opts.people) : ws.close()));
  await page.route(/supabase\.co/, async (route) => {
    const url = new URL(route.request().url());
    const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (url.pathname.startsWith('/auth/v1/')) return json(url.pathname.endsWith('/user') ? user : {});
    const rpc = /^\/rest\/v1\/rpc\/(\w+)$/.exec(url.pathname)?.[1];
    // 게임 오픈 설정 (shared/games.js loadGameOpen): 열어 둔 게임만 true 로
    if (url.pathname === '/rest/v1/app_settings' && (url.searchParams.get('key') ?? '').startsWith('like.game_open')) {
      return json(f.open.map((id) => ({ key: `game_open:${id}`, value: true })));
    }
    if (!rpc) return json([]);
    if (rpc === 'my_profile') return json({ login_id: 'tester', nickname: f.users[f.me], is_admin: f.admin });
    let args: any = {};
    try { args = route.request().postDataJSON() ?? {}; } catch { /* 인자 없음 */ }
    const r = answer(f, rpc, args);
    if (!r) return json(null);
    return r.error ? json({ code: 'P0001', message: r.error, details: null, hint: null }, 400) : json(r.data);
  });
  await page.goto('/index.html');
  await expect(page.locator('#lobby-view')).toBeVisible({ timeout: 20_000 });
}

async function shot(page: Page, name: string) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}-${page.viewportSize()!.width}.png`) });
}
/** 서버 글이 요소가 되지 않았다 (플레이어 화면 · 관리자 화면 모두 글자로만) */
async function expectNoXss(page: Page) {
  expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss), '서버 글자를 HTML 로 넣지 않는다').toBeUndefined();
  await expect(page.locator('img[src="x"]')).toHaveCount(0);
}
/** 가로로 넘치지 않는다 (페이지 · 주어진 칸) */
async function expectNoOverflow(page: Page, ...boxes: Locator[]) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), '가로 스크롤 없음').toBe(true);
  for (const b of boxes) {
    const r = await b.evaluate((el) => {
      const q = el.getBoundingClientRect();
      return { left: q.left, right: q.right, inner: el.scrollWidth <= el.clientWidth + 1, vw: document.documentElement.clientWidth };
    });
    expect(r.left, '칸이 화면 왼쪽을 넘지 않는다').toBeGreaterThanOrEqual(0);
    expect(r.right, '칸이 화면 오른쪽을 넘지 않는다').toBeLessThanOrEqual(r.vw + 0.5);
    expect(r.inner, '칸 안에서 가로로 넘치지 않는다').toBe(true);
  }
}
/** 칸 안의 보이는 단추는 모두 40px 이상 */
async function expectTall(scope: Locator) {
  // offsetHeight 로 잰다: 알림(.notice)은 나타날 때 scale(.92) 에서 커지는데, getBoundingClientRect 는 그 사이에 줄어든 높이를 준다
  const small = await scope.evaluate((root) => [...root.querySelectorAll('button')]
    .filter((b) => b.getClientRects().length > 0)
    .map((b) => ({ text: (b.textContent ?? '').trim().slice(0, 20), h: b.offsetHeight }))
    .filter((b) => b.h < 40));
  expect(small, '누르는 것은 40px 이상').toEqual([]);
}
const supportDlg = (page: Page) => page.getByRole('dialog', { name: '문의 · 신고' });
const blockDlg = (page: Page) => page.getByRole('dialog', { name: '차단 목록' });
const profDlg = (page: Page) => page.getByRole('dialog', { name: '프로필' });
const VIEWS = [[360, 700], [1280, 800]] as const;

test('관리자가 아니면 문의 · 신고 운영 칸이 없고, 창 코드는 누를 때 받는다', async ({ page }) => {
  const f = fakeServer();
  const urls: string[] = [];
  page.on('request', (r) => urls.push(r.url()));
  await openLobby(page, f);
  await page.waitForTimeout(1500);
  await expect(page.locator('#admin-box')).toBeHidden();
  await expect(page.locator('#admin-support')).toBeEmpty();
  expect(urls.some((u) => u.includes('support-admin.js')), '운영 화면 파일을 받지 않는다').toBe(false);
  expect(f.calls.filter((c) => c.name.startsWith('admin_support')), '운영자 함수를 부르지 않는다').toEqual([]);
  // 바닥 줄은 누구에게나 있고, 안 본 답이 없으면 점 · 알림도 없다
  await expect(page.locator('#support-btn')).toBeVisible();
  await expect(page.locator('#blocks-btn')).toBeVisible();
  await expect(page.locator('#support-btn')).not.toHaveClass(/new/);
  await expect(page.locator('#note-support')).toBeEmpty();
  expect(urls.some((u) => u.endsWith('/shared/support.js')), '문의 창 코드는 아직 받지 않았다').toBe(false);
  await page.locator('#support-btn').click();
  await expect(supportDlg(page)).toBeVisible();
  expect(urls.some((u) => u.endsWith('/shared/support.js'))).toBe(true);
  // 아직 보낸 글이 없다
  await supportDlg(page).getByRole('tab', { name: '내 문의' }).click();
  await expect(supportDlg(page)).toContainText('아직 보낸 글이 없어요');
  expect(callsOf(f, 'support_seen'), '안 본 답이 없으면 본 것으로 적지 않는다').toEqual([]);
});

for (const [w, hgt] of VIEWS) {
  test(`문의 · 신고 보내기 · 오류 글 · 내 문의의 답 (${w}px)`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e?.stack ?? e)));
    const now = Date.now();
    // 예전에 보낸 오류 제보에 운영자 답이 달려 있고 아직 보지 않았다 (글 · 답에 태그 글자가 들어 있다)
    const f = fakeServer({
      nextId: 2,
      tickets: [ticket({ id: 1, user: ME, kind: 'bug', game: 'pang', body: `판이 멈췄어요 ${XSS}`, at: now - 2 * DAY, status: 'done', reply: `고쳤어요. 알려 줘서 고마워요 ${XSS}`, replied_at: now - HOUR })],
    });
    await openLobby(page, f);

    // 안 본 답: 바닥 단추에 점 + 접히지 않는 알림
    const btn = page.locator('#support-btn');
    await expect(btn).toHaveClass(/new/);
    await expect(btn).toHaveAttribute('aria-label', /새 답 있음/);
    const note = page.locator('#note-support');
    await expect(note).toContainText('보낸 문의에 운영자의 답이 왔어요');
    await expect(note.getByRole('button', { name: '답 보기' })).toBeVisible();
    await expectNoOverflow(page, page.locator('#lobby-foot'), note);
    await expectTall(page.locator('#lobby-foot'));
    await expectTall(note);
    await btn.scrollIntoViewIfNeeded();
    await shot(page, 's1-lobby-foot');

    await btn.click();
    const dlg = supportDlg(page);
    await expect(dlg).toBeVisible();
    const hint = dlg.locator('.sp-hint');
    const text = dlg.getByLabel('보낼 글');
    const go = dlg.locator('.sp-go');
    await expect(dlg.getByRole('tab', { name: '내 문의' })).toHaveClass(/new/);
    await expect(dlg).toContainText('운영자가 확인하는 데 시간이 걸릴 수 있어요');
    // 숨긴 게임(맞고 · 카지노)은 고르기 목록에 없다
    await expect(dlg.locator('select option[value="pang"]')).toHaveCount(1);
    await expect(dlg.locator('select option[value="matgo"], select option[value="casino"]')).toHaveCount(0);
    await expectNoOverflow(page, dlg, dlg.locator('.sp-body'));
    await expectTall(dlg);
    await shot(page, 's2-send');

    // 글이 짧으면 서버에 보내지 않는다
    await text.fill('abc');
    await expect(dlg.locator('.sp-count')).toHaveText('3 / 500자');
    await go.click();
    await expect(hint).toHaveText('글은 5자에서 500자까지 적을 수 있어요');
    await expect(hint).toHaveClass(/bad/);
    expect(callsOf(f, 'support_send')).toEqual([]);

    // 신고: 대상 · 사유가 있어야 한다
    await dlg.getByRole('button', { name: '🚨 신고' }).click();
    await expect(dlg.locator('.sp-report')).toBeVisible();
    await expect(dlg).toContainText('채팅 내용은 서버에 남지 않으니');
    await text.fill('방에서 계속 욕을 했어요');
    await go.click();
    await expect(hint).toHaveText('신고할 사람을 먼저 찾아 주세요');
    const who = dlg.getByLabel('신고할 사람의 닉네임');
    const find = dlg.getByRole('button', { name: '찾기' });
    await who.fill('없는사람');
    await find.click();
    await expect(hint).toHaveText('그 닉네임을 찾지 못했어요. 글자를 다시 확인해 주세요');
    await who.fill('테스터');
    await find.click();
    await expect(hint).toHaveText('나 자신은 신고할 수 없어요');
    await who.fill('나쁜이');
    await who.press('Enter');
    await expect(dlg.locator('.sp-report .sp-who')).toHaveText('나쁜이');
    await expect(dlg.getByRole('button', { name: '바꾸기' })).toBeVisible();
    await go.click();
    await expect(hint).toHaveText('신고 사유를 골라 주세요');
    expect(callsOf(f, 'support_send')).toEqual([]);
    await dlg.getByRole('button', { name: '욕설 · 불쾌한 말' }).click();
    await expect(dlg.getByRole('button', { name: '욕설 · 불쾌한 말' })).toHaveAttribute('aria-pressed', 'true');
    await dlg.locator('select').selectOption('tank');
    await expectNoOverflow(page, dlg, dlg.locator('.sp-body'));
    await expectTall(dlg);
    await shot(page, 's3-report');
    await go.click();
    await expect(dlg).toContainText('📮 보냈어요!');
    await expect(dlg).toContainText('답이 달리면 로비에서 알려 드려요');
    expect(callsOf(f, 'support_send')).toEqual([{ p_kind: 'report', p_body: '방에서 계속 욕을 했어요', p_game: 'tank', p_target: BAD, p_reason: 'chat' }]);
    await shot(page, 's4-sent');

    // 곧바로 또 보내면 서버가 30초를 기다리라고 한다 — 쓴 글은 그대로 남는다
    await dlg.getByRole('button', { name: '하나 더 쓰기' }).click();
    await text.fill('한 번 더 적어 봅니다');
    await go.click();
    await expect(hint).toHaveText('방금 보냈어요. 30초 뒤에 다시 보내 주세요');
    await expect(hint).toHaveClass(/bad/);
    await expect(text).toHaveValue('한 번 더 적어 봅니다');
    // 30초가 지난 뒤: 같은 사람 신고는 하루에 한 번
    f.tickets[f.tickets.length - 1].at -= 60_000;
    await go.click();
    await expect(hint).toHaveText('이 사람은 오늘 이미 신고했어요 (같은 사람은 하루에 한 번)');
    // 문의로 바꾸면 신고 칸이 사라지고, 대상 · 사유는 보내지 않는다. 하루 5건을 넘으면 서버가 거절한다
    await dlg.getByRole('button', { name: '💬 문의' }).click();
    await expect(dlg.locator('.sp-report')).toBeHidden();
    f.fail.support_send = 'support limit';
    await go.click();
    await expect(hint).toHaveText('오늘은 더 보낼 수 없어요 (하루 5건까지)');
    delete f.fail.support_send;
    await go.click();
    await expect(dlg).toContainText('📮 보냈어요!');
    expect(callsOf(f, 'support_send').at(-1)).toEqual({ p_kind: 'ask', p_body: '한 번 더 적어 봅니다', p_game: 'tank', p_target: null, p_reason: null });

    // 내 문의: 보낸 글 셋 + 운영자 답. 열어 보면 본 것으로 적고 점 · 알림이 사라진다
    expect(callsOf(f, 'support_seen')).toEqual([]);
    await dlg.getByRole('button', { name: '내 문의 보기' }).click();
    const rows = dlg.locator('.sp-ticket');
    await expect(rows).toHaveCount(3);
    const answered = dlg.locator('.sp-ticket.new');
    await expect(answered).toHaveCount(1);
    await expect(answered).toContainText('오류 제보');
    await expect(answered).toContainText('팡팡');
    await expect(answered).toContainText('답변 완료');
    await expect(answered).toContainText('운영자 답');
    await expect(answered).toContainText('새 답');
    await expect(answered.locator('.sp-reply .sp-text')).toHaveText(`고쳤어요. 알려 줘서 고마워요 ${XSS}`);
    await expect(answered.locator(':scope > .sp-text')).toHaveText(`판이 멈췄어요 ${XSS}`);
    const reported = rows.filter({ hasText: '신고 대상' });
    await expect(reported).toContainText('신고 대상: 나쁜이 · 욕설 · 불쾌한 말');
    await expect(reported).toContainText('접수됨');
    await expectNoXss(page);
    await expect.poll(() => callsOf(f, 'support_seen').length).toBe(1);
    await expect(btn).not.toHaveClass(/new/);
    await expect(note).toBeEmpty();
    await expect(dlg.getByRole('tab', { name: '내 문의' })).not.toHaveClass(/new/);
    await expectNoOverflow(page, dlg, dlg.locator('.sp-body'));
    await expectTall(dlg);
    await shot(page, 's5-mine');

    // Esc · 바깥 누르기 · 닫기 로 닫힌다. 쓰다 만 글은 다시 열면 그대로다
    await dlg.getByRole('tab', { name: '보내기' }).click();
    await text.fill('쓰다 만 글');
    await page.keyboard.press('Escape');
    await expect(dlg).toBeHidden();
    await expect(btn).toBeFocused();
    await btn.click();
    await expect(text).toHaveValue('쓰다 만 글');
    await page.mouse.click(4, 4);
    await expect(dlg).toBeHidden();
    await btn.click();
    await dlg.getByRole('button', { name: '닫기' }).click();
    await expect(dlg).toBeHidden();

    // 다시 들어와도 본 답은 알리지 않는다
    await page.reload();
    await expect(page.locator('#lobby-view')).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => callsOf(f, 'support_mine').length).toBeGreaterThan(2);
    await expect(page.locator('#support-btn')).not.toHaveClass(/new/);
    await expect(page.locator('#note-support')).toBeEmpty();
    expect(errors, '잡히지 않은 오류').toEqual([]);
  });

  test(`관리자: 문의 · 신고 목록 · 두 번 눌러 답하기 · 답 없이 닫기 (${w}px)`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e?.stack ?? e)));
    const now = Date.now();
    const f = fakeServer({
      admin: true, nextId: 4,
      users: { [ME]: '운영자', [BAD]: '나쁜이', [PAL]: '착한이', [ODD]: XSS },
      tickets: [
        ticket({ id: 1, user: PAL, kind: 'ask', game: 'pang', body: `해피코인이 안 들어왔어요 ${XSS}`, at: now - 3 * HOUR }),
        ticket({ id: 2, user: ODD, kind: 'report', target: BAD, target_name: '옛이름', reason: 'chat', body: '채팅에서 계속 욕을 했어요', at: now - 2 * HOUR }),
        ticket({ id: 3, user: PAL, kind: 'idea', body: '랭킹에 친구만 보는 탭이 있으면 좋겠어요', at: now - 5 * DAY, status: 'done', reply: '고마워요. 살펴볼게요', replied_at: now - 4 * DAY, seen_at: now - 3 * DAY }),
      ],
    });
    await openLobby(page, f);
    const box = page.locator('#admin-support .sup-admin');
    await expect(box).toBeVisible({ timeout: 15_000 });
    const top = box.locator(':scope > .hint');
    const t1 = box.locator('.sa-ticket[data-id="1"]'), t2 = box.locator('.sa-ticket[data-id="2"]');
    await expect(box.getByRole('button', { name: '열린 글 2' })).toHaveAttribute('aria-pressed', 'true');
    await expect(box.locator('.sa-ticket')).toHaveCount(2);
    // 오래 기다린 글부터. 플레이어가 쓴 글 · 닉네임은 글자 그대로 보인다
    await expect(box.locator('.sa-ticket').first()).toHaveAttribute('data-id', '1');
    await expect(t1.locator('.sa-head')).toContainText('문의');
    await expect(t1.locator('.sa-head')).toContainText('착한이');
    await expect(t1.locator('.sa-head')).toContainText('팡팡');
    await expect(t1.locator('.sa-body')).toHaveText(`해피코인이 안 들어왔어요 ${XSS}`);
    await expect(t2.locator('.sa-head')).toContainText(XSS);
    await expect(t2.locator('.sa-sub')).toHaveText('신고 대상: 나쁜이 (신고 당시 닉네임: 옛이름) · 사유: 욕설 · 불쾌한 말 · 이 사람이 최근 30일 동안 받은 신고 1건 (신고한 사람 1명)');
    await expectNoXss(page);
    await box.scrollIntoViewIfNeeded();
    await expectNoOverflow(page, box);
    await expectTall(box);
    await shot(page, 'a1-open');

    // 빈 답은 보내지 않는다
    await t1.getByRole('button', { name: '답 보내기' }).click();
    await expect(t1.locator('.hint')).toContainText('답을 적어 주세요');
    await expect(t1.locator('.hint')).toHaveClass(/bad/);
    // 한 번 누르면 묻기만 한다 → 답을 고치면 다시 묻는다 → 한 번 더 누르면 보낸다
    const ta = t1.getByLabel('1번 글에 보낼 답');
    await ta.fill('확인했어요');
    await t1.getByRole('button', { name: '답 보내기' }).click();
    await expect(t1.locator('.hint')).toHaveText('이 답을 보내고 글을 닫을까요? 한 번 더 누르면 진행해요');
    await expect(t1.getByRole('button', { name: '한 번 더' })).toBeVisible();
    expect(callsOf(f, 'admin_support_reply')).toEqual([]);
    await shot(page, 'a2-confirm');
    const reply = '확인했어요. 오늘 안에 넣어 드릴게요';
    await ta.fill(reply);
    await expect(t1.getByRole('button', { name: '한 번 더' })).toHaveCount(0);
    await expect(t1.locator('.sa-btns small')).toHaveText(`${[...reply].length} / 500자`);
    await t1.getByRole('button', { name: '답 보내기' }).click();
    await t1.getByRole('button', { name: '한 번 더' }).click();
    await expect(top).toHaveText('답을 보냈어요. 그 사람의 로비에 알림이 떠요');
    expect(callsOf(f, 'admin_support_reply')).toEqual([{ p_id: 1, p_reply: reply, p_done: true }]);
    await expect(box.getByRole('button', { name: '열린 글 1' })).toBeVisible();
    await expect(t1).toHaveCount(0);

    // 서버가 거절하면 까닭을 쉬운 말로, 글은 그대로 둔다
    f.fail.admin_support_reply = 'no ticket';
    await t2.getByRole('button', { name: '답 없이 닫기' }).click();
    await expect(t2.locator('.hint')).toContainText('답 없이 닫을까요?');
    await t2.getByRole('button', { name: '한 번 더' }).click();
    await expect(t2.locator('.hint')).toHaveText('그 글을 찾지 못했어요. 목록을 다시 불러 주세요');
    await expect(t2.locator('.hint')).toHaveClass(/bad/);
    delete f.fail.admin_support_reply;
    // 답 없이 닫기
    await t2.getByRole('button', { name: '답 없이 닫기' }).click();
    await t2.getByRole('button', { name: '한 번 더' }).click();
    await expect(top).toHaveText('답 없이 닫았어요');
    expect(callsOf(f, 'admin_support_reply').at(-1)).toEqual({ p_id: 2, p_reply: null, p_done: true });
    await expect(box).toContainText('기다리는 글이 없어요');
    await expect(box.getByRole('button', { name: '열린 글 0' })).toBeVisible();

    // 닫힌 글: 최근에 닫은 것부터, 답을 쓰는 칸은 없다
    await box.getByRole('button', { name: '닫힌 글 보기' }).click();
    await expect(box.locator('.sa-ticket')).toHaveCount(3);
    await expect(box.locator('textarea')).toHaveCount(0);
    await expect(t1).toContainText('플레이어가 아직 읽지 않았어요');
    await expect(t1.locator('.sa-reply')).toHaveText(reply);
    await expect(t2).toContainText('답 없이 닫은 글이에요');
    await expect(box.locator('.sa-ticket[data-id="3"]')).toContainText('플레이어가 읽었어요');
    await expectNoXss(page);
    await expectNoOverflow(page, box);
    await expectTall(box);
    await shot(page, 'a3-done');

    // 그사이 관리자가 아니게 됐다면 (서버가 다시 확인한다)
    f.admin = false;
    await box.getByRole('button', { name: '다시 불러오기' }).click();
    await expect(top).toHaveText('글을 읽지 못했어요. 관리자만 할 수 있어요');
    await expect(box.locator('.sa-ticket')).toHaveCount(0);
    expect(errors, '잡히지 않은 오류').toEqual([]);
  });

  test(`차단 목록 · 차단한 사람은 접속 목록 · 도전장 · 친구 소식에서 빠진다 (${w}px)`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e?.stack ?? e)));
    const now = Date.now();
    const who = (id: string, f0: Fake) => ({ id, nickname: f0.users[id] });
    const f = fakeServer({ blocks: [{ id: BAD, at: now - DAY }, { id: ODD, at: now - 2 * DAY }] });
    f.duels = {
      // 받은 도전장은 차단한 사람의 것뿐 → 가려지면 '받은 도전장' 도 빨간 점도 없어야 한다
      received: [{ id: 'd-bad', game: 'block', stage: null, opponent: who(BAD, f), me: { state: 'none' }, them: { state: 'done' }, expiresAt: iso(now + 2 * DAY) }],
      sent: [{ id: 'd-pal', game: 'swipe', stage: null, opponent: who(PAL, f), me: { state: 'done', score: 1200 }, them: { state: 'none' }, expiresAt: iso(now + DAY) }],
      recent: [{ id: 'd-old', game: 'block', stage: null, opponent: who(BAD, f), result: 'lose', me: { state: 'done', score: 10 }, them: { state: 'done', score: 99 }, forfeit: false }],
      record: { win: 2, lose: 1, draw: 0 }, maxSent: 5,
    };
    f.duelNotices = [{ id: 'd-old', game: 'block', stage: null, opponent: who(BAD, f), result: 'lose', me: { state: 'done', score: 10 }, them: { state: 'done', score: 99 }, forfeit: false }];
    f.duelUsers = [{ id: BAD, nickname: '나쁜이', recent: true }, { id: PAL, nickname: '착한이', recent: false }];
    f.feed = [
      { k: 'best', g: 'block', n: '나쁜이', v: 4321, at: iso(now - HOUR), b: false, more: 0, u: BAD, r: 'r1', x: {}, mine: null },
      { k: 'stage', g: 'pang', n: '착한이', v: 12, at: iso(now - 2 * HOUR), b: false, more: 0, u: PAL, r: 'r2', x: { clap: 1 }, mine: null },
    ];
    f.reacts = [{ n: '나쁜이', e: 'clap', c: 1 }, { n: '착한이', e: 'heart', c: 2 }];
    await openLobby(page, f, { people: { [ME]: '테스터', [BAD]: '나쁜이', [PAL]: '착한이' } });

    const friend = page.locator('#folds .btn[aria-controls="fold-friend"]');
    await friend.click();
    const online = page.locator('#online-list'), duels = page.locator('#duels'), feed = page.locator('#feed');
    const noteFeed = page.locator('#note-feed'), noteRewards = page.locator('#note-rewards');
    // 접속 중: 나 + 착한이 (차단한 나쁜이는 목록에도 인원 수에도 없다)
    await expect(online).toContainText('착한이', { timeout: 15_000 });
    await expect(online).toContainText('테스터');
    await expect(online).not.toContainText('나쁜이');
    await expect(page.locator('#online-n')).toHaveText('2명');
    // 도전장: 내가 보낸 것만. 받은 도전장 · 최근 결과 · 결과 알림의 나쁜이는 없다 → 빨간 점도 없다
    await expect(duels).toContainText('보낸 도전장 1 / 5');
    await expect(duels).toContainText('착한이');
    await expect(duels).not.toContainText('받은 도전장');
    await expect(duels).not.toContainText('최근 결과');
    await expect(duels).not.toContainText('나쁜이');
    await expect(friend).not.toHaveClass(/new/);
    await expect(noteRewards).not.toContainText('나쁜이');
    // 친구 소식 · 반응 알림
    await expect(feed).toContainText('착한이');
    await expect(feed).not.toContainText('나쁜이');
    await expect(feed.locator('.feed-row')).toHaveCount(1);
    await expect(noteFeed).toContainText('착한이');
    await expect(noteFeed).not.toContainText('나쁜이');
    // 도전장 보낼 상대 목록에도 없다
    await duels.getByRole('button', { name: '도전장 보내기' }).click();
    const duelDlg = page.getByRole('dialog', { name: '도전장 보내기' });
    await expect(duelDlg.locator('.duel-users')).toContainText('착한이');
    await expect(duelDlg.locator('.duel-users')).not.toContainText('나쁜이');
    // 나를 차단한 사람은 목록에 그대로 있다 (나는 모른다). 보내면 서버가 거절하고, 창은 남아 다른 친구를 고를 수 있다
    await duelDlg.locator('.duel-seg button').first().click();
    await duelDlg.locator('.duel-users').getByRole('button', { name: '착한이' }).click();
    await duelDlg.getByRole('button', { name: '보내기' }).click();
    await expect(duelDlg.locator('.duel-msg')).toHaveText('이 친구에게는 도전장을 보낼 수 없어요');
    expect(callsOf(f, 'duel_create'), '서버에 한 번 물었다').toEqual([{ p_game: 'block', p_to: PAL }]);
    await expect(duelDlg.getByRole('button', { name: '보내기' })).toBeEnabled();
    await expectNoOverflow(page, duelDlg);
    await duelDlg.getByRole('button', { name: '닫기' }).click();
    await shot(page, 'b1-hidden');

    // 차단 목록 창
    await page.locator('#blocks-btn').click();
    const dlg = blockDlg(page);
    await expect(dlg).toBeVisible();
    const hint = dlg.locator('.sp-hint');
    await expect(dlg).toContainText('차단한 사람은 로비의 접속 중 목록 · 받은 도전장 · 친구 소식 · 탱크 채팅에서 보이지 않고, 서로 도전장을 보낼 수 없어요. 상대방에게 따로 알리지는 않아요.');
    await expect(dlg).toContainText('차단한 사람 2 / 100명');
    await expect(dlg.locator('.sp-blocked')).toHaveCount(2);
    await expect(dlg.locator('.sp-blocked .sp-who').first()).toHaveText('나쁜이');
    await expect(dlg.locator('.sp-blocked .sp-who').nth(1)).toHaveText(XSS);
    await expectNoXss(page);
    await expectNoOverflow(page, dlg, dlg.locator('.sp-body'));
    await expectTall(dlg);
    await shot(page, 'b2-list');

    // 닉네임으로 차단하기
    const name = dlg.getByLabel('차단할 사람의 닉네임');
    const add = dlg.getByRole('button', { name: '차단', exact: true });
    await name.fill('없는사람');
    await add.click();
    await expect(hint).toHaveText('그 닉네임을 찾지 못했어요. 글자를 다시 확인해 주세요');
    await name.fill('테스터');
    await add.click();
    await expect(hint).toHaveText('나 자신은 차단할 수 없어요');
    await name.fill('나쁜이');
    await add.click();
    await expect(hint).toHaveText('나쁜이님은 이미 차단했어요');
    expect(callsOf(f, 'block_user')).toEqual([]);
    await name.fill('착한이');
    await name.press('Enter');
    await expect(hint).toHaveText('착한이님을 차단했어요');
    expect(callsOf(f, 'block_user')).toEqual([{ p_user: PAL }]);
    await expect(dlg).toContainText('차단한 사람 3 / 100명');
    await expect(dlg.locator('.sp-blocked .sp-who').first()).toHaveText('착한이');
    // 창 뒤의 로비도 곧바로 바뀐다 (서버를 다시 읽지 않는다)
    await expect(online).not.toContainText('착한이');
    await expect(page.locator('#online-n')).toHaveText('1명');
    await expect(feed).toBeEmpty();
    await expect(noteFeed).toBeEmpty();

    // 풀기: 서버에 닿지 못하면 그대로 두고 알린다
    f.fail.unblock_user = 'boom';
    await dlg.getByRole('button', { name: '나쁜이 차단 풀기' }).click();
    await expect(hint).toHaveText('서버에 닿지 못했어요. 잠시 후 다시 시도해 주세요');
    await expect(hint).toHaveClass(/bad/);
    await expect(dlg.locator('.sp-blocked')).toHaveCount(3);
    delete f.fail.unblock_user;
    await dlg.getByRole('button', { name: '나쁜이 차단 풀기' }).click();
    await expect(hint).toHaveText('나쁜이님의 차단을 풀었어요');
    expect(callsOf(f, 'unblock_user').at(-1)).toEqual({ p_user: BAD });
    await expect(dlg).toContainText('차단한 사람 2 / 100명');
    // 풀면 다시 보인다: 접속 목록 · 받은 도전장(+ 빨간 점) · 최근 결과 · 결과 알림 · 소식 · 반응 알림 (서버가 한 번만 주는 알림도 그대로)
    await expect(online).toContainText('나쁜이');
    await expect(page.locator('#online-n')).toHaveText('2명');
    await expect(duels).toContainText('받은 도전장 1');
    await expect(duels).toContainText('최근 결과');
    await expect(friend).toHaveClass(/new/);
    await expect(noteRewards).toContainText('나쁜이');
    await expect(feed).toContainText('나쁜이');
    await expect(feed).not.toContainText('착한이');
    await expect(noteFeed).toContainText('나쁜이');
    await expect(noteFeed).not.toContainText('착한이');
    expect(callsOf(f, 'duel_notices'), '도전장 알림은 한 번만 읽는다').toHaveLength(1);
    expect(callsOf(f, 'feed_reaction_notices'), '반응 알림은 한 번만 읽는다').toHaveLength(1);
    expect(callsOf(f, 'lobby_feed'), '소식을 다시 읽지 않는다').toHaveLength(1);

    // 모두 풀면 빈 상태 글
    await dlg.locator('.sp-blocked .sp-btn').first().click();
    await expect(dlg.locator('.sp-blocked')).toHaveCount(1);
    await dlg.locator('.sp-blocked .sp-btn').first().click();
    await expect(dlg).toContainText('차단한 사람이 없어요');
    await expect(dlg).toContainText('차단한 사람 0 / 100명');
    await expect(online).toContainText('착한이');
    await expect(page.locator('#online-n')).toHaveText('3명');
    await shot(page, 'b3-empty');
    // 100명이 찼을 때 서버의 거절
    f.fail.block_user = 'block limit';
    await name.fill('착한이');
    await add.click();
    await expect(hint).toHaveText('차단은 100명까지 할 수 있어요. 차단 목록에서 몇 명을 풀어 주세요');
    delete f.fail.block_user;
    await expectNoXss(page);
    await page.keyboard.press('Escape');
    await expect(dlg).toBeHidden();
    await expect(page.locator('#blocks-btn')).toBeFocused();
    await expectNoOverflow(page);
    expect(errors, '잡히지 않은 오류').toEqual([]);
  });

  test(`프로필 창: 남의 프로필에만 신고 · 차단 단추 (${w}px)`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e?.stack ?? e)));
    const f = fakeServer();
    await openLobby(page, f);
    // 남의 프로필은 랭킹 줄에서 열린다 — 여기서는 같은 모듈을 바로 부른다
    const open = (id: string) => page.evaluate(async (uid) => {
      const m = await import(new URL('shared/profile.js', document.baseURI).href);
      m.openProfile(uid);
    }, id);
    await open(PAL);
    const prof = profDlg(page);
    await expect(prof).toBeVisible();
    await expect(prof.locator('.pf-name')).toContainText('착한이');
    const block = prof.locator('.pf-acts [data-act="block"]');
    const headHint = prof.locator(':scope > .pf-hint');
    await expect(prof.getByRole('button', { name: '🚨 신고' })).toBeVisible();
    await expect(block).toHaveText('🚫 차단');
    await expectTall(prof.locator('.pf-acts'));
    await expectNoOverflow(page, prof);
    await shot(page, 'p1-profile');

    // 차단: 무엇이 가려지는지 알려 주고, 한 번 더 눌러야 차단한다.
    // 두 번 두드려도(같은 순간의 누름 둘), 안내가 뜨자마자 또 눌러도 안내만 뜬다 — 안내를 볼 틈 없이 차단되지 않는다
    await prof.evaluate(async (root) => {
      const btn = () => root.querySelector<HTMLElement>('.pf-acts [data-act="block"]')!; // 다시 그릴 때마다 새 단추다
      btn().click();
      btn().click();
      for (let i = 0; i < 400 && btn().textContent !== '한 번 더'; i++) await new Promise((r) => setTimeout(r, 5));
      btn().click();
    });
    await expect(headHint).toHaveText('차단하면 로비의 접속 중 목록 · 받은 도전장 · 친구 소식 · 탱크 채팅에서 이 사람이 보이지 않고, 서로 도전장을 보낼 수 없어요. 한 번 더 누르면 차단해요');
    await expect(block).toHaveText('한 번 더');
    await page.waitForTimeout(150);
    expect(callsOf(f, 'block_user'), '두 번 두드리기 · 안내 직후의 누름으로는 차단되지 않는다').toEqual([]);
    await expect(block).toHaveText('한 번 더');
    await expectNoOverflow(page, prof);
    await shot(page, 'p2-confirm');
    await page.waitForTimeout(450); // 안내가 뜨고 0.5초가 지난 뒤의 누름만 확인으로 친다
    await block.click();
    await expect(block).toHaveText('차단 풀기');
    await expect(headHint).toContainText('차단했어요');
    expect(callsOf(f, 'block_user')).toEqual([{ p_user: PAL }]);
    // 풀기는 한 번에
    await block.click();
    await expect(block).toHaveText('🚫 차단');
    await expect(headHint).toHaveText('차단을 풀었어요');
    expect(callsOf(f, 'unblock_user')).toEqual([{ p_user: PAL }]);

    // 신고: 그 사람이 대상으로 정해진 신고 창 (대상은 바꿀 수 없다). Esc 는 위의 창부터 닫는다
    await prof.getByRole('button', { name: '🚨 신고' }).click();
    const dlg = supportDlg(page);
    await expect(dlg).toBeVisible();
    await expect(dlg.getByRole('button', { name: '🚨 신고' })).toHaveAttribute('aria-pressed', 'true');
    await expect(dlg.locator('.sp-report .sp-who')).toHaveText('착한이');
    await expect(dlg.getByRole('button', { name: '바꾸기' })).toHaveCount(0);
    await expect(dlg.getByLabel('신고할 사람의 닉네임')).toHaveCount(0);
    await dlg.getByRole('button', { name: '부정 행위' }).click();
    await dlg.getByLabel('보낼 글').fill('점수가 말이 안 돼요');
    await dlg.locator('.sp-go').click();
    await expect(dlg).toContainText('📮 보냈어요!');
    expect(callsOf(f, 'support_send')).toEqual([{ p_kind: 'report', p_body: '점수가 말이 안 돼요', p_game: null, p_target: PAL, p_reason: 'cheat' }]);
    await page.keyboard.press('Escape');
    await expect(dlg).toBeHidden();
    await expect(prof).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(prof).toBeHidden();

    // 이미 차단한 사람의 프로필은 '차단 풀기' 로 열린다
    f.blocks = [{ id: BAD, at: Date.now() }];
    await page.reload();
    await expect(page.locator('#lobby-view')).toBeVisible({ timeout: 20_000 });
    await open(BAD);
    await expect(profDlg(page).locator('.pf-acts [data-act="block"]')).toHaveText('차단 풀기');
    await profDlg(page).getByRole('button', { name: '닫기' }).click();
    // 내 프로필에는 신고 · 차단이 없다
    await open(ME);
    await expect(profDlg(page).locator('.pf-name')).toContainText('테스터');
    await expect(profDlg(page).locator('.pf-acts [data-act]')).toHaveCount(0);
    await expect(profDlg(page).getByRole('button', { name: '🚨 신고' })).toHaveCount(0);
    expect(errors, '잡히지 않은 오류').toEqual([]);
  });
}

test('가로로 낮은 화면(게임 화면 크기)에서도 신고 창이 화면 안에 들어오고 보내기까지 닿는다', async ({ page }) => {
  await page.setViewportSize({ width: 780, height: 360 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e?.stack ?? e)));
  const f = fakeServer();
  await openLobby(page, f);
  // 게임이 부르는 모양 그대로: 종류 · 대상 · 관련 게임을 정해서 연다
  await page.evaluate(async (uid) => {
    const m = await import(new URL('shared/support.js', document.baseURI).href);
    m.openSupport({ kind: 'report', target: { id: uid, name: '착한이' }, game: 'tank' });
  }, PAL);
  const dlg = supportDlg(page);
  await expect(dlg).toBeVisible();
  const r = (await dlg.boundingBox())!;
  expect(r.y, '창 위쪽이 화면 안').toBeGreaterThanOrEqual(0);
  expect(r.y + r.height, '창 아래쪽이 화면 안').toBeLessThanOrEqual(360);
  await expectNoOverflow(page, dlg, dlg.locator('.sp-body'));
  await expect(dlg.getByRole('button', { name: '닫기' })).toBeInViewport();
  await expect(dlg.locator('select')).toHaveValue('tank');
  await shot(page, 'l1-landscape');
  await dlg.getByRole('button', { name: '그 밖의 일' }).click();
  await dlg.getByLabel('보낼 글').fill('가로 화면에서 보낸 신고');
  await dlg.locator('.sp-go').click();
  await expect(dlg).toContainText('📮 보냈어요!');
  expect(callsOf(f, 'support_send')).toEqual([{ p_kind: 'report', p_body: '가로 화면에서 보낸 신고', p_game: 'tank', p_target: PAL, p_reason: 'etc' }]);
  expect(errors, '잡히지 않은 오류').toEqual([]);
});

test('창이 떠 있는 동안 누른 키는 뒤의 화면으로 새지 않고, 게임이 막는 키도 글 칸에 써진다', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const f = fakeServer();
  await openLobby(page, f);
  // 게임처럼 window 에서 키를 듣고 기본 동작까지 막는다 (Phaser 의 키 잡기와 같은 모양)
  type Win = { __keys: string[] };
  await page.evaluate(() => {
    const w = window as unknown as Win;
    w.__keys = [];
    for (const type of ['keydown', 'keyup'] as const) {
      window.addEventListener(type, (e) => { w.__keys.push(`${type} ${e.code}`); if (e.code !== 'Tab') e.preventDefault(); });
    }
  });
  /** 그동안 뒤로 새어 나온 키 */
  const leaked = () => page.evaluate(() => (window as unknown as Win).__keys.splice(0));
  // 창을 열기 전부터 누르고 있던 키: 누른 채로 창이 뜨면 (되풀이로 오는 눌림은 막고) 떼는 것은 지나가게 둔다 — 게임이 그 키를 계속 눌린 것으로 알지 않게
  await page.keyboard.down('ArrowLeft');
  expect(await leaked()).toEqual(['keydown ArrowLeft']);
  await page.locator('#support-btn').click();
  const dlg = supportDlg(page);
  const text = dlg.getByLabel('보낼 글');
  await text.click();
  await page.keyboard.down('ArrowLeft');
  expect(await leaked()).toEqual([]);
  await page.keyboard.up('ArrowLeft');
  expect(await leaked()).toEqual(['keyup ArrowLeft']);
  // 글 칸: 띄어쓰기 · 숫자 · W A S D 가 그대로 써지고 방향키는 커서를 옮긴다
  await page.keyboard.type('was d 1 2');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('3');
  await expect(text).toHaveValue('was d 1 32');
  expect(await leaked(), '글을 쓰는 동안 뒤로 새는 키가 없다').toEqual([]);
  // 창의 단추는 키보드로 눌린다 (Space 는 떼는 순간 눌린다)
  await dlg.getByRole('button', { name: '🚨 신고' }).focus();
  await page.keyboard.press('Space');
  await expect(dlg.locator('.sp-report')).toBeVisible();
  // 창 안의 글 칸이 듣는 키(닉네임 칸의 Enter)는 그대로 듣는다
  await dlg.getByLabel('신고할 사람의 닉네임').fill('나쁜이');
  await page.keyboard.press('Enter');
  await expect(dlg.locator('.sp-report .sp-who')).toHaveText('나쁜이');
  // 포커스가 바탕에 있어도 (창의 빈 곳을 눌렀다) 뒤로 보내지 않는다
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowRight');
  expect(await leaked()).toEqual([]);
  // 닫으면 키는 다시 뒤의 화면 것이다
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveCount(0);
  await leaked();
  await page.keyboard.press('KeyB');
  expect(await leaked()).toEqual(['keydown KeyB', 'keyup KeyB']);
  // 누른 채로 닫아도 같다: 닫힌 창이 키를 붙잡고 있지 않는다
  await page.locator('#support-btn').click();
  await text.click();
  await page.keyboard.down('KeyZ');
  await dlg.getByRole('button', { name: '닫기' }).click();
  await expect(dlg).toHaveCount(0);
  await page.keyboard.up('KeyZ');
  expect(await leaked()).toEqual(['keyup KeyZ']);
});

test('창을 연 채 로비의 사람이 바뀌면 문의 · 차단 목록 창이 닫히고 쓰다 만 글을 잊는다', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e?.stack ?? e)));
  const f = fakeServer();
  await openLobby(page, f);
  // 쓰다 만 글은 창을 닫았다 열어도 남는다 (바깥을 잘못 눌렀을 때를 위해)
  await page.locator('#support-btn').click();
  await supportDlg(page).getByLabel('보낼 글').fill('쓰다 만 문의 글이에요');
  await page.keyboard.press('Escape');
  await expect(supportDlg(page)).toHaveCount(0);
  await page.locator('#support-btn').click();
  await expect(supportDlg(page).getByLabel('보낼 글')).toHaveValue('쓰다 만 문의 글이에요');
  // 사람이 바뀌는 정리 (로그아웃 · 다른 탭에서 계정이 바뀐 채 뒤로 가기로 돌아온 로비: stopWorld → clearWallet → 'sia:user-gone').
  // 로그아웃 단추는 창에 가려 손으로는 누를 수 없어 처리만 부른다 — 처리의 첫 줄이 정리라서 누른 그 자리에서 닫혀 있어야 한다
  const after = await page.evaluate(() => {
    (document.getElementById('logout') as HTMLButtonElement).click();
    return { open: document.querySelectorAll('[data-sia-modal]').length, scroll: document.body.style.overflow };
  });
  expect(after, '창이 닫히고 화면 스크롤 잠금도 풀린다').toEqual({ open: 0, scroll: '' });
  expect(errors, '잡히지 않은 오류').toEqual([]);
});

test('사람이 바뀌는 신호(sia:user-gone)를 받으면 차단 목록 창도 닫히고, 다시 연 문의 창은 비어 있다', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  const f = fakeServer();
  await openLobby(page, f);
  await page.locator('#support-btn').click();
  await supportDlg(page).getByLabel('보낼 글').fill('앞 사람이 쓰던 글');
  await page.keyboard.press('Escape');
  await page.locator('#blocks-btn').click();
  await expect(blockDlg(page)).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('sia:user-gone')));
  await expect(blockDlg(page)).toHaveCount(0);
  await page.locator('#support-btn').click();
  await expect(supportDlg(page).getByLabel('보낼 글')).toHaveValue('');
});

test('내 문의: 창을 연 뒤에 달린 답도 보이고, 화면에 그리지 못한 답은 본 것으로 적지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e?.stack ?? e)));
  const now = Date.now();
  const f = fakeServer({
    nextId: 4,
    tickets: [
      ticket({ id: 1, user: ME, kind: 'bug', body: '첫 번째 글이에요', at: now - 3 * DAY, status: 'done', reply: '첫 번째 답이에요', replied_at: now - HOUR }),
      ticket({ id: 2, user: ME, kind: 'ask', body: '두 번째 글이에요', at: now - 2 * DAY }),
      ticket({ id: 3, user: ME, kind: 'idea', body: '세 번째 글이에요', at: now - DAY }),
    ],
  });
  await openLobby(page, f);
  const btn = page.locator('#support-btn');
  await expect(btn).toHaveClass(/new/);
  await btn.click();
  const dlg = supportDlg(page);
  const tab = dlg.getByRole('tab', { name: '내 문의' });
  await expect(tab).toHaveClass(/new/); // 보내기 탭으로 열려도 안 본 답이 있으면 점 (여기서 목록을 한 번 읽었다)
  const reads = callsOf(f, 'support_mine').length;

  // 창을 열어 둔 사이 운영자가 두 번째 글에 답했다 → 내 문의를 열면 새로 읽으므로 그 답도 보인다
  Object.assign(f.tickets[1], { reply: '두 번째 답이에요', replied_at: Date.now(), status: 'done' });
  // 그리고 목록을 읽은 바로 뒤 · 본 것으로 적기 전에 세 번째 글에도 답이 달렸다 → 화면에 없는 답이다
  f.onMine = () => { f.onMine = undefined; Object.assign(f.tickets[2], { reply: '세 번째 답이에요', replied_at: Date.now() + 1000, status: 'done' }); };
  await tab.click();
  await expect(dlg.locator('.sp-ticket.new')).toHaveCount(2);
  await expect(dlg.locator('.sp-ticket.new').filter({ hasText: '두 번째 답이에요' })).toHaveCount(1);
  await expect(dlg).not.toContainText('세 번째 답이에요');
  expect(callsOf(f, 'support_mine').length, '내 문의를 열 때 새로 읽는다').toBe(reads + 1);
  await expect.poll(() => callsOf(f, 'support_seen').length).toBe(1);
  // 화면에 그린 답까지만 본 것으로: 세 번째 답은 남고, 탭의 점 · 로비의 점과 알림도 남는다
  expect(callsOf(f, 'support_seen')[0]).toEqual({ p_until: iso(f.tickets[1].replied_at!) });
  expect(f.tickets.map((t) => t.seen_at != null), '본 것으로 적힌 글').toEqual([true, true, false]);
  await expect(tab).toHaveClass(/new/);
  await expect(btn).toHaveClass(/new/);
  await expect(page.locator('#note-support')).toContainText('보낸 문의에 운영자의 답이 왔어요');

  // 탭을 다시 누르면 새로 읽어 그 답을 보여 주고, 그제야 점이 사라진다
  await tab.click();
  await expect(dlg.locator('.sp-ticket.new')).toHaveCount(1);
  await expect(dlg.locator('.sp-ticket.new')).toContainText('세 번째 답이에요');
  await expect.poll(() => callsOf(f, 'support_seen').length).toBe(2);
  await expect(tab).not.toHaveClass(/new/);
  await expect(btn).not.toHaveClass(/new/);
  await expect(page.locator('#note-support')).toBeEmpty();
  expect(errors, '잡히지 않은 오류').toEqual([]);
});

test('차단 목록(shared/blocks.js): 늦게 온 읽기의 답이 방금 한 차단을 덮지 않고, 세션을 못 읽은 순간에 목록을 비우지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e?.stack ?? e)));
  const f = fakeServer({ blocks: [{ id: BAD, at: Date.now() - DAY }] });
  await openLobby(page, f);
  await page.waitForFunction(async () => (await import(new URL('shared/blocks.js', document.baseURI).href)).blocksLoaded());

  // 1. 다시 읽기(my_blocks)의 답을 붙잡아 둔다: 요청이 온 순간의 목록을 나중에 돌려준다 (느린 연결에서 옛 모습이 늦게 오는 경우)
  let release = () => {};
  const held = new Promise<void>((r) => { release = r; });
  let hold = true;
  await page.route(/supabase\.co\/rest\/v1\/rpc\/my_blocks$/, async (route) => {
    const snap = f.blocks.map((b) => ({ id: b.id, name: f.users[b.id] ?? '', at: iso(b.at) }));
    f.calls.push({ name: 'my_blocks', args: {} });
    if (hold) { hold = false; await held; }
    await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(snap) });
  });
  await page.exposeFunction('releaseBlocks', () => release());
  const before = callsOf(f, 'my_blocks').length;
  const r1 = await page.evaluate(async ([bad, pal]) => {
    const m = await import(new URL('shared/blocks.js', document.baseURI).href);
    const reading = m.loadBlocks({ fresh: true }); // 느린 읽기 (답은 붙잡혀 있다)
    await new Promise((r) => setTimeout(r, 100));
    await m.blockUser(pal); // 그 사이 차단 — 서버에 적혔다
    const mid = m.isBlocked(pal);
    await (window as unknown as { releaseBlocks: () => Promise<void> }).releaseBlocks(); // 이제 옛 모습(착한이 없음)이 도착한다
    await reading;
    return { mid, pal: m.isBlocked(pal), bad: m.isBlocked(bad), n: m.blockedList().length };
  }, [BAD, PAL]);
  expect(r1, '방금 차단한 사람이 되살아나지 않는다').toEqual({ mid: true, pal: true, bad: true, n: 2 });
  expect(callsOf(f, 'my_blocks').length - before, '옛 답은 버리고 한 번 더 읽는다').toBe(2);

  // 2. 세션을 읽지 못한 순간(만료된 토큰을 새로 받지 못함)에는 누구인지 알 수 없다 → 목록 그대로. 로그인이 없다고 확실히 답하면 비운다
  const r2 = await page.evaluate(async ([bad]) => {
    const m = await import(new URL('shared/blocks.js', document.baseURI).href);
    const { supabase } = await import(new URL('shared/supabase.js', document.baseURI).href);
    const real = supabase.auth.getSession;
    let changed = 0;
    const off = m.onBlocksChange(() => { changed++; });
    supabase.auth.getSession = async () => ({ data: { session: null }, error: new Error('refresh failed') });
    await m.loadBlocks({ fresh: true });
    const unknown = { blocked: m.isBlocked(bad), n: m.blockedList().length, changed };
    supabase.auth.getSession = async () => ({ data: { session: null }, error: null });
    await m.loadBlocks({ fresh: true });
    const out = { blocked: m.isBlocked(bad), n: m.blockedList().length };
    supabase.auth.getSession = real;
    await m.loadBlocks({ fresh: true });
    off();
    return { unknown, out, back: { blocked: m.isBlocked(bad), n: m.blockedList().length } };
  }, [BAD]);
  expect(r2.unknown, '세션을 못 읽은 순간: 목록 그대로').toEqual({ blocked: true, n: 2, changed: 0 });
  expect(r2.out, '로그인이 없으면 비운다').toEqual({ blocked: false, n: 0 });
  expect(r2.back, '다시 로그인한 사람의 목록을 읽는다').toEqual({ blocked: true, n: 2 });
  expect(errors, '잡히지 않은 오류').toEqual([]);
});

test('내 문의 탭을 연달아 눌러도(앞의 "본 것으로 적기" 답이 늦게 와도) 점이 남지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  const now = Date.now();
  const f = fakeServer({
    nextId: 2,
    tickets: [ticket({ id: 1, user: ME, kind: 'ask', body: '답을 기다리는 글', at: now - DAY, status: 'done', reply: '답이에요', replied_at: now - HOUR })],
  });
  await openLobby(page, f);
  // support_seen: 서버에는 바로 적히고, 답만 붙잡아 둔다
  let release = () => {};
  const held = new Promise<void>((r) => { release = r; });
  await page.route(/supabase\.co\/rest\/v1\/rpc\/support_seen$/, async (route) => {
    const r = answer(f, 'support_seen', route.request().postDataJSON() ?? {});
    await held;
    await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(r?.data ?? null) });
  });
  const btn = page.locator('#support-btn');
  await expect(btn).toHaveClass(/new/);
  await btn.click();
  const dlg = supportDlg(page);
  const tab = dlg.getByRole('tab', { name: '내 문의' });
  await expect(tab).toHaveClass(/new/);
  await tab.click();
  await expect.poll(() => callsOf(f, 'support_seen').length).toBe(1); // 서버에는 적혔다 (답은 아직)
  await tab.click(); // 다시 읽으면 안 본 답 0 → 여기서 점이 꺼져야 한다
  await expect(dlg.locator('.sp-ticket')).toHaveCount(1);
  await expect(dlg.locator('.sp-ticket.new')).toHaveCount(0);
  await expect(tab).not.toHaveClass(/new/);
  await expect(btn).not.toHaveClass(/new/);
  await expect(page.locator('#note-support')).toBeEmpty();
  release();
  await page.waitForTimeout(200);
  await expect(tab).not.toHaveClass(/new/);
  await expect(btn).not.toHaveClass(/new/);
  expect(callsOf(f, 'support_seen'), '두 번째 읽기에는 적을 것이 없다').toHaveLength(1);
});
