// 로비 '친구 소식': 다른 사람들이 요즘 한 일을 한 줄씩 (20261210020310_lobby_feed.sql 의 lobby_feed).
// 새 기록을 남기지 않고 이미 있는 기록(업적 · 깬 판 · 최고 기록 · 주간리그 상금 · 오늘 끝낸 판 수)만 읽는다. 관리자와 나 자신은 서버가 뺀다.
// 줄을 누르면 그 게임으로 간다 (열린 게임만). 닉네임은 남의 것이라 data-nobrand 아래에 둔다 (brand.js 가 건드리지 않게).
// 반응 (20261210091739_feed_reactions.sql): 줄 오른쪽 🙂 → 👏 🔥 😮 💖 중 하나 (같은 것 다시 = 취소), 받은 반응은 카드 위 한 줄로 한 번.
// 차단 (shared/blocks.js): 내가 차단한 사람의 소식 줄(줄의 주인 u)과 그 사람이 남긴 반응 알림(닉네임 n — 알림에는 id 가 없다)은 내 화면에서 뺀다.
//   줄에 붙은 반응 개수(x)는 서버가 합쳐 준 숫자라 차단한 사람의 반응도 들어 있다. 서버 함수는 그대로다.
import { ACHIEVEMENTS } from './achievements.js';
import { VISIBLE_GAMES as GAMES } from './games.js'; // 숨긴 게임(hidden: 맞고 · 카지노)의 소식 줄은 그리지 않는다 (gameOf → null)
import { supabase } from './supabase.js';
import { loadBlocks, isBlocked, onBlocksChange } from './blocks.js';

/** 처음에 보이는 줄 수 (나머지는 '더 보기') */
const FEED_SHOWN = 3;
const FEED_MAX = 20;

/** sia_coin_logs 의 게임 id 중 games.js 와 다른 것 → [게임 id, 보이는 이름] */
const PLAY_NAMES = {
  poker: ['casino', '포커'], holdem: ['casino', '홀덤'], blackjack: ['casino', '블랙잭'], roulette: ['casino', '룰렛'],
  target: ['tank', '탱크'],
};
const gameById = (id) => GAMES.find((g) => g.id === id) ?? null;
/** 랭킹 탭처럼 '시아' 를 뗀 이름 (시아팡팡 → 팡팡) */
const bare = (g) => g.name.replace(/^시아/, '');
/** 소식의 게임 → { game(games.js 항목 | null), name } */
function gameOf(id) {
  const p = PLAY_NAMES[id];
  if (p) { const game = gameById(p[0]); return game ? { game, name: p[1] } : null; }
  const g = gameById(id);
  return g ? { game: g, name: bare(g) } : null;
}
const num = (v) => Number(v ?? 0).toLocaleString();
/** 최고 기록의 단위 */
const BEST_UNIT = { tower: '층', walk: 'm' };

/** 소식 한 줄 → { icon, text, tail, game } (모르는 종류 · 없어진 게임 · 업적이면 null) */
export function feedLine(r) {
  if (!r || typeof r.k !== 'string' || typeof r.g !== 'string') return null;
  if (r.k === 'ach') {
    const a = ACHIEVEMENTS[r.g];
    if (!a) return null;
    const more = Number(r.more) > 0 ? ` 외 ${Number(r.more)}개` : '';
    return { icon: '🏅', text: `님이 업적 「${a.name}」${more} 달성`, tail: '', game: null };
  }
  if (r.k === 'prize') {
    const [kind, id] = r.g.split(':');
    // 카지노 주간리그 종목(포커 · 홀덤 · 블랙잭 · 맞고)은 숨긴 게임이라 gameOf 가 null → 그 줄은 나오지 않는다
    const g = gameOf(id);
    if (!g) return null;
    return { icon: '🏆', text: `님이 ${kind === 'pleague' ? '퍼즐 주간리그' : '카지노 주간리그'}(${g.name}) ${num(r.v)}위를 했어요`, tail: '', game: null };
  }
  const g = gameOf(r.g);
  if (!g) return null;
  const ahead = r.b === true ? '내 기록보다 앞서요' : '';
  if (r.k === 'stage') return { icon: '🧩', text: `님이 ${g.name} ${num(r.v)}판을 깼어요`, tail: ahead, game: g.game };
  if (r.k === 'best') return { icon: '📈', text: `님이 ${g.name} 최고 기록 ${num(r.v)}${BEST_UNIT[r.g] ?? '점'} 달성`, tail: ahead, game: g.game };
  if (r.k === 'hot') return { icon: '🔥', text: `님이 오늘 ${g.name} ${num(r.v)}판 했어요`, tail: '', game: g.game };
  return null;
}

