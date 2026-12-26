// 도전장 (duel): 친구에게 같은 판으로 1:1 비동기 대결. 시아블록 · 시아스와이프 · 시아팡팡 (서버가 판을 다시 돌려 점수를 확인하는 게임).
// 시아과일은 뺐다 (20261224234106_sec_fruit_league.sql: 서버가 물리를 다시 돌리지 않는다) — 이미 보낸 과일 도전장은 끝까지 치를 수 있다.
// 보낸 사람 · 받은 사람이 같은 시드(팡팡은 같은 판 번호도)로 한 판씩, 점수 높은 쪽 승 · 같으면 무승부. 한 사람 한 번, 중간에 나가면 0점.
// 만든 지 3일이 지나면 안 한 쪽 기권패, 둘 다 안 했으면 무효. 상대 점수는 내 판이 끝나기 전엔 안 보인다. 해피코인 · 보상 · 랭킹 · 업적 없음.
// SQL 20261210091849_duel.sql
//   duel_create(game, to_user) → 보낸 도전장 (오류 'duel self' · 'duel blocked' · 'duel exists' · 'duel limit' · 'game closed' · 'no user')
//   duel_start(id)             → { run, seed, stage, game, duel, opponent } (한 사람 한 번: 두 번째는 'duel played')
//   duel_get(id)               → 도전장 하나 (게임 화면 ?duel=<id>)
//   duel_list()                → 로비 카드 { received, sent, recent, record, maxSent }
//   duel_notices()             → 아직 안 본 결과 (한 번만)
//   duel_users()               → 상대 고르기 목록 [{ id, nickname, recent }]
// 판 끝은 각 게임의 *-finish Edge Function 그대로 → 결과의 duel: { recorded, late, result, me, them, opponent, ... }.
// 로비는 shared/rewards.js 가 mountDuel 로 카드 · 결과 알림을 붙이고, 각 게임은 이 모듈을 런타임 import 로 불러
// 확인 창(confirmDuel) · 시작(startDuel) · 결과 줄(duelResultEl)을 쓴다 (게임 화면은 shared/theme.css 를 읽지 않으므로 게임용 모양은 GAME_CSS 에 DESIGN.md 값 그대로).
// 남의 닉네임은 data-nobrand 아래 (shared/brand.js 가 '시아' 를 내 닉네임으로 바꾸지 않게). 게임 이름은 그 밖의 DOM 글자로 둔다.
// 차단 (shared/blocks.js): 로비 카드는 내가 차단한 사람의 '받은 도전장 · 최근 결과 · 결과 알림 · 상대 고르기 목록' 을 내 화면에서 뺀다 (mountDuel · openDuelDialog).
//   서버 (20261225090732_support_block.sql): 한쪽이라도 상대를 차단했으면 duel_create 가 'duel blocked' 로 거절하고,
//   차단하는 순간 그 사람이 보낸 · 내가 아직 시작하지 않은 도전장은 무효(void)가 된다 → 가려진 판으로 기권패가 쌓이지 않는다.
//   그래서 무효에는 두 가지가 있다: 기한이 지나도록 아무도 하지 않은 것, 차단으로 무효가 된 것 (이때는 보낸 사람이 판을 했을 수도 있다).
import { supabase } from './supabase.js';
import { GAMES, loadGameOpen } from './games.js';

/** 도전장 게임 → 이모지 · 주소(HAPPY WORLD 최상위 기준). old: 이제 새로 보낼 수 없는 게임 (옛 도전장을 보여 줄 때만 쓴다) */
export const DUEL_GAMES = {
  block: { emoji: '🧩', path: 'games/block/' },
  swipe: { emoji: '🔢', path: 'games/swipe/' },
  fruit: { emoji: '🍉', path: 'games/fruit/', old: true },
  pang: { emoji: '💖', path: 'games/pang/' },
};
/** 새로 보낼 수 있는 게임 (SQL _duel_games 와 같은 목록 · 순서) */
const SEND_GAMES = Object.keys(DUEL_GAMES).filter((id) => !DUEL_GAMES[id].old);
/** 한 사람이 보낼 수 있는 진행 중 도전장 수 (SQL duel_create 와 같다) */
export const DUEL_MAX_SENT = 5;

