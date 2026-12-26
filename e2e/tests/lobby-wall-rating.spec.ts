import fs from 'node:fs';
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';

/**
 * 로비 🏆 랭킹 창의 벽바둑 탭: 승수(wall_ranking) ↔ ⚡ 실력 점수(wall_rating_ranking — 빠른 대전만) 고르기.
 * 대전 탭의 ⚡ 실력 점수(war_rating_ranking) · 탱크 탭의 ⚡ 실력 점수(tank_rating_ranking)도 같은 조회 · 같은 줄 모양이라 여기서 같이 본다.
 * 운영 Supabase 에는 닿지 않는다: 로그인 세션을 localStorage 에 넣어 두고, supabase.co 로 가는 요청은 모두 여기서 대답한다.
 * 뷰가 주는 값(순위 · 등급 이름 · 관리자 제외)은 games/wall/scripts/pg-check.ts 가 본다.
 * 화면 그림: SHOT_DIR=<폴더> 를 주면 창을 찍어 둔다.
 */
const SHOT_DIR = process.env.SHOT_DIR ? path.resolve(process.env.SHOT_DIR) : '';
async function shot(page: Page, name: string) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}
const UID = '00000000-0000-4000-8000-000000000002';
const OTHER = '00000000-0000-4000-8000-000000000003';
const iso = (ms: number) => new Date(ms).toISOString();

/** 닉네임에 HTML · 게임 이름이 들어 있어도 글자 그대로 보여야 한다 */
const NAME = '시아<b>굵게</b>';
const WINS = [
  { user_id: OTHER, nickname: NAME, wins: 7, losses: 2, place: 1, total: 2 },
  { user_id: UID, nickname: '별이', wins: 3, losses: 1, place: 2, total: 2 },
];
const RATING = [
  { user_id: UID, nickname: '별이', rating: 1216, tier: '금', wins: 9, losses: 3, reached_at: '2026-12-25T03:00:00Z', place: 1, total: 2 },
  { user_id: OTHER, nickname: NAME, rating: 984, tier: '돌', wins: 0, losses: 1, reached_at: '2026-12-24T03:00:00Z', place: 2, total: 2 },
];

/** 대전 탭: 1:1 승수 (war_ranking mode 'pvp') — 실력 점수는 위 RATING 을 같이 쓴다 */
const WAR_WINS = [
  { user_id: OTHER, nickname: NAME, value: 12, achieved_at: '2026-12-20T03:00:00Z', place: 1, total: 2 },
  { user_id: UID, nickname: '별이', value: 4, achieved_at: '2026-12-21T03:00:00Z', place: 2, total: 2 },
];

/** 탱크 탭: 승수 (tank_points_ranking) — 실력 점수는 위 RATING 을 같이 쓴다 */
const TANK_WINS = [
  { user_id: OTHER, legacy_id: null, nickname: NAME, wins: 20, losses: 5 },
  { user_id: UID, legacy_id: null, nickname: '별이', wins: 6, losses: 2 },
];

interface Fake { reads: string[]; failRating: boolean }

async function openRanking(page: Page, f: Fake, tab = 'wall') {
  const user = { id: UID, aud: 'authenticated', role: 'authenticated', email: 'happy@sia-world.local', app_metadata: {}, user_metadata: {}, created_at: iso(Date.now() - 40 * 86_400_000) };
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
    const table = /^\/rest\/v1\/(\w+)$/.exec(url.pathname)?.[1];
    // 벽바둑 · 대전은 기본이 닫힘이라 열어 둔다 (랭킹 창은 열린 게임의 탭만 보인다)
    if (table === 'app_settings') return json([{ key: 'game_open:wall', value: true }, { key: 'game_open:war', value: true }]);
    if (table === 'war_ranking') {
      f.reads.push(`war:${url.searchParams.get('mode') ?? ''}`);
      return json(url.searchParams.get('mode') === 'eq.pvp' ? WAR_WINS : []);
    }
    if (table === 'war_rating_ranking') {
      f.reads.push('war-rating');
      return f.failRating ? json({ code: '42501', message: 'boom', details: null, hint: null }, 403) : json(RATING);
    }
    if (table === 'wall_ranking') {
      f.reads.push('wins');
      return json(WINS);
    }
    if (table === 'tank_points_ranking') {
      f.reads.push('tank-wins');
      return json(TANK_WINS);
    }
    if (table === 'tank_rating_ranking') {
      f.reads.push('tank-rating');
      return f.failRating ? json({ code: '42501', message: 'boom', details: null, hint: null }, 403) : json(RATING);
    }
    if (table === 'wall_rating_ranking') {
      f.reads.push('rating');
      return f.failRating ? json({ code: '42501', message: 'boom', details: null, hint: null }, 403) : json(RATING);
    }
    const rpc = /^\/rest\/v1\/rpc\/(\w+)$/.exec(url.pathname)?.[1];
    if (!rpc) return json([]);
    if (rpc === 'my_profile') return json({ login_id: 'happy', nickname: '별이', is_admin: false });
    if (rpc === 'claim_attendance') return json({ granted: false, siaDaily: 0, siaBonus: 0, siaGot: 0, streak: 3, chips: 10000, nyang: 10000, siaCoins: 850, chipsRefillsLeft: 5, nyangRefillsLeft: 5 });
    return json(null);
  });
  await page.goto('/index.html');
  await expect(page.locator('#lobby-view')).toBeVisible({ timeout: 20_000 });
  await page.click('#rank-btn');
  const dlg = page.locator('.sia-rank');
  await expect(dlg).toBeVisible({ timeout: 15_000 });
  await dlg.locator(`.tabs button[data-g="${tab}"]`).click();
  return dlg;
}

