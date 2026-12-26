/**
 * 엘리멘탈 던전의 숫자와 이름 (games/edungeon/PRD.md). 능력치 · 드롭 확률 · 몬스터 배치는 모두 여기에만 있다.
 * 화면 · 테스트 모드 · 서버(edungeon-action)가 같이 쓴다. 시작값이며, 고친 뒤에는 games/edungeon/scripts/bot.ts 로 난이도를 다시 잰다.
 */
export type Elem = 'fire' | 'water' | 'wind' | 'earth';
export const ELEMS: Elem[] = ['fire', 'water', 'wind', 'earth'];
export const ELEM_NAME: Record<Elem, string> = { fire: '불', water: '물', wind: '바람', earth: '땅' };
/** 강한 상대 (games/hduel/PRD.md 상성표에서 이 게임에 나오는 네 원소) */
export const BEATS: Record<Elem, Elem> = { fire: 'wind', water: 'fire', wind: 'earth', earth: 'water' };
/** 상성 배율: 유리 +20%, 불리 −20% */
export const elemMul = (a: Elem, d: Elem): number => (BEATS[a] === d ? 1.2 : BEATS[d] === a ? 0.8 : 1);

export const K = {
  maxLv: 99, bag: 40, stash: 100, maxEnh: 10, maxRank: 25, branchRank: 5,
  potions: 3, potionHeal: 0.4, orbHeal: 0.15, manaPerHit: 3, maxMp: 100,
  dropMob: 8, dropElite: 60, pity: 200,
  floors: 10, abyssSec: 240, minRunMs: 25_000, coinMs: 60_000, coinKills: 10,
  /** 지역을 깰 때마다 오르는 최고 레벨 */
  capByRegion: [30, 50, 75, 99, 99],
} as const;

/** 레벨 하나의 크기: 몬스터 · 장비 · 기사가 같은 곡선을 탄다 */
export function curve(l: number): number {
  let g = 1;
  for (let i = 1; i < l; i++) g *= 1.055;
  return g * (1 + 0.05 * (l - 1));
}

// ── 난이도 ──
export const DIFFS = [
  { name: '보통', lv: 0, hp: 1, atk: 1, find: 1, gold: 1 },
  { name: '악몽', lv: 30, hp: 1.15, atk: 1.1, find: 1.6, gold: 1.3 },
  { name: '지옥', lv: 60, hp: 1.3, atk: 1.2, find: 2.4, gold: 1.7 },
] as const;
export const monsterLevel = (region: number, floor: number, diff: number): number => 1 + region * 10 + (floor - 1) + DIFFS[diff].lv;
export const abyssLevel = (depth: number): number => 10 + depth * 2;

// ── 몬스터 ──
/** 돌격형 · 원거리형 · 방패형 · 자폭형 · 보스 */
export type Role = 'rush' | 'shoot' | 'shield' | 'bomb' | 'boss';
export const ROLES: Role[] = ['rush', 'shoot', 'shield', 'bomb'];
export interface MobStat { hp: number; atk: number; speed: number; r: number; xp: number }
export const MOB: Record<Role, MobStat> = {
  rush: { hp: 1, atk: 1, speed: 3.6, r: 0.42, xp: 1 },
  shoot: { hp: 0.8, atk: 0.9, speed: 2.6, r: 0.42, xp: 1.2 },
  shield: { hp: 2.4, atk: 1.3, speed: 2.1, r: 0.55, xp: 2 },
  bomb: { hp: 0.6, atk: 2.6, speed: 4.1, r: 0.38, xp: 1.1 },
  boss: { hp: 95, atk: 2.4, speed: 2.4, r: 1.5, xp: 40 },
};
export const PACK: Record<Exclude<Role, 'boss'>, [number, number]> = { rush: [8, 12], shoot: [3, 5], shield: [1, 2], bomb: [2, 4] };
/** 정예: 1 빠름 · 2 단단함 · 3 원소 폭발 */
export const TRAITS = ['', '빠름', '단단함', '원소 폭발'] as const;
export const ELITE = { hp: 7, atk: 1.5, xp: 8, scale: 1.5 } as const;
/** 장비 칸이 차고 기술 등급이 오르는 만큼 몬스터도 따라 는다 (1레벨은 무기 · 갑옷뿐이라 약하게) */
export const mobHpRamp = (lv: number): number => 1 + Math.min(2.2, 0.22 * (lv - 1)) + 0.03 * lv;
export const mobAtkRamp = (lv: number): number => 1 + Math.min(1, 0.1 * (lv - 1)) + 0.01 * lv;
/** 몬스터 기본값 × curve(레벨) */
export const BASE = { mobHp: 60, mobAtk: 3.3, gold: 3, xp: 10, heroAtk: 9, heroHp: 105 } as const;

