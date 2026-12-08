/**
 * 시아요괴행 캐릭터 13명 (십이지 12 + 고양이). 움직임 · 점프 · 크기 · 판정은 모두 같고 공격만 다르다 (PRD §4).
 * 공격 수치는 단계(1~3)마다 따로 적는다 — 고칠 때 이 표만 보면 된다.
 *
 * 단위: 속도 SUB/틱 (256 = 1 px/틱), 크기 · 상자 px, 시간 틱.
 * 상자 Box = [x0, y0, x1, y1]: 발 가운데 기준, 오른쪽을 볼 때 (왼쪽을 보면 x 가 뒤집힌다), y 는 위가 − .
 * 방향: 보는 쪽 · ↑+공격 = 위 · 공중에서 ↓+공격 = 아래. dirs 가 false 인 캐릭터(포물선 · 땅을 따라가는 것)는 언제나 앞으로.
 * 사다리 위 · 아기 동물일 때는 공격하지 못한다.
 * 규칙 3 (2026-12-08, 주인: "누르고 있으면 1초에 한 발 정도 · 총알을 느리게 · 비거리를 길게"): 연사 간격 cd 42~76틱 (0.7~1.3초),
 * 투사체 속도 약 0.6배 · 사는 틱을 늘려 비거리 약 1.5배, 쥐 · 고양이 · 개는 한 방 1 → 2. 보스 체력은 enemies.ts 에서 같이 줄였다.
 * 규칙 4 (2026-12-08, 주인: "총알속도를 조금 올려줘" = 연사 간격 · "근거리 공격 범위를 앞쪽으로"): cd × 약 0.72 (30~54틱, 0.5~0.9초),
 * 동시에 있을 수 있는 수 max 를 그만큼 늘림, 근접 상자 앞쪽 끝 약 1.4배. 보스 체력은 약 1.3배.
 */

export type Box = readonly [number, number, number, number];

/** 투사체 종류: line 직선 · lob 포물선 · crawl 땅을 따라 기어감 · roll 굴러감 · boomerang 돌아옴 · homing 적을 따라감 · fire 제자리 불꽃(자취) */
export type ShotKind = 'line' | 'lob' | 'crawl' | 'roll' | 'boomerang' | 'homing' | 'fire';

export interface ShotSpec {
  kind: ShotKind;
  /** 오른쪽 · 앞을 볼 때의 처음 속도 (SUB/틱) */
  vx: number;
  vy: number;
  /** 판정 반 크기 (px) */
  hw: number;
  hh: number;
  dmg: number;
  /** 사는 틱 */
  life: number;
  /** 나오는 높이 차이 (px, + 아래) — 2발 위아래로 겹쳐 쏠 때 */
  dy?: number;
  /** 맞혀도 사라지지 않음 (같은 적은 한 번만) */
  pierce?: boolean;
  /** 중력 (SUB/틱²) */
  grav?: number;
  /** 닿으면 터짐: 범위 반지름 (px) · 피해 */
  boom?: number;
  boomDmg?: number;
  /** 벽에 튕기는 횟수 */
  bounceWall?: number;
  /** 땅에 닿을 때 다시 튀는 속도 (굴러가며 튕김) */
  hop?: number;
  /** 지나간 자리에 남기는 불꽃 · 독 웅덩이: every 틱마다 */
  trail?: { every: number; life: number; dmg: number; hw: number; hh: number };
  /** 맞힌 적을 멈추는 틱 */
  stun?: number;
  /** 땅속에 숨은 요괴(솟기 전)도 맞힌다 */
  low?: boolean;
  /** homing: 이 틱마다 한 칸(32방향) 돈다 · boomerang: 이 틱 뒤 돌아온다 */
  turn?: number;
  back?: number;
}

export interface MeleeSpec {
  /** 앞 · 위 · 아래(공중) 상자 */
  box: Box;
  up: Box;
  down: Box;
  /** 판정이 살아 있는 틱 */
  active: number;
  dmg: number;
  /** 적 투사체를 막는다 (소 철퇴) */
  blocks?: boolean;
  /** 이 틱 뒤에 한 번 더 벤다 (호랑이 3단계) */
  again?: number;
  /** 휘두를 때 나가는 충격파 */
  wave?: ShotSpec;
}

export interface AttackLevel {
  /** 다음 공격까지 틱 (누르고 있으면 이 간격으로 연사) */
  cd: number;
  /** 화면에 동시에 있을 수 있는 이 캐릭터 투사체 수 (자취 빼고) */
  max: number;
  shots?: readonly ShotSpec[];
  melee?: MeleeSpec;
  /** 고양이 공중 아래 찍기: 떨어지는 동안 발밑 상자, 요괴를 밟으면 정해진 높이로 튄다 (PHYS.catBounce) */
  pounce?: { box: Box; dmg: number; wave?: ShotSpec };
}

