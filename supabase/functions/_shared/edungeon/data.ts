/**
 * 엘리멘탈 나이츠: 원소의 심연의 숫자와 이름 (games/edungeon/PRD.md). 능력치 · 드롭 확률 · 몬스터 배치는 모두 여기에만 있다.
 * 화면 · 테스트 모드 · 서버(edungeon-action)가 같이 쓴다. 시작값이며, 고친 뒤에는 games/edungeon/scripts/bot.ts 로 난이도를 다시 잰다.
 */
/** 지역 · 보석의 네 원소 */
export type Core = 'fire' | 'water' | 'wind' | 'earth';
/** 직업의 원소: 기사 넷 + 번개 궁수 + 어둠 법사 */
export type Elem = Core | 'lightning' | 'dark';
export const CORE: Core[] = ['fire', 'water', 'wind', 'earth'];
/** 직업의 차례. 무기 번호(gear.ts)와 열리는 차례가 여기에 걸려 있다: 새것은 맨 뒤에 */
export const ELEMS: Elem[] = [...CORE, 'lightning', 'dark'];
export const ELEM_NAME: Record<Elem, string> = { fire: '불', water: '물', wind: '바람', earth: '땅', lightning: '번개', dark: '어둠' };
export type Sex = 'm' | 'f';
/** 강한 상대 (games/hduel/PRD.md 상성표에서 이 게임에 나오는 원소) */
export const BEATS: Record<Elem, Elem[]> = { fire: ['wind'], water: ['fire', 'dark'], wind: ['earth'], earth: ['water', 'lightning'], lightning: ['water'], dark: ['fire'] };
/** 상성 배율: 유리 +20%, 불리 −20% */
export const elemMul = (a: Elem, d: Elem): number => (BEATS[a].includes(d) ? 1.2 : BEATS[d].includes(a) ? 0.8 : 1);

export const K = {
  maxLv: 99, bag: 25, /** 캐릭터끼리 함께 쓰는 창고 */ stash: 25, /** 캐릭터 칸 */ slots: 6, /** 넷째 스킬 칸이 열리는 레벨 */ slot4: 15, maxEnh: 10,
  potions: 3, potionHeal: 0.4, /** 마나 물약: 개수 · 채우는 양 */ manas: 3, manaHeal: 50, orbHeal: 0.15, manaPerHit: 3, maxMp: 100,
  dropMob: 4, dropElite: 45, /** 떨어지는 수를 줄인 만큼 희귀 이상은 조금 더 잘 나온다 */ dropFind: 1.6, pity: 200, /** 이야기 층은 길고 몬스터가 많아 한 마리의 몫(경험치 · 골드 · 드롭)을 줄인다 */ thin: 0.52,
  floors: 5, abyssSec: 240, minRunMs: 8_000, coinMs: 60_000, coinKills: 10,
} as const;

/** 레벨 하나의 크기: 몬스터 · 장비 · 기사가 같은 곡선을 탄다 */
export function curve(l: number): number {
  let g = 1;
  for (let i = 1; i < l; i++) g *= 1.055;
  return g * (1 + 0.05 * (l - 1));
}

// ── 장비의 단계 ── 디아블로 2 처럼: 종류마다 바탕 장비가 다섯(지역마다 하나) 있고, 바탕마다 세 등급이 있다 —
// 보통에서 나오는 기본, 악몽에서 나오는 상급, 지옥에서 나오는 정예. 등급마다 이름이 따로 있다 (gear.ts BASES: 무쇠 검 → 강철 장검 → 유성검).
// 기본 수치는 바탕 × 등급마다 정해져 있다 (레벨마다 오르지 않는다). 그래서 단계는 열다섯: 등급 × 5 + 지역.
// 장비의 레벨(Item.l)은 그대로 저장하고 단계는 여기서 읽는다: 저장된 장비를 고칠 필요가 없고, 어디서 나왔는지도 남는다
export const TIER3 = ['기본', '상급', '정예'] as const;
/** [그 단계가 시작하는 레벨, 기본 수치 · 값을 정하는 레벨]. 악몽 · 지옥의 수치 레벨은 다섯 층(+0 … +4) 가운데 보스 쪽 (보스가 단계의 맨 위 레벨이라 한가운데로 두면 버겁다).
 *  보통은 7 · 12 · 17 · 22 · 28: 한 단계 위의 일반이 지금 단계의 전설(×1.6)을 넘지 않는 가장 낮은 값 — 다섯 레벨 차이면 ×1.5 쯤, 여섯이면 22 레벨부터 ×1.6 아래 */
const TIER_AT: [number, number][] = [];
/** 난이도의 첫 레벨: 보통 1~30 · 악몽 31~55 · 지옥 56~80 (주인 요청 2026-12-27: 디아블로 2 의 빠르기) */
const DIFF_LV = [1, 31, 56] as const;
/** 보통: 층의 자리(0 … 49: 지역 × 10 + (층 − 1) × 2, 보스는 하나 더)를 1 … 30 으로. 악몽 · 지옥: 지역마다 다섯 레벨, 한 층에 하나씩 */
const lvAt = (diff: number, x: number): number => (diff ? DIFF_LV[diff] + Math.floor(x / 10) * 5 + Math.min(4, (x % 10) >> 1) : 1 + Math.round((x * 29) / 49));
// 난이도마다 지역 하나에 한 단계
[7, 12, 17, 22, 28].forEach((v, r) => TIER_AT.push([lvAt(0, r * 10), v]));
for (let d = 1; d < 3; d++) for (let r = 0; r < 5; r++) TIER_AT.push([lvAt(d, r * 10), lvAt(d, r * 10) + 3]);
/** 레벨을 낮추기 전(저장 2판까지)의 장비 레벨을 같은 단계의 지금 레벨로 */
export const oldItemLv = (l: number): number => TIER_AT[l <= 50 ? Math.floor((l - 1) / 10) : 5 + Math.min(9, Math.floor((l - 51) / 5))][0];
/** 0부터: 등급 × 5 + 지역 */
export const tierOf = (l: number): number => { let t = 0; while (t < TIER_AT.length - 1 && TIER_AT[t + 1][0] <= l) t++; return t; };
/** 그 단계의 마지막 레벨 · 첫 레벨 */
export const tierTop = (t: number): number => (TIER_AT[t + 1]?.[0] ?? 101) - 1;
export const tierStart = (t: number): number => TIER_AT[t][0];
/** 등급: 0 기본 · 1 상급 · 2 정예 */
export const tier3 = (l: number): number => Math.floor(tierOf(l) / 5);
export const tierLv = (l: number): number => TIER_AT[tierOf(l)][1];
/** 필요 능력치를 정하는 레벨: 단계의 첫 레벨 (그 단계가 처음 나오는 층의 레벨로도 낄 수 있게) */
export const tierFrom = (l: number): number => TIER_AT[tierOf(l)][0];

