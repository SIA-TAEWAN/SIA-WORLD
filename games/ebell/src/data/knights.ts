/**
 * 기사 여섯 명: 능력치 · 무기 · 스킬 · 교대 스킬. 직업 · 무기 · 스킬 이름은 엘리멘탈 나이츠: 원소의 심연의 것이다.
 * 수치는 모두 시작값 (PRD '이 문서가 제안하는 기본값').
 */
import type { Elem, KnightId } from './types.ts';

/**
 * 스킬의 한 번의 타격.
 * t 누른 뒤 몇 초에 · at 어디에 (self 내 자리 · front 앞 dist 칸 · target 조준한 적 자리, 없으면 front)
 * r 반지름 · len 이 있으면 앞으로 뻗는 띠 (폭 r) · mul 공격력의 몇 배 · stun 기절 · burn 화상(초) · pull 가운데로 끈다 · breaks 방패를 깬다
 */
export interface Hit { t: number; at: 'self' | 'front' | 'target'; dist?: number; r: number; len?: number; mul: number; stun?: number; burn?: number; pull?: boolean; breaks?: boolean }
export interface Skill {
  id: string; name: string; text: string; cd: number;
  /** 엘리멘탈 나이츠: 원소의 심연의 동작 이름 (gfx: dash · nova · spin · roll · blink …) */
  shape: 'dash' | 'jet' | 'nova' | 'spin' | 'roll' | 'blink' | 'meteor' | 'leap';
  /** 몸이 움직인다: 앞으로 dist 칸을 sec 초에. free = 그동안 무적 · 적을 지나간다 */
  move?: { dist: number; sec: number; free?: boolean; toTarget?: boolean };
  hits: Hit[];
  /** 내 체력을 이만큼 회복 (최대 체력의 비율) */
  heal?: number;
  /** 스킬을 쓰는 동안 못 움직이는 시간 */
  lock: number;
}
export interface Knight {
  id: KnightId; name: string; job: string; elem: Elem; sex: 'm' | 'f';
  /** 무기 두 종류의 이름 · 엘리멘탈 나이츠: 원소의 심연의 아이콘 */
  weapons: [string, string]; icons: [string, string];
  hp: number; atk: number; speed: number;
  /** 점프: 처음 빠르기 · 떨어지는 힘. 기사마다 점프 느낌이 다르다 */
  jump: number; gravity: number;
  /** 기본 공격: 닿는 거리 · 부채꼴 반각(라디안) · 3연타의 길이(초) · 타마다 배수. far = 멀리 쏜다 (탄환) */
  reach: number; arc: number; swing: [number, number, number]; mul: [number, number, number]; far?: boolean;
  skills: [Skill, Skill];
  /** 기사 이야기를 끝내면 열리는 숨은 기술: 스킬 두 칸 중 하나에 바꿔 끼운다 */
  hidden: Skill;
  /** 교대 스킬: 화면에 나타나는 특징 한 줄 · 타격 */
  swap: { name: string; hits: Hit[] };
  /** 길을 여는 능력 */
  gate: string;
  /** 속성색: 지금 쓰는 기사의 색 하나가 UI 의 강조색이다 */
  color: string;
}

const hit = (h: Partial<Hit> & { r: number; mul: number }): Hit => ({ t: 0.12, at: 'self', ...h });
const many = (n: number, from: number, gap: number, h: Partial<Hit> & { r: number; mul: number }): Hit[] => Array.from({ length: n }, (_, i) => hit({ ...h, t: from + gap * i }));

