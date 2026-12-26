import { test, expect, type Page } from '@playwright/test';

/**
 * 이용약관 · 개인정보 처리방침 (legal/index.html · shared/legal.js).
 *  - 본문은 운영자가 준 글만 넣는다 (legal/terms.txt · legal/privacy.txt). 글이 없는 문서는 '준비 중' 이고, 어디에도 링크가 달리지 않는다.
 *  - 글은 글자로만 그린다: 파일에 태그가 들어 있어도 요소가 생기지 않는다.
 * 운영 서버에는 닿지 않는다. 글이 있는 경우는 그 파일 요청을 여기서 대답한다.
 */

const TERMS = [
  '# 제1조 (목적)',
  '이 글은 화면 확인용 보기예요.',
  '둘째 줄도 같은 문단이에요.',
  '',
  '## 가. 목록',
  '- 하나',
  '- 둘 <img src=x onerror="window.__hit = 1">',
  '',
  '<script>window.__hit = 2</script> 태그도 글자로 보여요.',
].join('\n');
const PRIVACY = ['# 모으는 것', '화면 확인용 보기예요. 실제 내용이 아니에요.'].join('\n');

/** 본문 파일 요청에 대답한다. null = 파일이 비어 있다 (지금 배포된 모양) */
async function serve(page: Page, docs: { terms?: string | null; privacy?: string | null }, type = 'text/plain; charset=utf-8') {
  for (const id of ['terms', 'privacy'] as const) {
    const body = docs[id];
    if (body === undefined) continue;
    await page.route(new RegExp(`/legal/${id}\\.txt(\\?.*)?$`), (route) => route.fulfill({ status: 200, contentType: type, body: body ?? '' }));
  }
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, '가로로 넘치지 않는다').toBeLessThanOrEqual(0);
}

test('지금 들어 있는 본문 파일은 비어 있다 → 준비 중', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  for (const [doc, title] of [['terms', '이용약관'], ['privacy', '개인정보 처리방침']] as const) {
    await page.goto(`/legal/?doc=${doc}`);
    await expect(page.locator('#empty')).toBeVisible();
    await expect(page.locator('#empty')).toContainText('아직 준비 중이에요');
    await expect(page.locator('#doc')).toBeHidden();
    await expect(page.locator('#tabs')).toBeHidden();
    await expect(page.locator('#title')).toHaveText(title);
    await expect(page).toHaveTitle(`${title} · HAPPY WORLD`);
  }
  // 문서 이름이 없거나 틀려도 깨지지 않는다
  await page.goto('/legal/');
  await expect(page.locator('#empty')).toBeVisible();
  await page.goto('/legal/?doc=nope');
  await expect(page.locator('#empty')).toBeVisible();
  await expect(page.locator('.back')).toHaveAttribute('href', '../');
  expect(errors).toEqual([]);
});

for (const w of [360, 1280]) {
  test(`글이 있으면 그대로 보여 준다 — 태그는 글자로 (${w}px)`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: 760 });
    await serve(page, { terms: TERMS, privacy: null });
    await page.goto('/legal/?doc=terms');
    const doc = page.locator('#doc');
    await expect(doc).toBeVisible();
    await expect(page.locator('#empty')).toBeHidden();
    await expect(page.locator('#title')).toHaveText('이용약관');
    await expect(doc.locator('h2')).toHaveText('제1조 (목적)');
    await expect(doc.locator('h3')).toHaveText('가. 목록');
    await expect(doc.locator('li')).toHaveCount(2);
    await expect(doc.locator('p').first()).toHaveText('이 글은 화면 확인용 보기예요.\n둘째 줄도 같은 문단이에요.', { useInnerText: false });
    // 줄바꿈은 쓴 그대로 보인다 (한 문단 안의 두 줄)
    expect(await doc.locator('p').first().evaluate((p) => getComputedStyle(p).whiteSpace)).toBe('pre-line');
    // 파일 안의 태그는 요소가 되지 않고, 스크립트도 돌지 않는다
    await expect(doc.locator('img, script')).toHaveCount(0);
    await expect(doc).toContainText('<img src=x onerror="window.__hit = 1">');
    await expect(doc).toContainText('<script>window.__hit = 2</script>');
    expect(await page.evaluate(() => (window as unknown as { __hit?: number }).__hit)).toBeUndefined();
    // 글이 있는 문서가 하나뿐이면 고르기 줄은 없다
    await expect(page.locator('#tabs')).toBeHidden();
    await noSideScroll(page);
  });
}

