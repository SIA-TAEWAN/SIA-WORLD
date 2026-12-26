// 🎯 오늘의 미션 카드 (홈 · 결과 창) + 판 중 달성 알림.
// 진행 · 보상은 서버(block_finish_verified → _block_mission_add)가 정한다. 판 중 알림은 기기에서 미리 셈한 것 (보상은 판이 끝나 서버가 받을 때).
import {
  addPlace, emptyStats, MAX_STATS, MISSION_BONUS, MISSION_REWARD, missionText, TIER_NAMES, withState,
  type BlockState, type MissionStats, type PlaceEvent,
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
    <span class="mnum">${fmt(have)} / ${fmt(m.need)}</span>
  </li>`;
}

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
  </div>`;
}

/**
 * 판 중 알림: 판을 시작할 때의 오늘 진행(base) + 이 판의 통계로 목표에 닿은 미션을 한 번씩 알린다.
 * 'runs'(판 끝내기)는 판이 끝나야 늘어서 결과 창에서만 보인다.
 */
export function createMissionWatch(base: MissionView | null, onDone: (m: MissionRow) => void) {
  const stats: MissionStats = emptyStats();
  const told = new Set(base?.list.filter(m => m.done).map(m => m.id) ?? []);
  return {
    /** 앞 판의 서버 결과가 늦게 왔을 때: 그 진행을 기준으로 (같은 날일 때만) */
    rebase(v: MissionView) {
      if (!base || v.day !== base.day) return;
      base = v;
      for (const m of v.list) if (m.done) told.add(m.id);
    },
    place(ev: PlaceEvent, st: BlockState) {
      if (!base) return;
      addPlace(stats, ev);
      const now = withState(stats, { ...st, over: false });
      for (const m of base.list) {
        if (told.has(m.id)) continue;
        const run = now[m.stat];
        const have = MAX_STATS.includes(m.stat) ? Math.max(m.have, run) : m.have + run;
        if (have >= m.need) { told.add(m.id); onDone(m); }
      }
    },
  };
}