export interface CharDef {
  id: CharId;
  name: string;
  weapon: string;
  good: string;
  bad: string;
  lv2: string;
  lv3: string;
  /** 'base' 처음부터 · 숫자 = 그 맵을 깨면 · 'buy' 해피코인으로 산다 (고양이) */
  unlock: 'base' | number | 'buy';
  /** ↑ · ↓ 방향 공격이 되나 */
  dirs: boolean;
  lv: readonly [AttackLevel, AttackLevel, AttackLevel];
}

export const CHAR_IDS = ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake', 'horse', 'sheep', 'monkey', 'rooster', 'dog', 'pig', 'cat'] as const;
export type CharId = (typeof CHAR_IDS)[number];

const line = (vx: number, vy: number, hw: number, hh: number, dmg: number, life: number, more: Partial<ShotSpec> = {}): ShotSpec =>
  ({ kind: 'line', vx, vy, hw, hh, dmg, life, ...more });

// ── 쥐: 표창 (직선, 연사가 가장 빠름)
const SHURI = (vy = 0, dy = 0) => line(1280, vy, 7, 7, 2, 100, { dy });
// ── 소: 방울 철퇴 (앞 근접, 강함, 투사체를 막음)
const MACE1: MeleeSpec = { box: [4, -46, 64, 0], up: [-18, -84, 22, -30], down: [-16, -6, 16, 34], active: 10, dmg: 3, blocks: true };
const MACE2: MeleeSpec = { box: [4, -56, 84, 4], up: [-26, -100, 30, -30], down: [-22, -6, 22, 46], active: 10, dmg: 3, blocks: true };
const MACE_WAVE: ShotSpec = { kind: 'crawl', vx: 1024, vy: 0, hw: 10, hh: 12, dmg: 2, life: 80, pierce: true, grav: 96 };
// ── 호랑이: 발톱 (앞 · 위 반원)
const CLAW1: MeleeSpec = { box: [-6, -78, 58, 2], up: [-30, -96, 30, -24], down: [-24, -8, 24, 30], active: 7, dmg: 2 };
const CLAW2: MeleeSpec = { box: [-8, -92, 76, 4], up: [-40, -112, 40, -24], down: [-30, -8, 30, 42], active: 7, dmg: 2 };
// ── 토끼: 달떡 (포물선)
const MOCHI = (vx: number, vy: number, boom = 0): ShotSpec => ({ kind: 'lob', vx, vy, hw: 8, hh: 8, dmg: 2, life: 150, grav: 48, ...(boom ? { boom, boomDmg: 1 } : {}) });
// ── 용: 여의주 (느린 관통)
const PEARL = (r: number, trail = false): ShotSpec =>
  line(640, 0, r, r, 2, 220, { pierce: true, ...(trail ? { trail: { every: 8, life: 40, dmg: 1, hw: 10, hh: 12 } } : {}) });
