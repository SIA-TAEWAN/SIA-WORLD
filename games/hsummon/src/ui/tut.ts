/**
 * 손잡고 끌어 주는 튜토리얼 (PRD '처음 온 사람 안내'): 화면을 어둡게 가리고 누를 곳만 밝게 뚫어, 손가락과 말 한 줄로 한 단계씩 데려간다.
 * 무엇을 짚을지는 src/tut.ts 의 tutNext 가 그때그때의 화면 상태에서 고른다 (여기는 화면을 읽고 · 가림막을 그리고 · 누른 것을 센다).
 * 게임의 단추를 대신 누르지 않는다 — 뚫린 곳을 사람이 직접 누른다. 그래서 서버 답이 늦거나 실패해도 게임은 평소대로 돌아간다:
 * 짚을 곳이 6초 넘게 안 보이거나 같은 곳을 세 번 눌러도 넘어가지 않으면 조용히 물러난다 (이번에만 · 다음에 들어오면 하던 곳부터).
 */
import { CHAR } from '../../../../supabase/functions/_shared/hsummon/data.ts';
import { charOf } from '../../../../supabase/functions/_shared/hsummon/rules.ts';
import { LOCAL_MODE, params } from '../net/local';
import { UI, faceOf } from '../battle/looks';
import { canLevel } from '../grow';
import { TUT, TUT_INFO, TUT_LAST, TUT_LINE, setTutDone, tutDone, tutMood, tutNext, tutWanted, type TutMood, type TutPop, type TutStep, type TutWorld } from '../tut';
import { G, NAV, esc, showToast } from './core';
import { guideVoice } from '../sfx';
import { fightBusy, inBattle, tutSpot, tutTurn, tutUsed } from './fight';
import { teamMode } from './team';

interface Box { x: number; y: number; w: number; h: number }
let active = false, replay = false;
let won = false, rewardSeen = false, lvSnap = 0;
/** 편성: 한 명을 손으로 넣었다 → 남은 자리는 대신 채운다 */
let placed = false, filling = false, filled = false;
let root: HTMLElement | null = null;
let step: TutStep | null = null;
let lastStep: TutStep | null = null;
let target: HTMLElement | Box | null = null;
let tries = 0, lastTap = 0, missAt = 0, scrollAt = 0;
let timer = 0, raf = 0, drawn = '';

const q = (sel: string): HTMLElement | null => document.querySelector<HTMLElement>(sel);
const popEl = (): HTMLElement | null => q('#overlay:not(.hidden) > .pop');
const inPop = (sel: string): HTMLElement | null => popEl()?.querySelector<HTMLElement>(sel) ?? null;
const teamLv = (): number => G.s.team.reduce((a, u) => a + (charOf(G.s, u)?.lv ?? 0), 0);
const teamKinds = (): Set<string> => new Set(G.s.team.map((u) => charOf(G.s, u)?.c ?? ''));
/** 팀에 빈 자리가 있고, 아직 팀에 없는 종류의 동료가 있다 */
const canFill = (): boolean => { const k = teamKinds(); return G.s.team.includes(0) && G.s.chars.some((c) => !k.has(c.c)); };

