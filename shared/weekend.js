// 주말 이벤트: 토 · 일(한국 시간)에 정해진 게임 하나를 한 판 끝내면 해피코인 100개 (주말마다 한 번).
// SQL 20261207020548_weekend_event.sql
//   weekend_event()            → 이번 주말 게임 · 남은 시간 · 한 판 했나 · 받았나. 한 판을 끝냈고 아직 안 받았으면 이때 바로 준다 (granted)
//   set_weekend_game(value) · weekend_admin_info() → 관리자 전용. 이 저장소의 화면은 부르지 않는다 (운영자 페이지 — 다른 저장소)
// 판정은 서버가 이미 남는 기록(sia_coin_logs · character_play_counts)으로 한다 — 게임마다 따로 고칠 것이 없다.
// 로비는 shared/rewards.js 가 이 모듈로 배너를 붙인다.
import { supabase } from './supabase.js';
import { VISIBLE_GAMES as GAMES } from './games.js'; // 숨긴 게임(hidden)은 배너에 없다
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
