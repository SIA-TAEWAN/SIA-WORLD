/** 전투 진행 (HTML 쪽): 차례 · 행동 버튼 · 대상 고르기 · 자동 · 배속 · 결과. 그림은 battle/scene.ts */
import { CHAR, DG, ELEMS, K, REGIONS, weekOf, wardBreakers, tierLevel, towerLevel, dgLevel, ROLE, RULE_NOTE, ST_INFO, hasUlt, isBossStage, pasNote, stageName, stageRegion, STAGES } from '../../../../supabase/functions/_shared/hsummon/data.ts';
import { loseTips, type LoseGo } from '../lose';
import { Battle, needsTarget, statusOf, type BU } from '../../../../supabase/functions/_shared/hsummon/battle.ts';
import { DC_INFO, DC_KINDS, WB, wbBoss, wbOf } from '../../../../supabase/functions/_shared/hsummon/daily.ts';
import { BOND_TEXT } from '../../../../supabase/functions/_shared/hsummon/bonds-text.ts';
import type { ArReplay } from '../../../../supabase/functions/_shared/hsummon/arena.ts';
import { fightOf, gearOpen, tierOpen, type Reward, type XpGain } from '../../../../supabase/functions/_shared/hsummon/rules.ts';
import type { BattleView } from '../battle/scene';
import { UI, bgOf, faceOf } from '../battle/looks';
import { elDot, num, $, calm, G, NAV, call, closePop, confirmPop, esc, ic, icon, pop, rewardTiles, showToast, synChips, flash, title as popTitle } from './core';
import { SETTINGS } from '../settings';
import { TUT } from '../tut';
import { FEAT, OPEN_AT, TOOL_NAME, autoOpen, markFeats, newFeats, newlyOpen, speedOpen, type Tool } from '../unlock';
import { growNudge } from '../grow';
import { starCrit } from '../stars';
import { ambient, bigText, confetti, shakeApp } from './fx';
import { STORY } from './story';
import { sfxPace, starSfx, warmSkills } from '../sfx';
import { showCutin } from './cutin';

let view: BattleView | null = null;
/** 전투 그림 (Phaser) 은 처음 화면에 넣지 않고 따로 받는다: 메뉴가 먼저 뜬다. warmBattle 이 한가할 때 미리 받아 둔다 */
const loadScene = (): Promise<typeof import('../battle/scene')> => import('../battle/scene');
export function warmBattle(): void {
  const go = (): void => { void loadScene().catch(() => undefined); };
  const idle = (window as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  if (idle) idle(go, { timeout: 4000 }); else window.setTimeout(go, 1500);
}
let tapTarget: ((i: number) => void) | null = null;
let auto = localStorage.getItem('sia:hsummon:auto') === '1';
let speed = Math.min(3, Math.max(1, Number(localStorage.getItem('sia:hsummon:speed')) || 1));
/**
 * 배속 · 자동은 처음부터 쓰지 못한다: 배속은 1-3, 자동은 1-5 를 깬 뒤에 열린다 (src/unlock.ts — 처음 몇 판은 손으로 익히게).
 * auto · speed 는 저장해 둔 취향이고, 전투에는 autoNow() · speedNow() 를 쓴다 (잠겨 있으면 손 · 1배)
 */
const canAuto = (): boolean => !!G.s && autoOpen(G.s);
const canSpeed = (): boolean => !!G.s && speedOpen(G.s);
const autoNow = (): boolean => auto && canAuto();
const speedNow = (): number => (canSpeed() ? speed : 1);
/** 방금 열려서 아직 눌러 보지 않은 단추 (다음 전투에서 반짝인다) */
const fresh = new Set<Tool>();
let playing = false;
let abort: (() => void) | null = null;
export const inBattle = (): boolean => playing;
/** 전투 중이거나 막 시작하는 중 (서버 답 · 그림을 기다리는 사이 포함) */
export const fightBusy = (): boolean => playing || starting;

/** 대화 한 줄: cls = 꾸밈 (me · boss · n · sum · it — style.css 의 .story) · face 가 없으면 얼굴 없는 해설 */
export interface TalkLine { cls: string; face: string; name: string; text: string }
/** 대사에서 읽는 감정 표시 (말하는 인물의 머리 위에 잠깐): 놀람 · 물음 · 말줄임 */
const emoOf = (t: string): string => (/[!！]/.test(t) && /[?？]/.test(t) ? '!?' : /[?？]\s*$/.test(t) || /[?？]\)?$/.test(t) ? '?' : /[!！]/.test(t) ? '!' : /…/.test(t) ? '…' : '');
/**
 * 대화 장면 (스토리와 인연 이야기가 같이 쓴다): 배경 위에 인물이 크게 마주 서고 (말하는 쪽이 밝고 앞으로, 듣는 쪽은 어둡게), 아래 얇은 대화 상자에 글자가 한 자씩 찍힌다.
 * 화면을 누르면 — 찍히는 중이면 그 줄을 다 보여 주고, 다 찍혔으면 다음 줄. 건너뛰기 (#skip) 는 오른쪽 위. 끝까지 보거나 건너뛰면 끝난다.
 * 자리: 나 (me) · 소환사 (sum) 는 왼쪽, 그 밖의 인물은 오른쪽 (왼쪽이 비어 있으면 손님은 왼쪽). 인물이 하나뿐인 장면은 가운데에 크게.
 * 해설 (얼굴 없는 줄) 은 인물을 모두 어둡게 하고 가운데에 장소 이름을 띄운다. 움직임 줄이기면 글자는 바로, 들어오기 · 흔들림 · 번쩍임은 없다.
 */
