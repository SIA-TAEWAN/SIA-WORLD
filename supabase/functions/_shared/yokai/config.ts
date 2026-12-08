/**
 * 시아요괴행 수치 · 형식. 화면(games/yokai)과 서버(yokai-finish)가 같이 쓴다 (Deno 규칙: 상대 경로 + .ts, npm 없음).
 *
 * ── 판 시뮬레이션 ──
 * 1초 60틱 고정. 상태 값은 모두 정수: 위치 · 속도는 1/256 px (SUB), 시간은 틱. + − × ÷ 와 Math.floor/abs/min/max 만 쓴다
 * (Math.sin/cos/atan2/hypot/pow/random 금지 — 각도는 아래 SIN64 · DIR32 정수 표). 그래서 아이폰 JavaScriptCore · Chrome · Deno 가 비트 단위로 같다.
 * 좌표: x 오른쪽 +, y 아래 + (화면과 같음). 플레이어 · 요괴 · 아이템의 (x, y) = 발 가운데. 기준 화면 896×504 (VIEW_W 만큼만 앞을 본다).
 * 난수(rng.ts, 씨앗)는 보스가 쉬는 틱 · 비 떨어지는 자리의 아주 작은 흔들림에만 쓴다.
 *
 * ── 맵 형식 (maps/m01.ts …) ──
 * MapDef = { id, name, theme, region, limit(초), sections: string[][], legend?, loot, bosses, zones?, dark? }
 *   sections = 화면(40칸)씩 끊은 글자 줄 묶음. 묶음마다 줄 수가 같고, 왼쪽부터 가로로 이어 붙여 한 장의 맵이 된다 (한 칸 = 32 px).
 *   맨 아래 줄보다 아래로 떨어지면 구덩이 (죽음). 맵 왼쪽 · 오른쪽 끝은 벽.
 *   지형 글자:  .  빈칸     #  땅 · 벽     =  얇은 발판 (위에서만 밟힘, ↓+점프로 내려감)     H  사다리 (맨 위 칸은 밟힘)
 *              ^  가시 (칸 아래 절반)     ~  물 · 늪     L  용암     I  얼음 (미끄러움)     <  >  밀어내는 바닥 (그쪽으로)
 *              %  무너지는 바닥 (밟으면 흔들리다 꺼지고 잠시 뒤 돌아옴)
 *   물건 글자 (그 칸은 빈칸이 된다. 자리 = 칸의 아래 가운데):
 *              P  시작   K  중간 지점 (맵에 2개: 중간 · 보스 방 앞)   R  보스 방 왼쪽 벽 (여기서 40칸 = ROOM_W 가 보스 방)
 *              B  보스   D  문 (열쇠를 들고 닿으면 깸)   j  항아리   c  궤짝   h  숨은 궤짝 (가까이 가면 땅에서 솟음)
 *              요괴 = 소문자 (enemies.ts FOES 의 ch),  함정 = 대문자 (enemies.ts HAZARDS 의 ch)
 *              legend 의 글자 (보통 숫자) = 맵마다 정하는 발판: { plat: 'h'|'v'|'c'|'sink'|'bob', w(칸), range(px), period, phase, pause }
 *   loot = 항아리 · 궤짝 · 숨은 궤짝에 든 것, 읽는 순서(왼쪽 칸부터, 같은 칸이면 위부터)대로 한 글자씩 (ITEMS 의 code). 모자라면 엽전.
 *   bosses = 보스 id 목록 (enemies.ts BOSSES). 여러 개면 차례로 나오고 마지막 보스가 열쇠를 떨어뜨린다.
 *   zones = 바람 구간 [{ c0, c1, push(SUB/틱, + 오른쪽), period?, on? }] — period 가 있으면 (t % period) < on 동안만 분다.
 *   맵을 고치면 YOKAI_RULES 를 올리고 tests/fixtures/bot.json 을 다시 만든다 (games/yokai CLAUDE.md).
 *
 * ── 입력 기록 (서버로 보내는 것) ──
 * 틱마다 입력 비트 0~63 (IN_*: 1 ← · 2 → · 4 ↑ · 8 ↓ · 16 점프 · 32 공격, 누르고 있는 동안). 같은 값이 이어지는 구간을
 * `${LOG_ABC[비트]}${틱 수 36진법}` 으로 쓰고 ',' 로 잇는다.  예) 'C3,S9' = → 3틱, →+점프 9틱.  빈 문자열 = 0틱.
 * 판이 끝난(깸 · 게임 오버) 뒤의 입력은 넣지 않는다 (서버가 'after end' 로 거절). 상한 LOG_CAP.
 */