// ── 뱀: 독 (땅을 기어감, 낮은 적 · 땅속 적)
const POISON = (vx: number, puddle = false): ShotSpec => ({
  kind: 'crawl', vx, vy: 0, hw: 10, hh: 7, dmg: 2, life: 150, grav: 96, low: true,
  ...(puddle ? { trail: { every: 10, life: 50, dmg: 1, hw: 12, hh: 6 } } : {}),
});
// ── 말: 창 (긴 직선, 빠름, 연사 느림)
const SPEAR = (dy = 0, pierce = false) => line(1536, 0, 22, 5, 2, 110, { dy, pierce });
// ── 양: 부메랑
const FLEECE = (r: number, vy = 0): ShotSpec => ({ kind: 'boomerang', vx: 1024, vy, hw: r, hh: r, dmg: 2, life: 200, pierce: true, back: 52 });
// ── 원숭이: 여의봉 (위아래로 긴 막대)
const STAFF1: MeleeSpec = { box: [6, -100, 44, 30], up: [-12, -140, 12, -20], down: [-12, -10, 12, 60], active: 9, dmg: 2 };
const STAFF2: MeleeSpec = { box: [6, -128, 50, 48], up: [-14, -176, 14, -20], down: [-14, -10, 14, 84], active: 9, dmg: 2 };
const STAFF3: MeleeSpec = { box: [-52, -128, 68, 48], up: [-52, -176, 52, -10], down: [-52, -40, 52, 84], active: 16, dmg: 2 };
// ── 닭: 깃털 부채꼴 (멀수록 빈틈)
const FEATHER = (vy: number, bounce = 0) => line(1152, vy, 6, 6, 1, 100, bounce ? { bounceWall: bounce } : {});
// ── 개: 뼈다귀 (따라감)
const BONE = (dy = 0, stun = 0): ShotSpec => ({ kind: 'homing', vx: 768, vy: 0, hw: 9, hh: 7, dmg: 2, life: 260, turn: 3, dy, ...(stun ? { stun } : {}) });
// ── 돼지: 박 폭탄 (땅에 굴러감, 땅 위 적을 쓸어버림)
const GOURD = (boom: number, hop = 0): ShotSpec => ({ kind: 'roll', vx: 768, vy: 0, hw: 10, hh: 10, dmg: 3, life: 150, grav: 96, boom, boomDmg: 3, ...(hop ? { hop } : {}) });
// ── 고양이: 할퀴기 연타 + 공중 아래 찍기
const SCRATCH1: MeleeSpec = { box: [2, -40, 44, 0], up: [-16, -66, 16, -28], down: [-14, -4, 14, 24], active: 4, dmg: 2 };
const SCRATCH2: MeleeSpec = { box: [2, -48, 58, 2], up: [-22, -80, 22, -28], down: [-20, -4, 20, 34], active: 4, dmg: 2 };
const POUNCE1 = { box: [-14, -6, 14, 10] as Box, dmg: 2 };
const POUNCE2 = { box: [-22, -6, 22, 14] as Box, dmg: 2 };
const CAT_WAVE: ShotSpec = { kind: 'crawl', vx: 896, vy: 0, hw: 10, hh: 10, dmg: 2, life: 70, pierce: true, grav: 96 };

