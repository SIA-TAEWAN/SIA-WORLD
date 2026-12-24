/**
 * 엘리멘탈 듀얼의 모든 숫자와 유닛 20종 (games/hduel/PRD.md). 화면과 서버(hduel-finish)가 같은 파일을 쓴다.
 * 같은 씨앗 · 같은 입력이 다른 결과를 내게 바뀌면 HDUEL_RULES 와 SQL _hduel_rules() 를 함께 올린다.
 */
export const HDUEL_RULES = 3;

export type Elem = 'fire' | 'water' | 'wind' | 'earth' | 'lightning' | 'nature' | 'poison' | 'gravity' | 'light' | 'dark';
export const ELEMS: Elem[] = ['fire', 'water', 'wind', 'earth', 'lightning', 'nature', 'poison', 'gravity', 'light', 'dark'];
export const ELEM_NAME: Record<Elem, string> = { fire: '불', water: '물', wind: '바람', earth: '땅', lightning: '번개', nature: '자연', poison: '독', gravity: '중력', light: '빛', dark: '어둠' };
/** 원소마다 강한 상대 둘 (PRD '상성') */
export const STRONG: Record<Elem, [Elem, Elem]> = {
  fire: ['wind', 'nature'], water: ['fire', 'dark'], wind: ['earth', 'poison'], earth: ['water', 'lightning'], lightning: ['gravity', 'water'],
  nature: ['lightning', 'earth'], poison: ['nature', 'light'], gravity: ['poison', 'wind'], light: ['dark', 'gravity'], dark: ['light', 'fire'],
};
/** a 가 b 를 칠 때: 1 유리 · −1 불리 · 0 */
export const edge = (a: Elem, b: Elem): number => (STRONG[a].includes(b) ? 1 : STRONG[b].includes(a) ? -1 : 0);

export type Role = 'tank' | 'melee' | 'fast' | 'ranged' | 'support';
/** ★1 능력치: 체력 · 공격 · 공격 간격(틱) · 원거리인지 */
export const ROLE: Record<Role, { hp: number; atk: number; cd: number; ranged: boolean; name: string }> = {
  tank: { hp: 870, atk: 40, cd: 24, ranged: false, name: '탱커' },
  melee: { hp: 600, atk: 70, cd: 20, ranged: false, name: '근접 딜러' },
  fast: { hp: 500, atk: 45, cd: 12, ranged: false, name: '빠른 딜러' },
  ranged: { hp: 400, atk: 60, cd: 22, ranged: true, name: '원거리' },
  support: { hp: 560, atk: 48, cd: 22, ranged: true, name: '지원' },
};

export interface UnitDef { id: string; name: string; elem: Elem; kind: 'knight' | 'boss'; role: Role; skill: string; awaken: string; note: string }
const U = (id: string, name: string, elem: Elem, role: Role, skill: string, awaken: string, note: string): UnitDef =>
  ({ id, name, elem, kind: id[0] === 'k' ? 'knight' : 'boss', role, skill, awaken, note });