/** 보스의 큰 공격: 내려찍기(원) · 광선(긴 네모) · 고리 · 부채꼴 · 여러 곳 낙하 · 부하 부르기 */
export type BossMove = 'slam' | 'beam' | 'ring' | 'cone' | 'rain' | 'call';
export interface Region {
  id: string; name: string; elem: Elem; mobs: [string, string, string, string]; boss: string;
  /** 앞 절반 · 뒤 절반(체력 50% 아래)의 공격 순서 */
  moves: [BossMove[], BossMove[]];
  intro: string; outro: string; set: string;
}
export const REGIONS: Region[] = [
  { id: 'fire', name: '불타는 심연', elem: 'fire', mobs: ['화염 멧돼지', '화염 도마뱀', '용암 슬라임', '불꽃 임프'], boss: '태양 스핑크스',
    moves: [['beam', 'slam', 'cone'], ['beam', 'rain', 'cone', 'beam', 'ring']], set: '타오르는 맹세',
    intro: '봉인이 갈라지고 땅 밑에서 불길이 치솟았다. 원소 기사는 심연의 첫 문을 연다.', outro: '스핑크스가 재로 흩어지자, 더 깊은 곳에서 물소리가 들려왔다.' },
  { id: 'water', name: '가라앉은 심연', elem: 'water', mobs: ['슬라임', '물방울 정령', '거품 소라게', '가시 복어'], boss: '킹 슬라임',
    moves: [['slam', 'call', 'ring'], ['slam', 'slam', 'rain', 'call', 'ring']], set: '깊은 물의 숨결',
    intro: '불길이 꺼진 자리에 검은 물이 차올랐다. 가라앉은 성에 무언가 살아 있다.', outro: '왕관이 물 밑으로 가라앉고, 차가운 바람이 길을 열었다.' },
  { id: 'wind', name: '몰아치는 심연', elem: 'wind', mobs: ['눈 늑대', '바람 정령', '얼음 골렘', '뿔토끼'], boss: '서리 드래곤',
    moves: [['cone', 'beam', 'slam'], ['cone', 'rain', 'beam', 'ring', 'cone']], set: '폭풍의 발걸음',
    intro: '눈보라가 그치지 않는 골짜기. 바람은 산 자의 이름을 부른다.', outro: '용의 숨이 멎자 눈이 그쳤다. 이제 땅의 가장 깊은 곳만 남았다.' },
  { id: 'earth', name: '무너진 심연', elem: 'earth', mobs: ['멧돼지', '모래 도마뱀', '수호 갑옷', '버섯 요정'], boss: '탑의 주인',
    moves: [['slam', 'ring', 'beam'], ['ring', 'slam', 'rain', 'call', 'beam', 'ring']], set: '흔들리지 않는 땅',
    intro: '심연의 바닥에는 무너진 탑이 거꾸로 박혀 있었다. 그 주인은 아직 깨어 있다.', outro: '탑의 주인이 무릎을 꿇었다. 그러나 심연은 끝이 없다.' },
];

