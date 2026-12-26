/**
 * 장비의 종류와 세트. 종류마다 타고난 옵션이 하나씩 있다 (등급 · 무작위 옵션과 따로).
 * 저장된 장비는 번호로 가리키므로(Item.b · u · k) 차례를 바꾸거나 사이에 끼워 넣지 않는다 — 새것은 맨 뒤에.
 */
import type { OptId, SlotId } from './data.ts';

/** pic: 그림 이름 (ui/gearart.ts) · o: 타고난 옵션 */
export interface Kind { n: string; pic: string; o: [OptId, number] }
export const KINDS: Record<SlotId, Kind[]> = {
  weapon: [{ n: '장검', pic: 'sword', o: ['atk', 6] }, { n: '단검', pic: 'dagger', o: ['aspd', 7] }, { n: '도끼', pic: 'axe', o: ['cdmg', 18] }, { n: '망치', pic: 'hammer', o: ['area', 8] }, { n: '지팡이', pic: 'staff', o: ['skill', 12] }],
  off: [{ n: '방패', pic: 'shield', o: ['dr', 3] }, { n: '마도서', pic: 'book', o: ['skill', 9] }, { n: '수정구', pic: 'orb', o: ['mana', 15] }, { n: '송곳칼', pic: 'spike', o: ['crit', 4] }],
  helm: [{ n: '투구', pic: 'helm', o: ['hp', 6] }, { n: '두건', pic: 'hood', o: ['crit', 4] }, { n: '왕관', pic: 'crown', o: ['cdr', 4] }],
  armor: [{ n: '판금 갑옷', pic: 'plate', o: ['dr', 3] }, { n: '사슬 갑옷', pic: 'mail', o: ['hp', 7] }, { n: '로브', pic: 'robe', o: ['skill', 8] }, { n: '가죽 갑옷', pic: 'leather', o: ['speed', 3] }],
  gloves: [{ n: '건틀릿', pic: 'gauntlet', o: ['atk', 5] }, { n: '가죽 장갑', pic: 'glove', o: ['aspd', 5] }, { n: '마법 장갑', pic: 'mitt', o: ['status', 15] }],
  belt: [{ n: '벨트', pic: 'belt', o: ['hp', 5] }, { n: '사슬 띠', pic: 'chain', o: ['dr', 2] }, { n: '비단 띠', pic: 'sash', o: ['mana', 12] }],
  boots: [{ n: '장화', pic: 'boots', o: ['speed', 4] }, { n: '철 신발', pic: 'greaves', o: ['dr', 2] }, { n: '깃털 신', pic: 'feather', o: ['cdr', 3] }],
  neck: [{ n: '목걸이', pic: 'neck', o: ['skill', 7] }, { n: '부적', pic: 'charm', o: ['status', 15] }, { n: '펜던트', pic: 'pendant', o: ['crit', 4] }],
  ring: [{ n: '금반지', pic: 'band', o: ['gold', 12] }, { n: '보석 반지', pic: 'gemring', o: ['atk', 4] }, { n: '문장 반지', pic: 'signet', o: ['cdmg', 10] }],
};
/** 첫 옵션이 붙이는 이름 */
export const PREFIX: Record<OptId, string> = {
  atk: '날카로운', crit: '매서운', cdmg: '잔혹한', hp: '든든한', speed: '날쌘', status: '끈질긴', cdr: '재빠른', skill: '신비한', mana: '샘솟는', gold: '빛나는', dr: '단단한', aspd: '몰아치는', area: '거대한',
};

/** 전설의 고유 효과: 칸마다 둘 (Item.u) */
export const UNIQUE: Record<SlotId, { n: string; d: string }[]> = {
  weapon: [{ n: '꺼지지 않는 검', d: '첫 번째 스킬이 지나간 자리에 원소가 남아 적을 태운다' }, { n: '폭풍을 부르는 자', d: '세 번째 공격이 원소 칼날 셋을 날린다' }],
  off: [{ n: '둥근 달의 방패', d: '세 번째 공격이 몸 둘레 전체를 벤다' }, { n: '메아리치는 벽', d: '스킬을 쓰면 체력 8%만큼 보호막이 생긴다' }],
  helm: [{ n: '사냥꾼의 투구', d: '상태 이상에 걸린 적에게 주는 피해 +25%' }, { n: '현자의 관', d: '세 번째 스킬의 재사용 시간 −25%' }],
  armor: [{ n: '마지막 보루', d: '체력이 30% 아래면 받는 피해 −40%' }, { n: '가시 갑옷', d: '맞으면 주변에 가시가 솟는다' }],
  gloves: [{ n: '연쇄의 손길', d: '적을 처치하면 20% 확률로 폭발한다' }, { n: '거인의 손', d: '정예와 보스에게 주는 피해 +20%' }],
  belt: [{ n: '용의 허리띠', d: '물약을 마시면 6초 동안 공격력 +30%' }, { n: '깊은 주머니', d: '물약을 하나 더 가지고 들어간다' }],
  boots: [{ n: '바람걸음', d: '적을 처치하면 2초 동안 이동 속도 +25%' }, { n: '유령 장화', d: '달리는 동안 받는 피해 −15%' }],
  neck: [{ n: '심연의 눈', d: '두 번째 스킬의 범위 +40%' }, { n: '핏빛 목걸이', d: '적중할 때마다 체력 0.3% 회복' }],
  ring: [{ n: '모래시계 반지', d: '치명타가 스킬 재사용 시간을 0.2초 줄인다' }, { n: '태엽 반지', d: '기본 공격이 맞을 때 마력 +3' }],
};
/** 전투에서 켜는 이름: 첫째 = 칸 이름, 둘째 = 칸 이름 + 2 */
export type UniqId = SlotId | `${SlotId}2`;
export const uniqId = (s: SlotId, u: number): UniqId => (u ? `${s}2` : s);