test('랭킹 창 벽바둑 탭: 승수 ↔ 실력 점수 고르기', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e?.stack ?? e)));
  const f: Fake = { reads: [], failRating: false };
  const dlg = await openRanking(page, f);
  const modes = dlg.locator('.wallmodes button');

  // 처음은 승수: 고르기 단추 둘, 승수 순 안내, 줄마다 승 패 · 승률
  await expect(modes).toHaveText(['승수', '⚡ 실력 점수']);
  await expect(modes.nth(0)).toHaveClass(/\bsel\b/);
  await expect(dlg.locator('.note')).toContainText('승수 순 · 1:1 대전 + AI 보통 · 어려움');
  const rows = dlg.locator('table tr');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0).locator('.nm')).toHaveText(NAME);
  await expect(rows.nth(0).locator('.am')).toContainText('7승 2패');
  await expect(rows.nth(0).locator('.am')).toContainText('승률');
  await expect(rows.nth(1)).toHaveClass(/\bme\b/);
  await expect(dlg.locator('.me-line')).toContainText('내 순위 2위 / 2명');
  await expect(dlg.locator('.me-line')).toContainText('3승 1패');
  // 실력 점수 뷰는 고르기 전에는 읽지 않는다 (승수 뷰는 전체 탭의 1위 줄도 읽는다)
  expect(f.reads).toContain('wins');
  expect(f.reads).not.toContain('rating');
  await shot(page, 'wall-wins');

  // 실력 점수: 점수 · 등급 이름, 작은 글에 점수 판의 승패 · 달성 날짜
  await modes.nth(1).click();
  await expect(modes.nth(1)).toHaveClass(/\bsel\b/);
  await expect(modes.nth(0)).not.toHaveClass(/\bsel\b/);
  await expect(dlg.locator('.note')).toContainText('빠른 대전 점수 순');
  await expect(dlg.locator('.note')).toContainText('1000점에서 시작');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toHaveClass(/\bme\b/);
  await expect(rows.nth(0).locator('.am')).toContainText('1216점 · 금');
  await expect(rows.nth(0).locator('.am small')).toContainText('9승 3패');
  await expect(rows.nth(1).locator('.nm')).toHaveText(NAME);
  await expect(rows.nth(1).locator('.am')).toContainText('984점 · 돌');
  await expect(dlg.locator('.me-line')).toContainText('내 순위 1위 / 2명');
  await expect(dlg.locator('.me-line')).toContainText('1216점 · 금 · 9승 3패');
  expect(f.reads.filter((x) => x === 'rating')).toHaveLength(1);
  await shot(page, 'wall-rating');
  // 닉네임의 HTML 은 글자 그대로 (요소가 되지 않는다)
  await expect(dlg.locator('table b')).toHaveCount(0);

  // 다른 탭에서는 고르기 줄이 안 보이고, 갔다 와도 고른 방식이 남는다. 승수로 돌아가면 승수 줄
  await dlg.locator('.tabs button[data-g="all"]').click();
  await expect(dlg.locator('.wallmodes')).toBeHidden();
  await dlg.locator('.tabs button[data-g="wall"]').click();
  await expect(dlg.locator('.wallmodes')).toBeVisible();
  await expect(rows.nth(0).locator('.am')).toContainText('1216점 · 금');
  await modes.nth(0).click();
  await expect(rows.nth(0).locator('.am')).toContainText('7승 2패');
  expect(errors).toEqual([]);
});

