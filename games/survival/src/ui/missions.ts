// 🎯 오늘의 미션 (20261208070813_survival_missions.sql): 메인 카드 · 결과 카드 · 판 중 알림.
// 표 · 셈은 supabase/functions/_shared/survival/missions.ts, 카드 모양은 shared/missions-ui.js (빌드할 때 가져온다).
// 서버는 survival_finish 가 받아들인 판(상한 안 · 처치 수 하한 이상 · 20초 이상)만 센다. 테스트 모드(?local=1)는 이 기기에 같은 셈으로.
import { createMissionWatch, missionView, rowText, type MissionRow, type MissionView } from '../../../../supabase/functions/_shared/missions.ts';
import { MISSIONS } from '../../../../supabase/functions/_shared/survival/missions.ts';
import { createMissionStore, missionsHtml, renderHomeMissions } from '../../../../shared/missions-ui.js';
import { LIMITS } from '../game/progress';
import { state, toast } from './app';
import { sfx } from './sfx';

export const misText = (m: MissionRow) => rowText(MISSIONS, m);
/** 이 게임의 미션 보상 (서버가 판을 다시 돌리지 않아 절반: 5 · 10, SQL _mission_pay) */
const MIS_PAY = { reward: MISSIONS.reward, bonus: MISSIONS.bonus };

/** 지금 떠 있는 메인 카드 (없으면 null) */
let homeEl: HTMLElement | null = null;
const paintHome = () => {
  if (homeEl?.isConnected) renderHomeMissions(homeEl, mis.today(), misText, MIS_PAY);
};

export const mis = createMissionStore({
  fetch: () => (state.api ? state.api.missions() : Promise.reject(new Error('no api'))),
  empty: (day) => missionView(MISSIONS, day, {}, [], false, 0, 0, []),
  onUpdate: paintHome,
});

/** 처음 한 번 (그리고 메인에 들어올 때마다) 서버 값을 받아 온다. 못 받으면 카드를 숨긴 채로 */
export function loadMissions() {
  void mis.refresh();
}

/** 메인 화면의 카드 자리 */
export function mountHomeMissions(el: HTMLElement | null) {
  homeEl = el;
  paintHome();
}

/** 결과 카드 HTML: 이번 판을 센 서버 값, 없으면(안 센 판) 오늘 진행 그대로 */
export function resultMissionsHtml(v: MissionView | null | undefined): string {
  if (v) {
    mis.set(v);
    if (v.gained > 0) sfx('coin', { delay: 300 });
  }
  const show = v ?? (mis.today() ? { ...mis.today()!, gained: 0, newly: [] } : null);
  return show ? missionsHtml(show, misText, { compact: true, ...MIS_PAY }) : '';
}

/**
 * 판 중 알림: 시작 때의 오늘 진행 + 이 판의 지금까지 통계로 목표에 닿은 미션을 한 번씩 알린다.
 * 'runs' · 'clears' 는 판이 끝나야 늘어나므로 결과 카드에서만 보인다. 20초(count_min_time) 전에는 알리지 않는다 (서버가 세지 않는 판)
 */
export function missionWatch() {
  const w = createMissionWatch(MISSIONS, mis.today(), (m) => {
    toast(`🎯 미션 달성! ${misText(m)}`, 2600);
    sfx('coin', { delay: 200 });
  });
  return (s: { time: number; kills: number; bossKills: number; cakes: number }) => {
    const t = Math.floor(s.time);
    if (t < LIMITS.count_min_time) return;
    w.update({ kills: s.kills, bosses: s.bossKills, cakes: s.cakes, time: t, long: t });
  };
}
