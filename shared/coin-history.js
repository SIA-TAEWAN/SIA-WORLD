// 내 해피코인 내역 (로비 🌟 해피코인 칸의 '📒 코인 내역'): 최근 30일 동안 언제 · 왜 받고 썼는지를 날짜별로 보여 준다.
// 해피코인 1개 = 100원 값이라, 본인이 내역을 볼 수 있다는 것 자체가 목적이다. 여기는 보기만 한다 (주거나 쓰는 길은 없다).
// SQL 20261225090507_coin_history.sql — my_coin_history()
//   → { balance, days, from, to, got, spent, more, rows: [{ d, k, c, g?, n?, r?, t? }] }
//     d 한국 날짜 'YYYY-MM-DD' · k 종류 · c 코인 (받으면 +, 쓰면 −) · g 게임 · n 판 수 / 등수 / 연속 일수 / 사람 수 · r 쓴 곳의 ref / 초대 쪽 · t 서버가 준 글
//   인자가 없어 내 것만 온다. 다른 사람의 id · 닉네임은 어느 줄에도 없다.
// 로비(index.html)가 버튼을 누를 때 이 파일을 불러와 #coinlog-body 에 historyPanel(data) 를 넣는다.
//
// 글 규칙
//   · 게임 이름은 games.js 의 것을 그냥 DOM 글자로 넣는다 (shared/brand.js 가 '시아' → '해피' 로 바꾼다. data-nobrand 를 붙이지 않는다).
//   · 이 페이지에 보이지 않는 게임(games.js isHidden — 본 로비에서는 맞고 · 카지노)과 목록에 없는 게임의 이름은 쓰지 않는다.
//     그렇다고 줄을 빼지는 않는다 (빼면 합이 지갑과 어긋난다): 판 보상은 날짜마다 '다른 게임 N판' 한 줄로 모으고,
//     카지노 주간리그 상금은 게임 이름 없이 '주간리그 N등 상금' 으로 적는다.
//   · 서버에서 온 글(운영자 선물의 메모 · 이벤트 이름)은 textContent 로만 넣는다 (innerHTML 을 쓰지 않는다).
//     사람이 쓴 메모는 data-nobrand 아래에 둔다 — 쓴 그대로 보이게 (알림 shared/coin-gift.js 와 같다).
//   · 받은 것과 쓴 것은 색만으로 가르지 않는다: 부호(+ · −)와 읽어 주는 글(받음 · 씀).
// 새 지급 경로를 만들면 SQL my_coin_history · scripts/check-coin-sources.mjs 의 목록 · 이 파일의 KIND 세 곳을 함께 고친다
// (check-coin-sources.mjs 가 세 곳의 종류가 같은지 본다. docs/economy.md '코인 내역').
import { supabase } from './supabase.js';
import { GAMES, isHidden } from './games.js';
import { dailyGame } from './daily-top.js';
import { COSMETICS, SLOTS } from './shop.js';
import { EXTRA_CHARACTERS } from './characters.js';

/**
 * @typedef {{ d: string, k: string, c: number, g?: string, n?: number, r?: string, t?: string }} HistoryRow 서버가 준 한 줄
 * @typedef {{ icon: string, text: string, sub?: string, quote?: string, other?: number }} LineText 한 줄의 글
 *   (sub = 작은 글, quote = 사람이 쓴 글(메모), other = 이름을 적지 않는 게임의 판 수 — 그날 것을 한 줄로 모은다)
 * @typedef {LineText & { coins: number }} HistoryLine 화면의 한 줄 (coins: 받으면 +, 쓰면 −)
 * @typedef {{ day: string, label: string, lines: HistoryLine[] }} HistoryDay 날짜 묶음
 * @typedef {{ balance: number, got: number, spent: number, days: number, from: string, to: string, more: boolean, spendRows: number, groups: HistoryDay[] }} HistoryView
 *   (got · spent: 기간에 받은 합 · 쓴 합 — 둘 다 0 이상, spendRows: 받은 쓴 줄 수 — more 면 그만큼만 온 것이다)
 */

/** 내 내역을 읽는다 (SQL my_coin_history). 못 읽으면 예외 — 화면이 '불러오지 못했어요' 와 다시 시도를 보여 준다 */
export async function loadCoinHistory() {
  const { data, error } = await supabase.rpc('my_coin_history');
  if (error) throw new Error(error.message || 'my_coin_history');
  if (!data || typeof data !== 'object' || !Array.isArray(data.rows)) throw new Error('my_coin_history: bad shape');
  return data;
}

// ---------- 글 만들기 (DOM 을 쓰지 않는다) ----------