const fmt = (n) => Number(n || 0).toLocaleString('ko-KR');
/** 게임 이름 (games.js 그대로 — DOM 글자로 두면 brand.js 가 닉네임 이름으로 바꾼다) */
export const duelGameName = (id) => GAMES.find((g) => g.id === id)?.name ?? id;
/** 판 이름: '시아팡팡 37스테이지' · '시아블록' */
export const duelBoardName = (d) => `${duelGameName(d?.game)}${d?.stage ? ` ${d.stage}스테이지` : ''}`;

async function call(fn, args) {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data;
}

/** 남은 시간: '2일 5시간 남음' · '3시간 20분 남음' · '20분 남음' · '' (지남) */
export function duelLeftText(expiresAt, now = Date.now()) {
  const end = Date.parse(expiresAt);
  if (!Number.isFinite(end) || end <= now) return '';
  const min = Math.ceil((end - now) / 60000);
  const d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = min % 60;
  if (d > 0) return `${d}일 ${h}시간 남음`;
  if (h > 0) return `${h}시간 ${m}분 남음`;
  return `${m}분 남음`;
}

/** 결과 글자 */
const RESULT_TEXT = { win: '🎉 승리', lose: '😢 패배', draw: '🤝 무승부', void: '⌛ 무효' };
/** 도전장 하나의 점수 글자: '1,234 : 980' (상대 점수가 아직 안 보이면 '1,234 : ?') */
export function duelScoreText(d) {
  const mine = d?.me?.state === 'done' ? fmt(d.me.score) : '-';
  const theirs = d?.them?.score != null ? fmt(d.them.score) : d?.them?.state === 'none' ? '-' : '?';
  return `${mine} : ${theirs}`;
}

/** 시작 · 만들기 실패 까닭 → 화면 글자 */
export function duelErrorText(e) {
  const m = String(e?.message ?? e ?? '');
  if (/duel played/.test(m)) return '이 도전장은 이미 했어요 (한 번뿐이에요)';
  if (/duel over/.test(m)) return '이미 끝났거나 기한이 지난 도전장이에요';
  if (/duel self/.test(m)) return '나 자신에게는 보낼 수 없어요';
  if (/duel blocked/.test(m)) return '이 친구에게는 도전장을 보낼 수 없어요'; // 한쪽이 차단했다 (누가 했는지는 서버도 알려 주지 않는다)
  if (/duel exists/.test(m)) return '이 친구와 이 게임으로 진행 중인 도전장이 이미 있어요';
  if (/duel limit/.test(m)) return `진행 중인 보낸 도전장은 ${DUEL_MAX_SENT}개까지예요`;
  if (/no duel/.test(m)) return '도전장을 찾지 못했어요';
  if (/no user/.test(m)) return '그 친구를 찾지 못했어요';
  if (/game closed/.test(m)) return '지금은 이 게임이 닫혀 있어요';
  if (/need login/.test(m)) return '로그인이 필요해요';
  return '도전장을 처리하지 못했어요. 잠시 뒤 다시 해 주세요';
}

/** 로비 카드 목록. 못 읽으면 null */
export async function loadDuels() {
  try {
    const d = await call('duel_list');
    return d && typeof d === 'object' ? d : null;
  } catch {
    return null;
  }
}
/** 아직 안 본 결과 (서버가 본 것으로 적는다). 못 읽으면 [] */
export async function loadDuelNotices() {
  try {
    const d = await call('duel_notices');
    return Array.isArray(d) ? d.filter((r) => r && typeof r.id === 'string' && RESULT_TEXT[r.result]) : [];
  } catch {
    return [];
  }
}
/** 도전장 하나 (실패하면 예외) */
export async function getDuel(id) {
  const d = await call('duel_get', { p_id: id });
  if (!d || typeof d !== 'object' || typeof d.id !== 'string') throw new Error('no duel');
  return d;
}
/** 내 한 판 시작 → { run, seed, stage, game, duel, opponent } (실패하면 예외 — 글자는 duelErrorText) */
export async function startDuel(id) {
  const d = await call('duel_start', { p_id: id });
  if (!d || typeof d !== 'object' || typeof d.run !== 'string') throw new Error('bad start');
  return d;
}
/** 도전장 보내기 → 보낸 도전장 (실패하면 예외) */
export async function createDuel(game, to) {
  return call('duel_create', { p_game: game, p_to: to });
}

/** 주소에서 ?duel=<id> 를 읽는다 (uuid 가 아니면 null) */
export function duelParam(search) {
  const v = new URLSearchParams(search).get('duel') ?? '';
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? v : null;
}
/** 주소에서 duel 을 지운다 (새로 고침에 확인 창이 다시 뜨지 않게) */
export function withoutDuelParam(href) {
  const u = new URL(href);
  u.searchParams.delete('duel');
  return u.href;
}

