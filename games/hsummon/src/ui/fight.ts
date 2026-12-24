/** 전투 진행 (HTML 쪽): 차례 · 행동 버튼 · 대상 고르기 · 자동 · 배속 · 결과. 그림은 battle/scene.ts */
import { CHAR, DG, K, REGIONS, RULE_NOTE, hasUlt, isBossStage, stageName, stageRegion, STAGES } from '../../../../supabase/functions/_shared/hsummon/data.ts';
import { Battle, needsTarget, type BU } from '../../../../supabase/functions/_shared/hsummon/battle.ts';
import { fightOf, stageOpen, teamSpecs, type Reward } from '../../../../supabase/functions/_shared/hsummon/rules.ts';
import type { BattleView } from '../battle/scene';
import { bgOf, faceOf, fightPics, picUrls, type FightPics } from '../battle/looks';
import { $, calm, G, call, closePop, confirmPop, esc, pop, rewardTiles, showToast, flash } from './core';
import { SETTINGS } from '../settings';
import { ambient, bigText, confetti, shakeApp } from './fx';
import { STORY } from './story';
import { sfxPace, starSfx } from '../sfx';

let view: BattleView | null = null;
let tapTarget: ((i: number) => void) | null = null;
let auto = localStorage.getItem('sia:hsummon:auto') === '1';
let speed = Math.min(3, Math.max(1, Number(localStorage.getItem('sia:hsummon:speed')) || 1));
let playing = false;
let abort: (() => void) | null = null;
export const inBattle = (): boolean => playing;

/**
 * 전투 화면 (Phaser 가 든 큰 묶음) 은 처음 화면에 싣지 않고 따로 받는다: 첫 화면이 뜬 뒤 한가할 때, 늦어도 준비 창을 열 때.
 * 못 받았으면 (연결 끊김) 다음에 다시 받는다.
 */
