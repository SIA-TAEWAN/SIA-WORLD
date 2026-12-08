/**
 * 🎯 하루 미션 — 판 통계 · 테스트 모드(?local=1) 진행.
 * 표 · 판 통계 셈은 supabase/functions/_shared/card/missions.ts (card-finish 가 다시 돌리며 같은 셈으로 센다),
 * 서버 진행 · 보상은 card_finish_verified → _mission_add('card').
 * 테스트 모드는 서버 대신 이 기기에 그날 줄을 두고, 업로드할 때와 같은 때(막을 넘김 · 판 끝) 늘어난 만큼 더한다.
 */
import { addRun, kstDay, localDay, missionView, type LocalMissions, type MissionView } from '../../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, type MissionStats } from '../../../../supabase/functions/_shared/card/missions.ts';
import type { Store } from './api';

export interface LocalMissionStore {
  /** 오늘 진행 */
  today(): MissionView;
  /** 확인된 판 통계(늘어난 만큼)를 오늘 줄에 더한다 → 화면 모양 (gained = 이번에 받은 코인) */
  add(run: Partial<MissionStats>): MissionView;
}

export function createLocalMissions(store: Store, key = 'siacard:local:missions', now: () => number = Date.now): LocalMissionStore {
  const load = (): LocalMissions | null => {
    try {
      const v = JSON.parse(store.getItem(key) ?? 'null');
      return v && typeof v === 'object' ? (v as LocalMissions) : null;
    } catch {
      return null;
    }
  };
  const save = (m: LocalMissions) => {
    try {
      store.setItem(key, JSON.stringify(m));
    } catch {
      /* 저장 못 해도 계속 */
    }
  };
  return {
    today() {
      const m = localDay(load(), kstDay(now()));
      return missionView(MISSIONS, m.day, m.stats, m.done, m.bonus, m.coins, 0, []);
    },
    add(run) {
      const m = localDay(load(), kstDay(now()));
      const { view } = addRun(MISSIONS, m, run);
      save(m);
      return view;
    },
  };
}
