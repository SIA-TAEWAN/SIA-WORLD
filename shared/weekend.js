// 주말 이벤트: 토 · 일(한국 시간)에 정해진 게임 하나를 한 판 끝내면 해피코인 100개 (주말마다 한 번).
// SQL 20261207020548_weekend_event.sql
//   weekend_event()            → 이번 주말 게임 · 남은 시간 · 한 판 했나 · 받았나. 한 판을 끝냈고 아직 안 받았으면 이때 바로 준다 (granted)
//   set_weekend_game(value)    → 관리자: 'auto'(차례대로) | 'off'(끄기) | 게임 id(지정)
//   weekend_admin_info()       → 관리자 화면용 지금 값 · 후보 · 이번(다음) 주말 차례
// 판정은 서버가 이미 남는 기록(sia_coin_logs · character_play_counts)으로 한다 — 게임마다 따로 고칠 것이 없다.
// 로비는 shared/rewards.js 가 이 모듈로 배너와 관리자 설정을 붙인다.
import { supabase } from './supabase.js';
import { VISIBLE_GAMES as GAMES } from './games.js'; // 숨긴 게임(hidden)은 배너에도 관리자 고르기에도 없다
import { rewardLockText } from './attendance.js';

/** 주말 이벤트 보상 (SQL _weekend_coins 와 같다) */
export const WEEKEND_COINS = 100;

/** 이번 주말 이벤트. 못 읽으면 null */
export async function loadWeekend() {
  try {
    const { data, error } = await supabase.rpc('weekend_event');
    if (error || !data || typeof data !== 'object') return null;
    return data;
  } catch {
    return null;
  }
}

/** 남은 시간 글자: '1일 5시간 남음' · '3시간 20분 남음' · '20분 남음' */
export function weekendLeftText(endsAt, now = Date.now()) {
  const end = Date.parse(endsAt);
  if (!Number.isFinite(end)) return '';
  const min = Math.max(0, Math.floor((end - now) / 60000));
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = min % 60;
  if (d > 0) return `${d}일 ${h}시간 남음`;
  if (h > 0) return `${h}시간 ${m}분 남음`;
  return `${Math.max(1, m)}분 남음`;
}

const STYLE_ID = 'sia-weekend-style';
const CSS = `
.wk-banner { display: flex; align-items: center; gap: 10px; background: var(--panel); border: var(--line) solid var(--outline);
  border-radius: var(--radius-item); padding: 10px 12px; margin: 0 0 14px; box-shadow: 0 3px 0 var(--outline); color: var(--ink); }
.wk-banner .wk-tag { display: inline-block; margin: 0 0 4px; padding: 1px 10px; border-radius: var(--radius-pill); border: var(--line-thin) solid var(--outline);
  background: var(--team-a); color: var(--white); font-size: 13px; white-space: nowrap; }
.wk-banner .wk-txt { flex: 1 1 auto; min-width: 0; font-size: 16px; line-height: 1.35; word-break: keep-all; overflow-wrap: anywhere; }
.wk-banner .wk-txt small { display: block; font-size: 13px; color: var(--ink-soft); }
.wk-banner .wk-txt b { font-weight: normal; color: var(--accent); }
.wk-banner .btn { flex: 0 0 auto; white-space: nowrap; }
.wk-banner .wk-done { flex: 0 0 auto; font-size: 14px; color: var(--win); white-space: nowrap; }
.wk-banner.got { background: var(--panel-strong); }
.wk-admin select { font: inherit; font-size: 15px; padding: 4px 8px; border: var(--line-thin) solid var(--outline); border-radius: var(--radius-item); background: var(--white); color: var(--ink); max-width: 100%; }
`;
export function ensureWeekendStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement('style');
  st.id = STYLE_ID;
  st.textContent = CSS;
  document.head.append(st);
}

const gameById = (id) => GAMES.find((g) => g.id === id) ?? null;

/**
 * 배너 하나를 만든다. 주말이 아니거나 꺼졌으면 null.
 * opts.isAdmin: 닫힌 게임이어도 '하러 가기' 단추를 보인다 (로비와 같이)
 */
