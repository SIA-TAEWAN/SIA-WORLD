// 퍼즐 주간리그: 한 주(월~일, 한국 시간)마다 퍼즐 게임 하나 (팡팡 · 블록 · 상자 · 과일 · 스와이프 · 트래픽 · 벌집 중 주마다 해시로, 지난 주 게임은 빼고).
// 모두 같은 판(팡팡 · 상자 · 트래픽 · 벌집은 그 주 스테이지, 블록 · 과일 · 스와이프 · 팡팡은 그 주 시드)을 한 사람이 한 주에 한 번만 도전한다.
// 점수 게임은 점수 높은 순, 상자 · 트래픽 · 벌집은 깬 시간 짧은 순 (같으면 걸음 · 누르기 · 턴 적은 순 → 먼저 기록한 순). 관리자는 순위에서 뺀다.
// 월요일 00:20 에 1 · 2 · 3등에게 해피코인 200 · 100 · 50 (순위에 든 사람이 3명 이상인 주만 — SQL _prize_min_players). 카지노 주간리그(shared/league.js)와 따로 같은 주에 돈다.
// SQL 20261207094056_puzzle_league.sql
//   puzzle_league_status()       → 이번 주 게임 · 스테이지 · 남은 시간 · 참가자 수 · 내 도전
//   puzzle_league_start(game)    → 그 주 판 { run, seed, stage, week, game, resume, startedAt } (도전 한 번: 두 번째는 'league played')
//   puzzle_league_forfeit(game)  → 이번 주 도전을 기록 없이 끝 (트래픽 하트를 다 잃었을 때 — 이어하기로 하트를 새로 받지 않게)
//   puzzle_league_board()        → 랭킹 '퍼즐리그' 탭 (이번 주 순위 + 지난 주 1~3등)
//   puzzle_league_notices()      → 아직 안 본 상금 (한 번만)
//   set_puzzle_league_game(v)    → 관리자: 'auto' | 'off' | 게임 id (이번 주만, 아무도 시작하기 전)
//   puzzle_league_admin_info()   → 관리자 화면용
// 판 끝은 각 게임의 *-finish Edge Function 그대로 → 결과의 league: { recorded, score, timeMs, moves, place, total, late, finished }.
// 로비는 shared/rewards.js 가 배너 · 알림 · 관리자 줄을 붙이고, 각 게임은 이 모듈을 런타임 import 로 불러 홈 카드 · 확인 창 · 결과 줄을 그린다
// (게임 화면은 shared/theme.css 를 읽지 않으므로 게임용 모양은 아래 GAME_CSS 에 DESIGN.md 값을 그대로 적었다).
import { supabase } from './supabase.js';
import { GAMES } from './games.js';
import { ensureWeekendStyle, weekendLeftText } from './weekend.js';

/** 리그 게임 → 이모지 · 주소(HAPPY WORLD 최상위 기준) · 시간 게임인지 · 그 주 스테이지가 있는지 · 동점 비교 단위 (SQL _pleague_games 순서).
 *  old: 이제 리그에 나오지 않는 게임 (20261224234106_sec_fruit_league.sql — 시아과일은 서버가 물리를 다시 돌리지 않는다). 지난 주 기록을 보여 줄 때만 쓴다 */
export const PUZZLE_LEAGUE_GAMES = {
  pang: { emoji: '💖', path: 'games/pang/', timed: false, stage: true },
  block: { emoji: '🧩', path: 'games/block/', timed: false, stage: false },
  box: { emoji: '📦', path: 'games/box/', timed: true, stage: true, moves: '걸음' },
  fruit: { emoji: '🍉', path: 'games/fruit/', timed: false, stage: false, old: true },
  swipe: { emoji: '🔢', path: 'games/swipe/', timed: false, stage: false },
  traffic: { emoji: '🚗', path: 'games/traffic/', timed: true, stage: true, moves: '번 누름' },
  hive: { emoji: '🐝', path: 'games/hive/', timed: true, stage: true, moves: '턴' },
  bls: { emoji: '🧶', path: 'games/bls/', timed: true, stage: true, moves: '번' },
};
/** 등수별 상금 (SQL _league_prize 와 같다) */
export const PUZZLE_LEAGUE_PRIZES = [200, 100, 50];