/** 닉네임 조각 (data-nobrand) */
function nick(name) {
  const b = document.createElement('b');
  b.dataset.nobrand = '';
  b.textContent = String(name ?? '');
  return b;
}

// ---------- 로비 ----------

const STYLE_ID = 'sia-duel-style';
const CSS = `
.duel { background: var(--panel); border: var(--line) solid var(--outline); border-radius: var(--radius-panel);
  padding: 10px 12px; margin: 0 0 16px; box-shadow: 0 var(--depth-panel) 0 var(--outline); color: var(--ink); }
.duel-head { display: flex; align-items: center; gap: 8px; margin: 0 0 4px; font-size: 16px; }
.duel-head .t { flex: 1 1 auto; }
.duel-head small { color: var(--ink-soft); font-size: 13px; }
.duel-sub { margin: 8px 0 2px; font-size: 13px; color: var(--ink-soft); }
.duel-list { margin: 0; padding: 0; list-style: none; }
.duel-list li { display: flex; align-items: center; gap: 8px; padding: 6px 0; font-size: 15px; line-height: 1.35; }
.duel-list li + li { border-top: var(--line-thin) dashed var(--panel-strong); }
.duel-list .tx { flex: 1 1 auto; min-width: 0; word-break: keep-all; overflow-wrap: anywhere; }
.duel-list .tx b { font-weight: normal; color: var(--accent); }
.duel-list .tx small { display: block; font-size: 12px; color: var(--ink-soft); }
.duel-list .st { flex: 0 0 auto; font-size: 13px; color: var(--ink-soft); white-space: nowrap; }
.duel-list .st.win { color: var(--win); }
.duel-list .st.lose { color: var(--pink); }
.duel-empty { margin: 4px 0; font-size: 14px; color: var(--ink-soft); }
.duel .btn.small { margin: 0; white-space: nowrap; }
.duel .btn.small.primary, .duel-dlg .btn.primary { background: var(--primary-gradient); }
.duel a.btn, .duel-dlg a.btn { text-decoration: none; text-align: center; color: var(--ink); }
.duel-dim { position: fixed; inset: 0; z-index: 900; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(42, 26, 16, 0.55); }
.duel-dlg { width: min(380px, 100%); max-height: calc(100% - 24px); display: flex; flex-direction: column; background: var(--panel); color: var(--ink);
  border: var(--line-big) solid var(--outline); border-radius: var(--radius-panel-big); padding: 16px; box-shadow: 0 8px 0 var(--outline); }
.duel-dlg h3 { margin: 0 0 6px; font-size: 20px; font-weight: normal; text-align: center; }
.duel-dlg p { margin: 4px 0; font-size: 14px; color: var(--ink-soft); text-align: center; word-break: keep-all; }
.duel-seg { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin: 8px 0; }
.duel-seg button, .duel-users button { font: inherit; font-size: 15px; color: var(--ink); background: var(--white); border: var(--line-thin) solid var(--outline);
  border-radius: var(--radius-item); padding: 6px 8px; min-height: 44px; cursor: pointer; text-align: left; }
.duel-seg button[aria-pressed="true"], .duel-users button[aria-pressed="true"] { background: var(--primary); box-shadow: 0 3px 0 var(--outline); }
.duel-seg button:disabled { opacity: .5; cursor: default; }
.duel-find { font: inherit; font-size: 15px; padding: 6px 10px; border: var(--line-thin) solid var(--outline); border-radius: var(--radius-item); background: var(--white); color: var(--ink); }
.duel-users { flex: 1 1 auto; min-height: 90px; max-height: 240px; overflow-y: auto; display: flex; flex-direction: column; gap: 4px; margin: 6px 0; padding: 2px; }
.duel-users small { color: var(--ink-soft); font-size: 12px; }
.duel-row { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 8px; }
.duel-row .btn { margin: 0; font-size: 17px; padding: 8px; }
.duel-row .btn.plain { background: var(--white); }
.duel-msg { min-height: 18px; color: var(--pink); }
`;
function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement('style');
  s.id = STYLE_ID;
  s.textContent = CSS;
  document.head.append(s);
}

