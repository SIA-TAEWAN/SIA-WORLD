/**
 * 자동 전투: 전투 화면 없이 병력 수 · 지형으로 결과만 정한다 (씨앗 난수, 정수 계산).
 * 힘 = 보병 10 · 기병 14 · 포병 18, 지키는 쪽은 지형 보너스(숲 115% · 산 125% · 강 120%, 요새 · 수도면 다시 130%), 양쪽 힘에 80~120% 운.
 * 진 쪽은 30~60% 가 살아서 물러나고, 이긴 쪽은 (진 쪽 힘 ÷ 이긴 쪽 힘 × 70%) 만큼 잃는다 (최대 90%, 적어도 한 명은 남는다).
 * 결과 모양은 실시간 전투(battle.ts BattleResult)와 같다.
 */
import { type Force, type Terrain, total } from './config.ts';
import type { BattleResult } from './battle.ts';
import { Rng } from './rng.ts';

export const AUTO = {
  power: { inf: 10, cav: 14, art: 18 },
  defBonus: { field: 100, forest: 115, mountain: 125, river: 120 } as Record<Terrain, number>,
  /** 요새 · 수도에서 지키면 더 (%) */
  fortBonus: 130,
  luck: [80, 120] as const,
  keepLoser: [30, 60] as const,
  winLossPct: 70,
  winLossMax: 90,
};

export const forcePower = (f: Force): number => f.inf * AUTO.power.inf + f.cav * AUTO.power.cav + f.art * AUTO.power.art;

/** forces[team], defender = 지키는 팀 */
export function autoBattle(seed: number, terrain: Terrain, forces: [Force, Force], defender: 0 | 1, fort = false): BattleResult {
  const rng = new Rng(seed);
  const p = [0, 1].map((t) => {
    let v = forcePower(forces[t]) * rng.int(AUTO.luck[0], AUTO.luck[1]);
    if (t === defender) v = Math.trunc((v * AUTO.defBonus[terrain]) / 100);
    if (t === defender && fort) v = Math.trunc((v * AUTO.fortBonus) / 100);
    return v;
  });
  const winner: 0 | 1 = total(forces[0]) === 0 ? 1 : total(forces[1]) === 0 ? 0 : p[0] > p[1] ? 0 : p[1] > p[0] ? 1 : defender;
  const loser = (1 - winner) as 0 | 1;
  const keep = rng.int(AUTO.keepLoser[0], AUTO.keepLoser[1]);
  const lossPct = p[winner] > 0 ? Math.min(AUTO.winLossMax, Math.trunc((p[loser] * AUTO.winLossPct) / p[winner])) : 0;
  const ls = forces[loser];
  const ws = forces[winner];
  const lose = (n: number) => n - Math.trunc((n * lossPct + 50) / 100);
  const wf: Force = { inf: lose(ws.inf), cav: lose(ws.cav), art: lose(ws.art) };
  if (total(wf) === 0) {
    if (ws.inf > 0) wf.inf = 1;
    else if (ws.cav > 0) wf.cav = 1;
    else wf.art = 1;
  }
  const lf: Force = { inf: Math.trunc((ls.inf * keep) / 100), cav: Math.trunc((ls.cav * keep) / 100), art: Math.trunc((ls.art * keep) / 100) };
  const survivors: [Force, Force] = winner === 0 ? [wf, lf] : [lf, wf];
  return { winner, why: total(lf) > 0 ? 'retreat' : 'wipe', survivors, ticks: 0 };
}