/** 같은 입력의 결과가 달라지는 규칙 · 맵 변경이면 올린다 (SQL 의 rules 숫자와 같이) */
export const YOKAI_RULES = 3;

export const TICKS_PER_SEC = 60;
/** 1 px = 256 SUB */
export const SUB = 256;
/** 한 칸 (px) */
export const TILE = 32;
/** 한 칸 (SUB) */
export const TS = TILE * SUB;

/**
 * 기준 화면 (px) = 판이 보는 창. 넓은 화면도 앞으로는 VIEW_W 만큼만 보인다.
 * 896×504 (28 × 15.75칸, 16:9): 캐릭터(그림 키 60)가 화면 높이의 약 12 % — 마계촌(224줄 화면에 아서 ≈ 30 px ≈ 13 %)과 비슷한 크기 (규칙 2).
 * 규칙 1 은 1280×720 (캐릭터 ≈ 7.5 %).
 */
export const VIEW_W = 896;
export const VIEW_H = 504;
/** 보스 방 너비 (px, R 부터 40칸) — 화면보다 넓어서 잠긴 방 안에서도 카메라가 플레이어 · 보스를 따라간다 (camera.ts) */
export const ROOM_W = 1280;

/**
 * 카메라 (camera.ts): 플레이어가 화면 왼쪽에서 left~right px 사이에 있게 따라간다.
 * 세로 (규칙 3, 주인: "2층에 올라가면 1층이 안 보여"): 땅 · 사다리 위에 있을 때만 발이 위에서 top~bottom px 사이에 오도록 ySpeed px/틱 씩
 *   천천히 맞춘다 — 점프로는 움직이지 않는다. 공중에서는 발이 airTop~airBottom 를 넘을 때만 따라간다.
 *   22줄 맵: 1층(18줄) 발 = 화면 376 px, 2층(10줄) 발 = 120 px 로 두 층이 늘 같이 보인다.
 * 보스 방: 플레이어와 보스의 가운데를 화면 가운데로 (방 안으로 자름), lockSpeed px/틱 씩. 플레이어는 늘 lockEdge px 이상 화면 안.
 */
export const CAMERA = { left: 320, right: 400, top: 110, bottom: 360, airTop: 40, airBottom: 452, ySpeed: 6, lockSpeed: 8, lockEdge: 128 } as const;
/** 요괴 · 함정이 깨어나는 범위: 화면 밖으로 이만큼 (px) */
export const SPAWN_MARGIN = 32;
/** 화면 밖으로 이만큼 멀어지면 요괴가 사라진다 (px) */
export const DESPAWN_MARGIN = 320;

/** 물리 (SUB / 틱, SUB / 틱²) */
export const PHYS = {
  /** 달리기 640 = 2.5 px/틱 = 150 px/초. 땅에서는 가속 없이 바로 이 속도 (얼음만 미끄러짐) */
  run: 640,
  /** 공중 방향 조절 = 땅 속도의 이만큼 (%) — 뛰어오른 순간의 속도 ± run × airPct/100 (원작처럼 완전히 고정하면 폰으로 너무 가혹해서) */
  airPct: 30,
  gravity: 96,
  /** 점프 처음 속도 (9 px/틱). jumpDecide 틱까지 버튼을 계속 누르면 높은 점프 ≈ 103 px · 47틱 · 달리며 118 px */
  jumpVy: 2304,
  /** 높이 2단계: 뛰고 나서 이 틱이 될 때까지 계속 누르고 있었나 */
  jumpDecide: 4,
  /** 일찍 뗐으면 이 틱에 오르는 속도를 lowVy 로 줄인다 → 낮은 점프 ≈ 43 px · 29틱 · 달리며 73 px */
  lowVy: 900,
  maxFall: 1792,
  /** 사다리 오르내리기 2 px/틱 */
  climb: 512,
  /** 얼음: 속도가 바뀌는 양 (가속 · 마찰) */
  iceAccel: 20,
  iceFric: 8,
  /** 밀어내는 바닥 < > 0.75 px/틱 */
  conveyor: 192,
  /** 고양이 아래 찍기로 요괴를 밟았을 때 튀어 오르는 속도 (언제나 같은 높이 ≈ 56 px) */
  catBounce: 1664,
} as const;