// ── 난이도 ──
export const DIFFS = [
  { name: '보통', hp: 1, atk: 1, find: 1, gold: 1 },
  { name: '악몽', hp: 1.55, atk: 1.45, find: 1.6, gold: 1.3 },
  { name: '지옥', hp: 1.9, atk: 1.8, find: 2.4, gold: 1.7 },
] as const;
/** 보통 1~30 · 악몽 31~55 · 지옥 56~80. 99레벨은 그 뒤 끝없는 심연에서 */
export const monsterLevel = (region: number, floor: number, diff: number): number => lvAt(diff, region * 10 + (floor - 1) * 2 + (floor === K.floors ? 1 : 0));
/** 첫 지역을 깬 레벨에서 시작해 25층쯤이 악몽 가운데, 56층이 지옥 끝 */
export const abyssLevel = (depth: number): number => 7 + Math.round(depth * 1.3);
/** 그 레벨에서 나오는 보석의 등급 (1 … 3): 보통 뒤쪽부터 2, 악몽 뒤쪽부터 3 */
export const gemRank = (lv: number): number => 1 + (lv >= 21 ? 1 : 0) + (lv >= 50 ? 1 : 0);

// ── 몬스터 ──
/** 돌격형 · 원거리형 · 방패형 · 자폭형 · 보물 고블린(때리지 않고 달아난다) · 보스 */
export type Role = 'rush' | 'shoot' | 'shield' | 'bomb' | 'goblin' | 'boss';
export const ROLES: Role[] = ['rush', 'shoot', 'shield', 'bomb'];
export interface MobStat { hp: number; atk: number; speed: number; r: number; xp: number }
export const MOB: Record<Role, MobStat> = {
  rush: { hp: 1, atk: 1, speed: 3.6, r: 0.42, xp: 1 },
  shoot: { hp: 0.8, atk: 0.9, speed: 2.6, r: 0.42, xp: 1.2 },
  shield: { hp: 2.4, atk: 1.3, speed: 2.1, r: 0.55, xp: 2 },
  bomb: { hp: 0.6, atk: 2.6, speed: 4.1, r: 0.38, xp: 1.1 },
  goblin: { hp: 9, atk: 0, speed: 4.5, r: 0.42, xp: 12 },
  boss: { hp: 78, atk: 2.1, speed: 2.4, r: 1.5, xp: 40 },
};
export const PACK: Record<Exclude<Role, 'boss' | 'goblin'>, [number, number]> = { rush: [6, 10], shoot: [3, 5], shield: [1, 2], bomb: [2, 4] };
/** 정예: 1 빠름 · 2 단단함 · 3 원소 폭발 */
/** 정예의 종류 (차례가 저장된 판의 층을 정한다: 뒤에만 더한다) */
export const TRAITS = ['', '빠름', '단단함', '원소 폭발', '지휘관', '흡혈', '소환사', '순간이동', '분열', '탄막'] as const;
export const ELITE = { hp: 7, atk: 1.5, xp: 8, scale: 1.5 } as const;
/** 장비 칸이 차고 기술 등급이 오르는 만큼 몬스터도 따라 는다 (1레벨은 무기 · 갑옷뿐이라 약하게) */
export const mobHpRamp = (lv: number): number => (1 + Math.min(2.2, 0.22 * (lv - 1)) + 0.03 * lv) * late(lv, 0.014);
export const mobAtkRamp = (lv: number): number => (1 + Math.min(1, 0.1 * (lv - 1)) + 0.01 * lv) * late(lv, 0.012) * Math.min(1, 0.46 + 0.09 * (lv - 1));
/** 능력치 · 스킬 트리 · 세트가 쌓이는 만큼 (15레벨부터). 처음 네 층은 스킬이 하나뿐이라 약하게 때린다 */
const late = (lv: number, k: number): number => 1 + k * Math.max(0, lv - 15);
/** 몬스터 기본값 × curve(레벨) */
export const BASE = { mobHp: 60, mobAtk: 3.3, gold: 3, xp: 10, heroAtk: 9, heroHp: 105 } as const;