/** '방금' · 'N분 전' · 'N시간 전' · '어제' · 'N일 전' */
export function feedAgo(at, now = Date.now()) {
  const t = Date.parse(at);
  if (!Number.isFinite(t)) return '';
  const min = Math.max(0, Math.floor((now - t) / 60000));
  if (min < 2) return '방금';
  if (min < 60) return `${min}분 전`;
  if (min < 1440) return `${Math.floor(min / 60)}시간 전`;
  const d = Math.floor(min / 1440);
  return d === 1 ? '어제' : `${d}일 전`;
}

/** 서버에서 소식 목록 (실패하면 빈 목록 — 소식은 없어도 되는 것이라 조용히) */
export async function loadFeed() {
  try {
    const { data, error } = await supabase.rpc('lobby_feed', { p_limit: FEED_MAX });
    return error || !Array.isArray(data) ? [] : data;
  } catch {
    return [];
  }
}

// ---------- 반응 (20261210091739_feed_reactions.sql) ----------
/** 고를 수 있는 반응 [서버 이름, 이모지] (SQL feed_reactions.emoji 의 check 와 같다) */
export const REACTS = /** @type {const} */ ([['clap', '👏'], ['fire', '🔥'], ['wow', '😮'], ['heart', '💖']]);
const REACT_EMOJI = Object.fromEntries(REACTS);

/** 반응 상태 { x: {이름: 개수}, mine: 이름 | null } 를 서버 값에서 (모르는 이름 · 0 이하는 버린다) */
export function reactState(r) {
  const x = {};
  for (const [id] of REACTS) {
    const n = Math.floor(Number(r?.x?.[id]));
    if (n > 0) x[id] = n;
  }
  return { x, mine: typeof r?.mine === 'string' && REACT_EMOJI[r.mine] ? r.mine : null };
}
/** e 를 눌렀을 때의 상태 (같은 것 = 취소, 다른 것 = 바꿈) — 서버 feed_react 와 같은 규칙, 화면에 먼저 보여 주는 데 쓴다 */
export function reactToggle(st, e) {
  const x = { ...st.x };
  const dec = (id) => { x[id] = (x[id] ?? 0) - 1; if (x[id] <= 0) delete x[id]; };
  if (st.mine === e) { dec(e); return { x, mine: null }; }
  if (st.mine) dec(st.mine);
  x[e] = (x[e] ?? 0) + 1;
  return { x, mine: e };
}

/** 반응 보내기 → 서버의 새 상태. 실패하면 Error (message: 'react limit' 등) */
export async function sendReact(r, e) {
  const { data, error } = await supabase.rpc('feed_react', { p_target: r.u, p_k: r.k, p_g: r.g, p_ref: r.r, p_emoji: e });
  if (error) throw new Error(error.message || 'react failed');
  return reactState(data);
}

/** 아직 안 본 내 소식 반응 [{ n, e, c }] (서버가 본 것으로 적는다 — 한 번만). 못 읽으면 [] */
export async function loadReactNotices() {
  try {
    const { data, error } = await supabase.rpc('feed_reaction_notices');
    return !error && Array.isArray(data) ? data.filter((r) => r && typeof r.n === 'string' && r.n && REACT_EMOJI[r.e]) : [];
  } catch {
    return [];
  }
}