/** 0 이상의 정수로 (판 수 · 등수 · 일수) */
const count = (v) => Math.max(0, Math.floor(Number(v) || 0));
/** 서버가 준 글 한 줄 (앞뒤 빈칸을 뗀다. 글이 아니면 '') */
const str = (v) => (typeof v === 'string' ? v.trim() : '');
/** 이 페이지에 이름을 적어도 되는 게임만 남긴다: 숨긴 게임 · 목록에 없는 것은 null */
const shown = (g) => (g && !isHidden(g.id) ? g : null);
/** 게임 id → 이름 ('' = 적지 않는다) */
const gameName = (id) => shown(GAMES.find((g) => g.id === id))?.name ?? '';
/** 판 기록(sia_coin_logs.game)의 id → 이름: 게임 id 와 다른 것은 games.js 의 plays 로 찾는다 (poker · holdem … → 카지노) */
const playName = (id) => shown(GAMES.find((g) => (g.plays ?? [g.id]).includes(id)))?.name ?? '';
/** 오늘의 도전 이름 → 이름 (시아레이스는 'running' — shared/daily-top.js) */
const dailyName = (id) => shown(dailyGame(id))?.name ?? '';
/** 등수 글: '2등 ' (1 ~ 3 이 아니면 '') */
const placeWord = (n) => (count(n) >= 1 && count(n) <= 3 ? `${count(n)}등 ` : '');

/**
 * 쓴 줄(sia_coin_spends 의 game · ref)의 글. 모르는 모양은 '<게임>에서 사용'.
 *   shop <꾸미기 id> · character <게임>:<캐릭터> · <퍼즐 게임> theme:<id> · village land:<단계> | special:<종류> ·
 *   openvillage landmark:<번호> | paint:<번호> · nyang buy:<번호> · tower look:<번호> · hsummon v<판본> · knights <주문 uuid>
 * @param {string} game @param {string} ref @returns {LineText}
 */
function spendText(game, ref) {
  if (game === 'shop') {
    const item = COSMETICS[ref];
    const slot = item ? SLOTS.find((s) => s.id === item.slot) : null;
    return { icon: '🛍️', text: '꾸미기 상점', sub: item ? [slot?.name, item.name].filter(Boolean).join(' · ') : '' };
  }
  if (game === 'character') {
    const [where, who] = ref.split(':');
    const name = EXTRA_CHARACTERS.find((c) => c.id === who)?.name ?? '';
    return { icon: '🐾', text: '캐릭터 열기', sub: [name, gameName(where)].filter(Boolean).join(' · ') };
  }
  const name = gameName(game);
  if (ref.startsWith('theme:')) return { icon: '🎨', text: name ? `${name} 테마` : '게임 테마' };
  if (name) {
    if (game === 'village' && ref.startsWith('land:')) return { icon: '🏡', text: `${name} 땅 넓히기` };
    if (game === 'village' && ref.startsWith('special:')) return { icon: '🏡', text: `${name} 특별 건물` };
    if (game === 'openvillage' && ref.startsWith('landmark:')) return { icon: '🏘️', text: `${name} 랜드마크` };
    if (game === 'openvillage' && ref.startsWith('paint:')) return { icon: '🏘️', text: `${name} 건물 색 바꾸기` };
    if (game === 'nyang' && ref.startsWith('buy:')) return { icon: '🐈', text: `${name} 상점` };
    if (game === 'tower' && ref.startsWith('look:')) return { icon: '🗼', text: `${name} 외형 바꾸기` };
    if (game === 'hsummon') return { icon: '🔮', text: `${name} 상점` };
    if (game === 'knights') return { icon: '⚔️', text: `${name} 상점` };
    return { icon: '🌟', text: `${name}에서 사용` };
  }
  return { icon: '🌟', text: '해피코인 사용' };
}

/**
 * 종류(k)마다 한 줄의 글을 만든다. 키는 SQL my_coin_history 가 내보내는 'k' 와 같아야 한다
 * (scripts/check-coin-sources.mjs 가 이 표의 키 · SQL · 지급 함수 목록을 맞춰 본다 — 키는 줄 맨 앞 두 칸 들여쓰기로 둔다).
 * @type {Record<string, (r: HistoryRow) => LineText>}
 */
