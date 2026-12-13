/**
 * 시아배구 온라인: 상대(오른쪽) 캐릭터 소식(pos 패킷)과 그것을 방장 계산에 넣는 방법.
 * 방장 기기(games/volleyball/src/match/online.ts)와 서버의 다시 돌려 보기(verify.ts)가 같이 쓴다.
 *
 * - 패킷의 위치·속도는 1/64 px 단위로 맞춘 값만 쓴다 (qv). 보내는 기기가 맞춰 보내고, 받는 방장도 한 번 더 맞춘다.
 *   그래서 방장이 계산에 쓴 값 = 정수로 적어 서버에 올린 값 = 서버가 되살린 값 (소수 끝자리까지 같다).
 * - 조작은 3비트 (왼쪽 1 · 오른쪽 2 · 점프 4).
 */
import { GROUND_Y, JUMP_SPEED, MOVE_SPEED, PLAYER_MAX_X, PLAYER_MIN_X } from './constants.ts';
import { stepPlayerOnly, type Input, type PlayerState, type Side } from './sim.ts';

/** 받은 위치를 이어 움직여 보는 한도 (틱). 이보다 오래된 소식은 마지막 자리에 멈춰 있다고 본다 */
export const EXTRAPOLATE_MAX = 15;

/** 자기 캐릭터 소식 (pos 메시지) */
export interface PlayerPacket {
  /** 보낸 쪽이 이만큼 계산한 뒤의 상태 */
  tick: number;
  p: PlayerState;
  in: Input;
}

/** 위치·속도를 맞추는 단위 (1/64 px: 2의 거듭제곱이라 나눗셈 결과가 정확하다) */
export const Q = 64;
export const qv = (v: number) => Math.round(v * Q) / Q;

/** 조작 → 3비트 */
export const inBits = (i: Readonly<Input> | null | undefined) => (i?.left ? 1 : 0) | (i?.right ? 2 : 0) | (i?.jump ? 4 : 0);
/** 3비트 → 조작 */
export const bitsIn = (b: number): Input => ({ left: (b & 1) !== 0, right: (b & 2) !== 0, jump: (b & 4) !== 0 });

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** 받은 캐릭터 값을 믿을 수 있는 범위로 (코트 밖·이상한 값 막기) */
export function cleanPlayer(p: Readonly<PlayerState>, side: Side): PlayerState {
  // 높이: 점프 한 번은 약 60 (규칙 판본 4, 그 전에는 약 130 이라 200 까지 받았다)
  const y = Math.min(GROUND_Y, Math.max(GROUND_Y - 100, num(p?.y, GROUND_Y)));
  return {
    x: Math.min(PLAYER_MAX_X[side], Math.max(PLAYER_MIN_X[side], num(p?.x, PLAYER_MIN_X[side]))),
    y,
    vx: Math.max(-MOVE_SPEED, Math.min(MOVE_SPEED, num(p?.vx))),
    vy: y >= GROUND_Y ? 0 : Math.max(-JUMP_SPEED, Math.min(30, num(p?.vy))),
    ground: y >= GROUND_Y,
  };
}

/** 받은 캐릭터 소식을 지금 틱까지 이어 움직인다: 같은 조작을 계속 누르고 있다고 보고 계산한다 */
export function extrapolatePlayer(pkt: Readonly<PlayerPacket>, side: Side, toTick: number): PlayerState {
  const p = cleanPlayer(pkt.p, side);
  const input: Input = { left: !!pkt.in?.left, right: !!pkt.in?.right, jump: !!pkt.in?.jump };
  const n = Math.max(0, Math.min(EXTRAPOLATE_MAX, toTick - pkt.tick));
  for (let i = 0; i < n; i++) stepPlayerOnly(p, side, input);
  // 너무 오래된 소식이면 그 자리에 멈춘다 (계속 걸어가지 않게)
  if (toTick - pkt.tick > EXTRAPOLATE_MAX) p.vx = 0;
  return p;
}

/** 패킷을 1/64 단위로 맞춘다 (모양은 validPacket 으로 먼저 본 것) */
export function normPacket(k: Readonly<PlayerPacket>): PlayerPacket {
  const y = qv(k.p.y);
  return {
    tick: Math.floor(k.tick),
    p: { x: qv(k.p.x), y, vx: qv(k.p.vx), vy: qv(k.p.vy), ground: y >= GROUND_Y },
    in: bitsIn(inBits(k.in)),
  };
}

/** 패킷 한 줄: [일련번호, 틱, x·64, y·64, vx·64, vy·64, 조작 비트] */
export type PacketRow = [number, number, number, number, number, number, number];

/** 맞춘 패킷 → 정수 한 줄 */
export function encodePacket(seq: number, k: Readonly<PlayerPacket>): PacketRow {
  const n = normPacket(k);
  return [seq, n.tick, Math.round(n.p.x * Q), Math.round(n.p.y * Q), Math.round(n.p.vx * Q), Math.round(n.p.vy * Q), inBits(n.in)];
}

/** 정수 한 줄 → 패킷 */
export function decodePacket(r: Readonly<PacketRow>): PlayerPacket {
  const y = r[3] / Q;
  return { tick: r[1], p: { x: r[2] / Q, y, vx: r[4] / Q, vy: r[5] / Q, ground: y >= GROUND_Y }, in: bitsIn(r[6]) };
}