// ── 기사와 기술 ──
/** 갈래가 바꾸는 값: 배율(피해 m · 넓이 r · 재사용 cd · 지속 dur · 마력 mp)과 더하는 값(때리는 수 hits · 기절 초 stun · 회복 heal) */
export interface Branch { n: string; d: string; m?: number; r?: number; cd?: number; dur?: number; mp?: number; hits?: number; stun?: number; heal?: number }
/** 모양: combo 기본 3연타 · dash 돌진 · zone 바닥 지속 · nova 주변 폭발 · shots 날리기 · storm 몸 둘레 지속 · jet 앞으로 긴 줄기 · guard 보호막 */
export type Shape = 'combo' | 'dash' | 'zone' | 'nova' | 'shots' | 'storm' | 'jet' | 'guard';
export interface Skill {
  id: string; n: string; d: string; shape: Shape; cd: number; mp: number; m: number; r: number;
  dur?: number; hits?: number; stun?: number; heal?: number; pull?: boolean;
  br: [Branch, Branch];
}
export interface Knight {
  elem: Elem; name: string; role: string; atk: number; hp: number; aspd: number; speed: number;
  /** 원소 상태: 불 화상(지속 피해) · 물 젖음(느려짐) · 바람 표식(받는 피해) · 땅 균열(주는 피해 감소) */
  status: { n: string; sec: number }; skills: [Skill, Skill, Skill, Skill];
}
export const KNIGHTS: Record<Elem, Knight> = {
  fire: { elem: 'fire', name: '불 기사', role: '한 방 딜러', atk: 1, hp: 1, aspd: 1, speed: 5.2, status: { n: '화상', sec: 3 }, skills: [
    { id: 'basic', n: '불꽃 3연타', d: '앞쪽을 부채꼴로 세 번 벤다. 세 번째는 밀어낸다', shape: 'combo', cd: 0, mp: 0, m: 1, r: 2.5, br: [
      { n: '넓은 칼날', d: '범위 +25%', r: 1.25 }, { n: '묵직한 끝', d: '피해 +15%', m: 1.15 }] },
    { id: 'flame_slash', n: '화염 베기', d: '돌진하며 지나간 적에게 화상을 입힌다', shape: 'dash', cd: 4, mp: 15, m: 2.2, r: 1.5, dur: 5, br: [
      { n: '긴 질주', d: '돌진 거리 +40%', dur: 1.4 }, { n: '타는 칼날', d: '피해 +30%', m: 1.3 }] },
    { id: 'flame_storm', n: '불꽃 폭풍', d: '적이 모인 자리를 2초 동안 태운다', shape: 'zone', cd: 8, mp: 25, m: 0.75, r: 2.8, dur: 2, hits: 8, br: [
      { n: '큰 불길', d: '범위 +30%', r: 1.3 }, { n: '꺼지지 않는 불', d: '지속 시간 +50%', dur: 1.5 }] },
    { id: 'phoenix_descent', n: '피닉스 강림', d: '주변 전체 피해. 화상에 걸린 적은 두 배', shape: 'nova', cd: 20, mp: 40, m: 5.5, r: 5.5, br: [
      { n: '되살아나는 불새', d: '체력 20% 회복', heal: 0.2 }, { n: '잦은 강림', d: '재사용 시간 −25%', cd: 0.75 }] },
  ] },
  water: { elem: 'water', name: '물 기사', role: '회복', atk: 0.88, hp: 1.12, aspd: 1, speed: 5.1, status: { n: '젖음', sec: 3 }, skills: [
    { id: 'basic', n: '물결 3연타', d: '창으로 앞쪽을 세 번 친다. 세 번째는 밀어낸다', shape: 'combo', cd: 0, mp: 0, m: 1, r: 2.8, br: [
      { n: '긴 창', d: '범위 +25%', r: 1.25 }, { n: '날카로운 물', d: '피해 +15%', m: 1.15 }] },
    { id: 'healing_stream', n: '치유의 물줄기', d: '앞으로 물줄기를 쏘고 체력을 회복한다', shape: 'jet', cd: 7, mp: 15, m: 2.2, r: 1.3, dur: 7, heal: 0.12, br: [
      { n: '맑은 샘', d: '회복 +8%', heal: 0.08 }, { n: '거센 물살', d: '피해 +40%', m: 1.4 }] },
    { id: 'whirlpool', n: '소용돌이', d: '적을 가운데로 끌어모으며 친다', shape: 'zone', cd: 9, mp: 25, m: 0.65, r: 3.4, dur: 2.5, hits: 10, pull: true, br: [
      { n: '깊은 소용돌이', d: '범위 +25%', r: 1.25 }, { n: '휘몰아침', d: '피해 +30%', m: 1.3 }] },
    { id: 'great_deluge', n: '대해일', d: '주변 전체를 쓸고 체력을 회복한다', shape: 'nova', cd: 20, mp: 40, m: 5, r: 6, heal: 0.2, br: [
      { n: '생명의 바다', d: '회복 +15%', heal: 0.15 }, { n: '해일 파도', d: '피해 +30%', m: 1.3 }] },
  ] },
  wind: { elem: 'wind', name: '바람 기사', role: '빠른 딜러', atk: 0.8, hp: 0.9, aspd: 1.3, speed: 5.7, status: { n: '표식', sec: 4 }, skills: [
    { id: 'basic', n: '쌍검 3연타', d: '쌍검으로 빠르게 세 번 벤다. 세 번째는 밀어낸다', shape: 'combo', cd: 0, mp: 0, m: 1, r: 2.4, br: [
      { n: '바람 칼날', d: '범위 +25%', r: 1.25 }, { n: '날 선 쌍검', d: '피해 +15%', m: 1.15 }] },
    { id: 'gale_combo', n: '질풍 연참', d: '돌진하며 네 번 벤다', shape: 'dash', cd: 4, mp: 15, m: 0.75, r: 1.6, dur: 5.5, hits: 4, br: [
      { n: '여섯 번 베기', d: '때리는 수 +2', hits: 2 }, { n: '숨 돌릴 틈 없이', d: '재사용 시간 −25%', cd: 0.75 }] },
    { id: 'storm_blades', n: '폭풍 칼날', d: '꿰뚫는 바람 칼날을 부채꼴로 날린다', shape: 'shots', cd: 7, mp: 25, m: 1.9, r: 0.8, dur: 9, hits: 5, br: [
      { n: '더 많은 칼날', d: '칼날 +2', hits: 2 }, { n: '예리한 바람', d: '피해 +30%', m: 1.3 }] },
    { id: 'sky_tempest', n: '천공의 회오리', d: '몸 둘레에 회오리를 일으켜 움직이며 벤다', shape: 'storm', cd: 20, mp: 40, m: 0.75, r: 3.4, dur: 4, hits: 16, br: [
      { n: '거대한 회오리', d: '범위 +25%', r: 1.25 }, { n: '긴 회오리', d: '지속 시간 +40%', dur: 1.4 }] },
  ] },
  earth: { elem: 'earth', name: '땅 기사', role: '앞에서 버티기', atk: 0.95, hp: 1.3, aspd: 0.88, speed: 4.9, status: { n: '균열', sec: 4 }, skills: [
    { id: 'basic', n: '망치 3연타', d: '망치를 세 번 휘두른다. 세 번째는 크게 밀어낸다', shape: 'combo', cd: 0, mp: 0, m: 1.1, r: 2.5, br: [
      { n: '큰 망치', d: '범위 +25%', r: 1.25 }, { n: '무거운 망치', d: '피해 +15%', m: 1.15 }] },
    { id: 'quake', n: '지진', d: '주변을 내려쳐 적을 기절시킨다', shape: 'nova', cd: 6, mp: 15, m: 2, r: 3.4, stun: 1.2, br: [
      { n: '긴 여진', d: '기절 +0.8초', stun: 0.8 }, { n: '넓은 균열', d: '범위 +30%', r: 1.3 }] },
    { id: 'guardian_wall', n: '수호의 방벽', d: '보호막을 두르고 주변을 밀어낸다', shape: 'guard', cd: 12, mp: 25, m: 1.8, r: 3, dur: 6, heal: 0.25, br: [
      { n: '두꺼운 방벽', d: '보호막 +15%', heal: 0.15 }, { n: '가시 방벽', d: '피해 두 배', m: 2 }] },
    { id: 'gaia_wrath', n: '대지의 분노', d: '땅을 갈라 주변 전체를 기절시킨다', shape: 'nova', cd: 20, mp: 40, m: 5, r: 5.8, stun: 1.8, br: [
      { n: '갈라진 대지', d: '피해 +30%', m: 1.3 }, { n: '잦은 분노', d: '재사용 시간 −25%', cd: 0.75 }] },
  ] },
};
/** 기술 등급 하나마다 피해 +6% */
export const rankMul = (rank: number): number => 1 + 0.06 * rank;