/** 발판 끝에서 떨어진 뒤에도 점프를 받아 주는 틱 */
export const COYOTE_TICKS = 4;
/** 땅에 닿기 직전에 누른 점프를 기억하는 틱 */
export const JUMP_BUFFER = 4;
/** ↓+점프로 얇은 발판을 내려가는 동안 얇은 발판을 무시하는 틱 */
export const DROP_TICKS = 10;
/** 사다리를 잡는 가로 범위 (몸 가운데와 사다리 가운데 차이, px) */
export const LADDER_GRAB = 12;

/** 판정 상자 (px): 몸 = x ± hw, 발에서 위로 h. 아기 동물로 변하면 작아진다 */
export const BODY = { hw: 10, h: 40 } as const;
export const BABY = { hw: 8, h: 22 } as const;
/** 공격이 나오는 자리 (발에서 위로, px) */
export const HAND_Y = 24;

/** 목숨 */
export const LIVES = { start: 3, max: 5 } as const;
/** 쓰러진 뒤 다시 시작하기까지 (그 자리에서 쓰러짐, 넉백 없음) */
export const DEAD_TICKS = 90;
/** 다시 시작한 뒤 · 방울이 터진 뒤 무적 (깜빡임) */
export const RESPAWN_INV = 90;
export const POP_INV = 60;
/** 도깨비 술사 마법 → 아기 동물 */
export const TRANSFORM_TICKS = 8 * TICKS_PER_SEC;
/** 남은 시간 경고 (틱) */
export const TIME_WARN = 30 * TICKS_PER_SEC;
/** 시계 아이템 */
export const CLOCK_TICKS = 30 * TICKS_PER_SEC;
/** 바닥에 떨어진 아이템이 남아 있는 틱 (마지막 2초 깜빡임) · 솟아오르는 틱 */
export const ITEM_LIFE = 10 * TICKS_PER_SEC;
export const ITEM_BLINK = 2 * TICKS_PER_SEC;
export const CHEST_RISE = 30;
/** 숨은 궤짝: 플레이어가 궤짝 x 에서 이만큼 안으로 들어오면 솟는다 (px) */
export const HIDDEN_TRIGGER = 48;

/** 입력 비트 */
export const IN_LEFT = 1;
export const IN_RIGHT = 2;
export const IN_UP = 4;
export const IN_DOWN = 8;
export const IN_JUMP = 16;
export const IN_ATTACK = 32;

/** 아이템. code = 맵 loot 글자 */
export const ITEMS = {
  s: { id: 'shield', name: '방어 구슬', score: 0 },
  w: { id: 'weapon', name: '무기 구슬', score: 0 },
  c: { id: 'coin', name: '엽전', score: 100 },
  g: { id: 'gold', name: '금괴', score: 500 },
  t: { id: 'treasure', name: '보물', score: 2000 },
  k: { id: 'clock', name: '시계', score: 0 },
  p: { id: 'pouch', name: '복주머니', score: 0 },
  m: { id: 'mage', name: '도깨비 술사', score: 0 },
} as const;
export type ItemCode = keyof typeof ITEMS;
export type ItemId = (typeof ITEMS)[ItemCode]['id'];