export const CHARS: Record<CharId, CharDef> = {
  rat: {
    id: 'rat', name: '쥐', weapon: '표창', good: '연사가 가장 빠름', bad: '앞으로만 좁게', lv2: '2발씩', lv3: '3발 부채꼴', unlock: 'base', dirs: true,
    lv: [
      { cd: 34, max: 3, shots: [SHURI()] },
      { cd: 34, max: 6, shots: [SHURI(0, -6), SHURI(0, 6)] },
      { cd: 34, max: 9, shots: [SHURI(-192), SHURI(), SHURI(192)] },
    ],
  },
  ox: {
    id: 'ox', name: '소', weapon: '방울 철퇴', good: '매우 강함, 적 투사체를 막음', bad: '사거리 짧음', lv2: '범위 증가', lv3: '휘두를 때 충격파', unlock: 'base', dirs: true,
    lv: [
      { cd: 48, max: 1, melee: MACE1 },
      { cd: 48, max: 1, melee: MACE2 },
      { cd: 48, max: 2, melee: { ...MACE2, wave: MACE_WAVE } },
    ],
  },
  tiger: {
    id: 'tiger', name: '호랑이', weapon: '발톱 베기', good: '위쪽까지 한 번에', bad: '사거리 짧음', lv2: '범위 증가', lv3: '베기 2번 연속', unlock: 'base', dirs: true,
    lv: [
      { cd: 40, max: 1, melee: CLAW1 },
      { cd: 40, max: 1, melee: CLAW2 },
      { cd: 42, max: 1, melee: { ...CLAW2, again: 9 } },
    ],
  },
  rabbit: {
    id: 'rabbit', name: '토끼', weapon: '달떡', good: '장애물 너머 · 아래쪽 적', bad: '바로 앞 적에 약함', lv2: '터질 때 범위 피해', lv3: '2개씩', unlock: 'base', dirs: false,
    lv: [
      { cd: 40, max: 4, shots: [MOCHI(896, -1536)] },
      { cd: 40, max: 4, shots: [MOCHI(896, -1536, 40)] },
      { cd: 40, max: 8, shots: [MOCHI(896, -1536, 40), MOCHI(576, -1792, 40)] },
    ],
  },
  dragon: {
    id: 'dragon', name: '용', weapon: '여의주', good: '여러 적을 뚫음', bad: '느리게 날아감', lv2: '크기 증가', lv3: '지나간 자리에 잠깐 불꽃', unlock: 1, dirs: true,
    lv: [
      { cd: 50, max: 5, shots: [PEARL(10)] },
      { cd: 50, max: 5, shots: [PEARL(16)] },
      { cd: 50, max: 5, shots: [PEARL(16, true)] },
    ],
  },
  snake: {
    id: 'snake', name: '뱀', weapon: '독', good: '낮은 적 · 땅속 적', bad: '공중 적을 못 맞힘', lv2: '속도 증가', lv3: '지나간 땅에 독 웅덩이', unlock: 2, dirs: false,
    lv: [
      { cd: 40, max: 4, shots: [POISON(768)] },
      { cd: 40, max: 4, shots: [POISON(1024)] },
      { cd: 40, max: 4, shots: [POISON(1024, true)] },
    ],
  },
  horse: {
    id: 'horse', name: '말', weapon: '창', good: '사거리가 가장 김, 빠름', bad: '연사 느림', lv2: '2개씩', lv3: '관통', unlock: 3, dirs: true,
    lv: [
      { cd: 54, max: 2, shots: [SPEAR()] },
      { cd: 54, max: 4, shots: [SPEAR(-7), SPEAR(7)] },
      { cd: 54, max: 4, shots: [SPEAR(-7, true), SPEAR(7, true)] },
    ],
  },
  sheep: {
    id: 'sheep', name: '양', weapon: '양털 부메랑', good: '돌아오며 두 번 맞힘', bad: '멀리 못 감', lv2: '크기 증가', lv3: '2개 동시', unlock: 4, dirs: true,
    lv: [
      { cd: 44, max: 5, shots: [FLEECE(10)] },
      { cd: 44, max: 5, shots: [FLEECE(15)] },
      { cd: 44, max: 10, shots: [FLEECE(15, -256), FLEECE(15, 256)] },
    ],
  },
  monkey: {
    id: 'monkey', name: '원숭이', weapon: '여의봉', good: '위 · 아래 적에 강함', bad: '앞쪽이 짧음', lv2: '길이 증가', lv3: '휘두를 때 회전', unlock: 5, dirs: true,
    lv: [
      { cd: 40, max: 1, melee: STAFF1 },
      { cd: 40, max: 1, melee: STAFF2 },
      { cd: 44, max: 1, melee: STAFF3 },
    ],
  },
  rooster: {
    id: 'rooster', name: '닭', weapon: '깃털', good: '넓게 퍼짐', bad: '멀수록 빈틈', lv2: '5갈래', lv3: '깃털이 벽에 튕김', unlock: 6, dirs: true,
    lv: [
      { cd: 44, max: 9, shots: [FEATHER(-256), FEATHER(0), FEATHER(256)] },
      { cd: 44, max: 15, shots: [FEATHER(-416), FEATHER(-208), FEATHER(0), FEATHER(208), FEATHER(416)] },
      { cd: 44, max: 15, shots: [FEATHER(-416, 1), FEATHER(-208, 1), FEATHER(0, 1), FEATHER(208, 1), FEATHER(416, 1)] },
    ],
  },
  dog: {
    id: 'dog', name: '개', weapon: '뼈다귀', good: '조준이 필요 없음', bad: '느리게 날아감', lv2: '2개씩', lv3: '맞힌 적을 잠깐 멈춤', unlock: 7, dirs: true,
    lv: [
      { cd: 48, max: 6, shots: [BONE()] },
      { cd: 48, max: 12, shots: [BONE(-8), BONE(8)] },
      { cd: 48, max: 12, shots: [BONE(-8, 60), BONE(8, 60)] },
    ],
  },
  pig: {
    id: 'pig', name: '돼지', weapon: '박 폭탄', good: '땅 위 적을 쓸어버림', bad: '공중 · 위쪽을 못 맞힘', lv2: '폭발 범위 증가', lv3: '굴러가며 튕김', unlock: 8, dirs: false,
    lv: [
      { cd: 52, max: 3, shots: [GOURD(32)] },
      { cd: 52, max: 3, shots: [GOURD(56)] },
      { cd: 52, max: 3, shots: [GOURD(56, 1024)] },
    ],
  },
  cat: {
    id: 'cat', name: '고양이', weapon: '할퀴기 · 아래 찍기', good: '아래 찍기로 적을 밟고 다시 뜀', bad: '사거리 매우 짧음', lv2: '범위 증가', lv3: '아래 찍기 뒤 충격파', unlock: 'buy', dirs: true,
    lv: [
      { cd: 30, max: 1, melee: SCRATCH1, pounce: POUNCE1 },
      { cd: 30, max: 1, melee: SCRATCH2, pounce: POUNCE2 },
      { cd: 30, max: 3, melee: SCRATCH2, pounce: { ...POUNCE2, wave: CAT_WAVE } },
    ],
  },
};

/** 해금: 기본 4명 + 깬 맵 수만큼 (용 = 1맵 … 돼지 = 8맵) + 고양이는 산 사람만 */
export function unlockedChars(clearedMaps: number, catOwned = false): CharId[] {
  return CHAR_IDS.filter(id => {
    const u = CHARS[id].unlock;
    return u === 'base' || (u === 'buy' ? catOwned : clearedMaps >= u);
  });
}
