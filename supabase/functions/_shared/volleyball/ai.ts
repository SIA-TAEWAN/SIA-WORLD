/**
 * 시아배구 AI (PRD 6장, 보통 난이도 한 가지). 순수 모듈: 난수는 시드로 만든 것만 쓴다 (서버 replayAi 가 같은 수를 다시 둔다).
 *
 * - 공이 자기 코트로 오면 떨어질 곳을 내다보고 그쪽으로 가서, 공이 알맞은 높이에 오면 점프한다.
 * - 공의 방향이 바뀐 것(누가 침·벽에 튐)은 0.15~0.25초 뒤에야 알아챈다. 가끔(lapseRate) 멍하니 0.08~0.2초 더 늦다.
 * - 내다본 자리에는 ±error 오차가 붙고, 공이 다가올수록 다시 보며 오차를 줄여 간다 (끝까지 0은 아니다: refineKeep).
 * - 가끔(whiffRate) 점프 때를 놓친다: 너무 일찍 · 너무 늦게 뛴다 (헛스윙 · 늦은 점프).
 * - 칠 자리(공 뒤로 물러설 거리)를 고를 때 상대가 서 있는 곳에서 먼 곳(빈 곳)으로 떨어지는 쪽을 고르고,
 *   바로 앞에 고른 것과 같은 자리는 덜 고른다 (같은 공만 되풀이하지 않게).
 * - 점수: 앞서면 안전하게(여유 더 · 욕심 덜), 뒤지면 욕심을 더 낸다. 상대가 매치 포인트면 더.
 * - 성격 (씨앗으로 정한다, personaOf): 신중형 · 공격형 · 변칙형 — 욕심 · 점프 · 빈 곳 노리기 · 다양함의 정도가 다르다.
 * 사람과 똑같이 { left, right, jump } 조작만 낸다. 여기서 고르는 수가 바뀌면 verify.ts VOLLEY_RULES 를 올린다.
 */
import {
  AI_ERROR, AI_REACT_MAX, AI_REACT_MIN, BALL_GRAVITY, BALL_R, BALL_VY_SCALE, GROUND_Y, HIT_MIN_SPEED, NET_W, NET_X, PLAYER_MAX_X, PLAYER_MIN_X, PLAYER_R, RESTITUTION, START_X, TICK_RATE,
  WIN_SCORE,
} from './constants.ts';
import { makeRng, type Rng } from './rng.ts';
import { len, maxBallSpeed, speedMult, stepBallOnly, type BallState, type Input, type Side, type SimState } from './sim.ts';

export interface AiOptions {
  /** 반응 지연 (초) */
  reactMin: number;
  reactMax: number;
  /** 예측 오차 (±px) */
  error: number;
  /** 점프해서 칠 확률 (0~1) */
  jumpRate: number;
  /**
   * 공 뒤쪽(자기 벽 쪽)으로 가장 많이 물러서는 거리. 물러설수록 공이 낮고 빠르게 넘어간다.
   * AI는 이 값부터 줄여 가며 '네트를 넘길 수 있는 자리' 가운데 고른다.
   */
  behind: number;
  /** 자리를 고를 때 두는 여유 (px). 이만큼 더 물러서도 네트를 넘겨야 그 자리를 고른다. 작을수록 아슬아슬하게 친다 */
  safety: number;
  /** 욕심내서 칠 확률 (0~1): 계산 없이 가장 많이 물러서서 낮고 빠르게 친다. 잘 맞으면 받기 어렵고, 네트에 걸리기도 한다 */
  riskRate: number;
  /** 점프: 공이 내 중심보다 이 높이 범위만큼 위에 내려왔을 때 뛴다 */
  jumpDyMin: number;
  jumpDyMax: number;
  /** 가끔 멍하니 늦게 알아챌 확률과 더 늦는 시간 (초) */
  lapseRate: number;
  lapseMin: number;
  lapseMax: number;
  /** 점프 때를 놓칠 확률 (너무 일찍 · 늦게 뛴다) */
  whiffRate: number;
  /** 다시 볼 때 처음 오차가 남는 가장 작은 몫 (공이 떨어지기 직전) */
  refineKeep: number;
  /** 빈 곳 노리기 세기 (0 = 상대 자리를 안 본다) */
  openWeight: number;
  /**
   * 첫 점 봐주기 (규칙 3): 상대가 아직 0점인데 내가 앞서 있으면(1:0 · 2:0) 느슨하게 한다 —
   * 반응이 mercyReact 초 더 늦고 · 예측 오차가 mercyError 배 · 욕심내기는 하지 않고 높게(여유 +MERCY_SAFETY) 상대 쪽으로 넘긴다.
   * 처음 하는 사람도 한 점은 내 보게 (서툰 사람 봇 npm run novice: 0점으로 끝나는 판이 절반이었다). 상대가 한 점이라도 내면 평소대로라
   * 이기고 지는 것은 거의 그대로다 (novice 승률 10.3% → 10.0%, decent 81.7% → 83.0%). mercyError 0 이면 끈다
   */
  mercyReact: number;
  mercyError: number;
  /**
   * 비스듬히 내려오는 공을 앞질러 서는 몫 (0~1, 규칙 판본 4). 1 이면 leadOf 만큼 다 옮겨 서서 공을 거의 다 받아 내고
   * 경기가 너무 길어졌다 (decent 봇과 한 경기 153초). 사람처럼 절반쯤만 헤아린다
   */
  leadKeep: number;
}
export const AI_NORMAL: AiOptions = {
  reactMin: AI_REACT_MIN, reactMax: AI_REACT_MAX, error: AI_ERROR, jumpRate: 0.5, behind: 44, safety: 8, riskRate: 0.5, jumpDyMin: 78, jumpDyMax: 110,
  lapseRate: 0.14, lapseMin: 0.08, lapseMax: 0.2, whiffRate: 0.12, refineKeep: 0.55, openWeight: 1, mercyReact: 0.3, mercyError: 4,
  leadKeep: 0.5,
};