function popKind(): TutPop {
  const o = popEl();
  if (!o) return 'none';
  if (o.querySelector('.reveal')) return 'reveal';
  if (o.dataset.prep) return 'prep';
  if (o.querySelector('.story')) return 'story';
  if (o.querySelector('.bigt.win')) return 'win';
  if (o.querySelector('.bigt.lose')) return 'lose';
  if (o.querySelector('.dhero:not(.gear)')) return o.querySelector('.segb.on[data-dt="grow"]') ? 'grow' : 'char';
  return 'other';
}
function world(): TutWorld {
  const s = G.s, pop = popKind();
  if (!won && pop === 'win' && inBattle()) { won = true; lvSnap = teamLv(); }
  const shown = pop === 'grow' ? charOf(s, Number(popEl()?.dataset.u)) : undefined;
  return {
    replay, free10: !!s.free10, canFill: !placed && !filled && canFill(),
    tab: q('#tabs .tab.on')?.dataset.tab ?? '', teamTab: teamMode(), slotPicked: !!q('#view .teamrow .cc.sel'),
    pop, prepFirst: popEl()?.dataset.prep === 'stage:0:0',
    starting: fightBusy(), battle: inBattle(), turn: tutTurn(), used: tutUsed(),
    won, rewardSeen, growBtn: !!inPop('#growGo'), nextBtn: !!inPop('#next'),
    leveled: won && teamLv() > lvSnap, canLevel: !!shown && !!inPop('#lv1') && canLevel(s, shown),
  };
}
/** 그 단계에서 짚을 곳. 요소 (눌러야 하는 단추) 또는 화면의 네모 (전투 그림 속의 적) */
function find(k: TutStep): HTMLElement | Box | null {
  // 보통 난이도 · 스테이지 탭 · 그 지역이 아니면 거기부터 짚는다 (다시 보기를 다른 화면에서 시작했을 때)
  const stageList = (sel: string): HTMLElement | null => q('#view [data-adv="stage"]:not(.on)') ?? q('#view [data-df="n"]:not(.on)') ?? q(sel) ?? q('#view [data-rg="0"]:not(.on)');
  switch (k) {
    case 'tabGacha': return q('#tabGacha');
    case 'free10': return q('#view #free10');
    case 'revealOk': return inPop('[data-close]');
    case 'tabTeam': return q('#tabTeam');
    case 'segTeam': return q('#view [data-tm="team"]');
    case 'slot': return q('#view .teamrow .cc.empty');
    case 'bench': { const kinds = teamKinds(); return [...document.querySelectorAll<HTMLElement>('#view .clist .cc[data-u]')].find((el) => !kinds.has(el.dataset.c ?? '')) ?? null; }
    case 'tabAdv': return q('#tabAdv');
    case 'stage': return stageList('#view [data-st="0"]:not([disabled])');
    case 'go': return inPop('#go');
    case 'hit': case 'target': return tutSpot() ?? q('#stage');
    case 'skill': return q('#actSkill');
    case 'ult': return q('#actUlt');
    case 'reward': return inPop('.rewbox') ?? inPop('.bigstars') ?? inPop('.bigt');
    case 'growGo': return inPop('#growGo');
    case 'lv1': return inPop('#lv1');
    case 'closeGrow': return inPop('.xbtn');
    case 'nextStage': return stageList('#view .stage.next:not([disabled])');
    case 'next': return inPop('#next');
    case 'ok': return inPop('#ok');
  }
}

/**
 * 안내 인물의 표정 그림 (public/art/ui/guide_<기사>_<표정>.webp): 처음 고른 기사 넷에게만 있다. 없거나 못 받으면 카드에 쓰는 얼굴 그림 그대로.
 * 튜토리얼을 시작할 때 세 장을 미리 받아 둔다 (한 장 10 KB 남짓) — 줄이 바뀔 때 얼굴이 늦게 따라오지 않게
 */
const moodPic = (me: string, mood: TutMood): string => UI['guide_' + me.slice(2) + '_' + mood] ?? '';
const moodOk = new Set<string>();
function warmMoods(me: string): void {
  for (const m of ['talk', 'wow', 'cheer'] as const) {
    const u = moodPic(me, m);
    if (!u || moodOk.has(u)) continue;
    const im = new Image();
    im.onload = () => { moodOk.add(u); if (active) setFace(); };
    im.src = u;
  }
}
/** 지금 단계의 표정으로 얼굴을 바꾼다 (다 받은 그림만 — 아니면 지금 얼굴 그대로) */
function setFace(): void {
  const img = root?.querySelector<HTMLImageElement>('.tut-say > img');
  if (!img || !step) return;
  const u = moodPic(root!.dataset.me ?? '', tutMood(step));
  if (u && moodOk.has(u) && img.getAttribute('src') !== u) img.src = u;
}
/** 단계가 넘어갈 때의 짧은 소리 (public/sfx/tut_step.mp3). 누른 단추의 소리를 끊지 않게 조금 늦게 낸다 (sfx.ts 는 누르는 소리 뒤 0.16초 안의 다른 소리에 자리를 내준다) */
function stepSfx(name: 'tut_step' | 'tut_done'): void {
  window.setTimeout(() => { if (name === 'tut_done' || active) G.d.sfx(name); }, name === 'tut_done' ? 240 : 190);
}

/**
 * 기사 넷이 큰 고비의 다섯 줄만 소리 내어 말한다 (public/voice/<기사>_<줄>.mp3 — 단계 소리가 난 조금 뒤). 단계가 바뀌면 · 건너뛰면 · 끝나면 그친다.
 * 화면이 잠깐 비켰다가 같은 단계로 돌아온 것에는 되풀이하지 않는다
 */
const VOICED: Partial<Record<TutStep, string>> = { tabGacha: 'hello', revealOk: 'friends', go: 'go', ult: 'ult', nextStage: 'bye', next: 'bye' };
const voiceName = (k: TutStep): string => (VOICED[k] ? (root?.dataset.me ?? '').slice(2) + '_' + VOICED[k] : '');

