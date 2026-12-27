/** 적: 네 역할을 시대에 맞는 모습으로 바꿔 쓴다. 모습은 엘리멘탈 나이츠: 원소의 심연의 3D 몬스터 (look = mob3d 의 이름) */
import type { BossId, Elem, FoeId, Role } from './types.ts';

export interface Foe {
  name: string; role: Role; elem: Elem;
  /** 엘리멘탈 나이츠: 원소의 심연 몬스터 모델의 이름 · 색을 덧입힐 때 */
  look: string; tint?: string;
  /** 이 게임만의 모델 (src/art/foe/<이름>). 못 받으면 look 과 tint 로 그린다 */
  own?: string;
  /** 역할의 기본값에 곱한다 */
  hp?: number; atk?: number; speed?: number;
  /** 도감의 한 줄 */
  text: string;
}
/** 역할의 기본 능력치 (레벨 1): 체력 · 공격 · 빠르기 · 몸 반지름 */
export const ROLE: Record<Role, { hp: number; atk: number; speed: number; r: number; name: string; how: string }> = {
  rush: { hp: 30, atk: 9, speed: 3.2, r: 0.55, name: '돌격형', how: '슬라이딩으로 비켜 뒤를 잡는다' },
  shield: { hp: 46, atk: 10, speed: 2.2, r: 0.6, name: '방패형', how: '내려베기로 방패를 깬다' },
  shoot: { hp: 22, atk: 8, speed: 2.8, r: 0.5, name: '사격형', how: '점프로 탄환을 넘어 다가간다' },
  fly: { hp: 20, atk: 9, speed: 3.6, r: 0.5, name: '비행형', how: '점프 공격으로 떨어뜨린다' },
};
const f = (name: string, role: Role, elem: Elem, look: string, text: string, o: Partial<Foe> = {}): Foe => ({ name, role, elem, look, text, ...o });
export const FOE: Record<FoeId, Foe> = {
  boar: f('멧돼지', 'rush', 'earth', '3-rush', '멈춘 시간에 놀라 날뛴다'),
  armor: f('수호 갑옷', 'shield', 'earth', '3-shield', '종탑을 지키던 빈 갑옷'),
  lizard: f('모래 도마뱀', 'shoot', 'earth', '3-shoot', '모래 덩이를 뱉는다'),
  shroom: f('버섯 요정', 'fly', 'earth', '3-bomb', '포자를 타고 떠다닌다'),
  slime: f('슬라임', 'rush', 'water', '1-rush', '수로에 고인 물이 뭉쳤다'),
  crab: f('거품 소라게', 'shield', 'water', '1-shield', '껍데기 뒤에 숨는다'),
  drop: f('물방울 정령', 'shoot', 'water', '1-shoot', '멈춘 물방울이 깨어났다'),
  puffer: f('가시 복어', 'fly', 'water', '1-bomb', '부풀어 떠오른다'),
  wolf: f('눈 늑대', 'rush', 'wind', '2-rush', '하늘 요새의 사냥개'),
  icegolem: f('얼음 골렘', 'shield', 'wind', '2-shield', '요새의 문을 막는다'),
  hare: f('뿔토끼', 'shoot', 'wind', '2-bomb', '뿔을 날린다'),
  sylph: f('바람 정령', 'fly', 'wind', '2-shoot', '비공정의 돛을 찢는다'),
  fboar: f('화염 멧돼지', 'rush', 'fire', '0-rush', '식은 용암 위를 달린다'),
  lava: f('용암 슬라임', 'shield', 'fire', '0-shield', '굳은 껍질이 단단하다'),
  flizard: f('화염 도마뱀', 'shoot', 'fire', '0-shoot', '불덩이를 뱉는다'),
  imp: f('불꽃 임프', 'fly', 'fire', '0-bomb', '불티처럼 날아다닌다'),
  hound: f('밤 사냥개', 'rush', 'dark', '4-rush', '재 속에서 냄새를 쫓는다'),
  grave: f('묘지 기사', 'shield', 'dark', '4-shield', '주인 없는 갑옷'),
  pumpkin: f('저주 호박', 'shoot', 'dark', '4-bomb', '저주를 뱉는다'),
  eye: f('떠도는 눈', 'fly', 'dark', '4-shoot', '무가 남긴 눈'),
  vwolf: f('번개 늑대', 'rush', 'lightning', '2-rush', '신전의 문지기', { own: 'vwolf', tint: '#ffe880' }),
  sentinel: f('신전 갑옷', 'shield', 'lightning', '3-shield', '시간을 지키는 갑옷', { own: 'sentinel', tint: '#ffe880' }),
  vlizard: f('번개 도마뱀', 'shoot', 'lightning', '3-shoot', '번개를 뱉는다', { own: 'vlizard', tint: '#ffe880' }),
  spark: f('번개 정령', 'fly', 'lightning', '2-shoot', '시계 회랑의 불꽃', { own: 'spark', tint: '#fff0a0' }),
  nrush: f('달려드는 조각', 'rush', 'dark', '4-rush', '무의 조각. 닿은 추억을 지운다', { own: 'nrush', tint: '#d8c8ff', hp: 1.15 }),
  nshield: f('막는 조각', 'shield', 'dark', '4-shield', '무의 조각. 아무것도 비치지 않는다', { own: 'nshield', tint: '#d8c8ff', hp: 1.15 }),
  nshoot: f('쏘는 조각', 'shoot', 'dark', '4-bomb', '무의 조각. 빈 곳을 쏘아 보낸다', { own: 'nshoot', tint: '#d8c8ff', hp: 1.15 }),
  nfly: f('떠다니는 조각', 'fly', 'dark', '4-shoot', '무의 조각. 소리 없이 내려온다', { own: 'nfly', tint: '#d8c8ff', hp: 1.15 }),
};