export function playLines(lines: TalkLine[], scene: { far: string; ground?: string }): Promise<void> {
  if (!lines.length) return Promise.resolve();
  return new Promise((ok) => {
    const soft = calm();
    // 줄마다 선 자리: l · r · (해설) ''. 장면에 나오는 인물이 하나면 가운데
    const faces = [...new Set(lines.filter((l) => l.face).map((l) => l.face))];
    const solo = faces.length === 1;
    const sideOf = new Map<string, 'l' | 'r'>();
    for (const l of lines) if (l.face && !sideOf.has(l.face)) sideOf.set(l.face, solo || l.cls === 'me' || l.cls === 'sum' ? 'l' : [...sideOf.values()].includes('r') && ![...sideOf.values()].includes('l') ? 'l' : 'r');
    const p = pop(`<div class="vn${solo ? ' solo' : ''}"><i class="vn-flash"></i><b class="vn-title"></b>
      <div class="vn-stage"><div class="vn-fig l"><i class="vn-emo"></i><img alt="" /></div><div class="vn-fig r"><i class="vn-emo"></i><img alt="" /></div></div>
      <button class="btn quiet vn-skip" id="skip" type="button">건너뛰기</button>
      <div class="vn-box story"><b class="vn-name"></b><p class="vn-text"><span></span><span class="rest"></span></p><button class="vn-next" id="next" type="button" aria-label="다음"></button>
      <div class="sdots">${lines.map(() => '<i></i>').join('')}</div></div></div>`, { lock: true, scene });
    const box = p.closest<HTMLElement>('.pop') ?? p;
    box.classList.add('vnpop');
    const vn = $('.vn', p), boxEl = $('.vn-box', p), nameEl = $('.vn-name', p), shown = $('.vn-text span', p), rest = $('.vn-text .rest', p), title = $('.vn-title', p);
    const fig = { l: $('.vn-fig.l', p), r: $('.vn-fig.r', p) };
    const on: { l: string; r: string } = { l: '', r: '' };
    const dots = [...p.querySelectorAll<HTMLElement>('.sdots i')];
    let k = -1, timer = 0, typing = false, over = false;
    const finishLine = (): void => { window.clearInterval(timer); typing = false; shown.textContent = lines[k].text; rest.textContent = ''; boxEl.classList.add('done'); };
    const show = (): void => {
      const l = lines[k];
      const side = l.face ? sideOf.get(l.face)! : '';
      boxEl.className = 'vn-box story ' + l.cls + (side ? ' at-' + side : '');
      nameEl.textContent = l.name;
      dots.forEach((d, j) => d.classList.toggle('on', j <= k));
      // 해설: 장소 이름이 가운데에 뜬다
      title.textContent = l.face ? '' : l.name;
      title.classList.toggle('on', !l.face);
      for (const s of ['l', 'r'] as const) {
        const f = fig[s], img = f.querySelector('img')!, mine = s === side;
        if (mine && on[s] !== l.face) {
          // 새 인물: 제 쪽에서 미끄러져 들어온다 (보스가 처음 나오면 화면이 번쩍)
          on[s] = l.face;
          img.src = l.face;
          f.classList.toggle('icon', l.cls === 'sum');
          f.classList.remove('in'); void f.offsetWidth; f.classList.add('in', 'has');
          if (l.cls === 'boss' && !soft) { vn.classList.remove('flash'); void vn.offsetWidth; vn.classList.add('flash'); }
        }
        f.classList.toggle('talk', mine);
        const emo = f.querySelector<HTMLElement>('.vn-emo')!;
        const e = mine ? emoOf(l.text) : '';
        emo.textContent = e;
        emo.classList.remove('pop');
        if (e) { void emo.offsetWidth; emo.classList.add('pop'); }
        if (mine && !soft) { f.classList.remove('hop'); void f.offsetWidth; f.classList.add('hop'); }
      }
      // 보스가 소리치면 화면이 흔들린다
      if (!soft && l.cls === 'boss' && /[!！]/.test(l.text)) { vn.classList.remove('shake'); void vn.offsetWidth; vn.classList.add('shake'); }
      window.clearInterval(timer);
      boxEl.classList.remove('done');
      if (soft) { finishLine(); return; }
      let n = 0;
      const chars = [...l.text];
      shown.textContent = ''; rest.textContent = l.text; typing = true;
      timer = window.setInterval(() => {
        if (!p.isConnected) { window.clearInterval(timer); return; }
        n++;
        shown.textContent = chars.slice(0, n).join(''); rest.textContent = chars.slice(n).join('');
        if (n >= chars.length) finishLine();
      }, 26);
    };
    const end = (): void => { if (over) return; over = true; window.clearInterval(timer); closePop(); ok(); };
    const step = (): void => { if (over) return; if (typing) return finishLine(); if (++k < lines.length) show(); else end(); };
    $('#skip', p).onclick = (e) => { e.stopPropagation(); end(); };
    vn.onclick = step;
    k = 0; show();
  });
}
/** 스토리 장면 하나 (아직 안 본 것만). 끝나면 봤다고 적는다 */
export function playStory(i: number, force = false): Promise<void> {
  const lines = STORY[i];
  if (!lines || (!force && G.s.story.includes(i))) return Promise.resolve();
  const region = REGIONS[Math.floor(i / 3)];
  const me = G.s.starter || 'k_fire';
  const talk = lines.map((l): TalkLine => { const who = l.who === 'me' ? me : l.who === 'boss' ? region.boss : ''; return { cls: l.who, face: who ? faceOf(who) : '', name: who ? CHAR[who].name : region.name, text: l.text }; });
  return playLines(talk, bgOf('stage', Math.floor(i / 3) * 10)).then(() => { if (!G.s.story.includes(i)) void call('story', [i], true); });
}

function cutin(u: BU, name: string): Promise<void> {
  const el = $('#cutin');
  if (calm() || !SETTINGS.cutin || speedNow() >= 3) return Promise.resolve();
  // 내 편이면 스킬 이름 아래에 그 캐릭터의 한마디 (인연의 필살기 대사). 떠 있는 시간은 그대로다
  showCutin(el, u, name, 680 / speedNow(), u.side ? '' : BOND_TEXT[u.c]?.ult ?? '');
  el.classList.remove('hidden');
  G.d.sfx(u.side ? 'ult_boss' : 'ult_cutin');
  return new Promise((ok) => window.setTimeout(() => { el.classList.add('hidden'); ok(); }, 680 / speedNow()));
}

function hud(b: Battle, title: string): void {
  $('#bName').textContent = title;
  $('#bRound').textContent = Math.min(b.round, b.roundLimit) + '/' + b.roundLimit + '턴';
  $('#bWave').innerHTML = Array.from({ length: b.waveCount }, (_, i) => `<i class="${i < b.wave ? 'done' : i === b.wave ? 'on' : ''}"></i>`).join('');
  $('#bWave').setAttribute('aria-label', `웨이브 ${b.wave + 1}/${b.waveCount}`);
  const next = b.units.filter((u) => !u.dead).map((u) => ({ u, t: Math.max(0, K.ready - u.av) / Math.max(1, b.speed(u)) })).sort((a, z) => a.t - z.t).slice(0, 7);
  // 같은 내용이면 다시 그리지 않는다 (사건마다 두 번 불린다: 그림 요소를 새로 만들면 깜빡이고 느려진다)
  const order = (b.cur ? [{ u: b.cur }, ...next.filter((x) => x.u !== b.cur)] : next).slice(0, 7)
    .map((x, i) => `<span class="${x.u.side ? 'foe' : 'me'}${i === 0 && b.cur ? ' now' : ''}" data-u="${x.u.i}"><img alt="" src="${faceOf(x.u.c, Math.min(x.u.st, 4))}" /></span>`).join('');
  if (order !== hudKey[0]) { hudKey[0] = order; $('#order').innerHTML = order; }
  const allies = b.units.filter((u) => u.side === 0).map((u) => `<div class="ally${u.dead ? ' dead' : ''}${b.cur === u ? ' now' : ''}" data-u="${u.i}"><img alt="" src="${faceOf(u.c, Math.min(u.st, 4))}" />
    <div><div class="pbar hp"><i style="width:${Math.max(0, (u.hp * 100) / u.max)}%"></i></div><div class="pbar gold"><i style="width:${hasUlt(u.def, u.st) ? u.gauge : 0}%"></i></div><div class="stb">${u.dead ? '' : badges(u, 2)}</div></div></div>`).join('');
  if (allies !== hudKey[1]) { hudKey[1] = allies; $('#allies').innerHTML = allies; }
  warn(b);
  hudB = b;
  // 열려 있는 유닛 정보 창은 전투가 흘러가는 대로 고쳐 그린다
  if (infoOf >= 0 && document.querySelector('.uinfo')) drawInfo();
}
/**
 * 보스 기믹 경고 띠 (전투판 위): 지금 보스가 하고 있는 것과 맞서는 법 한 줄. 아무 태세도 아니면 숨긴다.
 * 힘 모으기는 몇 번 더 맞혀야 끊기는지도 보여 준다.
 */
