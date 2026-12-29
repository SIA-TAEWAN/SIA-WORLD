/**
 * 화면 (HTML): 덱 짜기 · 준비 · 전투 · 강화 고르기 · 결과 · 유닛 고르기 · 다시 보기. 전장 그림은 board/scene.ts, 규칙은 _shared/hduel.
 * 판의 입력은 모두 log 에 쌓았다가 끝날 때 서버(hduel-finish)에 보낸다.
 * 다시 보기 (끝난 내 판을 같은 규칙 코드로 다시 돌려 본다)는 보기만 한다: 아래 '다시 보기' 구역은 기록하는 함수를 하나도 부르지 않고,
 * 기록하는 함수들은 다시 보는 중이면 첫 줄에서 돌아간다 (tests/replay.test.ts 가 둘 다 지킨다).
 * 연습 판 (손잡고 따라 하는 첫 판) 은 이 기기에서만 도는 판이다: 서버에 판을 만들지도 끝을 보내지도 않는다 ('연습 판' 구역 · tests/lesson.test.ts).
 */
import { BOOST, ELEMS, ELEM_NAME, HDUEL_RULES, K, PAIR, PAIR_NOTE, ROLE, STRONG, UNIT, UNITS, edge, starMul, type Elem, type OppKind } from '../../../../supabase/functions/_shared/hduel/data.ts';
import { RuleError, applyInput, canSummon, newMatch, previewRound, type Input, type Match } from '../../../../supabase/functions/_shared/hduel/match.ts';
import { missionView, rowText, type MissionRow } from '../../../../supabase/functions/_shared/missions.ts';
import { MISSIONS } from '../../../../supabase/functions/_shared/hduel/missions.ts';
import { createMissionStore, ensureMissionsCss, missionsHtml, renderHomeMissions } from '../../../../shared/missions-ui.js';
import { ApiError, type Finished, type HduelApi, type Person, type Profile, type Started } from '../net/api';
import { ReplayFeeder, canReplay, type ReplayData, type ReplayRow, type ReplayStep } from '../replay';
import type { BoardApi } from '../board/scene';
import { LESSON, LESSON_STEPS, lessonDeck, lessonRun, offerLesson, pairOf, placeHint, plainMove, prepStep, type LessonSeen } from '../lesson';
import { damageRows, shownRound } from '../hud';
import { params } from '../net/local';
import { GUIDE, createCoach, type Box, type Pt, type Spot } from './coach';
import type { Voice } from '../voice';
import { ELEM_CSS, ICON, awakenArt, elemIcon, faceOf, fieldOf, tintCss } from '../board/looks';

/**
 * 전장 그림 (Phaser) 은 처음 화면에 넣지 않고 따로 받는다: 덱 화면이 먼저 뜬다. warmBoard 가 한가할 때 미리 받아 둔다.
 * 그래서 board/scene.ts 밖에서는 phaser 도, games/idle/src/battle/rig.ts 도 가져오지 않는다 (타입만).
 */