/** 결과 알림 한 줄 (로비 .notice 모양) */
export function duelNotice(d) {
  const div = document.createElement('div');
  div.className = 'notice';
  div.setAttribute('role', 'status');
  if (d.result === 'void') {
    div.append('⌛ ', nick(d.opponent?.nickname), `님과의 ${duelGameName(d.game)} 도전장이 아무도 하지 않아 무효가 됐어요`);
    return div;
  }
  div.append(`⚔️ 도전장 ${RESULT_TEXT[d.result] ?? ''}! `, nick(d.opponent?.nickname), `님과 ${duelBoardName(d)}`);
  const small = document.createElement('small');
  small.textContent = `나 : 상대 = ${duelScoreText(d)}${d.forfeit ? (d.result === 'win' ? ' · 상대가 기한 안에 하지 않았어요' : ' · 기한 안에 하지 않아 기권패') : ''}`;
  div.append(small);
  return div;
}

/** 한쪽 판 상태 글자 */
function stateText(d) {
  if (d.me?.state === 'none') return '';
  if (d.me?.state === 'playing') return '내 판 하는 중';
  if (d.them?.state === 'playing') return '상대가 하는 중';
  return '상대를 기다리는 중';
}

/**
 * 로비 카드. list = duel_list() 결과 (null 이면 null).
 * opts.canOpen(gameId): 그 게임으로 가도 되는지 (닫힌 게임이면 단추 없음), opts.onSend(): '도전장 보내기'
 */
export function duelCard(list, opts = {}) {
  if (!list || typeof list !== 'object') return null;
  ensureStyle();
  const recv = Array.isArray(list.received) ? list.received : [];
  const sent = Array.isArray(list.sent) ? list.sent : [];
  const recent = Array.isArray(list.recent) ? list.recent : [];
  const rec = list.record ?? {};
  const el = document.createElement('section');
  el.className = 'duel';
  const head = document.createElement('div');
  head.className = 'duel-head';
  const t = Object.assign(document.createElement('span'), { className: 't', textContent: '⚔️ 도전장 ' });
  t.append(Object.assign(document.createElement('small'), { textContent: `${fmt(rec.win)}승 ${fmt(rec.lose)}패 ${fmt(rec.draw)}무` }));
  const send = Object.assign(document.createElement('button'), { type: 'button', className: 'btn small primary', textContent: '도전장 보내기' });
  send.disabled = sent.length >= (Number(list.maxSent) || DUEL_MAX_SENT);
  send.addEventListener('click', () => opts.onSend?.());
  // 도전장 게임이 모두 닫혀 있으면 보낼 수 없다 — 단추를 두지 않는다
  head.append(...(opts.canSend === false ? [t] : [t, send]));
  el.append(head);
  const now = Date.now();
  /** 진행 중 한 줄 */
  const pendingRow = (d, received) => {
    const li = document.createElement('li');
    const tx = document.createElement('span');
    tx.className = 'tx';
    const g = DUEL_GAMES[d.game];
    if (received) tx.append(`${g?.emoji ?? '⚔️'} `, nick(d.opponent?.nickname), `님의 도전장 · ${duelBoardName(d)}`);
    else tx.append(`${g?.emoji ?? '⚔️'} `, nick(d.opponent?.nickname), `님에게 · ${duelBoardName(d)}`);
    const left = duelLeftText(d.expiresAt, now);
    tx.append(Object.assign(document.createElement('small'), {
      textContent: [d.me?.state === 'done' ? `내 점수 ${fmt(d.me.score)}` : '', left ? `⏰ ${left}` : ''].filter(Boolean).join(' · '),
    }));
    li.append(tx);
    if (d.me?.state === 'none' && g && (!opts.canOpen || opts.canOpen(d.game))) {
      if (received) el.dataset.foldNew = ''; // 받을 도전장이 있다: 로비 '친구' 버튼에 빨간 점
      li.append(Object.assign(document.createElement('a'), {
        className: 'btn small primary', href: `${g.path}?duel=${encodeURIComponent(d.id)}`, textContent: received ? '받기 →' : '내 판 하기 →',
      }));
    } else {
      li.append(Object.assign(document.createElement('span'), { className: 'st', textContent: stateText(d) || '닫힌 게임' }));
    }
    return li;
  };
  const section = (title, rows) => {
    el.append(Object.assign(document.createElement('p'), { className: 'duel-sub', textContent: title }));
    const ul = document.createElement('ul');
    ul.className = 'duel-list';
    ul.append(...rows);
    el.append(ul);
  };
  if (recv.length) section(`받은 도전장 ${recv.length}`, recv.map((d) => pendingRow(d, true)));
  if (sent.length) section(`보낸 도전장 ${sent.length} / ${Number(list.maxSent) || DUEL_MAX_SENT}`, sent.map((d) => pendingRow(d, false)));
  if (recent.length) {
    section('최근 결과', recent.slice(0, 5).map((d) => {
      const li = document.createElement('li');
      const tx = document.createElement('span');
      tx.className = 'tx';
      tx.append(`${DUEL_GAMES[d.game]?.emoji ?? '⚔️'} `, nick(d.opponent?.nickname), `님 · ${duelGameName(d.game)}`);
      tx.append(Object.assign(document.createElement('small'), { textContent: d.result === 'void' ? (d.me?.state === 'none' && d.them?.state === 'none' ? '아무도 하지 않음' : '무효가 됐어요') : `나 : 상대 = ${duelScoreText(d)}${d.forfeit ? ' · 기권' : ''}` }));
      li.append(tx, Object.assign(document.createElement('span'), { className: `st ${d.result}`, textContent: RESULT_TEXT[d.result] ?? '' }));
      return li;
    }));
  }
  if (!recv.length && !sent.length && !recent.length) {
    el.append(Object.assign(document.createElement('p'), { className: 'duel-empty', textContent: '친구에게 같은 판으로 한 판 겨루자고 도전장을 보내 보세요! (3일 안에 한 번씩)' }));
  }
  return el;
}

