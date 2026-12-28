// 로비 출석 카드: 오늘 처음 들어오면 받은 해피코인 · 연속 일수 · 7칸 진행 표시.
// 출석 자체는 로비가 claimAttendance() (shared/wallet.js · SQL 20261207020547_attendance_coins.sql) 로 하고, 그 결과를 여기서 그린다.
//   매일 해피코인 10개, 연속 7일째 · 14일째 … 에 100개 더. 하루라도 빠지면 연속 1일부터.
import { ATTEND_DAILY_COINS, ATTEND_WEEK_BONUS, CARD_MONEY_SHOWN, attendanceStreakText } from './wallet.js';

const STYLE_ID = 'sia-attend-style';
const CSS = `
.att-card { background: var(--panel-strong); border: var(--line) solid var(--outline); border-radius: var(--radius-item);
  padding: 10px 14px 12px; margin: 0 0 14px; box-shadow: 0 3px 0 var(--outline); color: var(--ink); animation: att-pop .35s ease-out; }
@keyframes att-pop { from { transform: scale(.92); opacity: 0; } to { transform: none; opacity: 1; } }
.att-card .att-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 17px; }
.att-card .att-tag { padding: 1px 10px; border-radius: var(--radius-pill); border: var(--line-thin) solid var(--outline);
  background: var(--primary); font-size: 13px; white-space: nowrap; }
.att-card .att-got { margin-left: auto; color: var(--ink); white-space: nowrap; }
.att-card .att-got b { color: var(--accent); font-weight: normal; }
.att-card ol { list-style: none; margin: 10px 0 6px; padding: 0; display: grid; grid-template-columns: repeat(7, 1fr); gap: 6px; }
.att-card li { position: relative; text-align: center; font-size: 12px; color: var(--ink-soft); }
.att-card li i { display: grid; place-items: center; margin: 0 auto 2px; width: 100%; max-width: 40px; aspect-ratio: 1; border-radius: 50%;
  border: var(--line-thin) dashed var(--empty-line); background: var(--panel); font-style: normal; font-size: 16px; }
.att-card li.on i { border: var(--line-thin) solid var(--outline); background: var(--primary); box-shadow: 0 2px 0 var(--primary-deep); }
.att-card li.today i { animation: att-stamp .5s ease-out; }
.att-card li.gift i { font-size: 18px; }
.att-card li.gift.on i { background: var(--pink); color: var(--white); box-shadow: 0 2px 0 var(--outline); }
@keyframes att-stamp { 0% { transform: scale(1.6); opacity: 0; } 60% { transform: scale(.9); opacity: 1; } 100% { transform: none; } }
.att-card .att-sub { margin: 0; font-size: 14px; color: var(--ink-soft); text-align: center; word-break: keep-all; }
.att-card .att-sub small { display: block; font-size: 12px; }
@media (prefers-reduced-motion: reduce) { .att-card, .att-card li.today i { animation: none; } }
`;

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement('style');
  st.id = STYLE_ID;
  st.textContent = CSS;
  document.head.append(st);
}

/**
 * 새 계정 보상 잠금 안내 글자 (SQL _reward_lock: 가입 3일 뒤 + 10판을 끝내야 출석 · 이벤트 해피코인을 받는다).
 * lock: { plays, needPlays, needDays, unlockAt } — 잠겨 있지 않으면 ''
 */
export function rewardLockText(lock, now = Date.now()) {
  if (!lock || typeof lock !== 'object') return '';
  const need = Math.floor(Number(lock.needPlays)) || 10;
  const days = Math.floor(Number(lock.needDays)) || 3;
  const plays = Math.min(need, Math.max(0, Math.floor(Number(lock.plays)) || 0));
  const at = Date.parse(lock.unlockAt);
  const left = Number.isFinite(at) ? Math.ceil((at - now) / 86400000) : 0;
  const parts = [];
  if (plays < need) parts.push(`${plays}/${need}판`);
  if (left > 0) parts.push(`${left}일 남음`);
  // 서버가 판을 다시 확인하지 않는 게임은 판 수에 안 들어간다 (SQL _reward_lock 과 같은 목록)
  const skip = plays < need ? ` · ${LOCK_SKIP_GAMES} 판은 세지 않아요` : '';
  return `🔒 새 계정은 가입 ${days}일 뒤 · ${need}판을 하면 해피코인 보상을 받아요${parts.length ? ` (${parts.join(' · ')})` : ''}${skip}`;
}

/** 서버가 판을 다시 돌려 확인하지 않는 게임 (SQL _coin_unverified_games 와 같은 목록 · 같은 순서) */
const LOCK_SKIP_GAMES = '서바이벌 · 디펜스 · 피구 · 과일 · 오픈빌리지 · 해피에이스 3D · 엘리멘탈 나이츠: 원소의 심연 · 엘리멘탈 나이츠: 멈춘 종';