const KIND = {
  attend: (r) => ({ icon: '📅', text: '출석 보상', sub: count(r.n) > 1 ? `연속 ${count(r.n)}일째` : '' }),
  // 메모는 운영자가 쓴 글: quote 로 넘겨 글자로만 넣는다
  gift: (r) => ({ icon: '🎁', text: '운영자 선물', quote: str(r.t) }),
  // 누구인지는 서버가 주지 않는다 (금액과 내가 초대한 쪽인지 받은 쪽인지만)
  invite: (r) =>
    r.r === 'invitee'
      ? { icon: '💌', text: '초대로 가입한 보상' }
      : { icon: '💌', text: '친구 초대 보상', sub: count(r.n) > 1 ? `친구 ${count(r.n)}명` : '' },
  event: (r) => ({ icon: '🎉', text: '함께 이벤트 보상', sub: str(r.t) }),
  weekend: (r) => ({ icon: '🎊', text: '주말 이벤트 보상', sub: gameName(str(r.g)) }),
  // 카지노 주간리그: 본 로비에서 숨긴 게임이라 이름 없이
  league: (r) => ({ icon: '🏅', text: `주간리그 ${placeWord(r.n)}상금` }),
  pleague: (r) => ({ icon: '🧩', text: `퍼즐 주간리그 ${placeWord(r.n)}상금`, sub: gameName(str(r.g)) }),
  top: (r) => ({ icon: '🏆', text: '오늘의 도전 1위 보상', sub: dailyName(str(r.g)) }),
  mission: (r) => ({ icon: '🎯', text: '미션 보상', sub: gameName(str(r.g)) }),
  // 이름을 적지 않는 게임의 판은 other 로 표시해 historyView 가 그날 것을 한 줄로 모은다
  play: (r) => {
    const name = playName(str(r.g));
    const n = count(r.n);
    return name ? { icon: '🎮', text: `${name} ${n}판` } : { icon: '🎮', text: `다른 게임 ${n}판`, other: n };
  },
  spend: (r) => spendText(str(r.g), str(r.r)),
};

/** 모르는 종류 (이 파일이 예전 것일 때): 줄을 빼지 않고 이름 없이 적는다 — 합이 어긋나지 않게 */
const unknownLine = (c) => ({ icon: '🌟', text: c > 0 ? '해피코인 받음' : '해피코인 사용' });

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
/** 'YYYY-MM-DD' 의 n일 뒤 (달력 계산만 한다 — 시간대와 상관없다) */
const addDays = (day, n) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
/** '12월 25일' */
const dayShort = (day) => `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일`;

/**
 * 날짜 제목: '12월 25일 (금)'. today(서버가 준 한국 날짜)와 같으면 앞에 '오늘 · ', 하루 전이면 '어제 · '
 * @param {string} day 'YYYY-MM-DD' @param {string} [today]
 */
export function dayLabel(day, today) {
  if (!DAY_RE.test(day)) return '';
  const [y, m, d] = day.split('-').map(Number);
  const label = `${dayShort(day)} (${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]})`;
  if (typeof today !== 'string' || !DAY_RE.test(today)) return label;
  if (day === today) return `오늘 · ${label}`;
  return addDays(today, -1) === day ? `어제 · ${label}` : label;
}

/** 코인 글: '+12' · '−200' (빼기는 U+2212). 0 은 부호 없이 '0' */
export const coinText = (c) => {
  const n = Number(c) || 0;
  return n === 0 ? '0' : `${n < 0 ? '−' : '+'}${Math.abs(n).toLocaleString('ko-KR')}`;
};

/**
 * 서버 응답 → 화면에 그릴 것 (날짜 묶음과 줄). 서버가 준 순서를 지킨다 (날짜 내림차순, 같은 날은 받은 것 먼저 · 쓴 것 마지막).
 * 0 코인 · 모양이 틀린 줄만 버린다. 이름을 적지 않는 게임의 판 줄은 날짜마다 하나로 모은다 (판 수와 코인을 더한다).
 * @param {any} data @returns {HistoryView}
 */
