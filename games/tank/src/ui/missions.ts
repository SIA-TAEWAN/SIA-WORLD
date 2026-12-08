/**
 * 🎯 하루 미션 (시아탱크): 대기실 · AI 설정의 [🎯 미션 n/3] 버튼 → 창, 결과 화면의 작은 카드.
 * 표 · 셈은 supabase/functions/_shared/tank/missions.ts (+ _shared/missions.ts 틀), 보상은 서버 _mission_add('tank')
 * (20261208070324_tank_missions.sql: AI 1:1 보통 · 어려움 판 · 온라인 판 중 서버가 다시 돌려 확인한 판만).
 * ?local=1 은 서버 대신 이 기기에 진행을 남긴다 (addRun, 같은 판 종류만: 반영되는 AI 판 · 온라인 판).
 */
import { addRun, kstDay, localDay, missionView, normalizeMissions, rowText, type LocalMissions, type MissionRow, type MissionView } from '../../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, type MissionStats } from '../../../../supabase/functions/_shared/tank/missions.ts';
import { createMissionStore, missionsHtml } from '../../../../shared/missions-ui.js';
import type { MatchSummary } from '../scenes/GameScene';
import { LOCAL_MODE } from '../net';
import { worldSupabase } from '../net/world';
import { sfx } from './sfx';

const LOCAL_KEY = 'siatank:missions';

const text = (m: Pick<MissionRow, 'stat' | 'need'>) => rowText(MISSIONS, m);

function readLocal(): LocalMissions {
  let saved: LocalMissions | null = null;
  try {
    saved = JSON.parse(localStorage.getItem(LOCAL_KEY) ?? 'null') as LocalMissions | null;
  } catch {
    saved = null;
  }
  return localDay(saved, kstDay(Date.now()));
}

async function fetchToday(): Promise<MissionView> {
  if (LOCAL_MODE) {
    const m = readLocal();
    return missionView(MISSIONS, m.day, m.stats, m.done, m.bonus, m.coins, 0, []);
  }
  const sb = await worldSupabase();
  const { data, error } = await sb.rpc('mission_today', { p_game: 'tank' });
  if (error) throw new Error(error.message);
  const v = normalizeMissions(MISSIONS, data);
  if (!v) throw new Error('bad missions');
  return v;
}

/** 미션 버튼 글자를 다시 그릴 곳 */
const listeners = new Set<() => void>();
const store = createMissionStore({
  fetch: fetchToday,
  empty: (day: string) => missionView(MISSIONS, day, {}, [], false, 0, 0, []),
  onUpdate: () => listeners.forEach((f) => f()),
});
let loading: Promise<void> | null = null;

/** 처음 한 번 받아 온다 (서버에 아직 'tank' 표가 없으면 버튼이 숨은 채로 남는다) */
function load() {
  loading ??= store.refresh().then(() => {
    if (!store.view) loading = null;
  });
  return loading;
}

const doneCount = (v: MissionView) => v.list.filter((m) => m.done).length;

/**
 * [🎯 미션 n/3] 버튼을 붙인다 (오늘 미션을 받지 못했으면 숨김). 누르면 오늘 미션 창.
 * after: parent 안 끝이 아니라 parent 바로 뒤에. 화면이 바뀌어 버튼이 사라지면 저절로 떨어진다.
 */
export function mountMissionButton(parent: Element | null, after = false) {
  if (!parent) return;
  const btn = document.createElement('button');
  btn.className = 'btn small-btn mission-btn hidden';
  btn.type = 'button';
  const draw = () => {
    if (!btn.isConnected) return void listeners.delete(draw);
    const v = store.today();
    btn.classList.toggle('hidden', !v);
    if (v) {
      const n = doneCount(v);
      btn.textContent = `🎯 미션 ${n}/3`;
      btn.classList.toggle('all', v.bonus);
    }
  };
  btn.addEventListener('click', () => {
    sfx.click();
    showMissionsModal();
  });
  if (after) parent.after(btn);
  else parent.append(btn);
  listeners.add(draw);
  draw();
  void load().then(draw);
}

/** 오늘 미션 창 */
export function showMissionsModal() {
  const v = store.today();
  if (!v) return;
  const wrap = document.createElement('div');
  wrap.className = 'rank-modal mission-modal';
  wrap.innerHTML = `<div class="rank-box mission-box">
    <div class="rank-head"><h3>🎯 오늘의 미션</h3><button class="btn small-btn" data-close>닫기</button></div>
    <div class="mission-scroll">${missionsHtml({ ...v, gained: 0, newly: [] }, text)}</div>
    <p class="rank-note">AI 1:1(보통 · 어려움) · 온라인 대전에서 서버가 확인한 판만 세요</p>
  </div>`;
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap || (e.target as HTMLElement).closest('[data-close]')) wrap.remove();
  });
  document.body.append(wrap);
}

/** 판 요약 → 내 자리의 판 통계 (서버 missionStats 와 같은 셈, 테스트 모드용) */
export function summaryStats(s: MatchSummary): MissionStats | null {
  const me = s.players.find((p) => p.mine && !p.ai);
  if (!me) return null;
  const won = s.winner === me.team;
  const dmg = Math.max(0, Math.floor(me.damage || 0));
  const healthy = won && me.alive && (me.hp ?? 0) * 2 > (me.maxHp ?? Infinity) ? 1 : 0;
  return { runs: 1, wins: won ? 1 : 0, damage: dmg, best: dmg, healthy };
}

/**
 * 결과 화면의 미션 카드를 el 에 채운다.
 * server: 서버 답의 missions (안 센 판 · 아직이면 undefined). local: 테스트 모드에서 센 판이면 그 판 요약
 */
export function fillResultMissions(el: HTMLElement | null, server: unknown, local: MatchSummary | null = null) {
  if (!el) return;
  let v: MissionView | null = null;
  if (LOCAL_MODE && local && local.winner !== -1) {
    const st = summaryStats(local);
    if (st) {
      const m = readLocal();
      v = addRun(MISSIONS, m, st).view;
      localStorage.setItem(LOCAL_KEY, JSON.stringify(m));
    }
  } else if (server) {
    v = normalizeMissions(MISSIONS, server);
  }
  if (!v) return;
  store.set(v);
  listeners.forEach((f) => f());
  if (v.gained > 0) sfx.heal();
  el.innerHTML = missionsHtml(v, text, { compact: true });
  el.classList.remove('hidden');
}
