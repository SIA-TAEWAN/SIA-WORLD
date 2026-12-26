// 🎯 오늘의 미션 카드 (홈 · 결과 창) + 판 중 달성 알림 · 수박 팡 보너스 미리 보기. 모양은 시아블록 하루 미션과 같다.
// 진행 · 보상은 서버(fruit_finish_verified → _fruit_mission_add)가 정한다. 판 중 알림 · '+10 🪙' 은 기기에서 미리 셈한 것 (보상은 판이 끝나 서버가 받을 때).
import {
  MAX_STATS, MISSION_BONUS, MISSION_REWARD, melonPay, missionText, progressText, runStats, TIER_NAMES,
} from '../rules.ts';
import type { MissionRow, MissionView } from '../net/api.ts';

const fmt = (n: number) => Math.round(n).toLocaleString('ko-KR');
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function row(m: MissionRow, fresh: boolean): string {
  const have = Math.min(m.have, m.need);
  const pct = m.done ? 100 : Math.floor((have / m.need) * 100);
  return `<li class="mrow${m.done ? ' done' : ''}${fresh ? ' fresh' : ''}">
    <span class="mtier t${m.tier}">${TIER_NAMES[m.tier]}</span>
    <span class="mtext">${esc(missionText(m))}</span>
    <span class="mreward">${m.done ? '✅' : '🪙' + MISSION_REWARD}</span>
    <span class="mbar" role="progressbar" aria-valuemin="0" aria-valuemax="${m.need}" aria-valuenow="${have}"><i style="width:${pct}%"></i></span>
    <span class="mnum">${esc(progressText(m, m.have))}</span>
  </li>`;
}

/** 수박 팡 보너스 줄: 오늘 받은 수 / 하루 한도 */
function melonLine(v: MissionView): string {
  const full = v.melons >= v.melonMax;
  return `<div class="mmelon${full ? ' all' : ''}">🍉 수박 팡 보너스 🪙+${v.melonCoin} <small>오늘 ${Math.min(v.melons, v.melonMax)}/${v.melonMax}${full ? ' · 내일 또!' : ''}</small></div>`;
}

/** 새 계정 보상 잠금 안내 (서버가 locked: true 를 줄 때 — SQL _fruit_mission_add · fruit_missions). shared/missions-ui.js 의 MISSION_LOCK_TEXT 와 같은 말 + 수박 팡 */
export const MISSION_LOCK_TEXT = '🔒 새 계정 보상 잠금 중에는 이 게임의 미션 · 수박 팡 코인을 받지 못해요. 가입 3일이 지나고 10판을 끝내면 풀려요 (이 게임의 판은 세지 않아요)';

/** 미션 카드 HTML. compact = 결과 창 (제목 줄 작게) */
export function missionsHtml(v: MissionView, compact = false): string {
  const done = v.list.filter(m => m.done).length;
  const foot = v.bonus
    ? '✅ 오늘 미션 완료! 내일 새 미션이 나와요'
    : `3개 다 깨면 보너스 🪙+${MISSION_BONUS} (${done}/3)`;
  // 모든 게임을 합친 하루 상한(150, SQL _mission_day_cap)에 걸리면 알린다
  const gained = (v.gained > 0 ? `<div class="mgain">🎯 미션 보상 해피코인 +${fmt(v.gained)}</div>` : '')
    + (v.capped ? `<div class="mgain">오늘 받을 수 있는 미션 코인(🪙150)을 다 받았어요</div>` : '');
  return `<div class="missions${compact ? ' compact' : ''}">
    <div class="mhead"><b>🎯 오늘의 미션</b><small>하나에 🪙${MISSION_REWARD}</small></div>
    <ul>${v.list.map(m => row(m, v.newly.includes(m.id))).join('')}</ul>
    ${gained}<div class="mfoot${v.bonus ? ' all' : ''}">${foot}</div>
    ${melonLine(v)}${v.locked ? `
    <div class="mlock">${MISSION_LOCK_TEXT}</div>` : ''}
  </div>`;
}

/** 결과 창의 수박 보너스 줄 (이 판으로 받은 것) */
export function melonGainHtml(v: MissionView | null): string {
  if (!v || v.melonGained <= 0) return '';
  return `<div class="melongain">🍉 수박 보너스 +${v.melonCoin} ×${v.melonGained} <small>(해피코인 +${fmt(v.melonCoin * v.melonGained)})</small></div>`;
}

export interface RunSoFar { score: number; merges: number; maxChain: number; topFruit: number; pops: readonly number[] }

/**
 * 판 중 알림: 판을 시작할 때의 오늘 진행(base) + 이 판의 결과로 목표에 닿은 미션을 한 번씩 알린다.
 * 'runs'(판 끝내기)는 판이 끝나야 늘어서 결과 창에서만 보인다.
 * melonPaid(): 이 판의 수박 팡이 보너스를 받을 수 있나 (오늘 한도 안 — 미리 셈).
 */
export function createMissionWatch(base: MissionView | null, onDone: (m: MissionRow) => void) {
  const told = new Set(base?.list.filter(m => m.done).map(m => m.id) ?? []);
  return {
    /** 앞 판의 서버 결과가 늦게 왔을 때: 그 진행을 기준으로 (같은 날일 때만) */
    rebase(v: MissionView) {
      if (!base || v.day !== base.day) return;
      base = v;
      for (const m of v.list) if (m.done) told.add(m.id);
    },
    update(r: RunSoFar) {
      if (!base) return;
      const now = runStats({ ...r, melons: r.pops.length }, false);
      for (const m of base.list) {
        if (told.has(m.id)) continue;
        const run = now[m.stat];
        const have = MAX_STATS.includes(m.stat) ? Math.max(m.have, run) : m.have + run;
        if (have >= m.need) { told.add(m.id); onDone(m); }
      }
    },
    /** 이 판에서 n 번째(1부터) 수박 팡이 오늘 보너스 한도 안인가 */
    melonPaid(n: number): boolean {
      if (!base) return false;
      return melonPay(base.melons, n) >= n;
    },
  };
}