test('랭킹 창 벽바둑 탭: 실력 점수를 못 읽으면 안내만 나오고 승수로 돌아갈 수 있다', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e?.stack ?? e)));
  const f: Fake = { reads: [], failRating: true };
  const dlg = await openRanking(page, f);
  await expect(dlg.locator('table tr')).toHaveCount(2);
  await dlg.locator('.wallmodes button[data-wallm="rating"]').click();
  await expect(dlg.locator('.me-line')).toHaveText('랭킹을 불러오지 못했어요');
  await expect(dlg.locator('table tr')).toHaveCount(0);
  await dlg.locator('.wallmodes button[data-wallm="wins"]').click();
  await expect(dlg.locator('table tr')).toHaveCount(2);
  await expect(dlg.locator('.me-line')).toContainText('내 순위 2위 / 2명');
  expect(errors).toEqual([]);
});

test('랭킹 창 대전 탭: 1:1 승수 ↔ 실력 점수 ↔ 어려움 최단 턴', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e?.stack ?? e)));
  const f: Fake = { reads: [], failRating: false };
  const dlg = await openRanking(page, f, 'war');
  const modes = dlg.locator('.warmodes button');
  const rows = dlg.locator('table tr');

  // 처음은 1:1 승수. 실력 점수 뷰는 고르기 전에는 읽지 않는다
  await expect(modes).toHaveText(['1:1 대전 승수', '⚡ 실력 점수', '어려움 최단 턴']);
  await expect(modes.nth(0)).toHaveClass(/\bsel\b/);
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0).locator('.am')).toContainText('12승');
  await expect(dlg.locator('.me-line')).toContainText('내 순위 2위 / 2명');
  expect(f.reads).not.toContain('war-rating');
  await expect(dlg.locator('.wallmodes')).toBeHidden();

  // 실력 점수: 점수 · 등급 이름, 작은 글에 점수 판의 승패 · 달성 날짜 (벽바둑 것과 같은 모양)
  await modes.nth(1).click();
  await expect(modes.nth(1)).toHaveClass(/\bsel\b/);
  await expect(dlg.locator('.note')).toContainText('빠른 대전 점수 순');
  await expect(dlg.locator('.note')).toContainText('1000점에서 시작');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toHaveClass(/\bme\b/);
  await expect(rows.nth(0).locator('.am')).toContainText('1216점 · 금');
  await expect(rows.nth(0).locator('.am small')).toContainText('9승 3패');
  await expect(rows.nth(0).locator('.am small')).toContainText('2026.12.25');
  await expect(rows.nth(1).locator('.nm')).toHaveText(NAME);
  await expect(rows.nth(1).locator('.am')).toContainText('984점 · 돌');
  await expect(dlg.locator('.me-line')).toContainText('내 순위 1위 / 2명');
  await expect(dlg.locator('.me-line')).toContainText('1216점 · 금 · 9승 3패');
  expect(f.reads.filter((x) => x === 'war-rating')).toHaveLength(1);
  await expect(dlg.locator('table b')).toHaveCount(0);
  await shot(page, 'war-rating');

  // 어려움 최단 턴: 기록이 없으면 안내, 다시 승수로
  await modes.nth(2).click();
  await expect(dlg.locator('.me-line')).toHaveText('아직 이 랭킹 기록이 없어요');
  await modes.nth(0).click();
  await expect(rows.nth(0).locator('.am')).toContainText('12승');
  expect(errors).toEqual([]);
});