export const KNIGHT: Record<KnightId, Knight> = {
  kai: {
    id: 'kai', name: '카이', job: '불 기사', elem: 'fire', sex: 'm', weapons: ['장검', '대검'], icons: ['sword', 'great'], color: '#ff6a3d',
    hp: 100, atk: 10, speed: 6.2, jump: 11.5, gravity: 30, reach: 2.5, arc: 1.15, swing: [0.3, 0.3, 0.46], mul: [1, 1, 1.5],
    skills: [
      { id: 'flame_slash', name: '화염 베기', text: '돌진하며 지나간 적에게 화상을 입힌다', cd: 5, shape: 'dash', lock: 0.3, move: { dist: 6, sec: 0.22, free: true }, hits: [hit({ t: 0.05, at: 'self', r: 1.6, len: 6.5, mul: 2.4, burn: 4 })] },
      { id: 'phoenix_descent', name: '피닉스 강림', text: '주변 전체 피해. 방패도 깨뜨린다', cd: 16, shape: 'nova', lock: 0.5, hits: [hit({ t: 0.3, r: 5.2, mul: 5.5, burn: 3, breaks: true })] },
    ],
    hidden: { id: 'fire_rain', name: '불벼락', text: '적이 모인 자리에 불덩이를 여섯 번 떨어뜨린다', cd: 18, shape: 'nova', lock: 0.45, hits: many(6, 0.3, 0.16, { at: 'target', dist: 4, r: 2.6, mul: 1.9, burn: 3 }) },
    swap: { name: '불새의 날개', hits: [hit({ t: 0.1, at: 'front', dist: 1.5, r: 4.2, mul: 4.5, burn: 3 })] },
    gate: '횃불과 덩굴 태우기',
  },
  rina: {
    id: 'rina', name: '리나', job: '물 기사', elem: 'water', sex: 'f', weapons: ['창', '언월도'], icons: ['spear', 'glaive'], color: '#4fb6ff',
    hp: 108, atk: 9.2, speed: 6, jump: 11, gravity: 28, reach: 3.3, arc: 0.6, swing: [0.32, 0.32, 0.5], mul: [1, 1, 1.5],
    skills: [
      { id: 'ice_spear', name: '얼음 창', text: '꿰뚫는 얼음 창으로 앞의 적을 얼린다', cd: 6, shape: 'jet', lock: 0.35, hits: [hit({ t: 0.15, r: 1.1, len: 9, mul: 2.6, stun: 1.2 })] },
      { id: 'great_deluge', name: '대해일', text: '주변을 쓸고 체력을 회복한다', cd: 16, shape: 'nova', lock: 0.5, heal: 0.22, hits: [hit({ t: 0.3, r: 5.6, mul: 4.6 })] },
    ],
    hidden: { id: 'ice_prison', name: '얼음 감옥', text: '주변의 모든 적을 얼음에 가둔다', cd: 18, shape: 'nova', lock: 0.5, hits: [hit({ t: 0.3, r: 6, mul: 4, stun: 2.8 })] },
    swap: { name: '물보라', hits: [hit({ t: 0.1, r: 4.6, mul: 3.4, stun: 1.6 })] },
    gate: '물길을 얼려 발판 만들기',
  },
  silphy: {
    id: 'silphy', name: '실피', job: '바람 기사', elem: 'wind', sex: 'f', weapons: ['쌍검', '쌍단검'], icons: ['twin', 'dagger'], color: '#6fe3a8',
    hp: 92, atk: 8.4, speed: 7, jump: 12.5, gravity: 27, reach: 2.3, arc: 1.25, swing: [0.22, 0.22, 0.36], mul: [0.85, 0.85, 1.4],
    skills: [
      { id: 'gale_combo', name: '질풍 연참', text: '돌진하며 네 번 벤다', cd: 5, shape: 'dash', lock: 0.32, move: { dist: 6.5, sec: 0.26, free: true }, hits: many(4, 0.04, 0.06, { r: 1.7, len: 3, mul: 0.85 }) },
      { id: 'sky_tempest', name: '천공의 회오리', text: '몸 둘레에 회오리를 일으켜 움직이며 벤다', cd: 16, shape: 'spin', lock: 0.1, hits: many(10, 0.15, 0.28, { r: 3.2, mul: 0.7, pull: true }) },
    ],
    hidden: { id: 'thousand_cuts', name: '천 갈래 베기', text: '바람의 분신이 주변 적을 번갈아 벤다', cd: 18, shape: 'spin', lock: 0.4, hits: many(12, 0.2, 0.12, { at: 'target', dist: 3, r: 2.8, mul: 0.9 }) },
    swap: { name: '바람 줄기', hits: many(4, 0.1, 0.1, { at: 'front', dist: 1.5, r: 3.6, mul: 1.2, pull: true }) },
    gate: '공중 대시로 벌어진 틈 건너기',
  },
  gron: {
    id: 'gron', name: '그론', job: '땅 기사', elem: 'earth', sex: 'm', weapons: ['망치', '도끼'], icons: ['hammer', 'axe'], color: '#ffc23a',
    hp: 130, atk: 11.5, speed: 5.4, jump: 10.5, gravity: 34, reach: 2.6, arc: 1.2, swing: [0.4, 0.4, 0.6], mul: [1.15, 1.15, 1.8],
    skills: [
      { id: 'quake', name: '지진', text: '주변을 내려쳐 적을 기절시킨다', cd: 6, shape: 'nova', lock: 0.45, hits: [hit({ t: 0.28, r: 3.6, mul: 2.4, stun: 1.6, breaks: true })] },
      { id: 'mountain_drop', name: '산 떨어뜨리기', text: '높이 뛰어올라 적이 모인 자리를 내려찍는다', cd: 16, shape: 'leap', lock: 0.7, move: { dist: 5, sec: 0.55, free: true, toTarget: true }, hits: [hit({ t: 0.56, r: 4.6, mul: 6, stun: 1.2, breaks: true })] },
    ],
    hidden: { id: 'stone_golem', name: '돌 거인', text: '돌 거인이 솟아 주변을 세 번 내려친다', cd: 18, shape: 'nova', lock: 0.4, hits: many(3, 0.35, 0.5, { at: 'target', dist: 3, r: 3.6, mul: 2.6, stun: 0.8, breaks: true }) },
    swap: { name: '금 간 화면', hits: [hit({ t: 0.18, at: 'front', dist: 1, r: 4.4, mul: 5, stun: 1.4, breaks: true })] },
    gate: '금 간 바닥 부수기',
  },
  belion: {
    id: 'belion', name: '벨리온', job: '어둠 법사', elem: 'dark', sex: 'm', weapons: ['지팡이', '마도서'], icons: ['staff', 'tome'], color: '#b98aff',
    hp: 78, atk: 11, speed: 5.8, jump: 11, gravity: 26, reach: 8, arc: 0.35, swing: [0.42, 0.42, 0.6], mul: [1, 1, 1.7], far: true,
    skills: [
      { id: 'shadow_blink', name: '그림자 이동', text: '순간이동하며 떠난 자리와 닿은 자리를 터뜨린다', cd: 6, shape: 'blink', lock: 0.25, move: { dist: 6, sec: 0.08, free: true }, hits: [hit({ t: 0.02, r: 2.4, mul: 1.6 }), hit({ t: 0.14, r: 2.6, mul: 2.2 })] },
      { id: 'dark_meteor', name: '어둠 운석', text: '적이 모인 자리에 커다란 운석을 떨어뜨린다', cd: 16, shape: 'meteor', lock: 0.6, hits: [hit({ t: 0.2, at: 'target', dist: 5, r: 3, mul: 0.6, pull: true }), hit({ t: 0.75, at: 'target', dist: 5, r: 4.4, mul: 7 })] },
    ],
    hidden: { id: 'soul_storm', name: '영혼 폭풍', text: '몸 둘레에 영혼을 불러 움직이며 갉아먹는다', cd: 18, shape: 'spin', lock: 0.1, hits: many(12, 0.15, 0.3, { r: 3.8, mul: 0.85 }) },
    swap: { name: '그림자 눈', hits: [hit({ t: 0.1, at: 'front', dist: 2, r: 4.6, mul: 0.8, pull: true }), hit({ t: 0.45, at: 'front', dist: 2, r: 4, mul: 4.4 })] },
    gate: '그림자 벽 통과',
  },
  serael: {
    id: 'serael', name: '세라엘', job: '번개 궁수', elem: 'lightning', sex: 'f', weapons: ['활', '석궁'], icons: ['bow', 'xbow'], color: '#ffe14d',
    hp: 82, atk: 10.4, speed: 6.6, jump: 11.5, gravity: 28, reach: 9, arc: 0.3, swing: [0.3, 0.3, 0.5], mul: [0.9, 0.9, 1.6], far: true,
    skills: [
      { id: 'volt_roll', name: '번개 구르기', text: '구르면서 번개 화살을 쏜다', cd: 5, shape: 'roll', lock: 0.36, move: { dist: 5, sec: 0.34, free: true }, hits: many(3, 0.1, 0.1, { at: 'target', dist: 6, r: 1.4, mul: 1 }) },
      { id: 'thunder_lance', name: '꿰뚫는 번개', text: '앞쪽의 적을 모두 꿰뚫는 번개를 쏜다', cd: 14, shape: 'jet', lock: 0.5, hits: [hit({ t: 0.3, r: 1.2, len: 14, mul: 5.6, stun: 0.6 })] },
    ],
    hidden: { id: 'arrow_storm', name: '백 발의 화살', text: '사방으로 번개 화살을 쏟아 낸다', cd: 18, shape: 'spin', lock: 0.2, hits: many(10, 0.15, 0.22, { r: 6.5, mul: 0.75 }) },
    swap: { name: '화면을 가르는 번개', hits: [hit({ t: 0.12, r: 30, mul: 3.2, stun: 0.5 })] },
    gate: '번개로 먼 장치 움직이기',
  },
};

/** 속성 상성: 왼쪽이 오른쪽에 강하다 (엘리멘탈 나이츠: 원소의 심연과 같다) */
export const STRONG: Record<Elem, Elem[]> = { fire: ['wind'], water: ['fire', 'dark'], wind: ['earth'], earth: ['water', 'lightning'], lightning: ['water'], dark: ['fire'] };
export const ELEM_NAME: Record<Elem, string> = { fire: '불', water: '물', wind: '바람', earth: '땅', lightning: '번개', dark: '어둠' };
export const ELEM_COLOR: Record<Elem, string> = { fire: '#ff6a3d', water: '#4fb6ff', wind: '#6fe3a8', earth: '#ffc23a', lightning: '#ffe14d', dark: '#b98aff' };
