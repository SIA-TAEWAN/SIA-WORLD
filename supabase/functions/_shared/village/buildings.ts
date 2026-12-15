import type { ResId } from './balance.ts';

/**
 * 건물 · 장식물 · 길 (PRD 5장). 규칙의 표는 여기 한 벌뿐이다 (148 에서 SQL 의 _village_types 를 지웠다 — 고쳐도 마이그레이션은 필요 없다).
 *   main    일반 건물 (업그레이드 최대 10레벨)
 *   special 특별 건물 (해피코인으로 사고 하나씩만. 업그레이드는 일반 자원)
 *   deco    장식물 (엽전. 업그레이드 없음, 번영도 점수)
 *   road    길 (엽전. 꾸미기용)
 */
export type BuildingKind = 'main' | 'special' | 'deco' | 'road';

export const BUILDING_IDS = [
  'hall', 'paddy', 'house', 'lumber', 'storage', 'market', 'quarry', 'mill', 'jar', 'orchard', 'melon',
  // 특산품 가공 건물 (PRD-fruit-seori 6장): 숯가마 · 덕장(호수가 있어야) · 양조장 · 가마터 · 한과방
  'kiln', 'drying', 'brewery', 'potter', 'hangwa',
  'pavilion', 'feast', 'jisin', 'shrine',
  'tree', 'haystack', 'flower', 'scarecrow', 'stonewall', 'bench', 'lantern', 'well', 'jangseung', 'sotdae', 'pond', 'stonetower', 'persimmon', 'hut',
  // 호수 (PRD-fruit-seori 5장): 2×2 장식물, 업그레이드 없음. 눌러서 낚시
  'lake',
  // 소품 (PRD-fruit-seori 3장): 1칸 · 싸고 개수 제한 없음(cap 400) · 번영도 점수 0 · 경험치 0
  'straw', 'jangdok', 'firewood', 'laundry', 'coop', 'fruitbasket', 'tangerine',
  'road',
  // 주민이 친밀도 선물로 주는 전용 장식물 (지을 수 없다: 보관함으로 들어온다)
  'gift_rat', 'gift_ox', 'gift_tiger', 'gift_rabbit', 'gift_dragon', 'gift_snake', 'gift_horse', 'gift_sheep', 'gift_monkey', 'gift_rooster', 'gift_dog', 'gift_pig', 'gift_cat',
  // 낚시로 받는 장식물 (지을 수 없다: 보관함으로 들어온다): 도감을 다 채우면 낚시꾼 허수아비 · 용왕의 비늘을 처음 낚으면 용궁 석등
  'prize_angler', 'prize_lantern',
  // 특산품 도감을 다 채우면: 명인의 장터 가판
  'prize_stall',
  // 마을 일 (2026-12-15): 손님 · 습격 · 탐험 · 축제의 상, 화살 망루 · 덫
  'prize_gourd', 'prize_drum', 'prize_beacon', 'prize_haetae', 'prize_ginseng', 'prize_shell', 'fest_lantern', 'fest_kite', 'fest_mask', 'fest_arch', 'watchtower', 'snare',
  // 기념물: 다른 게임의 성과로 열린다 (지을 수 없다: 보관함으로 들어온다. 조건은 monuments.ts)
  'mon_tank1', 'mon_tank10', 'mon_volley1', 'mon_volley10', 'mon_race1', 'mon_race2', 
  'mon_surv_field', 'mon_surv_bamboo', 'mon_surv_palace', 'mon_surv_underworld', 'mon_def3', 'mon_def6', 'mon_def9', 'mon_def12', 'mon_matgo', 'mon_casino',
  'mon_charge30', 'mon_charge100', 'mon_charge_road', 'mon_finger30', 'mon_finger100', 'mon_finger_tower',
  'mon_twelve_keys', 'mon_twelve_final', 'mon_twelve_hard', 'mon_twelve_tower', 'mon_daily7', 'mon_daily_first', 'mon_race_week',
  // 2026-12-07: 나중에 나온 게임 15개 × 2
  'mon_tower50', 'mon_tower100', 'mon_card1', 'mon_card5', 'mon_ace6', 'mon_ace12',
  'mon_pang100', 'mon_pang200', 'mon_block10k', 'mon_block30k', 'mon_swipe192', 'mon_swipe768',
  'mon_fruit_melon', 'mon_fruit5k', 'mon_box100', 'mon_box200', 'mon_traffic100', 'mon_traffic200',
  'mon_wall1', 'mon_wall10', 'mon_nyang7', 'mon_nyang30', 'mon_walk18', 'mon_walk36',
  'mon_bubble48', 'mon_bubble96', 'mon_war1', 'mon_war10', 'mon_dungeon4', 'mon_dungeon8',
] as const;
export type BuildingType = (typeof BUILDING_IDS)[number];