export const UNITS: UnitDef[] = [
  U('k_fire', '불 기사', 'fire', 'melee', '화염 베기', '피닉스 강림', '앞의 적 하나에게 큰 피해'),
  U('k_water', '물 기사', 'water', 'support', '치유의 물줄기', '대해일', '가장 약한 아군을 회복'),
  U('k_wind', '바람 기사', 'wind', 'fast', '질풍 연참', '천공의 회오리', '빠르게 네 번 벰'),
  U('k_earth', '땅 기사', 'earth', 'tank', '지진', '대지의 분노', '주변 적을 기절시킴'),
  U('k_lightning', '번개 기사', 'lightning', 'ranged', '연쇄 번개', '뇌신 강림', '적 셋에게 튀는 번개'),
  U('k_nature', '자연 기사', 'nature', 'ranged', '덩굴 화살', '숲의 분노', '적 하나를 묶음'),
  U('k_poison', '독 기사', 'poison', 'fast', '독안개', '맹독의 늪', '같은 줄의 적에게 독'),
  U('k_gravity', '중력 기사', 'gravity', 'tank', '중력장', '블랙홀', '같은 줄의 적을 느리게'),
  U('k_light', '빛 기사', 'light', 'support', '빛의 가호', '여명', '가장 약한 아군에게 보호막'),
  U('k_dark', '어둠 기사', 'dark', 'melee', '그림자 베기', '월식', '체력이 낮은 적에게 두 배'),
  U('b_slime', '킹 슬라임', 'water', 'tank', '몸통 박치기', '왕의 몸통 박치기', '쓰러지면 한 번 다시 일어남'),
  U('b_treant', '고목 트렌트', 'nature', 'tank', '뿌리 묶기', '천년의 뿌리', '스스로 회복하고 주변 적을 묶음'),
  U('b_serpent', '지하 호수의 대뱀', 'poison', 'ranged', '독 뱉기', '맹독의 숨결', '한 줄 전체에 독'),
  U('b_sphinx', '태양 스핑크스', 'fire', 'ranged', '태양 광선', '한낮의 심판', '한 줄을 꿰뚫는 광선'),
  U('b_dragon', '서리 드래곤', 'wind', 'ranged', '서리 숨결', '눈보라', '앞의 적을 얼림'),
  U('b_fallen', '타락한 원소 기사', 'dark', 'melee', '타락의 일격', '멸망의 일격', '체력이 낮을수록 공격이 오름'),
  U('b_tower', '탑의 주인', 'earth', 'tank', '내려찍기', '탑의 심판', '주변 적을 기절시킴'),
  U('b_giant', '결정을 삼킨 거인', 'lightning', 'melee', '방전', '결정 폭풍', '모든 적에게 피해'),
  U('b_guardian', '정령성의 수호 거신', 'light', 'support', '수호의 빛', '성역', '아군 모두에게 보호막'),
  U('b_sky', '천공의 군주', 'gravity', 'support', '추락', '천공의 심판', '맨 뒤의 적을 끌어와 기절'),
];
export const UNIT: Record<string, UnitDef> = Object.fromEntries(UNITS.map((u) => [u.id, u]));
export const UNIT_IDS = UNITS.map((u) => u.id);
export const STARTERS = ['k_fire', 'k_water', 'k_wind', 'k_earth', 'b_slime'];
/** 원소의 짝 (기사 + 보스) */
export const PAIR: Record<Elem, [string, string]> = Object.fromEntries(ELEMS.map((e) =>
  [e, [UNITS.find((u) => u.elem === e && u.kind === 'knight')!.id, UNITS.find((u) => u.elem === e && u.kind === 'boss')!.id]])) as Record<Elem, [string, string]>;
export const PAIR_NOTE: Record<Elem, string> = {
  fire: '공격에 화상', water: '5초마다 가장 약한 아군 회복', wind: '공격 속도 +20%', earth: '받는 피해 −15%', lightning: '공격이 20% 확률로 옆 적에게 튐',
  nature: '최대 체력 +20%', poison: '공격에 독', gravity: '적의 이동 · 공격 속도 −15%', light: '전투 시작 때 보호막', dark: '적을 쓰러뜨릴 때마다 공격 +10%',
};