/** 보스의 큰 공격: 내려찍기(원) · 광선(긴 네모) · 고리 · 부채꼴 · 여러 곳 낙하 · 부하 부르기 */
export type BossMove = 'slam' | 'beam' | 'ring' | 'cone' | 'rain' | 'call' | /** 악몽 · 지옥에서만 (foes.ts) */ 'cross' | 'march' | 'spiral';
export interface Region {
  id: string; name: string; elem: Elem; mobs: [string, string, string, string]; boss: string;
  /** 앞 절반 · 뒤 절반(체력 50% 아래)의 공격 순서 */
  moves: [BossMove[], BossMove[]];
  intro: string; outro: string;
}
export const REGIONS: Region[] = [
  { id: 'fire', name: '불타는 심연', elem: 'fire', mobs: ['화염 멧돼지', '화염 도마뱀', '용암 슬라임', '불꽃 임프'], boss: '태양 스핑크스',
    moves: [['beam', 'slam', 'cone'], ['beam', 'rain', 'cone', 'beam', 'ring']],
    intro: '봉인이 갈라지고 땅 밑에서 불길이 치솟았다. 원소 기사는 심연의 첫 문을 연다.', outro: '스핑크스가 재로 흩어지자, 더 깊은 곳에서 물소리가 들려왔다.' },
  { id: 'water', name: '가라앉은 심연', elem: 'water', mobs: ['슬라임', '물방울 정령', '거품 소라게', '가시 복어'], boss: '킹 슬라임',
    moves: [['slam', 'call', 'ring'], ['slam', 'slam', 'rain', 'call', 'ring']],
    intro: '불길이 꺼진 자리에 검은 물이 차올랐다. 가라앉은 성에 무언가 살아 있다.', outro: '왕관이 물 밑으로 가라앉고, 차가운 바람이 길을 열었다.' },
  { id: 'wind', name: '몰아치는 심연', elem: 'wind', mobs: ['눈 늑대', '바람 정령', '얼음 골렘', '뿔토끼'], boss: '서리 드래곤',
    moves: [['cone', 'beam', 'slam'], ['cone', 'rain', 'beam', 'ring', 'cone']],
    intro: '눈보라가 그치지 않는 골짜기. 바람은 산 자의 이름을 부른다.', outro: '용의 숨이 멎자 눈이 그쳤다. 이제 땅의 가장 깊은 곳만 남았다.' },
  { id: 'earth', name: '무너진 심연', elem: 'earth', mobs: ['멧돼지', '모래 도마뱀', '수호 갑옷', '버섯 요정'], boss: '탑의 주인',
    moves: [['slam', 'ring', 'beam'], ['ring', 'slam', 'rain', 'call', 'beam', 'ring']],
    intro: '심연의 바닥에는 무너진 탑이 거꾸로 박혀 있었다. 그 주인은 아직 깨어 있다.', outro: '탑의 주인이 무릎을 꿇었다. 그 발밑에서 별 하나 없는 밤이 입을 벌렸다.' },
  { id: 'dark', name: '별 없는 심연', elem: 'dark', mobs: ['밤 사냥개', '떠도는 눈', '묘지 기사', '저주 호박'], boss: '별을 삼킨 자',
    moves: [['cone', 'rain', 'ring'], ['beam', 'rain', 'call', 'ring', 'slam', 'rain']],
    intro: '하늘도 바닥도 없는 밤. 봉인을 깬 것이 이곳에서 별을 삼키고 있다.', outro: '삼켜진 별이 하나씩 하늘로 돌아갔다. 그러나 심연은 끝이 없다.' },
];

// ── 기사와 기술 ──
/** 갈래가 바꾸는 값: 배율(피해 m · 넓이 r · 재사용 cd · 지속 dur · 마력 mp)과 더하는 값(때리는 수 hits · 기절 초 stun · 회복 heal) */
export interface Branch { n: string; d: string; m?: number; r?: number; cd?: number; dur?: number; mp?: number; hits?: number; stun?: number; heal?: number }
/** 모양: combo 기본 3연타 · dash 돌진 · zone 바닥 지속 · nova 주변 폭발 · shots 날리기 · storm 몸 둘레 지속 · jet 앞으로 긴 줄기 · guard 보호막
 *  bow · orb 멀리 쏘는 기본 공격 · roll 구르며 쏘기 · blink 순간이동 · meteor 잠시 뒤 떨어지는 운석(hits 번)
 *  wave 꿰뚫고 나아가는 덩어리 · buff 기본 공격 강화 · twister 나아가는 회오리 · cuts 분신이 하나씩 벤다 · spikes 줄지어 솟는 바위
 *  summon 함께 싸우는 것 · leap 뛰어올라 찍기 · chain 튀는 번개 · barrage 사방으로 쏘기 */