/**
 * 도전장 보내기 창: 게임 → 상대 → 보내기. 보낸 뒤 '지금 내 판 하기' 를 고르면 그 게임 주소로 간다.
 * opts.isAdmin: 닫힌 게임도 고를 수 있다 (서버 _require_open 과 같게). → Promise<boolean> (보냈으면 true)
 */
export function openDuelDialog(opts = {}) {
  ensureStyle();
  return new Promise((done) => {
    const dim = document.createElement('div');
    dim.className = 'duel-dim';
    const dlg = document.createElement('div');
    dlg.className = 'duel-dlg';
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    dlg.setAttribute('aria-label', '도전장 보내기');
    const h = Object.assign(document.createElement('h3'), { textContent: '⚔️ 도전장 보내기' });
    const p = Object.assign(document.createElement('p'), { textContent: '같은 판으로 한 판씩! 점수 높은 쪽이 이겨요. 3일 안에 하지 않으면 기권패, 해피코인은 없어요.' });
    const seg = document.createElement('div');
    seg.className = 'duel-seg';
    let game = '';
    let to = '';
    const gameBtns = SEND_GAMES.map((id) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', textContent: `${DUEL_GAMES[id].emoji} ${duelGameName(id)}` });
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', () => { game = id; gameBtns.forEach((x) => x.setAttribute('aria-pressed', String(x === b))); sync(); });
      seg.append(b);
      return b;
    });
    const find = Object.assign(document.createElement('input'), { type: 'search', className: 'duel-find', placeholder: '닉네임 찾기' });
    find.setAttribute('aria-label', '닉네임 찾기');
    const users = document.createElement('div');
    users.className = 'duel-users';
    users.dataset.nobrand = '';
    users.textContent = '친구 목록을 불러오는 중…';
    const msg = Object.assign(document.createElement('p'), { className: 'duel-msg' });
    const row = document.createElement('div');
    row.className = 'duel-row';
    const no = Object.assign(document.createElement('button'), { type: 'button', className: 'btn plain', textContent: '닫기' });
    const yes = Object.assign(document.createElement('button'), { type: 'button', className: 'btn primary', textContent: '보내기' });
    row.append(no, yes);
    dlg.append(h, p, seg, find, users, msg, row);
    dim.append(dlg);
    let sent = false;
    const close = () => { dim.remove(); document.removeEventListener('keydown', onKey); done(sent); };
    const onKey = (e) => e.key === 'Escape' && close();
    document.addEventListener('keydown', onKey);
    no.addEventListener('click', close);
    dim.addEventListener('click', (e) => e.target === dim && close());
    const sync = () => { yes.disabled = !game || !to; };
    sync();
    /** @type {{ id: string, nickname: string, recent: boolean }[]} */
    let all = [];
    const draw = () => {
      const q = find.value.trim().toLowerCase();
      const rows = all.filter((u) => !q || u.nickname.toLowerCase().includes(q)).slice(0, 100).map((u) => {
        const b = Object.assign(document.createElement('button'), { type: 'button', textContent: u.nickname });
        if (u.recent) b.append(' ', Object.assign(document.createElement('small'), { textContent: '최근 상대' }));
        b.setAttribute('aria-pressed', String(u.id === to));
        b.addEventListener('click', () => { to = u.id; draw(); sync(); });
        return b;
      });
      users.replaceChildren(...(rows.length ? rows : [Object.assign(document.createElement('small'), { textContent: all.length ? '찾는 닉네임이 없어요' : '보낼 수 있는 친구가 없어요' })]));
    };
    find.addEventListener('input', draw);
    void Promise.all([call('duel_users').catch(() => null), loadGameOpen().catch(() => null), loadBlockFilter()]).then(([list, open, blocks]) => {
      if (!Array.isArray(list)) { users.textContent = '친구 목록을 불러오지 못했어요'; return; }
      // 내가 차단한 사람은 상대 목록에 없다 (shared/blocks.js)
      all = list.filter((u) => u && typeof u.id === 'string' && !blocks?.isBlocked(u.id, u.nickname))
        .map((u) => ({ id: u.id, nickname: String(u.nickname ?? ''), recent: u.recent === true }));
      draw();
      if (open && !opts.isAdmin) gameBtns.forEach((b, i) => {
        const id = SEND_GAMES[i];
        if (open[id] !== false) return;
        b.disabled = true;
        // 열림 여부를 받기 전에 골라 둔 닫힌 게임은 푼다
        if (game === id) { game = ''; b.setAttribute('aria-pressed', 'false'); sync(); }
      });
    });
    yes.addEventListener('click', async () => {
      if (!game || !to) return;
      yes.disabled = true;
      msg.textContent = '';
      let d;
      try {
        d = await createDuel(game, to);
      } catch (e) {
        msg.textContent = duelErrorText(e);
        sync();
        return;
      }
      sent = true;
      // 보낸 뒤: 지금 내 판을 하거나 나중에 (로비 카드의 '내 판 하기')
      const g = DUEL_GAMES[game];
      h.textContent = '✉️ 도전장을 보냈어요!';
      p.textContent = '';
      p.append(nick(d?.opponent?.nickname), `님에게 ${duelBoardName(d)} 도전장을 보냈어요. 내 판은 지금 해도 되고 나중에 해도 돼요 (3일 안에).`);
      seg.remove(); find.remove(); users.remove(); msg.remove();
      no.textContent = '나중에';
      const go = Object.assign(document.createElement('a'), { className: 'btn primary', href: `${g.path}?duel=${encodeURIComponent(d.id)}`, textContent: '지금 하기 →' });
      yes.replaceWith(go);
      go.focus();
    });
    document.body.append(dim);
    gameBtns[0].focus();
  });
}