const loadScene = (): Promise<typeof import('../board/scene')> => import('../board/scene');
function warmBoard(): void {
  const go = (): void => { void loadScene().catch(() => undefined); };
  const idle = (window as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  if (idle) idle(go, { timeout: 4000 }); else window.setTimeout(go, 1500);
}

export interface UiOptions { api: HduelApi; profile: Profile; missions: unknown; sfx(name: string): void; /** 이 판에 나오는 유닛들의 기술 소리를 미리 받는다 */ warmSkills(units: string[]): void; /** 안내의 말소리 (off = 목소리만 꺼 두었나) */ voice(off: () => boolean): Voice; openSound(): void; openRanking(): void; bgm(scene: 'main' | 'boss'): void; needLogin(): void }
type MissionView = Parameters<typeof missionsHtml>[0];

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const OPP_NAME: Record<OppKind, string> = { easy: 'AI 쉬움 (연습)', normal: 'AI 보통', hard: 'AI 어려움', saved: '다른 사람의 덱', friend: '고른 사람의 덱', tower: '도전의 탑' };
const OPP_ICON: Record<OppKind, string> = { easy: 'ghost', normal: 'skill', hard: 'dungeon', saved: 'rank', friend: 'party', tower: 'tower' };
/** 첫 화면의 상대 카드: 이름 · 한 줄 (탑 · 고른 사람은 그릴 때 채운다) */
const OPP_CARD: [OppKind, string, string][] = [['easy', 'AI 쉬움', '연습'], ['normal', 'AI 보통', '기본'], ['hard', 'AI 어려움', `상대 마나 +${K.ai.hard.mana}`], ['tower', '도전의 탑', ''], ['saved', '랜덤 상대', '점수 +20 / −10'], ['friend', '상대 고르기', '점수 그대로']];
/** 창 제목 (금빛 이름판 + 아이콘) */
const title = (text: string, ic = ''): string => `<h2 class="ttl">${ic ? `<img alt="" src="${ICON[ic]}" />` : ''}<span>${text}</span></h2>`;
/** 판 화면 · 다시 보기 목록에 쓰는 상대 이름 */
const oppLabel = (kind: OppKind, level: number, name: string): string => (kind === 'tower' ? `탑 ${level}단계` : name || OPP_NAME[kind]);
/** 다시 보는 중인 판: 기록에서 다시 만든 판(feed.match)을 그린다. back = 나갈 때 돌아갈 곳 */
interface Watching { data: ReplayData; feed: ReplayFeeder; back: () => void; paused: boolean; timer: number; todo: (() => void) | null; todoMs: number; todoFixed: boolean; cheer: number }
const FAILS: Record<string, string> = {
  'game closed': '지금은 닫혀 있는 게임이에요', 'bad deck': '덱을 다시 골라 주세요', 'no opponent': '아직 겨룰 다른 사람의 덱이 없어요. AI 와 먼저 겨뤄 보세요',
  'old rules': '새 버전이 나왔어요. 새로 고침해 주세요', 'already finished': '이미 끝난 판이에요', 'too late': '너무 오래된 판이라 기록되지 않았어요',
};

let toastT = 0;
export function showToast(html: string, ms = 1800): void {
  const t = $('toast');
  t.innerHTML = html;
  t.classList.add('show');
  window.clearTimeout(toastT);
  toastT = window.setTimeout(() => t.classList.remove('show'), ms);
}
/** 합칠 수 있는 같은 유닛 · 같은 ★ 이 판에 둘 있나 */
const canMerge = (b: ({ u: string; s: number } | null)[]): boolean => { const seen = new Set<string>(); for (const c of b) { if (!c || c.s >= K.maxStar) continue; const k = `${c.u}:${c.s}`; if (seen.has(k)) return true; seen.add(k); } return false; };
const elDot = (e: Elem): string => {
  const icon = elemIcon(e);
  return icon ? `<img class="eldot" alt="${ELEM_NAME[e]}" src="${icon}" />` : `<span class="eldot" style="--el:${ELEM_CSS[e]}" aria-label="${ELEM_NAME[e]}">${ELEM_NAME[e][0]}</span>`;
};
/** 숙련 메달: 그 유닛으로 이긴 판 수가 K.mastery 를 넘을 때마다 동 · 은 · 금 */
let masteryOf: (unit: string) => number = () => 0;
const medal = (unit: string): string => {
  const lv = K.mastery.filter((n) => masteryOf(unit) >= n).length;
  return lv ? `<img class="medal" alt="숙련 ${lv}단계" src="${ICON[`medal_${lv}`]}" />` : '';
};
function card(unit: string, extra = '', cls = ''): string {
  const u = UNIT[unit];
  const face = faceOf(unit);
  const tint = tintCss(unit);
  const wash = tint ? `<i class="wash" style="background:${tint};-webkit-mask-image:url('${face}');mask-image:url('${face}')"></i>` : '';
  return `<button type="button" class="ucard ${cls}" data-u="${unit}" style="--el:${ELEM_CSS[u.elem]}"><span class="pic"><img alt="" src="${face}" />${wash}</span><span class="el">${elDot(u.elem)}</span>${medal(unit)}${extra}<span class="nm">${u.name}</span></button>`;
}

export function startUi(o: UiOptions): void {
  const { api, sfx } = o;
  let profile = o.profile;
  let deck = profile.deck.slice();
  let sel = -1;
  /** 덱에 넣으려고 고른 유닛 (덱 화면: 이제 바꿀 자리를 누를 차례) */
  let adding = '';
  let opp: OppKind = 'normal';
  /** '고른 사람의 덱' 의 상대 */
  let target: Person | null = null;
  masteryOf = (u) => profile.mastery[u] ?? 0;
  let match: Match | null = null;
  let run: Started | null = null;
  let log: Input[] = [];
  let speed = 2;
  let busy = false;
  /** 다시 보는 중 (null = 아님). 켜져 있는 동안 기록하는 함수들은 첫 줄에서 돌아간다: 보기만 한다 */
  let replay: Watching | null = null;
  /** 연습 판 (null = 아님): 이 기기에서만 도는 판. guided = 손잡고 따라 하는 중 (첫 라운드) · cheer = 응원 안내 (0 아직 · 1 기다리는 중 · 2 지남) */
  let tutor: (LessonSeen & { guided: boolean; cheer: 0 | 1 | 2 }) | null = null;
  /** 다음에 시작하는 판은 연습 판 (startLesson 이 켜고 startMatch 가 읽으며 끈다) */
  let wantLesson = false;
  const overlay = $('overlay');

  // 보내지 못한 판 끝 기록: 다음 판을 시작하기 전에 다시 보낸다 (저장된 덱 대결은 끝내지 않고 새 판을 시작하면 진 것으로 치므로)
  const PENDING = 'sia:hduel:pending';
  const keep = (r: Started | null, l: Input[] = []): void => {
    if (replay) return;
    if (api.kind !== 'supabase') return;
    try { if (r) localStorage.setItem(PENDING, JSON.stringify({ run: r, log: l })); else localStorage.removeItem(PENDING); } catch { /* 저장 못 해도 판은 이어 간다 */ }
  };
  /** 보관한 기록을 보낸다. 더 보낼 것이 없으면 true (연결 문제로 못 보냈으면 false) */
  async function flush(): Promise<boolean> {
    if (replay) return false;
    if (api.kind !== 'supabase') return true;
    let saved: { run: Started; log: Input[] } | null = null;
    try { saved = JSON.parse(localStorage.getItem(PENDING) ?? 'null'); } catch { saved = null; }
    if (!saved?.run?.run || !Array.isArray(saved.log)) { keep(null); return true; }
    try { profile = (await api.finish(saved.run, saved.log)).profile; } catch (e) { if (!(e instanceof ApiError)) return false; }
    keep(null);
    return true;
  }

  ensureMissionsCss();
  const misText = (m: MissionRow) => rowText(MISSIONS, m);
  const mis = createMissionStore({
    fetch: () => api.missions() as Promise<MissionView>,
    empty: (day: string) => missionView(MISSIONS, day, {}, [], false, 0, 0, []) as MissionView,
    onUpdate: () => renderHome(),
  });
  mis.set(o.missions as MissionView | null);

  for (const im of document.querySelectorAll<HTMLImageElement>('img[data-icon]')) im.src = ICON[im.dataset.icon!];
  $<HTMLImageElement>('coinIcon').src = ICON.happycoin;
  $<HTMLImageElement>('soundIcon').src = ICON.settings;
  $<HTMLImageElement>('manaIcon').src = ICON.orb;
  $('soundBtn').addEventListener('click', () => { sfx('button'); o.openSound(); });
  $('rankBtn').addEventListener('click', () => { sfx('button'); o.openRanking(); });

  const fail = (e: unknown): void => {
    if (e instanceof ApiError && e.message === 'need login') return o.needLogin();
    showToast(e instanceof ApiError ? FAILS[e.message] ?? '처리하지 못했어요' : '연결이 불안정해요. 잠시 뒤에 다시 해 주세요', 2600);
  };
  const pop = (html: string, onClick?: (t: HTMLElement) => void, dismiss = false): void => {
    // 닫아도 되는 창에는 오른쪽 위에 닫기 단추가 붙는다 (바깥을 눌러도 닫힌다)
    overlay.innerHTML = `<div class="pop panel">${dismiss ? '<button class="xbtn" data-close type="button" aria-label="닫기"></button>' : ''}<div class="popin">${html}</div></div>`;
    overlay.classList.remove('hidden');
    overlay.onclick = (ev) => {
      const t = ev.target as HTMLElement;
      if (t === overlay || t.closest('[data-close]')) { if (dismiss) { sfx('button'); closePop(); } return; }
      onClick?.(t);
    };
  };
  const calm = (): boolean => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  /** 색종이 (이긴 판): 화면 위에서 흩날리다 스스로 사라진다 */
  function confetti(n = 34): void {
    if (calm()) return;
    const box = document.createElement('div');
    box.className = 'confetti';
    const colors = ['#ffd766', '#7fd4ff', '#ff8fa3', '#7de08a', '#c9a6ff', '#ffffff'];
    for (let i = 0; i < n; i++) {
      const c = document.createElement('i');
      c.style.cssText = `left:${Math.random() * 100}%;background:${colors[i % colors.length]};--dx:${(Math.random() - 0.5) * 120}px;--r:${(Math.random() - 0.5) * 900}deg;animation-delay:${Math.random() * 0.5}s;animation-duration:${1.5 + Math.random() * 0.9}s`;
      box.appendChild(c);
    }
    document.body.appendChild(box);
    window.setTimeout(() => box.remove(), 3200);
  }
  /** 숫자가 from → to 로 올라간다 (화면 글자만) */
  function countUp(el: HTMLElement | null, from: number, to: number, ms = 800): void {
    if (!el) return;
    if (calm() || from === to) { el.textContent = to.toLocaleString('ko-KR'); return; }
    const t0 = performance.now();
    const tick = (now: number): void => {
      if (!el.isConnected) return;
      const k = Math.min(1, (now - t0) / ms);
      el.textContent = Math.round(from + (to - from) * (1 - (1 - k) * (1 - k))).toLocaleString('ko-KR');
      if (k < 1) requestAnimationFrame(tick);
    };
    el.textContent = from.toLocaleString('ko-KR');
    requestAnimationFrame(tick);
  }
  /** 라운드 결과를 전장 위에 크게 (sub = 그 아래 작은 한 줄). w = 2 는 전투 시작 알림: big 을 크게 쓴다 */
  function roundBanner(w: number, sub = '', big = ''): void {
    const el = document.createElement('div');
    el.className = `rbanner ${w === 0 ? 'win' : w === 1 ? 'lose' : w === 2 ? 'go' : ''}`;
    el.innerHTML = `<i></i><b>${big || (w === 0 ? '라운드 승리!' : w === 1 ? '라운드 패배' : '무승부')}</b>${sub ? `<em>${sub}</em>` : ''}`;
    for (const old of $('stage').querySelectorAll('.rbanner')) old.remove();
    $('stage').appendChild(el);
    window.setTimeout(() => el.remove(), 1150);
  }
  // 이 기기에만 두는 화면 기억: 게임 방법을 봤는지 · 응원을 써 봤는지 · 새로 얻어 아직 안 본 유닛 · 연습 판을 끝냈거나 건너뛰었는지 (판의 기록 · 보상과는 상관없다)
  const UI_KEY = 'sia:hduel:ui';
  const uiMem: { help?: boolean; cheer?: boolean; fresh?: string[]; tutor?: boolean; mute?: boolean } = (() => {
    try { const v: unknown = JSON.parse(localStorage.getItem(UI_KEY) ?? '{}'); return v && typeof v === 'object' ? v as { help?: boolean; cheer?: boolean; fresh?: string[]; tutor?: boolean } : {}; } catch { return {}; }
  })();
  const saveUi = (): void => { try { localStorage.setItem(UI_KEY, JSON.stringify(uiMem)); } catch { /* 저장 못 해도 화면은 그대로 */ } };
  const freshUnits = (): string[] => (Array.isArray(uiMem.fresh) ? uiMem.fresh.filter((u) => profile.units.includes(u)) : []);
  /** 새로 얻은 유닛: 덱 메뉴에 빨간 점 · 카드에 NEW 를 붙이고, 그림을 크게 한 번 보여 준다 */
  function gotUnits(had: string[]): void {
    const got = profile.units.filter((u) => !had.includes(u) && UNIT[u]);
    if (!got.length) return;
    uiMem.fresh = [...new Set([...freshUnits(), ...got])];
    saveUi();
    got.forEach((unit, i) => window.setTimeout(() => {
      const u = UNIT[unit];
      const el = document.createElement('div');
      el.className = 'awaken got';
      el.style.setProperty('--el', ELEM_CSS[u.elem]);
      el.innerHTML = `<i></i><img alt="" src="${faceOf(unit)}" /><b>새 유닛!</b><span>${esc(u.name)} · ${ROLE[u.role].name}</span>`;
      document.body.appendChild(el);
      window.setTimeout(() => el.remove(), 1700);
    }, i * 1500));
  }
  /** 게임 방법 · 상성표 (첫 화면의 '게임 방법'). 처음 온 사람에게는 단추에 빨간 점이 붙어 있다 */
  function showHelp(tab = 'how'): void {
    if (!uiMem.help) { uiMem.help = true; saveUi(); renderHome(); }
    const seg = `<div class="seg helpseg"><button type="button" class="segb ${tab === 'how' ? 'on' : ''}" data-help="how">게임 방법</button><button type="button" class="segb ${tab === 'edge' ? 'on' : ''}" data-help="edge">상성표</button></div>`;
    const step = (ic: string, t: string, d: string): string => `<li><img alt="" src="${ICON[ic]}" /><span><b>${t}</b><small>${d}</small></span></li>`;
    const how = `<ol class="steps">${[
      step('guild', '1. 덱 5장', '가진 유닛 중 5장을 골라요. 같은 원소의 기사와 보스를 함께 넣으면 짝 효과가 켜져요.'),
      step('orb', '2. 소환하고 합치기', `마나 ${K.summonCost}로 덱의 유닛 하나가 무작위로 나와요. 같은 유닛 · 같은 ★ 둘을 끌어 합치면 ★이 올라요 (최대 ★${K.maxStar}).`),
      step('party', '3. 자리 잡기', '유닛을 끌어 옮겨요. 오른쪽 줄이 상대와 맞닿는 앞줄이에요. 튼튼한 유닛은 앞에, 쏘는 유닛은 뒤에 두세요.'),
      step('skill', '4. 상성', `유리한 원소를 치면 피해 +${K.edgeUp}%, 불리하면 −${K.edgeDown}%. 내 덱 카드의 ▲ · ▼ 가 상대 덱에 대한 유불리예요.`),
      step('cheer', '5. 전투와 응원', '준비 완료를 누르면 전투는 저절로 흘러가요. 응원은 라운드마다 한 번, 내 유닛을 회복시키고 기술을 앞당겨요.'),
      step('trophy', '6. 이기려면', `라운드를 지면 ♥ 하나를 잃어요. 상대의 ♥ ${K.hearts}개를 먼저 없애면 승리! 이기다 보면 새 유닛을 얻어요.`),
    ].join('')}</ol><button type="button" class="btn quiet" data-lesson="1" id="lessonAgain"><img alt="" src="${ICON.quest}" />연습 판 다시 하기</button>`;
    const edges = `<div class="etable"><div class="hd"><span>원소</span><span>강해요</span><span>약해요</span></div>${ELEMS.map((e) => `<div><span>${elDot(e)}${ELEM_NAME[e]}</span><span class="up">${STRONG[e].map(elDot).join('')}</span><span class="down">${ELEMS.filter((x) => STRONG[x].includes(e)).map(elDot).join('')}</span></div>`).join('')}</div><p><small>강한 원소를 치면 피해 +${K.edgeUp}%, 약한 원소를 치면 −${K.edgeDown}%</small></p>`;
    pop(`${title('게임 방법', 'quest')}${seg}${tab === 'edge' ? edges : how}`, (t) => {
      if (t.closest('[data-lesson]')) { closePop(); sfx('button'); return startLesson(); }
      const h = t.closest<HTMLElement>('[data-help]')?.dataset.help;
      if (!h || h === tab) return;
      sfx('button');
      showHelp(h);
      overlay.querySelector('.pop')?.classList.add('still');
    }, true);
  }
  /** 대결 시작을 누른 뒤: 상대를 찾는 동안과 찾은 뒤의 맞대결 화면 (그리기만) */
  function vsOpen(mine: string[], who: string, wait: string): { found(r: Started): void; close(): void } {
    const face = (u: string, i: number): string => `<span style="--el:${ELEM_CSS[UNIT[u].elem]};--i:${i}"><img alt="${UNIT[u].name}" src="${faceOf(u)}" /></span>`;
    const el = document.createElement('div');
    el.className = 'vsintro';
    el.innerHTML = `<div class="vrow opp"><small>${esc(who)}</small><span class="vfaces">${[0, 1, 2, 3, 4].map((i) => `<span class="q" style="--i:${i}">?</span>`).join('')}</span></div><b class="vmark">VS</b><div class="vrow me"><span class="vfaces">${mine.map(face).join('')}</span><small>나</small></div><p class="vnote">${wait}</p>`;
    document.body.appendChild(el);
    sfx('vs_search');
    let gone = false;
    const close = (): void => { if (gone) return; gone = true; el.classList.add('out'); window.setTimeout(() => el.remove(), 300); };
    return {
      found(r) {
        const row = el.querySelector<HTMLElement>('.vrow.opp')!;
        row.classList.add('found');
        el.classList.add('found');
        row.querySelector('small')!.textContent = oppLabel(r.kind, r.level, r.oppName);
        row.querySelector('.vfaces')!.innerHTML = r.oppDeck.map(face).join('');
        el.querySelector('.vnote')!.textContent = r.kind === 'saved' ? '랭킹 점수가 걸린 대결이에요' : r.kind === 'easy' ? '연습 판이에요. 기록되지 않아요' : `상대의 ♥ ${K.hearts}개를 먼저 없애면 승리!`;
        sfx('vs_hit|boss_appear');
      },
      close,
    };
  }
  const closePop = (): void => { overlay.classList.add('hidden'); overlay.innerHTML = ''; overlay.onclick = null; };

  // ---------- 덱 짜기 ----------
  function renderHome(): void {
    $('vSia').textContent = profile.siaCoins.toLocaleString('ko-KR');
    const pairs = (Object.keys(PAIR) as Elem[]).filter((e) => PAIR[e].every((u) => deck.includes(u)));
    const syn = pairs.map((e) => `<span class="chip on">${elDot(e)} ${PAIR_NOTE[e]}</span>`).join('');
    // 대결: 내 덱이 전장에 서 있고, 아래에서 상대를 눌러 고른다
    $('record').innerHTML = `<img alt="" src="${ICON.trophy}" />${profile.wins}승 · ${profile.rating.toLocaleString('ko-KR')}점`;
    $('heroTeam').innerHTML = deck.map((u) => `<img alt="${UNIT[u].name}" src="${faceOf(u)}" />`).join('');
    $('heroSyn').innerHTML = syn;
    const np = profile.nextPick;
    $('homeNote').classList.toggle('hidden', np === null);
    $('homeNote').innerHTML = np === null ? '' : `<img alt="" src="${ICON.party}" /><span>${np <= 0 ? '새 유닛을 고를 수 있어요!' : `<b>${np}승</b> 더 하면 새 유닛`}</span>`;
    $('opps').innerHTML = OPP_CARD.map(([k, name, note]) => {
      const nm = k === 'friend' && target ? esc(target.name) : name;
      const nt = k === 'tower' ? `${profile.tower + 1}단계` : note;
      return `<button type="button" class="oppc ${k === opp ? 'on' : ''}" role="radio" aria-checked="${k === opp}" data-k="${k}"><img alt="" src="${ICON[OPP_ICON[k]]}" /><b>${nm}</b><small>${nt}</small></button>`;
    }).join('');
    const firstTime = !uiMem.help && profile.wins === 0;
    $('helpBtn').classList.toggle('new', firstTime);
    $('helpBtn').innerHTML = `게임 방법${firstTime ? '<i class="dot"></i>' : ''}`;
    $('startOpp').textContent = opp === 'tower' ? `탑 ${profile.tower + 1}단계` : opp === 'friend' && target ? target.name : OPP_CARD.find((x) => x[0] === opp)![1];
    // 덱
    $('deckCount').textContent = `${deck.length}/${K.deck}`;
    $('deck').innerHTML = deck.map((u, i) => card(u, '', i === sel ? 'sel' : adding ? 'swap' : '')).join('');
    $('deckHint').textContent = adding ? `${UNIT[adding].name} 넣을 자리를 눌러요` : sel >= 0 ? '아래에서 새 유닛을 눌러요' : '아래 유닛을 눌러 덱을 바꿔요';
    $('deckHint').classList.toggle('now', !!adding || sel >= 0);
    $('synergy').innerHTML = syn || '<span class="chip off">같은 원소의 기사 + 보스 = 짝 효과</span>';
    const fresh = freshUnits();
    $('tabDeck').querySelector('.dot')?.remove();
    if (fresh.length) $('tabDeck').insertAdjacentHTML('beforeend', '<i class="dot"></i>');
    $('units').innerHTML = UNITS.map((u) => card(u.id, fresh.includes(u.id) ? '<span class="newb">NEW</span>' : '', !profile.units.includes(u.id) ? 'lock' : deck.includes(u.id) ? 'indeck' : u.id === adding ? 'sel' : '')).join('');
    $('unitCount').textContent = `${profile.units.length}/${UNITS.length}`;
    // 미션
    const mv = mis.today();
    renderHomeMissions($('homeMissions'), mv, misText);
    $('misEmpty').classList.toggle('hidden', !!mv);
  }
  /** 아래 메뉴: 대결 · 덱 · 미션 (랭킹 · 다시 보기는 창이 뜬다) */
  function setView(id: string): void {
    // 덱 화면을 보고 나가면 새 유닛 표시를 걷는다
    if (id !== 'vDeck' && !$('vDeck').classList.contains('hidden') && uiMem.fresh?.length) { uiMem.fresh = []; saveUi(); }
    for (const v of ['vDuel', 'vDeck', 'vMis']) $(v).classList.toggle('hidden', v !== id);
    for (const t of document.querySelectorAll<HTMLElement>('#tabs .tab')) t.classList.toggle('on', t.dataset.view === id);
    $('startRow').classList.toggle('hidden', id !== 'vDuel');
    sel = -1; adding = '';
    renderHome();
  }
  $('tabs').addEventListener('click', (ev) => {
    const v = (ev.target as HTMLElement).closest<HTMLElement>('.tab')?.dataset.view;
    if (v) { sfx('button'); setView(v); }
  });
  $('hero').addEventListener('click', () => { sfx('button'); setView('vDeck'); });
  $('helpBtn').addEventListener('click', () => { sfx('button'); showHelp(); });
  $('deck').addEventListener('click', (ev) => {
    const c = (ev.target as HTMLElement).closest<HTMLElement>('.ucard');
    if (!c) return;
    const i = deck.indexOf(c.dataset.u!);
    if (adding) { deck[i] = adding; adding = ''; sfx('enter'); return renderHome(); }
    sel = sel === i ? -1 : i;
    sfx('button');
    renderHome();
  });
  $('units').addEventListener('click', (ev) => {
    const c = (ev.target as HTMLElement).closest<HTMLElement>('.ucard');
    if (!c) return;
    const u = c.dataset.u!;
    sfx('button');
    if (uiMem.fresh?.includes(u)) { uiMem.fresh = uiMem.fresh.filter((x) => x !== u); saveUi(); renderHome(); }
    if (!profile.units.includes(u)) return showInfo(u, 1, '이기면 고를 수 있어요');
    if (deck.includes(u)) return showInfo(u, 1);
    // 바꿀 자리를 먼저 골라 두었으면 바로 바꾼다. 아니면 어떤 유닛인지 보여 주고 '덱에 넣기'
    if (sel < 0) return showInfo(u, 1, '', () => { adding = u; renderHome(); $('vDeck').scrollTop = 0; });
    deck[sel] = u; sel = -1;
    sfx('enter');
    renderHome();
  });
  $('opps').addEventListener('click', (ev) => {
    const k = (ev.target as HTMLElement).closest<HTMLElement>('.oppc')?.dataset.k as OppKind | undefined;
    if (!k) return;
    sfx('button');
    if (k === 'friend') return void pickPerson();
    opp = k;
    renderHome();
  });
  /** 겨룰 사람 고르기 (덱을 저장한 사람, 점수 높은 순) */
  async function pickPerson(): Promise<void> {
    pop(title('겨룰 사람', 'party') + '<p><small>불러오는 중…</small></p>', undefined, true);
    let people: Person[];
    try { people = await api.people(); } catch (e) { closePop(); return fail(e); }
    if (!people.length) { closePop(); return showToast(FAILS['no opponent'], 2600); }
    pop(`${title('겨룰 사람', 'party')}<div class="people">${people.map((p, i) => `<button type="button" class="opt" data-i="${i}"><i class="rk r${Math.min(i + 1, 4)}">${i + 1}</i><span><b>${esc(p.name)}</b><small>${p.rating.toLocaleString('ko-KR')}점</small></span><span class="faces">${p.deck.map((u) => `<img alt="" src="${faceOf(u)}" />`).join('')}</span></button>`).join('')}</div>`, (t) => {
      const b = t.closest<HTMLElement>('.opt');
      if (!b) return;
      target = people[Number(b.dataset.i)];
      opp = 'friend';
      closePop();
      renderHome();
    }, true);
  }
  $('startBtn').addEventListener('click', () => { void pressStart(); });

  /** 유닛 창. add 를 주면 아래에 '덱에 넣기' 가 붙는다 */
  function showInfo(unit: string, star: number, note = '', add?: () => void): void {
    const u = UNIT[unit];
    const r = ROLE[u.role];
    const mul = starMul(star);
    const weak = ELEMS.filter((e) => STRONG[e].includes(u.elem));
    const st = (icon: string, n: number | string, label: string) => `<span class="stat"><img alt="" src="${ICON[icon]}" /><small>${label}</small><b>${n}</b></span>`;
    const tint = tintCss(unit);
    const face = faceOf(unit);
    const wins = masteryOf(unit);
    const next = K.mastery.find((n) => n > wins);
    pop(`<div class="dhero" style="--el:${ELEM_CSS[u.elem]}"><span class="dpic"><img alt="" src="${face}" />${tint ? `<i class="wash" style="background:${tint};-webkit-mask-image:url('${face}');mask-image:url('${face}')"></i>` : ''}</span><h2>${elDot(u.elem)}<span>${u.name}</span></h2><span class="dsub"><i class="stars">${'★'.repeat(star)}</i><span class="rtag">${r.name}</span></span></div>`
      + `<div class="stats">${st('stat_vit', (r.hp * mul).toLocaleString('ko-KR'), '체력')}${st('stat_str', (r.atk * mul).toLocaleString('ko-KR'), '공격')}</div>`
      + `<div class="edges"><span class="edge up"><small>강해요</small>${STRONG[u.elem].map(elDot).join('')}</span><span class="edge down"><small>약해요</small>${weak.map(elDot).join('')}</span></div>`
      + `<div class="sk"><img alt="" src="${ICON.skill}" /><span><b>${star >= K.maxStar ? u.awaken : u.skill}</b>${star >= K.maxStar ? '' : `<small>${u.note}</small>`}</span></div>`
      + `<div class="sk"><span class="duo"><img alt="${UNIT[PAIR[u.elem][0]].name}" src="${faceOf(PAIR[u.elem][0])}" /><img alt="${UNIT[PAIR[u.elem][1]].name}" src="${faceOf(PAIR[u.elem][1])}" /></span><span><b>둘이 함께면</b><small>${PAIR_NOTE[u.elem]}</small></span></div>`
      + `${wins ? `<div class="sk">${medal(unit) || `<img class="medal off" alt="" src="${ICON.medal_1}" />`}<span><b>이 유닛으로 ${wins}승</b>${next ? `<small>다음 메달 ${next}승</small>` : ''}</span></div>` : ''}`
      + `${note ? `<p class="locknote"><img alt="" src="${ICON.lock}" />${note}</p>` : ''}${add ? '<button type="button" class="btn gold big" data-add="1">덱에 넣기</button>' : ''}`,
      (t) => { if (add && t.closest('[data-add]')) { closePop(); sfx('button'); add(); } }, true);
  }

  // ---------- 한 판 ----------
  /** 전장은 첫 판을 시작할 때 만든다 (그 전에는 Phaser 를 받지도 돌리지도 않는다) */
  let board: BoardApi | null = null;
  const makeBoard = async (): Promise<BoardApi> => board ??= (await loadScene()).createBoard($('stage'), {
    move: (from, to) => act(['m', from, to]),
    info: (cell) => { const c = replay ? null : match?.sides[0].board[cell]; if (c) { sfx('button'); showInfo(c.u, c.s); } },
    battleEnd: (cmd) => (replay ? repBattleEnd() : afterBattle(cmd)),
    progress: (tick, dealt) => { renderBattle(tick, dealt); if (replay) repProgress(tick); else lessonTick(tick); },
    sfx,
  });
  /** 덱 화면에서는 전장의 그리기를 재운다 (보이지 않는 캔버스를 1초에 60번 그리지 않게) */
  const show = (id: 'home' | 'match'): void => {
    $('home').classList.toggle('hidden', id !== 'home'); $('match').classList.toggle('hidden', id !== 'match');
    // 판 안의 알림은 위쪽에 띄운다 (아래의 소환 · 응원 버튼을 가리지 않게)
    $('toast').classList.toggle('top', id === 'match');
    if (id === 'match') board?.wake(); else board?.rest();
  };
  /** brk = 방금 하나 잃었다: 그 하트가 깨진다 */
  const hearts = (n: number, brk = false) => { const lost = K.hearts - Math.max(0, n); return '♥'.repeat(Math.max(0, n)) + (brk && lost > 0 ? '<s class="brk">♥</s>' : '') + `<s>${'♥'.repeat(brk && lost > 0 ? lost - 1 : lost)}</s>`; };

  async function startMatch(): Promise<void> {
    if (replay) return;
    // 연습 판: 정해진 덱 · 정해진 씨앗으로 이 기기에서만 돈다. 서버에 판을 만들지 않는다 (아래에서 api.start 를 건너뛴다)
    const lesson = wantLesson;
    wantLesson = false;
    if (busy) return;
    const mine = lesson ? lessonDeck() : deck;
    if (mine.length !== K.deck) return showToast('덱 5장을 채워 주세요');
    busy = true;
    sfx('enter');
    if (!lesson && opp === 'friend' && !target) { opp = 'normal'; renderHome(); }
    const vs = vsOpen(mine, lesson ? LESSON.oppName : $('startOpp').textContent ?? '', lesson ? '연습 판을 준비하는 중…' : opp === 'saved' ? '상대를 찾는 중…' : '대결을 준비하는 중…');
    try {
      // 전장 그림 모듈이 아직 없으면 (아주 느린 연결) 판을 시작하기 전에 받는다: 못 받으면 서버에 판을 만들지 않고 그만둔다
      try { await loadScene(); } catch { busy = false; vs.close(); return showToast('연결이 불안정해요. 잠시 뒤에 다시 해 주세요', 2600); }
      if (lesson) run = lessonRun();
      else {
        if (!(await flush())) throw new Error('network');
        run = await api.start(deck, opp, target?.id);
      }
      match = newMatch(run.seed, mine, run.oppDeck, run.kind, run.level);
      vs.found(run);
      const shown = performance.now();
      const b = await makeBoard();
      // 이 판의 두 덱 그림만 받는다 (모든 ★: 판 도중에 합쳐서 오른다). 다 받은 뒤에 준비 화면을 연다
      b.wake();
      // 배경: 상대 종류 · 탑 단계마다 다른 한 장 (그것만 받는다. 못 받으면 들판)
      const bg = fieldOf(run.kind, run.level);
      o.warmSkills([...mine, ...run.oppDeck]);
      await b.prepare([...mine, ...run.oppDeck], run.kind === 'tower', bg);
      b.setField(bg);
      // 상대를 알아볼 틈: 맞대결 화면을 잠깐 둔다 (그림을 받는 데 그만큼 걸렸으면 바로 넘어간다)
      await new Promise((ok) => window.setTimeout(ok, Math.max(0, (calm() ? 600 : 1100) - (performance.now() - shown))));
      fighting = false;
      log = [];
      mvp.clear();
      if (!lesson) profile.deck = deck.slice();
      tutor = lesson ? { guided: true, cheer: 0, placed: false, edge: false } : null;
      show('match');
      vs.close();
      o.bgm('boss');
      renderPrep();
      b.showPrep(match.sides[0].board);
      if (lesson) coach.show(lessonSpot);
    } catch (e) { vs.close(); fail(e); }
    busy = false;
  }
  /** 이 판에서 내 유닛이 준 피해 (결과 창의 MVP 에만 쓴다) */
  const mvp = new Map<string, number>();
  /** 입력 하나: 규칙에 넣고 기록한다 */
  function act(input: Input): void {
    if (replay) return;
    const m = match;
    if (!m || busy) return;
    const before = m.sides[0].board.map((c) => (c ? `${c.u}${c.s}` : ''));
    if (input[0] === 'r') {
      // 전투를 먼저 보여 준다 (지휘를 언제 쓰는지는 전투가 끝나야 정해진다). 입력은 afterBattle 이 넣는다
      let pre;
      try { pre = previewRound(m); } catch (e) { if (e instanceof RuleError) return; throw e; }
      fighting = true;
      sfx('boss_appear');
      $('prepUi').classList.add('hidden');
      $('battleUi').classList.remove('hidden');
      $<HTMLButtonElement>('cmdBtn').disabled = false;
      $('cmdText').textContent = '응원!';
      roundBanner(2, '전투 시작!', `라운드 ${m.round}`);
      // 응원을 아직 써 본 적이 없으면: 버튼이 빛나고 한 번 알려 준다
      $('cmdBtn').classList.toggle('pulse', !uiMem.cheer);
      if (!uiMem.cheer && m.round === 1 && !tutor?.guided) showToast('전투는 저절로 흘러가요 · 응원은 한 번!', 2600);
      renderEffects(pre.setup[0].boost, pre.setup[0].board.filter((c) => c).map((c) => c!.u));
      board?.setSpeed(speed);
      board?.playBattle(pre);
      coach.refresh();
      return;
    }
    // 연습 판의 '자리 잡기' 차례에 합치기가 아닌 옮기기를 했다: 해 본 것으로 친다 (화면의 안내만 넘어간다)
    const tried = !!tutor?.guided && input[0] === 'm' && prepStep(m, tutor) === 'place' && plainMove(m.sides[0].board, input[1], input[2]);
    try { applyInput(m, input); } catch (e) { if (e instanceof RuleError) return; throw e; }
    log.push(input);
    if (tried && tutor) tutor.placed = true;
    drawPrep(m, input, before);
    if (m.choice) chooseSummon();
    coach.refresh();
  }
  /** 판에 넣은 준비 입력 하나를 그린다 (before = 넣기 전 내 판). 판을 둘 때와 다시 볼 때 같이 쓴다: 그리기 · 소리만 */
  function drawPrep(m: Match, input: Input, before: string[]): void {
    const b = m.sides[0].board;
    const fresh = b.map((c, i) => (c && `${c.u}${c.s}` !== before[i] && input[0] !== 'm' ? i : -1)).filter((i) => i >= 0);
    const merged = input[0] === 'm' && b[input[2]] && before[input[2]] && `${b[input[2]]!.u}${b[input[2]]!.s}` !== before[input[1]] && b[input[1]] === null && before[input[2]] !== '';
    if (merged) { sfx('job_up'); fresh.push(input[2] as number); if (b[input[2] as number]!.s >= K.maxStar) awakenShow(b[input[2] as number]!.u); } else if (input[0] === 's' || input[0] === 'p') sfx('kill_pop');
    board?.showPrep(b, fresh);
    renderPrep();
  }
  let lastWinner = -1;
  /** 전투를 보여 주는 중 (준비 완료 입력은 아직 넣지 않았다) */
  let fighting = false;
  /** 진 다음 라운드: 마나 막대에 역전 마나를 한 번 띄운다 */
  let comebackPop = false;
  /** lost = 방금 ♥ 를 잃은 편 · justPlayed = 라운드 결과가 떠 있는 동안: 판은 이미 다음 라운드지만 방금 싸운 라운드의 숫자를 둔다 */
  function renderBars(lost = -1, justPlayed = false): void {
    const m = match!;
    $('roundText').textContent = `라운드 ${shownRound(m, justPlayed)}`;
    $('myHearts').innerHTML = hearts(m.sides[0].hearts, lost === 0);
    $('oppHearts').innerHTML = hearts(m.sides[1].hearts, lost === 1);
    // 마지막 ♥ 하나가 남은 편: 하트가 숨을 쉰다
    $('myHearts').classList.toggle('last', m.phase !== 'over' && m.sides[0].hearts === 1);
    $('oppHearts').classList.toggle('last', m.phase !== 'over' && m.sides[1].hearts === 1);
    if (lost === 0 || lost === 1) heartHit(lost);
  }
  /** ♥ 가 깎이는 순간 (그리기만): 전장이 덜컹하고 가장자리에 빛이 스친다 — 내 ♥ 는 붉게 · 세게, 상대 ♥ 는 금빛. 다시 보기에서는 떨림 없이 */
  function heartHit(side: number): void {
    const st = $('stage');
    for (const old of st.querySelectorAll('.hloss')) old.remove();
    const el = document.createElement('div');
    el.className = `hloss ${side === 0 ? 'me' : 'opp'}`;
    st.appendChild(el);
    const bar = $(side === 0 ? 'myHearts' : 'oppHearts');
    st.classList.remove('quake', 'quake2'); bar.classList.remove('hit');
    void st.offsetWidth; // 같은 연출을 잇달아 다시 돌리려고
    st.classList.add(side === 0 ? 'quake' : 'quake2'); bar.classList.add('hit');
    window.setTimeout(() => { el.remove(); st.classList.remove('quake', 'quake2'); bar.classList.remove('hit'); }, 720);
    if (side === 0 && !replay) { try { navigator.vibrate?.([60, 40, 90]); } catch { /* 떨림은 없어도 된다 */ } }
  }
  function renderPrep(): void {
    const m = match!;
    const me = m.sides[0];
    $('battleUi').classList.add('hidden');
    $('prepUi').classList.remove('hidden');
    renderBars();
    const oppElems = m.sides[1].deck.map((u) => UNIT[u].elem);
    const ob = m.sides[1].board;
    const last = m.round > 1 && ob.some((c) => c) // 상대가 지난 라운드에 세운 판 (앞줄이 왼쪽 = 우리 쪽)
      ? `<span class="mini9" aria-label="상대의 지난 판">${[0, 1, 2].map((r) => [2, 1, 0].map((c) => { const x = ob[r * 3 + c]; return x ? `<i style="--el:${ELEM_CSS[UNIT[x.u].elem]}"><img alt="${UNIT[x.u].name}" src="${faceOf(x.u)}" /><b>${x.s}</b></i>` : '<i></i>'; }).join('')).join('')}</span>` : '';
    $('oppBar').innerHTML = `<small class="vsl">상대</small><span class="whobox"><span class="who">${esc(oppLabel(m.kind, m.level, (replay ? replay.data.oppName : run?.oppName) ?? ''))}</span>${m.sides[1].boost ? `<span class="chip">${BOOST[m.sides[1].boost].name}</span>` : ''}</span><span class="faces">${m.sides[1].deck.map((u) => `<span style="--el:${ELEM_CSS[UNIT[u].elem]}"><img alt="${UNIT[u].name}" src="${faceOf(u)}" /></span>`).join('')}</span>${last}`;
    $('deckStrip').innerHTML = me.deck.map((u) => {
      const up = oppElems.filter((e) => edge(UNIT[u].elem, e) > 0).length;
      const down = oppElems.filter((e) => edge(UNIT[u].elem, e) < 0).length;
      return card(u, up > down ? `<span class="cnt up">▲${up}</span>` : down > up ? `<span class="cnt down">▼${down}</span>` : '');
    }).join('');
    const cap = K.manaBase + K.manaRound * K.rounds + 8;
    $('manaFill').style.width = `${Math.min(100, (me.mana / cap) * 100)}%`;
    $('manaText').textContent = String(me.mana);
    const mp = $('manaPlus');
    mp.classList.add('hidden');
    if (comebackPop) { comebackPop = false; mp.textContent = `+${K.comeback}`; void mp.offsetWidth; mp.classList.remove('hidden'); }
    const can = canSummon(m);
    // 다시 보는 중에는 소환 · 준비 완료를 누를 수 없다 (안내 글도 띄우지 않는다)
    const view = !!replay;
    const sb = $<HTMLButtonElement>('summonBtn');
    sb.disabled = !can || view;
    sb.innerHTML = `<span>소환</span><span class="cost"><img alt="마나" src="${ICON.orb}" />${K.summonCost}</span>`;
    const rb = $<HTMLButtonElement>('readyBtn');
    rb.disabled = view;
    rb.classList.toggle('gold', !can && !view);
    const full = me.board.every((c) => c);
    // 지금 할 일 한 줄: 강화를 고른 뒤 (3라운드부터) 에는 그 강화를 적어 둔다
    $('prepNote').textContent = me.boost ? `강화: ${BOOST[me.boost].name}${me.boostElem ? ` (${ELEM_NAME[me.boostElem]})` : ''} · ${BOOST[me.boost].note}` : view ? ''
      : !me.board.some((c) => c) ? '소환을 눌러 유닛을 불러요' : full && me.mana >= K.summonCost ? '칸이 가득 찼어요. 같은 유닛을 합쳐요' : canMerge(me.board) ? '같은 유닛끼리 끌어서 합쳐요 ★↑'
        : can ? '마나가 남았어요. 더 소환할 수 있어요' : '끌어서 자리 잡기 (오른쪽이 앞줄) → 준비 완료';
    sb.classList.toggle('pulse', !view && can && !me.board.some((c) => c));
  }
  $('summonBtn').addEventListener('click', () => act(['s']));
  $('readyBtn').addEventListener('click', () => {
    const m = match;
    if (replay || !m || m.phase !== 'prep') return;
    if (!m.sides[0].board.some((c) => c)) { sfx('button'); return showToast('유닛을 하나 이상 소환해요'); }
    act(['r']);
  });
  $('deckStrip').addEventListener('click', (ev) => { const c = (ev.target as HTMLElement).closest<HTMLElement>('.ucard'); if (c && !replay) { sfx('button'); showInfo(c.dataset.u!, 1); } });
  $('quitBtn').addEventListener('click', () => {
    if (replay) return;
    sfx('button');
    pop(`${title('판에서 나갈까요?')}<p>${match?.kind === 'saved' ? '나가면 패배로 기록돼요.' : '이 판은 기록되지 않아요.'}</p><div class="two even"><button type="button" class="btn quiet" data-x="quit">나가기</button><button type="button" class="btn" data-x="stay">계속하기</button></div>`, (t) => {
      const x = t.closest<HTMLElement>('[data-x]')?.dataset.x;
      if (!x) return;
      sfx('button');
      closePop();
      if (x === 'quit') { if (tutor) return lessonSkip(); location.reload(); }
    }, true);
  });
  function chooseSummon(): void {
    const m = match!;
    pop(`${title('골라 소환', 'orb')}<div class="picks two2">${m.choice!.map((u) => card(u)).join('')}</div>`, (t) => {
      const c = t.closest<HTMLElement>('.ucard');
      if (!c) return;
      const i = Array.from(c.parentElement!.children).indexOf(c);
      closePop();
      sfx('button');
      act(['p', i]);
    });
  }

  // ---------- 전투 ----------
  function renderEffects(boost: string | null, units: string[]): void {
    const pairs = (Object.keys(PAIR) as Elem[]).filter((e) => PAIR[e].every((u) => units.includes(u)));
    $('effects').innerHTML = pairs.map((e) => `<span class="chip on">${elDot(e)} ${PAIR_NOTE[e]}</span>`).join('') + (boost ? `<span class="chip">${BOOST[boost].name}</span>` : '');
  }
  /** 전투 틱마다 (1초에 20~40번) 불린다: 글자 · 피해 줄은 바뀐 때만 다시 쓴다 (같은 내용으로 그림 5장을 계속 다시 만들지 않게) */
  let timeShown = ''; let dmgShown = '';
  function renderBattle(tick: number, dealt: number[]): void {
    const left = `${Math.max(0, Math.ceil((K.battleTicks - tick) / K.tps))}초`;
    $('timeFill').style.width = `${(tick / K.battleTicks) * 100}%`;
    if (left !== timeShown) { timeShown = left; $('timeText').textContent = left; $('timeText').parentElement!.classList.toggle('hurry', K.battleTicks - tick <= 5 * K.tps); }
    // 같은 유닛이 두 칸에 서 있어도 한 줄로 모은다 (hud.ts)
    const rows = damageRows(match?.sides[0].board ?? [], dealt);
    const max = Math.max(1, ...rows.map((r) => r.d));
    const html = rows.map((r) => `<div class="drow"><img alt="" src="${faceOf(r.u)}" /><div class="pbar"><i style="width:${(r.d / max) * 100}%"></i></div><b>${r.d.toLocaleString('ko-KR')}</b></div>`).join('');
    if (html !== dmgShown) { dmgShown = html; $('dmg').innerHTML = html; }
  }
  const setSpeed = (n: number): void => { speed = n; board?.setSpeed(n); $('speed1').classList.toggle('on', n === 1); $('speed2').classList.toggle('on', n === 2); };
  $('speed1').addEventListener('click', () => { if (!replay) { sfx('button'); setSpeed(1); } });
  $('speed2').addEventListener('click', () => { if (!replay) { sfx('button'); setSpeed(2); } });
  $('skipBtn').addEventListener('click', () => { if (!replay) { sfx('button'); board?.skip(); } });
  setSpeed(2);

  $<HTMLImageElement>('cmdIcon').src = ICON.cheer;
  // 연습 판: 응원을 누르길 기다리며 멈춰 둔 전투를 다시 돌린다 (아래의 응원 처리보다 먼저)
  $('cmdBtn').addEventListener('click', () => { if (tutor?.cheer === 1) { tutor.cheer = 2; board?.setPaused(false); coach.refresh(); } });
  $('cmdBtn').addEventListener('click', () => { if (!replay && board?.command()) { $<HTMLButtonElement>('cmdBtn').disabled = true; $('cmdText').textContent = '응원 완료'; $('cmdBtn').classList.remove('pulse'); if (!uiMem.cheer) { uiMem.cheer = true; saveUi(); } } });
  // 판을 두는 중에 인터넷이 끊겼다: 판은 이 기기에서 이어지고, 끝 기록은 연결되면 다시 보낸다 (finish · flush)
  window.addEventListener('offline', () => { if (match && !replay && api.kind === 'supabase') showToast('인터넷이 끊겼어요 · 판은 계속할 수 있어요', 3200); });
  // 상대의 지난 판을 누르면 크게
  $('oppBar').addEventListener('click', (ev) => {
    const g = (ev.target as HTMLElement).closest<HTMLElement>('.mini9');
    if (g && !replay) sfx('button');
    if (g && !replay) pop(`${title('상대의 지난 판')}<div class="mini9 big">${g.innerHTML}</div><p><small>왼쪽이 앞줄 (우리 쪽)</small></p>`, undefined, true);
  });
  /** ★4 각성: 그림과 기술 이름을 크게 한 번 */
  function awakenShow(unit: string): void {
    const u = UNIT[unit];
    const el = document.createElement('div');
    el.className = 'awaken';
    el.style.setProperty('--el', ELEM_CSS[u.elem]);
    el.innerHTML = `<i></i><img alt="" src="${awakenArt(unit)}" /><b>각성!</b><span>${esc(u.name)} · ${esc(u.awaken)}</span>`;
    document.body.appendChild(el);
    sfx('levelup');
    window.setTimeout(() => el.remove(), 1700);
  }
  function afterBattle(cmd: number): void {
    if (replay) return;
    const m = match;
    if (!m || !fighting) return;
    fighting = false;
    const input: Input = cmd > 0 ? ['r', cmd] : ['r'];
    let play;
    try { play = applyInput(m, input); } catch (e) { if (e instanceof RuleError) return; throw e; }
    if (!play) return;
    log.push(input);
    lastWinner = play.result.winner;
    const w = lastWinner;
    // 이 라운드에 내 유닛이 준 피해를 유닛마다 모은다 (결과 창의 MVP)
    play.result.dealt[0].forEach((d, i) => { const c = m.sides[0].board[i]; if (c && d > 0) mvp.set(c.u, (mvp.get(c.u) ?? 0) + d); });
    renderBars(w === 0 ? 1 : w === 1 ? 0 : -1, true);
    // 시간이 다 돼서 갈린 라운드는 왜 그런지 한 줄로 알린다
    roundBanner(w, play.result.ticks >= K.battleTicks ? (w < 0 ? '시간 끝 · 남은 힘이 같아요' : '시간 끝 · 많이 남은 쪽이 이겨요') : '');
    comebackPop = w === 1 && m.phase !== 'over';
    sfx(w === 0 ? 'levelup' : 'hurt');
    if (w === 1) sfx('x_heart');
    // 승패는 전장 위의 큰 글자가 알린다. 아래 알림은 그 결과만
    if (w === 0 || w === 1) showToast(w === 0 ? '상대 ♥ −1' : m.phase === 'over' ? '내 ♥ −1' : `내 ♥ −1 · 다음 마나 +${K.comeback}`, 1300);
    window.setTimeout(() => {
      if (match !== m) return;
      // 연습 판의 첫 라운드가 끝났다: 배운 것을 정리해 주고, 그만둘지 끝까지 해 볼지 묻는다
      if (tutor?.guided) return lessonRoundEnd(m, w);
      afterRound(m);
    }, 1100);
  }
  /** 라운드 결과를 보여 준 뒤: 판이 끝났으면 끝으로, 아니면 강화 고르기 · 다음 준비로 */
  function afterRound(m: Match): void {
    if (m.phase === 'over') return void finish();
    if (m.phase === 'boost') return chooseBoost();
    board?.showPrep(m.sides[0].board);
    renderPrep();
  }
  function chooseBoost(): void {
    const m = match!;
    board?.showPrep(m.sides[0].board);
    renderPrep();
    pop(`${title('강화 고르기', 'trophy')}${m.offer!.map((id, i) => `<button type="button" class="opt" data-i="${i}"><img alt="" src="${ICON[BOOST[id].icon] ?? ICON.skill}" /><span><b>${BOOST[id].name}</b><small>${id === 'elem' ? '내 덱의 원소 하나 · ' : ''}${BOOST[id].note}</small></span></button>`).join('')}`, (t) => {
      const b = t.closest<HTMLElement>('.opt');
      if (!b) return;
      closePop();
      sfx('job_up');
      act(['b', Number(b.dataset.i)]);
    });
  }

  // ---------- 끝 ----------
  async function finish(): Promise<void> {
    if (replay) return;
    // 연습 판은 여기서 끝난다: 서버에 보내지도 이 기기에 보관하지도 않는다
    if (tutor) return lessonResult();
    const m = match!;
    const r = run!;
    busy = true;
    // 방금 끝난 판을 다시 볼 재료: 판을 만든 것과 같은 값들 + 입력 기록 + 이 판의 결과 (이 화면의 기억에만 둔다)
    const shot: ReplayData = { seed: r.seed, deck: m.sides[0].deck.slice(), oppDeck: r.oppDeck.slice(), kind: r.kind, level: r.level, log: log.slice(), oppName: r.oppName, rules: HDUEL_RULES, winner: m.winner ?? -2, rounds: m.round };
    const crew = `<div class="crew ${m.winner === 0 ? 'win' : m.winner === 1 ? 'lose' : ''}">${m.sides[0].deck.map((u, i) => `<img alt="" src="${faceOf(u)}" style="--i:${i}" />`).join('')}</div>`;
    const won = m.winner === 0;
    const had = profile.units.slice();
    const medals = Object.fromEntries(shot.deck.map((u) => [u, K.mastery.filter((n) => masteryOf(u) >= n).length]));
    // 라운드마다 이겼는지 (동그라미) · 이 판에서 가장 많이 때린 내 유닛
    const pips = `<div class="pips">${m.history.map((h, i) => `<i class="${h === 0 ? 'w' : h === 1 ? 'l' : ''}" aria-label="라운드 ${i + 1} ${h === 0 ? '승' : h === 1 ? '패' : '무'}">${h === 0 ? '승' : h === 1 ? '패' : '무'}</i>`).join('')}</div>`;
    const best = [...mvp.entries()].sort((x, y) => y[1] - x[1])[0];
    const mvpRow = best && UNIT[best[0]] ? `<div class="mvp"><em>MVP</em><img alt="" src="${faceOf(best[0])}" /><b>${UNIT[best[0]].name}</b><small>피해 ${best[1].toLocaleString('ko-KR')}</small></div>` : '';
    /** 이긴 판: 창 뒤에서 도는 빛살 (창 밖에 둔다: 창은 넘치는 것을 자른다) */
    const rays = (): void => { if (won) overlay.insertAdjacentHTML('afterbegin', '<i class="rays"></i>'); };
    const ratingFrom = profile.rating;
    const head = (m.winner === 0 ? '<div class="bigt win">승리!</div>' : m.winner === 1 ? '<div class="bigt lose">패배</div>' : '<div class="bigt">무승부</div>') + crew + pips + mvpRow;
    pop(`${head}<p><small>기록하는 중…</small></p>`);
    rays();
    if (won) { confetti(); sfx('win|job_up'); } else sfx(m.winner === 1 ? 'lose' : 'draw');
    let res: Finished | null = null;
    let err: unknown = null;
    keep(r, log);
    for (let i = 0; i < 3 && !res; i++) {
      try { res = await api.finish(r, log); } catch (e) { err = e; if (e instanceof ApiError) break; await new Promise((ok) => setTimeout(ok, 1500)); }
    }
    if (res || err instanceof ApiError) keep(null);
    // 응답만 잃고 서버에는 기록된 판: 기록된 상태를 다시 읽어 보여 준다
    let recorded = false;
    if (!res && err instanceof ApiError && err.message === 'already finished') {
      const p = await api.state().catch(() => null);
      if (p) { profile = p; recorded = true; void mis.refresh(); }
    }
    busy = false;
    match = null; run = null;
    o.bgm('main');
    const lines: string[] = [];
    if (res) {
      profile = res.profile;
      if (res.gotCoin) { lines.push(`<img alt="" src="${ICON.happycoin}" style="width:22px;height:22px;vertical-align:-5px" /> 해피코인 +1`); sfx('coin'); }
      if (won && r.kind === 'tower' && res.counted) lines.push(`<span class="good">도전의 탑 ${r.level}단계 돌파!</span>`);
      for (const u of shot.deck) if (K.mastery.filter((n) => masteryOf(u) >= n).length > medals[u]) lines.push(`${medal(u).replace('class="medal"', 'style="width:22px;height:22px;vertical-align:-5px"')} ${UNIT[u].name} 숙련 메달!`);
      if (res.delta) lines.push(`랭킹 점수 ${res.delta > 0 ? '+' : ''}${res.delta} → <b id="ratingNum">${profile.rating.toLocaleString('ko-KR')}</b>점`);
      if (!res.counted) lines.push('<small>연습 판</small>');
      else if (profile.nextPick !== null && !profile.offer) lines.push(`<small>새 유닛까지 ${Math.max(profile.nextPick, 0)}승</small>`);
    } else if (recorded) { /* 다시 보낸 기록: 따로 알리지 않는다 */ }
    else lines.push(`<small>${err instanceof ApiError ? FAILS[err.message] ?? '이 판은 기록되지 않았어요' : '연결이 끊겼어요. 다음 판을 시작할 때 이 판의 기록을 다시 보내요'}</small>`);
    const mv = res?.missions as MissionView | undefined;
    if (mv) mis.set(mv);
    const misCard = mv ? `<div class="hwcard">${missionsHtml(mv, misText, { compact: true })}</div>` : '';
    /** 결과 창. 다시 보기에서 나올 때도 이 창으로 돌아온다 (확인을 눌러야 덱 화면 · 새 유닛 고르기로 간다) */
    const result = (): void => {
      pop(`${head}${lines.length ? `<div class="rewbox">${lines.map((l) => `<p>${l}</p>`).join('')}</div>` : ''}${misCard}<button type="button" class="btn gold big" data-x="1">${profile.offer ? '새 유닛 고르기' : '확인'}</button><button type="button" class="btn quiet" data-rep="1"><img alt="" src="${ICON.replay}" />다시 보기</button>`, (t) => {
        if (t.closest('[data-rep]')) return void watchReplay(shot, result);
        if (!t.closest('[data-x]')) return;
        closePop();
        show('home');
        deck = profile.deck.slice();
        renderHome();
        if (profile.offer) pickUnit();
      });
      // 같은 창의 내용만 바뀐 것: 다시 튀어나오지 않게. 랭킹 점수는 올라가며 센다
      overlay.querySelector('.pop')?.classList.add('still');
      rays();
    };
    result();
    // 고를 것 없이 바로 받은 유닛 (남은 유닛이 하나일 때)
    if (!profile.offer) gotUnits(had);
    if (res?.delta) countUp(document.getElementById('ratingNum'), ratingFrom, profile.rating);
    if (err instanceof ApiError && err.message === 'need login') o.needLogin();
  }
  function pickUnit(): void {
    const offer = profile.offer;
    if (!offer) return;
    pop(`${title('새 유닛 고르기', 'party')}<div class="picks">${offer.map((u) => card(u, `<small>${ROLE[UNIT[u].role].name}<br/>${UNIT[u].note}</small>`)).join('')}</div>`, (t) => {
      const c = t.closest<HTMLElement>('.ucard');
      if (!c || busy) return;
      busy = true;
      const had = profile.units.slice();
      api.pick(c.dataset.u!).then((p) => {
        profile = p;
        sfx('unit_get|levelup');
        closePop();
        gotUnits(had);
        showToast(`${UNIT[c.dataset.u!].name} 획득! 덱에 넣어 보세요`, 2600);
        renderHome();
        if (profile.offer) pickUnit();
      }).catch(async (e) => {
        fail(e);
        // 다른 기기에서 이미 골랐을 때: 지금 상태로 다시 그린다 (창이 닫히지 않는 일 없게)
        if (!(e instanceof ApiError)) return;
        const p = await api.state().catch(() => null);
        if (!p) return;
        profile = p;
        closePop();
        renderHome();
        if (profile.offer) pickUnit();
      }).finally(() => { busy = false; });
    });
  }

  // ---------- 연습 판 ----------
  // 손잡고 따라 하는 첫 판: 정해진 씨앗 · 처음 덱 · AI 쉬움으로 이 기기에서만 돈다 (src/lesson.ts). 가림막 · 손가락은 ui/coach.ts.
  // 서버에 판을 만들지 않고 끝도 보내지 않는다: 랭킹 점수 · 기록 · 미션 · 보상 · 다시 보기 목록 어디에도 남지 않는다.
  // tests/lesson.test.ts 가 이 구역의 글을 훑는다: 위 머리말 줄을 바꾸지 말 것.
  /** 저절로 권하는 곳: 진짜 서버에 붙은 화면. 테스트 모드 (?local=1) 에서는 &tutor=1 일 때만 (E2E 는 첫 화면에서 대결 시작을 바로 누른다). &tutor=0 은 어디서나 끈다 */
  const LESSON_AUTO = params.get('tutor') === '1' || (api.kind === 'supabase' && params.get('tutor') !== '0');
  /** 말풍선을 읽어 주는 목소리: 효과음 설정을 따르고, 말풍선의 단추로 목소리만 끌 수 있다 (uiMem.mute — 이 기기에만) */
  const voice = o.voice(() => !!uiMem.mute);
  const coach = createCoach(() => lessonSkip(), { say: (k) => voice.say(k), stop: () => voice.stop(), on: () => !uiMem.mute, flip: () => { uiMem.mute = !uiMem.mute; saveUi(); sfx('button'); } });
  /** 끝냈거나 건너뛰었다: 이 기기에서는 다시 권하지 않는다 */
  const lessonDone = (): void => { if (!uiMem.tutor) { uiMem.tutor = true; saveUi(); } };
  /** 이 계정으로 끝낸 판이 하나도 없나 (읽기 한 번 · 한 번만 묻는다). 알 수 없으면 false: 권하지 않는다 */
  let unplayed: Promise<boolean> | null = null;
  const neverPlayed = (): Promise<boolean> => unplayed ??= Promise.race([
    api.replays().then((rows) => { if (rows.length) lessonDone(); return rows.length === 0; }),
    new Promise<boolean>((ok) => window.setTimeout(() => ok(false), 4000)),
  ]).catch(() => false);
  /** '대결 시작': 처음 온 사람에게는 연습 판을 먼저 권한다 (창은 누른 뒤에만 뜬다 — 첫 화면을 가리지 않는다) */
  async function pressStart(): Promise<void> {
    if (busy || replay || match) return;
    if (offerLesson(profile, uiMem, LESSON_AUTO)) {
      busy = true;
      const ok = await neverPlayed();
      busy = false;
      if (ok && offerLesson(profile, uiMem, LESSON_AUTO)) return askLesson();
    }
    void startMatch();
  }
  function askLesson(): void {
    sfx('button');
    pop(`${title('처음이신가요?', 'quest')}<p>연습 판으로 1분 만에 배워 보세요.</p><p><small>소환 · 합치기 · 자리 잡기 · 응원을 손가락으로 알려 드려요. 연습 판은 기록되지 않아요.</small></p><button type="button" class="btn gold big" data-x="go" id="lessonGo">연습 판 시작</button><button type="button" class="btn quiet" data-x="no" id="lessonNo">건너뛰고 바로 대결</button>`, (t) => {
      const x = t.closest<HTMLElement>('[data-x]')?.dataset.x;
      if (!x) return;
      closePop();
      if (x === 'go') return startLesson();
      lessonDone();
      void startMatch();
    }, true);
  }
  function startLesson(): void {
    if (busy || replay || match) return;
    wantLesson = true;
    if (!uiMem.mute) voice.warm(['summon', 'again', 'merge', 'more_pair', 'more', 'place', 'edge', 'ready', 'cheer', 'watch', 'cheered', 'end_win', 'end']);
    void startMatch();
  }
  const boxOf = (id: string): Box | null => {
    const r = $(id).getBoundingClientRect();
    return r.width && r.height ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
  };
  const mid = (b: Box): Pt => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
  /** 전장의 두 칸을 잇는 끌기 (유닛이 서 있는 자리: 칸 가운데보다 조금 아래) */
  const dragOf = (pair: [number, number] | null): { from: Pt; to: Pt } | undefined => {
    const a = pair && board?.cellBox(pair[0]); const z = pair && board?.cellBox(pair[1]);
    return a && z ? { from: { x: a.x + a.w / 2, y: a.y + a.h * 0.6 }, to: { x: z.x + z.w / 2, y: z.y + z.h * 0.6 } } : undefined;
  };
  /** 지금 가림막이 보여 줄 것 (null = 비켜 준다: 창이 떠 있거나 판을 여는 중). 판을 있는 그대로 보고 정한다 */
  function lessonSpot(): Spot | null {
    const t = tutor; const m = match;
    if (!t || !t.guided || !m || busy) return null;
    if (!overlay.classList.contains('hidden') || $('match').classList.contains('hidden')) return null;
    const total = LESSON_STEPS.length + 1;
    if (fighting) {
      const n = `연습 ${total}/${total}`;
      const cb = boxOf('cmdBtn');
      if (t.cheer === 1 && cb) return { holes: [cb], step: n, text: '응원을 눌러 보세요! 내 유닛이 회복하고 기술이 빨리 차요. 라운드마다 한 번이에요.', voice: 'cheer', finger: { from: mid(cb) } };
      return { holes: [], step: n, text: t.cheer === 2 ? '잘했어요! 전투는 저절로 흘러가요. 상대를 모두 쓰러뜨리면 라운드 승리!' : '전투는 저절로 흘러가요. 잘 지켜보세요!', voice: t.cheer === 2 ? 'cheered' : 'watch', top: (boxOf('stage')?.y ?? 0) + 6 };
    }
    if (m.phase !== 'prep') return null;
    const sb = boxOf('summonBtn'); const rb = boxOf('readyBtn'); const stage = boxOf('stage');
    if (!sb || !rb || !stage || !board?.cellBox(0)) return null;
    const b = m.sides[0].board;
    const step = prepStep(m, t);
    const n = `연습 ${LESSON_STEPS.indexOf(step) + 1}/${total}`;
    const read = (label: string, mark: () => void): Spot['next'] => ({ label, go: () => { mark(); sfx('button'); coach.refresh(); } });
    switch (step) {
      case 'summon': return { holes: [sb], step: n, text: `소환을 눌러 유닛을 불러요. 마나 ${K.summonCost}를 써요.`, voice: 'summon', finger: { from: mid(sb) } };
      case 'again': return { holes: [sb], step: n, text: '한 번 더! 같은 유닛이 또 나오면 합칠 수 있어요.', voice: 'again', finger: { from: mid(sb) } };
      case 'merge': return { holes: [stage], step: n, text: '같은 유닛을 끌어서 겹쳐요. 합치면 ★이 오르고 더 강해져요!', voice: 'merge', finger: dragOf(pairOf(b)) };
      case 'more': {
        const pair = pairOf(b);
        return { holes: [stage, sb], step: n, text: pair ? '또 같은 유닛이 나왔어요. 끌어서 합쳐요!' : `마나가 남았어요. 다 쓸 때까지 소환해요 (남은 마나 ${m.sides[0].mana})`, voice: pair ? 'more_pair' : 'more', finger: pair ? dragOf(pair) : { from: mid(sb) } };
      }
      case 'place': return { holes: [stage], step: n, text: '끌어서 자리를 잡아요. 오른쪽 줄이 상대와 맞닿는 앞줄! 튼튼한 유닛은 앞에, 쏘는 유닛은 뒤에 두세요.', voice: 'place', finger: dragOf(placeHint(b)), next: read('다음', () => { t.placed = true; }) };
      case 'edge': return { holes: [boxOf('deckStrip'), boxOf('oppBar')].filter((x): x is Box => !!x), step: n, text: `원소 상성: 내 카드의 ▲ 는 상대 덱에 유리, ▼ 는 불리하다는 뜻이에요. 유리한 원소를 치면 피해 +${K.edgeUp}%!`, voice: 'edge', next: read('확인', () => { t.edge = true; }) };
      default: return { holes: [rb], step: n, text: '준비 끝! 준비 완료를 누르면 전투가 시작돼요.', voice: 'ready', finger: { from: mid(rb) } };
    }
  }
  /** 전투 중 (틱마다): 전투가 눈에 들어올 즈음 한 번 멈추고 응원을 눌러 보게 한다. 이미 눌렀으면 그냥 지나간다 */
  function lessonTick(tick: number): void {
    const t = tutor;
    if (!t || !t.guided || t.cheer !== 0 || tick < 50) return;
    if ($<HTMLButtonElement>('cmdBtn').disabled) { t.cheer = 2; return; }
    t.cheer = 1;
    board?.setPaused(true);
    coach.refresh();
  }
  /** 첫 라운드가 끝났다: 안내는 여기까지. 배운 것을 정리하고, 그만둘지 이 판을 끝까지 해 볼지 고른다 */
  function lessonRoundEnd(m: Match, w: number): void {
    const t = tutor;
    if (!t) return;
    t.guided = false;
    coach.hide();
    lessonDone();
    voice.say(w === 0 ? 'end_win' : 'end');
    const li = (ic: string, text: string): string => `<li><img alt="" src="${ICON[ic]}" /><span><small>${text}</small></span></li>`;
    pop(`${title('연습 끝!', 'quest')}${GUIDE.cheer ? `<img class="gcheer" alt="" src="${GUIDE.cheer}" />` : ''}<p>${w === 0 ? '첫 라운드 승리! 상대의 ♥ 가 하나 줄었어요.' : w === 1 ? '이번 라운드는 상대가 이겼어요. 내 ♥ 가 하나 줄었어요.' : '이번 라운드는 비겼어요.'}</p><ol class="steps">${li('trophy', `상대의 ♥ ${K.hearts}개를 먼저 없애면 이겨요.`)}${li('orb', `라운드마다 마나를 새로 받아요. 진 쪽은 ${K.comeback} 더 받아요.`)}${li('skill', `${K.boostRound}라운드가 끝나면 강화를 하나 골라요.`)}</ol><p><small>연습 판은 기록되지 않아요. '게임 방법' 에서 다시 할 수 있어요.</small></p><button type="button" class="btn gold big" data-x="home" id="lessonEnd">대결하러 가기</button><button type="button" class="btn quiet" data-x="on" id="lessonOn">이 판 끝까지 해 보기</button>`, (el) => {
      const x = el.closest<HTMLElement>('[data-x]')?.dataset.x;
      if (!x || match !== m) return;
      sfx('button');
      voice.stop();
      closePop();
      if (x === 'on') return afterRound(m);
      lessonExit();
    });
  }
  /** 끝까지 해 본 연습 판의 끝: 결과만 보여 준다 (보내는 것 · 받는 것 없음) */
  function lessonResult(): void {
    const m = match;
    if (!m) return lessonExit();
    const mark = (h: number): string => (h === 0 ? '승' : h === 1 ? '패' : '무');
    pop(`${m.winner === 0 ? '<div class="bigt win">승리!</div>' : m.winner === 1 ? '<div class="bigt lose">패배</div>' : '<div class="bigt">무승부</div>'}<div class="pips">${m.history.map((h, i) => `<i class="${h === 0 ? 'w' : h === 1 ? 'l' : ''}" aria-label="라운드 ${i + 1} ${mark(h)}">${mark(h)}</i>`).join('')}</div><div class="rewbox"><p><small>연습 판이라 기록되지 않아요</small></p></div><button type="button" class="btn gold big" data-x="1" id="lessonEnd">확인</button>`, (el) => {
      if (!el.closest('[data-x]')) return;
      sfx('button');
      lessonExit();
    });
    if (m.winner === 0) { confetti(); sfx('win|job_up'); }
  }
  /** 연습 판을 걷고 덱 화면으로: 판 · 전장을 비운다 */
  function lessonExit(note = ''): void {
    coach.hide();
    voice.stop();
    tutor = null; match = null; run = null; log = [];
    fighting = false; comebackPop = false;
    mvp.clear();
    closePop();
    board?.setPaused(false);
    board?.showPrep(new Array(K.cells).fill(null));
    o.bgm('main');
    show('home');
    renderHome();
    if (note) showToast(note, 3200);
  }
  /** 건너뛰기 (가림막의 단추 · 판의 나가기) */
  function lessonSkip(): void {
    if (!tutor) return;
    sfx('button');
    lessonDone();
    lessonExit("연습 판을 건너뛰었어요 · '게임 방법' 에서 다시 할 수 있어요");
  }

  // ---------- 다시 보기 ----------
  // 끝난 내 판을 다시 본다 (보기만). 입력 기록에서 다시 만든 판(ReplayFeeder)을 같은 전장 · 같은 화면에 그릴 뿐이다.
  // 이 구역은 판을 기록하거나 보상을 주는 함수를 하나도 부르지 않고, 서버에서는 읽기 둘(api.replays · api.replay)만 쓴다.
  // tests/replay.test.ts 가 이 구역의 글을 훑는다: 위 머리말 줄을 바꾸지 말 것.
  let repSpeed = 1;
  const repWhen = (at: string): string => {
    const d = new Date(at);
    if (!at || Number.isNaN(d.getTime())) return '';
    return `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
  /** 목록 창 (rows = null: 불러오지 못했다) */
  function showReplays(rows: ReplayRow[] | null): void {
    const body = !rows ? '<p>불러오지 못했어요</p>' : !rows.length ? `<p class="emptyst"><img alt="" src="${ICON.replay}" />아직 다시 볼 판이 없어요</p>`
      : `<div class="people">${rows.map((r, i) => {
        // 지금 규칙으로 시작한 판만 다시 돌린다. 규칙 번호가 다르거나 없는 판은 누를 수 없다
        const old = r.rules !== HDUEL_RULES;
        const when = repWhen(r.at);
        return `<button type="button" class="opt rep" data-i="${i}"${old ? ' disabled' : ''}><i class="res ${r.winner === 0 ? 'win' : r.winner === 1 ? 'lose' : ''}">${r.winner === 0 ? '승' : r.winner === 1 ? '패' : '무'}</i><span><b>${esc(oppLabel(r.kind, r.level, r.oppName))}</b><small>${r.rounds}라운드${when ? ` · ${when}` : ''}</small></span><em>${old ? '이전 버전' : '▶'}</em></button>`;
      }).join('')}</div>`;
    pop(`${title('지난 판 다시 보기', 'replay')}${body}`, (t) => {
      const b = t.closest<HTMLButtonElement>('.opt.rep');
      if (b && !b.disabled && rows) void loadReplay(rows, rows[Number(b.dataset.i)]);
    }, true);
  }
  /** 덱 화면의 '지난 판 다시 보기': 내 끝난 판 최근 5개 */
  async function openReplays(): Promise<void> {
    if (busy || replay || match) return;
    sfx('button');
    pop(title('지난 판 다시 보기', 'replay') + '<p><small>불러오는 중…</small></p>', undefined, true);
    const mine = overlay.firstElementChild;
    let rows: ReplayRow[] | null = null;
    try { rows = await api.replays(); } catch (e) {
      if (e instanceof ApiError && e.message === 'need login') { if (overlay.firstElementChild === mine) closePop(); return o.needLogin(); }
    }
    // 그사이에 창을 닫았거나 다른 창을 열었으면 그대로 둔다
    if (overlay.firstElementChild === mine) showReplays(rows);
  }
  /** 목록에서 고른 판을 받아 다시 본다 */
  async function loadReplay(rows: ReplayRow[], row: ReplayRow | undefined): Promise<void> {
    if (!row || busy || replay || match) return;
    sfx('button');
    pop(title('지난 판 다시 보기', 'replay') + '<p><small>불러오는 중…</small></p>');
    const mine = overlay.firstElementChild;
    let d: ReplayData | null = null;
    let why = '불러오지 못했어요';
    try { d = await api.replay(row.id); } catch (e) {
      if (e instanceof ApiError && e.message === 'need login') { if (overlay.firstElementChild === mine) closePop(); return o.needLogin(); }
      if (e instanceof ApiError) why = '이 판은 다시 볼 수 없어요';
    }
    if (overlay.firstElementChild !== mine) return;
    if (!d) { showReplays(rows); return showToast(why, 2600); }
    if (!(await watchReplay(d, () => { show('home'); renderHome(); })) && overlay.firstElementChild === mine) showReplays(rows);
  }
  /**
   * 판 하나를 다시 본다. 먼저 기록을 처음부터 다시 돌려 적혀 있는 결과와 같은지 본다 (canReplay): 지금 규칙의 판이 아니거나
   * 결과가 다르면 보여 주지 않는다 (false). back = 나갈 때 돌아갈 곳 (결과 창 · 덱 화면)
   */
  async function watchReplay(d: ReplayData, back: () => void): Promise<boolean> {
    if (busy || replay || match) return false;
    if (!canReplay(d)) { showToast('이 판은 다시 볼 수 없어요', 2600); return false; }
    const mine = overlay.firstElementChild;
    busy = true;
    try {
      // 전장과 이 판의 두 덱 그림을 받는다 (판을 시작할 때와 같다)
      const b = await makeBoard();
      b.wake();
      o.warmSkills([...d.deck, ...d.oppDeck]);
      await b.prepare([...d.deck, ...d.oppDeck], d.kind === 'tower', fieldOf(d.kind, d.level));
    } catch { busy = false; showToast('연결이 불안정해요. 잠시 뒤에 다시 해 주세요', 2600); return false; }
    busy = false;
    // 그림을 받는 사이에 다른 곳으로 갔으면 (결과 창의 확인을 눌렀다) 시작하지 않는다
    if (overlay.firstElementChild !== mine || replay || match) { if ($('match').classList.contains('hidden')) board?.rest(); return false; }
    closePop();
    repSetSpeed(1);
    repBegin(d, back);
    return true;
  }
  /** 처음부터 그린다 (watchReplay 가 살펴본 판만 온다 · '한 번 더' 는 같은 판을 다시) */
  function repBegin(d: ReplayData, back: () => void): void {
    const b = board;
    if (!b) return;
    if (replay) window.clearTimeout(replay.timer);
    const w: Watching = { data: d, feed: new ReplayFeeder(d), back, paused: false, timer: 0, todo: null, todoMs: 0, todoFixed: false, cheer: -1 };
    replay = w;
    match = w.feed.match;
    fighting = false; comebackPop = false;
    // 방금 이긴 판의 색종이가 아직 날리고 있으면 걷는다: 다시 보는 화면에는 결과 연출이 없다
    document.querySelectorAll('.confetti').forEach((e) => e.remove());
    b.setField(fieldOf(d.kind, d.level));
    b.setLocked(true);
    b.setPaused(false);
    b.setSpeed(repSpeed);
    $('match').classList.add('replay');
    $('repBar').classList.remove('hidden');
    $('repPause').textContent = '⏸';
    $('repPause').setAttribute('aria-label', '멈춤');
    show('match');
    o.bgm('boss');
    renderPrep();
    b.showPrep(w.feed.match.sides[0].board);
    repLater(700, repStep);
  }
  /** 빠르기 1× → 2× → 4×: 준비 입력 사이의 틈과 전투에 같이 쓴다 */
  function repSetSpeed(n: number): void {
    repSpeed = n;
    $('repSpeed').textContent = `${n}×`;
    board?.setSpeed(n);
  }
  /** ms 뒤에 (빠르기만큼 당겨서, fixed 면 그대로) f 를 한다. 멈춘 동안에는 걸어 두기만 하고, 이어 볼 때 다시 센다 */
  function repLater(ms: number, f: () => void, fixed = false): void {
    const w = replay;
    if (!w) return;
    window.clearTimeout(w.timer);
    w.todo = f; w.todoMs = ms; w.todoFixed = fixed;
    if (w.paused) return;
    w.timer = window.setTimeout(() => { if (replay !== w || w.paused) return; w.todo = null; f(); }, fixed ? ms : ms / repSpeed);
  }
  function repPause(on: boolean): void {
    const w = replay;
    if (!w || w.paused === on) return;
    w.paused = on;
    board?.setPaused(on);
    $('repPause').textContent = on ? '▶' : '⏸';
    $('repPause').setAttribute('aria-label', on ? '이어 보기' : '멈춤');
    window.clearTimeout(w.timer);
    if (!on && w.todo) repLater(w.todoMs, w.todo, w.todoFixed);
  }
  /** 기록의 다음 한 줄: 준비 입력이면 판에 넣어 그리고, 준비 완료면 그 전투를 보여 준다 */
  function repStep(): void {
    const w = replay;
    if (!w) return;
    let st: ReplayStep;
    try { st = w.feed.next(); } catch { return repBroken(); }
    const m = w.feed.match;
    if (st.k === 'end') return repEnd();
    if (st.k === 'battle') {
      sfx('boss_appear');
      $('prepUi').classList.add('hidden');
      $('battleUi').classList.remove('hidden');
      // 응원은 그 판에서 쓴 틱에 전투가 스스로 쓴다: 버튼은 누를 수 없다
      $<HTMLButtonElement>('cmdBtn').disabled = true;
      $('cmdText').textContent = '응원!';
      w.cheer = st.pre.cmd[0];
      renderEffects(st.pre.setup[0].boost, st.pre.setup[0].board.filter((c) => c).map((c) => c!.u));
      board?.setSpeed(repSpeed);
      board?.playBattle(st.pre);
      return;
    }
    const boost = st.input[0] === 'b' ? m.sides[0].boost : null;
    if (boost) { sfx('job_up'); showToast(`강화: ${esc(BOOST[boost].name)}`, 1500); }
    drawPrep(m, st.input, st.before);
    if (m.choice) showToast(`골라 소환: ${m.choice.map((u) => esc(UNIT[u].name)).join(' · ')}`, 1300);
    repLater(boost ? 1200 : 550, repStep);
  }
  /** 전투 중: 그 라운드에 응원을 쓴 틱이 지나면 버튼 글자만 바꾼다 */
  function repProgress(tick: number): void {
    const w = replay;
    if (w && w.cheer > 0 && tick >= w.cheer) { w.cheer = -1; $('cmdText').textContent = '응원 완료'; }
  }
  /** 보여 준 전투가 끝났다: 그 준비 완료 입력을 판에 넣고 라운드 결과를 그린다 (승패 소리는 내지 않는다) */
  function repBattleEnd(): void {
    const w = replay;
    if (!w) return;
    let won: number;
    try { won = w.feed.commit().result.winner; } catch { return repBroken(); }
    const m = w.feed.match;
    renderBars(won === 0 ? 1 : won === 1 ? 0 : -1, true);
    roundBanner(won);
    comebackPop = won === 1 && m.phase !== 'over';
    if (won === 0 || won === 1) showToast(won === 0 ? '상대 ♥ −1' : m.phase === 'over' ? '내 ♥ −1' : `내 ♥ −1 · 다음 마나 +${K.comeback}`, 1300);
    // 라운드 결과(전장 위의 큰 글자)는 빠르기와 상관없이 그 글자가 떠 있는 동안 보여 준다
    repLater(1150, () => {
      if (m.phase === 'over') return repEnd();
      board?.showPrep(m.sides[0].board);
      renderPrep();
      repLater(500, repStep);
    }, true);
  }
  /** 끝까지 봤다: 결과 창이 아니라 담담한 끝 창 (색종이 · 승패 소리 · 보상 글 없음) */
  function repEnd(): void {
    const w = replay;
    if (!w) return;
    window.clearTimeout(w.timer);
    w.todo = null;
    const d = w.data;
    pop(`${title('다시 보기 끝', 'replay')}<p><small>${esc(oppLabel(d.kind, d.level, d.oppName))} · ${d.winner === 0 ? '승' : d.winner === 1 ? '패' : '무'} · ${d.rounds}라운드</small></p><div class="two even"><button type="button" class="btn gold" data-x="again">한 번 더</button><button type="button" class="btn quiet" data-x="exit">나가기</button></div>`, (t) => {
      const x = t.closest<HTMLElement>('[data-x]')?.dataset.x;
      if (!x || replay !== w) return;
      closePop();
      if (x === 'again') repBegin(d, w.back); else repExit();
    });
  }
  /** 다시 보기를 걷고 온 곳으로 돌아간다: 전장을 비우고 손을 댈 수 있게 되돌린다 */
  function repExit(): void {
    const w = replay;
    if (!w) return;
    window.clearTimeout(w.timer);
    closePop();
    replay = null;
    match = null;
    fighting = false; comebackPop = false;
    board?.setPaused(false);
    board?.setLocked(false);
    board?.setSpeed(speed);
    board?.showPrep(new Array(K.cells).fill(null));
    $('match').classList.remove('replay');
    $('repBar').classList.add('hidden');
    $<HTMLButtonElement>('readyBtn').disabled = false;
    o.bgm('main');
    w.back();
  }
  /** 다시 돌리다 어긋났다 (canReplay 를 지난 판에서는 일어나지 않는다): 보여 주던 것을 걷는다 */
  function repBroken(): void {
    repExit();
    showToast('이 판은 다시 볼 수 없어요', 2600);
  }
  $('replayBtn').addEventListener('click', () => { void openReplays(); });
  $('repPause').addEventListener('click', () => { if (replay) repPause(!replay.paused); });
  $('repSpeed').addEventListener('click', () => { if (replay) repSetSpeed(repSpeed === 1 ? 2 : repSpeed === 2 ? 4 : 1); });
  $('repExit').addEventListener('click', () => repExit());
  // 화면을 떠나면 멈춘다 (보이지 않는 동안 준비 입력만 흘러가지 않게). 돌아와서 ▶ 를 누르면 이어 본다
  document.addEventListener('visibilitychange', () => { if (document.hidden && replay && !replay.paused) repPause(true); });

  // ---------- 처음 ----------
  renderHome();
  warmBoard();
  if (profile.offer) pickUnit();
  void flush().then(() => renderHome());
}
