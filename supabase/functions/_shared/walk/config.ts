/**
 * 시아산책 수치 · 형식. 화면(games/walk)과 서버(walk-finish)가 같이 쓴다 (Deno 규칙: 상대 경로 + .ts, npm 없음).
 *
 * ── 판 시뮬레이션 ──
 * 1초 60틱 고정. 모든 상태 값은 정수 (위치 · 속도는 1/256 px = SUB 단위, 시간은 틱). + − × ÷ 와 Math.floor/abs/min/max/sqrt 만 쓰므로
 * 아이폰(JavaScriptCore)과 서버(V8)에서 같은 입력이 비트 단위로 같은 결과를 낸다. 난수는 끝없는 모드의 조각 순서에만 (rng.ts, 씨앗).
 * 좌표: x 오른쪽 +, y 아래 + (화면과 같음). 땅 윗면 y = GROUND_Y. 기준 화면 960×540, 화면은 VIEW_W 만큼만 보여 준다 (넓은 폰도 더 멀리 못 봄).
 *
 * ── 판 데이터 (levels/stages.ts) ──
 * StageDef = { n, region, stage, limit(초), chunks: ChunkSpec[], items: ItemSpec[] }
 *   chunks = 조각 목록. 조각 하나 = [종류, ...정수 인자] (world.ts buildChunk 가 땅 · 장애물로 펼친다). 같은 조각을 끝없는 모드도 쓴다.
 *     ['run', 길이]                                          평지
 *     ['flag']                                               중간 깃발 (앞뒤 평지 포함)
 *     ['pond', 앞평지, 폭]                                   웅덩이 · 연못 (폭이 넓으면 연못)
 *     ['fence', 앞평지, 높이, 두께]                          울타리(낮음) · 돌담(높음)
 *     ['wallpond', 앞평지, 높이, 사이, 폭]                   돌담 바로 뒤 웅덩이 (높게 짧게)
 *     ['stones', 앞평지, 개수, 돌폭, 물폭]                   돌다리 (연속 점프)
 *     ['drum', 앞평지, 연못폭]                               북(트램펄린) + 그 뒤 넓은 연못
 *     ['drumwall', 앞평지, 높이]                             북 + 그냥은 못 넘는 높은 담
 *     ['vine', 앞평지, 연못폭, 줄길이, 흔들폭, 주기, 위상]    덩굴 그네가 걸린 넓은 연못
 *     ['logs', 앞평지, 구간, 주기, 위상, 속도]               언덕에서 굴러오는 통나무 (속도 SUB/틱)
 *     ['movers', 앞평지, 연못폭, 발판폭, 주기, 위상]          연못 위를 좌우로 오가는 발판
 *     ['lift', 앞평지, 연못폭, 발판폭, 오르내림, 주기, 위상]  연못 가운데 오르내리는 발판
 *     ['balls', 앞평지, 구간, 주기, 위상, 속도, 튀는높이, 튀는틱] 통통 튀며 다가오는 공
 *     ['yokai', 앞평지, 구간, 높이, 주기, 위상]              일정 높이로 오가는 꼬마 요괴
 *     ['yokaipond', 앞평지, 폭, 높이, 주기, 위상]            연못 위를 나는 요괴 (낮게 멀리)
 *     ['stairs', 앞평지, 오르는칸수 n, 칸높이, 칸폭, 물폭]      연못 위 통나무 계단: 칸마다 높아지는 발판 n 개 → 한 칸씩 내려오는 n−1 개 (규칙 4)
 *     ['vine2', 앞평지, 연못폭, 줄길이, 흔들폭, 주기, 위상, 덩굴사이, 위상차, 첫덩굴높임]  덩굴 둘이 걸린 넓은 연못: 첫 덩굴(조금 높게)을 놓고 날아가며 둘째를 잡는다 (규칙 4)
 *     ['moveryokai', 앞평지, 연못폭, 발판폭, 주기, 위상, 요괴높이, 요괴주기, 요괴위상]  움직이는 발판 + 위를 나는 요괴
 *   items = [종류, x, y] (px, 가운데 점). 종류 'pouch' 복주머니 · 'gold' 금 복주머니 · 'hourglass' 모래시계 · 'bell' 방울.
 *   이미 내보낸 판은 고치지 않는다 (tests/levels.test.ts 지문). 판을 바꾸면 WALK_RULES 를 올린다.
 *
 * ── 입력 기록 (서버로 보내는 것) ──
 * 틱마다 입력 비트 (1 = ←, 2 = →, 4 = 점프 누르고 있음). 같은 값이 이어지는 구간을 `${비트 한 글자}${틱 수 36진법}` 으로 쓰고 ',' 로 잇는다.
 *   예) '2a,6c,2u' = → 10틱, →+점프 12틱, → 30틱.   빈 문자열 = 0틱 (시작하자마자 포기).
 * 판이 끝난(깸 · 시간 끝 · 끝없는 모드에서 걸림) 뒤의 입력은 넣지 않는다 (서버가 'after end' 로 거절).
 * 상한: LOG_CAP (구간 수 · 글자 수 · 틱 수).
 */

