/**
 * 장비의 종류와 세트. 종류마다 타고난 옵션이 하나씩 있다 (등급 · 무작위 옵션과 따로).
 * 저장된 장비는 번호로 가리키므로(Item.b · u · k) 차례를 바꾸거나 사이에 끼워 넣지 않는다 — 새것은 맨 뒤에.
 */
import { ELEMS, type Elem, type OptId, type SlotId } from './data.ts';

/** pic: 그림 이름 (ui/gearart.ts) · o: 타고난 옵션 */
export interface Kind { n: string; pic: string; o: [OptId, number]; /** 필요한 [힘, 체력, 민첩, 지혜]: 그 장비 레벨까지 받는 능력치 점수의 몇 %. 장신구는 없다 */ q?: number[]; /** 무기만: 쓰는 직업 · 치는 방식 */ who?: Elem; arm?: Arm; /** 방어구 다섯 칸만: 갈래 */ fam?: Family }
/** 무기의 치는 방식: 피해 m · 빠르기 spd · 닿는 거리 r 배율, 부채꼴 반각 arc(도), 밀어내기 push 배율.
 *  멀리 쏘는 무기: 한 번에 쏘는 수 n(세 번째 공격 n3) · 꿰뚫는 수 pierce · 터지는 넓이 boom · 쫓아가기 home */