/** 성격: 신중형 · 공격형 · 변칙형 */
export type Persona = 'careful' | 'bold' | 'tricky';
export const PERSONAS: readonly Persona[] = ['careful', 'bold', 'tricky'];
export const PERSONA_NAME: Record<Persona, string> = { careful: '신중형', bold: '공격형', tricky: '변칙형' };
interface Trait {
  /** 욕심 배율 */
  risk: number;
  /** 점프 배율 */
  jump: number;
  /** 여유(px)에 더함 */
  safety: number;
  /** 빈 곳 노리기 배율 */
  open: number;
  /** 같은 자리를 다시 고를 때 깎는 점수 (px) — 클수록 다양하게 */
  variety: number;
  /** 칠 자리 고를 때 섞는 무작위 (px) */
  noise: number;
}
const TRAIT: Record<Persona, Trait> = {
  careful: { risk: 0.55, jump: 0.85, safety: 4, open: 0.8, variety: 20, noise: 10 },
  bold: { risk: 1.45, jump: 1.25, safety: -2, open: 0.9, variety: 20, noise: 14 },
  tricky: { risk: 1, jump: 1, safety: 0, open: 1.3, variety: 60, noise: 40 },
};

/** 씨앗으로 정하는 성격 (AI 난수를 쓰지 않는다) */
export function personaOf(seed: number): Persona {
  let h = (seed ^ 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return PERSONAS[h % PERSONAS.length];
}

export interface Ai {
  side: Side;
  opts: AiOptions;
  rng: Rng;
  persona: Persona;
  /** 바로 앞 틱의 공 (방향이 바뀌었는지 알아보려고) */
  last: BallState | null;
  lastTick: number;
  /** 방향이 바뀐 것을 알아챌 틱 (-1: 기다리는 것 없음) */
  noticeAt: number;
  /** 지금 믿고 있는 '공이 떨어질 곳' (오차 포함) */
  landX: number;
  /** 이번 공의 처음 예측 오차 (px) · 그때 남은 틱 · 다음에 다시 볼 틱 */
  err: number;
  errTicks: number;
  refineAt: number;
  /** 공 뒤쪽으로 물러설 거리 (이번 공) */
  aim: number;
  /** 앞서 고른 물러설 거리 (같은 공 되풀이 줄이기) */
  lastAim: number;
  /**
   * 공이 머리 높이(landX)에서 이번 자리(aim)로 실제 닿는 높이까지 더 내려오는 동안 가로로 가는 거리 (px, 규칙 판본 4).
   * 경기장이 납작해서 공이 비스듬히 내려오므로, 머리 높이 자리만 보고 서면 공이 앞으로 빠져나간다
   */
  lead: number;
  /** 이번 공을 점프해서 칠 것인가 */
  willJump: boolean;
  /** 이번 공의 점프 때 어긋남 (px, 점프 높이 범위를 이만큼 옮긴다 — 0 이면 제때) */
  jumpShift: number;
  /** 땅에 서 있은 틱 수 (내려오자마자 또 뛰지 않는다) */
  grounded: number;
}

/** 공이 서 있는 캐릭터 머리에 닿는 높이 (공 중심) */
const CONTACT_Y = GROUND_Y - PLAYER_R - BALL_R;
const REACH = PLAYER_R + BALL_R;
/** 목표 자리에 이만큼 가까우면 멈춘다 */
const DEAD_ZONE = 4;
/** 점프: 공이 가로로 이 거리 안에 있을 때 */
const JUMP_DX = 56;
/** 내다보는 시간 한도 (틱) */
const LOOK_AHEAD = 240;
/** 친 공이 상대 코트에 내려올 때까지 내다보는 한도 (틱). 판본 4 에서 공이 느려져 120 → 160 */
const HIT_LOOK = 160;
/** 물러설 거리를 고르는 간격·가장 작은 값 */
const AIM_STEP = 8;
const AIM_MIN = 12;
/** 떨어질 곳을 다시 보는 간격 (틱) */
const REFINE_EVERY = 8;
/**
 * 내려와서 이만큼(틱) 땅에 서 있어야 다시 뛴다. 사람도 착지 뒤 잠깐은 못 뛰고,
 * 서버의 움직임 검사(verify.ts checkMoves: 패킷으로 본 공중 시간)가 이어 뛰기를 한 번의 긴 체공으로 보지 않게.
 */
const LAND_TICKS = 4;
/** 첫 점 봐주기 때 더 두는 여유 (px): 높고 느린 공 */
const MERCY_SAFETY = 10;

export function makeAi(side: Side, seed: number, opts: AiOptions = AI_NORMAL): Ai {
  return {
    side, opts, rng: makeRng(seed), persona: personaOf(seed), last: null, lastTick: -1, noticeAt: -1, landX: NET_X,
    err: 0, errTicks: 1, refineAt: -1, aim: AIM_MIN, lastAim: -1, lead: 0, willJump: false, jumpShift: 0, grounded: 0,
  };
}

/** 공이 머리 높이까지 내려왔을 때의 공과 거기까지 걸리는 틱 (벽·천장·네트에 튀는 것까지, 캐릭터는 없다고 본다) */
function arrival(ball: Readonly<BallState>, stage: number): { b: BallState; ticks: number } {
  const b = { ...ball };
  let i = 0;
  for (; i < LOOK_AHEAD; i++) {
    if (b.y >= CONTACT_Y && b.vy >= 0) break;
    if (stepBallOnly(b, stage)) break;
  }
  return { b, ticks: i };
}

/**
 * 머리 높이에 온 공(arr)이 공 뒤로 aim 만큼 물러선 캐릭터에 닿는 높이(서 있다고 보고)까지 더 내려오는 동안 가로로 가는 거리.
 * 판본 4 (경기장 높이 절반)에서 공이 납작하게 날아 머리 높이와 닿는 높이 사이를 가로로 꽤 간다.
 */
export function leadOf(arr: Readonly<BallState>, stage: number, aim: number): number {
  const hitY = GROUND_Y - Math.sqrt(Math.max(0, REACH * REACH - aim * aim));
  const b = { ...arr };
  for (let i = 0; i < 40 && b.y < hitY; i++) if (stepBallOnly(b, stage)) break;
  return b.x - arr.x;
}

/**
 * 공이 머리 높이까지 내려왔을 때의 공 (벽·천장·네트에 튀는 것까지 계산, 캐릭터는 없다고 본다).
 * 이미 그보다 낮으면 지금 공.
 */
export function predictArrival(ball: Readonly<BallState>, stage: number): BallState {
  return arrival(ball, stage).b;
}
/** 공이 떨어질 곳의 x */
export const predictLanding = (ball: Readonly<BallState>, stage: number) => predictArrival(ball, stage).x;

/**
 * 떨어지는 공(arr)을 공보다 d만큼 뒤에 서서 받으면 네트를 넘어가는가 (서서 받는다고 보고 계산).
 * 넘어가면 상대 코트에서 머리 높이까지 내려온 곳의 x, 못 넘기면 null.
 */
export function hitLanding(arr: Readonly<BallState>, side: Side, stage: number, d: number): number | null {
  const dir = side === 0 ? 1 : -1;
  const px = Math.min(PLAYER_MAX_X[side], Math.max(PLAYER_MIN_X[side], arr.x - dir * d));
  const sin = Math.max(-0.95, Math.min(0.95, (arr.x - px) / REACH));
  const cos = Math.sqrt(1 - sin * sin);
  // 캐릭터 중심 → 공 방향으로 튄다 (sim.ts 의 collidePlayer 와 같은 식: 세로는 펴서 계산하고 다시 납작하게)
  const vn = arr.vx * sin - (arr.vy / BALL_VY_SCALE) * cos;
  const out = Math.min(maxBallSpeed(stage), Math.max(HIT_MIN_SPEED * speedMult(stage), -vn * RESTITUTION));
  const b: BallState = { x: px + sin * REACH, y: GROUND_Y - cos * REACH, vx: sin * out, vy: -cos * out * BALL_VY_SCALE };
  if (b.vx * dir <= 0) return null;
  let over = false;
  for (let i = 0; i < HIT_LOOK; i++) {
    if (stepBallOnly(b, stage)) return over ? b.x : null;
    if (!over) {
      if (b.vx * dir <= 0) return null; // 네트에 맞고 돌아옴
      if ((b.x - NET_X) * dir > BALL_R + NET_W / 2) over = true;
    } else if (b.y >= CONTACT_Y && b.vy >= 0) return b.x;
  }
  return over ? b.x : null;
}

/**
 * 칠 자리(공 뒤로 물러설 거리)를 고른다: 네트를 여유 있게 넘기는 자리들 가운데
 * 상대(oppX)에게서 멀리 떨어지고(빈 곳) · 낮고 빠른(많이 물러선) 쪽, 바로 앞과 같은 자리는 덜.
 */
function chooseAim(ai: Ai, arr: Readonly<BallState>, stage: number, safety: number, oppX: number, open = 1): number {
  const { side, opts, rng } = ai;
  const tr = TRAIT[ai.persona];
  let best = -1;
  let bestScore = -Infinity;
  for (let d = opts.behind; d >= AIM_MIN; d -= AIM_STEP) {
    const land = hitLanding(arr, side, stage, d);
    if (land === null || hitLanding(arr, side, stage, d + safety) === null) continue;
    let score = d * 1.5 + Math.abs(land - oppX) * opts.openWeight * tr.open * open + (rng() * 2 - 1) * tr.noise;
    if (d === ai.lastAim) score -= tr.variety;
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  // 한 번에 못 넘기면 네트 쪽으로 띄워 놓고 다시 친다
  return best >= 0 ? best : Math.min(opts.behind, 20);
}

/** 점수 상황에 따른 욕심 배율 · 여유: 앞서면 안전하게, 뒤지면 · 상대 매치 포인트면 과감하게 */
function mood(s: SimState, side: Side): { risk: number; safety: number } {
  const lead = s.score[side] - s.score[side === 0 ? 1 : 0];
  if (lead > 0) return { risk: 0.7, safety: 3 };
  if (lead < 0) return { risk: s.score[side === 0 ? 1 : 0] >= WIN_SCORE - 1 ? 1.5 : 1.3, safety: 0 };
  return { risk: 1, safety: 0 };
}

/** 이번 틱의 AI 조작. 매 틱 한 번씩 부른다 (step 전에) */
export function aiInput(ai: Ai, s: SimState): Input {
  const { side, opts, rng } = ai;
  const tr = TRAIT[ai.persona];
  const me = s.players[side];
  const b = s.ball;

  // 공의 방향이 바뀌었는가: 중력만 받았다면 vx는 그대로, vy는 중력만큼만 늘어난다
  const jumped = s.tick !== ai.lastTick + 1;
  let turned = ai.last === null || jumped;
  if (!turned && ai.last) {
    // 중력만 받았을 때의 속도
    const ex = ai.last.vx;
    const ey = ai.last.vy + BALL_GRAVITY;
    const same = Math.abs(b.vx - ex) <= 0.01 && Math.abs(b.vy - ey) <= 0.01;
    // 속도 상한에 걸려 크기만 줄고 방향은 그대로인 경우(빠르게 떨어지는 공)는 방향이 바뀐 것이 아니다
    const capped = !same && Math.abs(b.vx * ey - b.vy * ex) <= 0.02 * len(ex, ey) && b.vx * ex + b.vy * ey > 0 && len(b.vx, b.vy) <= len(ex, ey) + 1e-6;
    turned = (!same && !capped) || Math.abs(b.x - ai.last.x - b.vx) > 0.5;
  }
  ai.last = { ...b };
  ai.lastTick = s.tick;
  // 첫 점 봐주기 (AiOptions.mercyReact): 상대 0점 · 내가 앞섬
  const mercy = opts.mercyError > 0 && s.score[side === 0 ? 1 : 0] === 0 && s.score[side] >= 1;
  if (turned) {
    // 조금 뒤에야 알아챈다 (이미 기다리는 중이면 그 시각을 그대로 둔다). 가끔은 멍하니 더 늦다
    let delay = opts.reactMin + rng() * (opts.reactMax - opts.reactMin);
    if (rng() < opts.lapseRate) delay += opts.lapseMin + rng() * (opts.lapseMax - opts.lapseMin);
    if (mercy) delay += opts.mercyReact;
    if (ai.noticeAt < 0) ai.noticeAt = s.tick + Math.round(delay * TICK_RATE);
  }
  if (ai.noticeAt >= 0 && s.tick >= ai.noticeAt) {
    ai.noticeAt = -1;
    const { b: arr, ticks } = arrival(b, s.stage);
    ai.err = (rng() * 2 - 1) * opts.error * (mercy ? opts.mercyError : 1);
    ai.errTicks = Math.max(1, ticks);
    ai.refineAt = s.tick + REFINE_EVERY;
    ai.landX = arr.x + ai.err;
    ai.willJump = rng() < opts.jumpRate * tr.jump;
    // 점프 때를 놓친다: 높이 범위를 위(너무 일찍)나 아래(너무 늦게)로 옮긴다
    ai.jumpShift = rng() < opts.whiffRate ? (rng() < 0.5 ? -1 : 1) * (16 + rng() * 11) : 0;
    if (side === 0 ? arr.x < NET_X : arr.x > NET_X) {
      const md = mood(s, side);
      const risk = mercy ? 0 : Math.min(0.9, opts.riskRate * tr.risk * md.risk);
      const safety = Math.max(2, opts.safety + tr.safety + md.safety) + (mercy ? MERCY_SAFETY : 0);
      ai.aim = rng() < risk ? opts.behind : chooseAim(ai, arr, s.stage, safety, s.players[side === 0 ? 1 : 0].x, mercy ? -1 : 1);
      ai.lastAim = ai.aim;
    }
    ai.lead = leadOf(arr, s.stage, ai.aim) * opts.leadKeep;
  } else if (ai.noticeAt < 0 && ai.refineAt >= 0 && s.tick >= ai.refineAt) {
    // 공이 다가올수록 다시 본다: 처음 오차가 남은 시간에 비례해 줄어든다 (끝까지 refineKeep 은 남는다)
    const { b: arr, ticks } = arrival(b, s.stage);
    const k = opts.refineKeep + (1 - opts.refineKeep) * Math.min(1, ticks / ai.errTicks);
    ai.landX = arr.x + ai.err * k;
    ai.lead = leadOf(arr, s.stage, ai.aim) * opts.leadKeep;
    ai.refineAt = ticks > 0 ? s.tick + REFINE_EVERY : -1;
  }

  ai.grounded = me.ground ? ai.grounded + 1 : 0;
  const input: Input = { left: false, right: false, jump: false };
  if (s.phase !== 'play') return input;

  const mine = side === 0 ? ai.landX < NET_X : ai.landX > NET_X;
  // 내 코트로 오면 공 뒤쪽에 서고, 아니면 가운데로 돌아간다
  const target = mine ? ai.landX + ai.lead + (side === 0 ? -ai.aim : ai.aim) : START_X[side];
  const dx = target - me.x;
  if (dx < -DEAD_ZONE) input.left = true;
  else if (dx > DEAD_ZONE) input.right = true;

  // 점프: 방금 방향이 바뀐 공(아직 못 알아챈 공)에는 뛰지 않는다
  if (mine && ai.willJump && ai.noticeAt < 0 && me.ground && ai.grounded >= LAND_TICKS && b.vy > 0) {
    const up = me.y - b.y;
    if (Math.abs(b.x - me.x) < JUMP_DX && up > opts.jumpDyMin + ai.jumpShift && up < opts.jumpDyMax + ai.jumpShift) input.jump = true;
  }
  return input;
}