let sceneMod: Promise<typeof import('../battle/scene')> | null = null;
function loadScene(): Promise<typeof import('../battle/scene')> {
  sceneMod ??= import('../battle/scene');
  sceneMod.catch(() => { sceneMod = null; });
  return sceneMod;
}
const saver = (): boolean => !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
const warmed = new Set<string>();
/** 브라우저가 그림을 미리 받아 두게 한다 (한 번에 하나씩 — 화면이 쓰는 연결을 막지 않게). 전투 화면이 같은 주소를 다시 청하면 캐시에서 온다 */
function warmPics(urls: string[]): void {
  const list = urls.filter((u) => u && !warmed.has(u));
  for (const u of list) warmed.add(u);
  const next = (): void => {
    const u = list.shift();
    if (!u) return;
    const im = new Image();
    im.onload = im.onerror = next;
    im.src = u;
  };
  next(); next();
}
const picsOf = (kind: 'stage' | 'tower' | 'dg', id: number, my: Parameters<typeof fightPics>[0], waves: Parameters<typeof fightPics>[0][]): FightPics => fightPics([...my, ...waves.flat()], bgOf(kind, id));
/** 준비 창을 열었을 때: 전투 묶음과 그 전투의 그림을 미리 받는다 (데이터 절약 모드면 묶음만) */
export function warmFight(kind: 'stage' | 'tower' | 'dg', id: number, my: Parameters<typeof fightPics>[0], waves: Parameters<typeof fightPics>[0][]): void {
  void loadScene().catch(() => undefined);
  if (!saver()) warmPics(picUrls(picsOf(kind, id, my, waves)));
}
/** 첫 화면이 뜬 뒤 한가할 때 한 번: 전투 묶음을, 이어서 지금 팀의 그림을 받아 둔다 (첫 전투가 멈추지 않게) */
export function warmBattle(): void {
  const go = (): void => { if (!document.hidden) void loadScene().then(() => { if (!saver()) warmPics(picUrls(fightPics(teamSpecs(G.s), { far: '' }))); }).catch(() => undefined); };
  const idle = (window as Window & { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  window.setTimeout(() => (idle ? idle(go, { timeout: 4000 }) : go()), 1200);
}

/** 스토리 장면 하나 (아직 안 본 것만). 끝나면 봤다고 적는다 */
export function playStory(i: number, force = false): Promise<void> {
  const lines = STORY[i];
  if (!lines || (!force && G.s.story.includes(i))) return Promise.resolve();
  const region = REGIONS[Math.floor(i / 3)];
  return new Promise((ok) => {
    let k = 0;
    const draw = (): void => {
      const l = lines[k];
      const who = l.who === 'me' ? G.s.starter || 'k_fire' : l.who === 'boss' ? region.boss : '';
      const p = pop(`<div class="story ${l.who}">${who ? `<img alt="" src="${faceOf(who)}" /><b>${CHAR[who].name}</b>` : `<b class="narr">${region.name}</b>`}<p>${esc(l.text)}</p></div>
        <div class="two wide1"><button class="btn gold big" id="next" type="button">${k + 1 < lines.length ? '다음' : '확인'}</button><button class="btn big quiet" id="skip" type="button">건너뛰기</button></div><div class="sdots">${lines.map((_, j) => `<i class="${j <= k ? 'on' : ''}"></i>`).join('')}</div>`, { lock: true, scene: bgOf('stage', Math.floor(i / 3) * 10) });
      $('#next', p).onclick = () => { if (++k < lines.length) draw(); else end(); };
      $('#skip', p).onclick = end;
    };
    const end = (): void => { closePop(); if (!G.s.story.includes(i)) void call('story', [i], true); ok(); };
    draw();
  });
}

function cutin(u: BU, name: string): Promise<void> {
  const el = $('#cutin');
  if (calm() || !SETTINGS.cutin || speed >= 3) return Promise.resolve();
  el.innerHTML = `<div class="band ${u.side ? 'foe' : ''}"><img alt="" src="${faceOf(u.c, Math.min(u.st, 4))}" /><b>${esc(name)}</b></div>`;
  el.classList.remove('hidden');
  G.d.sfx(u.side ? 'ult_boss' : 'ult_cutin');
  return new Promise((ok) => window.setTimeout(() => { el.classList.add('hidden'); ok(); }, 620 / speed));
}

function hud(b: Battle, title: string): void {
  $('#bName').textContent = title;
  $('#bRound').textContent = Math.min(b.round, b.roundLimit) + '/' + b.roundLimit + '턴';
  $('#bWave').innerHTML = Array.from({ length: b.waveCount }, (_, i) => `<i class="${i < b.wave ? 'done' : i === b.wave ? 'on' : ''}"></i>`).join('');
  $('#bWave').setAttribute('aria-label', `웨이브 ${b.wave + 1}/${b.waveCount}`);
  const next = b.units.filter((u) => !u.dead).map((u) => ({ u, t: Math.max(0, K.ready - u.av) / Math.max(1, b.speed(u)) })).sort((a, z) => a.t - z.t).slice(0, 7);
  $('#order').innerHTML = (b.cur ? [{ u: b.cur }, ...next.filter((x) => x.u !== b.cur)] : next).slice(0, 7)
    .map((x, i) => `<span class="${x.u.side ? 'foe' : 'me'}${i === 0 && b.cur ? ' now' : ''}"><img alt="" src="${faceOf(x.u.c, Math.min(x.u.st, 4))}" /></span>`).join('');
  $('#allies').innerHTML = b.units.filter((u) => u.side === 0).map((u) => `<div class="ally${u.dead ? ' dead' : ''}${b.cur === u ? ' now' : ''}"><img alt="" src="${faceOf(u.c, Math.min(u.st, 4))}" />
    <div><div class="pbar hp"><i style="width:${Math.max(0, (u.hp * 100) / u.max)}%"></i></div><div class="pbar gold"><i style="width:${hasUlt(u.def, u.st) ? u.gauge : 0}%"></i></div></div></div>`).join('');
}

function buttons(b: Battle, u: BU | null): void {
  const basic = $<HTMLButtonElement>('#actBasic'), sk = $<HTMLButtonElement>('#actSkill'), ult = $<HTMLButtonElement>('#actUlt');
  const on = !!u && !auto;
  basic.disabled = !on;
  sk.disabled = !on || !b.canSkill(u!);
  ult.disabled = !on || !b.canUlt(u!);
  // 그림은 그대로 두고 이름과 남은 턴만 바꾼다 (스킬을 쉬는 동안은 그림 위에 남은 턴 수)
  $('span', sk).textContent = u ? u.def.sk.n : '스킬';
  $('span', ult).textContent = u && hasUlt(u.def, u.st) ? u.def.ult.n : '필살기';
  sk.querySelector('.cd')?.remove();
  if (u && u.cd > 0) sk.insertAdjacentHTML('beforeend', `<i class="cd" aria-label="${u.cd}턴 뒤">${u.cd}</i>`);
  ult.querySelector('.cd')?.remove();
  if (u && hasUlt(u.def, u.st) && u.gauge < 100) ult.insertAdjacentHTML('beforeend', `<i class="cd g" aria-label="게이지 ${Math.floor(u.gauge)}%">${Math.floor(u.gauge)}%</i>`);
  ult.classList.toggle('ready', !!u && on && b.canUlt(u));
  $('#bNote').textContent = '';
}

/** 내 차례: 행동과 대상을 받는다 */
function ask(b: Battle, u: BU): Promise<[number, number]> {
  return new Promise((ok, fail) => {
    buttons(b, u);
    const done = (a: number, t: number): void => { clean(); ok([a, t]); };
    const clean = (): void => { tapTarget = null; view?.mark(null); for (const id of ['#actBasic', '#actSkill', '#actUlt']) $(id).onclick = null; abort = null; autoHook = null; };
    const choose = (a: number): void => {
      const sk = b.skillOf(u, a);
      if (!needsTarget(sk)) return done(a, -1);
      const list = b.choices(u, sk);
      if (list.length === 1) return done(a, list[0].i);
      view?.mark(list.map((x) => x.i));
      $('#bNote').textContent = sk.n + ': ' + sk.d + ' — 대상을 눌러요';
      tapTarget = (i) => { if (list.some((x) => x.i === i)) done(a, i); };
    };
    $('#actBasic').onclick = () => choose(0);
    $('#actSkill').onclick = () => choose(1);
    $('#actUlt').onclick = () => choose(2);
    abort = () => { clean(); fail(new Error('quit')); };
    autoHook = () => { const [a, t] = b.ai(u); done(a, t); };
    // 기본 공격은 바로 고를 수 있게 대상을 미리 보여 준다
    choose0(b, u, done);
  });
}
function choose0(b: Battle, u: BU, done: (a: number, t: number) => void): void {
  const sk = b.skillOf(u, 0);
  const list = b.choices(u, sk);
  view?.mark(list.map((x) => x.i));
  tapTarget = (i) => { if (list.some((x) => x.i === i)) done(0, i); };
}
let autoHook: (() => void) | null = null;

function setAuto(on: boolean): void {
  auto = on;
  localStorage.setItem('sia:hsummon:auto', on ? '1' : '0');
  $('#autoBtn').classList.toggle('on', on);
  $('#autoBtn').setAttribute('aria-pressed', String(on));
  if (on) autoHook?.();
}
function setSpeed(n: number): void {
  speed = n;
  localStorage.setItem('sia:hsummon:speed', String(n));
  $('span', $('#speedBtn')).textContent = '×' + n;
  $('#speedBtn').classList.toggle('on', n > 1);
  view?.setSpeed(n);
  if (playing) sfxPace(n);
}
export function bindBattle(): void {
  $('#autoBtn').onclick = () => { G.d.sfx('ui_toggle'); setAuto(!auto); };
  $('#speedBtn').onclick = () => { G.d.sfx('ui_toggle'); setSpeed((speed % 3) + 1); };
  $('#bSound').onclick = () => G.d.openSound();
  $('#quitBtn').onclick = async () => {
    if (!playing) return;
    if (await confirmPop('전투에서 나갈까요?', '<p>보상 없이 나가요.<br/>횟수는 줄지 않아요.</p>', '나가기')) abort ? abort() : (quitAsked = true);
  };
  setAuto(auto); setSpeed(speed);
}
let quitAsked = false;

export interface FightEnd { win: boolean; kind: 'stage' | 'tower' | 'dg'; id: number; tier: number }
/** 전투 하나: 시작 → 진행 → 결과 창. 끝나면 무엇을 했는지 돌려준다 (못 했으면 null) */
export async function fight(kind: 'stage' | 'tower' | 'dg', id: number, tier = 0, resume = false): Promise<FightEnd | null> {
  if (playing) return null;
  const region = kind === 'stage' ? stageRegion(id) : 0;
  if (kind === 'stage' && !resume) {
    if (id % 10 === 0) await playStory((region - 1) * 3);
    if (isBossStage(id)) await playStory((region - 1) * 3 + 1);
  }
  if (!resume && !(await call('start', [kind, id, tier]))) return null;
  const run = G.s.run;
  if (!run) return null;
  const bestBefore = G.s.tower.best;
  const f = fightOf(run);
  const b = new Battle(run.my, f.waves, run.seed, { rule: f.rule });
  const title = kind === 'stage' ? stageName(id) + ' ' + REGIONS[region - 1].name : kind === 'tower' ? '끝없는 탑 ' + id + '층' : DG[id].name + ' ' + tier + '단계';
  playing = true; quitAsked = false;
  closePop();
  $('#battle').classList.remove('hidden');
  G.d.bgm(f.boss ? 'boss' : 'main');
  sfxPace(speed);
  $('#bName').textContent = title;
  // 전투 화면 · 그림을 불러오는 동안: 그 전투의 배경을 먼저 깔고, 버튼은 눌리지 않게 · 차례와 아군 줄은 바로 보이게
  $('#stage').style.backgroundImage = `url("${bgOf(kind, id).far}")`;
  $('#stage').classList.add('loading');
  buttons(b, null); hud(b, title);
  const leave = (): void => { playing = false; $('#stage').classList.remove('loading'); $('#battle').classList.add('hidden'); G.d.bgm('main'); G.redraw(); };
  if (!view) {
    const mod = await loadScene().catch(() => null);
    // 전투 화면을 못 받았다 (연결 끊김): 판은 그대로 두고 나간다 — 다시 들어오면 '하던 전투'로 이어진다
    if (!mod) { sfxPace(1); leave(); showToast('전투 화면을 불러오지 못했어요. 연결을 확인하고 다시 해 주세요', 3000); G.d.sfx('ui_deny'); return null; }
    view = mod.createBattleView($('#stage'), { sfx: G.d.sfx, tap: (i) => tapTarget?.(i), cutin });
  }
  view.setSpeed(speed);
  await view.begin(b, bgOf(kind, id), picsOf(kind, id, run.my, f.waves));
  $('#stage').classList.remove('loading');
  performance.mark?.('hs:battle-ready');
  ambient($('#stage'), kind === 'stage' ? region : kind === 'tower' ? 7 : 0);
  if (f.rule) showToast(RULE_NOTE[f.rule], 2600);
  const inputs: [number, number][] = [];
  let quit = false;
  const flush = async (): Promise<void> => { const evs = b.ev.splice(0); hud(b, title); await view!.play(evs); hud(b, title); };
  try {
    for (;;) {
      const u = b.turn();
      await flush();
      if (!u) break;
      if (quitAsked) throw new Error('quit');
      let a: number, t: number;
      if (u.side === 1) [a, t] = b.ai(u);
      else {
        view.focus(u.i);
        [a, t] = auto ? b.ai(u) : await ask(b, u);
        inputs.push([a, t]);
      }
      buttons(b, null);
      b.act(a, t);
      await flush();
    }
  } catch { quit = true; }
  buttons(b, null);
  view.stop();
  sfxPace(1);
  if (quit) { await call('quit', [], true); leave(); return null; }
  // 결과를 보낸다 (연결이 끊기면 다시 보낼 수 있게)
  let rep = await call('finish', [inputs], true);
  while (!rep) {
    if (!(await confirmPop('결과를 보내지 못했어요', '<p>연결을 확인하고 다시 보내 주세요.</p>', '다시 보내기'))) { leave(); return null; }
    rep = await call('finish', [inputs], true);
  }
  const out = rep.out as { win?: boolean; bad?: boolean; stars?: number; first?: boolean; floor?: number; reward?: Reward; rounds?: number; x2?: boolean };
  const win = !!out.win && !out.bad;
  G.d.sfx(win ? 'victory' : out.bad ? 'ui_deny' : 'defeat');
  // 승리: 빛과 색종이 (첫 클리어 · 별 3개 · 탑 최고 층이면 더 많이). 패배: 제목이 쿵 떨어진다 (style.css .bigt.lose)
  const record = win && kind === 'tower' && G.s.tower.best > bestBefore;
  if (win) { flash('gold'); confetti(record || out.first || out.stars === 3 ? 'jackpot' : 'big'); if (record) { bigText('최고 ' + G.s.tower.best + '층!', 'gold high'); window.setTimeout(() => G.d.sfx('record'), 700); } }
  else if (!out.bad) shakeApp(3);
  const nextId = kind === 'stage' && id + 1 < STAGES && stageOpen(G.s, id + 1) ? id + 1 : -1;
  const act = await new Promise<string>((ok) => {
    const tips = '<p><small>레벨을 올리거나, 적 속성에 강한 캐릭터로 바꿔 보세요.</small></p>';
    const crit = ['클리어', '모두 생존', K.fastRounds + '턴 안에'];
    const p = pop(`<div class="bigt ${win ? 'win' : 'lose'}">${out.bad ? '기록 오류' : win ? '승리!' : '패배'}</div>
      ${win && out.stars ? `<div class="bigstars">${[1, 2, 3].map((i) => `<i class="${i <= out.stars! ? 'on' : ''}" style="animation-delay:${i * 0.18}s">★</i>`).join('')}</div>${out.stars < 3 ? `<div class="crit">${crit.map((c, i) => `<span class="${i < out.stars! ? 'ok' : ''}">${c}</span>`).join('')}</div>` : ''}` : ''}
      ${win && out.floor ? `<p class="bignum"><b>${out.floor}</b><small>층 돌파!</small></p>` : ''}${win && out.reward ? `<div class="rewbox">${out.x2 ? '<span class="rib x2">주말 2배</span>' : ''}${rewardTiles(out.reward)}</div>` : ''}${win ? '' : out.bad ? '<p><small>전투 기록이 맞지 않아 이번 판은 기록되지 않았어요.</small></p>' : tips}
      <div class="two">${win && nextId >= 0 ? '<button class="btn gold big" id="next" type="button">다음 스테이지</button>' : win && kind === 'tower' ? '<button class="btn gold big" id="next" type="button">다음 층</button>' : win ? '' : '<button class="btn gold big" id="again" type="button">다시 도전</button>'}
      <button class="btn big${win && nextId < 0 && kind !== 'tower' ? ' gold' : ' quiet'}" id="ok" type="button">확인</button></div>`, { lock: true, tint: win ? 'gold' : 'red' });
    if (win && out.stars) starSfx(out.stars, () => p.isConnected);
    for (const k of ['next', 'ok', 'again']) { const el = p.querySelector<HTMLElement>('#' + k); if (el) el.onclick = () => { closePop(); ok(k); }; }
  });
  leave();
  if (win && kind === 'stage' && isBossStage(id) && out.first) {
    await playStory((region - 1) * 3 + 2);
    // 새 지역이 열렸다: 이름이 크게 지나간다
    if (region < REGIONS.length) { bigText((region + 1) + '. ' + REGIONS[region].name, 'gold', '새 지역이 열렸어요'); confetti('big'); G.d.sfx('region_open'); }
  }
  if (act === 'next') return fight(kind, kind === 'tower' ? id + 1 : nextId, tier);
  if (act === 'again') return fight(kind, id, tier);
  return { win, kind, id, tier };
}
