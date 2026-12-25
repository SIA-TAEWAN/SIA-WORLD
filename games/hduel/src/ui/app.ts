/**
 * 화면 (HTML): 덱 짜기 · 준비 · 전투 · 강화 고르기 · 결과 · 유닛 고르기. 전장 그림은 board/scene.ts, 규칙은 _shared/hduel.
 * 판의 입력은 모두 log 에 쌓았다가 끝날 때 서버(hduel-finish)에 보낸다.
 */
import { BOOST, ELEMS, ELEM_NAME, K, PAIR, PAIR_NOTE, ROLE, STRONG, UNIT, UNITS, edge, starMul, type Elem, type OppKind } from '../../../../supabase/functions/_shared/hduel/data.ts';
import { RuleError, applyInput, canSummon, newMatch, previewRound, type Input, type Match } from '../../../../supabase/functions/_shared/hduel/match.ts';
import { missionView, rowText, type MissionRow } from '../../../../supabase/functions/_shared/missions.ts';
import { MISSIONS } from '../../../../supabase/functions/_shared/hduel/missions.ts';
import { createMissionStore, ensureMissionsCss, missionsHtml, renderHomeMissions } from '../../../../shared/missions-ui.js';
import { ApiError, type Finished, type HduelApi, type Person, type Profile, type Started } from '../net/api';
import type { BoardApi } from '../board/scene';
import { ELEM_CSS, ICON, awakenArt, elemIcon, faceOf, tintCss } from '../board/looks';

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