/**
 * 차단 목록 (shared/blocks.js) — 로비에서 도전장을 그릴 때만 받는다 (이 파일은 도전장 게임 4개도 받으므로 맨 위에서 가져오지 않는다).
 * 목록을 읽어 둔 모듈을 준다. 받지 못하면 null (그러면 아무도 가리지 않는다).
 * @returns {Promise<typeof import('./blocks.js') | null>}
 */
async function loadBlockFilter() {
  try {
    const m = await import('./blocks.js');
    await m.loadBlocks();
    return m;
  } catch {
    return null;
  }
}
/** 마지막에 그린 도전장을 다시 그린다 (차단 목록이 바뀌었을 때. 서버는 다시 읽지 않는다 — 결과 알림은 서버가 한 번만 준다) */
/** @type {null | (() => void)} */
let repaint = null;
let watchingBlocks = false;

let seq = 0;
/** 서버가 본 것으로 적고 돌려준 결과 알림 (사람 id → 목록) — 다시 그려도 이 페이지에 있는 동안은 보이게 (리그 상금 알림과 같은 까닭) */
const kept = new Map();
/**
 * 로비: slot 에 도전장 카드를, noticeSlot 맨 위에 결과 알림을 붙인다 (shared/rewards.js 가 slot 을 그린 뒤 부른다). 다시 불러도 된다.
 * user: { userId, isAdmin }, current(): 아직 그 그리기가 유효한지 (rewards.js 의 seq)
 * @param {HTMLElement | null} slot
 * @param {{ user?: { userId?: string, isAdmin?: boolean } | null, current?: () => boolean, noticeSlot?: HTMLElement | null }} [opts]
 */