/** 세트: 0 … 3 은 지역(REGIONS 순서), 4 심연, 5 악몽 · 지옥 */
export interface GearSet { n: string; from: string; piece: Partial<Record<SlotId, [string, number]>>; fx: { n: number; d: string; o?: [OptId, number][] }[] }
export const SETS: GearSet[] = [
  { n: '타오르는 맹세', from: '불타는 심연', piece: { helm: ['불씨 왕관', 2], armor: ['잿빛 흉갑', 0], gloves: ['화인 장갑', 2], belt: ['용암 띠', 0], boots: ['재를 밟는 장화', 0], neck: ['태양의 눈물', 0] },
    fx: [{ n: 2, d: '스킬 피해 +15%', o: [['skill', 15]] }, { n: 4, d: '상태 이상의 피해 두 배' }, { n: 6, d: '세 번째 스킬의 피해 +60%' }] },
  { n: '깊은 물의 숨결', from: '가라앉은 심연', piece: { helm: ['조개 투구', 0], armor: ['비늘 갑옷', 1], gloves: ['물갈퀴 장갑', 1], belt: ['해초 띠', 2], boots: ['잠수부의 신발', 1], neck: ['진주 목걸이', 0] },
    fx: [{ n: 2, d: '최대 체력 +15%', o: [['hp', 15]] }, { n: 4, d: '적중할 때마다 체력 0.4% 회복' }, { n: 6, d: '체력이 70% 위면 주는 피해 +30%' }] },
  { n: '폭풍의 발걸음', from: '몰아치는 심연', piece: { helm: ['구름 두건', 1], armor: ['바람막이', 3], gloves: ['돌풍 장갑', 1], belt: ['매듭진 바람', 2], boots: ['천둥 깃털', 2], neck: ['번개 조각', 2] },
    fx: [{ n: 2, d: '이동 속도 +8%', o: [['speed', 8]] }, { n: 4, d: '공격 속도 +20%', o: [['aspd', 20]] }, { n: 6, d: '치명타 확률 +12%, 치명타 피해 +40%', o: [['crit', 12], ['cdmg', 40]] }] },
  { n: '흔들리지 않는 땅', from: '무너진 심연', piece: { helm: ['바위 투구', 0], armor: ['성벽 갑옷', 0], gloves: ['돌주먹', 0], belt: ['산맥의 띠', 1], boots: ['무거운 발', 1], neck: ['이끼 부적', 1] },
    fx: [{ n: 2, d: '받는 피해 −10%', o: [['dr', 10]] }, { n: 4, d: '세 번째 공격이 충격파를 일으킨다' }, { n: 6, d: '충격파의 피해와 넓이 두 배' }] },
  { n: '심연의 사냥꾼', from: '끝없는 심연', piece: { weapon: ['그림자 송곳니', 1], off: ['밤의 칼집', 3], neck: ['사냥꾼의 표식', 2], ring: ['굶주린 고리', 2] },
    fx: [{ n: 2, d: '정예와 보스에게 주는 피해 +15%' }, { n: 3, d: '재사용 시간 −10%', o: [['cdr', 10]] }, { n: 4, d: '정예를 처치하면 10초 동안 공격력 +40%' }] },
  { n: '별의 인도', from: '악몽 · 지옥', piece: { weapon: ['별빛 지팡이', 4], off: ['하늘의 기록', 1], gloves: ['은하수 장갑', 2], boots: ['유성 신발', 2] },
    fx: [{ n: 2, d: '공격력 +12%', o: [['atk', 12]] }, { n: 3, d: '마력 회복 +40%', o: [['mana', 40]] }, { n: 4, d: '스킬을 쓰면 20% 확률로 바로 다시 쓸 수 있다' }] },
];
/** 영웅 장비가 세트일 확률 · 보스가 그 지역 세트를 떨어뜨릴 확률 (%) */
export const SET_PCT = 50;
export const SET_BOSS_PCT = 30;
/** 세트의 색 (등급 색과 겹치지 않게) */
export const SET_C = '#2fe0c8';
