import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, type Page } from '@playwright/test';

/**
 * 시아대전 1:1 대전 전투 동기화 (길어서 기본은 건너뛴다: WAR_PVP_BATTLE=1 npx playwright test -g 대전):
 * 두 탭이 AI 로 지도를 진행해 전투까지 가면 전투 화면이 저절로 열린다 (🤖 자동 꺼짐 = 직접 조종). B 는 T 로 자동을 켜고 A 는 직접 조종 그대로.
 * 방장 기기가 계산하고 손님 기기는 받은 틱으로 같은 시뮬을 돌린다. 전투 중에 B 가 새로고침해도 다시 들어와 같은 전투를 따라간다.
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
  // 둘 다 직접 조종으로 시작, B 는 T 로 자동을 켠다 (자동 = 사격 · 장전 90% 안내)
  await expect(a.locator('#battle')).not.toHaveClass(/(^| )auto( |$)/);
  await expect(b.locator('#battle')).not.toHaveClass(/(^| )auto( |$)/);
  await b.keyboard.press('t');
  await expect(b.locator('#battle')).toHaveClass(/(^| )auto( |$)/);
  await expect(b.locator('.autonote')).toContainText('90%');
  await a.waitForTimeout(2500);
  await b.screenshot({ path: info.outputPath('auto-on.png') });
  // A 는 키로 직접 조종
  await a.keyboard.down('ArrowRight');
  await expect(a.locator('#bAuto')).toContainText('꺼짐');
  await a.waitForTimeout(1500);
  await a.screenshot({ path: info.outputPath('host-manual.png') });
  // B 새로고침 → 대전으로 돌아와 같은 전투를 이어서 본다
  await b.reload();
  await expect(b.locator('#battle')).toBeVisible({ timeout: 30_000 });
  await b.keyboard.press('t'); // 돌아온 화면도 직접 조종으로 열린다 → 다시 자동
  await b.waitForTimeout(2500);
  await b.screenshot({ path: info.outputPath('guest-rejoined.png') });
  await expect.poll(() => ev(a, (w) => w.__war.duel()!.sync.duel.acts.length), { timeout: 200_000, intervals: [1000] }).toBeGreaterThan(before);
  await expect.poll(() => ev(b, (w) => w.__war.duel()!.sync.duel.acts.length), { timeout: 20_000 }).toBeGreaterThan(before);
  await a.keyboard.up('ArrowRight');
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