export type Shape = 'combo' | 'dash' | 'zone' | 'nova' | 'shots' | 'storm' | 'jet' | 'guard' | 'bow' | 'orb' | 'roll' | 'blink' | 'meteor' | 'wave' | 'buff' | 'twister' | 'cuts' | 'spikes' | 'summon' | 'leap' | 'chain' | 'barrage';
export interface Skill {
  id: string; n: string; d: string; shape: Shape; cd: number; mp: number; m: number; r: number;
  dur?: number; hits?: number; stun?: number; heal?: number; pull?: boolean; /** 궁극기 */ ult?: boolean;
  br: [Branch, Branch];
}
export interface Knight {
  elem: Elem; name: string; role: string; atk: number; hp: number; aspd: number; speed: number;
  /** 원소 상태: 불 화상(지속 피해) · 물 젖음(느려짐) · 바람 표식(받는 피해) · 땅 균열(주는 피해 감소)
   *  번개 감전(맞으면 옆 적에게 튄다) · 어둠 저주(받는 피해, 처치하면 마력) */
  status: { n: string; sec: number }; /** 기본 공격 + 여섯. 여섯 가운데 넷을 끼운다 (EdState.load) */ skills: Skill[];
}
export const KNIGHTS: Record<Elem, Knight> = {
  fire: { elem: 'fire', name: '불 기사', role: '한 방 딜러', atk: 1, hp: 1, aspd: 1, speed: 5.2, status: { n: '화상', sec: 3 }, skills: [
    { id: 'basic', n: '불꽃 3연타', d: '앞쪽을 부채꼴로 세 번 벤다. 세 번째는 밀어낸다', shape: 'combo', cd: 0, mp: 0, m: 1, r: 2.5, br: [
      { n: '넓은 칼날', d: '범위 +25%', r: 1.25 }, { n: '묵직한 끝', d: '피해 +15%', m: 1.15 }] },
    { id: 'flame_slash', n: '화염 베기', d: '돌진하며 지나간 적에게 화상을 입힌다', shape: 'dash', cd: 4, mp: 15, m: 2.2, r: 1.5, dur: 5, br: [
      { n: '긴 질주', d: '돌진 거리 +40%', dur: 1.4 }, { n: '타는 칼날', d: '피해 +30%', m: 1.3 }] },
    { id: 'flame_storm', n: '불꽃 폭풍', d: '적이 모인 자리를 2초 동안 태운다', shape: 'zone', cd: 8, mp: 25, m: 0.75, r: 2.8, dur: 2, hits: 8, br: [
      { n: '큰 불길', d: '범위 +30%', r: 1.3 }, { n: '꺼지지 않는 불', d: '지속 시간 +50%', dur: 1.5 }] },
    { id: 'phoenix_descent', n: '피닉스 강림', d: '주변 전체 피해. 화상에 걸린 적은 두 배', shape: 'nova', cd: 20, mp: 40, m: 5.5, r: 5.5, ult: true, br: [
      { n: '되살아나는 불새', d: '체력 20% 회복', heal: 0.2 }, { n: '잦은 강림', d: '재사용 시간 −25%', cd: 0.75 }] },
    { id: 'fire_wave', n: '구르는 불덩이', d: '앞으로 굴러가며 모두 태우는 불덩이를 던진다', shape: 'wave', cd: 6, mp: 20, m: 2.8, r: 1.5, dur: 9, br: [
      { n: '커다란 불덩이', d: '범위 +35%', r: 1.35 }, { n: '펄펄 끓는 불', d: '피해 +30%', m: 1.3 }] },
    { id: 'flame_blade', n: '불꽃 칼날', d: '칼에 불을 붙여 기본 공격이 빨라지고 불꽃이 터진다', shape: 'buff', cd: 15, mp: 25, m: 0.55, r: 1.5, dur: 7, br: [
      { n: '오래 타는 칼날', d: '지속 시간 +40%', dur: 1.4 }, { n: '새하얀 불꽃', d: '피해 +40%', m: 1.4 }] },
    { id: 'fire_rain', n: '불벼락', d: '적이 모인 자리에 불덩이를 여섯 번 떨어뜨린다', shape: 'meteor', cd: 20, mp: 40, m: 2.3, r: 2.6, hits: 6, ult: true, br: [
      { n: '쏟아지는 불벼락', d: '불덩이 +2', hits: 2 }, { n: '잦은 불벼락', d: '재사용 시간 −25%', cd: 0.75 }] },
  ] },
  water: { elem: 'water', name: '물 기사', role: '회복', atk: 0.97, hp: 1.12, aspd: 1, speed: 5.3, status: { n: '젖음', sec: 3 }, skills: [
    { id: 'basic', n: '물결 3연타', d: '창으로 앞쪽을 세 번 친다. 세 번째는 밀어낸다', shape: 'combo', cd: 0, mp: 0, m: 1, r: 2.8, br: [
      { n: '긴 창', d: '범위 +25%', r: 1.25 }, { n: '날카로운 물', d: '피해 +15%', m: 1.15 }] },
    { id: 'healing_stream', n: '치유의 물줄기', d: '앞으로 물줄기를 쏘고 체력을 회복한다', shape: 'jet', cd: 7, mp: 15, m: 2.2, r: 1.3, dur: 7, heal: 0.12, br: [
      { n: '맑은 샘', d: '회복 +8%', heal: 0.08 }, { n: '거센 물살', d: '피해 +40%', m: 1.4 }] },
    { id: 'whirlpool', n: '소용돌이', d: '적을 가운데로 끌어모으며 친다', shape: 'zone', cd: 9, mp: 25, m: 0.65, r: 3.4, dur: 2.5, hits: 10, pull: true, br: [
      { n: '깊은 소용돌이', d: '범위 +25%', r: 1.25 }, { n: '휘몰아침', d: '피해 +30%', m: 1.3 }] },
    { id: 'great_deluge', n: '대해일', d: '주변 전체를 쓸고 체력을 회복한다', shape: 'nova', cd: 20, mp: 40, m: 5, r: 6, heal: 0.2, ult: true, br: [
      { n: '생명의 바다', d: '회복 +15%', heal: 0.15 }, { n: '해일 파도', d: '피해 +30%', m: 1.3 }] },
    { id: 'ice_spear', n: '얼음 창', d: '꿰뚫는 얼음 창 셋을 날려 적을 얼린다', shape: 'shots', cd: 6, mp: 20, m: 1.9, r: 0.8, dur: 9, hits: 3, stun: 0.8, br: [
      { n: '더 많은 창', d: '창 +2', hits: 2 }, { n: '깊은 냉기', d: '얼리는 시간 +0.8초', stun: 0.8 }] },
    { id: 'water_spirit', n: '물의 정령', d: '따라다니며 적을 쏘는 정령을 부른다', shape: 'summon', cd: 16, mp: 25, m: 1.1, r: 7, dur: 10, hits: 16, br: [
      { n: '오래 머무는 정령', d: '지속 시간 +40%', dur: 1.4 }, { n: '치유하는 정령', d: '쏠 때마다 체력 1% 회복', heal: 0.01 }] },
    { id: 'ice_prison', n: '얼음 감옥', d: '주변의 모든 적을 얼음에 가둔다', shape: 'nova', cd: 20, mp: 40, m: 4.2, r: 6, stun: 2.6, ult: true, br: [
      { n: '긴 겨울', d: '가두는 시간 +1.2초', stun: 1.2 }, { n: '깨지는 얼음', d: '피해 +35%', m: 1.35 }] },
  ] },
  wind: { elem: 'wind', name: '바람 기사', role: '빠른 딜러', atk: 0.8, hp: 1.02, aspd: 1.3, speed: 5.7, status: { n: '표식', sec: 4 }, skills: [
    { id: 'basic', n: '쌍검 3연타', d: '쌍검으로 빠르게 세 번 벤다. 세 번째는 밀어낸다', shape: 'combo', cd: 0, mp: 0, m: 1, r: 2.4, br: [
      { n: '바람 칼날', d: '범위 +25%', r: 1.25 }, { n: '날 선 쌍검', d: '피해 +15%', m: 1.15 }] },
    { id: 'gale_combo', n: '질풍 연참', d: '돌진하며 네 번 벤다', shape: 'dash', cd: 4, mp: 15, m: 0.75, r: 1.6, dur: 5.5, hits: 4, br: [
      { n: '여섯 번 베기', d: '때리는 수 +2', hits: 2 }, { n: '숨 돌릴 틈 없이', d: '재사용 시간 −25%', cd: 0.75 }] },
    { id: 'storm_blades', n: '폭풍 칼날', d: '꿰뚫는 바람 칼날을 부채꼴로 날린다', shape: 'shots', cd: 7, mp: 25, m: 1.9, r: 0.8, dur: 9, hits: 5, br: [
      { n: '더 많은 칼날', d: '칼날 +2', hits: 2 }, { n: '예리한 바람', d: '피해 +30%', m: 1.3 }] },
    { id: 'sky_tempest', n: '천공의 회오리', d: '몸 둘레에 회오리를 일으켜 움직이며 벤다', shape: 'storm', cd: 20, mp: 40, m: 0.75, r: 3.4, dur: 4, hits: 16, ult: true, br: [
      { n: '거대한 회오리', d: '범위 +25%', r: 1.25 }, { n: '긴 회오리', d: '지속 시간 +40%', dur: 1.4 }] },
    { id: 'tornado', n: '회오리 보내기', d: '적을 빨아들이며 나아가는 회오리를 보낸다', shape: 'twister', cd: 7, mp: 20, m: 0.62, r: 2, dur: 3, hits: 10, pull: true, br: [
      { n: '커다란 회오리', d: '범위 +30%', r: 1.3 }, { n: '거센 회오리', d: '피해 +30%', m: 1.3 }] },
    { id: 'wind_dance', n: '바람의 춤', d: '몸이 가벼워져 빨라지고 기본 공격에 바람이 터진다', shape: 'buff', cd: 14, mp: 25, m: 0.4, r: 1.4, dur: 7, br: [
      { n: '끝나지 않는 춤', d: '지속 시간 +40%', dur: 1.4 }, { n: '칼바람', d: '피해 +40%', m: 1.4 }] },
    { id: 'thousand_cuts', n: '천 갈래 베기', d: '바람의 분신이 주변 적을 번갈아 벤다', shape: 'cuts', cd: 20, mp: 40, m: 1.7, r: 6.5, dur: 1.8, hits: 20, ult: true, br: [
      { n: '더 많은 분신', d: '베는 수 +6', hits: 6 }, { n: '잦은 분신', d: '재사용 시간 −25%', cd: 0.75 }] },
  ] },
  earth: { elem: 'earth', name: '땅 기사', role: '앞에서 버티기', atk: 1.04, hp: 1.3, aspd: 0.92, speed: 5.1, status: { n: '균열', sec: 4 }, skills: [
    { id: 'basic', n: '망치 3연타', d: '망치를 세 번 휘두른다. 세 번째는 크게 밀어낸다', shape: 'combo', cd: 0, mp: 0, m: 1.1, r: 2.5, br: [
      { n: '큰 망치', d: '범위 +25%', r: 1.25 }, { n: '무거운 망치', d: '피해 +15%', m: 1.15 }] },
    { id: 'quake', n: '지진', d: '주변을 내려쳐 적을 기절시킨다', shape: 'nova', cd: 6, mp: 15, m: 2, r: 3.4, stun: 1.2, br: [
      { n: '긴 여진', d: '기절 +0.8초', stun: 0.8 }, { n: '넓은 균열', d: '범위 +30%', r: 1.3 }] },
    { id: 'guardian_wall', n: '수호의 방벽', d: '보호막을 두르고 주변을 밀어낸다', shape: 'guard', cd: 12, mp: 25, m: 1.8, r: 3, dur: 6, heal: 0.25, br: [
      { n: '두꺼운 방벽', d: '보호막 +15%', heal: 0.15 }, { n: '가시 방벽', d: '피해 두 배', m: 2 }] },
    { id: 'gaia_wrath', n: '대지의 분노', d: '땅을 갈라 주변 전체를 기절시킨다', shape: 'nova', cd: 20, mp: 40, m: 5, r: 5.8, stun: 1.8, ult: true, br: [
      { n: '갈라진 대지', d: '피해 +30%', m: 1.3 }, { n: '잦은 분노', d: '재사용 시간 −25%', cd: 0.75 }] },
    { id: 'rock_spikes', n: '솟는 바위', d: '앞으로 바위가 줄지어 솟아 적을 띄운다', shape: 'spikes', cd: 6, mp: 20, m: 2.1, r: 1.5, dur: 8, hits: 5, stun: 0.6, br: [
      { n: '굵은 바위', d: '범위 +30%', r: 1.3 }, { n: '날카로운 바위', d: '피해 +30%', m: 1.3 }] },
    { id: 'stone_golem', n: '돌 거인', d: '주변을 내려치며 함께 싸우는 돌 거인을 부른다', shape: 'summon', cd: 18, mp: 25, m: 1.9, r: 2.4, dur: 12, hits: 10, br: [
      { n: '오래 버티는 거인', d: '지속 시간 +40%', dur: 1.4 }, { n: '무거운 주먹', d: '피해 +35%', m: 1.35 }] },
    { id: 'mountain_drop', n: '산 떨어뜨리기', d: '높이 뛰어올라 적이 모인 자리를 내려찍는다', shape: 'leap', cd: 20, mp: 40, m: 5.8, r: 4.6, dur: 7, stun: 1.2, ult: true, br: [
      { n: '커다란 산', d: '범위 +25%', r: 1.25 }, { n: '무너지는 산', d: '피해 +30%', m: 1.3 }] },
  ] },
  lightning: { elem: 'lightning', name: '번개 궁수', role: '멀리서 연사', atk: 1.12, hp: 0.6, aspd: 1.1, speed: 5.5, status: { n: '감전', sec: 3 }, skills: [
    { id: 'bolt_shot', n: '번개 화살', d: '멀리 화살을 쏜다. 세 번째는 더 세게 쏜다', shape: 'bow', cd: 0, mp: 0, m: 1, r: 8, br: [
      { n: '긴 시위', d: '사거리 +25%', r: 1.25 }, { n: '벼린 화살촉', d: '피해 +15%', m: 1.15 }] },
    { id: 'volt_roll', n: '번개 구르기', d: '구르면서 번개 화살을 부채꼴로 쏜다', shape: 'roll', cd: 5, mp: 15, m: 0.8, r: 0.7, dur: 3.6, hits: 5, br: [
      { n: '쏟아지는 화살', d: '화살 +2', hits: 2 }, { n: '번쩍임', d: '재사용 시간 −25%', cd: 0.75 }] },
    { id: 'thunder_lance', n: '꿰뚫는 번개', d: '앞쪽의 적을 모두 꿰뚫는 번개를 쏜다', shape: 'jet', cd: 7, mp: 25, m: 3.4, r: 0.9, dur: 11, stun: 0.6, br: [
      { n: '굵은 번개', d: '범위 +35%', r: 1.35 }, { n: '천둥의 창', d: '피해 +30%', m: 1.3 }] },
    { id: 'thunder_rain', n: '뇌우', d: '적이 모인 자리에 번개 화살비를 쏟는다', shape: 'zone', cd: 20, mp: 40, m: 0.8, r: 4.2, dur: 3, hits: 14, ult: true, br: [
      { n: '먹구름', d: '범위 +25%', r: 1.25 }, { n: '그치지 않는 비', d: '지속 시간 +40%', dur: 1.4 }] },
    { id: 'chain_bolt', n: '연쇄 번개', d: '적에서 적으로 튀는 번개를 쏜다', shape: 'chain', cd: 5, mp: 20, m: 2.1, r: 9, hits: 6, br: [
      { n: '긴 사슬', d: '튀는 수 +3', hits: 3 }, { n: '센 번개', d: '피해 +30%', m: 1.3 }] },
    { id: 'thunder_totem', n: '번개 탑', d: '세운 자리에서 적을 쏘는 탑을 세운다', shape: 'summon', cd: 16, mp: 25, m: 1.25, r: 8, dur: 10, hits: 18, br: [
      { n: '오래가는 탑', d: '지속 시간 +40%', dur: 1.4 }, { n: '빠른 탑', d: '쏘는 수 +6', hits: 6 }] },
    { id: 'arrow_storm', n: '백 발의 화살', d: '움직이면서 사방으로 번개 화살을 쏟아 낸다', shape: 'barrage', cd: 20, mp: 40, m: 0.75, r: 0.6, dur: 2.6, hits: 20, ult: true, br: [
      { n: '이백 발의 화살', d: '지속 시간 +40%', dur: 1.4 }, { n: '벼락 화살', d: '피해 +30%', m: 1.3 }] },
  ] },
  dark: { elem: 'dark', name: '어둠 법사', role: '한꺼번에 터뜨리기', atk: 1.12, hp: 0.56, aspd: 0.85, speed: 5, status: { n: '저주', sec: 4 }, skills: [
    { id: 'dark_orb', n: '어둠 구슬', d: '멀리 구슬을 던진다. 세 번째는 더 크게 터진다', shape: 'orb', cd: 0, mp: 0, m: 1, r: 7, br: [
      { n: '먼 어둠', d: '사거리 +25%', r: 1.25 }, { n: '짙은 어둠', d: '피해 +15%', m: 1.15 }] },
    { id: 'shadow_blink', n: '그림자 이동', d: '순간이동하며 떠난 자리와 닿은 자리를 터뜨린다', shape: 'blink', cd: 6, mp: 15, m: 1.5, r: 2.4, dur: 4.5, br: [
      { n: '넓은 그림자', d: '범위 +30%', r: 1.3 }, { n: '잦은 그림자', d: '재사용 시간 −25%', cd: 0.75 }] },
    { id: 'black_hole', n: '검은 구멍', d: '적을 가운데로 빨아들이며 갉아먹는다', shape: 'zone', cd: 9, mp: 25, m: 0.62, r: 3.4, dur: 2.5, hits: 10, pull: true, br: [
      { n: '깊은 구멍', d: '범위 +25%', r: 1.25 }, { n: '오래 열린 구멍', d: '지속 시간 +40%', dur: 1.4 }] },
    { id: 'dark_meteor', n: '어둠 운석', d: '적이 모인 자리에 커다란 운석을 떨어뜨린다', shape: 'meteor', cd: 20, mp: 40, m: 7, r: 4.6, ult: true, br: [
      { n: '거대한 운석', d: '범위 +25%', r: 1.25 }, { n: '타락한 별', d: '피해 +30%', m: 1.3 }] },
    { id: 'dark_lance', n: '어둠의 창', d: '모두 꿰뚫는 어둠의 창을 던진다', shape: 'wave', cd: 6, mp: 20, m: 3, r: 1.2, dur: 11, br: [
      { n: '굵은 창', d: '범위 +35%', r: 1.35 }, { n: '짙은 창', d: '피해 +30%', m: 1.3 }] },
    { id: 'shadow_servant', n: '그림자 하인', d: '적을 쫓아가 할퀴는 하인을 부른다', shape: 'summon', cd: 16, mp: 25, m: 1.5, r: 1.8, dur: 12, hits: 18, br: [
      { n: '충실한 하인', d: '지속 시간 +40%', dur: 1.4 }, { n: '굶주린 하인', d: '피해 +35%', m: 1.35 }] },
    { id: 'soul_storm', n: '영혼 폭풍', d: '몸 둘레에 영혼을 불러 움직이며 갉아먹는다', shape: 'storm', cd: 20, mp: 40, m: 0.85, r: 3.8, dur: 4, hits: 16, ult: true, br: [
      { n: '커다란 폭풍', d: '범위 +25%', r: 1.25 }, { n: '긴 폭풍', d: '지속 시간 +40%', dur: 1.4 }] },
  ] },
};
/** 기술 등급: 1등급이 기본, 하나 오를 때마다 피해가 는다. 끼우는 스킬(1 … 6) +15%, 기본 공격(0) +7% (주인 요청 2026-12-29: 스킬에 찍는 1점이 더 세게) */
export const rankMul = (rank: number, i: number): number => 1 + (i ? 0.15 : 0.07) * Math.max(0, rank - 1);