export interface BuildingDef {
  id: BuildingType;
  kind: BuildingKind;
  name: string;
  desc: string;
  /** 차지하는 칸 */
  w: number;
  h: number;
  /** 짓는 값 (쌀 · 나무는 업그레이드 값의 기준이기도 하다) */
  rice: number;
  wood: number;
  stone: number;
  coin: number;
  /** 해피코인 (특별 건물) */
  sia: number;
  /** 업그레이드에 드는 돌의 기준 (건물 레벨 stone_from 부터 든다) */
  upStone: number;
  /** 짓는 시간 (초). 0 이면 바로 놓인다 (건설 슬롯을 쓰지 않는다) */
  buildSec: number;
  /** 시간에 따라 만드는 자원과 레벨 1의 시간당 생산량 (아니면 null · 0) */
  product: ResId | null;
  rate: number;
  /** 다 지었을 때의 경험치 */
  buildExp: number;
  /** 0 이면 unlock 의 길이가 최대 개수, 아니면 unlock[0] 레벨부터 이 개수까지 */
  cap: number;
  /** 번영도 점수 (장식물. 계산은 7단계) */
  points: number;
  /** n번째가 열리는 마을 레벨 */
  unlock: number[];
}

/** 소품 한 종류의 개수 제한 (종류별로는 사실상 없음: 가장 큰 땅 20×20 = 400칸). 모든 소품을 합친 제한은 PROP_TOTAL */
const PROP_CAP = 400;
/** 소품을 모두 합쳐 가질 수 있는 개수 (163 검토: 건물 줄이 너무 많아지면 저장이 느려진다). 넘으면 'prop limit' (관리자는 제한 없음) */
export const PROP_TOTAL = 100;