/** 점수 (요괴 · 보스 점수는 enemies.ts) */
export const SCORE = {
  /** 깼을 때 남은 1초마다 */
  perSec: 10,
  /** 그 판에서 한 번도 안 죽고 깼을 때 */
  noDeath: 5000,
  /** 방울이 있을 때 방어 구슬 · 3단계에서 무기 구슬 · 목숨 5개에서 복주머니 */
  extraShield: 200,
  extraWeapon: 300,
  extraLife: 1000,
  clock: 100,
  key: 1000,
} as const;

/** 기록 글자 (비트 0~63 → 한 글자) */
export const LOG_ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
/** 기록 상한: 구간 수 · 글자 수 · 틱 수 (40분) */
export const LOG_CAP = { segments: 80000, chars: 600000, ticks: 40 * 60 * TICKS_PER_SEC } as const;
/** 서버 상식 검사: 실제 걸린 시간 ≥ 틱 수 × 이 값 (1/60초의 90%) */
export const SEC_PER_TICK_MIN = 0.015;

/** 정수 사인 표: SIN64[i] = round(sin(i/64 · 2π) · 256) */
export const SIN64: readonly number[] = [
  0, 25, 50, 74, 98, 121, 142, 162, 181, 198, 213, 226, 237, 245, 251, 255, 256, 255, 251, 245, 237, 226, 213, 198, 181, 162, 142, 121, 98, 74, 50, 25,
  0, -25, -50, -74, -98, -121, -142, -162, -181, -198, -213, -226, -237, -245, -251, -255, -256, -255, -251, -245, -237, -226, -213, -198, -181, -162, -142, -121, -98, -74, -50, -25,
];
/** 32방향 단위 벡터 ×256: 0 = 오른쪽, 8 = 아래, 16 = 왼쪽, 24 = 위 (y 아래 +) */
export const DIR_X: readonly number[] = [256, 251, 237, 213, 181, 142, 98, 50, 0, -50, -98, -142, -181, -213, -237, -251, -256, -251, -237, -213, -181, -142, -98, -50, 0, 50, 98, 142, 181, 213, 237, 251];
export const DIR_Y: readonly number[] = [0, 50, 98, 142, 181, 213, 237, 251, 256, 251, 237, 213, 181, 142, 98, 50, 0, -50, -98, -142, -181, -213, -237, -251, -256, -251, -237, -213, -181, -142, -98, -50];

/** (dx, dy) 쪽에 가장 가까운 32방향 번호 (atan2 대신 내적 비교) */
export function dirTo(dx: number, dy: number): number {
  let best = 0;
  let bv = -Infinity;
  for (let i = 0; i < 32; i++) {
    const v = dx * DIR_X[i] + dy * DIR_Y[i];
    if (v > bv) { bv = v; best = i; }
  }
  return best;
}

/** 주기 period 틱, 진폭 amp 의 사인 (정수, amp 와 같은 단위) */
export function sinWave(t: number, period: number, amp: number): number {
  const i = Math.floor((((t % period) + period) % period) * 64 / period);
  return Math.floor((amp * SIN64[i]) / 256);
}

/** 무너지는 바닥 %: 밟으면 shake 틱 흔들리고 gone 틱 동안 없어졌다가 돌아온다 */
export const CRUMBLE = { shake: 30, gone: 180 } as const;
/** 가라앉는 발판: 밟고 있으면 내려가는 · 내려서면 올라오는 속도 (SUB/틱) */
export const SINK = { down: 64, up: 48 } as const;
/** 요괴 · 아이템 · 보스 중력 (SUB/틱²) · 가장 빠른 낙하 */
export const FOE_GRAV = 96;
export const FOE_MAX_FALL = 1792;
/** 공격 그림 (화면용, 틱) */
export const ATTACK_ANIM = 12;
/** 보스: 등장 · 쓰러짐 틱, 맞으면 하얗게 깜빡이는 틱, 체력 이만큼(%) 아래부터 빨라짐 (예고 · 쉬는 틱 ×3/4) */
export const BOSS = { intro: 100, dying: 100, flash: 8, fastPct: 50, leapTicks: 48, sweepLow: 56, hoverBob: 16 } as const;
/** 보스 방 문 판정 (문 가운데 아래 기준 반 폭 · 높이, px) */
export const DOOR = { hw: 24, h: 64 } as const;