function warn(b: Battle): void {
  const el = document.getElementById('bWarn');
  if (!el) return;
  const u = b.units.find((x) => x.side === 1 && !x.dead && x.gm.length > 0);
  const cg = u?.gm.find((g) => g.k === 'charge');
  const html = !u ? ''
    : u.charging && cg ? `${ic('ult')}<p><b>힘 모으는 중!</b>스킬 · 필살기로 맞혀 끊어요 <em>${Math.min(u.brk, cg.v)}/${cg.v}</em></p>`
    : u.reflect > 0 ? `${ic('def')}<p><b>반사 태세</b>지금 보스를 때리면 피해가 돌아와요</p>`
    : u.ward > 0 ? `${ic('def')}<p><b>원소 방패</b>${wardBreakers(u.c).map((e) => elDot(e)).join('')} 속성으로 치면 깨져요</p>`
    : '';
  if (el.dataset.k === html) return;
  el.dataset.k = html;
  el.innerHTML = html;
  el.classList.toggle('hidden', !html);
  el.classList.toggle('hot', !!u?.charging);
}
/** 상태 배지 (작은 색 칸에 한 글자): 누르면 나오는 유닛 정보 창에 이름과 설명이 있다 */
const ST_CH: Record<string, string> = { burn: '화', poison: '독', stun: '기', bind: '묶', slow: '둔', atkdn: '약', wet: '젖', shock: '감', bleed: '혈', taunt: '도', shield: '막', defup: '방', dmgdn: '덜', haste: '속', atkup: '공', charging: '!', enrage: '노', ward: '벽', reflect: '반' };
const badge = (k: string, n = 0): string => `<i class="sb sb-${k}${ST_INFO[k]?.good ? ' good' : ''}">${ST_CH[k] ?? '?'}${k === 'poison' && n > 1 ? `<sup>${n}</sup>` : ''}</i>`;
const badges = (u: BU, max: number): string => { const l = statusOf(u).filter((x) => x.k !== 'charging'); return l.slice(0, max).map((x) => badge(x.k, x.n)).join('') + (l.length > max ? `<i class="sb more">+${l.length - max}</i>` : ''); };
let hudB: Battle | null = null;
let infoOf = -1;
/** 유닛 정보 창: 이름 · 체력 · 고유 능력 · 지금 걸린 상태와 한 줄 설명. 위의 얼굴 줄로 다른 유닛을 본다 (전투는 멈추지 않는다) */
function drawInfo(): void {
  const b = hudB;
  const u = b?.unit(infoOf);
  if (!b || !u) return;
  const el = ELEMS.indexOf(u.elem);
  const live = b.units.filter((x) => !x.dead);
  const st = statusOf(u);
  const html = `<div class="uinfo"><div class="ui-faces">${live.map((x) => `<button type="button" class="${x.side ? 'foe' : 'me'}${x === u ? ' on' : ''}" data-info="${x.i}" aria-label="${x.def.name}"><img alt="" src="${faceOf(x.c, Math.min(x.st, 4))}" /></button>`).join('')}</div>
    <div class="ui-head"><img alt="" src="${faceOf(u.c, Math.min(u.st, 4))}" /><div><b>${esc(u.def.name)}</b><small>${['불', '물', '바람', '땅', '번개', '자연', '독', '중력', '빛', '어둠'][el] ?? ''} · ${ROLE[u.def.role].name} · Lv.${u.lv}</small>
      <div class="pbar hp"><i style="width:${Math.max(0, (u.hp * 100) / u.max)}%"></i></div><small>${u.dead ? '쓰러짐' : `체력 ${Math.max(0, u.hp)} / ${u.max}${u.shield > 0 ? ` · 보호막 ${u.shield}` : ''}`}</small></div></div>
    ${u.pas.length ? `<ul class="ui-pas">${u.pas.map((p, i) => `<li><em>${u.side === 1 && (i > 0 || u.pas.length === 1 && p !== u.def.pas) ? '지역 특성' : '고유 능력'}</em>${pasNote(p)}</li>`).join('')}</ul>` : ''}
    <ul class="ui-st">${st.length ? st.map((x) => `<li>${badge(x.k, x.n)}<span><b>${ST_INFO[x.k].n}${x.k === 'poison' ? ' ' + x.n + '겹' : ''}</b><small>${ST_INFO[x.k].d}</small></span></li>`).join('') : '<li class="none">걸린 상태가 없어요</li>'}</ul></div>`;
  const old = document.querySelector<HTMLElement>('.uinfo');
  if (old) { if (old.dataset.k !== html) { old.outerHTML = html; } }
  else pop(popTitle('상태 보기', 'skill') + html, { closed: () => { infoOf = -1; } });
  const now = document.querySelector<HTMLElement>('.uinfo');
  if (!now) return;
  now.dataset.k = html;
  for (const x of now.querySelectorAll<HTMLElement>('[data-info]')) x.onclick = () => { G.d.sfx('ui_tab'); infoOf = Number(x.dataset.info); drawInfo(); };
}
function showInfo(i: number): void {
  if (!playing || !hudB?.unit(i)) return;
  G.d.sfx('button');
  infoOf = i;
  drawInfo();
}
let hudKey: [string, string] = ['', ''];
/** 패배 창의 '고치러 가기' 단추가 고른 갈 곳 (전투 화면을 닫은 뒤에 옮긴다) */
let loseGo: (() => void) | null = null;

function buttons(b: Battle, u: BU | null): void {
  const basic = $<HTMLButtonElement>('#actBasic'), sk = $<HTMLButtonElement>('#actSkill'), ult = $<HTMLButtonElement>('#actUlt');
  const on = !!u && !autoNow();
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
  $('#bNote').classList.remove('tip');
}