/**
 * 보스의 공격 한 가지. 큰 공격은 바닥에 범위를 tell 초(0.8) 먼저 보여 주고, 끝나면 rest 초(1.5 이상) 빈틈이 있다.
 *  slam 기사 자리에 원 · sweep 앞쪽 부채꼴 · charge 기사 쪽으로 긴 띠를 따라 돌진 · ring 퍼지는 고리 (점프로 넘는다)
 *  shots 탄환 n 발 · rain 기사 둘레에 원 n 개 · leap 뛰어올라 기사 자리에 내려찍기 (보스가 옮겨 간다) · summon 적을 부른다
 *  combo 카이의 3연타 (짧은 예고) · slide 카이의 슬라이딩 (띠) · flee 멀리 물러난다
 */
export interface Move { k: 'slam' | 'sweep' | 'charge' | 'ring' | 'shots' | 'rain' | 'leap' | 'summon' | 'combo' | 'slide' | 'flee'; name: string; tell?: number; rest?: number; r?: number; n?: number; mul?: number; foes?: FoeId[] }
export interface Boss {
  name: string; title: string; elem: Elem;
  /** 엘리멘탈 나이츠: 원소의 심연의 보스 모델 번호 (0 스핑크스 · 1 킹 슬라임 · 2 서리 드래곤 · 3 탑의 주인 · 4 별을 삼킨 자) 또는 기사 모델 */
  look: number | `knight:${Elem}:${'m' | 'f'}`; hue?: number; tint?: string; scale?: number;
  hp: number; atk: number; speed: number; r: number;
  /** 시험하는 것 (PRD '보스가 시험하는 것'): 싸움 방식이 여기서 갈린다 */
  rule: 'shield' | 'heads' | 'air' | 'legs' | 'mirror' | 'back' | 'far' | 'six' | 'echo';
  hint: string;
  moves: Move[];
  /** 체력 50% 아래에서 쓰는 공격 (공격 방식이 바뀐다) */
  moves2: Move[];
  /** heads · six: 속성이 이 차례로 바뀐다 */
  cycle?: Elem[];
  text: string;
}
const m = (k: Move['k'], name: string, o: Partial<Move> = {}): Move => ({ k, name, tell: 0.8, rest: 1.5, mul: 1, ...o });
export const BOSS: Record<BossId, Boss> = {
  golem: {
    name: '종지기 골렘', title: '종을 지키던 것', elem: 'earth', look: 3, hp: 1, atk: 1, speed: 1.6, r: 1.5, rule: 'shield', hint: '방패는 내려베기로 깬다',
    moves: [m('slam', '내려치기', { r: 2.8 }), m('sweep', '휘두르기', { r: 4.2 }), m('charge', '밀고 나가기', { r: 1.6, mul: 1.2 }), m('ring', '종 울림', { r: 9, mul: 0.9 })],
    moves2: [m('rain', '무너지는 돌', { r: 2, n: 4 }), m('leap', '뛰어 찍기', { r: 3.4, mul: 1.3 }), m('ring', '겹친 종 울림', { r: 10, n: 2, mul: 0.9 }), m('sweep', '크게 휘두르기', { r: 5 }), m('summon', '빈 갑옷 부르기', { foes: ['armor', 'boar'], rest: 2 })],
    text: '종이 깨지자 지킬 것을 잃고 날뛴다',
  },
  hydra: {
    name: '수로의 히드라', title: '물 조각을 삼킨 것', elem: 'water', look: 2, hue: 2.2, hp: 1.15, atk: 1, speed: 1.4, r: 1.6, rule: 'heads', cycle: ['wind', 'fire'], hint: '머리의 색에 강한 기사로 교대한다',
    moves: [m('shots', '물 뱉기', { n: 3, tell: 0.6 }), m('sweep', '목 휘두르기', { r: 4.6 }), m('slam', '머리 찍기', { r: 2.6, n: 2 }), m('ring', '물결', { r: 9, mul: 0.9 })],
    moves2: [m('rain', '쏟아지는 물기둥', { r: 2.1, n: 5 }), m('shots', '세 머리 뱉기', { n: 7, tell: 0.6 }), m('charge', '몸통 박치기', { r: 1.8, mul: 1.3 }), m('ring', '겹친 물결', { r: 10, n: 2, mul: 0.9 }), m('summon', '수로의 것들', { foes: ['slime', 'drop'], rest: 2 })],
    text: '머리마다 다른 숨을 쉰다',
  },
  griffon: {
    name: '폭풍 그리폰', title: '하늘 요새의 주인', elem: 'wind', look: 2, hue: -0.9, hp: 1.2, atk: 1.05, speed: 2.6, r: 1.5, rule: 'air', hint: '날고 있을 때는 점프 공격만 닿는다',
    moves: [m('leap', '내리꽂기', { r: 3, mul: 1.2, rest: 2.4 }), m('shots', '깃털 날리기', { n: 5, tell: 0.6 }), m('charge', '스쳐 지나가기', { r: 1.7, mul: 1.1 }), m('ring', '날갯짓', { r: 9, mul: 0.8 })],
    moves2: [m('rain', '회오리 떨구기', { r: 2.1, n: 5 }), m('leap', '두 번 내리꽂기', { r: 3.2, n: 2, mul: 1.2, rest: 2.6 }), m('shots', '깃털 폭풍', { n: 9, tell: 0.6 }), m('charge', '폭풍 돌진', { r: 2, mul: 1.3 }), m('summon', '바람 정령 부르기', { foes: ['sylph', 'sylph'], rest: 2 })],
    text: '땅에 내려앉는 때가 기회다',
  },
  giant: {
    name: '재의 거인', title: '무가 남긴 걸음', elem: 'dark', look: 3, hue: 2.6, scale: 1.25, hp: 1.35, atk: 1.1, speed: 1.2, r: 1.9, rule: 'legs', hint: '다리를 쳐서 무너뜨린 뒤에 몰아친다',
    moves: [m('slam', '발 구르기', { r: 3.4 }), m('sweep', '팔 쓸기', { r: 5.2 }), m('rain', '재 덩이', { r: 2.2, n: 4 }), m('ring', '땅 울림', { r: 10, mul: 0.9 })],
    moves2: [m('leap', '몸 던지기', { r: 4, mul: 1.4, rest: 2.6 }), m('rain', '쏟아지는 재', { r: 2.2, n: 7 }), m('ring', '겹친 땅 울림', { r: 11, n: 3, mul: 0.9 }), m('charge', '밀어 버리기', { r: 2.2, mul: 1.3 }), m('summon', '재에서 일어난 것들', { foes: ['hound', 'eye'], rest: 2 })],
    text: '서 있을 때는 칼이 박히지 않는다',
  },
  ashen: {
    name: '잿빛 기사', title: '종을 울려 버린 사람', elem: 'fire', look: 'knight:fire:m', tint: '#5c5a66', scale: 1.12, hp: 1.3, atk: 1.15, speed: 5, r: 0.7, rule: 'mirror', hint: '내 기술과 같다. 읽고 피한다',
    moves: [m('combo', '3연타', { tell: 0.35, r: 2.8, rest: 0.9 }), m('slide', '슬라이딩 베기', { tell: 0.5, r: 1.4, mul: 1.2, rest: 1.5 }), m('leap', '내려베기', { tell: 0.7, r: 2.8, mul: 1.3, rest: 1.6 }), m('charge', '화염 베기', { tell: 0.6, r: 1.6, mul: 1.3 })],
    moves2: [m('slide', '이어 베기', { tell: 0.4, r: 1.4, n: 2, mul: 1.1, rest: 1.5 }), m('leap', '불새 내려베기', { tell: 0.7, r: 3.6, mul: 1.5, rest: 1.8 }), m('rain', '불벼락', { r: 2.3, n: 6 }), m('combo', '늦은 왼발', { tell: 0.3, r: 3, n: 2, rest: 1.6 }), m('ring', '백 년의 불', { r: 10, mul: 1 })],
    text: '점프 베기도 슬라이딩도 카이와 똑같다',
  },
  judge: {
    name: '감옥의 심판관', title: '입을 막는 것', elem: 'dark', look: 0, hue: 2.4, hp: 1.35, atk: 1.15, speed: 1.5, r: 1.6, rule: 'back', hint: '앞에서는 막힌다. 슬라이딩으로 지나가 뒤를 친다',
    moves: [m('sweep', '판결', { r: 4.8 }), m('shots', '사슬', { n: 5, tell: 0.6 }), m('slam', '망치', { r: 3 }), m('charge', '끌고 가기', { r: 1.8, mul: 1.2 })],
    moves2: [m('rain', '쏟아지는 사슬', { r: 2.2, n: 6 }), m('ring', '겹친 판결', { r: 10, n: 2, mul: 0.9 }), m('leap', '내려앉기', { r: 3.6, mul: 1.3, rest: 2 }), m('shots', '사방 사슬', { n: 10, tell: 0.6 }), m('summon', '간수 부르기', { foes: ['grave', 'hound'], rest: 2 })],
    text: '등 뒤의 그림자만 비어 있다',
  },
  serael: {
    name: '번개 궁수 세라엘', title: '제물을 골라 온 사람', elem: 'lightning', look: 'knight:lightning:f', scale: 1.08, hp: 1.3, atk: 1.2, speed: 5.4, r: 0.7, rule: 'far', hint: '멀리서 쏜다. 점프와 슬라이딩으로 파고든다',
    moves: [m('shots', '번개 화살', { n: 3, tell: 0.5, rest: 1.2 }), m('charge', '꿰뚫는 번개', { r: 1.3, tell: 0.9, mul: 1.4, rest: 1.6 }), m('flee', '번개 구르기', { tell: 0.2, rest: 0.4 }), m('rain', '뇌우', { r: 2.1, n: 4 })],
    moves2: [m('shots', '부채 화살', { n: 7, tell: 0.5, rest: 1.3 }), m('rain', '쏟아지는 뇌우', { r: 2.1, n: 7 }), m('flee', '번개 구르기', { tell: 0.2, rest: 0.3 }), m('charge', '두 줄기 번개', { r: 1.3, n: 2, tell: 0.8, mul: 1.4, rest: 1.8 }), m('ring', '백 발의 화살', { r: 10, n: 2, mul: 0.9 })],
    text: '한 명만 잃는 편이 확실하다고 믿는다',
  },
  mu: {
    name: '무', title: '시간을 먹는 배고픔', elem: 'dark', look: 4, scale: 1.2, hp: 1.9, atk: 1.2, speed: 1.4, r: 1.9, rule: 'six', cycle: ['wind', 'fire', 'water', 'earth', 'lightning', 'dark'], hint: '색이 바뀔 때마다 강한 기사로 교대한다',
    moves: [m('slam', '삼키기', { r: 3.2 }), m('rain', '지워지는 자리', { r: 2.2, n: 5 }), m('ring', '빈 종소리', { r: 11, mul: 0.9 }), m('shots', '없던 것', { n: 6, tell: 0.6 })],
    moves2: [m('rain', '사라지는 거리', { r: 2.3, n: 8 }), m('ring', '겹친 빈 종소리', { r: 12, n: 3, mul: 0.9 }), m('leap', '덮치기', { r: 4.2, mul: 1.4, rest: 2.2 }), m('sweep', '쓸어 지우기', { r: 5.6 }), m('summon', '조각 흘리기', { foes: ['nrush', 'nfly', 'nshoot'], rest: 2 })],
    text: '말도 악의도 없다. 먹힌 사람은 처음부터 없던 사람이 된다',
  },
  echo: {
    name: '메아리', title: '무가 삼킨 시간의 찌꺼기', elem: 'dark', look: 4, hue: 1.5, scale: 1.05, hp: 2.1, atk: 1.3, speed: 2.4, r: 1.6, rule: 'echo', cycle: ['fire', 'water', 'wind', 'earth', 'dark', 'lightning'], hint: '여섯 기사의 기술을 흉내 낸다',
    moves: [m('charge', '화염 베기의 메아리', { r: 1.7, mul: 1.3 }), m('ring', '대해일의 메아리', { r: 11, mul: 1 }), m('rain', '어둠 운석의 메아리', { r: 2.6, n: 5 }), m('slam', '지진의 메아리', { r: 3.6 }), m('shots', '번개 화살의 메아리', { n: 7, tell: 0.5 })],
    moves2: [m('slide', '질풍 연참의 메아리', { tell: 0.8, r: 1.5, n: 3, mul: 1.1 }), m('leap', '산 떨어뜨리기의 메아리', { r: 4.4, mul: 1.5, rest: 2 }), m('rain', '불벼락의 메아리', { r: 2.4, n: 9 }), m('ring', '겹친 메아리', { r: 12, n: 3, mul: 1 }), m('shots', '백 발의 메아리', { n: 12, tell: 0.5 }), m('summon', '조각 흘리기', { foes: ['nrush', 'nshield', 'nfly'], rest: 2 })],
    text: '끊긴 길 너머에 고여 있었다',
  },
};