/** 알림 묶음 → 사람마다 [닉네임, '👏🔥2'] (먼저 온 순서 그대로) */
export function noticePeople(list) {
  const by = new Map();
  for (const r of list) {
    const c = Math.max(1, Math.floor(Number(r.c)) || 1);
    by.set(r.n, (by.get(r.n) ?? '') + REACT_EMOJI[r.e] + (c > 1 ? c : ''));
  }
  return [...by];
}

/** 반응 알림 한 줄 (없으면 null): '💌 A님이 내 소식에 👏' · '💌 내 소식에 반응 A님 👏 · B님 💖2 외 1명' */
export function reactNotice(list) {
  const people = noticePeople(Array.isArray(list) ? list : []);
  if (!people.length) return null;
  const p = document.createElement('p');
  p.className = 'feed-notice';
  p.setAttribute('role', 'status');
  const name = (n) => { const b = document.createElement('b'); b.textContent = n; return b; };
  p.append('💌 ');
  if (people.length === 1) {
    p.append(name(people[0][0]), `님이 내 소식에 ${people[0][1]}`);
    return p;
  }
  p.append('내 소식에 반응 ');
  people.slice(0, 2).forEach(([n, em], i) => {
    const one = document.createElement('span');
    one.className = 'one';
    one.append(name(n), `님 ${em}`);
    p.append(...(i ? [' · '] : []), one);
  });
  if (people.length > 2) p.append(` 외 ${people.length - 2}명`);
  return p;
}

const STYLE_ID = 'sia-feed-style';
const CSS = `
.feed { background: var(--panel); border: var(--line) solid var(--outline); border-radius: var(--radius-panel);
  padding: 10px 12px 10px; margin: 0 0 16px; box-shadow: 0 var(--depth-panel) 0 var(--outline); color: var(--ink); }
.feed-head { margin: 0 0 6px; font-size: 16px; }
.feed-list { margin: 0; padding: 0; list-style: none; }
.feed-list li + li { border-top: var(--line-thin) dashed var(--panel-strong); }
.feed-list li[hidden] { display: none; }
.feed-row { display: flex; align-items: baseline; gap: 8px; width: 100%; padding: 7px 0; font: inherit; font-size: 15px; line-height: 1.35;
  color: inherit; text-align: left; text-decoration: none; background: none; border: 0; }
a.feed-row { cursor: pointer; }
.feed-row .ic { flex: 0 0 auto; }
.feed-row .tx { flex: 1 1 auto; min-width: 0; word-break: keep-all; overflow-wrap: anywhere; }
.feed-row .tx b { font-weight: normal; color: var(--accent); }
.feed-row .tx em { display: inline-block; margin-left: 6px; padding: 0 8px; font-style: normal; font-size: 12px; white-space: nowrap;
  border: var(--line-thin) solid var(--outline); border-radius: var(--radius-pill); background: var(--panel-strong); }
.feed-row .ago { flex: 0 0 auto; font-size: 12px; color: var(--ink-soft); white-space: nowrap; }
.feed-more { display: block; margin: 6px auto 0; padding: 2px 14px; font: inherit; font-size: 14px; color: var(--ink-soft); background: none;
  border: var(--line-thin) solid var(--outline); border-radius: var(--radius-pill); cursor: pointer; }
.feed-list li { display: flex; flex-wrap: wrap; align-items: center; column-gap: 2px; }
.feed-list li > .feed-row { flex: 1 1 0; min-width: 0; }
.feed-notice { margin: 0 0 6px; padding: 4px 10px; font-size: 14px; line-height: 1.35; color: var(--ink); word-break: keep-all; overflow-wrap: anywhere;
  background: var(--panel-strong); border: var(--line-thin) solid var(--outline); border-radius: var(--radius-item); }
.feed-notice b { font-weight: normal; color: var(--accent); }
.feed-notice .one { white-space: nowrap; }
.feed-rbtn { position: relative; flex: 0 0 44px; width: 44px; height: 44px; margin: 0 -6px 0 0; padding: 0; font: inherit; color: var(--ink-soft);
  background: none; border: 0; cursor: pointer; -webkit-tap-highlight-color: transparent; }
.feed-rbtn::before { content: ''; position: absolute; inset: 7px; border-radius: var(--radius-pill); background: var(--white);
  border: var(--line-thin) solid var(--line-soft); }
.feed-rbtn span { position: relative; font-size: 15px; line-height: 1; }
.feed-rbtn span::after { content: '+'; position: absolute; right: -6px; top: -5px; font-size: 11px; color: var(--ink-soft); }
.feed-rbtn[aria-expanded="true"]::before { background: var(--primary); border-color: var(--outline); }
.feed-chips, .feed-pick { flex: 1 0 100%; display: flex; flex-wrap: wrap; gap: 6px; padding: 0 0 6px 26px; }
.feed-chips:empty { display: none; }
.feed-pick { justify-content: flex-end; gap: 4px; padding-left: 0; }
.feed-pick[hidden] { display: none; }
.feed-chip { position: relative; display: inline-flex; align-items: center; gap: 3px; height: 28px; padding: 0 9px; font: inherit; font-size: 13px;
  color: var(--ink); background: var(--white); border: var(--line-thin) solid var(--line-soft); border-radius: var(--radius-pill); cursor: pointer; }
.feed-chip::after { content: ''; position: absolute; inset: -8px -3px; }
.feed-chip.on { background: var(--panel-strong); border-color: var(--outline); }
.feed-chip b { font-weight: normal; color: var(--ink-soft); }
.feed-chip.on b { color: var(--accent); }
.feed-pick button { width: 44px; height: 44px; padding: 0; font: inherit; font-size: 22px; line-height: 1; background: var(--white);
  border: var(--line-thin) solid var(--outline); border-radius: var(--radius-item); box-shadow: 0 var(--press) 0 var(--outline); cursor: pointer;
  transition: transform var(--press-ms), box-shadow var(--press-ms); }
.feed-pick button:active { transform: translateY(var(--press)); box-shadow: 0 0 0 var(--outline); }
.feed-pick button.on { background: var(--primary); }
.feed-rbtn:disabled, .feed-chip:disabled, .feed-pick button:disabled { cursor: default; opacity: .6; }
.feed-msg { margin: 6px 0 0; font-size: 13px; color: var(--ink-soft); text-align: center; }
.feed-msg:empty { display: none; }
@media (prefers-reduced-motion: reduce) { .feed-pick button { transition: none; } }
`;
function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement('style');
  st.id = STYLE_ID;
  st.textContent = CSS;
  document.head.append(st);
}