export interface Arm { d: string; m: number; spd: number; r: number; arc: number; push?: number; n?: number; n3?: number; pierce?: number; boom?: number; home?: boolean }
export const KINDS: Record<SlotId, Kind[]> = {
  // 직업마다 둘 (ELEMS 차례 × 2)
  weapon: [
    { n: '장검', pic: 'sword', q: [28, 0, 14, 0], o: ['atk', 6], who: 'fire', arm: { d: '고르게 벤다', m: 1, spd: 1, r: 1, arc: 70 } },
    { n: '대검', pic: 'great', q: [36, 0, 8, 0], o: ['cdmg', 18], who: 'fire', arm: { d: '느리지만 넓고 세게 벤다', m: 1.42, spd: 0.74, r: 1.2, arc: 85 } },
    { n: '창', pic: 'spear', q: [14, 0, 0, 24], o: ['skill', 12], who: 'water', arm: { d: '멀리 있는 적까지 찌른다', m: 1.05, spd: 1, r: 1.18, arc: 45 } },
    { n: '언월도', pic: 'glaive', q: [24, 0, 0, 14], o: ['area', 8], who: 'water', arm: { d: '넓게 휩쓴다', m: 1.02, spd: 0.94, r: 1, arc: 105 } },
    { n: '쌍검', pic: 'twin', q: [18, 0, 24, 0], o: ['atk', 6], who: 'wind', arm: { d: '고르게 벤다', m: 1, spd: 1, r: 1, arc: 70 } },
    { n: '쌍단검', pic: 'dagger', q: [10, 0, 32, 0], o: ['crit', 6], who: 'wind', arm: { d: '짧지만 아주 빠르다', m: 0.79, spd: 1.32, r: 0.92, arc: 70 } },
    { n: '망치', pic: 'hammer', q: [32, 10, 0, 0], o: ['area', 8], who: 'earth', arm: { d: '맞은 적을 멀리 밀어낸다', m: 1.05, spd: 0.96, r: 1, arc: 75, push: 1.6 } },
    { n: '도끼', pic: 'axe', q: [24, 0, 14, 0], o: ['cdmg', 18], who: 'earth', arm: { d: '가볍고 빠르게 찍는다', m: 0.88, spd: 1.18, r: 0.96, arc: 65 } },
    { n: '활', pic: 'bow', q: [14, 0, 28, 0], o: ['aspd', 7], who: 'lightning', arm: { d: '빠르게 쏘고, 세 번째는 세 발을 쏜다', m: 1.3, spd: 1.05, r: 1, arc: 0, n: 1, n3: 3, pierce: 2 } },
    { n: '석궁', pic: 'xbow', q: [24, 0, 20, 0], o: ['cdmg', 18], who: 'lightning', arm: { d: '느리지만 적을 꿰뚫는다', m: 2.3, spd: 0.7, r: 1.1, arc: 0, n: 1, n3: 1, pierce: 4 } },
    { n: '지팡이', pic: 'staff', q: [10, 0, 0, 30], o: ['skill', 12], who: 'dark', arm: { d: '크게 터지는 구슬을 던진다', m: 1.15, spd: 1.05, r: 1, arc: 0, n: 1, n3: 1, pierce: 1, boom: 2 } },
    { n: '마도서', pic: 'tome', q: [8, 0, 0, 32], o: ['mana', 15], who: 'dark', arm: { d: '적을 쫓아가는 구슬 셋을 던진다', m: 1.12, spd: 1.08, r: 0.95, arc: 0, n: 3, n3: 5, pierce: 1, home: true } },
  ],
  off: [{ n: '방패', pic: 'shield', q: [20, 10, 0, 0], o: ['dr', 3] }, { n: '기록서', pic: 'book', q: [0, 0, 0, 18], o: ['skill', 9] }, { n: '수정구', pic: 'orb', q: [0, 0, 0, 20], o: ['mana', 15] }, { n: '송곳칼', pic: 'spike', q: [0, 0, 18, 0], o: ['crit', 4] }],
  helm: [{ n: '투구', pic: 'helm', q: [18, 0, 0, 0], o: ['hp', 6], fam: 'heavy' }, { n: '두건', pic: 'hood', q: [0, 0, 16, 0], o: ['crit', 4], fam: 'light' }, { n: '왕관', pic: 'crown', q: [0, 0, 0, 16], o: ['cdr', 4], fam: 'cloth' }],
  armor: [{ n: '판금 갑옷', pic: 'plate', q: [28, 12, 0, 0], o: ['dr', 3], fam: 'heavy' }, { n: '사슬 갑옷', pic: 'mail', q: [22, 10, 0, 0], o: ['hp', 7], fam: 'heavy' }, { n: '로브', pic: 'robe', q: [12, 0, 0, 26], o: ['skill', 8], fam: 'cloth' }, { n: '가죽 갑옷', pic: 'leather', q: [14, 0, 26, 0], o: ['speed', 3], fam: 'light' }],
  gloves: [{ n: '건틀릿', pic: 'gauntlet', q: [16, 0, 0, 0], o: ['atk', 5], fam: 'heavy' }, { n: '가죽 장갑', pic: 'glove', q: [0, 0, 14, 0], o: ['aspd', 5], fam: 'light' }, { n: '마법 장갑', pic: 'mitt', q: [0, 0, 0, 14], o: ['status', 15], fam: 'cloth' }],
  belt: [{ n: '벨트', pic: 'belt', q: [0, 0, 12, 0], o: ['hp', 5], fam: 'light' }, { n: '사슬 띠', pic: 'chain', q: [14, 0, 0, 0], o: ['dr', 2], fam: 'heavy' }, { n: '비단 띠', pic: 'sash', q: [0, 0, 0, 12], o: ['mana', 12], fam: 'cloth' }],
  boots: [{ n: '장화', pic: 'boots', q: [0, 0, 16, 0], o: ['speed', 4], fam: 'light' }, { n: '철 신발', pic: 'greaves', q: [18, 0, 0, 0], o: ['dr', 2], fam: 'heavy' }, { n: '깃털 신', pic: 'feather', q: [0, 0, 0, 16], o: ['cdr', 3], fam: 'cloth' }],
  neck: [{ n: '목걸이', pic: 'neck', o: ['skill', 7] }, { n: '부적', pic: 'charm', o: ['status', 15] }, { n: '펜던트', pic: 'pendant', o: ['crit', 4] }],
  ring: [{ n: '금반지', pic: 'band', o: ['gold', 12] }, { n: '보석 반지', pic: 'gemring', o: ['atk', 4] }, { n: '문장 반지', pic: 'signet', o: ['cdmg', 10] }],
};
/** 방어구의 갈래와 직업마다의 숙련: 맞는 갈래를 입은 칸마다 each, 다섯 칸을 다 맞추면 full 이 더해진다. 세트 조각은 어느 직업에나 맞는다 */
export type Family = 'heavy' | 'light' | 'cloth';
export const FAMILY: Record<Family, string> = { heavy: '판금', light: '가죽', cloth: '천' };
export const FAM_SLOTS: SlotId[] = ['helm', 'armor', 'gloves', 'belt', 'boots'];
export const MASTERY: Record<Elem, { fam: Family; each: [OptId, number]; full: [OptId, number][] }> = {
  fire: { fam: 'heavy', each: ['atk', 5], full: [['atk', 15], ['dr', 5]] },
  water: { fam: 'cloth', each: ['skill', 8], full: [['atk', 20], ['hp', 24]] },
  wind: { fam: 'light', each: ['atk', 5], full: [['atk', 20], ['hp', 12], ['aspd', 10]] },
  earth: { fam: 'heavy', each: ['atk', 5], full: [['atk', 15], ['dr', 8]] },
  lightning: { fam: 'light', each: ['atk', 5], full: [['atk', 15], ['aspd', 10]] },
  dark: { fam: 'cloth', each: ['skill', 8], full: [['atk', 20], ['mana', 20], ['cdr', 8]] },
};
/** 첫 옵션이 붙이는 이름 */
export const PREFIX: Record<OptId, string> = {
  atk: '날카로운', crit: '매서운', cdmg: '잔혹한', hp: '든든한', speed: '날쌘', status: '끈질긴', cdr: '재빠른', skill: '신비한', mana: '샘솟는', gold: '빛나는', dr: '단단한', aspd: '몰아치는', area: '거대한',
};