/** 게임 이름 (games.js 그대로 — 화면에 DOM 글자로 두면 shared/brand.js 가 닉네임 이름으로 바꾼다) */
export const puzzleGameName = (id) => GAMES.find((g) => g.id === id)?.name ?? id;

const fmt = (n) => Number(n || 0).toLocaleString('ko-KR');

/** 시간 글자: 83400 → '1분 23.4초', 45200 → '45.2초' */
export function leagueTimeText(ms) {
  const t = Math.max(0, Math.floor(Number(ms) || 0));
  const m = Math.floor(t / 60000);
  const s = ((t % 60000) / 1000).toFixed(1);
  return m > 0 ? `${m}분 ${s}초` : `${s}초`;
}

/** 기록 글자: 점수 게임 '1,234점', 시간 게임 '1분 23.4초 · 40걸음'. 기록이 없으면 '' */
export function leagueRecordText(game, rec) {
  if (!rec || typeof rec !== 'object') return '';
  const g = PUZZLE_LEAGUE_GAMES[game];
  if (g?.timed || (rec.score == null && rec.timeMs != null)) {
    if (rec.timeMs == null) return '';
    return `${leagueTimeText(rec.timeMs)}${rec.moves != null ? ` · ${fmt(rec.moves)}${g?.moves ?? '수'}` : ''}`;
  }
  return rec.score == null ? '' : `${fmt(rec.score)}점`;
}

/** 그 주 판 이름: '시아팡팡 37스테이지' · '시아블록' */
export const leagueBoardName = (game, stage) => `${puzzleGameName(game)}${stage ? ` ${stage}스테이지` : ''}`;

async function call(fn, args) {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data;
}

/** 이번 주 퍼즐 리그. 못 읽으면 null */
export async function loadPuzzleLeague() {
  try {
    const d = await call('puzzle_league_status');
    return d && typeof d === 'object' ? d : null;
  } catch {
    return null;
  }
}

/** 이 게임이 이번 주 리그 게임이면 상태, 아니면(꺼짐 · 다른 게임 · 못 읽음) null */
export async function loadPuzzleLeagueFor(game) {
  const st = await loadPuzzleLeague();
  return st && st.active === true && st.game === game ? st : null;
}

/** 이번 주 도전 상태: 'ready'(도전 1번 남음) · 'resume'(이어하기) · 'done'(끝) · 'closed'(정산 끝 · 닫힘) */
export function leagueChance(st) {
  if (!st || st.active !== true) return 'closed';
  // 리그에서 뺀 게임(old)의 주가 남아 있으면 새로 시작할 수 없다 (서버가 'bad game' 으로 거절한다)
  if (PUZZLE_LEAGUE_GAMES[st.game]?.old) return 'closed';
  const me = st.me && typeof st.me === 'object' ? st.me : null;
  if (me?.resumable) return st.settled ? 'closed' : 'resume';
  if (me?.started) return 'done';
  return st.settled ? 'closed' : 'ready';
}

/** 리그 판 시작 → { run, seed, stage, week, game, resume, startedAt } (실패하면 예외 — 글자는 puzzleLeagueErrorText) */
export async function startPuzzleLeague(game) {
  const d = await call('puzzle_league_start', { p_game: game });
  if (!d || typeof d !== 'object' || typeof d.run !== 'string') throw new Error('bad start');
  return d;
}

/** 시작 실패 까닭 → 화면 글자 */
export function puzzleLeagueErrorText(e) {
  const m = String(e?.message ?? e ?? '');
  if (/league played/.test(m)) return '이번 주 도전은 이미 했어요. 다음 주에 다시 만나요!';
  if (/bad game/.test(m)) return '이 게임은 이제 퍼즐 주간리그에 나오지 않아요. 다음 주에 다른 게임으로 만나요!';
  if (/league game/.test(m)) return '이번 주 퍼즐 주간리그는 다른 게임이에요';
  if (/league closed/.test(m)) return '퍼즐 주간리그가 쉬는 중이에요';
  if (/league over/.test(m)) return '이번 주 리그는 정산이 끝났어요';
  if (/game closed/.test(m)) return '지금은 이 게임이 닫혀 있어요';
  if (/need login/.test(m)) return '로그인이 필요해요';
  return '리그 판을 시작하지 못했어요. 잠시 뒤 다시 해 주세요';
}