test('글이 둘 다 있으면 고르기 줄이 생기고, 이름이 없거나 틀리면 첫 문서를 보여 준다', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  await serve(page, { terms: TERMS, privacy: PRIVACY });
  await page.goto('/legal/?doc=privacy');
  const tabs = page.locator('#tabs a');
  await expect(tabs).toHaveCount(2);
  await expect(tabs.nth(0)).toHaveText('이용약관');
  await expect(tabs.nth(1)).toHaveText('개인정보 처리방침');
  await expect(tabs.nth(1)).toHaveAttribute('aria-current', 'page');
  await expect(tabs.nth(0)).not.toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#doc h2')).toHaveText('모으는 것');
  // 누르는 자리 40px 이상
  for (const el of [tabs.nth(0), tabs.nth(1), page.locator('.back')]) expect((await el.boundingBox())!.height).toBeGreaterThanOrEqual(40);
  await tabs.nth(0).click();
  await expect(page).toHaveURL(/\/legal\/\?doc=terms$/);
  await expect(page.locator('#title')).toHaveText('이용약관');
  await expect(page.locator('#doc h2')).toHaveText('제1조 (목적)');
  // 이름 없이 열면 글이 있는 첫 문서
  await page.goto('/legal/');
  await expect(page.locator('#title')).toHaveText('이용약관');
  // 모르는 이름도 첫 문서로 간다 (주소를 잘못 친 사람도 읽을 수 있게). 아는 이름인데 글이 없을 때만 '준비 중' 이다
  await page.goto('/legal/?doc=nope');
  await expect(page.locator('#title')).toHaveText('이용약관');
  await noSideScroll(page);
});

test('글 파일이 아닌 대답 · 너무 짧은 글 · 실패는 없는 것으로 친다', async ({ page }) => {
  // 1. 없는 파일에 HTML 을 돌려주는 서버
  await serve(page, { terms: '<!doctype html><title>404</title><p>없는 페이지를 길게 길게 돌려준다</p>', privacy: null }, 'text/html; charset=utf-8');
  await page.goto('/legal/?doc=terms');
  await expect(page.locator('#empty')).toBeVisible();
  await page.unrouteAll();
  // 2. 자리만 잡아 둔 한 줄
  await serve(page, { terms: '준비 중', privacy: '\n\n  \n' });
  await page.goto('/legal/?doc=terms');
  await expect(page.locator('#empty')).toBeVisible();
  await page.unrouteAll();
  // 3. 서버 오류 · 끊김
  await page.route(/\/legal\/terms\.txt/, (route) => route.fulfill({ status: 500, body: 'x'.repeat(200) }));
  await page.route(/\/legal\/privacy\.txt/, (route) => route.abort());
  await page.goto('/legal/?doc=privacy');
  await expect(page.locator('#empty')).toBeVisible();
  await expect(page.locator('#title')).toHaveText('개인정보 처리방침');
});

// ---------- 로비 · 로그인 화면의 링크 (index.html 의 [data-legal-links] ← shared/legal.js mountLegalLinks) ----------
/** 로그인하지 않은 로비 = 로그인 화면. 운영 서버에는 닿지 않게 막는다 */
async function openLogin(page: Page) {
  await page.route(/supabase\.co/, (r) => r.abort('internetdisconnected'));
  await page.routeWebSocket(/supabase\.co/, (ws) => ws.close());
  await page.goto('/index.html');
  await expect(page.locator('#login-form')).toBeVisible({ timeout: 20_000 });
}

test('로그인 · 가입 화면: 본문이 비어 있으면 약관 링크가 어디에도 없다', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  // 두 파일을 받아 본 뒤에도 숨은 채인지 본다 (받기 전에는 어차피 숨어 있다)
  const got = Promise.all(['terms', 'privacy'].map((id) => page.waitForResponse(new RegExp(`/legal/${id}\\.txt`))));
  await openLogin(page);
  await got;
  await page.waitForTimeout(300);
  expect(await page.locator('[data-legal-links]').count(), '링크 자리: 로그인 · 가입 · 로비 바닥').toBe(3);
  expect(await page.locator('[data-legal-links] a').count(), '링크는 하나도 없다').toBe(0);
  await expect(page.locator('#login-view [data-legal-links]')).toBeHidden();
  await page.locator('#to-signup').click();
  await expect(page.locator('#signup-form')).toBeVisible();
  await expect(page.locator('#signup-view [data-legal-links]')).toBeHidden();
  // 가입 화면에 동의 문구 · 체크 칸은 없다 (본문이 없는 것에 동의를 받지 않는다)
  expect(await page.locator('#signup-form input[type="checkbox"]').count()).toBe(0);
  await expect(page.locator('#signup-form')).not.toContainText(/동의|약관|개인정보/);
  expect(errors).toEqual([]);
});

test('로그인 · 가입 화면: 본문이 있는 문서만 링크가 달리고, 누르면 그 문서가 열린다 (360px)', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await serve(page, { terms: TERMS, privacy: null });
  await openLogin(page);
  const links = page.locator('#login-view [data-legal-links]');
  await expect(links).toBeVisible();
  await expect(links.locator('a')).toHaveText(['이용약관']); // 개인정보 처리방침은 본문이 없어 달리지 않는다
  await expect(links.locator('a')).toHaveAttribute('href', /\/legal\/\?doc=terms$/);
  expect((await links.locator('a').boundingBox())!.height, '누르는 자리 40px 이상').toBeGreaterThanOrEqual(39.5);
  await noSideScroll(page);
  await page.locator('#to-signup').click();
  await expect(page.locator('#signup-view [data-legal-links] a')).toHaveText(['이용약관']);
  await expect(page.locator('#signup-form')).not.toContainText('동의'); // 링크만 있고 동의 문구는 넣지 않았다
  await page.locator('#signup-view [data-legal-links] a').click();
  await expect(page).toHaveURL(/\/legal\/\?doc=terms$/);
  await expect(page.locator('#doc')).toContainText('이 글은 화면 확인용 보기예요.');
  expect(errors).toEqual([]);
});