/** 전설의 고유 효과: 칸마다 넷 (Item.u) */
export const UNIQUE: Record<SlotId, { n: string; d: string }[]> = {
  weapon: [{ n: '꺼지지 않는 원소', d: '첫 번째 스킬이 지나간 자리에 원소가 남아 적을 태운다' }, { n: '폭풍을 부르는 자', d: '세 번째 공격이 원소 칼날 셋을 날린다' },
    { n: '별을 부르는 자', d: '기본 공격이 맞으면 12% 확률로 별똥별이 떨어진다' }, { n: '굶주린 칼날', d: '적을 처치할 때마다 5초 동안 공격력 +4%, 열 번까지 쌓인다' },
    { n: '끝을 부르는 자', d: '체력이 15% 아래로 떨어진 보통 적을 바로 쓰러뜨린다' }, { n: '춤추는 유성', d: '스킬을 쓰면 3초 동안 공격 속도 +30%' }],
  off: [{ n: '둥근 달의 방패', d: '세 번째 공격이 몸 둘레 전체를 친다' }, { n: '메아리치는 벽', d: '스킬을 쓰면 체력 8%만큼 보호막이 생긴다' },
    { n: '거울 방패', d: '맞을 때 18% 확률로 피해를 받지 않는다' }, { n: '멈춘 시계', d: '스킬을 쓰면 가까운 적이 0.7초 멈춘다' },
    { n: '움직이지 않는 산', d: '멈춰 서 있는 동안 받는 피해 −25%' }, { n: '터지는 방벽', d: '보호막이 깨지면 크게 폭발한다' }],
  helm: [{ n: '사냥꾼의 투구', d: '상태 이상에 걸린 적에게 주는 피해 +25%' }, { n: '현자의 관', d: '궁극기의 재사용 시간 −25%' },
    { n: '폭군의 뿔', d: '체력이 80% 위인 적에게 주는 피해 +40%' }, { n: '집행자의 가면', d: '체력이 35% 아래인 적에게 주는 피해 +35%' },
    { n: '별 읽는 자', d: '재사용을 기다리는 스킬 하나마다 주는 피해 +8%' }, { n: '여명의 관', d: '층에 들어선 뒤 60초 동안 주는 피해 +25%' }],
  armor: [{ n: '마지막 보루', d: '체력이 30% 아래면 받는 피해 −40%' }, { n: '가시 갑옷', d: '맞으면 주변에 가시가 솟는다' },
    { n: '거북의 등', d: '보호막이 있는 동안 주는 피해 +25%' }, { n: '되살아나는 심장', d: '층마다 한 번, 쓰러지는 대신 체력 40%로 버틴다' },
    { n: '벼랑 끝의 맹세', d: '잃은 체력이 많을수록 주는 피해가 커진다 (최대 +40%)' }, { n: '이끼 낀 갑옷', d: '1초마다 체력 0.8% 회복' }],
  gloves: [{ n: '연쇄의 손길', d: '적을 처치하면 20% 확률로 폭발한다' }, { n: '거인의 손', d: '정예와 보스에게 주는 피해 +20%' },
    { n: '번개 손', d: '기본 공격이 맞으면 15% 확률로 가까운 적 셋에게 번개가 튄다' }, { n: '달인의 손', d: '기본 공격의 피해 +30%' },
    { n: '세 번째 종소리', d: '세 번째 공격의 피해 +70%' }, { n: '거두는 손', d: '적을 열 마리 처치할 때마다 둘레가 폭발한다' }],
  belt: [{ n: '용의 허리띠', d: '물약을 마시면 6초 동안 공격력 +30%' }, { n: '깊은 주머니', d: '물약을 하나 더 가지고 들어간다' },
    { n: '넘치는 마력', d: '마력이 많을수록 스킬 피해가 커진다 (최대 +30%)' }, { n: '이어지는 기세', d: '스킬을 쓰면 다음 기본 공격 세 번의 피해 +80%' },
    { n: '연금술사의 띠', d: '물약을 마시면 마력도 모두 찬다' }, { n: '끓는 피', d: '물약을 마시면 둘레의 적이 크게 다치고 밀려난다' }],
  boots: [{ n: '바람걸음', d: '적을 처치하면 2초 동안 이동 속도 +25%' }, { n: '유령 장화', d: '달리는 동안 받는 피해 −15%' },
    { n: '불길한 발자국', d: '달린 자리에 원소가 남아 적을 태운다' }, { n: '고요한 걸음', d: '4초 동안 맞지 않으면 체력 12%만큼 보호막이 생긴다' },
    { n: '앞서가는 발', d: '첫 번째 스킬의 재사용 시간 −25%' }, { n: '멈추지 않는 발', d: '달리는 동안 주는 피해 +15%' }],
  neck: [{ n: '심연의 눈', d: '두 번째 스킬의 범위 +40%' }, { n: '핏빛 목걸이', d: '적중할 때마다 체력 0.3% 회복' },
    { n: '되돌아온 별', d: '스킬을 쓰면 30% 확률로 마력을 돌려받는다' }, { n: '원소의 고동', d: '8초마다 다음 스킬의 피해가 두 배' },
    { n: '혜성의 꼬리', d: '스킬을 쓰면 적이 모인 곳에 별똥별이 떨어진다' }, { n: '마녀의 이빨', d: '상태 이상이 두 배 오래간다' }],
  ring: [{ n: '모래시계 반지', d: '치명타가 스킬 재사용 시간을 0.2초 줄인다' }, { n: '태엽 반지', d: '기본 공격이 맞을 때 마력 +3' },
    { n: '탐욕의 반지', d: '골드를 주우면 5초 동안 주는 피해 +15%' }, { n: '쌍둥이 달', d: '치명타가 30%의 피해로 한 번 더 때린다' },
    { n: '검은 유리 반지', d: '주는 피해 +30%, 받는 피해 +20%' }, { n: '마지막 약속', d: '세 번째 스킬을 쓰면 5초 동안 받는 피해 −40%' }],
};
/** 전투에서 켜는 이름 (추출한 효과의 열쇠도 같다): 첫째 = 칸 이름, 그다음 = 칸 이름 + 2 · 3 · 4 */
export type UniqId = SlotId | `${SlotId}${2 | 3 | 4 | 5 | 6}`;
export const uniqId = (s: SlotId, u: number): UniqId => (u ? (`${s}${u + 1}` as UniqId) : s);