export interface BoostDef { id: string; name: string; note: string; icon: string }
export const BOOSTS: BoostDef[] = [
  { id: 'elem', name: '원소의 축복', note: '유닛 공격 +25%', icon: 'el' },
  { id: 'mana', name: '넘치는 마나', note: '라운드마다 마나 +4', icon: 'orb' },
  { id: 'lucky', name: '행운 합성', note: '합칠 때 20% 확률로 ★ 하나 더', icon: 'star' },
  { id: 'choose', name: '골라 소환', note: '소환할 때 둘 중 하나를 고름', icon: 'party' },
  { id: 'reinforce', name: '지원군', note: '바로 ★★ 유닛 하나 소환', icon: 'guild' },
  { id: 'front', name: '단단한 앞줄', note: '앞줄 유닛 체력 +30%', icon: 'stat_vit' },
  { id: 'back', name: '날카로운 뒷줄', note: '뒷줄 유닛 공격 +25%', icon: 'stat_str' },
  { id: 'first', name: '선제 기술', note: '전투 시작 때 기술 게이지 50%', icon: 'skill' },
  { id: 'haste', name: '기술 가속', note: '기술 게이지가 30% 빨리 참', icon: 'exp' },
  { id: 'leech', name: '흡수', note: '준 피해의 10%만큼 회복', icon: 'ghost' },
  { id: 'affinity', name: '상성 강화', note: '유리한 상성 피해 +35%', icon: 'goal' },
  { id: 'last', name: '최후의 저항', note: '♥ 1개일 때 공격 · 체력 +20%', icon: 'trophy' },
];
export const BOOST: Record<string, BoostDef> = Object.fromEntries(BOOSTS.map((b) => [b.id, b]));

/** 판과 전투의 숫자 */
export const K = {
  hearts: 3, rounds: 5, deck: 5, cells: 9, maxStar: 4,
  manaBase: 10, manaRound: 2, summonCost: 2, boostMana: 4, boostRound: 2, luckyPct: 20,
  tps: 20, battleTicks: 600, hopTicks: 8, speed: 6, meleeRange: 70,
  gaugeHit: 20, gaugeHurt: 10, edgeUp: 20, edgeDown: 20, affinityUp: 35,
  /** 칸 효과: 가운데 칸 체력 +% · 같은 줄에 같은 원소가 또 있으면 공격 +% */
  centerCell: 4, centerHp: 15, rowAtk: 10,
  /** 역전: 라운드를 진 쪽이 다음 라운드에 더 받는 마나 */
  comeback: 2,
  /** 지휘(응원): 라운드마다 한 번, 내 유닛 모두 체력 +% · 기술 게이지 +. AI 는 cmdFrom ~ cmdFrom + cmdSpan 틱 사이에 쓴다 */
  cmdHeal: 12, cmdGauge: 30, cmdFrom: 120, cmdSpan: 240,
  /** 도전의 탑: 단계마다 상대 마나 +1 (towerCap 까지) */
  towerCap: 15, towerMax: 99,
  /** 숙련: 그 유닛으로 이긴 판 수마다 동 · 은 · 금 */
  mastery: [5, 15, 30],
  /** 누적 승리 수마다 유닛 고르기 한 번 (PRD '고르기 기회') */
  pickWins: [1, 2, 3, 5, 7, 10, 13, 17, 21, 26, 31, 38, 46, 55, 64],
  /** AI 난이도: 라운드마다 더 받는 마나 · 마나를 남기는 확률(%) · 자리를 잡는지 */
  ai: {
    easy: { mana: -2, waste: 30, place: false, cmd: false }, normal: { mana: 0, waste: 0, place: true, cmd: true }, hard: { mana: 2, waste: 0, place: true, cmd: true },
    saved: { mana: 0, waste: 0, place: true, cmd: true }, friend: { mana: 0, waste: 0, place: true, cmd: true }, tower: { mana: 0, waste: 0, place: true, cmd: true },
  },
} as const;
export type OppKind = 'easy' | 'normal' | 'hard' | 'saved' | 'friend' | 'tower';
export const OPP_KINDS: OppKind[] = ['easy', 'normal', 'hard', 'saved', 'friend', 'tower'];
/** 별마다 2배 (곱셈으로만) */
export const starMul = (star: number): number => { let m = 1; for (let i = 1; i < star; i++) m *= 2; return m; };
export const isDeck = (d: unknown): d is string[] =>
  Array.isArray(d) && d.length === K.deck && d.every((x) => typeof x === 'string' && !!UNIT[x]) && new Set(d).size === K.deck;