export interface UiOptions { api: HduelApi; profile: Profile; missions: unknown; sfx(name: string): void; openSound(): void; openRanking(): void; bgm(scene: 'main' | 'boss'): void; needLogin(): void }
type MissionView = Parameters<typeof missionsHtml>[0];

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const OPP_NAME: Record<OppKind, string> = { easy: 'AI 쉬움 (연습)', normal: 'AI 보통', hard: 'AI 어려움', saved: '다른 사람의 덱', friend: '고른 사람의 덱', tower: '도전의 탑' };
const OPP_ICON: Record<OppKind, string> = { easy: 'ghost', normal: 'skill', hard: 'dungeon', saved: 'rank', friend: 'party', tower: 'tower' };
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
  let opp: OppKind = 'normal';
  /** '고른 사람의 덱' 의 상대 */
  let target: Person | null = null;
  masteryOf = (u) => profile.mastery[u] ?? 0;
  let match: Match | null = null;
  let run: Started | null = null;
  let log: Input[] = [];
  let speed = 2;
  let busy = false;
  const overlay = $('overlay');

  // 보내지 못한 판 끝 기록: 다음 판을 시작하기 전에 다시 보낸다 (저장된 덱 대결은 끝내지 않고 새 판을 시작하면 진 것으로 치므로)
  const PENDING = 'sia:hduel:pending';
  const keep = (r: Started | null, l: Input[] = []): void => {
    if (api.kind !== 'supabase') return;
    try { if (r) localStorage.setItem(PENDING, JSON.stringify({ run: r, log: l })); else localStorage.removeItem(PENDING); } catch { /* 저장 못 해도 판은 이어 간다 */ }
  };
  /** 보관한 기록을 보낸다. 더 보낼 것이 없으면 true (연결 문제로 못 보냈으면 false) */
  async function flush(): Promise<boolean> {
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
    overlay.innerHTML = `<div class="pop panel">${html}</div>`;
    overlay.classList.remove('hidden');
    overlay.onclick = (ev) => {
      const t = ev.target as HTMLElement;
      if (t === overlay) { if (dismiss) closePop(); return; }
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
  /** 라운드 결과를 전장 위에 크게 */
  function roundBanner(w: number): void {
    const el = document.createElement('div');
    el.className = `rbanner ${w === 0 ? 'win' : w === 1 ? 'lose' : ''}`;
    el.innerHTML = `<i></i><b>${w === 0 ? '라운드 승리!' : w === 1 ? '라운드 패배' : '무승부'}</b>`;
    $('stage').appendChild(el);
    window.setTimeout(() => el.remove(), 1150);
  }
  const closePop = (): void => { overlay.classList.add('hidden'); overlay.innerHTML = ''; overlay.onclick = null; };

  // ---------- 덱 짜기 ----------
  function renderHome(): void {
    $('vSia').textContent = profile.siaCoins.toLocaleString('ko-KR');
    $('deckCount').textContent = `${deck.length}/${K.deck}`;
    $('record').textContent = `${profile.wins}승 · ${profile.rating.toLocaleString('ko-KR')}점`;
    $('deck').innerHTML = deck.map((u, i) => card(u, '', i === sel ? 'sel' : '')).join('');
    const pairs = (Object.keys(PAIR) as Elem[]).filter((e) => PAIR[e].every((u) => deck.includes(u)));
    $('synergy').innerHTML = pairs.length
      ? pairs.map((e) => `<span class="chip on">${elDot(e)} ${PAIR_NOTE[e]}</span>`).join('')
      : '';
    $('units').innerHTML = UNITS.map((u) => card(u.id, '', !profile.units.includes(u.id) ? 'lock' : deck.includes(u.id) ? 'indeck' : '')).join('');
    $('oppBtn').textContent = `상대 · ${opp === 'tower' ? `탑 ${profile.tower + 1}단계` : opp === 'friend' && target ? target.name : OPP_NAME[opp]} ▾`;
    $('homeNote').textContent = profile.nextPick === null ? '' : profile.nextPick <= 0 ? '새 유닛을 고를 수 있어요!' : `새 유닛까지 ${profile.nextPick}승`;
    renderHomeMissions($('homeMissions'), mis.today(), misText);
  }
  $('deck').addEventListener('click', (ev) => {
    const c = (ev.target as HTMLElement).closest<HTMLElement>('.ucard');
    if (!c) return;
    const i = deck.indexOf(c.dataset.u!);
    sel = sel === i ? -1 : i;
    sfx('button');
    renderHome();
  });
  $('units').addEventListener('click', (ev) => {
    const c = (ev.target as HTMLElement).closest<HTMLElement>('.ucard');
    if (!c) return;
    const u = c.dataset.u!;
    if (!profile.units.includes(u)) return showInfo(u, 1, '이기면 고를 수 있어요');
    if (deck.includes(u)) { sel = deck.indexOf(u); renderHome(); return showInfo(u, 1); }
    if (sel < 0) return showInfo(u, 1, '덱에 넣으려면 위에서 바꿀 유닛부터 눌러요');
    deck[sel] = u; sel = -1;
    sfx('enter');
    renderHome();
  });
  $('oppBtn').addEventListener('click', () => {
    sfx('button');
    const row = (k: OppKind, note: string) => `<button type="button" class="opt ${k === opp ? 'sel' : ''}" data-k="${k}"><img class="optic" alt="" src="${ICON[OPP_ICON[k]]}" /><span><b>${OPP_NAME[k]}</b><small>${note}</small></span></button>`;
    pop(`<h2>상대 고르기</h2>${row('easy', '연습 · 기록 없음')}${row('normal', '기본')}${row('hard', `상대 마나 +${K.ai.hard.mana}`)}${row('tower', `${profile.tower + 1}단계 도전`)}${row('saved', '랭킹 +20 / −10')}${row('friend', '랭킹 변화 없음')}`, (t) => {
      const b = t.closest<HTMLElement>('.opt');
      if (!b) return;
      const k = b.dataset.k as OppKind;
      if (k === 'friend') return void pickPerson();
      opp = k;
      closePop();
      renderHome();
    }, true);
  });
  /** 겨룰 사람 고르기 (덱을 저장한 사람, 점수 높은 순) */
  async function pickPerson(): Promise<void> {
    pop('<h2>겨룰 사람</h2><p><small>불러오는 중…</small></p>', undefined, true);
    let people: Person[];
    try { people = await api.people(); } catch (e) { closePop(); return fail(e); }
    if (!people.length) { closePop(); return showToast(FAILS['no opponent'], 2600); }
    pop(`<h2>겨룰 사람</h2><div class="people">${people.map((p, i) => `<button type="button" class="opt" data-i="${i}"><i class="rk r${Math.min(i + 1, 4)}">${i + 1}</i><span><b>${esc(p.name)}</b><small>${p.rating.toLocaleString('ko-KR')}점</small></span><span class="faces">${p.deck.map((u) => `<img alt="" src="${faceOf(u)}" />`).join('')}</span></button>`).join('')}</div>`, (t) => {
      const b = t.closest<HTMLElement>('.opt');
      if (!b) return;
      target = people[Number(b.dataset.i)];
      opp = 'friend';
      closePop();
      renderHome();
    }, true);
  }
  $('startBtn').addEventListener('click', () => { void startMatch(); });

  function showInfo(unit: string, star: number, note = ''): void {
    const u = UNIT[unit];
    const r = ROLE[u.role];
    const mul = starMul(star);
    const weak = ELEMS.filter((e) => STRONG[e].includes(u.elem));
    const st = (icon: string, n: number | string, label: string) => `<span class="st"><img alt="${label}" src="${ICON[icon]}" />${n}</span>`;
    pop(`<h2>${elDot(u.elem)} ${u.name} ${'★'.repeat(star)}</h2><div class="info"><img alt="" src="${faceOf(unit)}" /><p>${r.name}<br/>`
      + `${st('stat_vit', (r.hp * mul).toLocaleString('ko-KR'), '체력')}${st('stat_str', (r.atk * mul).toLocaleString('ko-KR'), '공격')}<br/>`
      + `<span class="edge up">▲ ${STRONG[u.elem].map(elDot).join('')}</span><span class="edge down">▼ ${weak.map(elDot).join('')}</span></p></div>`
      + `<p class="sk"><img alt="" src="${ICON.skill}" /><span><b>${star >= K.maxStar ? u.awaken : u.skill}</b>${star >= K.maxStar ? '' : `<br/>${u.note}`}</span></p>`
      + `<p class="sk"><span class="duo"><img alt="${UNIT[PAIR[u.elem][0]].name}" src="${faceOf(PAIR[u.elem][0])}" /><img alt="${UNIT[PAIR[u.elem][1]].name}" src="${faceOf(PAIR[u.elem][1])}" /></span><span>${PAIR_NOTE[u.elem]}</span></p>`
      + `${masteryOf(unit) ? `<p class="sk">${medal(unit) || `<img class="medal off" alt="" src="${ICON.medal_1}" />`}<span>이 유닛으로 ${masteryOf(unit)}승${K.mastery.find((n) => n > masteryOf(unit)) ? ` <small>(다음 메달 ${K.mastery.find((n) => n > masteryOf(unit))}승)</small>` : ''}</span></p>` : ''}`
      + `${note ? `<p><small>${note}</small></p>` : ''}<button type="button" class="btn" data-x="1">닫기</button>`,
      (t) => { if (t.closest('[data-x]')) closePop(); }, true);
  }

  // ---------- 한 판 ----------
  /** 전장은 첫 판을 시작할 때 만든다 (그 전에는 Phaser 를 받지도 돌리지도 않는다) */
  let board: BoardApi | null = null;
  const makeBoard = async (): Promise<BoardApi> => board ??= (await loadScene()).createBoard($('stage'), {
    move: (from, to) => act(['m', from, to]),
    info: (cell) => { const c = match?.sides[0].board[cell]; if (c) showInfo(c.u, c.s); },
    battleEnd: (cmd) => afterBattle(cmd),
    progress: (tick, dealt) => renderBattle(tick, dealt),
    sfx,
  });
  /** 덱 화면에서는 전장의 그리기를 재운다 (보이지 않는 캔버스를 1초에 60번 그리지 않게) */
  const show = (id: 'home' | 'match'): void => {
    $('home').classList.toggle('hidden', id !== 'home'); $('match').classList.toggle('hidden', id !== 'match');
    if (id === 'match') board?.wake(); else board?.rest();
  };
  /** brk = 방금 하나 잃었다: 그 하트가 깨진다 */
  const hearts = (n: number, brk = false) => { const lost = K.hearts - Math.max(0, n); return '♥'.repeat(Math.max(0, n)) + (brk && lost > 0 ? '<s class="brk">♥</s>' : '') + `<s>${'♥'.repeat(brk && lost > 0 ? lost - 1 : lost)}</s>`; };

  async function startMatch(): Promise<void> {
    if (busy) return;
    if (deck.length !== K.deck) return showToast('덱 5장을 채워 주세요');
    busy = true;
    sfx('enter');
    try {
      // 전장 그림 모듈이 아직 없으면 (아주 느린 연결) 판을 시작하기 전에 받는다: 못 받으면 서버에 판을 만들지 않고 그만둔다
      try { await loadScene(); } catch { busy = false; return showToast('연결이 불안정해요. 잠시 뒤에 다시 해 주세요', 2600); }
      if (!(await flush())) throw new Error('network');
      if (opp === 'friend' && !target) { opp = 'normal'; renderHome(); }
      run = await api.start(deck, opp, target?.id);
      match = newMatch(run.seed, deck, run.oppDeck, run.kind, run.level);
      const b = await makeBoard();
      // 이 판의 두 덱 그림만 받는다 (모든 ★: 판 도중에 합쳐서 오른다). 다 받은 뒤에 준비 화면을 연다
      b.wake();
      await b.prepare([...deck, ...run.oppDeck], run.kind === 'tower');
      b.setTower(run.kind === 'tower');
      fighting = false;
      log = [];
      profile.deck = deck.slice();
      show('match');
      o.bgm('boss');
      renderPrep();
      b.showPrep(match.sides[0].board);
    } catch (e) { fail(e); }
    busy = false;
  }
  /** 입력 하나: 규칙에 넣고 기록한다 */
  function act(input: Input): void {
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
      renderEffects(pre.setup[0].boost, pre.setup[0].board.filter((c) => c).map((c) => c!.u));
      board?.setSpeed(speed);
      board?.playBattle(pre);
      return;
    }
    try { applyInput(m, input); } catch (e) { if (e instanceof RuleError) return; throw e; }
    log.push(input);
    const b = m.sides[0].board;
    const fresh = b.map((c, i) => (c && `${c.u}${c.s}` !== before[i] && input[0] !== 'm' ? i : -1)).filter((i) => i >= 0);
    const merged = input[0] === 'm' && b[input[2]] && before[input[2]] && `${b[input[2]]!.u}${b[input[2]]!.s}` !== before[input[1]] && b[input[1]] === null && before[input[2]] !== '';
    if (merged) { sfx('job_up'); fresh.push(input[2] as number); if (b[input[2] as number]!.s >= K.maxStar) awakenShow(b[input[2] as number]!.u); } else if (input[0] === 's' || input[0] === 'p') sfx('kill_pop');
    board?.showPrep(b, fresh);
    renderPrep();
    if (m.choice) chooseSummon();
  }
  let lastWinner = -1;
  /** 전투를 보여 주는 중 (준비 완료 입력은 아직 넣지 않았다) */
  let fighting = false;
  /** 진 다음 라운드: 마나 막대에 역전 마나를 한 번 띄운다 */
  let comebackPop = false;
  function renderBars(lost = -1): void {
    const m = match!;
    $('roundText').textContent = `라운드 ${m.phase === 'over' ? m.history.length : m.round}`;
    $('myHearts').innerHTML = hearts(m.sides[0].hearts, lost === 0);
    $('oppHearts').innerHTML = hearts(m.sides[1].hearts, lost === 1);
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
    $('oppBar').innerHTML = `<span class="who">${esc(m.kind === 'tower' ? `탑 ${m.level}단계` : run?.oppName || OPP_NAME[m.kind])}</span>${m.sides[1].boost ? `<span class="chip">${BOOST[m.sides[1].boost].name}</span>` : ''}<span class="faces">${m.sides[1].deck.map((u) => `<span style="--el:${ELEM_CSS[UNIT[u].elem]}"><img alt="${UNIT[u].name}" src="${faceOf(u)}" /></span>`).join('')}</span>${last}`;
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
    const sb = $<HTMLButtonElement>('summonBtn');
    sb.disabled = !can;
    sb.innerHTML = `소환 <img alt="마나" src="${ICON.orb}" /> ${K.summonCost}`;
    $('readyBtn').classList.toggle('gold', !can);
    const full = me.board.every((c) => c);
    $('prepNote').textContent = me.boost ? `강화: ${BOOST[me.boost].name}${me.boostElem ? ` (${ELEM_NAME[me.boostElem]})` : ''} · ${BOOST[me.boost].note}` : full && me.mana >= K.summonCost ? '칸이 가득 찼어요. 같은 유닛을 합쳐요' : canMerge(me.board) ? '같은 유닛끼리 끌어서 합쳐요 ★↑' : !me.board.some((c) => c) ? '소환을 눌러 유닛을 불러요' : '';
    sb.classList.toggle('pulse', can && !me.board.some((c) => c));
  }
  $('summonBtn').addEventListener('click', () => act(['s']));
  $('readyBtn').addEventListener('click', () => {
    const m = match;
    if (!m || m.phase !== 'prep') return;
    if (!m.sides[0].board.some((c) => c)) return showToast('유닛을 하나 이상 소환해요');
    act(['r']);
  });
  $('deckStrip').addEventListener('click', (ev) => { const c = (ev.target as HTMLElement).closest<HTMLElement>('.ucard'); if (c) showInfo(c.dataset.u!, 1); });
  $('quitBtn').addEventListener('click', () => {
    pop(`<h2>판에서 나갈까요?</h2><p>${match?.kind === 'saved' ? '나가면 패배로 기록돼요.' : '이 판은 기록되지 않아요.'}</p><div class="two"><button type="button" class="btn" data-x="stay">계속하기</button><button type="button" class="btn" data-x="quit">나가기</button></div>`, (t) => {
      const x = t.closest<HTMLElement>('[data-x]')?.dataset.x;
      if (!x) return;
      closePop();
      if (x === 'quit') location.reload();
    }, true);
  });
  function chooseSummon(): void {
    const m = match!;
    pop(`<h2>골라 소환</h2><div class="picks two2">${m.choice!.map((u) => card(u)).join('')}</div>`, (t) => {
      const c = t.closest<HTMLElement>('.ucard');
      if (!c) return;
      const i = Array.from(c.parentElement!.children).indexOf(c);
      closePop();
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
    if (left !== timeShown) { timeShown = left; $('timeText').textContent = left; }
    const b = match?.sides[0].board ?? [];
    const rows = dealt.map((d, i) => ({ d, c: b[i] })).filter((r) => r.c).sort((x, y) => y.d - x.d).slice(0, 5);
    const max = Math.max(1, ...rows.map((r) => r.d));
    const html = rows.map((r) => `<div class="drow"><img alt="" src="${faceOf(r.c!.u)}" /><div class="pbar"><i style="width:${(r.d / max) * 100}%"></i></div><b>${r.d.toLocaleString('ko-KR')}</b></div>`).join('');
    if (html !== dmgShown) { dmgShown = html; $('dmg').innerHTML = html; }
  }
  const setSpeed = (n: number): void => { speed = n; board?.setSpeed(n); $('speed1').classList.toggle('gold', n === 1); $('speed2').classList.toggle('gold', n === 2); };
  $('speed1').addEventListener('click', () => setSpeed(1));
  $('speed2').addEventListener('click', () => setSpeed(2));
  $('skipBtn').addEventListener('click', () => board?.skip());
  setSpeed(2);

  $<HTMLImageElement>('cmdIcon').src = ICON.cheer;
  $('cmdBtn').addEventListener('click', () => { if (board?.command()) { $<HTMLButtonElement>('cmdBtn').disabled = true; $('cmdText').textContent = '응원 완료'; } });
  // 상대의 지난 판을 누르면 크게
  $('oppBar').addEventListener('click', (ev) => {
    const g = (ev.target as HTMLElement).closest<HTMLElement>('.mini9');
    if (g) pop(`<h2>상대의 지난 판</h2><div class="mini9 big">${g.innerHTML}</div><p><small>왼쪽이 앞줄 (우리 쪽)</small></p><button type="button" class="btn" data-x="1">닫기</button>`, (t) => { if (t.dataset.x) closePop(); }, true);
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
    renderBars(w === 0 ? 1 : w === 1 ? 0 : -1);
    roundBanner(w);
    comebackPop = w === 1 && m.phase !== 'over';
    sfx(w === 0 ? 'levelup' : 'hurt');
    // 승패는 전장 위의 큰 글자가 알린다. 아래 알림은 그 결과만
    if (w === 0 || w === 1) showToast(w === 0 ? '상대 ♥ −1' : m.phase === 'over' ? '내 ♥ −1' : `내 ♥ −1 · 다음 마나 +${K.comeback}`, 1300);
    window.setTimeout(() => {
      if (match !== m) return;
      if (m.phase === 'over') return void finish();
      if (m.phase === 'boost') return chooseBoost();
      board?.showPrep(m.sides[0].board);
      renderPrep();
    }, 1100);
  }
  function chooseBoost(): void {
    const m = match!;
    board?.showPrep(m.sides[0].board);
    renderPrep();
    pop(`<h2>강화 고르기</h2>${m.offer!.map((id, i) => `<button type="button" class="opt" data-i="${i}"><img alt="" src="${ICON[BOOST[id].icon] ?? ICON.skill}" /><span><b>${BOOST[id].name}</b><small>${id === 'elem' ? '내 덱의 원소 하나 · ' : ''}${BOOST[id].note}</small></span></button>`).join('')}`, (t) => {
      const b = t.closest<HTMLElement>('.opt');
      if (!b) return;
      closePop();
      sfx('job_up');
      act(['b', Number(b.dataset.i)]);
    });
  }

  // ---------- 끝 ----------
  async function finish(): Promise<void> {
    const m = match!;
    const r = run!;
    busy = true;
    const crew = `<div class="crew ${m.winner === 0 ? 'win' : m.winner === 1 ? 'lose' : ''}">${m.sides[0].deck.map((u, i) => `<img alt="" src="${faceOf(u)}" style="--i:${i}" />`).join('')}</div>`;
    const won = m.winner === 0;
    /** 이긴 판: 창 뒤에서 도는 빛살 (창 밖에 둔다: 창은 넘치는 것을 자른다) */
    const rays = (): void => { if (won) overlay.insertAdjacentHTML('afterbegin', '<i class="rays"></i>'); };
    const ratingFrom = profile.rating;
    const title = (m.winner === 0 ? '<div class="bigt win">승리!</div>' : m.winner === 1 ? '<div class="bigt lose">패배</div>' : '<div class="bigt">무승부</div>') + crew;
    pop(`${title}<p><small>기록하는 중…</small></p>`);
    rays();
    if (won) confetti();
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
      if (res.delta) lines.push(`랭킹 점수 ${res.delta > 0 ? '+' : ''}${res.delta} → <b id="ratingNum">${profile.rating.toLocaleString('ko-KR')}</b>점`);
      if (!res.counted) lines.push('<small>연습 판</small>');
      else if (profile.nextPick !== null && !profile.offer) lines.push(`<small>새 유닛까지 ${Math.max(profile.nextPick, 0)}승</small>`);
    } else if (recorded) { /* 다시 보낸 기록: 따로 알리지 않는다 */ }
    else lines.push(`<small>${err instanceof ApiError ? FAILS[err.message] ?? '이 판은 기록되지 않았어요' : '연결이 끊겼어요. 다음 판을 시작할 때 이 판의 기록을 다시 보내요'}</small>`);
    const mv = res?.missions as MissionView | undefined;
    if (mv) mis.set(mv);
    const misCard = mv ? `<div class="hwcard">${missionsHtml(mv, misText, { compact: true })}</div>` : '';
    pop(`${title}<p>${lines.join('<br/>') || '&nbsp;'}</p>${misCard}<button type="button" class="btn gold big" data-x="1">${profile.offer ? '새 유닛 고르기' : '확인'}</button>`, (t) => {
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
    if (res?.delta) countUp(document.getElementById('ratingNum'), ratingFrom, profile.rating);
    if (err instanceof ApiError && err.message === 'need login') o.needLogin();
  }
  function pickUnit(): void {
    const offer = profile.offer;
    if (!offer) return;
    pop(`<h2>새 유닛 고르기</h2><div class="picks">${offer.map((u) => card(u, `<small>${ROLE[UNIT[u].role].name}<br/>${UNIT[u].note}</small>`)).join('')}</div>`, (t) => {
      const c = t.closest<HTMLElement>('.ucard');
      if (!c || busy) return;
      busy = true;
      api.pick(c.dataset.u!).then((p) => {
        profile = p;
        sfx('levelup');
        closePop();
        showToast(`${UNIT[c.dataset.u!].name} 획득!`, 2200);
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

  renderHome();
  warmBoard();
  if (profile.offer) pickUnit();
  void flush().then(() => renderHome());
}