export async function mountDuel(slot, opts = {}) {
  const { user = null, current = () => true, noticeSlot = slot } = opts;
  if (!slot) return;
  const my = ++seq;
  const ok = () => my === seq && current();
  const key = user?.userId ?? '';
  const [raw, fresh, open, blocks] = await Promise.all([loadDuels(), loadDuelNotices(), loadGameOpen().catch(() => null), loadBlockFilter()]);
  const notes = [...(kept.get(key) ?? []), ...fresh];
  if (key) kept.set(key, notes);
  if (!ok()) return;
  const canOpen = (id) => !!user?.isAdmin || !open || open[id] !== false;
  const canSend = SEND_GAMES.some(canOpen);
  const paint = () => {
    for (const s of [slot, noticeSlot]) s?.querySelectorAll(':scope > [data-duel]').forEach((x) => x.remove());
    // 내가 차단한 사람이 보낸 도전장 · 그 사람과의 결과는 내 화면에서 뺀다 — 빨간 점 · 개수를 세기 전에 (shared/blocks.js).
    // 내가 보낸 것(sent)은 그대로 둔다: 내 판을 해야 하고, 보낼 수 있는 수(5개)에 들어간다. 승패 합계(record)는 서버가 센 값 그대로다
    const shown = (d) => !blocks?.isBlocked(d?.opponent?.id, d?.opponent?.nickname);
    const pick = (rows) => (Array.isArray(rows) ? rows.filter(shown) : rows);
    const list = raw && typeof raw === 'object' ? { ...raw, received: pick(raw.received), recent: pick(raw.recent) } : raw;
    const has = (k) => Array.isArray(list?.[k]) && list[k].length > 0;
    // 보낼 게임도 없고 보여 줄 도전장도 없으면 카드를 두지 않는다
    const card = !canSend && !has('received') && !has('sent') && !has('recent') ? null : duelCard(list, {
      canOpen,
      canSend,
      onSend: () => { void openDuelDialog({ isAdmin: !!user?.isAdmin }).then((s) => { if (s && ok()) void mountDuel(slot, { user, current, noticeSlot }); }); },
    });
    // 결과 알림은 다른 알림(리그 상금 · 1위 보상)처럼 맨 위에, 카드는 맨 끝에
    const notices = notes.filter(shown).map((d) => duelNotice(d));
    [...notices, ...(card ? [card] : [])].forEach((x) => { x.dataset.duel = ''; });
    noticeSlot?.prepend(...notices);
    if (card) slot.append(card);
  };
  repaint = () => { if (ok()) paint(); };
  if (blocks && !watchingBlocks) {
    watchingBlocks = true;
    blocks.onBlocksChange(() => repaint?.());
  }
  paint();
}

// ---------- 게임 화면 (시작 확인 · 결과 줄) ----------

const GAME_STYLE_ID = 'sia-duel-game-style';
// DESIGN.md 값: 크림 판 #FFF8E8 · 외곽선 #2A1A10 · 설명 #8A6A4A · 주 버튼 #FFE066→#FFD34D / 두께 #F0A500 · 승리 초록 #4CB86A · 분홍 #E86A5A
const GAME_CSS = `
.dl-dim { position: fixed; inset: 0; z-index: 9000; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(42, 26, 16, 0.55); }
.dl-dlg { width: min(360px, 100%); background: #fff8e8; color: #2a1a10; border: 3px solid #2a1a10; border-radius: 22px; padding: 16px; box-shadow: 0 5px 0 #2a1a10;
  text-align: center; font-size: 16px; line-height: 1.45; word-break: keep-all; overflow-wrap: anywhere; }
.dl-dlg h3 { margin: 0 0 8px; font-size: 20px; font-weight: normal; }
.dl-dlg p { margin: 6px 0; }
.dl-dlg .dl-warn { color: #e86a5a; }
.dl-dlg small { display: block; color: #8a6a4a; font-size: 13px; }
.dl-dlg .dl-row { display: flex; gap: 10px; justify-content: center; margin-top: 12px; }
.dl-btn { flex: 0 0 auto; min-height: 44px; font: inherit; font-size: 15px; color: #2a1a10; background: linear-gradient(#ffe066, #ffd34d); border: 3px solid #2a1a10;
  border-radius: 14px; padding: 6px 12px; box-shadow: 0 3px 0 #f0a500; cursor: pointer; white-space: nowrap; }
.dl-btn.plain { background: #fff; box-shadow: 0 3px 0 #2a1a10; }
.dl-result { margin: 8px 0; padding: 6px 10px; border: 2px solid #2a1a10; border-radius: 14px; background: #fff4c2; color: #2a1a10; font-size: 15px; line-height: 1.4; text-align: center; }
.dl-result.win { background: #dff3e4; }
.dl-result small { display: block; color: #8a6a4a; font-size: 13px; }
`;
function ensureGameStyle() {
  if (document.getElementById(GAME_STYLE_ID)) return;
  const s = document.createElement('style');
  s.id = GAME_STYLE_ID;
  s.textContent = GAME_CSS;
  document.head.append(s);
}

