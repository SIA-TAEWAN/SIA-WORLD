import { createMissionStore, missionsHtml, renderHomeMissions } from '../../../../shared/missions-ui.js';
import { createMissionWatch, missionView, rowText, type MissionRow, type MissionView } from '../../../../supabase/functions/_shared/missions.ts';
import { MISSIONS } from '../../../../supabase/functions/_shared/finger/missions.ts';

/**
 * 🎯 오늘의 미션 (공용 틀 shared/missions-ui.js · supabase/functions/_shared/missions.ts + _shared/finger/missions.ts).
 * 메인 화면 카드 · 결과 창 카드(이번 판으로 깬 미션이 있으면) 또는 한 줄 · 판 중 알림.
 * 진행 · 보상은 서버가 정한다: finger-finish 가 다시 돌리며 센 판 통계 → finger_finish_verified → _mission_add('finger').
 */

export const misText = (m: MissionRow) => rowText(MISSIONS, m);

/** 메인 화면 카드 자리 (메인 화면이 열려 있을 때만) */
let homeEl: HTMLElement | null = null;
let fetcher: (() => Promise<MissionView>) | null = null;

export const missionStore = createMissionStore({
  fetch: () => (fetcher ? fetcher() : Promise.reject(new Error('no api'))),
  empty: (day: string) => missionView(MISSIONS, day, {}, [], false, 0, 0, []),
  onUpdate: () => paintHome(),
});

/** 서버(또는 테스트 모드)에서 오늘 미션을 받는 함수 */
export function setMissionFetcher(f: () => Promise<MissionView>) {
  fetcher = f;
  void missionStore.refresh();
}

function paintHome() {
  if (homeEl && !homeEl.isConnected) homeEl = null;
  renderHomeMissions(homeEl, missionStore.today(), misText);
}

/** 메인 화면 카드 자리 */
export function mountHomeMissions(el: HTMLElement | null) {
  homeEl = el;
  paintHome();
}

/** 판 하나의 달성 알림 (판을 시작할 때의 오늘 진행 + 이 판 통계) */
export function missionWatch(onDone: (text: string) => void) {
  return createMissionWatch(MISSIONS, missionStore.today(), (m) => onDone(misText(m)));
}

/** 서버 값을 보관한다 (결과 창 없이 메인으로 갈 때) */
export function keepMissions(v: MissionView | null | undefined) {
  if (v) missionStore.set(v);
}

/** 결과 창 칸: 이번 판으로 깬 미션이 있으면 카드, 아니면 한 줄 (서버 값을 보관해 다음 화면에도) */
export function resultMissionsHtml(v: MissionView | null | undefined): string {
  if (!v) return '';
  missionStore.set(v);
  if (v.newly.length) return `<div class="mis-box">${missionsHtml(v, misText, { compact: true })}</div>`;
  return `<p class="soft center mis-line">🎯 오늘의 미션 ${v.list.filter((m) => m.done).length}/3</p>`;
}
