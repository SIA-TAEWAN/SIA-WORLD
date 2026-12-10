import type { PilotOptions } from '../game/autopilot';
import { HERO_IDS, HEROES, type HeroId } from '../sim';

/**
 * 밸런스 곡선 (PRD "밸런스 목표"): 1~5지역은 강화 없이(레벨 1~초반) 깨지고, 6지역부터는 레벨을 올려야 깨진다.
 * 지역별 '예상 레벨' = 그 지역에 처음 들어갈 때 4단계 보상·가격표로 모을 수 있는 엽전으로 파티 4명을 올린 레벨 (구현 메모 참고).
 * 밸런스 보정(npm run calib)은 '보통 사람' 흉내(src/game/human.ts decent)를 예상 레벨에 두고 깨지도록 요괴 체력을 맞춘다.
 * (예전에는 모든 각도를 미리 계산하는 자동 조종을 기준으로 했는데, 실제 사람은 같은 판에 1.5~2배 턴이 걸려 40턴 상한에 걸렸다)
 */

/** 지역 1~12 의 예상 레벨 */
export const EXPECT_LEVEL = [1, 2, 3, 4, 5, 8, 11, 14, 17, 19, 22, 25];

export const expectLevel = (region: number) => EXPECT_LEVEL[Math.max(1, Math.min(12, region)) - 1];

/** 레벨 배율 (heroes.ts heroStats 와 같은 식: 레벨당 +4%) */
export const levelGrow = (lv: number) => 1 + 0.04 * (lv - 1);

/** 요괴 공격 배율: 예상 레벨의 대원 체력에 맞추고, 지역마다 1.5%씩 더 아프게 (8단계: 3% 는 사람에게 늦은 지역 전멸이 잦았다) */
/** 지역별 공격 덜기: 사람 흉내 측정에서 전멸이 유독 잦은 지역 (10 저승사자 되살아남·연속 공격, 12 염라대왕 부르기·불길) */
export const ATK_EASE: Partial<Record<number, number>> = { 10: 0.75, 12: 0.8 };
export const atkMulOf = (region: number) => Math.round(levelGrow(expectLevel(region)) * (1 + 0.015 * (region - 1)) * (ATK_EASE[region] ?? 1) * 100) / 100;

/** 그 지역을 처음 할 때 열려 있는 대원 (n지역 5번째를 깨면 합류 → n+1지역부터) */
export const heroesOpenAt = (region: number): HeroId[] => HERO_IDS.filter((id) => HEROES[id].unlockRegion < region);

/** 보정용 파티: 그때 열린 대원 중 가장 늦게 합류한 4명 (합류 순서대로 쏜다) */
export const partyFor = (region: number): HeroId[] => heroesOpenAt(region).slice(-4);

/** 보정 목표: 보통 사람이 예상 레벨에서 이 턴 안에 (쓰러진 대원 1명 이하로) 깨는 가장 큰 요괴 체력 */
export const TURN_GOAL = { normal: 20, boss: 25 };
/** 이 지역부터는 요괴 공격 배율도 보정한다: 지역 식(atkMulOf)에서 시작해, 보통 사람이 어떤 체력으로도 못 깨면(전멸·쓰러짐) ATK_STEP 씩 덜어 낸다 */
export const ATK_FROM = 6;
export const ATK_STEP = 0.9;
/** 공격을 덜어 내는 한도 (지역 식의 이 배까지) */
export const ATK_MIN = 0.5;
/** 체력 배율이 이보다 낮아야 깨지면 '못 깬다'로 본다 (공격을 덜어 낸다). 보스 판은 보스 체력이 커서 낮게 내려가기도 한다 */
export const HP_FLOOR = 0.3;
/**
 * 측정용 자동 조종 (각도 30° 간격 · 힘 둘 — 8단계부터 쓰던 보정 기준). 이제 보정 기준은 아니고, 별 기준 턴의 아래 한도와 표에만 쓴다.
 */
export const CALIB_PILOT: PilotOptions = { coarse: 300, powers: [60, 100] };
/** 별 기준 턴 = 보통 사람 턴 − PAR_UNDER (보통 사람은 별 2개쯤, 조금 잘하면 3개). 자동 조종 턴 + PAR_OVER_AUTO 보다는 길게, 12~30 */
export const PAR_UNDER = 2;
export const PAR_OVER_AUTO = 2;
/** 초보 기준: 초보 씨앗 셋(game/human.ts NOVICE_SEEDS) 중 이만큼이 40턴 안에 깨야 한다 */
export const NOVICE_MIN_WINS = 2;
/** 초보가 못 깨면 체력을 이만큼씩 나눠 보되, 보통 사람 기준 값의 NOVICE_HP_KEEP 배 아래로는 내리지 않는다 (그 다음은 공격을 덜어 낸다) */
export const NOVICE_HP_STEP = 1.1;
export const NOVICE_HP_KEEP = 0.55;

/** 끝없는 탑을 재는 파티 (scripts/tower.ts · tests): 레벨 level 이 예상 레벨인 가장 늦은 지역(2지역 이상 — 탑은 1-5 를 깨야 열린다)에 들어갈 때의 파티 */
export function towerParty(level: number): HeroId[] {
  let region = 2;
  for (let r = 2; r <= 12; r++) if (expectLevel(r) <= level) region = r;
  return partyFor(region);
}
