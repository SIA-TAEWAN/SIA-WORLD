/**
 * 시아벽바둑 화면: 홈(전적 · AI 대전 · 방 만들기 · 열린 방) → 대기실(1:1) → 판 → 결과(재대결).
 * 판은 서버가 심판이라 화면은 수를 만들어 보내고 돌려받은 판을 그리기만 한다.
 * 상대 차례 · 대기실 · 결과 화면에서는 판을 자주 다시 읽는다 (상대가 둔 수 · 들어온 사람 · 재대결).
 */
import type { Reply, View } from '../../../../supabase/functions/_shared/wall/server.ts';
import {
  TURN_MS, breakable, clone, freeSides, play, reach, territory, type FirstOpt, type Move, type Options, type Seat, type State,
} from '../../../../supabase/functions/_shared/wall/rules.ts';
import { PER_DAY, QUICK_KEEP_MS, QUICK_POLL_MS, QUICK_STALE_MS, SHORT_MS } from '../../../../supabase/functions/_shared/wall/server.ts';
import { RATED_PAIR_DAY, tierOf, tierText } from '../../../../supabase/functions/_shared/rating.ts';
import { ApiError, FN_TIMEOUT_MS, LOCAL_MODE, SHORT_RULE, reasonText, recordMissions, type Api } from '../net/api';
import { createMissionWatch, missionView, rowText, type MissionRow, type MissionView } from '../../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, type MissionStats } from '../../../../supabase/functions/_shared/wall/missions.ts';
import { createMissionStore, missionsHtml, renderHomeMissions } from '../../../../shared/missions-ui.js';
import { loadSound, openWorldRanking, worldHome, type SoundModule, type WorldUser } from '../net/world';
import { REPLAY_REFUSED, aiName, buildReplay, canReplay, sourceOf, whenText, type ReplayLists, type ReplaySource } from '../replay';
import { boardSvg, guideSvg, hitOf, logoSvg, type Marks } from './board';
import { MY_FACE, avatar, oppFace, wireFaces, type Side } from './faces';
import { mountReplay } from './replay';

const app = () => document.querySelector<HTMLElement>('#app')!;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector<T>(sel)!;

let api: Api;
let user: WorldUser;
let sound: SoundModule | null = null;
const sfx = (name: string) => sound?.play(name);

// ---------------- 오늘의 미션 ----------------

const misText = (m: Pick<MissionRow, 'stat' | 'need'>) => rowText(MISSIONS, m);
/** 오늘 미션 (홈 카드 · 결과 창 · 판 중 알림). 처음에 받지 못하면 카드를 숨긴다 */
let mis: ReturnType<typeof createMissionStore>;
function paintHomeMissions() {
  const el = document.querySelector<HTMLElement>('.screen.home #homeMissions');
  if (el) renderHomeMissions(el, mis.today(), misText);
}
/** 판 하나의 지금까지 통계 (판 중 알림용 — 세운 벽 · 부순 벽만. 판이 끝나야 늘어나는 값은 결과 창에서) */
function liveStats(s: State, seat: Seat): Partial<MissionStats> {
  let walls = 0;
  let breaks = 0;
  for (const p of s.log) {
    if (p.s !== seat) continue;
    const m = p.m.k === 'timeout' ? p.auto : p.m;
    if (m?.k !== 'move') continue;
    walls++;
    if (typeof m.b === 'number') breaks++;
  }
  return { walls, breaks };
}

/** 지금 화면을 떠날 때 할 일 (타이머 끄기) */
let cleanup: (() => void) | null = null;
function setScreen(html: string, onLeave?: () => void) {
  cleanup?.();
  cleanup = onLeave ?? null;
  document.querySelector('.sheet-wrap')?.remove();
  const was = document.querySelector('.screen')?.className.replace(' enter', '');
  app().innerHTML = html;
  // 다른 화면으로 바뀔 때만 살짝 떠오르며 나타난다 (같은 화면을 다시 그릴 때는 그대로)
  const now = document.querySelector<HTMLElement>('.screen');
  if (now && was !== undefined && was !== now.className) now.classList.add('enter');
}

export function toast(msg: string) {
  document.querySelector('.toast')?.remove();
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  // 판 화면에서는 판 바로 아래 (안내 글 자리)에 잠깐 — 위쪽 상대 띠를 가리지 않는다
  const hint = document.querySelector<HTMLElement>('.screen.game #hint');
  if (hint) {
    t.classList.add('low');
    t.style.top = `${hint.getBoundingClientRect().top - app().getBoundingClientRect().top - 3}px`;
  }
  app().appendChild(t);
  if (hint) hint.style.visibility = 'hidden';
  setTimeout(() => {
    t.remove();
    if (hint && !document.querySelector('.toast')) hint.style.visibility = '';
  }, hint ? 1700 : 2200);
}

function sheet(html: string): HTMLElement {
  document.querySelector('.sheet-wrap')?.remove();
  const w = document.createElement('div');
  w.className = 'sheet-wrap';
  w.innerHTML = `<div class="sheet"><i class="grip"></i>${html}</div>`;
  w.addEventListener('click', (e) => {
    if (e.target === w) w.remove();
  });
  app().appendChild(w);
  return w;
}

/** main.ts 가 정원 확인과 동시에 미리 보낸 첫 lobby 읽기 (홈의 첫 refresh 가 한 번만 쓴다) */
let firstLobby: Promise<Reply> | undefined;

export async function startApp(a: Api, u: WorldUser, first?: Promise<Reply>) {
  api = a;
  user = u;
  firstLobby = first;
  mis = createMissionStore({
    fetch: () => api.missions(),
    empty: (day: string) => missionView(MISSIONS, day, {}, [], false, 0, 0, []),
    onUpdate: paintHomeMissions,
  });
  void mis.refresh();
  wireFaces();
  loadSound().then((s) => {
    sound = s;
    s.playBgm('wall', 'main');
  }, () => undefined);
  // 초대 링크 (?room=<id>) 로 왔으면 바로 들어간다
  const room = new URLSearchParams(location.search).get('room');
  if (room) {
    history.replaceState(null, '', location.pathname + location.search.replace(/([?&])room=[^&]*&?/, '$1').replace(/[?&]$/, ''));
    try {
      return enter(await api.act('join', { id: room }));
    } catch (e) {
      toast(reasonText(e));
    }
  }
  await showHome();
}

// ---------------- 옵션 고르기 ----------------

const FIRST_LABEL = (ai: boolean): Record<FirstOpt, string> =>
  ai ? { random: '무작위', host: '나 먼저', guest: 'AI 먼저' } : { random: '무작위', host: '방장 먼저', guest: '상대 먼저' };

function optsHtml(o: Options, ai: boolean) {
  const seg = (name: string, items: [string, string][], cur: string) =>
    `<div class="seg" data-name="${name}">${items.map(([v, l]) => `<button class="${v === cur ? 'on' : ''}" data-v="${v}">${l}</button>`).join('')}</div>`;
  return `<label>🎲 선 정하기</label>${seg('first', Object.entries(FIRST_LABEL(ai)) as [string, string][], o.first)}
    <label>🔨 벽 부수기 <small>한 사람당 한 판에 한 번</small></label>${seg('breaker', [['off', '끔'], ['on', '켬']], o.breaker ? 'on' : 'off')}`;
}
function readOpts(root: ParentNode): Options {
  const v = (n: string) => root.querySelector(`.seg[data-name="${n}"] .on`)?.getAttribute('data-v') ?? '';
  return { first: (v('first') || 'random') as FirstOpt, breaker: v('breaker') === 'on' };
}
function wireSegs(root: ParentNode, onChange?: () => void) {
  root.querySelectorAll('.seg').forEach((seg) => {
    seg.addEventListener('click', (e) => {
      const b = (e.target as Element).closest('button');
      if (!b) return;
      seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
      sfx('toggle');
      onChange?.();
    });
  });
}

// ---------------- 홈 ----------------

/** 홈의 전적 · 열린 방을 다시 읽는 간격 (ms) */
const HOME_POLL_MS = 8000;
/** 대기실: 알림 채널이 이어져 있는 동안의 폴링 간격 (ms). 이어지기 전 · 끊긴 동안은 1.5초 그대로 */
const ROOM_POLL_LIVE_MS = 4500;

