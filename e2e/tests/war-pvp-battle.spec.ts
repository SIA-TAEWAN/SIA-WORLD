import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, type Page } from '@playwright/test';
import { cut, cuttable, hide, skew } from './cut';

/**
 * 시아대전 1:1 대전 전투 동기화 (길어서 기본은 건너뛴다: WAR_PVP_BATTLE=1 npx playwright test -g 대전):
 * 두 탭이 AI 로 지도를 진행해 전투까지 가면 전투 화면이 저절로 열린다 (🤖 자동 꺼짐 = 직접 조종). B 는 T 로 자동을 켜고 A 는 직접 조종 그대로.
 * 방장 기기가 계산하고 손님 기기는 받은 틱으로 같은 시뮬을 돌린다. 전투 중에 B 가 새로고침해도 다시 들어와 같은 전투를 따라간다.
 * 그 전에 방장의 연결이 끊긴 사이 손님도 화면을 가렸다 돌아온다: 방장이 돌아와도 전투는 되감기지 않고 남아 있던 쪽의 전투로 맞춰진다.
 * 전투가 끝나면 두 화면의 판 기록 · 지도 상태가 같아야 한다.
 */
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SITE = process.env.SITE_DIR ? path.resolve(process.env.SITE_DIR) : path.join(REPO, '_site');
const built = fs.existsSync(path.join(SITE, 'games', 'war', 'index.html'));

type W = { __war: { duel(): { botStep(): boolean; viewKind: string | null; view: { play: { ticks: number } } | null; sync: { host: boolean; duel: { acts: unknown[]; s: unknown; over: boolean } } } | null } };
const ev = <T>(p: Page, f: (w: W) => T) => p.evaluate(`(${f.toString()})(window)`) as Promise<T>;
const isHost = (p: Page) => ev(p, (w) => w.__war.duel()!.sync.host);
/** 이 화면이 전투를 어디까지 보여 주었나 */
const ticks = (p: Page) => ev(p, (w) => w.__war.duel()!.view?.play.ticks ?? -1);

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
    await cuttable(p);
  }
  // B 의 시계가 앞선다: 자리를 비웠다 돌아온 A 가 '먼저 들어온 사람'으로 보인다 (들어온 때를 기기 시각으로 적는다)
  await skew(b, 90_000);
  // 씨앗을 정해 둔다: 두 AI 가 요새 · 열차 장면(누르는 창이 뜬다) 없이 곧 전투로 가는 판이다
  await a.goto('/games/war/index.html?local=1&reset=1&seed=5');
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
  // 방장이 끊긴다 → 손님이 전투를 넘겨받는다. 그 손님도 화면을 가렸다 돌아와 (방에 들어온 순서로는 뒤가 된다) 전투를 이어 간다
  expect([await isHost(a), await isHost(b)]).toEqual([true, false]);
  const [h, g] = [a, b];
  await cut(h, 'both');
  await expect.poll(() => isHost(g), { timeout: 10_000 }).toBe(true);
  await hide(g, true);
  await expect.poll(() => isHost(g), { timeout: 5_000 }).toBe(false);
  await hide(g, false);
  await expect.poll(() => isHost(g), { timeout: 10_000 }).toBe(true);
  const from = await ticks(g);
  await g.waitForTimeout(2000);
  const far = await ticks(g);
  expect(far, '남은 쪽의 전투가 나아가지 않음').toBeGreaterThan(from);
  expect(far, '끊긴 방장이 혼자 나아감').toBeGreaterThan(await ticks(h));
  // 끊겼던 방장이 돌아온다: 남은 쪽의 전투를 따라잡고, 남은 쪽의 전투는 되감기지 않는다
  await cut(h, null);
  const seen: number[] = [];
  for (let i = 0; i < 20; i++) { seen.push(await ticks(g)); await g.waitForTimeout(100); }
  expect(Math.min(...seen), `전투가 되감겼다 ${seen}`).toBeGreaterThanOrEqual(far);
  await expect.poll(() => ticks(h), { timeout: 10_000 }).toBeGreaterThanOrEqual(far);
  expect([await isHost(h), await isHost(g)]).toEqual([false, true]);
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
