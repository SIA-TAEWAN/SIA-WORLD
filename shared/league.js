// 카지노 주간리그 (카지노 · 맞고, 화면 이름. 퍼즐 주간리그는 shared/puzzle-league.js): 한 주(월~일, 한국 시간)마다 종목 하나 (포커 → 홀덤 → 블랙잭 → 맞고 차례로).
// 참가하면 리그 전용 칩 30,000 으로 최대 10판 (지갑 칩과 별개, 충전 없음). 남은 리그 칩 순위,
// 월요일 00:15 에 1 · 2 · 3등에게 해피코인 200 · 100 · 50 (순위에 든 사람이 3명 이상인 주만 — SQL _prize_min_players).
// SQL 20261207050049_casino_weekly_league.sql (+ 20261207074431_league_matgo.sql 맞고)
//   league_status()        → 이번 주 종목 · 남은 시간 · 참가자 수 · 내 리그 칩 · 판 수
//   league_board()         → 랭킹 '카지노 주간리그' 보드 (이번 주 순위 + 지난 주 1~3등)
//   league_notices()       → 아직 안 본 상금 (한 번만)
//   set_league_game(v)     → 관리자: 'auto' | 'off' | 'poker' | 'holdem' | 'blackjack' (종목은 이번 주만, 판이 시작되기 전까지)
//   league_admin_info()    → 관리자 화면용
// 판은 그 게임 테이블에서 한다: '참가하기' = games/casino/<종목>/?league=1 · games/matgo/?league=1 → games/lib/shell.ts 가 league_enter 로 리그 방에 들어간다.
// 맞고 주의 리그 칩은 맞고 화면처럼 '냥' 으로 부른다 (unit, 같은 league_entries.chips).
// 로비는 shared/rewards.js 가 이 모듈로 배너 · 알림 · 관리자 줄을 붙인다.
import { isHidden } from './games.js';
import { supabase } from './supabase.js';
import { ensureWeekendStyle, weekendLeftText } from './weekend.js';

/** 리그 종목 → 이름 · 테이블 주소 (HAPPY WORLD 최상위 기준) · 리그 칩을 부르는 말 (자동 차례 순서와 같다) · site = shared/games.js 의 게임 id · old = 이제 고르지 않는 종목 (지난 기록만, 20261227090200_tank_room_league.sql) */
export const LEAGUE_GAMES = {
  poker: { name: '세븐포커', emoji: '♠️', path: 'games/casino/poker/', unit: '칩', site: 'casino' },
  holdem: { name: '텍사스 홀덤', emoji: '♥️', path: 'games/casino/holdem/', unit: '칩', site: 'casino' },
  blackjack: { name: '블랙잭', emoji: '🃏', path: 'games/casino/blackjack/', unit: '칩', site: 'casino' },
  matgo: { name: '맞고', emoji: '🎴', path: 'games/matgo/', unit: '냥', site: 'matgo', old: true },
};
/** 그 종목을 화면에 보여도 되나: 그 게임이 숨긴 게임(games.js hidden)이면 아니다 */
export const leagueShown = (game) => !!LEAGUE_GAMES[game] && !isHidden(LEAGUE_GAMES[game].site);
/**
 * 이 페이지에 카지노 주간리그를 보이나 (배너 · 상금 알림 · 관리자 줄). 종목이 모두 이 페이지에 안 보이는 게임이면 false:
 * 본 로비(index.html)에는 없고 — 서버에도 묻지 않아 안 본 상금 알림이 그대로 남는다 — 카드 페이지(cards/)가 보여 준다.
 */
export const LEAGUE_SHOWN = Object.keys(LEAGUE_GAMES).some(leagueShown);
/** 그 종목의 리그 칩 단위 ('칩' | '냥', 모르는 종목은 '칩') */
export const leagueUnit = (game) => LEAGUE_GAMES[game]?.unit ?? '칩';
/** 등수별 상금 (SQL _league_prize 와 같다) */
export const LEAGUE_PRIZES = [200, 100, 50];
/** 시작 리그 칩 (SQL _league_const 'start_chips' 와 같다, 무료 충전 REFILL_AMOUNT 와 같은 금액) */
export const LEAGUE_START_CHIPS = 30000;
export const LEAGUE_MAX_PLAYS = 10;

const fmt = (n) => Number(n || 0).toLocaleString('ko-KR');

async function call(fn, args) {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data;
}

