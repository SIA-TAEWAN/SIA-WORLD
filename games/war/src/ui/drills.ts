/**
 * 연습 (처음 화면 [🥋 연습]): 전투 · 액션 장면만 따로 해 보는 판. 기록되지 않는다.
 * 여기는 목록과 장면 설정만 만든다 (순수 함수). 화면은 app.ts 의 startDrill — 서버 판(run)을 열지 않고 api 를 한 번도 부르지 않는다.
 * 지도 판(개발용 &try=map)은 Solo 판을 만들어 저장 · 끝 기록으로 이어지므로 연습 목록에 넣지 않는다.
 */
import { MAP, mixSeed, type ActionConfig, type ActionKind, type BattleConfig } from '../rules.ts';

export type DrillId = 'battle' | ActionKind;

export interface Drill {
  id: DrillId;
  icon: string;
  name: string;
  /** 무엇을 익히는지 한 줄 */
  teach: string;
}

export const DRILL_LABEL = '연습 — 기록되지 않아요';

export const DRILLS: readonly Drill[] = [
  { id: 'battle', icon: '⚔️', name: '전투', teach: '보병 · 기병 · 포병을 골라 움직이고 쏘는 법을 익혀요' },
  { id: 'fort', icon: '🏰', name: '요새 공격', teach: '통은 점프, 총알은 엎드리기, 개는 주먹 — 깃발까지 달려요' },
  { id: 'train', icon: '🚂', name: '열차 습격', teach: '달리는 열차 사다리에 맞춰 뛰어올라 기관차까지 가요' },
  { id: 'fortdef', icon: '🛡️', name: '요새 지키기', teach: '사다리로 올라오는 적을 주먹과 통으로 막아요' },
  { id: 'traindef', icon: '🛡️', name: '열차 지키기', teach: '지붕으로 올라오는 적을 떨어뜨려 기관차를 지켜요' },
];

export const drillOf = (id: string): Drill | null => DRILLS.find(d => d.id === id) ?? null;

/** 할 때마다 다른 씨앗 (연습은 다시 돌려 확인하지 않으니 기기 시계를 써도 된다) */
export const drillSeed = (now: number, n: number): number => mixSeed(Math.abs(Math.trunc(now)) % 2147483647, n) % 2147483647;

export type DrillScene = { k: 'battle'; cfg: BattleConfig } | { k: 'action'; cfg: ActionConfig };

/** 연습 장면 설정: 전투 = 들판에서 같은 병력끼리, 액션 = 보통 난이도 (수도 아님) */
export function drillScene(id: DrillId, seed: number): DrillScene {
  if (id === 'battle') return { k: 'battle', cfg: { seed, terrain: 'field', forces: [{ ...MAP.baseForce }, { ...MAP.baseForce }], defender: 1 } };
  return { k: 'action', cfg: { kind: id, seed, difficulty: 'normal' } };
}