export function historyView(data) {
  const rows = (Array.isArray(data?.rows) ? data.rows : []).filter(
    (r) => r && typeof r === 'object' && typeof r.d === 'string' && DAY_RE.test(r.d) && Number.isFinite(Number(r.c)) && Number(r.c) !== 0,
  );
  const today = typeof data?.to === 'string' && DAY_RE.test(data.to) ? data.to : '';
  /** @type {Map<string, HistoryRow[]>} */
  const byDay = new Map();
  for (const r of rows) (byDay.get(r.d) ?? byDay.set(r.d, []).get(r.d)).push(r);
  const groups = [...byDay.keys()].sort().reverse().map((day) => {
    /** @type {HistoryLine[]} */
    const lines = [];
    // 이름을 적지 않는 게임의 판: 그날 것을 한 줄로 모은다 (판 수 · 코인). 들어갈 자리 = 이름 있는 판 줄 바로 뒤
    let otherPlays = 0;
    let otherCoins = 0;
    let playEnd = -1;
    for (const r of byDay.get(day)) {
      const coins = Number(r.c);
      /** @type {LineText} */
      const text = Object.prototype.hasOwnProperty.call(KIND, r.k) ? KIND[r.k](r) : unknownLine(coins);
      if (text.other != null) {
        if (playEnd < 0) playEnd = lines.length;
        otherPlays += text.other;
        otherCoins += coins;
        continue;
      }
      lines.push({ ...text, coins });
      if (r.k === 'play') playEnd = lines.length;
    }
    if (otherCoins !== 0) lines.splice(playEnd, 0, { icon: '🎮', text: `다른 게임 ${otherPlays}판`, coins: otherCoins });
    return { day, label: dayLabel(day, today), lines };
  });
  const sum = (pick) => rows.reduce((a, r) => a + pick(Number(r.c)), 0);
  const num = (v, fallback) => (Number.isFinite(Number(v)) && v != null ? Number(v) : fallback);
  return {
    balance: num(data?.balance, 0),
    // 합은 서버가 센 값 (쓴 줄이 200건에서 잘려도 전부 센다). 없으면 받은 줄로 센다
    got: num(data?.got, sum((c) => (c > 0 ? c : 0))),
    spent: num(data?.spent, sum((c) => (c < 0 ? -c : 0))),
    days: count(data?.days) || 30,
    from: typeof data?.from === 'string' && DAY_RE.test(data.from) ? data.from : '',
    to: today,
    more: data?.more === true,
    spendRows: rows.filter((r) => r.k === 'spend').length,
    groups,
  };
}

// ---------- 화면 ----------

const STYLE_ID = 'sia-coin-history-style';
// 색 · 모양은 shared/theme.css 의 값만 (DESIGN.md: 목록 항목 12px · 2px 외곽선, 알약 999px, 흐린 그림자 없음, 금액은 --accent)
const CSS = `
.ch { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; color: var(--ink); }
.ch-sum { flex: 0 0 auto; display: flex; align-items: center; gap: 10px; margin: 8px 0 10px; padding: 8px 12px;
  background: var(--panel-strong); border: var(--line-thin) solid var(--outline); border-radius: var(--radius-item); }
.ch-face { flex: 0 0 auto; width: 44px; height: 44px; border-radius: 50%; border: var(--line-thin) solid var(--outline);
  background: var(--sky-mid); object-fit: cover; }
.ch-sum-txt { flex: 1 1 auto; min-width: 0; }
.ch-now { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 8px; }
.ch-now small { color: var(--ink-soft); font-size: 13px; }
.ch-now b { font-weight: normal; font-size: 24px; line-height: 1.15; color: var(--accent); }
.ch-range { display: block; font-size: 14px; line-height: 1.4; word-break: keep-all; }
.ch-range b { font-weight: normal; white-space: nowrap; }
.ch-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; -webkit-overflow-scrolling: touch; overscroll-behavior: contain; padding: 2px; }
.ch-list:focus-visible { outline: var(--line) solid var(--sky-deep); outline-offset: -3px; border-radius: var(--radius-item); }
.ch-day { margin: 0 0 12px; }
.ch-day h3 { margin: 0 0 4px 4px; font-size: 14px; font-weight: normal; color: var(--ink-soft); }
.ch-day ul { margin: 0; padding: 0; list-style: none; background: var(--white); border: var(--line-thin) solid var(--outline);
  border-radius: var(--radius-item); overflow: hidden; }
.ch-row { position: relative; display: flex; align-items: flex-start; gap: 8px; padding: 7px 10px; }
.ch-row + .ch-row { border-top: var(--line-thin) solid var(--line-soft); }
.ch-ic { flex: 0 0 auto; width: 22px; text-align: center; font-size: 17px; line-height: 1.35; }
.ch-what { flex: 1 1 auto; min-width: 0; font-size: var(--fs-body); line-height: 1.35; word-break: keep-all; overflow-wrap: anywhere; }
.ch-what small { display: block; color: var(--ink-soft); font-size: 13px; }
.ch-amt { flex: 0 0 auto; padding: 0 9px; font-weight: normal; font-size: var(--fs-body); line-height: 1.35; white-space: nowrap;
  color: var(--ink); background: var(--primary); border: var(--line-thin) solid var(--outline); border-radius: var(--radius-pill); }
.ch-row.spent .ch-amt { background: var(--white); }
.ch-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.ch-empty { margin: 4px 0 12px; padding: 18px 12px; text-align: center; color: var(--ink-soft); font-size: var(--fs-body);
  border: var(--line-thin) dashed var(--empty-line); border-radius: var(--radius-item); }
.ch-empty small { display: block; margin-top: 4px; font-size: 13px; }
.ch-note { margin: 0 0 8px; padding: 0 4px; text-align: center; color: var(--ink-soft); font-size: 13px; line-height: 1.45; word-break: keep-all; }
.ch-note.more { padding: 8px 10px; color: var(--ink); background: var(--panel-strong); border: var(--line-thin) dashed var(--empty-line);
  border-radius: var(--radius-item); }
`;
function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement('style');
  st.id = STYLE_ID;
  st.textContent = CSS;
  document.head.append(st);
}