/** 랭킹 보드 → { week, game, stage, timed, endsAt, total, rows: [{ place, user_id, nickname, score, timeMs, moves }], mine, last } (실패하면 예외) */
export async function loadPuzzleLeagueBoard() {
  const d = await call('puzzle_league_board');
  if (!d || typeof d !== 'object') throw new Error('no data');
  return {
    week: typeof d.week === 'string' ? d.week : null,
    game: typeof d.game === 'string' ? d.game : null,
    stage: Number(d.stage) || null,
    timed: d.timed === true,
    endsAt: d.endsAt ?? null,
    total: Number(d.total) || 0,
    rows: Array.isArray(d.rows) ? d.rows : [],
    mine: d.mine && typeof d.mine === 'object' ? d.mine : null,
    last: d.last && typeof d.last === 'object' && Array.isArray(d.last.top) ? d.last : null,
  };
}

/** 아직 안 본 상금 [{ week, place, game, stage, coins, score, timeMs }]. 못 읽으면 [] */
export async function loadPuzzleLeagueNotices() {
  try {
    const d = await call('puzzle_league_notices');
    return Array.isArray(d) ? d.filter((r) => r && typeof r.week === 'string' && Number(r.place) >= 1) : [];
  } catch {
    return [];
  }
}

const MEDALS = ['🥇', '🥈', '🥉'];

/** 상금 알림 한 줄 (로비 .notice 모양) */
export function puzzleLeagueNotice(r) {
  const div = document.createElement('div');
  div.className = 'notice';
  div.setAttribute('role', 'status');
  const wk = `${Number(r.week.slice(5, 7))}월 ${Number(r.week.slice(8, 10))}일 주`;
  div.append(`${MEDALS[Number(r.place) - 1] ?? '🏆'} ${wk} 퍼즐 주간리그 (${leagueBoardName(r.game, r.stage)}) ${r.place}등!`);
  const small = document.createElement('small');
  const rec = leagueRecordText(r.game, r);
  small.textContent = `🌟 상금 해피코인 +${Number(r.coins) || PUZZLE_LEAGUE_PRIZES[Number(r.place) - 1] || 0}${rec ? ` · 기록 ${rec}` : ''}`;
  div.append(small);
  return div;
}

/** 내 도전 한 줄 (배너 · 게임 홈 카드) */
function meText(st) {
  const me = st.me && typeof st.me === 'object' ? st.me : null;
  const chance = leagueChance(st);
  if (chance === 'ready') return '이번 주 도전 1번 · 시작하면 다시 할 수 없어요';
  if (chance === 'resume') return '하던 도전을 이어서 할 수 있어요 (시간은 계속 흘러요)';
  if (!me?.started) return '이번 주 리그는 정산이 끝났어요';
  if (!me.recorded) return me.finished ? '이번 주 도전 끝 · 기록 없음' : '이번 주 도전 끝 · 끝내지 않아 기록 없음';
  return `이번 주 도전 끝 · ${leagueRecordText(st.game, me)}${me.place ? ` · ${me.place}위 / ${fmt(me.total)}명` : ''}`;
}

const STYLE_ID = 'sia-pleague-style';
const CSS = `
.pl-banner .wk-tag { background: var(--win); }
.pl-banner .pl-me { display: block; font-size: 13px; color: var(--ink); }
`;

/**
 * 로비 배너. 꺼졌으면 null. → { el, tick } (tick: 남은 시간 줄을 다시 쓴다 — 부르는 쪽이 1분마다)
 * opts.isAdmin: 그 게임이 닫혀 있어도 단추를 보인다 (로비와 같이)
 */