/** 게임 화면 안내 (알림 띠용): 이 도전장을 지금 할 수 없는 까닭. 할 수 있으면 '' */
export function duelBlockedText(d) {
  if (!d) return '도전장을 찾지 못했어요';
  if (d.me?.state !== 'none') return '이 도전장은 이미 했어요 (한 번뿐이에요)';
  if (d.result !== 'pending') return '이미 끝났거나 기한이 지난 도전장이에요';
  return '';
}

/** 시작 확인 창 (한 사람 한 번). d = getDuel 결과. → Promise<boolean> */
export function confirmDuel(d) {
  ensureGameStyle();
  return new Promise((done) => {
    const dim = document.createElement('div');
    dim.className = 'dl-dim';
    const dlg = document.createElement('div');
    dlg.className = 'dl-dlg';
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    const h = Object.assign(document.createElement('h3'), { textContent: '⚔️ 도전장' });
    const p1 = document.createElement('p');
    p1.append(nick(d?.opponent?.nickname), d?.side === 'to' ? '님의 도전장 · ' : '님에게 보낸 도전장 · ', duelBoardName(d));
    const p2 = Object.assign(document.createElement('p'), { className: 'dl-warn', textContent: '한 번뿐이에요 — 시작하면 다시 할 수 없어요' });
    const left = duelLeftText(d?.expiresAt);
    const p3 = Object.assign(document.createElement('small'), {
      textContent: `같은 판으로 점수 높은 쪽이 이겨요. 중간에 나가면 0점이에요. 해피코인 · 별 · 기록은 따로 없어요.${left ? ` (⏰ ${left})` : ''}`,
    });
    const row = document.createElement('div');
    row.className = 'dl-row';
    const no = Object.assign(document.createElement('button'), { type: 'button', className: 'dl-btn plain', textContent: '나중에' });
    const yes = Object.assign(document.createElement('button'), { type: 'button', className: 'dl-btn', textContent: '시작하기' });
    row.append(no, yes);
    dlg.append(h, p1, p2, p3, row);
    dim.append(dlg);
    const close = (v) => {
      dim.remove();
      document.removeEventListener('keydown', onKey);
      done(v);
    };
    const onKey = (e) => e.key === 'Escape' && close(false);
    document.addEventListener('keydown', onKey);
    no.addEventListener('click', () => close(false));
    yes.addEventListener('click', () => close(true));
    dim.addEventListener('click', (e) => e.target === dim && close(false));
    document.body.append(dim);
    yes.focus();
  });
}

/** 결과 화면 줄 (판 끝 결과의 duel 로). duel 이 없으면 null */
export function duelResultEl(duel) {
  if (!duel || typeof duel !== 'object') return null;
  ensureGameStyle();
  const el = document.createElement('div');
  el.className = 'dl-result' + (duel.result === 'win' ? ' win' : '');
  if (duel.late) {
    el.append('⚔️ 도전장 · 시간이 지나 기록되지 않았어요 (0점)');
    return el;
  }
  if (duel.result === 'pending') {
    el.append('⚔️ 도전장 내 점수 ', `${fmt(duel.me?.score)}점`);
    el.append(Object.assign(document.createElement('small'), { textContent: duel.them?.state === 'playing' ? '상대가 하는 중이에요 · 끝나면 로비에서 알려 드려요' : '상대를 기다리는 중 · 결과는 로비에서 알려 드려요' }));
    return el;
  }
  el.append(`⚔️ 도전장 ${RESULT_TEXT[duel.result] ?? ''} · `, nick(duel.opponent?.nickname));
  el.append(Object.assign(document.createElement('small'), { textContent: `나 : 상대 = ${duelScoreText(duel)}` }));
  return el;
}