/** 이번 주 리그. 못 읽으면 null */
export async function loadLeague() {
  if (!LEAGUE_SHOWN) return null;
  try {
    const d = await call('league_status');
    return d && typeof d === 'object' ? d : null;
  } catch {
    return null;
  }
}

/** 랭킹 보드 → { week, game, endsAt, total, rows: [{ place, user_id, nickname, chips, plays }], mine, last } (실패하면 예외) */
export async function loadLeagueBoard() {
  const d = await call('league_board');
  if (!d || typeof d !== 'object') throw new Error('no data');
  return {
    week: typeof d.week === 'string' ? d.week : null,
    game: typeof d.game === 'string' ? d.game : null,
    endsAt: d.endsAt ?? null,
    total: Number(d.total) || 0,
    rows: Array.isArray(d.rows) ? d.rows : [],
    mine: d.mine && typeof d.mine === 'object' ? d.mine : null,
    last: d.last && typeof d.last === 'object' && Array.isArray(d.last.top) ? d.last : null,
  };
}

/** 아직 안 본 상금 [{ week, place, game, coins, chips }]. 못 읽으면 [] */
export async function loadLeagueNotices() {
  if (!LEAGUE_SHOWN) return [];
  try {
    const d = await call('league_notices');
    return Array.isArray(d) ? d.filter((r) => r && typeof r.week === 'string' && Number(r.place) >= 1) : [];
  } catch {
    return [];
  }
}

const MEDALS = ['🥇', '🥈', '🥉'];

/** 상금 알림 한 줄 (로비 .notice 모양) */
export function leagueNotice(r) {
  const g = LEAGUE_GAMES[r.game];
  const div = document.createElement('div');
  div.className = 'notice';
  div.setAttribute('role', 'status');
  const wk = `${Number(r.week.slice(5, 7))}월 ${Number(r.week.slice(8, 10))}일 주`;
  div.append(`${MEDALS[Number(r.place) - 1] ?? '🏆'} ${wk} 카지노 주간리그${g ? ` (${g.name})` : ''} ${r.place}등!`);
  const small = document.createElement('small');
  small.textContent = `🌟 상금 해피코인 +${Number(r.coins) || LEAGUE_PRIZES[Number(r.place) - 1] || 0} · 남은 리그 ${leagueUnit(r.game)} ${fmt(r.chips)}`;
  div.append(small);
  return div;
}

const STYLE_ID = 'sia-league-style';
const CSS = `
.lg-banner .wk-tag { background: var(--accent); }
.lg-banner .lg-me { display: block; font-size: 13px; color: var(--ink); }
`;

/**
 * 로비 배너. 꺼졌으면 null. → { el, tick } (tick: 남은 시간 줄을 다시 쓴다 — 부르는 쪽이 1분마다)
 * opts.isAdmin: 그 게임(카지노 · 맞고)이 닫혀 있어도 단추를 보인다 (로비와 같이)
 */
export function leagueBanner(st, opts = {}) {
  if (!st || st.active !== true || !leagueShown(st.game)) return null;
  ensureWeekendStyle();
  if (!document.getElementById(STYLE_ID)) {
    const s = document.createElement('style');
    s.id = STYLE_ID;
    s.textContent = CSS;
    document.head.append(s);
  }
  const g = LEAGUE_GAMES[st.game];
  const max = Number(st.maxPlays) || LEAGUE_MAX_PLAYS;
  const me = st.me && typeof st.me === 'object' ? st.me : null;
  const over = !!me?.over || st.settled === true;
  const box = document.createElement('div');
  box.className = 'wk-banner lg-banner' + (over ? ' got' : '');
  box.setAttribute('role', 'status');
  const tag = Object.assign(document.createElement('span'), { className: 'wk-tag', textContent: '🏆 카지노 주간리그' });
  const txt = document.createElement('span');
  txt.className = 'wk-txt';
  const prizes = Array.isArray(st.prizes) && st.prizes.length === 3 ? st.prizes : LEAGUE_PRIZES;
  txt.append(tag, document.createElement('br'), `이번 주 ${g.emoji} ${g.name} · 1~3등 해피코인 `,
    Object.assign(document.createElement('b'), { textContent: prizes.join(' · ') }), ' (3명 이상 겨룬 주만)');
  const meLine = document.createElement('small');
  meLine.className = 'lg-me';
  const unit = leagueUnit(st.game);
  meLine.textContent = me
    ? `내 리그 ${unit} ${fmt(me.chips)} · 남은 판 ${Math.max(0, max - Number(me.plays || 0))}/${max}${me.place ? ` · ${me.place}위` : ''}`
    : `리그 ${unit} ${fmt(st.startChips ?? LEAGUE_START_CHIPS)}으로 최대 ${max}판 (내 ${unit}은 그대로)`;
  const left = document.createElement('small');
  const end = Date.parse(st.endsAt);
  /** 남은 시간 줄 (부르는 쪽이 1분마다 다시 부른다). 주가 끝났으면 배너를 거두고 false */
  const tick = () => {
    if (Number.isFinite(end) && end <= Date.now()) { box.remove(); return false; }
    left.textContent = `⏰ ${weekendLeftText(st.endsAt)} · 참가 ${fmt(st.participants)}명`;
    return true;
  };
  if (!tick()) return null; // 이미 끝난 주: 배너를 만들지 않는다
  txt.append(meLine, left);
  box.append(txt);
  if (over) {
    box.append(Object.assign(document.createElement('span'), { className: 'wk-done', textContent: '✅ 이번 주 끝' }));
  } else if (st.open !== false || opts.isAdmin) {
    box.append(Object.assign(document.createElement('a'), {
      // 사이트 최상위 기준 (본 로비 · cards/ 어디서 그려도 같은 주소)
      className: 'btn small primary', href: new URL(`${g.path}?league=1`, new URL('../', import.meta.url)).href,
      textContent: me && Number(me.plays) > 0 ? '이어하기 →' : '참가하기 →',
    }));
  }
  return { el: box, tick };
}