// ── 장비 ──
export const GRADES = [
  { n: '일반', c: '#e8e4da', pct: 60, opts: 0, mul: 1, sockets: 0 },
  { n: '고급', c: '#6fdc7c', pct: 25, opts: 1, mul: 1.12, sockets: 0 },
  { n: '희귀', c: '#5aa9ff', pct: 11, opts: 2, mul: 1.26, sockets: 1 },
  { n: '영웅', c: '#c583ff', pct: 3.5, opts: 3, mul: 1.42, sockets: 1 },
  { n: '전설', c: '#ff9d3c', pct: 0.5, opts: 4, mul: 1.6, sockets: 2 },
] as const;
export type SlotId = 'weapon' | 'off' | 'helm' | 'armor' | 'gloves' | 'belt' | 'boots' | 'neck' | 'ring';
export const SLOTS: { id: SlotId; n: string; atk: number; hp: number }[] = [
  { id: 'weapon', n: '무기', atk: 1, hp: 0 }, { id: 'off', n: '보조 무기', atk: 0.3, hp: 0.15 },
  { id: 'helm', n: '투구', atk: 0, hp: 0.3 }, { id: 'armor', n: '갑옷', atk: 0, hp: 0.5 },
  { id: 'gloves', n: '장갑', atk: 0.25, hp: 0 }, { id: 'belt', n: '허리띠', atk: 0, hp: 0.25 },
  { id: 'boots', n: '신발', atk: 0, hp: 0.25 }, { id: 'neck', n: '목걸이', atk: 0.2, hp: 0 }, { id: 'ring', n: '반지', atk: 0.12, hp: 0 },
];
/** 끼우는 칸 (반지는 둘) */
export const WEAR: { key: string; slot: SlotId }[] = [
  ...SLOTS.filter((s) => s.id !== 'ring').map((s) => ({ key: s.id as string, slot: s.id })), { key: 'ring1', slot: 'ring' }, { key: 'ring2', slot: 'ring' },
];
export type OptId = 'atk' | 'crit' | 'cdmg' | 'hp' | 'speed' | 'status' | 'cdr' | 'skill' | 'mana' | 'gold' | 'dr';
/** 옵션: 값 범위(%)는 [가장 낮음, 가장 높음] */
export const OPTS: Record<OptId, { n: string; v: [number, number] }> = {
  atk: { n: '공격력', v: [4, 10] }, crit: { n: '치명타 확률', v: [2, 5] }, cdmg: { n: '치명타 피해', v: [6, 15] }, hp: { n: '최대 체력', v: [4, 10] },
  speed: { n: '이동 속도', v: [2, 4] }, status: { n: '상태 이상 시간', v: [8, 20] }, cdr: { n: '재사용 시간 감소', v: [2, 5] }, skill: { n: '스킬 피해', v: [5, 12] },
  mana: { n: '마력 회복', v: [6, 15] }, gold: { n: '골드 획득', v: [8, 20] }, dr: { n: '받는 피해 감소', v: [1, 3] },
};
export const OPT_IDS = Object.keys(OPTS) as OptId[];
/** 전설 고유 효과: 칸마다 하나 */
export const UNIQUE: Record<SlotId, { n: string; d: string }> = {
  weapon: { n: '꺼지지 않는 검', d: '첫 번째 스킬이 지나간 자리에 원소가 남아 적을 태운다' },
  off: { n: '둥근 달의 방패', d: '세 번째 공격이 몸 둘레 전체를 벤다' },
  helm: { n: '사냥꾼의 투구', d: '상태 이상에 걸린 적에게 주는 피해 +25%' },
  armor: { n: '마지막 보루', d: '체력이 30% 아래면 받는 피해 −40%' },
  gloves: { n: '연쇄의 손길', d: '적을 처치하면 20% 확률로 폭발한다' },
  belt: { n: '용의 허리띠', d: '물약을 마시면 6초 동안 공격력 +30%' },
  boots: { n: '바람걸음', d: '적을 처치하면 2초 동안 이동 속도 +25%' },
  neck: { n: '심연의 눈', d: '두 번째 스킬의 범위 +40%' },
  ring: { n: '모래시계 반지', d: '치명타가 스킬 재사용 시간을 0.2초 줄인다' },
};
/** 세트: 영웅 이상의 방어구 · 장신구에서 나온다 (REGIONS 순서) */
export const SETS: { d2: string; d4: string }[] = [
  { d2: '스킬 피해 +15%', d4: '상태 이상의 피해 두 배' },
  { d2: '최대 체력 +15%', d4: '적중할 때마다 체력 0.4% 회복' },
  { d2: '이동 속도 +8%', d4: '공격 속도 +20%' },
  { d2: '받는 피해 −10%', d4: '세 번째 공격이 충격파를 일으킨다' },
];
export const SET_SLOTS: SlotId[] = ['helm', 'armor', 'gloves', 'belt', 'boots', 'neck'];
export const SET_PCT = 40;

