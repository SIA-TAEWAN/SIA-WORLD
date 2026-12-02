import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, type Page } from '@playwright/test';

/**
 * 시아대전 1:1 대전 전투 동기화 (길어서 기본은 건너뛴다: WAR_PVP_BATTLE=1 npx playwright test -g 대전):
 * 두 탭이 AI 로 지도를 진행해 전투까지 가서, 둘 다 '직접 싸우기' → 방장 기기가 계산하고 손님 기기는 받은 틱으로 같은 시뮬을 돌린다.
 * 전투가 끝나면 두 화면의 판 기록 · 지도 상태가 같아야 한다.
 */
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SITE = process.env.SITE_DIR ? path.resolve(process.env.SITE_DIR) : path.join(REPO, '_site');
const built = fs.existsSync(path.join(SITE, 'games', 'war', 'index.html'));

type W = { __war: { duel(): { botStep(): boolean; viewKind: string | null; sync: { duel: { acts: unknown[]; s: unknown; over: boolean } } } | null } };
const ev = <T>(p: Page, f: (w: W) => T) => p.evaluate(`(${f.toString()})(window)`) as Promise<T>;

test('대전 1:1 전투 — 방장 계산 · 손님은 받은 틱으로 같은 결과', async ({ browser }, info) => {
  test.skip(!built || !process.env.WAR_PVP_BATTLE, 'WAR_PVP_BATTLE=1 일 때만 (오래 걸림)');
  test.setTimeout(300_000);
  const ctx = await browser.newContext({ viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true });
  const a = await ctx.newPage();
  const b = await ctx.newPage();
  const errs: string[] = [];
  for (const p of [a, b]) {
    p.on('pageerror', (e) => errs.push(String(e?.stack ?? e)));
    await p.route(/supabase\.co/, (r) => r.abort('internetdisconnected'));
  }
  await a.goto('/games/war/index.html?local=1&reset=1');
  await b.goto('/games/war/index.html?local=1');
  await a.click('#pvpBtn');
  await a.click('#makeRoom');
  await a.click('#rSides button[data-s="1"]');
  await a.click('#rReady');
  await b.click('#pvpBtn');
  await b.locator('.roomrow').first().click({ timeout: 15_000 });
  await b.click('#rSides button[data-s="0"]');
  await b.click('#rReady');
  await expect(a.locator('#map')).toBeVisible({ timeout: 15_000 });
  await expect(b.locator('#map')).toBeVisible({ timeout: 15_000 });

  // 전투 화면이 열릴 때까지 두 탭이 AI 로 둔다
  let battle = false;
  for (let i = 0; i < 400 && !battle; i++) {
    await ev(a, (w) => w.__war.duel()?.botStep());
    await ev(b, (w) => w.__war.duel()?.botStep());
    await a.waitForTimeout(60);
    battle = (await ev(a, (w) => w.__war.duel()?.viewKind)) === 'battle' && (await ev(b, (w) => w.__war.duel()?.viewKind)) === 'battle';
  }
  expect(battle, '전투까지 가지 못함').toBe(true);
  const before = await ev(a, (w) => w.__war.duel()!.sync.duel.acts.length);
  // 두 사람 모두 돌진 · 전진 (버튼을 누르고 있기)
  for (const p of [a, b]) {
    await p.keyboard.down('ArrowRight');
  }
  await a.waitForTimeout(6000);
  await a.screenshot({ path: info.outputPath('host.png') });
  await b.screenshot({ path: info.outputPath('guest.png') });
  await expect.poll(() => ev(a, (w) => w.__war.duel()!.sync.duel.acts.length), { timeout: 200_000, intervals: [1000] }).toBeGreaterThan(before);
  await expect.poll(() => ev(b, (w) => w.__war.duel()!.sync.duel.acts.length), { timeout: 20_000 }).toBeGreaterThan(before);
  for (const p of [a, b]) await p.keyboard.up('ArrowRight');
  const sa = await ev(a, (w) => JSON.stringify(w.__war.duel()!.sync.duel.acts));
  const sb = await ev(b, (w) => JSON.stringify(w.__war.duel()!.sync.duel.acts));
  expect(sb).toBe(sa);
  expect(sa).toContain('"b",1');
  await expect(a.locator('#map')).toBeVisible({ timeout: 10_000 });
  await expect(b.locator('#map')).toBeVisible({ timeout: 10_000 });
  await a.screenshot({ path: info.outputPath('map.png') });
  expect(errs).toEqual([]);
  await ctx.close();
});
