/**
 * 요괴 습격 난이도 훑기: npx vite-node scripts/siege-sweep.ts
 * 마을 레벨마다 그때쯤의 마을(회관 · 주민 · 친밀도 · 망루 …)을 만들어 알아서 세우기(autoPosts)로 단계마다 20번씩 싸워, 절반 넘게 이기는 가장 높은 단계를 적는다.
 *   맨손 = 망루 · 장승 · 덫 · 돌담 없이 · 갖춤 = 그 레벨에 지을 수 있는 만큼
 */
import { HALL_AT, HALL_NEED, LAND_NEED } from '../src/data/balance';
import { type BuildingType } from '../src/data/buildings';
import { AFF_NEED, RESIDENTS } from '../src/data/residents';
import { autoPosts, runSiege, siegeSetup, siegeSides } from '../src/game/fun';
import { landRect, maxCount, newVillage, placeError, type VillageState } from '../src/game/rules';

export function villageAt(level: number, full: boolean): VillageState {
  const s = newVillage(0);
  s.profile.level = level;
  s.profile.landStage = Math.min(3, LAND_NEED.filter((l) => l <= level).length);
  const hall = 1 + HALL_NEED.filter((l) => l <= level).length;
  s.buildings[0].level = Math.max(1, Math.min(10, hall));
  let n = 0;
  const put = (type: BuildingType, x: number, y: number, lv = 1) => {
    if (placeError(s, type, x, y) !== null) return false;
    s.buildings.push({ id: `b${n++}`, type, level: lv, x, y, state: 'done', finishAt: null, startAt: null, collectedAt: 0, jobN: 0, banked: 0, accFrom: 0 });
    return true;
  };
  const { x0, size } = landRect(s.profile.landStage);
  if (full) {
    // 망루 · 장승 · 덫은 요괴가 오는 쪽 회관 앞 2 ~ 3칸에
    const near = (type: BuildingType, count: number, lv: number, d0: number) => {
      const sides = siegeSides(Math.min(30, level));
      let left = count;
      for (let k = 0; k < 60 && left > 0; k++) {
        const side = sides[k % sides.length];
        const i = Math.floor(k / sides.length);
        const w = (i % 5) - 2;
        const d = d0 + Math.floor(i / 5);
        const [x, y] = side === 0 ? [HALL_AT.x + w, HALL_AT.y - d] : side === 2 ? [HALL_AT.x + w, HALL_AT.y + 1 + d] : side === 1 ? [HALL_AT.x + 1 + d, HALL_AT.y + w] : [HALL_AT.x - d, HALL_AT.y + w];
        if (put(type, x, y, lv)) left--;
      }
    };
    near('watchtower', maxCount('watchtower', level), Math.max(1, Math.round(hall * 0.8)), 2);
    near('jangseung', Math.min(2, maxCount('jangseung', level)), 1, 3);
    near('snare', Math.min(3, maxCount('snare', level)), 1, 3);
  }
  // 나머지 건물: 성기게 흩어 놓는다
  for (let y = x0; y < x0 + size; y++) for (let x = x0; x < x0 + size; x++) if ((x * 7 + y * 3) % 5 === 0) put('paddy', x, y);
  const aff = Math.min(5, 1 + Math.floor(level / 6));
  s.residents = RESIDENTS.filter((r) => r.level <= level && !r.buy).map((r) => ({ id: r.id, affinity: AFF_NEED[aff - 1], building: null, gifted: false }));
  return s;
}
export function bestStage(s: VillageState, seeds = 20): number {
  let best = 0;
  for (let stage = 1; stage <= 30; stage++) {
    let win = 0;
    for (let i = 0; i < seeds; i++) if (runSiege(siegeSetup(s, stage, autoPosts(s, stage), i * 7919 + 1)).win) win++;
    if (win * 2 > seeds) best = stage;
    else break;
  }
  return best;
}
if (!process.env.VITEST) {
  for (const level of [5, 7, 9, 11, 13, 15, 18, 21, 24, 27, 30]) {
    const a = villageAt(level, false);
    const b = villageAt(level, true);
    const r = runSiege(siegeSetup(b, Math.max(1, bestStage(b)), autoPosts(b, Math.max(1, bestStage(b))), 1));
    console.log(`레벨 ${String(level).padStart(2)}  맨손 ${String(bestStage(a)).padStart(2)}단계  갖춤 ${String(bestStage(b)).padStart(2)}단계  (주민 ${autoPosts(b, 1).length}명, 망루 ${maxCount('watchtower', level)}, 그 단계: 회관 ${r.hall}/${r.hallMax}, 싸움 ${(r.ticks / 10).toFixed(0)}초, 쓰러짐 ${r.down})`);
  }
}