// ── 보석 ── 열쇠 = '<원소><단계>' (fire1 … earth5). 셋을 합치면 다음 단계
export const GEM_MAX = 5;
export const GEM_V = [0, 3, 5, 8, 12, 18];
export const GEM_OPT: Record<Elem, OptId> = { fire: 'atk', water: 'hp', wind: 'cdmg', earth: 'dr' };
/** 받는 피해 감소는 값이 세서 3분의 1 */
export const gemValue = (e: Elem, lv: number): number => (e === 'earth' ? Math.ceil(GEM_V[lv] / 3) : e === 'wind' ? GEM_V[lv] * 1.5 : GEM_V[lv]);
export const GEM_NAME: Record<Elem, string> = { fire: '불의 보석', water: '물의 보석', wind: '바람의 보석', earth: '땅의 보석' };

// ── 현상금 ── 새벽 5시(한국 시간)에 바뀌고 하루 셋
export type BountyId = 'kill' | 'elite' | 'floor' | 'boss' | 'pure' | 'fast';
export const BOUNTIES: { id: BountyId; n: string; goal: number }[] = [
  { id: 'kill', n: '몬스터 300마리 처치', goal: 300 }, { id: 'elite', n: '정예 5마리 처치', goal: 5 }, { id: 'floor', n: '던전 3층 클리어', goal: 3 },
  { id: 'boss', n: '보스 1마리 처치', goal: 1 }, { id: 'pure', n: '물약 없이 1층 클리어', goal: 1 }, { id: 'fast', n: '3분 안에 1층 클리어', goal: 1 },
];