type Row = [BuildingType, BuildingKind, string, string, number, number, number, number, number, number, number, number, number, ResId | null, number, number, number, number, number[]];
//  id, kind, 이름, 설명, w, h, 쌀, 나무, 돌, 엽전, 해피코인, 업그레이드 돌, 짓는 시간, 생산 자원, 시간당, 경험치, 개수, 번영도, 해금
const ROWS: Row[] = [
  ['hall', 'main', '마을 회관', '마을의 중심. 레벨을 올리면 다른 건물의 최대 레벨과 창고 용량이 늘어요', 2, 2, 40, 40, 0, 0, 0, 30, 0, null, 0, 0, 0, 0, [1]],
  ['paddy', 'main', '논', '쌀을 만들어요', 1, 1, 5, 10, 0, 0, 0, 5, 10, 'rice', 60, 10, 0, 0, [1, 1, 2, 3, 5, 7, 9, 11, 13, 15, 18, 21, 24, 27]],
  ['house', 'main', '주민 집', '주민 한 명이 살 집. 지으면 십이지가 이사 와요. 레벨을 올리면 부탁 엽전 보상이 늘어요', 1, 1, 10, 20, 0, 0, 0, 5, 30, null, 0, 15, 0, 0, [1, 2, 3, 5, 7, 9, 11, 13, 15, 18, 21, 24]],
  ['lumber', 'main', '벌목장', '나무를 만들어요', 1, 1, 30, 10, 0, 0, 0, 5, 20, 'wood', 40, 12, 0, 0, [2, 2, 3, 4, 6, 8, 10, 12, 14, 17, 20, 24]],
  ['storage', 'main', '창고', '쌀·나무·돌·떡·과일·물고기를 더 많이 보관해요', 1, 1, 30, 40, 0, 0, 0, 10, 60, null, 0, 20, 0, 0, [2, 4, 7, 10, 14, 18]],
  ['market', 'main', '장터', '자원을 엽전으로 팔아요. 시세는 날마다 바뀌어요', 1, 1, 60, 60, 0, 0, 0, 10, 120, null, 0, 30, 0, 0, [3]],
  ['quarry', 'main', '채석장', '돌을 만들어요', 1, 1, 50, 50, 0, 0, 0, 5, 60, 'stone', 30, 25, 0, 0, [4, 4, 5, 7, 9, 12, 15, 18, 21, 25]],
  ['mill', 'main', '방앗간', '쌀을 찧어 떡을 만들어요', 1, 1, 40, 80, 20, 0, 0, 10, 180, null, 0, 40, 0, 0, [5, 8, 11, 14, 18, 22]],
  ['jar', 'main', '장독대', '떡과 쌀로 된장을, 과일과 떡으로 과일청을 담가 비싼 특산품을 만들어요', 1, 1, 0, 100, 60, 50, 0, 15, 300, null, 0, 60, 0, 0, [8, 12, 17, 22]],
  ['orchard', 'main', '과수원', '과일을 길러요. 레벨이 오르면 참외 → 복숭아 → 사과·배', 1, 1, 40, 60, 10, 0, 0, 8, 120, 'fruit', 20, 30, 0, 0, [7, 7, 9, 11, 14, 18]],
  ['melon', 'main', '수박밭', '수박을 길러요. 거둔 뒤 6시간이 지나 익어야 다시 거둘 수 있지만 과수원보다 많이 열려요', 1, 1, 60, 40, 20, 0, 0, 8, 180, 'fruit', 30, 40, 0, 0, [10, 10, 12, 15, 19, 23]],
  ['kiln', 'main', '숯가마', '나무를 구워 숯을 만들어요. 숯은 가마터 · 한과방 · 양조장 업그레이드에 엽전 대신 낼 수 있어요', 1, 1, 0, 80, 60, 100, 0, 8, 600, null, 0, 60, 0, 0, [11, 15, 20]],
  ['drying', 'main', '덕장', '물고기를 말려 굴비를 만들어요 (호수가 있어야 지을 수 있어요)', 1, 1, 0, 120, 20, 150, 0, 8, 600, null, 0, 60, 0, 0, [13, 19]],
  ['brewery', 'main', '양조장', '쌀과 떡으로 막걸리를 빚어요', 1, 1, 60, 120, 40, 200, 0, 10, 1200, null, 0, 80, 0, 0, [14, 20]],
  ['potter', 'main', '가마터', '돌과 나무로 도자기를 구워요', 1, 1, 0, 80, 160, 300, 0, 15, 1800, null, 0, 90, 0, 0, [16, 22]],
  ['hangwa', 'main', '한과방', '떡과 과일로 약과를 만들어요', 1, 1, 80, 120, 60, 400, 0, 12, 1800, null, 0, 100, 0, 0, [18, 24]],
  ['pavilion', 'special', '정자', '둘레의 생산 건물이 더 많이 만들어요', 2, 2, 100, 100, 0, 0, 16, 20, 600, null, 0, 150, 0, 20, [6]],
  ['feast', 'special', '잔치 마당', '떡을 모아 잔치를 열면 하루 동안 마을 전체의 생산이 늘어요', 2, 2, 150, 150, 50, 0, 32, 20, 1800, null, 0, 300, 0, 40, [10]],
  ['jisin', 'special', '열두 지신 문', '열두 지신을 새긴 원판이 달린 문. 번영도가 크게 올라요 (레벨을 올리면 더)', 2, 2, 180, 180, 80, 0, 40, 25, 2400, null, 0, 450, 0, 60, [12]],
  ['shrine', 'special', '십이지 사당', '마을의 상징. 주민 친밀도가 더 빨리 오르고 번영도가 크게 올라요 (레벨을 올리면 친밀도가 더)', 2, 2, 200, 200, 100, 0, 48, 30, 3600, null, 0, 600, 0, 80, [14]],
  ['tree', 'deco', '나무', '마을에 그늘을 드리워요', 1, 1, 0, 0, 0, 20, 0, 0, 0, null, 0, 2, 30, 1, [1]],
  ['haystack', 'deco', '볏가리', '가을걷이의 흔적', 1, 1, 0, 0, 0, 50, 0, 0, 0, null, 0, 4, 15, 2, [2]],
  ['flower', 'deco', '꽃밭', '알록달록한 꽃밭', 1, 1, 0, 0, 0, 30, 0, 0, 0, null, 0, 2, 30, 1, [2]],
  ['scarecrow', 'deco', '허수아비', '논을 지키는 허수아비', 1, 1, 0, 0, 0, 60, 0, 0, 0, null, 0, 4, 10, 2, [3]],
  ['stonewall', 'deco', '돌담', '낮게 쌓은 돌담', 1, 1, 0, 0, 0, 40, 0, 0, 0, null, 0, 4, 40, 2, [3]],
  ['bench', 'deco', '평상', '둘러앉아 쉬는 평상', 1, 1, 0, 0, 0, 300, 0, 0, 0, null, 0, 8, 8, 4, [4]],
  ['lantern', 'deco', '등불', '밤이면 마을을 밝혀요', 1, 1, 0, 0, 0, 150, 0, 0, 0, null, 0, 6, 20, 3, [5]],
  ['well', 'deco', '우물', '맑은 물이 솟는 우물', 1, 1, 0, 0, 0, 1000, 0, 0, 0, null, 0, 12, 2, 8, [6]],
  ['jangseung', 'deco', '장승', '마을 어귀를 지키는 장승', 1, 1, 0, 0, 0, 600, 0, 0, 0, null, 0, 10, 4, 6, [7]],
  ['sotdae', 'deco', '솟대', '풍년을 비는 솟대', 1, 1, 0, 0, 0, 2000, 0, 0, 0, null, 0, 12, 4, 10, [8]],
  ['pond', 'deco', '연못', '연꽃이 핀 작은 연못', 1, 1, 0, 0, 0, 4000, 0, 0, 0, null, 0, 16, 2, 13, [9]],
  ['stonetower', 'deco', '돌탑', '소원을 담아 쌓은 돌탑', 1, 1, 0, 0, 0, 8000, 0, 0, 0, null, 0, 20, 2, 18, [12]],
  ['persimmon', 'deco', '감나무', '곶감이 주렁주렁 걸린 감나무', 1, 1, 0, 0, 0, 300, 0, 0, 0, null, 0, 6, 10, 4, [7]],
  ['hut', 'deco', '원두막', '수박밭을 지키며 쉬어 가는 원두막', 1, 1, 0, 0, 0, 800, 0, 0, 0, null, 0, 10, 4, 6, [10]],
  ['lake', 'deco', '호수', '물고기가 사는 큰 호수. 눌러서 낚시를 해요', 2, 2, 0, 100, 200, 2000, 0, 0, 1800, null, 0, 100, 0, 10, [12, 20]],
  ['straw', 'deco', '짚단', '묶어 세운 짚단 (소품)', 1, 1, 0, 0, 0, 10, 0, 0, 0, null, 0, 0, PROP_CAP, 0, [1]],
  ['jangdok', 'deco', '장독', '반질반질한 장독 하나 (소품)', 1, 1, 0, 0, 0, 15, 0, 0, 0, null, 0, 0, PROP_CAP, 0, [3]],
  ['firewood', 'deco', '장작더미', '겨울을 날 장작 (소품)', 1, 1, 0, 0, 0, 20, 0, 0, 0, null, 0, 0, PROP_CAP, 0, [4]],
  ['laundry', 'deco', '빨랫줄', '빨래가 펄럭이는 빨랫줄 (소품)', 1, 1, 0, 0, 0, 25, 0, 0, 0, null, 0, 0, PROP_CAP, 0, [5]],
  ['coop', 'deco', '닭장', '꼬꼬 소리 나는 닭장 (소품)', 1, 1, 0, 0, 0, 40, 0, 0, 0, null, 0, 0, PROP_CAP, 0, [6]],
  ['fruitbasket', 'deco', '과일 바구니', '갓 딴 과일을 담은 바구니 (소품)', 1, 1, 0, 0, 0, 30, 0, 0, 0, null, 0, 0, PROP_CAP, 0, [7]],
  ['tangerine', 'deco', '귤 상자', '겨울 귤이 가득한 상자 (소품, 12월에만 살 수 있어요)', 1, 1, 0, 0, 0, 50, 0, 0, 0, null, 0, 0, PROP_CAP, 0, [1]],
  ['road', 'road', '길', '건물 사이를 잇는 길', 1, 1, 0, 0, 0, 5, 0, 0, 0, null, 0, 0, 200, 0, [1]],
  ['gift_rat', 'deco', '찍찍이의 쌀독', '찍찍이가 준 선물', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 12, [99]],
  ['gift_ox', 'deco', '우직이의 쟁기', '우직이가 준 선물', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 12, [99]],
  ['gift_tiger', 'deco', '어흥이의 바위', '어흥이가 준 선물', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 12, [99]],
  ['gift_rabbit', 'deco', '깡총이의 절구', '깡총이가 준 선물', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 12, [99]],
  ['gift_dragon', 'deco', '여의룡의 여의주', '여의룡이 준 선물', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 12, [99]],
  ['gift_snake', 'deco', '스르르의 약초밭', '스르르가 준 선물', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 12, [99]],
  ['gift_horse', 'deco', '따각이의 수레', '따각이가 준 선물', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 12, [99]],
  ['gift_sheep', 'deco', '몽실이의 솜사탕 나무', '몽실이가 준 선물', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 12, [99]],
  ['gift_monkey', 'deco', '재롱이의 그네', '재롱이가 준 선물', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 12, [99]],
  ['gift_rooster', 'deco', '꼬꼬댁의 횃대', '꼬꼬댁이 준 선물', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 12, [99]],
  ['gift_dog', 'deco', '멍뭉이의 집', '멍뭉이가 준 선물', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 12, [99]],
  ['gift_pig', 'deco', '꿀꿀이의 복주머니', '꿀꿀이가 준 선물', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 12, [99]],
  ['gift_cat', 'deco', '야옹이의 금관 방석', '야옹이가 준 선물', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 12, [99]],
  ['prize_angler', 'deco', '낚시꾼 허수아비', '물고기 도감을 다 채운 강태공의 허수아비', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 25, [99]],
  ['prize_lantern', 'deco', '용궁 석등', '용왕의 비늘을 낚은 기념. 세상에 하나뿐', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 30, [99]],
  ['prize_stall', 'deco', '명인의 장터 가판', '특산품 일곱 가지를 모두 만든 팔도 명인의 가판', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 30, [99]],
  // 마을 일 (2026-12-15)
  ['prize_gourd', 'deco', '도깨비 박', '떠돌이 손님 여덟을 모두 만난 기념. 톡 치면 금은보화가?', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 30, [99]],
  ['prize_drum', 'deco', '승전고', '요괴 습격 5단계를 막아 낸 북', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 25, [99]],
  ['prize_beacon', 'deco', '봉수대', '요괴 습격 15단계를 막아 낸 봉화', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 35, [99]],
  ['prize_haetae', 'deco', '해태상', '요괴 습격 30단계를 모두 막아 낸 마을의 수호신', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 50, [99]],
  ['prize_ginseng', 'deco', '산삼 화단', '탐험 보물 네 가지를 모은 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 25, [99]],
  ['prize_shell', 'deco', '용궁 조개 탑', '탐험 보물 여덟 가지를 모두 모은 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 40, [99]],
  ['fest_lantern', 'deco', '축제 등롱 기둥', '온 마을이 함께 채운 축제의 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 25, [99]],
  ['fest_kite', 'deco', '방패연 장대', '온 마을이 함께 채운 축제의 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 25, [99]],
  ['fest_mask', 'deco', '탈춤 무대', '온 마을이 함께 채운 축제의 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 25, [99]],
  ['fest_arch', 'deco', '오색 천 아치', '온 마을이 함께 채운 축제의 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 25, [99]],
  ['watchtower', 'main', '화살 망루', '요괴 습격 때 가까이 온 요괴에게 화살을 쏴요. 레벨을 올리면 더 세고 멀리', 1, 1, 20, 80, 40, 0, 0, 8, 180, null, 0, 35, 0, 0, [5, 8, 12, 17, 22]],
  ['snare', 'deco', '덫', '서리꾼이 걸리기 쉬워지고 (성공 확률 -10%), 요괴 습격 때 밟은 요괴를 묶어요', 1, 1, 0, 10, 0, 120, 0, 0, 0, null, 0, 4, 6, 1, [5]],
  ['mon_tank1', 'deco', '낡은 대포', '시아탱크 첫 승리 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 20, [99]],
  ['mon_tank10', 'deco', '황금 대포', '시아탱크 10승 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 40, [99]],
  ['mon_volley1', 'deco', '배구 네트', '시아배구 첫 승리 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 20, [99]],
  ['mon_volley10', 'deco', '우승 깃발', '시아배구 10승 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 40, [99]],
  ['mon_race1', 'deco', '출발선 깃발', '시아레이스 완주 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 20, [99]],
  ['mon_race2', 'deco', '결승선 아치', '시아레이스 기록 도전 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 30, [99]],
  ['mon_surv_field', 'deco', '도깨비 석상', '들판을 지켜 낸 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 25, [99]],
  ['mon_surv_bamboo', 'deco', '구미호 석상', '대나무 숲을 지켜 낸 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 30, [99]],
  ['mon_surv_palace', 'deco', '이무기 석상', '달빛 궁궐을 지켜 낸 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 40, [99]],
  ['mon_surv_underworld', 'deco', '염라 석상', '황천길을 지켜 낸 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 50, [99]],
  ['mon_def3', 'deco', '망루', '시아디펜스 3지역 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 25, [99]],
  ['mon_def6', 'deco', '성문', '시아디펜스 6지역 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 35, [99]],
  ['mon_def9', 'deco', '누각', '시아디펜스 9지역 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 45, [99]],
  ['mon_def12', 'deco', '십이지 탑', '시아디펜스 12지역 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 60, [99]],
  ['mon_matgo', 'deco', '화투 평상', '시아맞고 첫 승리 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 20, [99]],
  ['mon_casino', 'deco', '행운의 분수', '시아카지노 첫 승리 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 20, [99]],
  ['mon_charge30', 'deco', '돌격 북', '시아돌격대 별 30개 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 25, [99]],
  ['mon_charge100', 'deco', '황금 돌격 깃발', '시아돌격대 별 100개 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 45, [99]],
  ['mon_charge_road', 'deco', '끝없는 길 이정표', '시아돌격대 끝없는 길 1,000m 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 35, [99]],
  ['mon_finger30', 'deco', '튕김 구슬', '시아핑거 별 30개 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 25, [99]],
  ['mon_finger100', 'deco', '황금 구슬', '시아핑거 별 100개 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 45, [99]],
  ['mon_finger_tower', 'deco', '요괴 탑', '시아핑거 끝없는 탑 20층 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 35, [99]],
  ['mon_twelve_keys', 'deco', '열쇠 돌기둥', '시아열두길 보통 모드 열쇠 6개 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 30, [99]],
  ['mon_twelve_final', 'deco', '열두길 비석', '시아열두길 보통 모드 최종보스를 물리친 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 50, [99]],
  ['mon_twelve_hard', 'deco', '금빛 열두길 문', '시아열두길 어려움 모드 최종보스(진짜 엔딩) 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 70, [99]],
  ['mon_twelve_tower', 'deco', '구름 탑 등불', '시아열두길 끝없는 탑 30층 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 35, [99]],
  ['mon_daily7', 'deco', '도전 달력', '오늘의 도전 7일 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 25, [99]],
  ['mon_daily_first', 'deco', '장원 깃발', '오늘의 도전 하루 1위 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 40, [99]],
  ['mon_race_week', 'deco', '주간 시상대', '시아레이스 주간 랭킹 3위 안 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 35, [99]],
  ['mon_tower50', 'deco', '횃불 돌탑', '시아의탑 50층 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 20, [99]],
  ['mon_tower100', 'deco', '별빛 금 첨탑', '시아의탑 100층 꼭대기 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 40, [99]],
  ['mon_card1', 'deco', '카드 부채 돌판', '시아카드배틀 처음으로 끝까지 깬 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 20, [99]],
  ['mon_card5', 'deco', '금테 카드 받침대', '시아카드배틀 숙련 2단계 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 40, [99]],
  ['mon_ace6', 'deco', '비행기 모형', '시아에이스 아케이드 6스테이지 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 20, [99]],
  ['mon_ace12', 'deco', '은빛 전투기 동상', '시아에이스 아케이드 12스테이지 모두 깬 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 40, [99]],
  ['mon_pang100', 'deco', '보석 분수', '시아팡팡 100스테이지 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 20, [99]],
  ['mon_pang200', 'deco', '무지개 보석 분수', '시아팡팡 200스테이지 모두 깬 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 40, [99]],
  ['mon_block10k', 'deco', '나무 블록 조각', '시아블록 10,000점 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 20, [99]],
  ['mon_block30k', 'deco', '금빛 블록 탑', '시아블록 30,000점 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 40, [99]],
  ['mon_swipe192', 'deco', '192 숫자 석판', '시아스와이프 192 타일 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 20, [99]],
  ['mon_swipe768', 'deco', '768 금빛 기념비', '시아스와이프 768 타일 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 40, [99]],
  ['mon_fruit_melon', 'deco', '수박 돌 의자', '시아과일 수박 만들기 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 20, [99]],
  ['mon_fruit5k', 'deco', '과일 가득 큰 바구니', '시아과일 5,000점 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 40, [99]],
  ['mon_box100', 'deco', '상자 손수레', '시아상자 100판 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 20, [99]],
  ['mon_box200', 'deco', '금빛 보물 상자', '시아상자 200판 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 40, [99]],
  ['mon_traffic100', 'deco', '작은 신호등', '시아트래픽 100판 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 20, [99]],
  ['mon_traffic200', 'deco', '십이지 이정표', '시아트래픽 200판 깬 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 40, [99]],
  ['mon_wall1', 'deco', '작은 바둑판', '시아벽바둑 첫 승리 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 20, [99]],
  ['mon_wall10', 'deco', '바둑 정자', '시아벽바둑 10승 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 40, [99]],
  ['mon_nyang7', 'deco', '고양이 집', '시아집사 7일 돌보기 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 20, [99]],
  ['mon_nyang30', 'deco', '졸린 고양이 동상', '시아집사 30일 돌보기 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 40, [99]],
  ['mon_walk18', 'deco', '오솔길 표지판', '시아산책 18스테이지 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 20, [99]],
  ['mon_walk36', 'deco', '꽃 덩굴 아치', '시아산책 36스테이지 모두 깬 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 40, [99]],
  ['mon_bubble48', 'deco', '비눗방울 조각', '시아보글 48라운드 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 20, [99]],
  ['mon_bubble96', 'deco', '무지개 거품 분수', '시아보글 96라운드 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 40, [99]],
  ['mon_war1', 'deco', '대포와 깃발', '시아대전 첫 승리 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 20, [99]],
  ['mon_war10', 'deco', '승리 요새 망루', '시아대전 10승 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 40, [99]],
  ['mon_dungeon4', 'deco', '바위에 꽂힌 칼', '시아던전 4장 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 20, [99]],
  ['mon_dungeon8', 'deco', '왕관 보물 더미', '시아던전 8장 모두 깬 기념', 1, 1, 0, 0, 0, 0, 0, 0, 0, null, 0, 0, 1, 40, [99]],
];

export const BUILDINGS: BuildingDef[] = ROWS.map(([id, kind, name, desc, w, h, rice, wood, stone, coin, sia, upStone, buildSec, product, rate, buildExp, cap, points, unlock]) => ({
  id, kind, name, desc, w, h, rice, wood, stone, coin, sia, upStone, buildSec, product, rate, buildExp, cap, points, unlock,
}));

export const BUILDING: Record<BuildingType, BuildingDef> = Object.fromEntries(BUILDINGS.map((b) => [b.id, b])) as Record<BuildingType, BuildingDef>;
export const isBuildingType = (t: unknown): t is BuildingType => typeof t === 'string' && Object.prototype.hasOwnProperty.call(BUILDING, t);
/** 업그레이드할 수 있는 건물인가 (장식물 · 길은 아니다) */
export const upgradable = (t: BuildingType) => BUILDING[t].kind === 'main' || BUILDING[t].kind === 'special';
/** 선물 장식물인가 (지을 수 없다) */
export const isGift = (t: BuildingType) => t.startsWith('gift_');
export const isMonument = (t: BuildingType) => t.startsWith('mon_');
/** 낚시 · 도감 · 마을 일(손님 · 습격 · 탐험 · 축제)로 받는 장식물 */
export const isPrize = (t: BuildingType) => t.startsWith('prize_') || t.startsWith('fest_');
/** 지을 수 없고 받아서만 생기는 것 (주민 선물 · 기념물 · 낚시 상) */
export const isReward = (t: BuildingType) => isGift(t) || isMonument(t) || isPrize(t);

/** 소품인가 (번영도 점수 0 인 장식물 — 마을 목표의 '장식물 n개'에 세지 않는다) */
export const isProp = (t: BuildingType) => BUILDING[t].kind === 'deco' && BUILDING[t].points === 0 && !isReward(t);

/**
 * 늘어난 만큼 비싸게 (PRD-fruit-seori 3장): 같은 생산 건물을 이 개수보다 더 지으면, 넘는 것부터 짓는 값(과 업그레이드 값)이 앞 것의 CONST.grow_pct % 씩.
 * 논 · 벌목장 · 채석장 · 방앗간 · 장독대는 예전 최대 개수. 과수원 · 수박밭은 예전 개수가 없어 절반(3)을 넘으면 오른다. 없는 건물은 오르지 않는다
 */
export const FREE_N: Partial<Record<BuildingType, number>> = { paddy: 8, lumber: 8, quarry: 7, mill: 4, jar: 3, orchard: 3, melon: 3, kiln: 3, drying: 2, brewery: 2, potter: 2, hangwa: 2 };
/** 특산품 가공 건물 (163, 6장) */
export const SPECIALTY_SHOPS: readonly BuildingType[] = ['kiln', 'drying', 'brewery', 'potter', 'hangwa'];
/** 지으려면 서 있는 건물이 있어야 하는 것 (덕장 → 호수). 없으면 'need lake' */
export const NEEDS: Partial<Record<BuildingType, BuildingType>> = { drying: 'lake' };
/** 레벨 CONST.charcoal_from 이상으로 올릴 때 엽전 일부를 숯으로 낼 수 있는 건물 */
export const CHARCOAL_PAY: readonly BuildingType[] = ['potter', 'hangwa', 'brewery'];
/** 익는 시간 (초): 쌓기 시작한 뒤(마지막 수확 뒤) 이만큼 지나야 거둘 수 있다 (수박밭 6시간) */
export const RIPEN_SEC: Partial<Record<BuildingType, number>> = { melon: 21600 };
/** 그 달(한국 시간)에만 살 수 있는 것 (이미 놓은 것은 그대로 남는다). 귤 상자 = 12월 (shared/season.js 의 isXmas 기간과 같다) */
export const ONLY_MONTH: Partial<Record<BuildingType, number>> = { tangerine: 12 };
/**
 * 서리할 수 있는 건물 (PRD-fruit-seori 2장): 생산 건물(product) · 가공 건물(RECIPES 가 있는 것) 전부.
 * 목록이 아니라 건물 표에서 정해지므로, 새 가공 건물(6장)은 RECIPES 에 레시피만 넣으면 서리할 수 있게 된다.
 */
export const canSeoriType = (t: BuildingType) => !!BUILDING[t].product || recipesOf(t).length > 0;
/** 서리 성공 확률을 낮추는 장식물 (%p): 허수아비 · 멍뭉이의 집(개 주민 선물) */
export const SEORI_GUARDS: Partial<Record<BuildingType, number>> = { scarecrow: 15, gift_dog: 20, snare: 10 };

/** 가공: 재료를 넣고 기다리면 물건이 나온다 (방앗간 · 장독대) */
export interface Recipe {
  /** 레시피 이름표 (건물에 recipe 로 저장한다) */
  id: string;
  /** 화면 이름 */
  name: string;
  type: BuildingType;
  /** 하나를 만드는 재료 */
  in1: ResId;
  n1: number;
  in2: ResId | '';
  n2: number;
  out: ResId;
  /** 하나를 만드는 시간 (초, 레벨 1). 레벨이 오르면 생산 배수만큼 빨라진다 */
  sec: number;
  /** 하나를 거둘 때의 경험치 */
  exp: number;
  /** 한 번에 넣을 수 있는 개수 = base + per × (레벨 − 1) */
  base: number;
  per: number;
}
/**
 * 한 건물 종류에 레시피가 여럿이면(장독대: 된장 · 과일청) 가공을 시작할 때 고르고 건물에 저장한다 (Building.recipe). 고른 적이 없으면 첫 레시피.
 * 163(6장): 특산품이 일곱 가지 — 된장은 예전 special, 과일청은 jam. 새 가공 건물은 레시피 하나씩.
 */
export const RECIPES: Recipe[] = [
  { id: 'cake', name: '떡', type: 'mill', in1: 'rice', n1: 3, in2: '', n2: 0, out: 'cake', sec: 120, exp: 1, base: 10, per: 10 },
  { id: 'doenjang', name: '된장', type: 'jar', in1: 'cake', n1: 3, in2: 'rice', n2: 10, out: 'special', sec: 3600, exp: 15, base: 2, per: 1 },
  { id: 'fruitjam', name: '과일청', type: 'jar', in1: 'fruit', n1: 20, in2: 'cake', n2: 1, out: 'jam', sec: 3600, exp: 15, base: 2, per: 1 },
  { id: 'charcoal', name: '숯', type: 'kiln', in1: 'wood', n1: 40, in2: '', n2: 0, out: 'charcoal', sec: 3600, exp: 15, base: 2, per: 1 },
  { id: 'gulbi', name: '굴비', type: 'drying', in1: 'fish', n1: 10, in2: '', n2: 0, out: 'gulbi', sec: 3600, exp: 15, base: 2, per: 1 },
  { id: 'makgeolli', name: '막걸리', type: 'brewery', in1: 'rice', n1: 30, in2: 'cake', n2: 2, out: 'makgeolli', sec: 3600, exp: 15, base: 2, per: 1 },
  { id: 'pottery', name: '도자기', type: 'potter', in1: 'stone', n1: 30, in2: 'wood', n2: 20, out: 'pottery', sec: 7200, exp: 30, base: 2, per: 1 },
  { id: 'yakgwa', name: '약과', type: 'hangwa', in1: 'cake', n1: 5, in2: 'fruit', n2: 5, out: 'yakgwa', sec: 5400, exp: 22, base: 2, per: 1 },
];
/** 그 건물 종류의 레시피들 (없으면 빈 목록) */
export const recipesOf = (t: BuildingType) => RECIPES.filter((r) => r.type === t);
/** 그 건물 종류에서 그 이름표의 레시피 (모르거나 없으면 첫 레시피, 가공 건물이 아니면 null) */
export const recipeOf = (t: BuildingType, id?: string | null) => {
  const rs = recipesOf(t);
  return rs.find((r) => r.id === id) ?? rs[0] ?? null;
};
export const isRecipe = (t: BuildingType, id: unknown): id is string => typeof id === 'string' && recipesOf(t).some((r) => r.id === id);