/** 반응할 수 있는 줄인지 (열쇠 u · r 이 있는 줄 — 예전 서버면 반응 칸을 그리지 않는다) */
const reactable = (r) => typeof r.u === 'string' && r.u !== '' && typeof r.r === 'string';
/** 실패 문구 */
const reactError = (m) => (/react limit/.test(m) ? '오늘은 반응을 다 썼어요 (하루 100번)' : '반응을 보내지 못했어요. 잠시 뒤에 다시 눌러 주세요');

/** 열린 고르기 칸 (한 번에 하나만) */
let openPick = null;
function closePick() {
  if (!openPick) return;
  openPick.pick.hidden = true;
  openPick.btn.setAttribute('aria-expanded', 'false');
  openPick = null;
}

/**
 * li 에 반응 칸을 붙인다: 오른쪽 반응 버튼(누르면 4개 고르기) + 아래 이모지 · 개수 칩.
 * 누르면 화면에 먼저 반영하고 서버 결과로 맞춘다. 실패하면 누르기 전으로 되돌리고 say(문구).
 * @param {any} r 소식 줄 (u · k · g · r · x · mine)
 * @param {HTMLElement} li
 * @param {(text: string) => void} say
 * @param {typeof sendReact} send
 */
function reactBox(r, li, say, send) {
  let st = reactState(r);
  let busy = false;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'feed-rbtn';
  btn.setAttribute('aria-label', '반응 남기기');
  btn.setAttribute('aria-expanded', 'false');
  const face = document.createElement('span');
  face.textContent = '🙂';
  btn.append(face);
  const chips = document.createElement('div');
  chips.className = 'feed-chips';
  const pick = document.createElement('div');
  pick.className = 'feed-pick';
  pick.hidden = true;
  const pickBtns = REACTS.map(([id, em]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = em;
    b.dataset.e = id;
    b.addEventListener('click', () => { closePick(); void press(id); });
    return b;
  });
  pick.append(...pickBtns);

  function paint() {
    chips.replaceChildren(...REACTS.filter(([id]) => st.x[id]).map(([id, em]) => {
      const c = document.createElement('button');
      c.type = 'button';
      c.className = 'feed-chip' + (st.mine === id ? ' on' : '');
      c.setAttribute('aria-pressed', String(st.mine === id));
      c.setAttribute('aria-label', `${em} ${st.x[id]}명${st.mine === id ? ' (내 반응, 누르면 취소)' : ''}`);
      c.disabled = busy;
      const n = document.createElement('b');
      n.textContent = String(st.x[id]);
      c.append(em, n);
      c.addEventListener('click', () => { closePick(); void press(id); });
      return c;
    }));
    pickBtns.forEach((b) => { b.classList.toggle('on', st.mine === b.dataset.e); b.disabled = busy; });
    btn.disabled = busy;
  }
  async function press(id) {
    if (busy) return;
    const before = st;
    st = reactToggle(st, id);
    busy = true;
    paint();
    try {
      st = await send(r, id);
      // 줄에도 적어 둔다: 차단 목록이 바뀌어 카드를 다시 그려도(mountFeed 의 paintFeed) 방금 누른 반응이 그대로 보이게
      r.x = { ...st.x };
      r.mine = st.mine;
    } catch (e) {
      st = before;
      say(reactError(String(/** @type {Error} */ (e)?.message ?? '')));
    }
    busy = false;
    paint();
  }
  btn.addEventListener('click', () => {
    if (openPick?.pick === pick) { closePick(); return; }
    closePick();
    pick.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    openPick = { pick, btn };
  });
  paint();
  li.append(btn, chips, pick);
}