async function showHome() {
  setScreen(`<div class="screen home">
    <header class="top"><a class="btn small" href="${worldHome()}">🌏</a><span class="me" data-nobrand>${esc(user.nickname)}</span><button class="btn small" id="snd">⚙️</button></header>
    <div class="title">${logoSvg([MY_FACE, 'tiger'])}<h1>시아벽바둑</h1><p>말을 움직이고 벽을 세워 더 넓은 땅을 차지하세요</p></div>
    <div class="stats panel" id="stats"><span class="stats-msg">전적 불러오는 중…</span></div>
    <div class="panel sia-homemis hidden" id="homeMissions" aria-live="polite"></div>
    <div class="main-btns"><button class="btn primary big" id="ai"><span>🤖 AI 대전</span><small>혼자서 연습 · 기록</small></button><button class="btn big" id="mk"><span>👥 방 만들기</span><small>친구와 1:1</small></button>
      <button class="btn big wide" id="quick"><span>⚡ 빠른 대전</span><small id="qrate">비슷한 실력의 상대와 바로 · 실력 점수</small></button></div>
    <div class="panel rooms"><h3>열린 방 <small>누르면 들어가요</small></h3><ul id="rooms"><li class="empty">불러오는 중…</li></ul></div>
    <div class="panel guide"><h3>처음이면 이렇게!</h3>${guideSvg()}</div>
    <div class="sub-btns"><button class="btn small" id="rank">🏆 랭킹</button><button class="btn small" id="help">📖 규칙</button><button class="btn small" id="replays">🎬 다시 보기</button></div>
  </div>`, () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onVis);
  });
  paintHomeMissions();
  $('#snd').addEventListener('click', () => sound?.openSoundSettings());
  $('#rank').addEventListener('click', () => void openWorldRanking(user.userId).then((ok) => !ok && toast('랭킹은 로그인하면 볼 수 있어요')));
  $('#help').addEventListener('click', showRules);
  $('#replays').addEventListener('click', () => replaySheet());
  $('#ai').addEventListener('click', aiSheet);
  $('#mk').addEventListener('click', roomSheet);
  // 처음 하는 사람은 규칙 안내를 먼저 본다 (빠른 대전은 사람과 바로 붙고 20초 시계가 돈다)
  $('#quick').addEventListener('click', () => (store(COACH_KEY) ? showQuick() : coachSheet(async () => (showQuick(), true))));
  let resume: string | null = null;
  /** #stats · #rooms 에 써 둔 내용 */
  let statsHtml = '', roomsHtml = '';
  const refresh = async () => {
    let r: Reply;
    try {
      const pre = firstLobby;
      firstLobby = undefined;
      r = await (pre ?? api.act('lobby'));
    } catch (e) {
      if (e instanceof ApiError && e.message === 'game closed') {
        $('#stats').innerHTML = '<span class="stats-msg">지금은 닫혀 있는 게임이에요</span>';
        clearInterval(timer);
      }
      return;
    }
    if (!document.querySelector('.screen.home')) return;
    const st = r.stats;
    if (st) {
      const html = `<div class="stat win"><em>승</em><b>${st.wins}</b></div><div class="stat lose"><em>패</em><b>${st.losses}</b></div>
        <div class="stat wide"><em>오늘 AI 기록</em><b>${st.aiToday}<small>/${PER_DAY}</small></b><i class="gauge"><u style="width:${Math.min(100, (st.aiToday / PER_DAY) * 100)}%"></u></i></div>`;
      // 바뀐 것이 있을 때만 다시 쓴다 (읽을 때마다 같은 내용을 다시 그리지 않는다)
      if (html !== statsHtml) $('#stats').innerHTML = statsHtml = html;
      // 내 실력 점수는 빠른 대전 단추 안에 (점수 판을 한 적이 없으면 처음 점수 1000)
      const rate = `내 실력 점수 ${tierText(st.rating)}${st.rated ? ` · ${st.rated}판` : ''}`;
      const q = $('#qrate');
      if (q.textContent !== rate) q.textContent = rate;
    }
    resume = r.active ?? null;
    const list = $('#rooms');
    const items = (r.rooms ?? []).map((x) =>
      `<li><button class="room-item" data-id="${x.id}">${avatar(oppFace(x.id), 'theirs')}<span class="ri-txt"><span><b data-nobrand>${esc(x.name)}</b>의 방</span><small>선 ${FIRST_LABEL(false)[x.opts.first]} · 벽 부수기 ${x.opts.breaker ? '켬' : '끔'}</small></span><span class="ri-go">입장 ▶</span></button></li>`);
    if (resume) items.unshift(`<li><button class="room-item resume" data-id="${resume}">${avatar(MY_FACE, 'mine')}<span class="ri-txt"><span>하던 판으로 돌아가기</span><small>아직 끝나지 않은 판이 있어요</small></span><span class="ri-go">이어서 ▶</span></button></li>`);
    const html = items.join('') || '<li class="empty">열린 방이 없어요. <span>방을 만들어 친구를 불러 보세요!</span></li>';
    if (html !== roomsHtml) list.innerHTML = roomsHtml = html;
  };
  $('#rooms').addEventListener('click', async (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button.room-item');
    if (!b) return;
    sfx('click');
    try {
      const id = b.dataset.id!;
      enter(b.classList.contains('resume') ? await api.act('state', { id }) : await api.act('join', { id }));
    } catch (err) {
      toast(reasonText(err));
      void refresh();
    }
  });
  // 8초마다 다시 읽는다. 가려진 탭 · 창(AI · 방 만들기 등)이 떠 있는 동안은 쉬고, 화면으로 돌아오면 바로 한 번 읽는다
  const timer = setInterval(() => {
    if (document.hidden || document.querySelector('.sheet-wrap')) return;
    void refresh();
  }, HOME_POLL_MS);
  const onVis = () => document.visibilityState === 'visible' && void refresh();
  document.addEventListener('visibilitychange', onVis);
  await refresh();
}

function showRules() {
  const w = sheet(`<h2>📖 시아벽바둑 규칙</h2><ol class="rules">
    <li>7×7 판에서 한 사람당 말 2개. <b>1번 → 2번 → 2번 → 1번</b> 순서로 빈 칸에 놓아요.</li>
    <li>내 차례에는 말 하나를 <b>한 칸이나 두 칸</b> 꼭 움직이고 (제자리는 안 돼요), 그 말 옆에 <b>벽을 꼭 하나</b> 세워요.</li>
    <li>벽과 다른 말은 지나갈 수 없어요.</li>
    <li>모든 말이 벽으로 나뉘어 서로 다른 사람 말과 같은 구역에 없으면 끝! 내 말만 있는 구역의 칸 수가 점수예요.</li>
    <li>점수가 같으면 무승부. 한 차례는 <b>20초</b>, 넘기면 벽이 아무 데나 세워지고 3번 이어서 넘기면 져요.</li>
    <li>벽 부수기(옵션): 한 판에 한 번, 내 말에 붙은 벽 하나를 없애고 둘 수 있어요.</li>
    <li>AI 보통 · 어려움과 1:1 대전은 전적과 해피코인에 들어가요 (AI는 하루 ${PER_DAY}판까지, 쉬움은 연습).</li>
    <li><b>⚡ 빠른 대전</b>은 비슷한 실력의 상대와 바로 붙어요. 이기면 <b>실력 점수</b>가 오르고 지면 내려가요 (방에서 한 판 · 재대결 · AI 대전은 점수가 없어요).</li>
  </ol><button class="btn primary" id="ok">알겠어요</button>`);
  $('#ok', w).addEventListener('click', () => w.remove());
}