/** 같은 입력의 결과가 달라지는 규칙 · 판 변경이면 올린다 (SQL _walk_const 의 rules 와 같이 — tests/sql.test.ts).
 *  규칙 4 (168): 새 조각 'stairs' 통나무 계단 · 'vine2' 덩굴 두 번, 36판 다시 만듦, 끝없는 모드 조각 후보에도
 *  규칙 5 (170): 덩굴을 놓을 때 반동 — 위로 vineBoost 512 → 1792, 가로 속도 vineFling 1.5배. 36판 · 봇 기록 다시 만듦 */
export const WALK_RULES = 5;

export const TICKS_PER_SEC = 60;
/** 1 px = 256 SUB */
export const SUB = 256;

/** 기준 화면 (px) */
export const VIEW_W = 960;
export const VIEW_H = 540;
/** 플레이어가 화면 왼쪽에서 이만큼에 오도록 카메라를 둔다 (화면 그리기용 권장값) */
export const CAMERA_LEAD = 320;
/** 땅 윗면 y (px) */
export const GROUND_Y = 456;
/** 타일 · 1m (px). 끝없는 모드 거리 = px / M_PX */
export const TILE = 48;
export const M_PX = 48;

/** 물리 (SUB / 틱, SUB / 틱²) */
export const PHYS = {
  /** 걷는 속도 768 = 3 px/틱 = 180 px/초 (규칙 3: 달리기 6 px/틱 → 걷기). 가속 · 감속 없음: ← → 를 누르는 첫 틱부터 이 속도, 떼면 (땅에서) 바로 멈춘다 */
  walkSpeed: 768,
  /** 점프 버튼을 누른 채 오르는 동안의 중력 (북으로 튀어 오를 때도) */
  gravity: 128,
  /** 버튼을 뗐거나 내려올 때의 중력 (오를 때의 2배 — 꼭대기에서 떠 있지 않고 툭 떨어진다) */
  fallGravity: 256,
  /** 점프 처음 속도 (8.5 px/틱). 끝까지 누르면 약 68 px 높이 (몸 1.7배) · 29틱(0.48초) · 걷는 속도로 약 87 px 거리 — 시아레이스 허들 점프 느낌 */
  jumpVy: 2176,
  /** 점프 버튼을 일찍 떼면 올라가는 속도를 이만큼으로 줄인다 (1틱 = 약 21 px, 3틱 = 약 35 px, 5틱 = 약 48 px) */
  jumpCut: 1408,
  maxFall: 4096,
  /** 북(트램펄린) 튀는 속도 (13.5 px/틱 → 약 175 px 높이, 걷는 속도로 약 138 px · 46틱) */
  drumVy: 3456,
  /** 덩굴을 놓을 때 위로 더하는 속도 (규칙 5: 512 → 1792 = 7 px/틱, 놓은 자리보다 15~28 px 솟아 15~20틱 난다 — 놓자마자 바닥으로 툭 떨어지지 않게) */
  vineBoost: 1792,
  /** 덩굴을 놓을 때 덩굴 끝의 가로 속도에 곱하는 반동 (규칙 5: 분자 / 분모 = 1.5배, 가장 빠를 때 6 px/틱 → 약 100 px 날아간다) */
  vineFling: [3, 2],
} as const;

/** 발판 끝에서 떨어진 뒤에도 점프를 받아 주는 틱 (0.1초) */
export const COYOTE_TICKS = 6;
/** 땅에 닿기 직전에 누른 점프를 기억하는 틱 */
export const JUMP_BUFFER = 5;

/** 판정 상자 (그림보다 작게, px). 몸: x ± BODY_HW, 발에서 위로 BODY_H. 발: x ± FOOT_HW */
export const BODY_HW = 12;
export const BODY_H = 40;
export const FOOT_HW = 12;
/** 물에 빠졌다고 보는 깊이 (발이 땅보다 이만큼 아래) */
export const SINK_DEPTH = 24;

/** 울타리에 걸림: 뒤로 반 칸 밀리고 1.5초 멈칫 */
export const STUMBLE_PUSH = TILE / 2;
export const STUMBLE_TICKS = 90;
/** 빠지거나 맞은 뒤 깃발로 돌아가기까지 (연출) */
export const DEAD_TICKS = 50;
/** 깃발에서 다시 달릴 때 · 방울이 막아 준 뒤 무적 틱 */
export const RESPAWN_SAFE = 60;
export const BELL_SAFE = 90;

