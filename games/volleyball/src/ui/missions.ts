// 🎯 오늘의 미션 (20261208070754_volleyball_missions.sql): 로비 카드 · 결과 카드 · 경기 중 알림.
// 표 · 셈은 supabase/functions/_shared/volleyball/missions.ts, 카드 모양은 shared/missions-ui.js (빌드할 때 가져온다).
// 서버는 기록된 경기만 센다 (AI 대전: volleyball-finish 가 다시 돌린 점수 · 온라인: _volleyball_finish). 결과 화면은 기록이 끝난 뒤
// mission_today('volleyball') 를 다시 읽어 경기 전 값과 비교한다 (온라인 결과 함수는 미션을 돌려주지 않는다).
// 테스트 모드(?local=1)는 서버가 없으니 이 기기에 같은 셈으로 (addRun).
import {
  addRun, createMissionWatch, kstDay, localDay, missionView, normalizeMissions, rowText,
  type LocalMissions, type MissionRow, type MissionView,
} from '../../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, diffMissions, matchStats } from '../../../../supabase/functions/_shared/volleyball/missions.ts';
import { createMissionStore, missionsHtml, renderHomeMissions } from '../../../../shared/missions-ui.js';
import { LOCAL_MODE } from '../net/api';
import { worldSupabase } from '../net/world';
import { toast } from './app';
import { sfx } from './sfx';

export const misText = (m: MissionRow) => rowText(MISSIONS, m);

const LOCAL_KEY = 'siavolley:missions';
function readLocal(): LocalMissions {
  let saved: LocalMissions | null = null;
  try {
    saved = JSON.parse(localStorage.getItem(LOCAL_KEY) ?? 'null') as LocalMissions | null;
  } catch {
    /* 빈 줄 */
  }
  return localDay(saved, kstDay(Date.now()));
}

/** 오늘 미션 + 내 진행 (서버 mission_today, 테스트 모드는 이 기기) */
async function fetchMissions(): Promise<MissionView> {
  if (LOCAL_MODE) {
    const m = readLocal();
    return missionView(MISSIONS, m.day, m.stats, m.done, m.bonus, m.coins, 0, []);
  }
  const sb = await worldSupabase();
  const { data, error } = await sb.rpc('mission_today', { p_game: 'volleyball' });
  const v = error ? null : normalizeMissions(MISSIONS, data);
  if (!v) throw new Error(error?.message ?? 'bad missions');
  return v;
}

let homeEl: HTMLElement | null = null;
const paintHome = () => {
  if (homeEl?.isConnected) renderHomeMissions(homeEl, mis.today(), misText);
};

export const mis = createMissionStore({
  fetch: fetchMissions,
  empty: (day) => missionView(MISSIONS, day, {}, [], false, 0, 0, []),
  onUpdate: paintHome,
});

/** 서버 값을 다시 받아 온다 (못 받으면 그대로) */
export function loadMissions() {
  void mis.refresh();
}

/** 로비의 카드 자리 */
export function mountHomeMissions(el: HTMLElement | null) {
  homeEl = el;
  paintHome();
  loadMissions();
}

/**
 * 경기가 기록된 뒤의 미션 카드 값. recorded: 서버가 이 경기를 기록했나 (아니면 오늘 진행 그대로).
 * 테스트 모드는 끝까지 한 경기를 이 기기에 더한다 (my · opp · won = 내 점수 · 상대 점수 · 이겼나)
 */
export async function missionsAfterMatch(base: MissionView | null, recorded: boolean, my: number, opp: number, won: boolean): Promise<MissionView | null> {
  if (LOCAL_MODE) {
    if (!recorded) return mis.today();
    const m = readLocal();
    const { view } = addRun(MISSIONS, m, matchStats(my, opp, won));
    try {
      localStorage.setItem(LOCAL_KEY, JSON.stringify(m));
    } catch {
      /* 무시 */
    }
    mis.set(view);
    return view;
  }
  if (!recorded) return mis.today();
  try {
    const now = await fetchMissions();
    mis.set(now);
    return diffMissions(base, now);
  } catch {
    return null;
  }
}

/** 결과 카드 자리에 그린다 (받은 코인이 있으면 소리) */
export function paintResultMissions(el: HTMLElement | null, v: MissionView | null) {
  if (!el || !el.isConnected || !v) return;
  el.innerHTML = missionsHtml(v, misText, { compact: true });
  if (v.gained > 0) sfx('coin', { delay: 300 });
}

/**
 * 경기 중 알림: 경기 전의 오늘 진행 + 이 경기의 내 점수로 '점수 내기' 미션에 닿으면 한 번 알린다.
 * 판 수 · 승리 · 완승은 경기가 기록돼야 정해지므로 결과 카드에서만 보인다
 */
export function missionWatch(base: MissionView | null) {
  const w = createMissionWatch(MISSIONS, base, (m) => {
    toast(`🎯 미션 달성! ${misText(m)}`, 2600);
    sfx('coin', { delay: 200 });
  });
  return (myPoints: number) => w.update({ points: myPoints });
}