/** 내 차례: 행동과 대상을 받는다 */
function ask(b: Battle, u: BU): Promise<[number, number]> {
  return new Promise((ok, fail) => {
    buttons(b, u);
    const done = (a: number, t: number): void => { clean(); ok([a, t]); };
    const clean = (): void => { turnNow = null; tapTarget = null; view?.mark(null); for (const id of ['#actBasic', '#actSkill', '#actUlt']) $(id).onclick = null; abort = null; autoHook = null; };
    const choose = (a: number): void => {
      const sk = b.skillOf(u, a);
      if (!needsTarget(sk)) return done(a, -1);
      const list = b.choices(u, sk);
      if (list.length === 1) return done(a, list[0].i);
      view?.mark(list.map((x) => x.i));
      if (turnNow) { turnNow.targeting = true; turnNow.marks = list.map((x) => x.i); }
      $('#bNote').classList.remove('tip');
      $('#bNote').textContent = sk.n + ': ' + sk.d + ' — 대상을 눌러요';
      tapTarget = (i) => { if (list.some((x) => x.i === i)) done(a, i); };
    };
    $('#actBasic').onclick = () => choose(0);
    $('#actSkill').onclick = () => choose(1);
    $('#actUlt').onclick = () => choose(2);
    abort = () => { clean(); fail(new Error('quit')); };
    autoHook = () => { const [a, t] = b.ai(u); done(a, t); };
    // 기본 공격은 바로 고를 수 있게 대상을 미리 보여 준다
    turnNow = { skill: b.canSkill(u), ult: b.canUlt(u), targeting: false, marks: [] };
    choose0(b, u, done);
    if (guideOn) tip(b, u);
  });
}
function choose0(b: Battle, u: BU, done: (a: number, t: number) => void): void {
  const sk = b.skillOf(u, 0);
  const list = b.choices(u, sk);
  view?.mark(list.map((x) => x.i));
  if (turnNow) turnNow.marks = list.map((x) => x.i);
  tapTarget = (i) => { if (list.some((x) => x.i === i)) done(0, i); };
}
let autoHook: (() => void) | null = null;
/**
 * 튜토리얼 (ui/tut.ts) 이 읽는 것: 지금이 내 차례인지와 고를 수 있는 것 · 이 전투에서 해 본 것 · 눌러야 할 대상이 화면의 어디에 있는지.
 * 읽기만 한다 — 전투의 진행은 건드리지 않는다
 */
let turnNow: { skill: boolean; ult: boolean; targeting: boolean; marks: number[] } | null = null;
const usedNow = { hit: false, skill: false, ult: false };
export const tutTurn = (): { skill: boolean; ult: boolean; targeting: boolean } | null => (playing ? turnNow : null);
export const tutUsed = (): { hit: boolean; skill: boolean; ult: boolean } => usedNow;
/** 고를 수 있는 첫 대상의 자리 (화면 좌표). 그림이 아직 없으면 null */
export function tutSpot(): { x: number; y: number; w: number; h: number } | null {
  const i = turnNow?.marks[0];
  const p = i === undefined ? null : view?.spot(i) ?? null;
  const c = document.querySelector<HTMLElement>('#stage canvas');
  if (!p || !c) return null;
  const r = c.getBoundingClientRect();
  return { x: r.left + p.x - p.h * 0.5, y: r.top + p.y - p.h * 0.62, w: p.h, h: p.h * 1.24 };
}
/**
 * 첫 전투 안내: 배속이 열리기 전 (1-3 을 깨기 전) 의 보통 스테이지에서, 내 차례마다 버튼 위 띠 (#bNote) 에 한 줄씩.
 * 1-1 을 처음 깰 때까지는 누르는 법 · 스킬 · 게이지 · 상태 보기를 차례로, 그 뒤로는 상성 한 줄과 '필살기가 찼다' 만 알린다.
 * 한 전투에 같은 말은 한 번. 스킬 · 필살기를 눌러 대상을 고를 때는 그 설명이 띠를 덮는다. 화면 안내일 뿐 규칙과 상관없다.
 */
let guideOn = false;
const guideSaid = new Set<string>();
function tip(b: Battle, u: BU): void {
  const first = !(G.s.stars[0] > 0);
  const list: [string, boolean, string][] = [
    ['ult', b.canUlt(u), '게이지가 가득 찼어요 · 금빛 필살기를 눌러 보세요'],
    ['hit', first, '빨간 화살표가 뜬 적을 누르면 공격해요'],
    ['skill', first && b.canSkill(u), '스킬은 더 세요 · 쓰고 나면 잠시 쉬어요'],
    ['gauge', first && hasUlt(u.def, u.st), '때리고 맞을수록 필살기 게이지가 차요'],
    ['info', first, '얼굴을 누르면 상태와 고유 능력이 보여요'],
    ['edge', !first, "유리한 속성으로 치면 '효과적!' · 피해가 커져요"],
  ];
  // 튜토리얼이 손가락으로 짚어 주는 동안: 누르는 법 · 스킬 · 필살기는 튜토리얼이 말한다 (src/tut.ts 의 tutNext 와 같은 조건).
  // 그 차례에는 띠를 비워 두고, 튜토리얼이 쉬는 차례에만 게이지 · 얼굴 누르기를 한 줄씩 알린다
  if (TUT.on && ((b.canUlt(u) && !usedNow.ult) || !usedNow.hit || (b.canSkill(u) && !usedNow.skill))) return;
  const t = list.find(([k, ok]) => ok && !guideSaid.has(k) && !(TUT.on && (k === 'ult' || k === 'hit' || k === 'skill')));
  if (!t) return;
  guideSaid.add(t[0]);
  $('#bNote').textContent = t[2];
  $('#bNote').classList.add('tip');
}

/** 자동 · 배속 단추의 모습을 지금 상태에 맞춘다 (잠겼으면 자물쇠 그림 · 흐리게). 전투를 시작할 때마다 부른다 — 그사이에 열렸을 수 있다 */
function syncTools(): void {
  const a = $('#autoBtn'), sp = $('#speedBtn');
  const ca = canAuto(), cs = canSpeed();
  a.classList.toggle('locked', !ca);
  a.classList.toggle('on', autoNow());
  a.classList.toggle('fresh', fresh.has('auto'));
  a.setAttribute('aria-pressed', String(autoNow()));
  a.setAttribute('aria-disabled', String(!ca));
  a.setAttribute('aria-label', ca ? '자동 전투' : `자동 전투 · 1-${OPEN_AT.auto} 클리어 뒤 열려요`);
  $<HTMLImageElement>('img', a).src = icon(ca ? 'auto' : 'lock');
  sp.classList.toggle('locked', !cs);
  sp.classList.toggle('on', speedNow() > 1);
  sp.classList.toggle('fresh', fresh.has('speed'));
  sp.setAttribute('aria-disabled', String(!cs));
  sp.setAttribute('aria-label', cs ? '배속' : `배속 · 1-${OPEN_AT.speed} 클리어 뒤 열려요`);
  $<HTMLImageElement>('img', sp).src = icon(cs ? 'speed' : 'lock');
  $('span', sp).textContent = '×' + speedNow();
}
function setAuto(on: boolean): void {
  auto = on;
  localStorage.setItem('sia:hsummon:auto', on ? '1' : '0');
  fresh.delete('auto');
  syncTools();
  if (autoNow()) autoHook?.();
}
function setSpeed(n: number): void {
  speed = n;
  localStorage.setItem('sia:hsummon:speed', String(n));
  fresh.delete('speed');
  syncTools();
  view?.setSpeed(speedNow());
  if (playing) sfxPace(speedNow());
}
/** 잠긴 단추를 눌렀다: 언제 열리는지 알려 준다 */
const lockedTap = (k: Tool): void => { G.d.sfx('ui_deny'); showToast(`${TOOL_NAME[k]}${k === 'auto' ? '는' : '은'} 1-${OPEN_AT[k]} 클리어 뒤 열려요`); };
export function bindBattle(): void {
  $('#autoBtn').onclick = () => { if (!canAuto()) return lockedTap('auto'); G.d.sfx('ui_toggle', auto ? 0.84 : 1); setAuto(!auto); };
  $('#speedBtn').onclick = () => { if (!canSpeed()) return lockedTap('speed'); G.d.sfx('tap_num', [1.12, 1.26, 1][speed - 1]); setSpeed((speed % 3) + 1); };
  $('#bSound').onclick = () => G.d.openSound();
  // 차례 줄 · 아군 줄의 얼굴을 누르면 그 유닛의 상태와 고유 능력
  for (const id of ['#order', '#allies']) $(id).onclick = (e) => { const t = (e.target as HTMLElement).closest<HTMLElement>('[data-u]'); if (t) showInfo(Number(t.dataset.u)); };
  $('#quitBtn').onclick = async () => {
    if (!playing) return;
    if (watching) { quitAsked = true; return; }
    if (await confirmPop('전투에서 나갈까요?', G.s.run?.k === 'arena' ? '<p>지금 나가면 <b>패배</b>로 처리돼요.</p>' : '<p>보상 없이 나가요.<br/>횟수는 줄지 않아요.</p>', '나가기')) abort ? abort() : (quitAsked = true);
  };
  syncTools();
}
let quitAsked = false;
/** 다시 보기 중 (손으로 할 것이 없다) */
let watching = false;