/**
 * 소식 카드를 만든다. 보일 줄도 반응 알림도 없으면 null.
 * @param {any[]} rows
 * @param {{ canOpen?: (id: string) => boolean, onClosed?: (id: string) => void, notices?: any[], send?: typeof sendReact }} [opts]
 *   canOpen(gameId): 줄을 눌렀을 때 그 게임으로 가도 되는지 (로비의 '보이는 게임' 과 같게)
 *   onClosed(gameId): 갈 수 없어 막았을 때 (로비가 까닭을 한 줄 알린다 — 없으면 조용히 막는다)
 *   notices: loadReactNotices() 결과 (카드 위쪽 한 줄), send: 반응 보내기 (확인용으로 바꿀 수 있게)
 */
export function feedCard(rows, opts = {}) {
  const now = Date.now();
  const items = [];
  const send = opts.send ?? sendReact;
  const msg = document.createElement('p');
  msg.className = 'feed-msg';
  msg.setAttribute('role', 'status');
  let msgTimer = 0;
  const say = (text) => {
    msg.textContent = text;
    clearTimeout(msgTimer);
    msgTimer = setTimeout(() => { msg.textContent = ''; }, 3000);
  };
  for (const r of Array.isArray(rows) ? rows : []) {
    const line = feedLine(r);
    if (!line || typeof r.n !== 'string' || !r.n) continue;
    const game = line.game;
    const row = document.createElement(game ? 'a' : 'div');
    row.className = 'feed-row';
    if (game) {
      /** @type {HTMLAnchorElement} */ (row).href = game.path;
      // 닫힌 게임은 누르는 때에 막는다 (오픈 설정은 소식보다 늦게 올 수 있다)
      row.addEventListener('click', (e) => { if (opts.canOpen && !opts.canOpen(game.id)) { e.preventDefault(); opts.onClosed?.(game.id); } });
    }
    const ic = document.createElement('span');
    ic.className = 'ic';
    ic.textContent = line.icon;
    const tx = document.createElement('span');
    tx.className = 'tx';
    const who = document.createElement('b');
    who.textContent = r.n;
    tx.append(who, line.text);
    if (line.tail) {
      const tail = document.createElement('em');
      tail.textContent = line.tail;
      tx.append(tail);
    }
    const ago = document.createElement('span');
    ago.className = 'ago';
    ago.textContent = feedAgo(r.at, now);
    row.append(ic, tx, ago);
    const li = document.createElement('li');
    li.append(row);
    if (reactable(r)) reactBox(r, li, say, send);
    items.push(li);
  }
  const notice = reactNotice(opts.notices);
  if (!items.length && !notice) return null;
  ensureStyle();
  const el = document.createElement('section');
  el.className = 'feed';
  el.dataset.nobrand = '';
  const head = document.createElement('p');
  head.className = 'feed-head';
  head.textContent = '📣 친구 소식';
  const list = document.createElement('ul');
  list.className = 'feed-list';
  items.forEach((li, i) => { li.hidden = i >= FEED_SHOWN; });
  list.append(...items);
  el.append(head, ...(notice ? [notice] : []), ...(items.length ? [list] : []), msg);
  if (items.length > FEED_SHOWN) {
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'feed-more';
    more.textContent = `더 보기 (${items.length - FEED_SHOWN})`;
    more.addEventListener('click', () => {
      items.forEach((li) => { li.hidden = false; });
      more.remove();
    });
    msg.before(more);
  }
  return el;
}