/** 코드로 그린 손가락: 손 그림 (public/art/ui/hand.webp) 을 다 받으면 그것으로 바꾼다 — 못 받으면 이대로 */
const FINGER ='<svg viewBox="0 0 48 60" aria-hidden="true"><path d="M19 4c3 0 5 2 5 5v17l12 3c4 1 6 4 6 8l-2 12c-1 5-4 8-9 8H21c-4 0-6-2-8-5L5 38c-2-3 0-7 4-6l5 3V9c0-3 2-5 5-5z" fill="#fffaf0" stroke="#5a3a12" stroke-width="3.2" stroke-linejoin="round"/><path d="M24 27v9M31 29v8" fill="none" stroke="#5a3a12" stroke-width="2.4" stroke-linecap="round" opacity=".45"/></svg>';
function build(): HTMLElement {
  const me = G.s.starter && CHAR[G.s.starter] ? G.s.starter : 'k_fire';
  const el = document.createElement('div');
  el.id = 'tut';
  el.className = 'tut off';
  el.innerHTML = `<i class="tut-b"></i><i class="tut-b"></i><i class="tut-b"></i><i class="tut-b"></i><i class="tut-b mid"></i><i class="tut-hole"></i><i class="tut-finger"><i>${FINGER}</i></i>
    <div class="tut-say" role="status" aria-live="polite"><img alt="" src="${faceOf(me)}" /><div class="tut-t"><b>${esc(CHAR[me].name)}</b><p></p></div>
      <div class="tut-btns"><button class="btn gold" id="tutNext" type="button">다음</button><button class="mini" id="tutSkip" type="button">건너뛰기</button></div></div>`;
  el.dataset.me = me;
  if (UI.hand) {
    const hand = new Image();
    hand.alt = '';
    hand.onload = () => { el.querySelector('.tut-finger > i')?.replaceChildren(hand); };
    hand.src = UI.hand;
  }
  el.querySelector<HTMLElement>('#tutSkip')!.onclick = skipTut;
  el.querySelector<HTMLElement>('#tutNext')!.onclick = () => { if (step === 'reward') rewardSeen = true; G.d.sfx('button'); tick(); };
  document.body.appendChild(el);
  return el;
}
const rectOf = (t: HTMLElement | Box): Box => { if (!(t instanceof HTMLElement)) return t; const r = t.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
/** 가림막 · 구멍 · 손가락 · 말풍선을 그 자리에 맞춘다 (같은 자리면 다시 그리지 않는다) */
function place(): void {
  if (!root || !step || !target) return;
  const W = innerWidth, H = innerHeight, pad = 5;
  const r0 = rectOf(target);
  if (r0.w < 2 || r0.h < 2) return;
  const x = Math.max(2, r0.x - pad), y = Math.max(2, r0.y - pad);
  const w = Math.min(W - 2, r0.x + r0.w + pad) - x, h = Math.min(H - 2, r0.y + r0.h + pad) - y;
  const key = [step, Math.round(x), Math.round(y), Math.round(w), Math.round(h), W, H].join(',');
  if (key === drawn) return;
  drawn = key;
  const px = (el: HTMLElement, b: Box): void => { el.style.left = b.x + 'px'; el.style.top = b.y + 'px'; el.style.width = Math.max(0, b.w) + 'px'; el.style.height = Math.max(0, b.h) + 'px'; };
  const bs = root.querySelectorAll<HTMLElement>('.tut-b');
  px(bs[0], { x: 0, y: 0, w: W, h: y });
  px(bs[1], { x: 0, y: y + h, w: W, h: H - y - h });
  px(bs[2], { x: 0, y, w: x, h });
  px(bs[3], { x: x + w, y, w: W - x - w, h });
  // 설명 단계는 구멍 안도 눌리지 않는다 (말풍선의 '다음' 으로 넘긴다)
  px(bs[4], TUT_INFO.has(step) ? { x, y, w, h } : { x: 0, y: 0, w: 0, h: 0 });
  px(root.querySelector<HTMLElement>('.tut-hole')!, { x, y, w, h });
  // 말풍선: 구멍이 화면 위쪽이면 아래에, 아래쪽이면 위에 (손가락이 그 사이에 선다)
  const say = root.querySelector<HTMLElement>('.tut-say')!;
  const sh = say.offsetHeight, gap = 58;
  let below = y + h / 2 < H * 0.5;
  // 구멍이 커서 손가락과 말풍선이 다 들어갈 틈이 없으면 손가락을 빼고 가장자리에 붙인다
  const room = below ? H - (y + h) : y;
  let tight = room < sh + gap + 6;
  let top = Math.min(H - sh - 8, Math.max(8, below ? y + h + (tight ? 8 : gap) : y - sh - (tight ? 8 : gap)));
  // 창 안의 단추를 짚을 때는 말풍선을 창 밖에 둔다 (뽑은 동료 · 받은 보상을 가리지 않게). 창 밖에 자리가 없으면 위의 자리 그대로
  const pr = target instanceof HTMLElement ? target.closest('.pop')?.getBoundingClientRect() : undefined;
  if (pr && H - pr.bottom >= sh + 14) { top = pr.bottom + 6; below = true; tight = H - (y + h) < 56; }
  else if (pr && pr.top >= sh + 14) { top = pr.top - sh - 6; below = false; tight = y < 56; }
  // 창이 화면을 다 차지하면 (좁은 폰) 구멍에서 먼 쪽 가장자리로 — 구멍 둘레의 내용이 보이게. 손가락은 구멍 곁에 그대로
  else if (pr && !below && y - gap >= sh + 16) top = 8;
  else if (pr && below && H - (y + h) - gap >= sh + 16) top = H - sh - 8;
  say.style.top = top + 'px';
  const fg = root.querySelector<HTMLElement>('.tut-finger')!;
  // 손가락: 말풍선 쪽 구멍 곁에. 거기서 말풍선과 겹치거나 화면 밖이면 반대쪽, 그래도 안 되면 뺀다
  const fits = (fy: number): boolean => fy >= 0 && fy + 52 <= H && (fy + 52 <= top || fy >= top + sh);
  const under = y + h + 2, over = y - 54;
  const side = !tight && fits(below ? under : over) ? below : fits(below ? over : under) ? !below : null;
  fg.classList.toggle('hidden', side === null);
  fg.classList.toggle('down', side === false);
  fg.style.left = Math.min(W - 46, Math.max(4, x + w / 2 - 18)) + 'px';
  fg.style.top = (side === false ? over : under) + 'px';
}
function show(on: boolean): void { root?.classList.toggle('off', !on); if (!on) drawn = ''; }

/** 짚은 곳이 화면 밖이거나 다른 것에 가려 있으면 보이는 곳으로 끌어온다 (가림막이 손으로 넘기는 것도 막으므로) */
function reveal(t: HTMLElement): void {
  const r = t.getBoundingClientRect();
  const top = document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2).find((e) => !root?.contains(e));
  if (top && t.contains(top)) return;
  if (performance.now() - scrollAt < 400) return;
  scrollAt = performance.now();
  t.scrollIntoView({ block: 'center', inline: 'center' });
}