/** out = 아레나 전투의 결과 (ui/arena.ts 가 결과 창을 띄운다) */
export type FightKind = 'stage' | 'tower' | 'dg' | 'arena' | 'daily' | 'wboss';
export interface FightEnd { win: boolean; kind: FightKind; id: number; tier: number; out?: Record<string, unknown> }
/** 전투 하나: 시작 → 진행 → 결과 창. 끝나면 무엇을 했는지 돌려준다 (못 했으면 null) */
export async function fight(kind: FightKind, id: number, tier = 0, resume = false, helper = 0): Promise<FightEnd | null> {
  if (playing || starting) return null;
  starting = true;
  try { return await fightOnce(kind, id, tier, resume, helper); } finally { starting = false; }
}
/**
 * 결과 창의 전투 경험치 줄: 출전한 캐릭터마다 얼굴 · 레벨 · 막대. 막대는 받기 전 자리에서 시작해 xpPlay 가 채운다.
 * 레벨 상한 (n = 0) 이면 막대가 가득 찬 채 '최대'.
 */
const xpPct = (x: number, n: number): number => (n > 0 ? Math.min(100, Math.round((x / n) * 100)) : 100);
function xpHtml(list: XpGain[], gain: number): string {
  const st = (u: number): number => G.s.chars.find((c) => c.u === u)?.st ?? 1;
  return `<div class="xprow" aria-label="전투 경험치 +${gain}"><span class="xpcap">전투 경험치 <b>+${gain}</b></span><div class="xpl">${list.map((g, i) => `<div class="xpc" data-xp="${i}"><img alt="${esc(CHAR[g.c].name)}" src="${faceOf(g.c, Math.min(st(g.u), 4))}" /><b class="xplv">Lv.${g.lv0}</b><i class="xpbar"><i style="width:${xpPct(g.x0, g.n0)}%"></i></i></div>`).join('')}</div></div>`;
}
/** 막대가 차오른다. 레벨이 올랐으면 끝까지 찬 뒤 새 레벨로 바뀌며 반짝인다 (움직임 줄이기면 바로 결과만) */
function xpPlay(p: HTMLElement, list: XpGain[]): void {
  let rang = false;
  list.forEach((g, i) => {
    const el = p.querySelector<HTMLElement>(`[data-xp="${i}"]`);
    const bar = el?.querySelector<HTMLElement>('.xpbar > i'), lv = el?.querySelector<HTMLElement>('.xplv');
    if (!el || !bar || !lv) return;
    const up = g.lv1 > g.lv0;
    const done = (): void => { if (!p.isConnected) return; lv.textContent = g.n1 > 0 ? 'Lv.' + g.lv1 : 'Lv.' + g.lv1 + ' 최대'; if (up) { el.classList.add('up'); if (!rang) { rang = true; G.d.sfx('levelup'); } } };
    if (calm()) { bar.style.width = xpPct(g.x1, g.n1) + '%'; done(); return; }
    window.setTimeout(() => { if (p.isConnected) bar.style.width = (up ? 100 : xpPct(g.x1, g.n1)) + '%'; }, 500 + i * 90);
    if (up) window.setTimeout(() => { if (!p.isConnected) return; bar.classList.add('jump'); bar.style.width = '0%'; void bar.offsetWidth; bar.classList.remove('jump'); bar.style.width = xpPct(g.x1, g.n1) + '%'; done(); }, 1150 + i * 90);
    else window.setTimeout(done, 1000 + i * 90);
  });
}
/** 오늘의 도전 · 주간 보스의 결과 창. '다시' 를 누르면 true */
function challengeEnd(kind: 'daily' | 'wboss', tier: number, win: boolean, o: { bad?: boolean; ok?: boolean; none?: boolean; pts?: number; total?: number; reward?: Reward }): Promise<boolean> {
  return new Promise<boolean>((done) => {
    let body = '', again = '';
    if (o.bad) body = '<div class="bigt lose">기록 오류</div><p><small>전투 기록이 맞지 않아 이번 판은 기록되지 않았어요.</small></p>';
    else if (kind === 'daily') {
      const info = DC_INFO[DC_KINDS[tier]];
      const good = win && o.ok === true;
      body = `<div class="bigt ${good ? 'win' : 'lose'}">${good ? '도전 성공!' : win ? '조건 실패' : '패배'}</div><p class="chcond ${good ? 'ok' : ''}">${ic(info?.ic ?? 'reco')}<span>${info?.d ?? ''}</span></p>${o.reward ? `<div class="rewbox">${rewardTiles(o.reward)}</div>` : good ? '<p class="hint">오늘 보상은 이미 받았어요</p>' : ''}`;
      if (!good) again = '<button class="btn gold big" id="again" type="button">다시 도전</button>';
    } else {
      const w = wbOf(G.s.wb, G.s.day, weekOf(G.s.day));
      const next = WB.steps[w.got];
      body = `<div class="bigt win">+${num(o.pts ?? 0)}점</div><p class="bignum"><small>이번 주</small> <b>${num(w.pts)}</b><small>점</small></p>
        ${o.none ? '<p class="hint">지난주에 시작한 판이라 점수가 없어요</p>' : next ? `<div class="pbar gold"><i style="width:${Math.min(100, (w.pts * 100) / next)}%"></i></div><p class="hint">다음 보상까지 ${num(Math.max(0, next - w.pts))}점</p>` : '<p class="hint">이번 주 보상을 모두 받았어요</p>'}
        ${o.reward ? `<div class="rewbox">${rewardTiles(o.reward)}</div>` : ''}`;
      if (w.used < WB.tries) again = `<button class="btn gold big" id="again" type="button">한 번 더 (${WB.tries - w.used}/${WB.tries})</button>`;
    }
    const p = pop(`${body}<div class="two">${again}<button class="btn big${again ? ' quiet' : ' gold'}" id="ok" type="button">확인</button></div>`, { lock: true, tint: o.bad ? 'red' : 'gold' });
    for (const k of ['again', 'ok']) { const el = p.querySelector<HTMLElement>('#' + k); if (el) el.onclick = () => { closePop(); done(k === 'again'); }; }
  });
}
/**
 * 아레나 방어 전투 다시 보기: 저장된 입력을 지금 재생기로 튼다. 왼쪽이 공격한 사람, 오른쪽이 방어 팀. 서버에 보내는 것도 받는 보상도 없다.
 * 나가기는 바로 닫는다. 끝까지 봤으면 true
 */