/** 요소 하나 (글은 textContent 로만 넣는다) */
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

/** 금액 알약: '+12' · '−200' + 읽어 주는 글 (받음 · 씀) */
function amountEl(coins) {
  const b = el('b', 'ch-amt');
  b.append(el('span', 'ch-sr', coins < 0 ? '씀 ' : '받음 '), coinText(coins));
  return b;
}

/** @param {HistoryLine} line */
function rowEl(line) {
  const li = el('li', `ch-row ${line.coins < 0 ? 'spent' : 'got'}`);
  const ic = el('span', 'ch-ic', line.icon);
  ic.setAttribute('aria-hidden', 'true');
  const what = el('span', 'ch-what');
  what.append(el('span', 'ch-text', line.text));
  if (line.sub) what.append(el('small', 'ch-sub', line.sub));
  if (line.quote) {
    // 사람이 쓴 글(운영자 메모): 글자로만, 쓴 그대로 (brand.js 가 바꾸지 않게)
    const q = el('small', 'ch-quote', line.quote);
    q.setAttribute('data-nobrand', '');
    what.append(q);
  }
  li.append(ic, what, amountEl(line.coins));
  return li;
}

/**
 * 내역 화면 (대화상자 안에 넣을 요소 하나): 위에 지금 해피코인과 기간 합, 그 아래 날짜별 줄, 맨 아래 범위 안내.
 * @param {any} data my_coin_history 의 응답 @returns {HTMLElement}
 */
export function historyPanel(data) {
  ensureStyle();
  const v = historyView(data);
  const root = el('div', 'ch');

  // 지금 해피코인 · 최근 30일에 받은 것 / 쓴 것
  const sum = el('div', 'ch-sum');
  const face = /** @type {HTMLImageElement} */ (el('img', 'ch-face'));
  face.alt = '';
  face.width = face.height = 44;
  face.addEventListener('error', () => face.remove()); // 그림을 못 불러와도 글은 그대로
  face.src = new URL('images/zodiac/face/pig.webp', import.meta.url).href;
  const txt = el('div', 'ch-sum-txt');
  const now = el('span', 'ch-now');
  now.append(el('small', '', '지금 해피코인'), el('b', '', `🌟 ${v.balance.toLocaleString('ko-KR')}`));
  const range = el('span', 'ch-range');
  const got = el('b', 'ch-got', coinText(v.got));
  const spent = el('b', 'ch-spent', coinText(-v.spent));
  range.append(`최근 ${v.days}일 · 받은 `, got, ' · 쓴 ', spent);
  txt.append(now, range);
  sum.append(face, txt);

  // 날짜별 줄 (길면 이 칸만 스크롤한다 — 키보드로도 넘길 수 있게 초점을 받는다)
  const list = el('div', 'ch-list');
  list.tabIndex = 0;
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', '날짜별 해피코인 내역');
  if (!v.groups.length) {
    const empty = el('p', 'ch-empty', '아직 내역이 없어요');
    empty.append(el('small', '', '게임을 한 판 끝내거나 출석하면 여기에 보여요'));
    list.append(empty);
  }
  for (const g of v.groups) {
    const day = el('section', 'ch-day');
    const ul = el('ul');
    ul.append(...g.lines.map(rowEl));
    day.append(el('h3', '', g.label), ul);
    list.append(day);
  }
  if (v.more) list.append(el('p', 'ch-note more', `쓴 내역이 많아 가장 최근 ${v.spendRows}건만 보여요. 위의 합계는 기간 전체를 센 값이에요`));
  const span = v.from && v.to ? ` (${dayShort(v.from)} ~ ${dayShort(v.to)})` : '';
  list.append(el('p', 'ch-note', `최근 ${v.days}일 내역이에요${span}`));

  root.append(sum, list);
  return root;
}