// ── 장비 ──
export const GRADES = [
  { n: '일반', c: '#e8e4da', pct: 60, opts: 0, mul: 1, sockets: 0 },
  { n: '고급', c: '#6fdc7c', pct: 25, opts: 1, mul: 1.12, sockets: 0 },
  { n: '희귀', c: '#5aa9ff', pct: 11, opts: 2, mul: 1.26, sockets: 1 },
  { n: '영웅', c: '#c583ff', pct: 3.5, opts: 3, mul: 1.42, sockets: 1 },
  { n: '전설', c: '#ff9d3c', pct: 0.5, opts: 4, mul: 1.6, sockets: 2 },
  /** 신화: 보통 드롭에는 안 나온다 (season.ts MYTHIC) */
  { n: '신화', c: '#ff4f86', pct: 0, opts: 4, mul: 1.8, sockets: 3 },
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
export type OptId = 'atk' | 'crit' | 'cdmg' | 'hp' | 'speed' | 'status' | 'cdr' | 'skill' | 'mana' | 'gold' | 'dr' | 'aspd' | 'area';
/** 옵션: 값 범위(%)는 [가장 낮음, 가장 높음] */
export const OPTS: Record<OptId, { n: string; v: [number, number] }> = {
  atk: { n: '공격력', v: [4, 10] }, crit: { n: '치명타 확률', v: [2, 5] }, cdmg: { n: '치명타 피해', v: [6, 15] }, hp: { n: '최대 체력', v: [4, 10] },
  speed: { n: '이동 속도', v: [2, 4] }, status: { n: '상태 이상 시간', v: [8, 20] }, cdr: { n: '재사용 시간 감소', v: [2, 5] }, skill: { n: '스킬 피해', v: [5, 12] },
  mana: { n: '마력 회복', v: [6, 15] }, gold: { n: '골드 획득', v: [8, 20] }, dr: { n: '받는 피해 감소', v: [1, 3] },
  aspd: { n: '공격 속도', v: [2, 5] }, area: { n: '스킬 범위', v: [3, 7] },
};
export const OPT_IDS = Object.keys(OPTS) as OptId[];
// 장비의 종류 · 전설 고유 효과 · 세트는 gear.ts

// ── 던전에서 만나는 것 ── 상자 · 성소 · 보물 고블린
/** 층마다 나오는 확률(%): 나무 상자 둘째 · 황금 상자 · 성소 · 고블린 */
export const FIND = { chest2: 45, gold: 25, shrine: 60, goblin: 12, goblinFloor: 2 } as const;
/** 보스마다 잘 나오는 칸 (지역 차례). 노리는 장비를 주는 보스를 골라 다시 잡는다 */
export const BOSS_LOOT: { slots: SlotId[]; /** 덤으로 주는 장비 수 */ items: number; pct: number; /** 희귀 이상이 나올 확률 배수 */ find: number } [] = ([['weapon', 'neck'], ['helm', 'ring'], ['armor', 'gloves'], ['off', 'belt'], ['boots', 'weapon']] as SlotId[][]).map((slots) => ({ slots, items: 2, pct: 65, find: 2 }));
/** 상자의 보상: 장비가 나올 확률(%)과 수 · 최소 등급 · 골드(일반 몬스터 몇 마리 몫) · 보석 확률(%) */
export const CHESTS = [
  { n: '나무 상자', item: 60, items: 1, min: 0, gold: 8, gem: 10 },
  { n: '황금 상자', item: 100, items: 2, min: 1, gold: 25, gem: 50 },
] as const;
/** 고블린의 보상 */
export const GOBLIN = { n: '보물 고블린', items: 3, min: 1, gold: 50, sec: 18 } as const;
export type ShrineId = 'rage' | 'swift' | 'ward' | 'focus' | 'storm' | 'well';
/** 회복의 샘의 SHRINES 번호. 그 앞은 아무 데서나 나오는 성소 */
export const WELL = 5;
export const SHRINES: { id: ShrineId; n: string; d: string; c: string; sec: number }[] = [
  { id: 'rage', n: '분노의 성소', d: '주는 피해 +35%', c: '#ff5a3a', sec: 25 }, { id: 'swift', n: '질주의 성소', d: '이동 · 공격 속도 +25%', c: '#6fe3a8', sec: 25 }, { id: 'ward', n: '수호의 성소', d: '받는 피해 −40%', c: '#6fb6ff', sec: 25 },
  { id: 'focus', n: '집중의 성소', d: '스킬이 두 배 빨리 돌아온다', c: '#c583ff', sec: 25 }, { id: 'storm', n: '번개의 성소', d: '가까운 적에게 번개가 친다', c: '#ffd83a', sec: 20 },
  { id: 'well', n: '회복의 샘', d: '체력과 마력이 차고 물약을 하나씩 얻는다', c: '#8affc4', sec: 0 },
];

// ── 보석 ── 열쇠 = '<원소><단계>' (fire1 … earth5). 셋을 합치면 다음 단계
// 디아블로 2 처럼 같은 보석이 박는 장비의 묶음마다 다른 효과를 낸다 (주인 요청 2026-12-28: 어느 홈에나 공격만 박는 것이 답이 되지 않게).
// 무기 = 공격 · 방어구 = 방어와 생존만 · 장신구 = 보조. 박힌 보석은 열쇠만 저장하고(Item.j) 효과는 쓸 때 계산하므로, 표를 고쳐도 저장된 장비는 그대로 둔다
export const GEM_MAX = 5;
export type GemPlace = 'weapon' | 'armor' | 'jewel';
/** 그 칸의 묶음: 무기 · 보조 무기 / 투구 · 갑옷 · 장갑 · 허리띠 · 신발 / 목걸이 · 반지 */
export const gemPlace = (s: SlotId): GemPlace => (s === 'weapon' || s === 'off' ? 'weapon' : s === 'neck' || s === 'ring' ? 'jewel' : 'armor');
export const GEM_PLACE_NAME: Record<GemPlace, string> = { weapon: '무기', armor: '방어구', jewel: '장신구' };
/** 묶음의 차례와 그 묶음의 칸 하나 (화면에서 세 효과를 나란히 보일 때) */
export const GEM_PLACES: { id: GemPlace; s: SlotId }[] = [{ id: 'weapon', s: 'weapon' }, { id: 'armor', s: 'armor' }, { id: 'jewel', s: 'ring' }];
/** [옵션, 1 … 5단계의 값(%)]. 무기 홈은 적어서(무기 · 보조 무기뿐) 예전 값(공격력 3 · 5 · 8 · 12 · 18)보다 크다. 받는 피해 감소 · 치명타 확률 · 재사용 감소 · 이동 속도는 값이 세서 낮게 */
export const GEM_FX: Record<GemPlace, Record<Core, [OptId, number[]]>> = {
  weapon: { fire: ['atk', [6, 10, 15, 22, 32]], water: ['skill', [7, 12, 18, 26, 38]], wind: ['cdmg', [8, 13, 20, 30, 45]], earth: ['area', [3, 5, 7, 10, 14]] },
  armor: { fire: ['hp', [5, 8, 12, 18, 26]], water: ['mana', [6, 10, 15, 22, 32]], wind: ['speed', [1, 1.5, 2, 3, 4]], earth: ['dr', [1, 2, 3, 4, 6]] },
  jewel: { fire: ['crit', [1, 1.5, 2, 3, 4]], water: ['cdr', [1, 1.5, 2, 3, 4]], wind: ['gold', [5, 8, 12, 18, 26]], earth: ['status', [5, 8, 12, 18, 26]] },
};
/** 보석(열쇠)을 그 칸에 박았을 때의 [옵션, 값]. 화면 · 서버 · 봇이 모두 이것만 쓴다. 모르는 열쇠는 null (효과 없음) */
export const gemOpt = (key: string, s: SlotId): [OptId, number] | null => {
  const f = GEM_FX[gemPlace(s)], e = key.slice(0, -1), x = Object.hasOwn(f, e) ? f[e as Core] : null, v = x?.[1][Number(key.slice(-1)) - 1];
  return x && v ? [x[0], v] : null;
};
export const GEM_NAME: Record<Core, string> = { fire: '불의 보석', water: '물의 보석', wind: '바람의 보석', earth: '땅의 보석' };

// ── 현상금 ── 새벽 5시(한국 시간)에 바뀌고 하루 셋
export type BountyId = 'kill' | 'elite' | 'floor' | 'boss' | 'pure' | 'fast' | 'chest';
/** 업적: 캐릭터마다 센다. 단계마다 보상 (번호로 저장하므로 뒤에만 더한다) */
export const DEEDS: { id: BountyId | 'depth' | 'codex' | 'level'; n: string; goals: number[] }[] = [
  { id: 'kill', n: '몬스터 처치', goals: [500, 3000, 10000, 30000, 100000] }, { id: 'elite', n: '정예 처치', goals: [20, 100, 400, 1200, 4000] },
  { id: 'boss', n: '보스 처치', goals: [1, 5, 15, 40, 100] }, { id: 'floor', n: '층 클리어', goals: [5, 25, 75, 200, 500] },
  { id: 'level', n: '레벨 달성', goals: [10, 30, 50, 75, 99] }, { id: 'depth', n: '끝없는 심연', goals: [5, 10, 20, 35, 50] }, { id: 'codex', n: '전설 효과 추출', goals: [1, 5, 12, 25, 54] },
];
export const BOUNTIES: { id: BountyId; n: string; goal: number }[] = [
  { id: 'kill', n: '몬스터 300마리 처치', goal: 300 }, { id: 'elite', n: '정예 5마리 처치', goal: 5 }, { id: 'floor', n: '던전 3번 클리어', goal: 3 },
  { id: 'boss', n: '보스 1마리 처치', goal: 1 }, { id: 'pure', n: '물약 없이 1번 클리어', goal: 1 }, { id: 'fast', n: '4분 안에 1번 클리어', goal: 1 },
  { id: 'chest', n: '보물상자 3개 열기', goal: 3 },
];
