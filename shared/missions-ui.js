// 🎯 오늘의 미션 카드 (홈 · 결과 창) — 시아팡팡 · 시아스와이프 · 시아상자 · 시아트래픽이 빌드할 때 가져다 쓴다 (런타임에 읽는 모듈이 아니다).
// 모양은 시아블록 하루 미션 카드(games/block/src/ui/missions.ts · style.css)와 같다. 색 · 크기는 shared/theme.js 토큰(--ink, --win …)만 쓴다.
// 미션 표 · 진행 셈은 supabase/functions/_shared/missions.ts (+ _shared/<게임>/missions.ts), 보상은 서버 _mission_add 가 정한다.

const TIER_NAMES = ['쉬움', '보통', '어려움'];

const fmt = (/** @type {number} */ n) => Math.round(n).toLocaleString('ko-KR');
const esc = (/** @type {string} */ s) => s.replace(/[&<>"']/g, (c) => /** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * @typedef {{ id: string, tier: 0 | 1 | 2, stat: string, need: number, have: number, done: boolean }} MissionRow
 * @typedef {{ day: string, list: MissionRow[], bonus: boolean, coins: number, gained: number, newly: string[], capped?: boolean, locked?: boolean }} MissionView
 */

/**
 * @param {MissionRow} m
 * @param {(m: MissionRow) => string} text
 * @param {boolean} fresh 이번 판으로 깬 미션 (반짝)
 * @param {number} reward
 */
function row(m, text, fresh, reward) {
  const have = Math.min(m.have, m.need);
  const pct = m.done ? 100 : Math.floor((have / Math.max(1, m.need)) * 100);
  const tier = m.tier === 1 || m.tier === 2 ? m.tier : 0;
  return `<li class="mrow${m.done ? ' done' : ''}${fresh ? ' fresh' : ''}">
    <span class="mtier t${tier}">${TIER_NAMES[tier]}</span>
    <span class="mtext">${esc(text(m))}</span>
    <span class="mreward">${m.done ? '✅' : '🪙' + reward}</span>
    <span class="mbar" role="progressbar" aria-valuemin="0" aria-valuemax="${m.need}" aria-valuenow="${have}"><i style="width:${pct}%"></i></span>
    <span class="mnum">${fmt(have)} / ${fmt(m.need)}</span>
  </li>`;
}

/** 모든 게임의 미션 보상을 합친 하루 상한 (SQL _mission_day_cap · _shared/missions.ts MISSION_DAY_CAP 과 같다) */
const MISSION_DAY_CAP = 150;

/**
 * 새 계정 보상 잠금 안내: 서버가 locked: true 를 준 게임(서바이벌 · 디펜스 — SQL _mission_add · mission_today)의 카드 아래 한 줄.
 * 3일 · 10판은 SQL _reward_lock 과 같다. 자세한 안내는 로비 🌟 해피코인 칸 (shared/attendance.js rewardLockNotice)
 */
export const MISSION_LOCK_TEXT = '🔒 새 계정 보상 잠금 중에는 이 게임의 미션 코인을 받지 못해요. 가입 3일이 지나고 10판을 끝내면 풀려요 (이 게임의 판은 세지 않아요)';

/**
 * 미션 카드 HTML. compact = 결과 창 (제목 줄 작게, 위에 점선).
 * @param {MissionView} v
 * @param {(m: MissionRow) => string} text 미션 글
 * @param {{ compact?: boolean, reward?: number, bonus?: number }} [opt]
 */
export function missionsHtml(v, text, opt = {}) {
  const reward = opt.reward ?? 10, bonus = opt.bonus ?? 20;
  ensureMissionsCss();
  const done = v.list.filter((m) => m.done).length;
  const foot = v.bonus
    ? '✅ 오늘 미션 완료! 내일 새 미션이 나와요'
    : `3개 다 깨면 보너스 🪙+${bonus} (${done}/3)`;
  const gained = (v.gained > 0 ? `<div class="mgain">🎯 미션 보상 해피코인 +${fmt(v.gained)}</div>` : '')
    + (v.capped ? `<div class="mgain">오늘 받을 수 있는 미션 코인(🪙${MISSION_DAY_CAP})을 다 받았어요</div>` : '');
  return `<div class="sia-missions${opt.compact ? ' compact' : ''}">
    <div class="mhead"><b>🎯 오늘의 미션</b><small>하나에 🪙${reward}</small></div>
    <ul>${v.list.map((m) => row(m, text, v.newly.includes(m.id), reward)).join('')}</ul>
    ${gained}<div class="mfoot${v.bonus ? ' all' : ''}">${foot}</div>${v.locked ? `
    <div class="mlock">${MISSION_LOCK_TEXT}</div>` : ''}
  </div>`;
}

/** 한국 날짜 'YYYY-MM-DD' (서버 _daily_day() 와 같은 하루) */
const kstDay = (/** @type {number} */ ms) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);

/**
 * 오늘 미션 보관: 서버(또는 테스트 모드)에서 받은 값을 들고, 기기 날짜가 바뀌면 빈 오늘 카드를 보이며 새로 받아 온다.
 * 하루는 서버(_daily_day)가 정한다: 새로 받은 값이 아직 어제면(기기 시계가 빠름) 그 값을 그대로 쓴다. 받지 못하면 다음에 다시.
 * 처음에 받지 못했으면(view null) 카드를 숨긴다 (today() → null).
 * @param {{ fetch: () => Promise<MissionView>, empty: (day: string) => MissionView, onUpdate: () => void, now?: () => number }} o
 */
export function createMissionStore(o) {
  /** @type {MissionView | null} */
  let view = null;
  let asked = '';
  /** 이 기기 날짜에도 서버는 아직 앞날이라고 답했다 */
  let behind = '';
  const now = o.now ?? Date.now;
  return {
    get view() { return view; },
    /** @param {MissionView | null | undefined} v */
    set(v) { if (v) view = v; },
    /** 오늘 카드 (날이 지난 값이면 빈 카드를 주고 새로 받아 온다) */
    today() {
      if (!view) return null;
      const d = kstDay(now());
      if (view.day >= d || behind === d) return view;
      if (asked !== d) {
        asked = d;
        o.fetch().then((v) => { view = v; if (v.day < d) behind = d; o.onUpdate(); }).catch(() => { asked = ''; });
      }
      return o.empty(d);
    },
    /** 서버 값으로 다시 맞춘다 */
    refresh() {
      return o.fetch().then((v) => { view = v; o.onUpdate(); }).catch(() => {});
    },
  };
}

/**
 * 홈 카드를 그린다 (없으면 숨김)
 * @param {HTMLElement | null} el
 * @param {MissionView | null} v
 * @param {(m: MissionRow) => string} text
 * @param {{ reward?: number, bonus?: number }} [opt] 보상이 기본(10 · 20)과 다른 게임
 */
export function renderHomeMissions(el, v, text, opt = {}) {
  if (!el) return;
  el.classList.toggle('hidden', !v);
  if (v) el.innerHTML = missionsHtml({ ...v, gained: 0, newly: [], capped: false }, text, opt);
}

const CSS = `
.sia-homemis{max-width:320px;margin:0 auto 12px;padding:8px 12px 10px;text-align:left}
.sia-missions{text-align:left;font-family:inherit;color:var(--ink)}
.sia-missions .mhead{display:flex;justify-content:space-between;align-items:baseline;gap:8px}
.sia-missions .mhead b{font-weight:normal;font-size:18px;color:var(--ink)}
.sia-missions .mhead small{font-size:var(--fs-small,12px);color:var(--ink-soft)}
.sia-missions ul{list-style:none;margin:6px 0 0;padding:0;display:flex;flex-direction:column;gap:5px}
.sia-missions .mrow{display:grid;grid-template-columns:auto minmax(0,1fr) auto;grid-template-areas:"tier text reward" "bar bar num";column-gap:6px;row-gap:3px;align-items:center;background:var(--white);border:2px solid var(--line-soft);border-radius:12px;padding:5px 8px}
.sia-missions .mrow.done{background:var(--panel-strong);border-color:var(--win)}
.sia-missions .mrow.fresh{animation:siaMisFresh .9s ease-out 2}
@keyframes siaMisFresh{40%{transform:scale(1.04);border-color:var(--accent)}}
.sia-missions .mtier{grid-area:tier;font-size:var(--fs-small,12px);line-height:1;padding:3px 7px;border-radius:var(--radius-pill,999px);color:var(--white);border:1.5px solid var(--ink)}
.sia-missions .mtier.t0{background:var(--win)}
.sia-missions .mtier.t1{background:var(--accent)}
.sia-missions .mtier.t2{background:var(--lose)}
.sia-missions .mtext{grid-area:text;font-size:14px;line-height:1.25;overflow-wrap:anywhere}
.sia-missions .mreward{grid-area:reward;justify-self:end;font-size:13px;color:var(--ink-soft);white-space:nowrap}
.sia-missions .mbar{grid-area:bar;display:block;height:9px;border-radius:var(--radius-pill,999px);background:var(--track);border:1.5px solid var(--ink);overflow:hidden}
.sia-missions .mbar i{display:block;height:100%;background:var(--gauge-gradient);border-radius:var(--radius-pill,999px)}
.sia-missions .mrow.done .mbar i{background:var(--win)}
.sia-missions .mnum{grid-area:num;font-size:var(--fs-small,12px);color:var(--ink-soft);white-space:nowrap;min-width:64px;text-align:right}
.sia-missions .mfoot{font-size:13px;color:var(--ink-soft);text-align:center;margin-top:6px}
.sia-missions .mfoot.all{color:var(--win)}
.sia-missions .mlock{font-size:var(--fs-small,12px);line-height:1.35;color:var(--ink-soft);text-align:center;margin-top:6px;word-break:keep-all}
.sia-missions .mgain{font-size:15px;color:var(--primary-deep);text-align:center;margin-top:6px;animation:siaMisGain .5s cubic-bezier(.2,1.4,.4,1) backwards}
@keyframes siaMisGain{from{transform:scale(.6);opacity:0}}
.sia-missions.compact{margin-top:10px;padding-top:8px;border-top:2px dashed var(--line-soft)}
.sia-missions.compact .mhead b{font-size:16px}
.sia-missions.compact .mtext{font-size:13px}
@media (prefers-reduced-motion:reduce){.sia-missions .mrow.fresh,.sia-missions .mgain{animation:none}}
`;

/** 카드 CSS 를 한 번만 넣는다 (게임 style.css 에 따로 넣지 않아도 되게) */
export function ensureMissionsCss() {
  if (typeof document === 'undefined' || document.getElementById('sia-missions-css')) return;
  const el = document.createElement('style');
  el.id = 'sia-missions-css';
  el.textContent = CSS;
  document.head.appendChild(el);
}
