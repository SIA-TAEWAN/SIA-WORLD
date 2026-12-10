// 로비 '친구 소식': 다른 사람들이 요즘 한 일을 한 줄씩 (20261210020310_lobby_feed.sql 의 lobby_feed).
// 새 기록을 남기지 않고 이미 있는 기록(업적 · 깬 판 · 최고 기록 · 주간리그 상금 · 오늘 끝낸 판 수)만 읽는다. 관리자와 나 자신은 서버가 뺀다.
// 줄을 누르면 그 게임으로 간다 (열린 게임만). 닉네임은 남의 것이라 data-nobrand 아래에 둔다 (brand.js 가 건드리지 않게).
import { ACHIEVEMENTS } from './achievements.js';
import { GAMES } from './games.js';
import { supabase } from './supabase.js';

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
  if (p) return { game: gameById(p[0]), name: p[1] };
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
`;
function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement('style');
  st.id = STYLE_ID;
  st.textContent = CSS;
  document.head.append(st);
}

/**
 * 소식 카드를 만든다. 보일 줄이 없으면 null.
 * @param {any[]} rows
 * @param {{ canOpen?: (id: string) => boolean }} [opts] canOpen(gameId): 줄을 눌렀을 때 그 게임으로 가도 되는지 (로비의 '보이는 게임' 과 같게)
 */
export function feedCard(rows, opts = {}) {
  const now = Date.now();
  const items = [];
  for (const r of Array.isArray(rows) ? rows : []) {
    const line = feedLine(r);
    if (!line || typeof r.n !== 'string' || !r.n) continue;
    const game = line.game;
    const row = document.createElement(game ? 'a' : 'div');
    row.className = 'feed-row';
    if (game) {
      /** @type {HTMLAnchorElement} */ (row).href = game.path;
      // 닫힌 게임은 누르는 때에 막는다 (오픈 설정은 소식보다 늦게 올 수 있다)
      row.addEventListener('click', (e) => { if (opts.canOpen && !opts.canOpen(game.id)) e.preventDefault(); });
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
    items.push(li);
  }
  if (!items.length) return null;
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
  el.append(head, list);
  if (items.length > FEED_SHOWN) {
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'feed-more';
    more.textContent = `더 보기 (${items.length - FEED_SHOWN})`;
    more.addEventListener('click', () => {
      items.forEach((li) => { li.hidden = false; });
      more.remove();
    });
    el.append(more);
  }
  return el;
}

let seq = 0;
/** 소식 자리를 비운다 (로그아웃 등) */
export function clearFeed(slot) {
  seq++;
  slot?.replaceChildren();
}
/** slot 에 소식 카드를 그린다 (소식이 없으면 비워 둔다). 다시 불러도 된다 */
export async function mountFeed({ slot, canOpen }) {
  const my = ++seq;
  const rows = await loadFeed();
  if (my !== seq || !slot) return;
  const card = feedCard(rows, { canOpen });
  slot.replaceChildren(...(card ? [card] : []));
}