export function puzzleLeagueBanner(st, opts = {}) {
  if (!st || st.active !== true || !PUZZLE_LEAGUE_GAMES[st.game]) return null;
  ensureWeekendStyle();
  if (!document.getElementById(STYLE_ID)) {
    const s = document.createElement('style');
    s.id = STYLE_ID;
    s.textContent = CSS;
    document.head.append(s);
  }
  const g = PUZZLE_LEAGUE_GAMES[st.game];
  const chance = leagueChance(st);
  const box = document.createElement('div');
  box.className = 'wk-banner pl-banner' + (chance === 'done' || chance === 'closed' ? ' got' : '');
  box.setAttribute('role', 'status');
  const tag = Object.assign(document.createElement('span'), { className: 'wk-tag', textContent: '🧩 퍼즐 주간리그' });
  const txt = document.createElement('span');
  txt.className = 'wk-txt';
  const prizes = Array.isArray(st.prizes) && st.prizes.length === 3 ? st.prizes : PUZZLE_LEAGUE_PRIZES;
  txt.append(tag, document.createElement('br'), `이번 주 ${g.emoji} ${leagueBoardName(st.game, st.stage)} ${g.timed ? '최단 시간' : '최고 점수'} · 1~3등 해피코인 `,
    Object.assign(document.createElement('b'), { textContent: prizes.join(' · ') }), ' (3명 이상 겨룬 주만)');
  const meLine = Object.assign(document.createElement('small'), { className: 'pl-me', textContent: meText(st) });
  const left = document.createElement('small');
  const end = Date.parse(st.endsAt);
  /** 남은 시간 줄 (부르는 쪽이 1분마다 다시 부른다). 주가 끝났으면 배너를 거두고 false */
  const tick = () => {
    if (Number.isFinite(end) && end <= Date.now()) { box.remove(); return false; }
    left.textContent = `⏰ ${weekendLeftText(st.endsAt)} · 기록 ${fmt(st.participants)}명`;
    return true;
  };
  if (!tick()) return null; // 이미 끝난 주: 배너를 만들지 않는다
  txt.append(meLine, left);
  box.append(txt);
  if (chance === 'done' || chance === 'closed') {
    // 리그에서 뺀 게임의 주: 도전도 상금도 없다
    box.append(Object.assign(document.createElement('span'), { className: 'wk-done', textContent: g.old ? '이번 주는 쉬어요 (상금 없음)' : '✅ 이번 주 도전 끝' }));
  } else if (st.open !== false || opts.isAdmin) {
    box.append(Object.assign(document.createElement('a'), {
      className: 'btn small primary', href: `${g.path}?league=1`, textContent: chance === 'resume' ? '이어하기 →' : '도전하기 →',
    }));
  }
  return { el: box, tick };
}

// ---------- 게임 화면 (홈 카드 · 시작 확인 · 결과 줄) ----------

const GAME_STYLE_ID = 'sia-pleague-game-style';
// DESIGN.md 값: 크림 판 #FFF8E8 · 외곽선 #2A1A10 · 설명 #8A6A4A · 주 버튼 #FFE066→#FFD34D / 두께 #F0A500 · 승리 초록 #4CB86A
const GAME_CSS = `
.pl-card { display: flex; align-items: center; gap: 10px; background: #fff8e8; color: #2a1a10; border: 3px solid #2a1a10; border-radius: 16px;
  padding: 8px 12px; box-shadow: 0 3px 0 #2a1a10; font-size: 15px; line-height: 1.35; text-align: left; word-break: keep-all; overflow-wrap: anywhere; }
.pl-card .pl-txt { flex: 1 1 auto; min-width: 0; }
.pl-card .pl-tag { display: inline-block; padding: 0 9px; border-radius: 999px; border: 2px solid #2a1a10; background: #4cb86a; color: #fff; font-size: 12px; }
.pl-card small { display: block; font-size: 13px; color: #8a6a4a; }
.pl-card.done { background: #fff4c2; }
.pl-btn { flex: 0 0 auto; font: inherit; font-size: 15px; color: #2a1a10; background: linear-gradient(#ffe066, #ffd34d); border: 3px solid #2a1a10;
  border-radius: 14px; padding: 6px 12px; box-shadow: 0 3px 0 #f0a500; cursor: pointer; white-space: nowrap; }
.pl-btn.plain { background: #fff; box-shadow: 0 3px 0 #2a1a10; }
.pl-btn:disabled { opacity: 0.6; cursor: default; }
.pl-dim { position: fixed; inset: 0; z-index: 9000; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(42, 26, 16, 0.55); }
.pl-dlg { width: min(360px, 100%); background: #fff8e8; color: #2a1a10; border: 3px solid #2a1a10; border-radius: 22px; padding: 16px; box-shadow: 0 5px 0 #2a1a10;
  text-align: center; font-size: 16px; line-height: 1.45; word-break: keep-all; overflow-wrap: anywhere; }
.pl-dlg h3 { margin: 0 0 8px; font-size: 20px; font-weight: normal; }
.pl-dlg p { margin: 6px 0; }
.pl-dlg .pl-warn { color: #e86a5a; }
.pl-dlg small { display: block; color: #8a6a4a; font-size: 13px; }
.pl-dlg .pl-row { display: flex; gap: 10px; justify-content: center; margin-top: 12px; }
.pl-result { margin: 8px 0; padding: 6px 10px; border: 2px solid #2a1a10; border-radius: 14px; background: #fff4c2; color: #2a1a10; font-size: 15px; line-height: 1.4; text-align: center; }
.pl-result small { display: block; color: #8a6a4a; font-size: 13px; }
`;
function ensureGameStyle() {
  if (document.getElementById(GAME_STYLE_ID)) return;
  const s = document.createElement('style');
  s.id = GAME_STYLE_ID;
  s.textContent = GAME_CSS;
  document.head.append(s);
}