function tick(): void {
  // 뜻밖의 오류가 나도 게임을 붙잡지 않는다: 조용히 물러난다
  try { tickOnce(); } catch { endTut(false); }
}
function tickOnce(): void {
  if (!active || !root) return;
  const now = performance.now();
  // 한 명을 넣었으면 남은 자리는 대신 채운다 (세 번 더 시키지 않는다)
  if (placed && !filling && !filled && !G.busy) {
    filling = true;
    const had = canFill();
    void NAV.fill().catch(() => undefined).then(() => { filling = false; filled = true; if (active && had) showToast('남은 자리는 든든한 동료로 채웠어요', 2000); });
  }
  // 서버 답 · 소환 연출을 기다리는 동안에는 비켜 있는다
  const hold = G.busy || filling || document.body.classList.contains('hold') || (!inBattle() && !q('#cutin')?.classList.contains('hidden'));
  const n = hold ? null : tutNext(world());
  if (n === 'abort') return endTut(false);
  if (n !== step) {
    step = n; missAt = 0; drawn = '';
    root.dataset.step = n ?? '';
    if (n) {
      // 누른 횟수는 다른 단계로 넘어갔을 때만 다시 센다 (서버 답을 기다리느라 잠깐 비켰다 같은 곳으로 돌아온 것은 이어서 센다)
      if (n !== lastStep) { tries = 0; if (lastStep) stepSfx('tut_step'); lastStep = n; if (VOICED[n]) guideVoice.say(voiceName(n), 420); else guideVoice.stop(); }
      root.querySelector('.tut-say p')!.textContent = n === 'tabAdv' && won ? '이제 모험으로 돌아가자.' : TUT_LINE[n];
      setFace();
      root.classList.toggle('tut-info', TUT_INFO.has(n));
    }
  }
  if (!step) { target = null; return show(false); }
  const found = find(step);
  // 있어도 보이지 않는 것 (크기가 없다) 은 없는 것으로 친다
  const t = found instanceof HTMLElement && found.getBoundingClientRect().width < 2 ? null : found;
  if (!t) {
    target = null; show(false);
    if (!missAt) missAt = now;
    if (now - missAt > 6000) endTut(false);
    return;
  }
  // 같은 곳을 세 번 눌러도 넘어가지 않는다 (서버가 받아 주지 않는다): 붙잡아 두지 않고 물러난다
  if (tries >= 3 && now - lastTap > 1500) return endTut(false);
  missAt = 0;
  target = t;
  // 지금 짚는 요소에 표시를 단다 (화면 스모크 테스트가 '넣을 동료' 처럼 그때그때 달라지는 곳을 찾을 때 쓴다)
  if (t instanceof HTMLElement && !t.hasAttribute('data-tut')) { for (const el of document.querySelectorAll('[data-tut]')) el.removeAttribute('data-tut'); t.setAttribute('data-tut', step); }
  if (t instanceof HTMLElement) reveal(t);
  show(true);
  place();
}
/** 그림이 움직이는 동안 (창이 튀어나옴 · 목록이 밀림) 구멍이 따라간다 */
function follow(): void {
  if (!active) return;
  if (step && target && !(target instanceof HTMLElement && !target.isConnected)) place();
  raf = requestAnimationFrame(follow);
}
function onTap(e: Event): void {
  if (!active || !step || !(target instanceof HTMLElement)) return;
  const t = e.target as Node;
  if (root?.contains(t) || !target.contains(t)) return;
  tries++; lastTap = performance.now();
  if (step === 'bench') placed = true;
  // 끝까지 따라왔다: 짧은 축하 소리 (건너뛰기에는 없다)
  if (TUT_LAST.has(step) || (replay && step === 'ok')) { endTut(true); stepSfx('tut_done'); }
}