// 첫 판 도우미: 처음엔 쉬움이 골라져 있고(마지막에 고른 난이도를 기억), 첫 AI 판 전에 규칙 세 줄을 한 번 보여 준다.
// (서툰 사람 봇: 보통 상대 5% · 쉬움 상대 48% 승 — 첫 판이 보통이면 거의 진다)
const LEVEL_KEY = 'siawall:level';
const COACH_KEY = 'siawall:coached';
const LEVELS = ['easy', 'normal', 'hard'] as const;
function store(key: string, v?: string): string | null {
  try {
    if (v !== undefined) localStorage.setItem(key, v);
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function savedLevel(): string {
  const v = store(LEVEL_KEY);
  return v && (LEVELS as readonly string[]).includes(v) ? v : 'easy';
}
const levelNote = (lv: string) =>
  lv === 'easy' ? '처음이면 쉬움부터! (연습이라 기록하지 않아요)' : '보통 · 어려움은 전적과 해피코인에 들어가요';

/** 처음 하는 사람에게 한 번: 무엇을 하는 게임인지 (판이 시작되기 전이라 20초 시계가 돌지 않는다) */
function coachSheet(go: (b: HTMLButtonElement) => Promise<boolean>) {
  const w = sheet(`<h2>처음이면 이렇게!</h2>
    <div class="coach">${guideSvg()}</div>
    <ol class="rules coach-rules">
      <li>먼저 말 2개를 빈 칸에 놓아요.</li>
      <li>내 차례마다 <b>말 하나를 1~2칸 옮기고, 그 옆에 벽 하나</b>를 세워요.</li>
      <li>벽으로 상대 말과 갈라지면 끝! <b>내 말만 있는 구역의 칸 수</b>가 점수예요 — 넓은 쪽에 내 말을 두고 상대는 좁은 곳에 가둬요.</li>
    </ol>
    <button class="btn primary big" id="coachGo">알겠어요, 시작 ▶</button>`);
  // 판이 만들어질 때까지 (콜드 스타트 1–2초) 창을 남겨 두고 버튼만 막는다 — 창이 먼저 사라지면 다시 AI 대전을 눌러 판이 두 번 만들어졌다
  const b = $<HTMLButtonElement>('#coachGo', w);
  b.addEventListener('click', async () => {
    if (b.disabled) return;
    const label = b.textContent;
    b.textContent = '잠깐만요…';
    if (await go(b)) {
      store(COACH_KEY, '1');
      w.remove();
    } else {
      b.textContent = label;
    }
  });
}
let aiStarting = false;

function aiSheet() {
  sfx('click');
  const lv0 = savedLevel();
  const w = sheet(`<h2>🤖 AI 대전</h2>
    <label>난이도</label><div class="seg" data-name="level">${LEVELS.map((v) => `<button class="${v === lv0 ? 'on' : ''}" data-v="${v}">${{ easy: '쉬움', normal: '보통', hard: '어려움' }[v]}</button>`).join('')}</div>
    ${optsHtml({ first: 'random', breaker: false }, true)}
    <p class="note" id="lvnote">${levelNote(lv0)}</p>
    <button class="btn primary big" id="start">시작 ▶</button>`);
  wireSegs(w, () => {
    const lv = w.querySelector('.seg[data-name="level"] .on')?.getAttribute('data-v') ?? 'easy';
    $('#lvnote', w).textContent = levelNote(lv);
  });
  $('#start', w).addEventListener('click', async () => {
    const level = w.querySelector('.seg[data-name="level"] .on')?.getAttribute('data-v') ?? 'easy';
    const opts = readOpts(w);
    store(LEVEL_KEY, level);
    const begin = async (b: HTMLButtonElement): Promise<boolean> => {
      if (aiStarting) return false;   // AI 판 시작은 한 번에 하나만
      aiStarting = true;
      b.disabled = true;
      try {
        enter(await api.act('ai', { level, opts }));
        return true;
      } catch (e) {
        b.disabled = false;
        toast(reasonText(e));
        return false;
      } finally {
        aiStarting = false;
      }
    };
    if (!store(COACH_KEY)) return coachSheet(begin);
    await begin($<HTMLButtonElement>('#start', w));
  });
}

function roomSheet() {
  sfx('click');
  const w = sheet(`<h2>👥 방 만들기</h2>${optsHtml({ first: 'random', breaker: false }, false)}
    <p class="note">방을 만들면 초대 링크를 친구에게 보낼 수 있어요</p><button class="btn primary big" id="make">만들기 ▶</button>`);
  wireSegs(w);
  $('#make', w).addEventListener('click', async () => {
    const b = $<HTMLButtonElement>('#make', w);
    b.disabled = true;
    try {
      enter(await api.act('create', { opts: readOpts(w) }));
    } catch (e) {
      b.disabled = false;
      toast(reasonText(e));
    }
  });
}

/** 서버 답의 판으로 맞는 화면에 */
function enter(r: Reply) {
  const g = r.game;
  if (!g) return void showHome();
  if (g.status === 'waiting') return showRoom(g);
  if (g.status === 'cancelled') {
    toast('없어진 방이에요');
    return void showHome();
  }
  showGame(g, r.record ?? null);
}

// ---------------- 다시 보기 ----------------
// 끝난 판을 처음부터 다시 본다 (기보). 보기만 한다: 이 구역이 서버에 하는 일은 목록 읽기와 판 하나 읽기 둘뿐이고,
// 판을 보여 주는 화면(ui/replay.ts)은 서버 연결을 가져오지도 않는다 — 전적 · 해피코인 · 미션 · 기기 저장에 닿지 않는다 (tests/replay.test.ts 가 지킨다)

/** 다시 보기 화면으로. back = [나가기]를 눌렀을 때 갈 곳. 앞 화면은 setScreen 이 치운다 (판 화면이었으면 그 시계 · 읽기 · 알림 듣기가 꺼진다) */
function showReplay(src: ReplaySource, back: () => void) {
  let stop = () => undefined as void;
  setScreen('<div class="screen replay" id="replay"></div>', () => stop());
  stop = mountReplay($('#replay'), src, { onExit: back, sfx });
}

type ReplayTab = 'mine' | 'top';

/** 홈의 [🎬 다시 보기]: 지난 판 목록 (내 대국 · 고수 대국). 줄을 누르면 그 판을 읽어 와서 다시 본다 */
function replaySheet(tab0: ReplayTab = 'mine') {
  sfx('click');
  let tab = tab0;
  let lists: ReplayLists | null = null;
  let got: 'loading' | 'ready' | 'failed' = 'loading';
  let opening = false;
  const tabBtn = (v: ReplayTab, label: string) => `<button class="${v === tab ? 'on' : ''}" data-v="${v}">${label}</button>`;
  const w = sheet(`<h2>🎬 지난 판 다시 보기</h2>
    <div class="seg" data-name="rptab">${tabBtn('mine', '내 대국')}${tabBtn('top', '고수 대국')}</div>
    <ul class="rp-list" id="rpList" aria-live="polite"></ul>
    <p class="note" id="rpNote"></p>`);
  const list = $('#rpList', w);
  const meta = (at: number, plies: number) => [whenText(at), `${plies}수`].filter(Boolean).join(' · ');
  // 규칙 버전이 지금과 다른 판은 다시 둘 수 없다 → '이전 버전' (누를 수 없다)
  const go = (rules: number) => (canReplay(rules) ? '<span class="ri-go">보기 ▶</span>' : '<span class="ri-go old">이전 버전</span>');
  const item = (id: string, rules: number, body: string) =>
    `<li><button class="room-item rp-item" data-id="${id}"${canReplay(rules) ? '' : ' disabled'}>${body}${go(rules)}</button></li>`;
  const paint = () => {
    $('#rpNote', w).textContent = tab === 'mine' ? '내가 둔 최근 10판이에요' : '랭킹 10위 안에 든 사람의 최근 1:1 대국이에요';
    if (got !== 'ready' || !lists) {
      list.innerHTML = `<li class="empty">${got === 'failed' ? '불러오지 못했어요' : '불러오는 중…'}</li>`;
      return;
    }
    const rows = tab === 'mine'
      ? lists.mine.map((r) => {
        const res = r.winner === null ? ['draw', '무'] : r.winner === r.seat ? ['win', '승'] : ['lose', '패'];
        const name = r.kind === 'ai' ? aiName(r.level) : r.opp ?? '상대';
        return item(r.id, r.rules, `${avatar(oppFace(r.id), 'theirs')}<span class="ri-txt"><span><b data-nobrand>${esc(name)}</b></span><small>${meta(r.at, r.plies)}</small></span><span class="rp-res ${res[0]}">${res[1]}</span>`);
      })
      : lists.top.map((r) => {
        const who = (i: 0 | 1) => `<b data-nobrand${r.winner === i ? ' class="won"' : ''}>${r.winner === i ? '🏆 ' : ''}${esc(r.names[i])}</b>`;
        return item(r.id, r.rules, `<span class="ri-txt"><span class="rp-vs">${who(0)}<i>vs</i>${who(1)}</span><small>${meta(r.at, r.plies)}${r.winner === null ? ' · 무승부' : ''}</small></span>`);
      });
    list.innerHTML = rows.join('') || '<li class="empty">아직 다시 볼 판이 없어요</li>';
  };
  const load = async () => {
    got = 'loading';
    paint();
    try {
      lists = await api.replays();
      got = 'ready';
    } catch {
      got = 'failed';
    }
    if (w.isConnected) paint();
  };
  wireSegs(w, () => {
    tab = w.querySelector('.seg[data-name="rptab"] .on')?.getAttribute('data-v') === 'top' ? 'top' : 'mine';
    // 못 불러왔으면 탭을 누를 때 다시 읽는다
    if (got === 'failed') void load();
    else paint();
  });
  list.addEventListener('click', async (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button.rp-item');
    if (!b || b.disabled || opening) return;
    opening = true;
    sfx('click');
    try {
      const src = sourceOf(await api.replay(b.dataset.id!));
      if (!w.isConnected) return; // 그 사이 창을 닫았다
      // 규칙으로 다시 둔 판이 저장된 판과 다르면 보여 주지 않는다
      if (!buildReplay(src.state)) return toast(REPLAY_REFUSED);
      const from = tab;
      showReplay(src, () => {
        void showHome();
        replaySheet(from);
      });
    } catch (err) {
      // 목록에서 빠진 판 · 볼 수 없는 판은 모두 같은 답 ('no game')
      toast(err instanceof ApiError ? (err.message === 'no game' ? REPLAY_REFUSED : reasonText(err)) : '불러오지 못했어요');
    } finally {
      opening = false;
    }
  });
  void load();
}

// ---------------- 빠른 대전 (상대 찾기) ----------------
// 찾는 동안 QUICK_POLL_MS 마다 서버(quick)를 부른다. 짝은 서버가 고르고, 판이 시작되면 답에 판이 실려 온다.
// 탭이 가려지면 (다른 앱 · 화면 잠금 · 탭 닫기) 찾기를 쉰다: 서버의 내 줄을 바로 쉬게 해서 (quick { rest }), 안 보는 사이에 짝이 되어
// 판이 시작되지 않게 한다. 다시 보이면 이어서 찾는다 — 오래 쉬었으면 (QUICK_KEEP_MS) 서버가 기다린 시간을 처음부터 다시 센다.

/** 이만큼 찾아도 없으면 그만 찾는다 (찾는 사람이 없는 시간에 화면만 켜 두지 않게) */
const QUICK_GIVE_UP_MS = 180_000;
/** 이만큼 지나도 없으면 다른 방법을 알려 준다 */
const QUICK_HINT_MS = 20_000;
/** 쉬기 요청의 답을 이만큼까지만 기다렸다가 다시 찾는다 */
const REST_WAIT_MS = 1500;
/** ⚡ 를 누르고 이만큼까지만 '시작하는 부름'을 보낸다 (showQuick 의 started). 첫 부름이 답 없이 끊겨도 한 번은 더 보낼 수 있게 그 시간보다 길다 */
const QUICK_START_MS = FN_TIMEOUT_MS + 5_000;
/**
 * 나가기 안내의 여유. 시작한 지 SHORT_MS 가 되기 이만큼 전부터는 '기록 없이 끝나요'라고 하지 않는다:
 * 서버는 나가기가 닿은 때로 재니까, 경계 바로 앞에서 누르면 닿았을 때는 이미 지나 있을 수 있다 (알린 것보다 나쁘게 끝나지 않게)
 */
const LEAVE_MARGIN_MS = 3000;
/** 빠른 대전 결과 창에서 점수 결과를 기다리며 판을 더 읽는 시간 (기록이 한 번 실패해도 서버가 5초 뒤 다시 한다) */
const RATE_WAIT_MS = 20_000;

function showQuick() {
  sfx('click');
  /** 찾기를 시작한 때 (오래 쉬었다 돌아오면 다시 센다 — 서버도 그때부터 다시 센다) */
  let began = Date.now();
  let closed = false;
  /**
   * 서버가 찾기 시작을 받았다. 시작하는 부름 ({ start: true }) 만 하던 방 · 판을 정리한다 (방 만들기 · AI 대전과 같다).
   * 이어서 부르는 것 ({ start: false }) 은 정리하지 않는다 — 찾는 사이에 다른 창에서 연 방 · 판이 2초 만에 닫히거나 기권되지 않게.
   * 답을 못 받으면 시작하는 부름을 다시 보내되, 누른 지 QUICK_START_MS 까지만: 연결이 오래 끊겼다 돌아온 기기가
   * 그 사이 다른 기기에서 시작한 판을 정리하지 않게 (그때까지 못 닫은 예전 판이 있으면 서버가 알려 주고 찾기가 끝난다)
   */
  let started = false;
  const pressed = Date.now();
  /** 탭이 가려져 찾기를 쉬는 중 (서버의 내 줄도 쉰다) · 쉬기 시작한 때 */
  let resting = false;
  let restedAt = 0;
  /**
   * 보낸 쉬기 요청들. 다시 찾을 때는 이것들이 서버에 닿은 뒤에 부른다 — 요청은 보낸 순서대로 닿는다는 보장이 없어서,
   * 늦게 닿은 쉬기가 방금 다시 살린 내 줄을 또 쉬게 하거나 방금 들어간 줄에서 나를 빼내지 않게
   */
  let rests: Promise<unknown> = Promise.resolve();
  /** 보낸 quick 의 답을 기다리는 중 (그만 찾기는 이것이 끝난 뒤에 줄을 닫는다) */
  let flight: Promise<void> | null = null;
  /** 내가 있는 줄 (내 줄이거나 들어간 상대의 줄) — 알림 채널 이름 */
  let rowId = '';
  let unlisten = () => undefined as void;
  const NOTE = '비슷한 실력의 상대를 찾고 있어요. 찾으면 바로 시작해요!';
  setScreen(`<div class="screen quick">
    <header class="top"><button class="btn small" id="out">← 그만 찾기</button><span class="me">⚡ 빠른 대전</span><span></span></header>
    <div class="panel players"><div class="slot mine">${avatar(MY_FACE, 'mine', 'big')}<b data-nobrand>${esc(user.nickname)}</b><small>나</small></div>
      <div class="vs">VS</div><div class="slot theirs wait"><span class="ava big empty">?</span><b id="qopp">찾는 중…</b><small id="qsec">0초</small></div></div>
    <p class="note" id="qnote" aria-live="polite">${NOTE}</p>
    <div class="panel"><h3>빠른 대전은</h3><ul class="rules">
      <li>이기면 <b>실력 점수</b>가 오르고 지면 내려가요.</li>
      <li>선은 무작위로 정하고, 벽 부수기는 없어요.</li>
      <li>나가거나 시간을 3번 넘기면 진 것으로 쳐요.</li>
      <li>20초 안에 끝난 판 · 무승부는 점수가 그대로예요.</li>
    </ul></div>
  </div>`, () => {
    closed = true;
    clearInterval(timer);
    clearInterval(clock);
    unlisten();
    document.removeEventListener('visibilitychange', onVis);
    window.removeEventListener('pagehide', rest);
    window.removeEventListener('pageshow', onVis);
  });
  const listenTo = (id: string) => {
    if (!id || id === rowId) return;
    rowId = id;
    unlisten();
    // 상대가 내 줄에 들어오면 (내가 방장) · 방장이 판을 시작하면 (내가 들어간 쪽) 알림이 와서 바로 다시 부른다. 이어지면 '나 왔어요'를 알린다
    unlisten = api.listen(id, () => void poll(), () => void api.ping(id));
  };
  const once = async () => {
    try {
      await rests;
      // 기다리는 사이에 닫혔거나 또 가려졌으면 부르지 않는다
      if (closed || resting) return;
      const r = await api.act('quick', { start: !started && Date.now() - pressed < QUICK_START_MS });
      started = true;
      // 그만 찾기를 누른 뒤에 온 답: 화면은 그대로 둔다 (stop 이 서버에 다시 물어 정리한다)
      if (closed) return;
      // 쉬는 중에 온 답 (가려지기 직전에 보낸 것): 그 답이 살려 놓은 줄도 다시 쉬게 한다
      if (resting) return rest();
      if (r.elsewhere) {
        // 찾는 사이에 다른 창 · 다른 기기에서 방을 열었거나 판을 시작했다: 그쪽은 그대로 두고 여기서는 그만 찾는다 (내 찾는 줄은 서버가 닫았다)
        void showHome();
        toast('아직 열려 있는 방이나 판이 있어서 찾기를 그만뒀어요');
        return;
      }
      if (r.game) {
        const id = r.game.id;
        rowId = id;
        sfx('turn');
        // 판을 시작한 쪽(방장)이 상대에게 바로 알린다 (상대는 알림을 받고 다시 불러 판에 들어온다). 오래 붙잡지는 않는다
        if (r.game.host === api.me) await Promise.race([api.ping(id), new Promise((res) => setTimeout(res, 300))]);
        if (closed) return;
        enter(r);
        toast('상대를 찾았어요!');
        return;
      }
      if (r.quick) listenTo(r.quick.id);
      $('#qopp').textContent = r.quick?.matched ? '상대를 찾았어요!' : '찾는 중…';
    } catch (e) {
      if (closed) return;
      if (e instanceof ApiError && (e.message === 'game closed' || e.message === 'need login' || e.message === 'bad action')) {
        // 화면을 먼저 바꾸고 알린다 (화면이 바뀌면 떠 있던 알림은 지워진다)
        void showHome();
        toast(e.message === 'bad action' ? '잠시 후 다시 해 주세요' : reasonText(e));
      }
      // 연결 · 잠깐 바쁨은 다음에 다시 부른다
    }
  };
  const poll = () => {
    if (closed || resting || flight || document.hidden) return;
    flight = once().finally(() => (flight = null));
  };
  /**
   * 찾기를 쉰다 (탭이 가려졌다 · 닫힌다): 서버의 내 줄을 쉬게 한다 — 아무도 내 줄에 못 들어오고, 들어가 있던 줄에서는 나온다.
   * 이미 시작된 판은 그대로 둔다 (돌아오면 그 판으로 들어간다). 여러 번 불러도 된다
   */
  const rest = () => {
    if (closed) return;
    if (!resting) restedAt = Date.now();
    resting = true;
    rowId = '';
    unlisten();
    unlisten = () => undefined;
    // 답을 오래 기다리지는 않는다 (끊긴 연결에서 돌아와도 찾기는 이어지게)
    const sent = api.act('quick', { rest: true }).catch(() => undefined);
    rests = Promise.all([rests, Promise.race([sent, new Promise((res) => setTimeout(res, REST_WAIT_MS))])]);
  };
  /**
   * 그만 찾는다: 보낸 것이 끝나기를 기다렸다가 서버의 내 줄을 닫는다. 그사이 판이 시작됐으면 그 판에서 나간다
   * (방금 시작된 판이라 기록은 없다 — SHORT_MS). 전부터 두던 판이 있었으면 (답이 오기 전에 눌렀다) 그 판으로 간다
   */
  const stop = async (msg?: string) => {
    if (closed) return;
    closed = true;
    await flight?.catch(() => undefined);
    const r = await api.act('quick', { stop: true }).catch(() => null);
    if (r?.game?.status === 'playing') {
      // 넉넉히 SHORT_MS 의 절반 안: 나가기가 서버에 닿을 때까지도 기록 없는 판이게
      if (r.game.started === null || r.now - r.game.started >= SHORT_MS / 2) return enter(r);
      await api.act('leave', { id: r.game.id }).catch(() => undefined);
    }
    void showHome();
    if (msg) toast(msg);
  };
  $('#out').addEventListener('click', () => {
    $<HTMLButtonElement>('#out').disabled = true;
    void stop();
  });
  const onVis = () => {
    if (document.visibilityState !== 'visible') return rest();
    if (closed) return;
    if (resting) {
      // 돌아왔다: 이어서 찾는다. 오래 쉬었으면 서버가 기다린 시간을 지금부터 다시 센다 (QUICK_KEEP_MS — 서버는 마지막으로 다녀간 때부터,
      //   화면은 가려진 때부터 재서 QUICK_STALE_MS 만큼 일찍 잡는다) → 화면의 시계도 0초부터
      resting = false;
      if (Date.now() - restedAt > QUICK_KEEP_MS - QUICK_STALE_MS) {
        began = Date.now();
        $('#qnote').textContent = NOTE;
      }
      $('#qsec').textContent = `${Math.floor((Date.now() - began) / 1000)}초`;
      $('#qopp').textContent = '찾는 중…';
    }
    poll();
  };
  document.addEventListener('visibilitychange', onVis);
  window.addEventListener('pagehide', rest);
  // 뒤로 가기로 되살아난 화면 (bfcache): 보임 알림이 안 오는 브라우저에서도 이어서 찾게
  window.addEventListener('pageshow', onVis);
  const timer = setInterval(poll, QUICK_POLL_MS);
  const clock = setInterval(() => {
    // 쉬는 동안에는 화면을 그대로 둔다 (돌아오면 이어서 센다)
    if (resting) return;
    const ms = Date.now() - began;
    $('#qsec').textContent = `${Math.floor(ms / 1000)}초`;
    if (ms > QUICK_HINT_MS) $('#qnote').textContent = '지금은 찾는 사람이 적어요. 조금 더 기다리거나 AI 대전 · 방 만들기를 해 보세요';
    if (ms > QUICK_GIVE_UP_MS) void stop('지금은 상대가 없어요. 잠시 후 다시 해 보세요');
  }, 1000);
  poll();
}

// ---------------- 대기실 ----------------

function showRoom(g0: View) {
  let g = g0;
  let busy = false;
  const host = () => g.seat === 0;
  setScreen(`<div class="screen room">
    <header class="top"><button class="btn small" id="out">← 나가기</button><span class="me">대기실</span><span></span></header>
    <div class="panel players" id="players"></div>
    <div class="panel"><h3>방 옵션 <small id="optnote"></small></h3><div id="opts"></div></div>
    <button class="btn" id="invite">🔗 초대 링크 복사</button>
    <button class="btn primary big" id="go">시작</button>
  </div>`, () => {
    clearInterval(timer);
    unlisten();
    document.removeEventListener('visibilitychange', onVis);
  });
  const paint = () => {
    const name = (id: string | null) => (id ? esc(g.names[id] ?? '?') : '기다리는 중…');
    const hs: Side = host() ? 'mine' : 'theirs', gs: Side = host() ? 'theirs' : 'mine';
    const face = (sd: Side) => (sd === 'mine' ? MY_FACE : oppFace(g.id));
    $('#players').innerHTML = `<div class="slot ${hs}">${avatar(face(hs), hs, 'big')}<b data-nobrand>${name(g.host)}</b><small>방장${host() ? ' · 나' : ''}</small></div>
      <div class="vs">VS</div><div class="slot ${gs} ${g.guest ? '' : 'wait'}">${g.guest ? avatar(face(gs), gs, 'big') : '<span class="ava big empty">?</span>'}<b data-nobrand>${name(g.guest)}</b><small>상대${!host() ? ' · 나' : ''}</small></div>`;
    const box = $('#opts');
    if (!box.dataset.ready || !host()) {
      box.innerHTML = optsHtml(g.opts, false);
      box.dataset.ready = '1';
      box.classList.toggle('locked', !host());
      if (host()) wireSegs(box, () => void change());
    }
    $('#optnote').textContent = host() ? '누르면 바뀌어요' : '방장이 정해요';
    const go = $<HTMLButtonElement>('#go');
    go.classList.toggle('hidden', !host());
    go.disabled = !g.guest;
    go.textContent = g.guest ? '시작 ▶' : '상대를 기다리는 중…';
  };
  const change = async () => {
    try {
      g = (await api.act('opts', { id: g.id, opts: readOpts($('#opts')) })).game ?? g;
      api.ping(g.id);
    } catch (e) {
      toast(reasonText(e));
    }
  };
  let inFlight = false;
  /** 알림 채널이 이어져 있는가 · 마지막으로 읽기 시작한 때 */
  let live = false, polledAt = 0;
  const poll = async () => {
    if (busy || inFlight) return;
    inFlight = true;
    polledAt = Date.now();
    try {
      const r = await api.act('state', { id: g.id });
      if (!document.querySelector('.screen.room')) return;
      const had = g.guest;
      if (r.game) g = r.game;
      if (g.status !== 'waiting') return enter(r);
      if (!had && g.guest) sfx('turn');
      paint();
    } catch (e) {
      if (e instanceof ApiError && (e.message === 'no game' || e.message === 'room closed')) {
        toast('방이 닫혔어요');
        void showHome();
      }
    } finally {
      inFlight = false;
    }
  };
  // 상대가 들어오거나 방장이 시작하면 알림이 와서 바로 읽는다. 들어오자마자 '나 왔어요'를 한 번 알린다
  const unlisten = api.listen(g.id, () => void poll(), () => {
    live = true;
    void api.ping(g.id);
  }, () => (live = false));
  const onVis = () => document.visibilityState === 'visible' && void poll();
  document.addEventListener('visibilitychange', onVis);
  $('#out').addEventListener('click', async () => {
    busy = true;
    await api.act('leave', { id: g.id }).catch(() => undefined);
    void showHome();
  });
  $('#invite').addEventListener('click', async () => {
    const url = `${location.origin}${location.pathname}?room=${g.id}`;
    try {
      await navigator.clipboard.writeText(url);
      toast('초대 링크를 복사했어요');
    } catch {
      const w = sheet(`<h2>초대 링크</h2><p class="note">길게 눌러 복사한 다음 친구에게 보내 주세요</p>
        <input class="link-box" readonly value="${esc(url)}"/><button class="btn primary" id="ok">닫기</button>`);
      w.querySelector<HTMLInputElement>('.link-box')!.addEventListener('focus', (e) => (e.target as HTMLInputElement).select());
      w.querySelector('#ok')!.addEventListener('click', () => w.remove());
    }
  });
  $('#go').addEventListener('click', async () => {
    busy = true;
    try {
      const r = await api.act('start', { id: g.id });
      api.ping(g.id);
      enter(r);
    } catch (e) {
      busy = false;
      toast(reasonText(e));
    }
  });
  // 놓친 알림 대비 폴링: 알림 채널이 이어져 있으면 4.5초마다, 아니면 예전처럼 1.5초마다
  const timer = setInterval(() => {
    if (live && Date.now() - polledAt < ROOM_POLL_LIVE_MS - 50) return;
    void poll();
  }, 1500);
  paint();
}

// ---------------- 판 ----------------

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 숫자가 0 에서 data-to 까지 올라간다 (결과의 땅 수) */
/** 판 흔들기: 끝나면 클래스를 지운다 (한 번만 도는 짧은 움직임) */
let thudTimer = 0;
function thud(el: HTMLElement, hard: boolean) {
  if (calm()) return;
  // 앞선 흔들림의 지우기 예약이 남아 있으면 지운다 (0.6초 안에 이어진 다음 흔들림 — AI 의 빠른 답 · 부수기 — 이 중간에 끊기던 것)
  clearTimeout(thudTimer);
  el.classList.remove('thud', 'hard');
  void el.offsetWidth;
  el.classList.add('thud');
  el.classList.toggle('hard', hard);
  thudTimer = window.setTimeout(() => el.classList.remove('thud', 'hard'), 620);
}
function countUp(el: HTMLElement) {
  const to = Number(el.dataset.to ?? 0);
  if (calm() || to <= 0) return void (el.textContent = String(to));
  const ms = 500 + Math.min(700, to * 40);
  const t0 = performance.now();
  const step = (now: number) => {
    const k = Math.min(1, (now - t0) / ms);
    el.textContent = String(Math.round(to * (1 - (1 - k) ** 3)));
    if (k < 1 && el.isConnected) requestAnimationFrame(step);
    else el.textContent = String(to);
  };
  requestAnimationFrame(step);
}

/** 이겼을 때 터지는 색종이 (코드로 그린 조각들) */
function confetti(): string {
  const colors = ['--primary', '--team-a', '--team-b', '--win', '--white', '--primary-deep'];
  // 첫 물결 34조각 + 0.7초 뒤 양옆에서 한 번 더 20조각
  const bits = Array.from({ length: 54 }, (_, i) => {
    const late = i >= 34;
    const ang = -Math.PI / 2 + (Math.random() - 0.5) * (late ? 3.4 : 2.6);
    const far = (late ? 130 : 90) + Math.random() * 170;
    return `<i class="${i % 3 === 0 ? 'round' : i % 3 === 1 ? 'long' : ''}" style="--bx:${(Math.cos(ang) * far).toFixed(0)}px;--by:${(Math.sin(ang) * far).toFixed(0)}px;--r:${Math.round(Math.random() * 720 - 360)}deg;--d:${(late ? 700 : 0) + Math.round(Math.random() * 180)}ms;--c:var(${colors[i % colors.length]})"></i>`;
  }).join('');
  return `<div class="rays" aria-hidden="true"><i></i></div><div class="confetti" aria-hidden="true">${bits}</div>`;
}

type Mode = { k: 'idle' } | { k: 'pick'; p: number } | { k: 'wall'; p: number; to: number } | { k: 'break' };

/** quiet = 다시 보기에서 끝난 판으로 돌아왔다: 결과 창을 조용히 다시 띄운다 (소리 · 색종이 · 다음 난이도 기억은 처음 한 번만) */
function showGame(g0: View, record0: Record<string, unknown> | null, quiet = false) {
  let g = g0;
  let mode: Mode = { k: 'idle' };
  let broken: number | null = null;
  let sending = false;
  /** 여러 수를 하나씩 보여 주는 중 (AI 대답 · 상대 수 · 시간 초과) — 그동안은 누를 수 없다 */
  let animating = false;
  /** 마지막으로 시간 초과를 알린 때 (서버 시계가 조금 늦어 아직이라고 하면 2.5초 뒤 다시) */
  let timeoutSent = 0;
  let lastPly = g.state?.ply ?? -1;
  let record = record0;
  let resultShown = false;
  /** 이 판 화면을 떠났다 (홈 · 다시 보기 · 새 판). 그 뒤로는 서버를 읽지 않는다 — 늦게 끝난 읽기가 예약해 둔 다음 읽기도 나가지 않는다 */
  let closed = false;
  const me = g.seat;
  const opp: Seat = me === 0 ? 1 : 0;
  const oppName = g.kind === 'ai' ? `AI ${{ easy: '쉬움', normal: '보통', hard: '어려움' }[g.level ?? 'normal']}` : g.names[(me === 0 ? g.guest : g.host) ?? ''] ?? '상대';
  const myName = g.names[me === 0 ? g.host : g.guest ?? ''] ?? user.nickname;
  const faces: [typeof MY_FACE, ReturnType<typeof oppFace>] = [MY_FACE, oppFace(g.id)];
  /** 마지막으로 그린 판 (같은 판을 다시 그릴 때는 움직임을 되풀이하지 않는다) */
  let paintedPly: number | null = null;
  let paintedWalls: number[] | null = null;
  /** 내가 방금 고른 부수기 (한 번만 부서지는 모습) */
  let breakFx: Marks['fxBreak'] = null;
  let breakShown: number | null = null;
  /** 마지막으로 그린 판의 땅 주인 (새로 정해진 땅을 알아보려고) */
  let paintedOwner: number[] | null = null;
  /** 마지막으로 그린 판 그림 (효과를 뺀 모습) */
  let paintedSig = '';
  /** 땅이 정해지는 모습을 보여 준 뒤에 결과 창을 띄우려고 기다리는 중 */
  let resultPending = false;
  /** 시간 경고 소리를 마지막으로 낸 초 */
  let tickedAt = -1;
  /** 이 판이 미션에 들어가나 (AI 쉬움은 연습 — 기록하지 않는다) · 판 중 미션 알림 */
  const counts = g.kind === 'pvp' || g.level !== 'easy';
  const watch = createMissionWatch(MISSIONS, counts && g.status !== 'done' ? mis.today() : null, (m) => {
    toast(`🎯 미션 달성! ${misText(m)}`);
    sfx('coin');
  });

  setScreen(`<div class="screen game">
    <div class="pbar theirs" id="pb-opp"></div>
    <div class="board-wrap" id="board"></div>
    <div class="pbar mine" id="pb-me"></div>
    <div class="hint" id="hint"></div>
    <div class="actions"><button class="btn small" id="leave">나가기</button><button class="btn small hidden" id="brk">🔨 벽 부수기</button><button class="btn small hidden" id="cancel">↩ 다시 고르기</button><button class="btn small primary hidden" id="res">결과 보기</button></div>
  </div>`, () => {
    closed = true;
    clearInterval(poller);
    clearInterval(ticker);
    unlisten();
    document.removeEventListener('visibilitychange', onVis);
  });

  const st = () => g.state as State;
  // 테스트 모드(?local=1, localhost 에서만): 개발용 스크립트가 지금 판을 읽어 수를 고를 수 있게 (연출 확인용)
  if (LOCAL_MODE) (window as unknown as { __wall?: unknown }).__wall = { state: st, me };
  /** 판에서 지금 내 차례인가 (보내는 중 · 보여 주는 중이어도) */
  const myTurnRaw = () => g.status === 'playing' && st().turn === me && st().phase !== 'end';
  /** 지금 내가 누를 수 있나: 내 차례이고, 앞 수를 아직 보내는 중이 아니고, 여러 수를 보여 주는 중도 아닐 때 */
  const myTurn = () => !animating && !sending && myTurnRaw();
  /** 부수기를 고른 판 (보여 주기 · 갈 곳 계산용) */
  const view = (): State => {
    if (broken === null) return st();
    const s = clone(st());
    s.walls[broken] = 0;
    return s;
  };

  function marks(): Marks {
    const s = view();
    if (!myTurn()) return {};
    if (s.phase === 'place') {
      const taken = new Set([...s.pieces[0], ...s.pieces[1]]);
      return { placeChoices: [...Array(49).keys()].filter((c) => !taken.has(c)) };
    }
    if (mode.k === 'break') return { breakChoices: breakable(st(), me) };
    if (mode.k === 'pick') return { picked: mode.p, reach: reach(s, me, mode.p), broken };
    if (mode.k === 'wall') return { picked: mode.p, ghost: { p: mode.p, to: mode.to }, wallChoices: freeSides(s.walls, mode.to), broken };
    return { broken };
  }

  function bar(seat: Seat) {
    const s = st();
    const t = territory(s);
    const name = seat === me ? myName : oppName;
    const turn = g.status === 'playing' && s.turn === seat;
    const brk = s.opts.breaker ? `<span class="tag brk ${s.breakUsed[seat] ? 'used' : ''}">🔨${s.breakUsed[seat] ? ' 씀' : ' 1'}</span>` : '';
    const first = s.first === seat ? '<span class="tag first">1번</span>' : '<span class="tag">2번</span>';
    const sd: Side = seat === me ? 'mine' : 'theirs';
    // 빠른 대전 판 표시는 상대 띠에 한 번만
    const quick = g.quick && seat === opp ? '<span class="tag quick">⚡ 빠른 대전</span>' : '';
    return `${avatar(faces[seat === me ? 0 : 1], sd)}<span class="who"><b data-nobrand>${esc(name)}</b><span class="tags">${first}${brk}${quick}</span></span>
      <span class="score ${sd}"><em>땅</em><b>${s.phase === 'place' ? 0 : t.score[seat]}</b></span>
      <span class="timer ${turn ? 'on' : ''}" data-seat="${seat}"><svg viewBox="0 0 40 40" aria-hidden="true"><circle class="t-trk" cx="20" cy="20" r="15.5"/><circle class="t-arc" cx="20" cy="20" r="15.5" pathLength="100" transform="rotate(-90 20 20)"/></svg><i></i></span>`;
  }

  function hintText(): string {
    const s = st();
    if (g.status !== 'playing') return '';
    if (!myTurnRaw()) return g.kind === 'ai' ? 'AI가 생각하는 중…' : '상대 차례예요';
    if (sending || animating) return '잠깐만요…';
    if (s.phase === 'place') return `말을 놓을 빈 칸을 누르세요 (${s.pieces[me].filter((c) => c >= 0).length + 1}번째 말)`;
    if (mode.k === 'break') return '부술 벽을 누르세요 (내 말에 붙은 벽)';
    if (mode.k === 'idle') return broken !== null ? '벽을 부쉈어요! 움직일 말을 누르세요' : '움직일 내 말을 누르세요';
    if (mode.k === 'pick') return '갈 칸을 누르세요 (한 칸이나 두 칸)';
    return '세울 벽을 누르세요';
  }

  function paint() {
    const s = st();
    const animate = paintedPly !== s.ply;
    let fx = breakFx;
    breakFx = null;
    // 상대(또는 다시 읽은 판)가 부순 벽: 방금 전 판에서 누구 벽이었는지 보고 그 색으로 부순다
    if (animate && s.last?.b !== undefined && !(s.last.s === me && breakShown === s.last.b)) {
      const was = paintedWalls?.[s.last.b] ?? 0;
      fx = { e: s.last.b, owner: was ? (was - 1 === me ? 'mine' : 'theirs') : null };
    }
    if (animate) breakShown = null;
    // 새로 주인이 정해진 칸 (방금 전 판에서는 누구 땅도 아니던 칸)
    const owner = territory(s).owner;
    const claimed = animate && paintedOwner && s.phase !== 'place' ? owner.flatMap((o, c) => (o >= 0 && paintedOwner![c] < 0 ? [c] : [])) : [];
    if (claimed.length) {
      const mineToo = claimed.some((c) => owner[c] === me);
      setTimeout(() => sfx(mineToo ? 'coin' : 'fold'), 160);
    }
    paintedPly = s.ply;
    paintedWalls = [...s.walls];
    paintedOwner = s.phase === 'place' ? owner.map(() => -1) : owner;
    // 그림이 그대로면 판을 다시 만들지 않는다 (서버 답이 금방 와서 다시 그려도 움직이던 효과가 끊기지 않게)
    const base = { ...marks(), faces };
    const sig = boardSvg(view(), me, base);
    if (sig !== paintedSig) {
      paintedSig = sig;
      $('#board').innerHTML = animate || fx || claimed.length ? boardSvg(view(), me, { ...base, animate, fxBreak: fx, claimed }) : sig;
      // 벽이 쿵 내려앉을 때 · 부서질 때 판이 살짝 흔들린다 (부술 때 더 세게)
      if (fx || (animate && s.last?.w !== undefined)) thud($('#board'), !!fx);
    }
    $('#pb-me').innerHTML = bar(me);
    $('#pb-opp').innerHTML = bar(opp);
    $('#pb-me').classList.toggle('turn', g.status === 'playing' && s.turn === me);
    $('#pb-opp').classList.toggle('turn', g.status === 'playing' && s.turn === opp);
    $('#hint').textContent = hintText();
    // 벽 자리를 고르는 중(mode 'wall')에는 부수기를 보이지 않는다 (누르면 고른 자리가 풀린다 — 부수려면 '취소' 뒤에)
    const canBreak = myTurn() && s.phase === 'play' && broken === null && mode.k !== 'wall' && breakable(s, me).length > 0;
    $('#brk').classList.toggle('hidden', !canBreak && mode.k !== 'break');
    $('#brk').textContent = mode.k === 'break' ? '🔨 부수기 그만' : '🔨 벽 부수기';
    $('#cancel').classList.toggle('hidden', !(myTurn() && (mode.k === 'wall' || mode.k === 'pick' || broken !== null)));
    $('#res').classList.toggle('hidden', g.status !== 'done' || resultPending || !!document.querySelector('.result-wrap'));
    $('#leave').textContent = g.status === 'done' ? '홈으로' : '나가기';
    tick();
    if (g.status === 'done' && !resultShown) {
      if (!claimed.length || calm()) return showResult();
      // 마지막 땅이 칠해지는 것을 보고 나서 결과
      resultShown = true;
      resultPending = true;
      setTimeout(() => {
        resultPending = false;
        if (document.querySelector('.screen.game') && $('#board').isConnected && !document.querySelector('.result-wrap')) showResult();
      }, 1300);
    }
  }

  function tick() {
    if (!document.querySelector('.screen.game')) return;
    document.querySelectorAll<HTMLElement>('.timer').forEach((el) => {
      const on = el.classList.contains('on') && g.deadline !== null;
      el.classList.toggle('run', on);
      const num = el.querySelector('i'), arc = el.querySelector<SVGCircleElement>('.t-arc');
      if (!num || !arc) return;
      if (!on) return void (num.textContent = '');
      const ms = Math.max(0, g.deadline! - api.now());
      const left = Math.ceil(ms / 1000);
      num.textContent = String(left);
      // 20초 동안 줄어드는 고리
      arc.style.strokeDashoffset = String(100 - Math.min(100, (ms / TURN_MS) * 100));
      el.classList.toggle('low', left <= 5);
    });
    // 내 시간이 5초 아래: 판 틀이 분홍으로 깜빡이고 1초마다 똑딱
    const leftMs = myTurnRaw() && !sending && g.deadline !== null ? g.deadline - api.now() : Infinity;
    const hurry = leftMs > 0 && leftMs <= 5000;
    $('#board').classList.toggle('hurry', hurry);
    if (hurry) {
      const sec = Math.ceil(leftMs / 1000);
      if (sec !== tickedAt) {
        tickedAt = sec;
        sfx('tick');
      }
    } else tickedAt = -1;
    // 내 시간이 다 됐으면 서버에 알린다 (서버가 마감을 확인하고 대신 둔다)
    if (myTurn() && g.deadline !== null && api.now() > g.deadline + 1600 && Date.now() - timeoutSent > 2500 && !sending) {
      timeoutSent = Date.now();
      void send('timeout', { id: g.id });
    }
  }

  const oppTurnText = g.kind === 'ai' ? 'AI 차례' : '상대 차례';
  /** 누구 차례인지 판 위에 크게 띄운다 */
  function banner(turn: Seat) {
    document.querySelector('.turn-banner')?.remove();
    const b = document.createElement('div');
    b.className = `turn-banner ${turn === me ? 'mine' : 'theirs'}`;
    b.innerHTML = `<span>${avatar(faces[turn === me ? 0 : 1], turn === me ? 'mine' : 'theirs')}<em>${turn === me ? '내 차례!' : oppTurnText}</em></span>`;
    // 판 위가 아니라 차례인 사람의 줄 위에 (방금 둔 수를 가리지 않게)
    const bar = $(turn === me ? '#pb-me' : '#pb-opp');
    b.style.top = `${bar.offsetTop + bar.offsetHeight / 2}px`;
    $('.screen.game').appendChild(b);
    setTimeout(() => b.remove(), 1100);
  }
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  /** 예전 판에서 기록을 따라 새 판까지의 중간 판들 (규칙으로 다시 둬서). 맞지 않으면 빈 목록 */
  function stepsBetween(a: State, b: State): State[] {
    if (b.ply - a.ply < 2 || b.ply - a.ply > 12) return [];
    try {
      const out: State[] = [];
      let s = a;
      for (let i = a.ply; i < b.ply - 1; i++) {
        const L = b.log[i];
        s = play(s, L.s, L.m);
        out.push(s);
      }
      return out;
    } catch {
      return [];
    }
  }
  let lastTurn: Seat | null = null;
  /** 판을 그리고, 차례가 바뀌었으면 알린다 */
  function showStep() {
    paint();
    const s = st();
    if (s) watch.update(liveStats(s, me));
    if (g.status === 'playing' && s.phase !== 'end' && s.turn !== lastTurn) {
      lastTurn = s.turn;
      banner(s.turn);
      if (s.turn === me) sfx('turn');
    }
  }

  async function apply(r: Reply) {
    if (r.game && r.game.id !== g.id) return enter(r); // 재대결로 새 판
    if (!r.game) return;
    const before = g.state?.ply ?? -1;
    // 한 번에 여러 수가 왔으면 (내 수 + AI 대답, 상대 수 + 시간 초과 …) 하나씩 보여 준다
    const steps = g.state && r.game.state && r.game.id === g.id ? stepsBetween(g.state, r.game.state) : [];
    if (steps.length) {
      animating = true;
      mode = { k: 'idle' };
      broken = null;
      const live = r.game;
      for (const s of steps) {
        if (!document.querySelector('.screen.game')) return;
        g = { ...live, status: 'playing', state: s };
        sfx(s.last?.s === me ? 'click' : 'chip');
        showStep();
        // 다음 수가 AI 수면 AI 가 생각한 시간만큼 (서버가 기록에 남긴 t), 아니면 예전처럼
        const nx = live.state?.log[s.ply];
        await wait(g.kind === 'ai' && nx && nx.s !== me && nx.t ? nx.t : s.last?.s === me ? 650 : 800);
      }
      animating = false;
    }
    g = r.game;
    if (r.record) record = r.record;
    const rm = recordMissions(r.record, api.me);
    if (rm) {
      mis.set(rm);
      if (rm.gained) sfx('coin');
    }
    if ((g.state?.ply ?? -1) !== before) {
      mode = { k: 'idle' };
      broken = null;
      if (g.state && g.state.ply > lastPly) {
        const L = g.state.last;
        sfx(L && L.s !== me ? 'chip' : 'click');
      }
      lastPly = g.state?.ply ?? -1;
    }
    showStep();
  }

  /**
   * 서버에 보낸다. local = 내 수를 이 기기에서 먼저 둔 판 (서버 답을 기다리지 않고 바로 보여 준다 — 서버 한 번에 0.3~1초).
   * 서버가 거절하면 서버 판으로 되돌린다. 둔 뒤에는 상대에게 알린다 (1:1 이면 상대 화면이 바로 읽는다).
   */
  async function send(action: string, args: Record<string, unknown>, local?: State) {
    sending = true;
    if (local) {
      g = { ...g, state: local, deadline: null };
      mode = { k: 'idle' };
      broken = null;
      lastPly = local.ply;
      showStep();
    }
    const shownAt = Date.now();
    try {
      const r = await api.act(action, args);
      if (g.kind === 'pvp') api.ping(g.id);
      // AI 대답이 너무 빨리 오면 내 수를 볼 틈이 없다: 내 수를 먼저 보이고, AI 가 생각한 시간(서버가 기록에 남긴 t, 0.5~2초 —
      // 어려운 자리일수록 길다)이 지나서 AI 수를 보인다. 서버 답이 늦었으면 그만큼 덜 기다린다. t 가 없는 옛 기록은 0.7초.
      // 다음 기록이 AI 수가 아니면 (내 수로 판이 끝남 · AI 가 움직일 수 없어 건너뜀) 기다리지 않는다
      if (local && g.kind === 'ai') {
        const nx = r.game?.state?.log[local.ply];
        if (nx && nx.s !== me) await wait(Math.max(0, (nx.t || 700) - (Date.now() - shownAt)));
      }
      await apply(r);
    } catch (e) {
      toast(reasonText(e));
      try {
        await apply(await api.act('state', { id: g.id }));
      } catch { /* 다음 읽기에 */ }
    } finally {
      sending = false;
      if (document.querySelector('.screen.game')) paint();
    }
  }

  /** 내 수를 이 기기에서 먼저 둔 판 (규칙이 거절하면 undefined → 서버 답을 기다린다) */
  function ahead(m: Move): State | undefined {
    try {
      return play(st(), me, m);
    } catch {
      return undefined;
    }
  }

  /** 눌러도 되는 것이 없을 때: 아래 안내 글을 한 번 흔들어 지금 할 일을 가리킨다 */
  const nudge = () => {
    const el = $('#hint');
    el.classList.remove('nudge');
    void el.offsetWidth;
    el.classList.add('nudge');
  };
  $('#board').addEventListener('click', (e) => {
    // 상대 차례에 판을 누르면: 안내 글('상대 차례예요')을 흔든다
    if (g.status === 'playing' && !myTurnRaw() && hitOf(e.target)) return nudge();
    if (!myTurn() || sending) return;
    const h = hitOf(e.target);
    if (!h) return;
    const s = view();
    if (s.phase === 'place') {
      if (h.k === 'cell' && marks().placeChoices?.includes(h.c)) {
        sfx('click');
        const m = { k: 'place', c: h.c } as const;
        void send('move', { id: g.id, ply: s.ply, move: m }, ahead(m));
      }
      return;
    }
    if (mode.k === 'break') {
      if (h.k === 'break' && breakable(st(), me).includes(h.e)) {
        const was = st().walls[h.e];
        broken = h.e;
        breakFx = { e: h.e, owner: was - 1 === me ? 'mine' : 'theirs' };
        breakShown = h.e;
        mode = { k: 'idle' };
        sfx('slap');
        paint();
      }
      return;
    }
    if (h.k === 'piece') {
      // 규칙 2: 제자리가 없다 — 갈 곳이 없는 말은 고를 수 없다
      if (!reach(s, me, h.p).some((c) => freeSides(s.walls, c).length)) return toast('그 말은 움직일 수 있는 칸이 없어요');
      mode = { k: 'pick', p: h.p };
      sfx('click');
      return paint();
    }
    if (mode.k === 'pick' && h.k === 'cell') {
      if (reach(s, me, mode.p).includes(h.c)) {
        if (!freeSides(s.walls, h.c).length) return toast('그 칸은 벽을 세울 자리가 없어요');
        mode = { k: 'wall', p: mode.p, to: h.c };
        sfx('step');
        paint();
      } else toast('거기는 못 가요 · 한 칸이나 두 칸만');
      return;
    }
    // 말을 고르기 전에 빈 칸을 누르면: 안내 글('움직일 내 말을 누르세요')을 흔든다
    if (mode.k === 'idle' && h.k === 'cell') return nudge();
    if (mode.k === 'wall') {
      if (h.k === 'wall') return commitWall(h.e);
      if (h.k === 'cell' && reach(s, me, mode.p).includes(h.c) && freeSides(s.walls, h.c).length) {
        mode = { k: 'wall', p: mode.p, to: h.c };
        paint();
      }
    }
  });
  /** 벽 자리를 정해 수를 보낸다 */
  function commitWall(e: number) {
    if (mode.k !== 'wall' || !myTurn() || !freeSides(view().walls, mode.to).includes(e)) return;
    const m: Move = { k: 'move', p: mode.p, to: mode.to, w: e, ...(broken !== null ? { b: broken } : {}) };
    sfx('chip');
    void send('move', { id: g.id, ply: st().ply, move: m }, ahead(m));
  }
  // 벽 미리 보기: 손가락(마우스)이 닿은 자리의 벽을 내 벽 모습으로 보여 주고, 떼면 세운다. 누른 채 다른 자리로 옮겨 떼어도 된다
  const boardEl = $('#board');
  let downWall: number | null = null;
  const wallAt = (ev: PointerEvent): number | null => {
    const w = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('#board [data-wall]');
    return w ? Number(w.getAttribute('data-wall')) : null;
  };
  const aim = (e: number | null) => {
    boardEl.querySelectorAll('.wall-choice').forEach((c) => c.classList.toggle('aim', e !== null && Number(c.getAttribute('data-choice')) === e));
    boardEl.classList.toggle('aiming', e !== null);
  };
  boardEl.addEventListener('pointerdown', (ev) => {
    if (mode.k !== 'wall' || !myTurn()) return;
    downWall = wallAt(ev);
    aim(downWall);
  });
  boardEl.addEventListener('pointermove', (ev) => {
    if (mode.k !== 'wall' || !myTurn()) return;
    if (ev.pointerType === 'mouse' || downWall !== null) aim(wallAt(ev));
  });
  boardEl.addEventListener('pointerup', (ev) => {
    const e = mode.k === 'wall' ? wallAt(ev) : null;
    const slid = downWall !== null && e !== null && e !== downWall;
    downWall = null;
    if (ev.pointerType !== 'mouse') aim(null);
    if (slid) commitWall(e!); // 같은 자리에서 뗐으면 click 이 세운다
  });
  for (const type of ['pointercancel', 'pointerleave'] as const) {
    boardEl.addEventListener(type, () => {
      downWall = null;
      aim(null);
    });
  }
  $('#brk').addEventListener('click', () => {
    if (mode.k === 'wall') return;
    mode = mode.k === 'break' ? { k: 'idle' } : { k: 'break' };
    sfx('toggle');
    paint();
  });
  $('#cancel').addEventListener('click', () => {
    mode = { k: 'idle' };
    broken = null;
    paint();
  });
  $('#res').addEventListener('click', () => {
    resultShown = false;
    paint();
  });
  $('#leave').addEventListener('click', () => {
    if (g.status !== 'playing') return void leaveTo();
    const recorded = g.kind === 'pvp' || g.level !== 'easy';
    const lose = `<b>패배</b>로 기록돼요${g.quick ? ' (실력 점수도 내려가요)' : ''}`;
    // 시작하고 SHORT_MS 가 안 된 판은 기록하지 않는다 (wall_record) — 그때 나가면 패배도, 실력 점수 변화도 없다.
    // 창을 열어 둔 사이에 그 시간이 지나면 글이 바뀐다 (연 때 한 번만 정하면, 읽고 누르는 사이에 지나가 알린 것과 다르게 끝난다)
    const what = () => {
      if (!recorded) return '쉬움은 기록하지 않아요.';
      const early = SHORT_RULE && g.started !== null && api.now() - g.started < SHORT_MS - LEAVE_MARGIN_MS;
      return early ? `시작한 지 ${SHORT_MS / 1000}초가 안 돼서 지금 나가면 기록 없이 끝나요. ${SHORT_MS / 1000}초가 지나면 ${lose}.` : `지금 나가면 ${lose}.`;
    };
    let shown = what();
    const w = sheet(`<h2>나갈까요?</h2><p id="leaveWhat" aria-live="polite">${shown}</p>
      <div class="row"><button class="btn" id="no">계속 하기</button><button class="btn danger" id="yes">나가기</button></div>`);
    const live = setInterval(() => {
      if (!w.isConnected) return clearInterval(live);
      const now = what();
      if (now !== shown) $('#leaveWhat', w).innerHTML = shown = now;
    }, 250);
    $('#no', w).addEventListener('click', () => w.remove());
    $('#yes', w).addEventListener('click', () => void leaveTo());
  });
  /** 판에서 나간다. next = 그다음 화면 (기본 홈) */
  async function leaveTo(next: () => void = () => void showHome()) {
    const ok = await api.act('leave', { id: g.id }).then(() => true, () => false);
    // 1:1: 상대가 내 차례에 기다리지 않게 바로 알린다 (채널을 끊기 전에, 오래 붙잡지는 않게)
    if (ok && g.kind === 'pvp') await Promise.race([api.ping(g.id), new Promise((r) => setTimeout(r, 400))]);
    next();
  }

  function showResult() {
    resultShown = true;
    // 빠른 대전: 점수 결과가 아직 판에 없으면 (상대 기기가 방금 끝냈고 기록이 조금 늦다) 잠깐 더 읽는다
    if (g.quick && !g.rated) rateWaitUntil = Date.now() + RATE_WAIT_MS;
    const s = st();
    const r = s.result!;
    const win = r.winner === me, lose = r.winner === opp;
    if (!quiet) sfx(win ? 'win' : lose ? 'lose' : 'flip');
    const easyWin = win && g.kind === 'ai' && g.level === 'easy';
    // 쉬움을 이겼으면 다음에 AI 대전을 열 때 보통이 골라져 있게
    if (!quiet && easyWin && savedLevel() === 'easy') store(LEVEL_KEY, 'normal');
    const why = r.reason === 'leave' ? (win ? '상대가 나갔어요' : '나가서 졌어요') : r.reason === 'timeout' ? (win ? '상대가 시간을 3번 넘겼어요' : '시간을 3번 넘겼어요')
      : lose ? '상대 구역이 더 넓었어요. 벽으로 상대 말을 좁은 곳에 가두고, 내 말은 넓은 쪽에 두세요'
      : easyWin ? '잘했어요! 다음엔 보통에 도전해 보세요 — 보통부터 전적 · 해피코인에 들어가요' : '';
    const coin = record && typeof record.coins === 'object' && record.coins && (record.coins as Record<string, boolean>)[api.me] ? '<p class="coin">🪙 해피코인 +1</p>' : '';
    // 빠른 대전 판의 '20초 안' 안내는 점수 줄(rateHtml)이 한다
    const note = record?.status === 'limit' ? `<p class="note">오늘 AI 기록 ${PER_DAY}판을 다 채워서 기록하지 않았어요</p>`
      : record?.status === 'short' && !g.quick ? '<p class="note">20초 안에 끝난 판은 기록하지 않아요</p>'
      : g.kind === 'ai' && g.level === 'easy' ? '<p class="note">쉬움은 연습이라 기록하지 않아요</p>' : '';
    /**
     * 빠른 대전 판의 실력 점수 줄. 점수는 판을 끝낸 요청이 기록하면서 정해져 판(g.rated)에 실려 온다 —
     * 상대 기기가 끝낸 판이면 조금 늦게 온다 (그때 resultRepaint 가 다시 그린다)
     */
    const rateHtml = () => {
      if (!g.quick) return '';
      const mine = g.rated?.by?.[g.seat];
      if (mine) {
        const d = mine[1] - mine[0];
        // 그대로면 (0점에서 진 판) 오른 것도 내린 것도 아니다
        return `<p class="rate ${d > 0 ? 'up' : d < 0 ? 'down' : 'same'}">⚡ 실력 점수 ${mine[0]} → <b>${mine[1]}</b> <em>${d > 0 ? '+' : d < 0 ? '' : '±'}${d}</em> <small>${esc(tierOf(mine[1]).name)}</small></p>`;
      }
      const skip = g.rated?.skip;
      const why = skip === 'short' ? '20초 안에 끝난 판은 기록하지 않아요 (실력 점수도 그대로예요)'
        : skip === 'draw' ? '무승부는 실력 점수가 그대로예요'
        : skip === 'pair' ? `같은 상대와는 하루 ${RATED_PAIR_DAY}판까지만 실력 점수에 들어가요`
        : skip ? '이 판은 실력 점수에 들어가지 않았어요' : '';
      return why ? `<p class="note">${why}</p>` : '';
    };
    const w = document.createElement('div');
    w.className = 'result-wrap';
    // 빠른 대전의 재대결은 실력 점수가 없는 판이다 (점수는 빠른 대전으로 만난 판에서만 바뀐다) — 주 단추는 [다른 상대 찾기]
    const AGAIN_LABEL = () => (g.quick ? '재대결 (점수\u00a0없이)' : '재대결');
    const total = Math.max(1, r.score[me] + r.score[opp]);
    const sideHtml = (seat: Seat, sd: Side, label: string) =>
      `<div class="side ${sd}${r.winner === seat ? ' top' : ''}">${avatar(faces[sd === 'mine' ? 0 : 1], sd, 'big')}<b class="num" data-to="${r.score[seat]}">0</b><small>${label}</small></div>`;
    // 창이 화면보다 길면 (작은 휴대폰 + 미션 줄 + 빠른 대전 줄) 잘리지 않고 .result-scroll 안에서 스크롤된다
    w.innerHTML = `${win && !quiet ? confetti() : ''}<div class="result-scroll"><div class="result ${win ? 'win' : lose ? 'lose' : 'draw'}">
      <h2 class="ribbon"><span>${win ? '이겼어요!' : lose ? '졌어요…' : '무승부'}</span></h2>
      <div class="big-score">${sideHtml(me, 'mine', '내 땅')}<span class="colon">:</span>${sideHtml(opp, 'theirs', '상대 땅')}</div>
      <div class="split" aria-hidden="true"><i class="mine" style="--w:${(r.score[me] / total) * 100}%"></i><i class="theirs" style="--w:${(r.score[opp] / total) * 100}%"></i></div>
      <p class="why">${why || '내 말만 있는 구역의 칸 수예요'}</p>${coin}${note}<div id="resRate">${rateHtml()}</div>
      <div id="resMis"></div>
      ${g.quick ? '<button class="btn primary requeue" id="requeue">⚡ 다른 상대 찾기</button>' : ''}
      <div class="row"><button class="btn" id="home">홈으로</button><button class="btn${g.quick ? '' : ' primary'}" id="again">${AGAIN_LABEL()}</button></div>
      <div class="res-more"><button class="btn small" id="rpl">🎬 다시 보기</button><button class="link" id="see">판 보기</button></div></div></div>`;
    app().appendChild(w);
    // 오늘의 미션: 이 판을 기록한 답(record.missions)이 있으면 그것, 없으면(상대 기기가 기록함 · 아직 기록 전) 서버에서 다시 읽는다
    const paintMis = (v: MissionView | null) => {
      const el = w.querySelector<HTMLElement>('#resMis');
      if (el) el.innerHTML = v ? missionsHtml(v, misText, { compact: true }) : '';
    };
    const own = recordMissions(record, api.me);
    if (own) paintMis(own);
    else if (counts) {
      const today = mis.today();
      paintMis(today ? { ...today, gained: 0, newly: [] } : null);
      void mis.refresh().then(() => {
        const v = mis.today();
        if (v) paintMis({ ...v, gained: 0, newly: [] });
      });
    }
    w.querySelectorAll<HTMLElement>('.num').forEach(countUp);
    requestAnimationFrame(() => w.classList.add('show'));
    $('#res').classList.add('hidden');
    const again = $<HTMLButtonElement>('#again', w);
    const rpl = $<HTMLButtonElement>('#rpl', w);
    /** 재대결을 보내고 답을 기다리는 중 */
    let asking = false;
    const paintAgain = () => {
      const left = g.rematch.some((x) => x.startsWith('x:') && x !== `x:${api.me}`);
      const mine = g.rematch.includes(api.me);
      const theirs = g.rematch.some((x) => !x.startsWith('x:') && x !== api.me);
      if (g.kind === 'pvp') {
        again.disabled = left || mine;
        again.textContent = left ? '상대가 나갔어요' : mine ? '상대를 기다리는 중…' : theirs ? '재대결 (상대가 원해요!)' : AGAIN_LABEL();
      }
      // 재대결을 눌러 둔 동안은 다시 보기로 가지 않는다 (AI 판은 답이 오면, 1:1 은 상대가 받으면 새 판이 바로 시작되고 내 시계가 돈다)
      rpl.disabled = asking || (g.kind === 'pvp' && mine && !left);
      // 실력 점수 줄: 늦게 온 점수 결과도 보이게 (같은 글이면 다시 쓰지 않는다)
      const rate = w.querySelector<HTMLElement>('#resRate');
      const html = rateHtml();
      if (rate && rate.dataset.html !== html) {
        rate.dataset.html = html;
        rate.innerHTML = html;
      }
    };
    paintAgain();
    resultRepaint = paintAgain;
    // 방금 끝난 판을 처음부터 다시 본다 (지금 메모리에 있는 판 그대로 — 서버를 부르지 않는다). 나가면 이 결과 창으로 돌아온다
    rpl.addEventListener('click', () => {
      sfx('click');
      showReplay({ id: g.id, state: g.state, me, names: me === 0 ? [myName, oppName] : [oppName, myName] }, () => showGame(g, record, true));
    });
    $('#home', w).addEventListener('click', () => void leaveTo());
    // 빠른 대전: 이 판에서 나가고 바로 다음 상대를 찾는다
    w.querySelector<HTMLButtonElement>('#requeue')?.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).disabled = true;
      void leaveTo(showQuick);
    });
    $('#see', w).addEventListener('click', () => {
      w.remove();
      resultRepaint = null;
      paint();
    });
    again.addEventListener('click', async () => {
      again.disabled = true;
      asking = true;
      rpl.disabled = true;
      try {
        const res = await api.act('rematch', { id: g.id });
        if (g.kind === 'pvp') api.ping(g.id);
        if (res.game && res.game.id !== g.id) return enter(res);
        if (res.game) g = res.game;
        asking = false;
        paintAgain();
      } catch (e) {
        asking = false;
        toast(reasonText(e));
        paintAgain();
      }
    });
  }
  let resultRepaint: (() => void) | null = null;
  /** 빠른 대전 결과 창: 이때까지는 점수 결과(g.rated)가 올 때까지 판을 더 읽는다 */
  let rateWaitUntil = 0;

  // 상대 차례 · 결과(재대결 기다림 · 빠른 대전 점수 기다림)에서는 자주 읽는다. 내 차례에는 마감 확인만
  let polling = false;
  /** 바쁠 때 온 알림은 끝난 뒤 한 번 더 읽는다 (놓치지 않게) */
  let again = false;
  /** 알림(ping)으로 부른 읽기: 내 차례여도 읽는다 (상대가 내 차례에 나갔을 수 있다) */
  let pinged = false;
  const pollNow = async (ping = false) => {
    if (closed) return;
    if (ping) pinged = true;
    if (sending || animating || polling) {
      again = true;
      return;
    }
    again = false;
    const force = pinged && g.status === 'playing';
    pinged = false;
    const waitingOpp = g.status === 'playing' && !myTurnRaw();
    const waitingRematch = g.status === 'done' && g.kind === 'pvp' && !g.rematch.some((x) => x.startsWith('x:'));
    const waitingRate = g.status === 'done' && g.quick && !g.rated && Date.now() < rateWaitUntil;
    if (!force && !waitingOpp && !waitingRematch && !waitingRate) return;
    polling = true;
    try {
      const r = await api.act('state', { id: g.id });
      if (closed || !document.querySelector('.screen.game')) return;
      if (r.game?.next_id && g.status === 'done') {
        return enter(await api.act('rematch', { id: g.id }));
      }
      await apply(r);
      resultRepaint?.();
    } catch { /* 다음에 */ } finally {
      polling = false;
      if (again) setTimeout(() => void pollNow(), 150);
    }
  };
  // 1:1 은 상대가 둘 때 알림(ping)이 와서 바로 읽고, 폴링은 놓친 알림 대비로 2초마다
  const poller = setInterval(() => void pollNow(), g.kind === 'ai' ? 2500 : 2000);
  const unlisten = g.kind === 'pvp' ? api.listen(g.id, () => void pollNow(true)) : () => undefined;
  const onVis = () => document.visibilityState === 'visible' && void pollNow();
  document.addEventListener('visibilitychange', onVis);
  const ticker = setInterval(tick, 250);
  showStep();
}