/**
 * 게임 홈의 리그 카드. 이번 주 그 게임이 아니면 null.
 * opts.onStart(): [도전하기] · [이어하기] (부르는 쪽이 confirmPuzzleLeague → startPuzzleLeague → 판 시작), opts.isAdmin: 닫힌 게임이어도 단추
 */
export function puzzleLeagueCard(st, game, opts = {}) {
  if (!st || st.active !== true || st.game !== game) return null;
  ensureGameStyle();
  const chance = leagueChance(st);
  const g = PUZZLE_LEAGUE_GAMES[game];
  const card = document.createElement('div');
  card.className = 'pl-card' + (chance === 'done' || chance === 'closed' ? ' done' : '');
  const txt = document.createElement('div');
  txt.className = 'pl-txt';
  txt.append(Object.assign(document.createElement('span'), { className: 'pl-tag', textContent: '🏆 퍼즐 주간리그' }), document.createElement('br'),
    `이번 주 ${leagueBoardName(game, st.stage)} ${g?.timed ? '최단 시간' : '최고 점수'}`,
    Object.assign(document.createElement('small'), { textContent: meText(st) }),
    Object.assign(document.createElement('small'), { textContent: `⏰ ${weekendLeftText(st.endsAt)} · 1~3등 해피코인 ${(st.prizes ?? PUZZLE_LEAGUE_PRIZES).join(' · ')}` }));
  card.append(txt);
  if ((chance === 'ready' || chance === 'resume') && (st.open !== false || opts.isAdmin)) {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'pl-btn', textContent: chance === 'resume' ? '이어하기' : '도전하기' });
    b.addEventListener('click', () => opts.onStart?.());
    card.append(b);
  }
  return card;
}

/**
 * 시작 확인 창 (도전은 한 주에 한 번). 이어하기는 묻지 않고 true. → Promise<boolean>
 */