/** 끝낸다. done = 다 했거나 건너뛰었다 (이 기기에 적어 다시 나오지 않는다) · 아니면 이번에만 물러난다 */
function endTut(done: boolean): void {
  if (!active) return;
  active = false; TUT.on = false;
  guideVoice.stop();
  if (done) setTutDone(true);
  clearInterval(timer); cancelAnimationFrame(raf);
  document.removeEventListener('click', onTap, true);
  root?.remove(); root = null; step = null; target = null;
  for (const el of document.querySelectorAll('[data-tut]')) el.removeAttribute('data-tut');
}
/** 건너뛰기: 다시 나오지 않는다. 첫 뽑기 · 편성 전이었다면 전처럼 대신 해 준다 (무료 10번을 뽑고 팀을 채운다) */
function skipTut(): void {
  const pre = !replay && !won && !inBattle() && !fightBusy() && popKind() === 'none' && (!G.s.free10 || canFill());
  G.d.sfx('ui_close');
  endTut(true);
  if (pre) void NAV.welcome();
}
export const tutOn = (): boolean => active;
/**
 * 튜토리얼을 시작한다 (시작했으면 true). force = 설정의 '튜토리얼 다시 보기' — 이미 1-1 을 깬 계정은 뽑기 · 편성을 지나 1-1 전투부터 다시 본다.
 * 저절로 뜨는 조건은 src/tut.ts 의 tutWanted (이 기기에서 끝내지 않았고 1-1 을 깨지 않은 계정 · 테스트 모드는 &tut=1 일 때만)
 */
export function startTut(force = false): boolean {
  const cleared = G.s.stars[0] > 0;
  if (active || !G.s.starter || inBattle() || fightBusy()) return false;
  if (!force && !tutWanted({ done: tutDone(), cleared, local: LOCAL_MODE, flag: params.get('tut') === '1', running: active })) return false;
  active = true; TUT.on = true; replay = cleared;
  won = rewardSeen = placed = filling = filled = false;
  step = null; lastStep = null; target = null; tries = 0; missAt = 0; drawn = '';
  root = build();
  warmMoods(root.dataset.me ?? '');
  guideVoice.warm((['tabGacha', 'revealOk', 'go', 'ult', 'next'] as const).map(voiceName));
  // 말풍선의 글자를 미리 받아 둔다 (드문 글자는 따로 받는 글꼴 파일에 있다 — 첫 줄이 늦게 바뀌지 않게)
  void document.fonts?.load("15px 'Jua Rest'", Object.values(TUT_LINE).join('')).catch(() => undefined);
  document.addEventListener('click', onTap, true);
  timer = window.setInterval(tick, 100);
  raf = requestAnimationFrame(follow);
  tick();
  return true;
}
