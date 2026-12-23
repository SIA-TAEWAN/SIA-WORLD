/**
 * 입력 목록 확인 + 처음부터 다시 돌리기 (서버 siege-finish · 화면 결과 · 테스트가 같은 함수를 쓴다).
 *
 * 입력 = [틱, 편, 종류, 칸?][]
 *   - 틱: 0 이상 END_TICKS(4800, 무한 방어는 ENDLESS.maxTicks 24000) 미만 정수, 앞 입력보다 작으면 안 된다 (같은 틱은 여럿 가능 — 그 안의 순서는 상관없다)
 *   - 편: 0 | 1. 혼자하기는 0 만 (요괴 쪽은 씨앗으로 시뮬 안에서 움직인다)
 *   - 종류: 'summon'(칸 0..5 필수) | 'jar' | 'drum' | 'quit' (칸 없음)
 * 거절(ReplayError): 위 형식이 틀림 · 순서가 거꾸로 · 4800 틱 이후 · 입력이 MAX_INPUTS 넘음.
 * 무시(결과에 영향 없음, 같은 판정을 기기와 서버가 똑같이 한다):
 *   - 재사용 대기 중 · 기운 부족 · 필드 20 가득 찬 소환, 최대 단계 · 기운 부족 단지, 게이지가 덜 찬 북 ('denied' 사건만 남긴다)
 *   - 판이 먼저 끝난 뒤(성 0 · 항복)의 입력 — 락스텝에서 이미 보낸 입력이 남을 수 있어서 (결과의 lateInputs 로 센다)
 */
import { createSim, endTicksOf, hashState, maxInputsOf, resultOf, stepSim, type Input, type MatchConfig, type Sim, type SiegeResult } from './sim.ts';

export type ReplayErrorCode = 'bad inputs' | 'bad input' | 'out of order' | 'past end' | 'too many' | 'side' | 'bad slot';

export class ReplayError extends Error {
  readonly code: ReplayErrorCode;
  constructor(code: ReplayErrorCode) {
    super(code);
    this.code = code;
  }
}

const KINDS = new Set(['summon', 'jar', 'drum', 'quit']);

/** 입력 목록 형식 확인. 틀리면 ReplayError */
export function validateInputs(cfg: MatchConfig, inputs: unknown): asserts inputs is Input[] {
  if (!Array.isArray(inputs)) throw new ReplayError('bad inputs');
  if (inputs.length > maxInputsOf(cfg)) throw new ReplayError('too many');
  const endTicks = endTicksOf(cfg);
  let last = 0;
  for (const it of inputs) {
    if (!Array.isArray(it) || it.length < 3 || it.length > 4) throw new ReplayError('bad input');
    const [tick, side, kind, arg] = it;
    if (!Number.isInteger(tick) || tick < 0) throw new ReplayError('bad input');
    if (tick >= endTicks) throw new ReplayError('past end');
    if (tick < last) throw new ReplayError('out of order');
    last = tick;
    if (side !== 0 && side !== 1) throw new ReplayError('bad input');
    if (cfg.mode === 'solo' && side !== 0) throw new ReplayError('side');
    if (typeof kind !== 'string' || !KINDS.has(kind)) throw new ReplayError('bad input');
    if (kind === 'summon') {
      if (!Number.isInteger(arg) || arg < 0 || arg > 5) throw new ReplayError('bad slot');
    } else if (it.length === 4 && arg !== undefined && arg !== null) {
      throw new ReplayError('bad input');
    }
  }
}

export interface ReplayOutput extends SiegeResult {
  /** 판이 끝난 뒤라 쓰이지 않은 입력 수 */
  lateInputs: number;
  /** 마지막 상태 해시 */
  hash: number;
}

/** 입력을 틱별로 나눈 표 */
export function groupInputs(inputs: readonly Input[]): Map<number, Input[]> {
  const m = new Map<number, Input[]>();
  for (const i of inputs) {
    const l = m.get(i[0]);
    if (l) l.push(i);
    else m.set(i[0], [i]);
  }
  return m;
}

/** 판을 끝까지 돌린다 (onTick 은 매 틱 뒤 — 테스트 · 해시 비교용) */
export function runToEnd(cfg: MatchConfig, inputs: readonly Input[], onTick?: (sim: Sim) => void): Sim {
  const sim = createSim(cfg);
  const byTick = groupInputs(inputs);
  const none: Input[] = [];
  while (!sim.over) {
    stepSim(sim, byTick.get(sim.tick) ?? none);
    onTick?.(sim);
  }
  return sim;
}

/**
 * 설정 + 입력 → 결과. 설정이 틀리면 ConfigError, 입력이 틀리면 ReplayError.
 * 서버(siege-finish)는 이 결과의 winner · stars · castle 등을 기록한다.
 */
export function replay(cfg: MatchConfig, inputs: unknown): ReplayOutput {
  validateInputs(cfg, inputs);
  const sim = runToEnd(cfg, inputs);
  let late = 0;
  // 성이 무너진 틱의 입력은 적용됐다. 항복한 틱은 항복 말고는 적용되지 않는다
  for (const i of inputs) if (i[0] > sim.endTick || (sim.quitBy !== null && i[0] === sim.endTick && i[2] !== 'quit')) late++;
  return { ...resultOf(sim), lateInputs: late, hash: hashState(sim) };
}