export function confirmPuzzleLeague(st, game) {
  if (leagueChance(st) === 'resume') return Promise.resolve(true);
  ensureGameStyle();
  const g = PUZZLE_LEAGUE_GAMES[game];
  return new Promise((done) => {
    const dim = document.createElement('div');
    dim.className = 'pl-dim';
    const dlg = document.createElement('div');
    dlg.className = 'pl-dlg';
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    const h = Object.assign(document.createElement('h3'), { textContent: '🏆 퍼즐 주간리그' });
    const p1 = document.createElement('p');
    p1.append(`${leagueBoardName(game, st?.stage)} · ${g?.timed ? '가장 빨리 깬 사람' : '가장 높은 점수'}이 1등!`);
    const p2 = Object.assign(document.createElement('p'), { className: 'pl-warn', textContent: '이번 주 도전 1번 — 시작하면 다시 할 수 없어요' });
    const p3 = Object.assign(document.createElement('small'), {
      textContent: g?.timed
        ? '시간은 시작한 순간부터 재요. 중간에 나가도 시간은 계속 흘러요.'
        : '중간에 나가면 기록 없이 이번 주 도전이 끝나요. 해피코인 · 별 · 기록은 따로 없어요.',
    });
    const row = document.createElement('div');
    row.className = 'pl-row';
    const no = Object.assign(document.createElement('button'), { type: 'button', className: 'pl-btn plain', textContent: '나중에' });
    const yes = Object.assign(document.createElement('button'), { type: 'button', className: 'pl-btn', textContent: '시작하기' });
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

/** 결과 화면 줄 (판 끝 결과의 league 로). league 가 없으면 null */
export function puzzleLeagueResultEl(game, league) {
  if (!league || typeof league !== 'object') return null;
  ensureGameStyle();
  const el = document.createElement('div');
  el.className = 'pl-result';
  const rec = leagueRecordText(game, league);
  if (league.late) {
    el.append('🏆 퍼즐 주간리그 · 정산이 끝난 뒤라 기록되지 않았어요');
  } else if (league.recorded && rec) {
    el.append(`🏆 퍼즐 주간리그 기록 ${rec}`);
    el.append(Object.assign(document.createElement('small'), {
      textContent: `${league.place ? `지금 ${league.place}위 / ${fmt(league.total)}명 · ` : ''}이번 주 도전 끝 · 월요일에 1~3등 해피코인`,
    }));
  } else {
    el.append('🏆 퍼즐 주간리그 · 기록 없이 이번 주 도전 끝');
  }
  return el;
}

/** 리그 순위 창 열기 (랭킹 창의 '퍼즐리그' 탭) */
export async function openPuzzleLeagueRanking(meId = null) {
  const m = await import('./ranking-dialog.js');
  return m.openRanking({ meId, first: 'pleague' });
}

// ---------- 관리자 ----------

/** 관리자 설정 줄: 자동 · 끄기 · 게임 지정. 관리자가 아니면 비운다 */
export async function mountPuzzleLeagueAdmin(el, isAdmin, isCurrent = () => true) {
  if (!el) return;
  el.replaceChildren();
  if (!isAdmin) return;
  let info;
  try {
    info = await call('puzzle_league_admin_info');
    if (!info) return;
  } catch {
    return;
  }
  if (!isCurrent()) return;
  ensureWeekendStyle();
  const h = Object.assign(document.createElement('h3'), { textContent: '🧩 퍼즐 주간리그' });
  h.style.marginTop = '14px';
  const p = Object.assign(document.createElement('p'), {
    textContent: `주마다 퍼즐 게임 하나 (자동: 주마다 무작위, 지난 주 게임 · 닫힌 게임 빼고). 한 사람 한 번 도전, 월요일에 1~3등 해피코인 ${PUZZLE_LEAGUE_PRIZES.join(' · ')}.`,
  });
  const row = document.createElement('div');
  row.className = 'row wk-admin';
  const sel = document.createElement('select');
  sel.setAttribute('aria-label', '퍼즐 주간리그 게임');
  const opt = (value, text) => Object.assign(document.createElement('option'), { value, textContent: text });
  sel.append(opt('auto', '자동 (주마다 무작위)'), opt('off', '끄기'), ...Object.keys(PUZZLE_LEAGUE_GAMES).filter((id) => !PUZZLE_LEAGUE_GAMES[id].old).map((id) => opt(id, `이번 주 ${puzzleGameName(id)}`)));
  sel.value = typeof info.setting === 'string' ? info.setting : 'auto';
  let saved = sel.value;
  const hint = document.createElement('p');
  hint.className = 'hint';
  hint.textContent = `이번 주: ${info.current ? leagueBoardName(info.current, info.stage) : '-'} (자동 ${puzzleGameName(info.auto)}, 다음 주 예상 ${puzzleGameName(info.next)}) · 도전 ${fmt(info.participants)}명${info.started ? ' · 도전이 시작돼 게임은 못 바꿔요' : ''}`;
  sel.addEventListener('change', async () => {
    sel.disabled = true;
    try {
      await call('set_puzzle_league_game', { p_value: sel.value });
      saved = sel.value;
      hint.textContent = '저장했어요 (고른 게임은 이번 주만, 다음 주는 자동)';
    } catch (e) {
      sel.value = saved;
      hint.textContent = /league started/.test(String(e?.message ?? e))
        ? '이번 주 도전을 이미 시작한 사람이 있어 게임은 바꿀 수 없어요 (끄기는 돼요)'
        : '저장하지 못했어요';
    }
    sel.disabled = false;
  });
  row.append(sel);
  el.replaceChildren(h, p, row, hint);
}