/** 장애물 · 아이템 크기 (px) */
export const SIZES = {
  /** 두께: 걷는 속도로 4틱 (규칙 3: 24 → 12, 달릴 때 6 px/틱 × 4틱과 같은 시간) */
  fenceW: 12,
  /** 낮은 울타리 = 짧은 점프 (4틱 이상 누름) · 돌담 = 높은 점프 (8틱 이상, 두꺼운 돌담 20px 은 약 12틱).
   *  규칙 3: 돌담 48 → 44 (걸으면 몸이 울타리 위를 지나는 틱이 길어, 48 이면 끝까지 눌러도 2~3틱 틈뿐) */
  fenceLow: 24,
  fenceHigh: 44,
  /** 북 위에서 튀어 오른 뒤에야 넘는 담 */
  fenceTall: 104,
  /** 규칙 3: 64 → 40 (걸어서 밟아도 북 뒤 연못을 건너게) */
  drumW: 40,
  drumH: 20,
  ballR: 16,
  logR: 18,
  yokaiR: 18,
  /** 위험물 판정은 그림 반지름에서 이만큼 작게 */
  hazardShrink: 4,
  itemR: 18,
  platH: 16,
  /** 덩굴 끝을 잡는 범위 (손 = 몸 꼭대기 가운데) */
  grabX: 26,
  grabY: 30,
} as const;

/** 점수 (PRD) */
export const SCORE = {
  obstacle: 50,
  /** 북 · 덩굴 성공 */
  special: 100,
  pouch: 100,
  gold: 500,
  perSec: 20,
  noMiss: 1000,
  /** 콤보: 착지 후 이 틱 안에 뛰어서 다음 장애물을 넘으면 콤보 +1 (×1.1씩, 최대 ×2 = 콤보 10) */
  comboTicks: 60,
  comboMax: 10,
} as const;

/** 모래시계 */
export const HOURGLASS_TICKS = 10 * TICKS_PER_SEC;
/** 남은 시간 경고 */
export const WARN_TICKS = 10 * TICKS_PER_SEC;

/** 지역 (1~12) */
export const REGIONS = 12;
export const STAGES_PER_REGION = 3;
export const STAGE_COUNT = REGIONS * STAGES_PER_REGION;
/** 지역 띠 = 그 지역을 깨면 열리는 캐릭터 (1지역 쥐는 처음부터 · 칭호 '첫걸음') */
export const ZODIAC = ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake', 'horse', 'sheep', 'monkey', 'rooster', 'dog', 'pig'] as const;
/** 지역 제한시간 (초) */
/** 실수 없이 달린 봇 시간 = 제한시간 − 여유(TIER.marginSec): 1~4지역 37~40초, 5~8지역 40~43초, 9~12지역 42~45초 */
export const REGION_LIMIT = [62, 63, 64, 65, 58, 59, 60, 61, 54, 55, 56, 57] as const;
/** 난이도 묶음 1 = 1~4지역, 2 = 5~8, 3 = 9~12 */
export const tierOf = (region: number): 1 | 2 | 3 => (region <= 4 ? 1 : region <= 8 ? 2 : 3);
/** 묶음별 (PRD 난이도 표) */
export const TIER = {
  /** minGapTicks = PRD '착지 후 다음 점프까지 최소 간격' (앞 장애물 착지 → 다음 장애물 점프 떼기, 걷는 속도로. 규칙 3부터 판 생성기 games/walk/scripts/gaps.ts 가 이대로 앞평지를 정한다) */
  /** 1~4지역 0.6초 (규칙 3: 0.8 → 0.6, 초반을 촘촘하게) */
  1: { pondRatio: 0.8, minGapTicks: 36, marginSec: 25 },
  2: { pondRatio: 0.88, minGapTicks: 30, marginSec: 18 },
  3: { pondRatio: 0.92, minGapTicks: 21, marginSec: 12 },
} as const;

/** 끝없는 모드: 처음 시간과 조각마다 더해 주는 시간 (조각 길이 ÷ 기준 속도 × 비율, 갈수록 줄어 빨라진다) */
export const ENDLESS = {
  startSec: 30,
  /** 기준 속도 px/틱 (걷는 속도의 3/4, 규칙 3: 4.5 → 2.25) */
  parSpeed: 2.25,
  /** 조각 시간 비율 (%): 처음 → 마지막 */
  parFrom: 130,
  parTo: 100,
  parSteps: 60,
  /** 남은 시간은 이만큼까지만 쌓인다 (초) — 앞에서 아낀 시간으로 끝까지 버티지 못하게 */
  maxSec: 45,
  /** 출발 평지 (규칙 3: 480 → 240, 걷는 속도로 약 1.3초) */
  lead: 240,
} as const;

/** 목숨 (SQL _walk_const 와 같다 — tests/sql.test.ts) */
export const LIVES = { max: 5, regenSec: 1200 } as const;

/** 기록 상한: 구간 수 · 글자 수 · 틱 수 (끝없는 모드는 60분) */
export const LOG_CAP = { segments: 40000, chars: 300000, stageTicks: 3 * 60 * TICKS_PER_SEC, endlessTicks: 60 * 60 * TICKS_PER_SEC } as const;

/** 서버 상식 검사: 실제 걸린 시간 ≥ 틱 수 × secPerTick (1/60초의 90%) */
export const SEC_PER_TICK_MIN = 0.015;
/** 점수 상한 (서버 상식 검사) */
export const MAX_STAGE_SCORE = 50000;

/** 입력 비트 */
export const IN_LEFT = 1;
export const IN_RIGHT = 2;
export const IN_JUMP = 4;