export function weekendBanner(ev, opts = {}) {
  if (!ev || ev.active !== true || typeof ev.game !== 'string') return null;
  const g = gameById(ev.game);
  if (!g) return null;
  const end = Date.parse(ev.endsAt);
  const ended = () => Number.isFinite(end) && end <= Date.now();
  if (ended()) return null; // 주말이 이미 끝났다 (늦게 그리는 경우)
  ensureWeekendStyle();
  const coins = Number(ev.coins) || WEEKEND_COINS;
  const done = ev.claimed === true;
  const box = document.createElement('div');
  box.className = 'wk-banner' + (done ? ' got' : '');
  box.setAttribute('role', 'status');
  const tag = Object.assign(document.createElement('span'), { className: 'wk-tag', textContent: '🎉 주말 이벤트' });
  const txt = document.createElement('span');
  txt.className = 'wk-txt';
  // 게임 이름은 그냥 글자로 (shared/brand.js 가 '시아'를 닉네임으로 바꾼다)
  txt.append(tag, document.createElement('br'), `${g.name} 한 판 하면 해피코인 `, Object.assign(document.createElement('b'), { textContent: `+${coins}` }));
  const left = document.createElement('small');
  left.className = 'wk-left';
  /** 남은 시간 줄 (부르는 쪽이 1분마다 다시 부른다). 주말이 끝났으면 배너를 거두고 false */
  const tick = () => {
    if (ended()) { box.remove(); return false; }
    const lockText = done ? '' : rewardLockText(ev.locked);
    left.textContent = lockText
      ? `${lockText} · ⏰ ${weekendLeftText(ev.endsAt)}`
      : ev.granted === true
      ? `🌟 보상 +${coins}을 받았어요! · ${weekendLeftText(ev.endsAt)}`
      : `⏰ ${weekendLeftText(ev.endsAt)} · 주말(토·일)마다 한 번`;
    return true;
  };
  txt.append(left);
  box.append(txt);
  if (done) {
    box.append(Object.assign(document.createElement('span'), { className: 'wk-done', textContent: '✅ 받았어요' }));
  } else if (ev.open === true || opts.isAdmin) {
    const a = Object.assign(document.createElement('a'), { className: 'btn small primary', href: g.path, textContent: '하러 가기 →' });
    box.append(a);
  }
  tick();
  if (ev.granted === true) box.dataset.foldNew = 'once'; // 방금 받았다는 줄은 이번만 보인다: 펼쳐 볼 때까지 빨간 점
  return { el: box, tick };
}

// ---------- 관리자 ----------

/** 관리자: 주말 이벤트 게임 정하기 → 저장한 값 (실패하면 예외) */
export async function setWeekendGame(value) {
  const { data, error } = await supabase.rpc('set_weekend_game', { p_value: value });
  if (error) throw error;
  return data;
}

/**
 * 관리자 설정 줄을 el 에 그린다 (관리자가 아니면 비운다).
 * 고르기: 자동(차례대로) · 끄기 · 후보 게임. 아래 줄에 이번(다음) 주말 차례 게임.
 */
export async function mountWeekendAdmin(el, isAdmin, isCurrent = () => true) {
  if (!el) return;
  el.replaceChildren();
  if (!isAdmin) return;
  let info;
  try {
    const { data, error } = await supabase.rpc('weekend_admin_info');
    if (error || !data) throw error ?? new Error('no data');
    info = data;
  } catch {
    return;
  }
  if (!isCurrent()) return;
  ensureWeekendStyle();
  const name = (id) => gameById(id)?.name ?? id;
  const h = Object.assign(document.createElement('h3'), { textContent: '🎉 주말 이벤트 게임' });
  h.style.marginTop = '14px';
  const p = Object.assign(document.createElement('p'), {
    textContent: `토·일에 이 게임을 한 판 끝내면 해피코인 ${WEEKEND_COINS}개. 자동은 열린 게임을 주마다 차례대로 돌려요 (키우기 게임은 빼요).`,
  });
  const row = document.createElement('div');
  row.className = 'row wk-admin';
  const sel = document.createElement('select');
  sel.setAttribute('aria-label', '주말 이벤트 게임');
  const opt = (value, text) => Object.assign(document.createElement('option'), { value, textContent: text });
  sel.append(opt('auto', '자동 (주마다 차례대로)'), opt('off', '끄기'));
  for (const g of Array.isArray(info.games) ? info.games : []) if (gameById(g.id)) sel.append(opt(g.id, `${name(g.id)}${g.open ? '' : ' (닫힘)'}`));
  sel.value = typeof info.setting === 'string' ? info.setting : 'auto';
  const hint = document.createElement('p');
  hint.className = 'hint';
  const paintHint = () => {
    const wk = typeof info.weekend === 'string' ? `${Number(info.weekend.slice(5, 7))}월 ${Number(info.weekend.slice(8, 10))}일 주말` : '이번 주말';
    // 숨긴 게임이 걸려 있으면 이름을 적지 않는다 (서버는 닫힌 게임을 자동 차례에서 뺀다)
    const shown = (id) => (typeof id === 'string' && gameById(id) ? id : null);
    hint.textContent = `${wk}: ${shown(info.current) ? `${name(info.current)} (정해짐)` : shown(info.auto) ? `자동 차례는 ${name(info.auto)}` : '열린 게임이 없어요'}`;
  };
  paintHint();
  sel.addEventListener('change', async () => {
    sel.disabled = true;
    try {
      await setWeekendGame(sel.value);
      hint.textContent = '저장했어요';
    } catch {
      hint.textContent = '저장하지 못했어요';
    }
    sel.disabled = false;
  });
  row.append(sel);
  el.replaceChildren(h, p, row, hint);
}