export async function watchReplay(r: ArReplay): Promise<boolean> {
  if (playing || starting) return false;
  starting = true;
  let end = false;
  try {
    if (!view) { try { await loadScene(); } catch { showToast('연결이 불안정해요. 잠시 뒤에 다시 해 주세요', 2600); return false; } }
    const b = new Battle(r.my, [r.foe], r.seed, { duel: true });
    const title = (r.n || '떠난 소환사') + '의 도전';
    playing = true; watching = true; quitAsked = false; guideOn = false;
    document.body.classList.add('infight', 'watching');
    syncTools();
    closePop();
    $('#battle').classList.remove('hidden');
    view ??= (await loadScene()).createBattleView($('#stage'), { sfx: G.d.sfx, tap: (i) => tapTarget?.(i), info: showInfo, cutin });
    view.setSpeed(speedNow()); sfxPace(speedNow());
    $('#bName').textContent = title;
    const bg = bgOf('tower', 1);
    $('#stage').style.backgroundImage = `url("${bg.far}")`;
    $('#stage').classList.add('loading');
    buttons(b, null); hud(b, title);
    warmSkills([...r.my, ...r.foe].flatMap((x) => (x ? [x.c] : [])));
    await view.begin(b, bg, [...r.my.filter((x): x is NonNullable<typeof x> => !!x), ...r.foe]);
    $('#stage').classList.remove('loading');
    ambient($('#stage'), 0);
    $('#bNote').textContent = '다시 보기';
    let k = 0;
    while (!quitAsked) {
      const u = b.turn();
      hud(b, title); await view.play(b.ev.splice(0)); hud(b, title);
      if (!u) { end = true; break; }
      if (quitAsked) break;
      const [a, t] = u.side === 1 ? b.ai(u) : r.inputs[k++] ?? [-1, -1];
      // 기록과 어긋나면 (있을 수 없는 일) 거기서 멈춘다
      if (!b.legal(u, a, t)) break;
      b.act(a, t);
      hud(b, title); await view.play(b.ev.splice(0)); hud(b, title);
    }
    view.stop();
  } finally {
    if (playing) { playing = false; hudB = null; infoOf = -1; hudKey = ['', '']; $('#bNote').textContent = ''; $('#battle').classList.add('hidden'); view?.rest(); sfxPace(1); G.redraw(); }
    watching = false; starting = false;
    document.body.classList.remove('infight', 'watching');
  }
  return end;
}
/** 시작 단추를 연달아 눌러도 전투는 하나만 (그림 모듈 · 서버 응답을 기다리는 사이) */
let starting = false;
async function fightOnce(kind: FightKind, id: number, tier: number, resume: boolean, helper = 0): Promise<FightEnd | null> {
  const region = kind === 'stage' ? stageRegion(id) : 0;
  if (kind === 'stage' && !resume && tier === 0) {
    if (id % 10 === 0) await playStory((region - 1) * 3);
    if (isBossStage(id)) await playStory((region - 1) * 3 + 1);
  }
  // 전투 그림 모듈이 아직 없으면 (아주 느린 연결) 전투를 시작하기 전에 받는다: 못 받으면 횟수 · 진행을 건드리지 않고 그만둔다
  if (!view) {
    try { await loadScene(); } catch { showToast('연결이 불안정해요. 잠시 뒤에 다시 해 주세요', 2600); return null; }
  }
  if (!resume && !(await call('start', helper ? [kind, id, tier, helper] : [kind, id, tier]))) return null;
  const run = G.s.run;
  if (!run) return null;
  const bestBefore = G.s.tower.best;
  const f = fightOf(run);
  const b = new Battle(run.my, f.waves, run.seed, { rule: f.rule, limit: f.limit, duel: f.duel });
  const hard = kind === 'stage' && run.tier >= 1, hell = kind === 'stage' && run.tier === 2;
  const bg = kind === 'arena' || kind === 'wboss' ? bgOf('tower', 1) : bgOf(kind === 'daily' ? 'stage' : kind, id);
  const title = kind === 'daily' ? '오늘의 도전 · ' + (DC_INFO[DC_KINDS[run.tier]]?.n ?? '') : kind === 'wboss' ? '주간 보스 · ' + CHAR[wbBoss(run.id)].name : kind === 'arena' ? 'vs ' + (run.opp?.n ?? '상대') : kind === 'stage' ? stageName(id) + ' ' + REGIONS[region - 1].name + (hell ? ' · 지옥' : hard ? ' · 어려움' : '') : kind === 'tower' ? '끝없는 탑 ' + id + '층' : DG[id].name + ' ' + tier + '단계';
  // 이 전투를 시작할 때의 진행 (끝난 뒤와 견줘, 새로 열린 배속 · 자동을 결과 창에 알린다)
  const starsBefore = { stars: G.s.stars.slice(), hstars: G.s.hstars.slice() };
  playing = true; quitAsked = false;
  usedNow.hit = usedNow.skill = usedNow.ult = false;
  guideOn = kind === 'stage' && run.tier === 0 && !speedOpen(G.s); guideSaid.clear();
  syncTools();
  document.body.classList.add('infight');
  closePop();
  $('#battle').classList.remove('hidden');
  G.d.bgm(f.boss ? 'boss' : 'main');
  view ??= (await loadScene()).createBattleView($('#stage'), { sfx: G.d.sfx, tap: (i) => tapTarget?.(i), info: showInfo, cutin });
  view.setSpeed(speedNow());
  sfxPace(speedNow());
  $('#bName').textContent = title;
  // 그림을 불러오는 동안: 그 전투의 배경을 먼저 깔고, 버튼은 눌리지 않게 · 차례와 아군 줄은 바로 보이게
  $('#stage').style.backgroundImage = `url("${bg.far}")`;
  $('#stage').classList.add('loading');
  buttons(b, null); hud(b, title);
  warmSkills([...run.my, ...f.waves.flat()].flatMap((x) => (x ? [x.c] : [])));
  await view.begin(b, bg, [...run.my.filter((x): x is NonNullable<typeof x> => !!x), ...f.waves.flat()]);
  $('#stage').classList.remove('loading');
  ambient($('#stage'), kind === 'stage' ? region : kind === 'tower' ? 7 : 0);
  // 전투 시작 알림: 그 층의 특별 규칙과, 이 팀에 켜진 조합 효과 (편성 화면의 칩과 같은 것)
  const synNote = kind === 'arena' ? '' : synChips(run.my.filter((x): x is NonNullable<typeof x> => !!x).map((x) => x.c), 0).replace('<button', '<span').replace('</button>', '</span>');
  const helpNote = run.hp && run.my[run.hp.at] ? `<b>${esc(run.hp.n)}</b>의 ${CHAR[run.my[run.hp.at]!.c].name}, 함께 싸워요 ` : '';
  const startNote = [helpNote, f.rule ? RULE_NOTE[f.rule] : '', synNote].filter(Boolean).join('');
  if (startNote) showToast(startNote, synNote || helpNote ? 3000 : 2600);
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
        [a, t] = autoNow() ? b.ai(u) : await ask(b, u);
        inputs.push([a, t]);
        if (a === 0) usedNow.hit = true; else if (a === 1) usedNow.skill = true; else usedNow.ult = true;
      }
      buttons(b, null);
      b.act(a, t);
      await flush();
    }
  } catch { quit = true; }
  buttons(b, null);
  view.stop();
  sfxPace(1);
  fresh.clear(); // 반짝임은 열린 뒤의 첫 전투 한 판만
  const leave = (): void => { playing = false; hudB = null; infoOf = -1; document.body.classList.remove('infight'); $('#battle').classList.add('hidden'); view?.rest(); hudKey = ['', '']; G.d.bgm('main'); G.redraw(); };
  if (quit) { const q = await call('quit', [], true); leave(); return kind === 'arena' && q?.out.forfeit ? { win: false, kind, id, tier, out: { arena: q.out.forfeit } } : null; }
  // 결과를 보낸다 (연결이 끊기면 다시 보낼 수 있게)
  let rep = await call('finish', [inputs], true);
  while (!rep) {
    // 답만 못 받았을 수 있다 (서버에는 이미 반영됐다): 상태를 다시 읽어, 진행 중인 전투가 없으면 끝난 것이다 — 다시 보내면 'no run' 만 되풀이된다
    if ((await call('ping', [], true)) && !G.s.run) { leave(); showToast('결과는 저장됐어요', 2400); return null; }
    if (!(await confirmPop('결과를 보내지 못했어요', '<p>연결을 확인하고 다시 보내 주세요.</p>', '다시 보내기'))) { leave(); return null; }
    rep = await call('finish', [inputs], true);
  }
  const out = rep.out as { win?: boolean; bad?: boolean; stars?: number; first?: boolean; floor?: number; reward?: Reward; rounds?: number; deaths?: number; x2?: boolean; none?: boolean; xp?: XpGain[]; xpGain?: number };
  const win = !!out.win && !out.bad;
  // 보스 곡은 전투까지만: 결과 소리가 울리는 동안 배경음이 물러났다가 여느 곡으로 돌아온다 (sfx.ts 의 HUSH)
  G.d.bgm('main');
  // 오늘의 도전 · 주간 보스: 결과 창이 따로다 (조건을 채웠나 · 이번 판의 점수)
  if (kind === 'daily' || kind === 'wboss') {
    const o = rep.out as { bad?: boolean; ok?: boolean; none?: boolean; pts?: number; total?: number; reward?: Reward };
    const good = !o.bad && (kind === 'wboss' ? !o.none : win && o.ok === true);
    G.d.sfx(good ? 'victory' : o.bad ? 'ui_deny' : 'defeat');
    if (good && o.reward) { flash('gold'); confetti('big'); }
    const again = await challengeEnd(kind, run.tier, win, o);
    leave();
    if (again) return fightOnce(kind, id, tier, false);
    return { win, kind, id, tier, out: rep.out };
  }
  G.d.sfx(win ? 'victory' : out.bad ? 'ui_deny' : 'defeat');
  // 승리: 빛과 색종이 (첫 클리어 · 별 3개 · 탑 최고 층이면 더 많이). 패배: 제목이 쿵 떨어진다 (style.css .bigt.lose)
  const record = win && kind === 'tower' && G.s.tower.best > bestBefore;
  if (win) { flash('gold'); confetti(record || out.first || out.stars === 3 ? 'jackpot' : 'big'); if (record) { bigText('최고 ' + G.s.tower.best + '층!', 'gold high'); window.setTimeout(() => G.d.sfx('record'), 700); } }
  else if (!out.bad) shakeApp(3);
  // 아레나: 결과 창은 아레나 화면이 띄운다 (점수 · 티어)
  if (kind === 'arena') { leave(); return { win, kind, id, tier, out: rep.out }; }
  const nextId = kind === 'stage' && id + 1 < STAGES && tierOpen(G.s, id + 1, hard ? run.tier : 0) ? id + 1 : -1;
  // 승리 한마디 (인연의 승리 대사): 끝까지 서 있던 내 편 가운데 한 명이 얼굴과 함께 한 줄
  const alive = win ? b.units.filter((u) => u.side === 0 && !u.dead && BOND_TEXT[u.c]) : [];
  const hero = alive.length ? alive[Math.floor(Math.random() * alive.length)] : null;
  const winSay = hero ? `<div class="winsay"><img alt="" src="${faceOf(hero.c, Math.min(hero.st, 4))}" /><q>${esc(BOND_TEXT[hero.c].win)}</q></div>` : '';
  // 이번 승리로 열린 전투 기능 (배속 1-3 · 자동 1-5): 결과 창에 한 줄씩, 다음 전투에서 그 단추가 반짝인다
  const opened = newlyOpen(starsBefore, G.s);
  for (const k of opened) fresh.add(k);
  // 같이 열린 놀 거리 (장비 · 던전 · 탑 · 아레나 · 어려움 · 지옥): 한 줄씩 알리고, 가 볼 때까지 그 탭에 빨간 점 (src/unlock.ts)
  const feats = win ? newFeats(starsBefore, G.s) : [];
  markFeats(feats);
  // 처음 온 사람: 다음 스테이지의 권장 레벨보다 낮고 올릴 재료가 있으면 어디서 올리는지 한 줄 (src/grow.ts)
  // 그 줄에 '올리러 가기' 단추: 누르면 그 캐릭터의 성장 화면으로 바로 간다 (팀에서 앞에 선 캐릭터부터)
  const growU = win && kind === 'stage' ? G.s.team.find((u) => growNudge(G.s).has(u)) ?? 0 : 0;
  const growHtml = growU ? `<p class="opened grow">${ic('promote')}<span><b>레벨</b>을 올릴 수 있어요<small>기사단 → 캐릭터를 눌러 → 성장</small></span><button class="btn growgo" id="growGo" type="button">올리러 가기</button></p>` : '';
  const openedHtml = opened.map((k) => `<p class="opened">${ic(k)}<span><b>${TOOL_NAME[k]}</b>${k === 'auto' ? '가' : '이'} 열렸어요</span></p>`).join('')
    + feats.map((k) => `<p class="opened">${ic(FEAT[k].icon)}<span>${FEAT[k].line}<small>${FEAT[k].where}</small></span></p>`).join('') + growHtml;
  const act = await new Promise<string>((ok) => {
    // 졌을 때: 왜 졌는지 두세 줄과, 바로 고치러 가는 단추 (src/lose.ts)
    const lost = win || out.bad ? [] : loseTips(b, {
      foeLv: kind === 'stage' ? tierLevel(id, tier) : kind === 'tower' ? towerLevel(id) : kind === 'dg' ? dgLevel(tier) : 0,
      team: G.s.team.map((u) => G.s.chars.find((c) => c.u === u)).filter((c): c is NonNullable<typeof c> => !!c).map((c) => ({ u: c.u, c: c.c, lv: c.lv, cap: K.lvCap[Math.min(c.st, K.lvCap.length) - 1] ?? 0, empty: c.g.filter((g) => !g).length })),
      gearOpen: gearOpen(G.s), spareGear: G.s.gears.some((g) => !G.s.chars.some((c) => c.g.includes(g.u))),
    });
    const goName: Record<LoseGo, string> = { grow: '성장', team: '편성', gear: '장비' };
    const goIc: Record<LoseGo, string> = { grow: 'promote', team: 'guild', gear: 'weapon' };
    const gos = [...new Set(lost.map((x) => x.go))];
    const tips = lost.length ? `<ul class="losewhy">${lost.map((x) => `<li>${ic(x.ic)}<span>${x.text}<small>${x.fix}</small></span></li>`).join('')}</ul><div class="losego">${gos.map((g) => `<button class="btn" type="button" data-go="${g}">${ic(goIc[g])}<span>${goName[g]}</span></button>`).join('')}</div>`
      : '<p><small>레벨을 올리거나, 적 속성에 강한 캐릭터로 바꿔 보세요.</small></p>';
    const crit = ['클리어', '모두 생존', K.fastRounds + '턴 안에'];
    // 채운 조건에만 표시한다. 별 2개가 '모두 생존' 인지 '빨리 깸' 인지는 서버가 보낸 쓰러진 수 · 턴 수로 가린다 (src/stars.ts)
    const critOk = starCrit(out, K.fastRounds);
    // 승리 문양 (public/art/ui/em_win.webp): 그림이 있을 때만 제목 위에. 못 받으면 지우고 글자만 남는다
    const emb = win && icon('em_win') ? `<img class="emb" alt="" src="${icon('em_win')}" />` : '';
    const p = pop(`${emb}<div class="bigt ${win ? 'win' : 'lose'}">${out.bad ? '기록 오류' : win ? '승리!' : '패배'}</div>${hell ? '<p class="hardtag helltag">지옥</p>' : hard ? '<p class="hardtag">어려움</p>' : ''}
      ${win && out.stars ? `<div class="bigstars">${[1, 2, 3].map((i) => `<i class="${i <= out.stars! ? 'on' : ''}" style="animation-delay:${i * 0.18}s">★</i>`).join('')}</div>${out.stars < 3 ? `<div class="crit">${crit.map((c, i) => `<span class="${critOk[i] ? 'ok' : ''}">${c}</span>`).join('')}</div>` : ''}` : ''}
      ${win && out.floor ? `<p class="bignum"><b>${out.floor}</b><small>층 돌파!</small></p>` : ''}${winSay}${win && out.xp?.length ? xpHtml(out.xp, out.xpGain ?? 0) : ''}${win && out.reward ? `<div class="rewbox">${out.x2 ? '<span class="rib x2">주말 2배</span>' : ''}${rewardTiles(out.reward)}</div>` : ''}${win && out.none ? '<p class="hint">오늘은 이 던전의 보상을 더 받을 수 없어요</p>' : ''}${openedHtml}${win ? '' : out.bad ? '<p><small>전투 기록이 맞지 않아 이번 판은 기록되지 않았어요.</small></p>' : tips}
      <div class="two">${win && nextId >= 0 ? '<button class="btn gold big" id="next" type="button">다음 스테이지</button>' : win && kind === 'tower' ? '<button class="btn gold big" id="next" type="button">다음 층</button>' : win ? '' : '<button class="btn gold big" id="again" type="button">다시 도전</button>'}
      <button class="btn big${win && nextId < 0 && kind !== 'tower' ? ' gold' : ' quiet'}" id="ok" type="button">확인</button></div>`, { lock: true, tint: win ? 'gold' : 'red' });
    p.querySelector<HTMLImageElement>('.emb')?.addEventListener('error', (e) => (e.target as HTMLElement).remove());
    if (win && out.stars) starSfx(out.stars, () => p.isConnected);
    if (win && out.xp?.length) xpPlay(p, out.xp);
    for (const k of ['next', 'ok', 'again', 'growGo']) { const el = p.querySelector<HTMLElement>('#' + k); if (el) el.onclick = () => { closePop(); ok(k); }; }
    for (const el of p.querySelectorAll<HTMLElement>('[data-go]')) el.onclick = () => { G.d.sfx('button'); const g = el.dataset.go as LoseGo; loseGo = () => { const u = lost.find((x) => x.go === g)?.u ?? G.s.team.find((x) => x > 0) ?? 0; if (g === 'team' || !u) NAV.team(); else if (g === 'grow') NAV.grow(u); else NAV.gear(u); }; closePop(); ok('go'); };
  });
  leave();
  // 레벨 올리러 가기: 기사단으로 옮겨 그 캐릭터의 성장 탭을 연다 (보스 뒤 이야기 · 새 지역 알림이 있는 판에서는 그것부터 보고)
  const toGrow = act === 'growGo' && growU > 0;
  if (win && kind === 'stage' && !hard && isBossStage(id) && out.first) {
    await playStory((region - 1) * 3 + 2);
    // 새 지역이 열렸다: 이름이 크게 지나간다
    if (region < REGIONS.length) { bigText((region + 1) + '. ' + REGIONS[region].name, 'gold', '새 지역이 열렸어요', UI['map_' + (region + 1)] ?? icon('em_region'), !!UI['map_' + (region + 1)]); confetti('big'); G.d.sfx('region_open'); }
  }
  if (act === 'next') return fightOnce(kind, kind === 'tower' ? id + 1 : nextId, tier, false);
  if (act === 'again') return fightOnce(kind, id, tier, false);
  if (toGrow) NAV.grow(growU);
  if (act === 'go') { const f = loseGo; loseGo = null; f?.(); }
  return { win, kind, id, tier };
}
