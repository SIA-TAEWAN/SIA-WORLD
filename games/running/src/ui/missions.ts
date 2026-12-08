import { createMissionStore, missionsHtml, renderHomeMissions } from '../../../../shared/missions-ui.js';
import { createMissionWatch, missionView, rowText, type MissionRow, type MissionView } from '../../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, type MissionStats } from '../../../../supabase/functions/_shared/race/missions.ts';
import { state, toast } from './app';
import { sfx } from './sfx';

/**
 * 🎯 오늘의 미션 (공용 틀 shared/missions-ui.js · supabase/functions/_shared/missions.ts + _shared/race/missions.ts).
 * 첫 화면 카드 · 결과 화면 카드(이번 판으로 깬 미션이 있으면) 또는 한 줄 · 달리는 중 알림.
 * 진행 · 보상은 서버가 정한다: race-finish 가 다시 달려 센 판 통계 → race_finish_verified → _mission_add('race').
 */

export const misText = (m: MissionRow) => rowText(MISSIONS, m);

/** 첫 화면 카드를 다시 그릴 곳 (첫 화면이 열려 있을 때만) */
let homeEl: HTMLElement | null = null;

export const missionStore = createMissionStore({
  fetch: () => {
    if (!state.api) return Promise.reject(new Error('no api'));
    return state.api.missions();
  },
  empty: (day: string) => missionView(MISSIONS, day, {}, [], false, 0, 0, []),
  onUpdate: () => paintHome(),
});

function paintHome() {
  if (homeEl && !homeEl.isConnected) homeEl = null;
  renderHomeMissions(homeEl, missionStore.today(), misText);
}

/** 첫 화면 카드 자리 (그리고 서버 값을 새로 받는다) */
export function mountHomeMissions(el: HTMLElement | null) {
  homeEl = el;
  paintHome();
  void missionStore.refresh();
}

/** 판 하나의 달성 알림 (판을 시작할 때의 오늘 진행 + 이 판 통계) */
export function missionWatch() {
  return createMissionWatch(MISSIONS, missionStore.today(), (m) => {
    toast(`🎯 미션 달성! ${misText(m)}`, 2600);
    sfx('coin', { delay: 200 });
  });
}
export type { MissionStats };

/** 서버 결과(이번 판)를 받으면 보관 값을 바꾸고, 결과 화면 칸을 채운다 */
export function fillResultMissions(el: HTMLElement | null, v: MissionView | null) {
  if (v) missionStore.set(v);
  if (!el) return;
  if (v && v.newly.length) el.innerHTML = missionsHtml(v, misText, { compact: true });
  else if (v) el.innerHTML = `<p class="soft mis-line">🎯 오늘의 미션 ${v.list.filter((m) => m.done).length}/3</p>`;
  else el.textContent = '';
  if (v?.gained) sfx('coin', { delay: 300 });
}
