/**
 * 연습: 이미 깬 맵을 중간 지점이나 보스 방 앞에서 다시 해 보기 — 기록되지 않는다.
 * 여기는 '무엇을 고를 수 있는가'만 정한다 (순수 함수). 판은 app.ts 의 beginDrill 이 돌린다:
 * api.start 를 부르지 않으니 판 번호(run)가 없고, 끝 보고(makeReport → api.finish / api.giveUp)에 넣을 것이 없다.
 */
import { BOSSES, MAPS, buildWorld } from '../rules.ts';
import type { YokaiInfo } from '../net/api.ts';

export const DRILL_LABEL = '연습 — 기록되지 않아요';

/**
 * 연습할 수 있는 맵 = 서버가 '깼다'고 알려 준 맵뿐 (yokai_state 의 cleared · 끝난 판의 서버 답).
 * 열려 있기만 한 맵(다음 맵 · 관리자에게 열린 모든 맵)은 넣지 않는다 — 연습으로 아직 안 깬 맵을 미리 볼 수 없게.
 */
export function drillMaps(info: Pick<YokaiInfo, 'cleared'>): number[] {
  const ok = new Set<number>();
  for (const n of info.cleared) if (Number.isInteger(n) && n >= 1 && n <= MAPS.length) ok.add(n);
  return [...ok].sort((a, b) => a - b);
}
export const canDrill = (info: Pick<YokaiInfo, 'cleared'>, map: number): boolean => drillMaps(info).includes(map);

export interface DrillSpot {
  /** createRun 의 cp (1 = 첫 중간 지점) */
  cp: number;
  /** 보스 방 바로 앞 (마지막 중간 지점) */
  boss: boolean;
  name: string;
  /** 한 줄 설명 */
  note: string;
}

/** 그 맵에서 고를 수 있는 시작 자리: 맵의 중간 지점(K)들. 마지막 것이 보스 방 앞이다 (없는 맵 번호는 빈 목록) */
export function drillSpots(map: number): DrillSpot[] {
  const def = MAPS[map - 1];
  if (!Number.isInteger(map) || !def) return [];
  const n = buildWorld(def).cps.length;
  const bosses = def.bosses.map(id => BOSSES[id]?.name ?? id).join(' → ');
  return Array.from({ length: n }, (_, i): DrillSpot => (i === n - 1
    ? { cp: i + 1, boss: true, name: '👹 보스 방 앞', note: bosses }
    : { cp: i + 1, boss: false, name: n === 2 ? '🚩 가운데 중간 지점' : `🚩 중간 지점 ${i + 1}`, note: '맵 뒤쪽 길부터 보스까지' }));
}