// ---------- 관리자 ----------

/** 관리자 설정 줄: 자동(차례대로) · 끄기 · 종목 지정. 관리자가 아니면 비운다 */
export async function mountLeagueAdmin(el, isAdmin, isCurrent = () => true) {
  if (!el) return;
  el.replaceChildren();
  if (!isAdmin || !LEAGUE_SHOWN) return;
  let info;
  try {
    info = await call('league_admin_info');
    if (!info) return;
  } catch {
    return;
  }
  if (!isCurrent()) return;
  ensureWeekendStyle();
  const name = (id) => LEAGUE_GAMES[id]?.name ?? id;
  const h = Object.assign(document.createElement('h3'), { textContent: '🏆 카지노 주간리그 (포커 · 홀덤 · 블랙잭)' });
  h.style.marginTop = '14px';
  const p = Object.assign(document.createElement('p'), {
    textContent: `주마다 종목 하나 (자동: 포커 → 홀덤 → 블랙잭). 리그 칩 ${fmt(LEAGUE_START_CHIPS)} · 최대 ${LEAGUE_MAX_PLAYS}판, 월요일에 1~3등 해피코인 ${LEAGUE_PRIZES.join(' · ')}.`,
  });
  const row = document.createElement('div');
  row.className = 'row wk-admin';
  const sel = document.createElement('select');
  sel.setAttribute('aria-label', '카지노 주간리그 종목');
  const opt = (value, text) => Object.assign(document.createElement('option'), { value, textContent: text });
  sel.append(opt('auto', '자동 (주마다 차례대로)'), opt('off', '끄기'), ...Object.keys(LEAGUE_GAMES).filter((id) => leagueShown(id) && !LEAGUE_GAMES[id].old).map((id) => opt(id, `이번 주 ${name(id)}`)));
  sel.value = typeof info.setting === 'string' ? info.setting : 'auto';
  let saved = sel.value;
  const hint = document.createElement('p');
  hint.className = 'hint';
  hint.textContent = `이번 주: ${info.current ? name(info.current) : '-'} (자동 차례 ${name(info.auto)}, 다음 주 ${name(info.next)}) · 참가 ${fmt(info.participants)}명${info.started ? ' · 판이 시작돼 종목은 못 바꿔요' : ''}`;
  sel.addEventListener('change', async () => {
    sel.disabled = true;
    try {
      await call('set_league_game', { p_value: sel.value });
      saved = sel.value;
      hint.textContent = '저장했어요 (고른 종목은 이번 주만, 다음 주는 자동 차례)';
    } catch (e) {
      sel.value = saved;
      hint.textContent = /league started/.test(String(e?.message ?? e))
        ? '이번 주 리그 판을 이미 한 사람이 있어 종목은 바꿀 수 없어요 (끄기는 돼요)'
        : '저장하지 못했어요';
    }
    sel.disabled = false;
  });
  row.append(sel);
  el.replaceChildren(h, p, row, hint);
}