let seq = 0;
/** 마지막에 읽어 둔 소식 · 반응 알림 (차단 목록이 바뀌면 서버를 다시 읽지 않고 이것으로 다시 그린다 — 반응 알림은 서버가 한 번만 준다) */
/** @type {{ my: number, slot: HTMLElement, noticeSlot: HTMLElement | null, canOpen: ((id: string) => boolean) | undefined, onClosed?: ((id: string) => void) | undefined, rows: any[], notices: any[] } | null} */
let last = null;
/** 소식 자리를 비운다 (로그아웃 등) */
export function clearFeed(slot, noticeSlot) {
  seq++;
  last = null;
  slot?.replaceChildren();
  noticeSlot?.replaceChildren();
}
/** 읽어 둔 것으로 카드 · 반응 알림을 그린다. 내가 차단한 사람의 줄 · 알림은 뺀다 ('더 보기' 개수도 뺀 뒤에 센다) */
function paintFeed() {
  if (!last || last.my !== seq) return;
  closePick();
  const { slot, noticeSlot, canOpen, onClosed } = last;
  const rows = last.rows.filter((r) => !isBlocked(r?.u, r?.n));
  const notices = last.notices.filter((r) => !isBlocked(null, r?.n)); // 알림에는 닉네임뿐이다
  const card = feedCard(rows, { canOpen, onClosed, notices: noticeSlot ? [] : notices });
  slot.replaceChildren(...(card ? [card] : []));
  const note = noticeSlot ? reactNotice(notices) : null;
  if (note) { note.className = 'notice'; note.dataset.nobrand = ''; }
  noticeSlot?.replaceChildren(...(note ? [note] : []));
}
// 차단 목록을 다 읽었거나 차단 · 풀기를 하면 다시 그린다
onBlocksChange(paintFeed);
/** slot 에 소식 카드를 (소식이 없으면 비워 둔다), noticeSlot 에 받은 반응 알림을 그린다 (한 번만 오므로 접지 않는 자리). 다시 불러도 된다 */
export async function mountFeed({ slot, noticeSlot, canOpen, onClosed }) {
  const my = ++seq;
  closePick();
  // 반응 알림은 서버가 읽을 때 본 것으로 적는다 (한 번만). 그사이 로그아웃 등으로 버려진 호출의 알림은 보이지 않는다 (드문 일이라 그대로).
  // 차단 목록도 함께 기다린다 (읽지 못하면 빈 목록 — 아무도 가리지 않는다)
  const [rows, notices] = await Promise.all([loadFeed(), loadReactNotices(), loadBlocks()]);
  if (my !== seq || !slot) return;
  last = { my, slot, noticeSlot: noticeSlot ?? null, canOpen, onClosed, rows: Array.isArray(rows) ? rows : [], notices: Array.isArray(notices) ? notices : [] };
  paintFeed();
}