test('랭킹 창 대전 탭: 실력 점수를 못 읽으면 안내만 나오고 승수로 돌아갈 수 있다', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e?.stack ?? e)));
  const f: Fake = { reads: [], failRating: true };
  const dlg = await openRanking(page, f, 'war');
  await expect(dlg.locator('table tr')).toHaveCount(2);
  await dlg.locator('.warmodes button[data-xm="rating"]').click();
  await expect(dlg.locator('.me-line')).toHaveText('랭킹을 불러오지 못했어요');
  await expect(dlg.locator('table tr')).toHaveCount(0);
  await dlg.locator('.warmodes button[data-xm="pvp"]').click();
  await expect(dlg.locator('table tr')).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('랭킹 창 탱크 탭: 승수 ↔ 실력 점수 고르기', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e?.stack ?? e)));
  const f: Fake = { reads: [], failRating: false };
  const dlg = await openRanking(page, f, 'tank');
  const modes = dlg.locator('.tankmodes button');
  const rows = dlg.locator('table tr');

  // 처음은 승수 (지갑 랭킹 그대로). 실력 점수 뷰는 고르기 전에는 읽지 않는다
  await expect(modes).toHaveText(['승수', '⚡ 실력 점수']);
  await expect(modes.nth(0)).toHaveClass(/\bsel\b/);
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0).locator('.am')).toContainText('20승 5패');
  await expect(dlg.locator('.note')).toContainText('대전 승수 순');
  await expect(dlg.locator('.me-line')).toContainText('내 순위 2위 / 2명');
  expect(f.reads).not.toContain('tank-rating');
  await expect(dlg.locator('.wallmodes')).toBeHidden();
  await expect(dlg.locator('.warmodes')).toBeHidden();

  // 실력 점수: 점수 · 등급 이름, 작은 글에 점수 판의 승패 · 달성 날짜 (벽바둑 · 대전 것과 같은 모양)
  await modes.nth(1).click();
  await expect(modes.nth(1)).toHaveClass(/\bsel\b/);
  await expect(modes.nth(0)).not.toHaveClass(/\bsel\b/);
  await expect(dlg.locator('.note')).toContainText('빠른 대전 점수 순');
  await expect(dlg.locator('.note')).toContainText('1000점에서 시작');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toHaveClass(/\bme\b/);
  await expect(rows.nth(0).locator('.am')).toContainText('1216점 · 금');
  await expect(rows.nth(0).locator('.am small')).toContainText('9승 3패');
  await expect(rows.nth(0).locator('.am small')).toContainText('2026.12.25');
  // 닉네임은 글자 그대로 (HTML 로 그려지지 않는다)
  await expect(rows.nth(1).locator('.nm')).toHaveText(NAME);
  await expect(rows.nth(1).locator('.am')).toContainText('984점 · 돌');
  await expect(dlg.locator('.me-line')).toContainText('내 순위 1위 / 2명');
  await expect(dlg.locator('.me-line')).toContainText('1216점 · 금 · 9승 3패');
  expect(f.reads.filter((x) => x === 'tank-rating')).toHaveLength(1);
  await expect(dlg.locator('table b')).toHaveCount(0);
  await shot(page, 'tank-rating');

  // 다시 승수로. 다른 탭에 가면 고르기 줄이 사라지고, 돌아오면 고른 방식(실력 점수)이 그대로다
  await modes.nth(0).click();
  await expect(rows.nth(0).locator('.am')).toContainText('20승 5패');
  await expect(dlg.locator('.note')).toContainText('대전 승수 순');
  await modes.nth(1).click();
  await expect(rows.nth(0).locator('.am')).toContainText('1216점 · 금');
  await dlg.locator('.tabs button[data-g="wall"]').click();
  await expect(dlg.locator('.tankmodes')).toBeHidden();
  await expect(rows.nth(0).locator('.am')).toContainText('7승 2패');
  await dlg.locator('.tabs button[data-g="tank"]').click();
  await expect(dlg.locator('.tankmodes')).toBeVisible();
  await expect(modes.nth(1)).toHaveClass(/\bsel\b/);
  await expect(rows.nth(0).locator('.am')).toContainText('1216점 · 금');
  expect(errors).toEqual([]);
});

test('랭킹 창 탱크 탭: 실력 점수를 못 읽으면 안내만 나오고 승수로 돌아갈 수 있다', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e?.stack ?? e)));
  const f: Fake = { reads: [], failRating: true };
  const dlg = await openRanking(page, f, 'tank');
  await expect(dlg.locator('table tr')).toHaveCount(2);
  await dlg.locator('.tankmodes button[data-tkm="rating"]').click();
  await expect(dlg.locator('.me-line')).toHaveText('랭킹을 불러오지 못했어요');
  await expect(dlg.locator('table tr')).toHaveCount(0);
  await dlg.locator('.tankmodes button[data-tkm="wins"]').click();
  await expect(dlg.locator('table tr')).toHaveCount(2);
  await expect(dlg.locator('.me-line')).toContainText('내 순위 2위 / 2명');
  expect(errors).toEqual([]);
});