/**
 * 세트. 나오는 곳은 지역이 아니라 몬스터 레벨로 정한다 (주인 요청, 디아블로처럼): lv 이상의 몬스터가 있는 층이면 어디서든 나온다.
 * 번호는 저장 값에 들어 있어 바꾸지 않는다 (0 … 3 · 6 은 원래 지역 세트, 4 는 심연, 5 는 악몽 · 지옥 세트였다). 무기 조각의 번호는 그 직업의 첫째(0) · 둘째(1) 무기
 */
export interface GearSet { n: string; /** 이 레벨의 몬스터부터 떨어뜨린다 */ lv: number; piece: Partial<Record<SlotId, [string, number]>>; fx: { n: number; d: string; o?: [OptId, number][] }[] }
export const SETS: GearSet[] = [
  { n: '타오르는 맹세', lv: 1, piece: { helm: ['불씨 왕관', 2], armor: ['잿빛 흉갑', 0], gloves: ['화인 장갑', 2], belt: ['용암 띠', 0], boots: ['재를 밟는 장화', 0], neck: ['태양의 눈물', 0] },
    fx: [{ n: 2, d: '스킬 피해 +15%', o: [['skill', 15]] }, { n: 4, d: '상태 이상의 피해 두 배' }, { n: 6, d: '궁극기의 피해 +60%' }] },
  { n: '깊은 물의 숨결', lv: 11, piece: { helm: ['조개 투구', 0], armor: ['비늘 갑옷', 1], gloves: ['물갈퀴 장갑', 1], belt: ['해초 띠', 2], boots: ['잠수부의 신발', 1], neck: ['진주 목걸이', 0] },
    fx: [{ n: 2, d: '최대 체력 +15%', o: [['hp', 15]] }, { n: 4, d: '적중할 때마다 체력 0.4% 회복' }, { n: 6, d: '체력이 70% 위면 주는 피해 +30%' }] },
  { n: '폭풍의 발걸음', lv: 21, piece: { helm: ['구름 두건', 1], armor: ['바람막이', 3], gloves: ['돌풍 장갑', 1], belt: ['매듭진 바람', 2], boots: ['천둥 깃털', 2], neck: ['번개 조각', 2] },
    fx: [{ n: 2, d: '이동 속도 +8%', o: [['speed', 8]] }, { n: 4, d: '공격 속도 +20%', o: [['aspd', 20]] }, { n: 6, d: '치명타 확률 +12%, 치명타 피해 +40%', o: [['crit', 12], ['cdmg', 40]] }] },
  { n: '흔들리지 않는 땅', lv: 31, piece: { helm: ['바위 투구', 0], armor: ['성벽 갑옷', 0], gloves: ['돌주먹', 0], belt: ['산맥의 띠', 1], boots: ['무거운 발', 1], neck: ['이끼 부적', 1] },
    fx: [{ n: 2, d: '받는 피해 −10%', o: [['dr', 10]] }, { n: 4, d: '세 번째 공격이 충격파를 일으킨다' }, { n: 6, d: '충격파의 피해와 넓이 두 배' }] },
  { n: '심연의 사냥꾼', lv: 61, piece: { weapon: ['그림자 송곳니', 1], off: ['밤의 칼집', 3], neck: ['사냥꾼의 표식', 2], ring: ['굶주린 고리', 2] },
    fx: [{ n: 2, d: '정예와 보스에게 주는 피해 +15%' }, { n: 3, d: '재사용 시간 −10%', o: [['cdr', 10]] }, { n: 4, d: '정예를 처치하면 10초 동안 공격력 +40%' }] },
  { n: '별의 인도', lv: 51, piece: { weapon: ['별빛 인도자', 0], off: ['하늘의 기록', 1], gloves: ['은하수 장갑', 2], boots: ['유성 신발', 2] },
    fx: [{ n: 2, d: '공격력 +12%', o: [['atk', 12]] }, { n: 3, d: '마력 회복 +40%', o: [['mana', 40]] }, { n: 4, d: '스킬을 쓰면 20% 확률로 바로 다시 쓸 수 있다' }] },
  { n: '별을 삼킨 밤', lv: 41, piece: { helm: ['초승달 관', 2], armor: ['밤하늘 로브', 2], gloves: ['그늘 장갑', 2], belt: ['월식의 띠', 2], boots: ['소리 없는 신', 2], neck: ['꺼진 별', 1] },
    fx: [{ n: 2, d: '재사용 시간 −8%', o: [['cdr', 8]] }, { n: 4, d: '적을 처치하면 마력 +4' }, { n: 6, d: '스킬을 쓰면 몸 둘레에 어둠이 터진다' }] },
];
/** 그 레벨의 몬스터가 떨어뜨릴 수 있는 세트 번호들 (레벨이 오를수록 늘어난다, 고르게 나온다) */
export const setsAt = (lv: number): number[] => SETS.flatMap((x, i) => (lv >= x.lv ? [i] : []));
/** 영웅 장비가 세트일 확률 · 보스가 세트를 떨어뜨릴 확률 (%) */
export const SET_PCT = 50;
export const SET_BOSS_PCT = 30;
/** 세트의 색 (등급 색과 겹치지 않게) */
export const SET_C = '#2fe0c8';

/** 직업의 무기 번호 (v: 첫째 0 · 둘째 1) */
export const armOf = (e: Elem, v = 0): number => ELEMS.indexOf(e) * 2 + v;
/** 세트 조각의 종류 번호 (무기는 직업에 맞춘다) */
export const setKind = (k: number, s: SlotId, e: Elem): number => { const b = SETS[k].piece[s]![1]; return s === 'weapon' ? armOf(e, b) : b; };