/**
 * 로비 🌟 해피코인 칸의 잠금 안내 (SQL my_reward_lock). 무엇을 · 언제까지 못 받는지 줄마다 — 잠겨 있지 않으면 []
 * 잠금 동안 못 받는 것: 출석 · 이벤트 · 초대 보상(_reward_lock), 순위 상금 · 위 여덟 게임의 판 코인과 미션 코인 (20261224234105_sec_coin_lock.sql)
 * @param {{ plays?: number, needPlays?: number, needDays?: number, unlockAt?: string } | null | undefined} lock
 * @returns {string[]}
 */
export function rewardLockNotice(lock, now = Date.now()) {
  if (!lock || typeof lock !== 'object') return [];
  const need = Math.floor(Number(lock.needPlays)) || 10;
  const days = Math.floor(Number(lock.needDays)) || 3;
  const plays = Math.min(need, Math.max(0, Math.floor(Number(lock.plays)) || 0));
  const at = Date.parse(String(lock.unlockAt));
  const left = Number.isFinite(at) ? Math.ceil((at - now) / 86400000) : 0;
  const parts = [`${plays}/${need}판`];
  if (left > 0) parts.push(`${left}일 남음`);
  return [
    `🔒 새 계정 보상 잠금 중이에요. 가입 ${days}일이 지나고 ${need}판을 끝내면 풀려요 (${parts.join(' · ')})`,
    `잠금 동안 받지 못하는 해피코인: 출석 · 이벤트 · 친구 초대 보상, 주간리그 · 오늘의 도전 1위 상금, ${LOCK_SKIP_GAMES}의 판 코인과 미션 코인`,
    `이 여덟 게임의 판은 ${need}판에 세지 않아요. 다른 게임의 판 코인과 미션 코인은 지금도 받아요`,
  ];
}

/** 연속 N일째가 7칸 가운데 몇 번째 칸인지 (1~7) */
export function attendanceSlot(streak) {
  const n = Math.floor(Number(streak));
  return n > 0 ? ((n - 1) % 7) + 1 : 0;
}

/**
 * 출석 결과로 카드를 그린다. 오늘 새로 받은 것이 없으면(이미 받은 날 · 예전 서버 응답) 숨긴다.
 * el: 카드를 넣을 자리 (보이기 · 숨기기는 hidden 클래스), w: claimAttendance() 결과 (null 이면 숨김)
 */
export function paintAttendance(el, w) {
  if (!el) return;
  const got = Math.floor(Number(w?.siaGot)) || 0;
  const streak = Math.floor(Number(w?.streak)) || 0;
  const lockText = rewardLockText(w?.locked);
  if (!w || (got <= 0 && w.granted !== true && !lockText)) {
    el.classList.add('hidden');
    el.replaceChildren();
    return;
  }
  ensureStyle();
  const slot = attendanceSlot(streak);
  const card = document.createElement('div');
  card.className = 'att-card';
  card.dataset.foldNew = 'once'; // 오늘 한 번만 보이는 카드: 로비 버튼에 빨간 점, 펼쳐 보면 사라진다
  card.setAttribute('role', 'status');
  const head = document.createElement('div');
  head.className = 'att-head';
  const tag = Object.assign(document.createElement('span'), { className: 'att-tag', textContent: '📅 출석 체크' });
  const msg = Object.assign(document.createElement('span'), { textContent: '오늘도 와 줘서 고마워요!' });
  const gotEl = document.createElement('span');
  gotEl.className = 'att-got';
  gotEl.append('🌟 해피코인 ', Object.assign(document.createElement('b'), { textContent: `+${got}` }));
  head.append(tag, msg, ...(got > 0 ? [gotEl] : []));
  const ol = document.createElement('ol');
  ol.setAttribute('aria-label', `7일 연속 출석 중 ${slot}일째`);
  for (let d = 1; d <= 7; d++) {
    const li = document.createElement('li');
    const gift = d === 7;
    li.className = [d <= slot ? 'on' : '', d === slot ? 'today' : '', gift ? 'gift' : ''].filter(Boolean).join(' ');
    const dot = document.createElement('i');
    dot.textContent = gift ? '🎁' : d <= slot ? '✔' : String(d);
    li.append(dot, gift ? `+${ATTEND_WEEK_BONUS}` : `+${ATTEND_DAILY_COINS}`);
    ol.append(li);
  }
  const sub = document.createElement('p');
  sub.className = 'att-sub';
  sub.textContent = attendanceStreakText(w);
  // 칩 · 냥은 맞고 · 카지노의 화폐: 두 게임이 숨겨져 있는 동안은 적지 않는다 (서버는 그대로 준다)
  if (w.granted === true && CARD_MONEY_SHOWN) sub.append(Object.assign(document.createElement('small'), { textContent: '🪙 칩 · 💰 냥도 +30,000씩' }));
  if (lockText) sub.append(Object.assign(document.createElement('small'), { textContent: lockText }));
  card.append(head, ol, sub);
  el.replaceChildren(card);
  el.classList.remove('hidden');
}
