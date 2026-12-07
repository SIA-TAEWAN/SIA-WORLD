// 로비 출석 카드: 오늘 처음 들어오면 받은 시아코인 · 연속 일수 · 7칸 진행 표시.
// 출석 자체는 로비가 claimAttendance() (shared/wallet.js · SQL 20261207020547_attendance_coins.sql) 로 하고, 그 결과를 여기서 그린다.
//   매일 시아코인 10개, 연속 7일째 · 14일째 … 에 100개 더. 하루라도 빠지면 연속 1일부터.
import { ATTEND_DAILY_COINS, ATTEND_WEEK_BONUS, attendanceStreakText } from './wallet.js';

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
  if (!w || (got <= 0 && w.granted !== true)) {
    el.classList.add('hidden');
    el.replaceChildren();
    return;
  }
  ensureStyle();
  const slot = attendanceSlot(streak);
  const card = document.createElement('div');
  card.className = 'att-card';
  card.setAttribute('role', 'status');
  const head = document.createElement('div');
  head.className = 'att-head';
  const tag = Object.assign(document.createElement('span'), { className: 'att-tag', textContent: '📅 출석 체크' });
  const msg = Object.assign(document.createElement('span'), { textContent: '오늘도 와 줘서 고마워요!' });
  const gotEl = document.createElement('span');
  gotEl.className = 'att-got';
  gotEl.append('🌟 시아코인 ', Object.assign(document.createElement('b'), { textContent: `+${got}` }));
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
  if (w.granted === true) sub.append(Object.assign(document.createElement('small'), { textContent: '🪙 칩 · 💰 냥도 +10,000씩' }));
  card.append(head, ol, sub);
  el.replaceChildren(card);
  el.classList.remove('hidden');
}
