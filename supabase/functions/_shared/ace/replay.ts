/**
 * 시아에이스 판 다시 돌려 보기 (ace-finish Edge Function · 화면 · 테스트 모드 · vitest 가 같이 쓴다).
 *
 * 판은 기기에서 돌아가고, 기기는 스텝(1/60초)마다 넣은 입력을 기록해 조각으로 보낸다:
 *   - 아케이드 스테이지를 깰 때마다 (기체 해금을 바로 남기려고)
 *   - 한 조각이 SERVER.cutTicks 를 넘을 때 (보스 러시 · 끝없는 모드는 길다)
 *   - 판이 끝날 때 (final)
 * 서버는 ace_start 가 고른 씨앗으로 같은 Sim 을 만들고, 앞 조각까지 돌린 상태(ace_runs.state = RunReplay.toJSON())에서
 * 이 조각을 이어 돌려 점수 · 시간 · 깬 스테이지를 스스로 센다. 기기가 말하는 점수는 받지 않는다.
 *
 * 입력 기록 (조각 하나 = 글자 하나):
 *   "<입력 36진수>[*<반복 수 36진수>]" 를 ',' 로 잇는다. 'C' = 아케이드 이어하기 (게임오버 뒤 1회).
 *   입력 = 차지(1비트) | 폭탄(1) | 키 x(2, 2의 보수) | 키 y(2) | 드래그 dx(8, 2의 보수 −127..127) | dy(8). 아무것도 안 누름 = "0".
 * 드래그 이동량은 기기가 정수 px 로 잘라(남은 소수는 다음 스텝으로) 자기 Sim 에도 같은 값을 넣는다 — 그래서 기기와 서버가 같다.
 *
 * 같은 입력에 다른 결과가 나오게 규칙(sim · patterns · ships · bosses · stages)을 바꾸면 ACE_RULES 를 올리고
 * SQL _ace_rules() (180_ace_verify.sql 뒤의 새 마이그레이션) 도 같이 올린다.
 */
import { DIFFICULTY, Sim, type Carry, type Difficulty, type Input, type SimOptions, type SimSnap } from './sim.ts';
import { SHIPS, type ShipId } from './ships.ts';
import { ENDLESS_STAGE, RUSH_STAGE, STAGES } from './stages/index.ts';

/** 4 (2026-12-13): 적 경로 · 탄 패턴 늘림, 보스 페이즈가 바뀌어도 자리 유지, 보스가 쓰러져도 쏜 탄은 남음 */
export const ACE_RULES = 4;
export const LAST_STAGE = 12;

/** SQL _ace_verify_const (180_ace_verify.sql) 와 같다 — games/ace/tests/sql.test.ts */
export const SERVER = {
  /** 한 번에 받는 조각의 최대 스텝 (28,800 = 8분 — 탄이 많은 끝없는 모드도 스텝당 20µs 안팎이라 0.6초 정도) */
  chunkTicks: 28_800,
  /** 기기가 조각을 자르는 길이 (4분). 앞 조각이 못 갔으면 이어 붙여도 chunkTicks 안 */
  cutTicks: 14_400,
  /** 게임 시간이 실제 지난 시간보다 이만큼(초)까지 길어도 받는다 */
  timeSlack: 30,
  /** 이 길이(초, 게임 시간 = ticks / 60) 미만인 판은 해피코인도 하루 미션도 없다 (SQL ace_finish_verified 의 p_ticks >= coinMinSec * 60) */
  coinMinSec: 15,
} as const;

export type AceMode = 'arcade' | 'rush' | 'endless';
export interface RunInfo { mode: AceMode; seed: number; ship: ShipId; difficulty: Difficulty; firstStage: number }

export class ReplayError extends Error {}

// ---------------- 입력 ----------------
export const CONTINUE = 'C';

/** 기기 입력을 기록할 수 있는 값으로 (dx · dy 정수 −127..127, 키 −1 · 0 · 1) */
export function quantize(i: Input): Input {
  const q = (v: number) => Math.max(-127, Math.min(127, Math.round(v)));
  const k = (v: number) => (v > 0 ? 1 : v < 0 ? -1 : 0);
  return { dx: q(i.dx), dy: q(i.dy), kx: k(i.kx), ky: k(i.ky), bomb: !!i.bomb, charge: !!i.charge };
}

export function packInput(i: Input): number {
  return (i.charge ? 1 : 0) | (i.bomb ? 2 : 0) | ((i.kx & 3) << 2) | ((i.ky & 3) << 4) | ((i.dx & 255) << 6) | ((i.dy & 255) << 14);
}

const s2 = (v: number) => (v === 3 ? -1 : v);
const s8 = (v: number) => (v > 127 ? v - 256 : v);
export function unpackInput(c: number): Input {
  const kx = (c >> 2) & 3, ky = (c >> 4) & 3, dx = (c >> 6) & 255, dy = (c >> 14) & 255;
  if (c < 0 || c >= 1 << 22 || kx === 2 || ky === 2 || dx === 128 || dy === 128) throw new ReplayError('bad log');
  return { charge: (c & 1) === 1, bomb: (c & 2) === 2, kx: s2(kx), ky: s2(ky), dx: s8(dx), dy: s8(dy) };
}

/** 기기 쪽 기록기: 같은 입력이 이어지면 묶는다 */
export class LogWriter {
  private parts: string[] = [];
  private code = -1;
  private run = 0;
  /** 아직 take() 하지 않은 스텝 수 */
  ticks = 0;
  push(i: Input) {
    const c = packInput(i);
    if (c === this.code) this.run++;
    else { this.flush(); this.code = c; this.run = 1; }
    this.ticks++;
  }
  mark(m: string) { this.flush(); this.parts.push(m); }
  private flush() {
    if (this.code >= 0) this.parts.push(this.code.toString(36) + (this.run > 1 ? '*' + this.run.toString(36) : ''));
    this.code = -1; this.run = 0;
  }
  /** 지금까지 쌓인 기록을 꺼내고 비운다 */
  take(): { log: string; ticks: number } {
    this.flush();
    const out = { log: this.parts.join(','), ticks: this.ticks };
    this.parts = []; this.ticks = 0;
    return out;
  }
}

const TOKEN = /^([0-9a-z]{1,5})(?:\*([0-9a-z]{1,5}))?$/;
/** 기록 → [입력, 반복 수] 목록 (이어하기는 null). 모양이 이상하거나 한계를 넘으면 ReplayError */
export function decodeLog(log: unknown, maxTicks: number = SERVER.chunkTicks): { items: ([Input, number] | null)[]; ticks: number } {
  if (typeof log !== 'string' || log.length > maxTicks * 12) throw new ReplayError('bad log');
  const items: ([Input, number] | null)[] = [];
  let ticks = 0;
  if (!log) return { items, ticks };
  for (const tok of log.split(',')) {
    if (tok === CONTINUE) { items.push(null); continue; }
    const m = TOKEN.exec(tok);
    if (!m) throw new ReplayError('bad log');
    const n = m[2] === undefined ? 1 : parseInt(m[2], 36);
    if (!(n >= 1)) throw new ReplayError('bad log');
    ticks += n;
    if (ticks > maxTicks) throw new ReplayError('too long');
    items.push([unpackInput(parseInt(m[1], 36)), n]);
  }
  return { items, ticks };
}

// ---------------- 판 ----------------
/** 스테이지마다 다른 씨앗 (판 씨앗 + 스테이지 번호, 보스 러시 · 끝없는 모드는 0) */
export function stageSeed(seed: number, stage: number) {
  let h = (seed ^ Math.imul(stage + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) & 0x7fffffff;
}

/** 이 판의 스테이지 하나를 여는 Sim 설정 (화면과 서버가 똑같이 만든다) */
export function simOptions(info: RunInfo, stage: number, carry?: Carry): SimOptions {
  const base = { ship: info.ship, difficulty: info.difficulty };
  if (info.mode === 'rush') return { ...base, seed: stageSeed(info.seed, 0), waves: RUSH_STAGE, stage: 1, lives: 3 };
  if (info.mode === 'endless') return { ...base, seed: stageSeed(info.seed, 0), waves: ENDLESS_STAGE, stage: 1, lives: 1 };
  return { ...base, seed: stageSeed(info.seed, stage), waves: STAGES[stage - 1], stage, carry };
}

export function checkInfo(info: RunInfo) {
  if (!['arcade', 'rush', 'endless'].includes(info.mode) || !(info.ship in SHIPS) || !(info.difficulty in DIFFICULTY)) throw new ReplayError('bad run');
  if (!Number.isInteger(info.seed) || info.seed < 0) throw new ReplayError('bad run');
  if (info.mode === 'arcade' && !(Number.isInteger(info.firstStage) && info.firstStage >= 1 && info.firstStage <= LAST_STAGE)) throw new ReplayError('bad run');
}

/** 서버에 저장하는 판 상태 (ace_runs.state) */
export interface RunJson {
  v: number;
  /** 아케이드: 지금 (또는 다음에 시작할) 스테이지 */
  stage: number;
  sim: SimSnap | null;
  carry: Carry | null;
  /** 끝난 스테이지들의 격추 · 스텝 합 */
  kills: number;
  frames: number;
  continued: boolean;
  /** 이어하기 전 점수 (랭킹) */
  rankScore: number;
  /** 이 판에서 깬 가장 높은 스테이지 */
  cleared: number;
  /** 이 판에서 받은 스텝 합 */
  ticks: number;
  /** 끝난 스테이지들의 보스 격파 · 깬 스테이지 수 (하루 미션. 이 필드가 생기기 전에 저장한 상태에는 없다 → 0) */
  bosses?: number;
  clears?: number;
}

/** 판 기록 결과 (ace_finish_verified 의 p_result) */
export interface RunResult {
  mode: AceMode;
  score: number;
  /** 아케이드 랭킹 점수 (이어하기를 썼으면 이어하기 전 점수) */
  rankScore: number;
  kills: number;
  seconds: number;
  /** 아케이드: 마지막으로 한 스테이지 */
  stage: number;
  /** 아케이드: 이 판에서 깬 가장 높은 스테이지 */
  cleared: number;
  /** 보스 러시: 12마리 모두 시간 안에 */
  done: boolean;
  bossKills: number;
  /** 이 판 전체 보스 격파 (중간 보스 빼고, 아케이드는 스테이지를 이어서 · 하루 미션) */
  bosses: number;
  /** 이 판에서 깬 아케이드 스테이지 수 (하루 미션) */
  clears: number;
  /** 판이 끝났다 (게임오버 · 마지막 스테이지 · 보스 러시 끝) — 아케이드 스테이지 사이도 끝낼 수 있다 */
  over: boolean;
  /** 아직 싸우는 중 (이때 끝내면 기록 · 해피코인 없음 — 그만하기) */
  playing: boolean;
  ticks: number;
}

export class RunReplay {
  sim: Sim | null = null;
  stage: number;
  carry: Carry | null = null;
  kills = 0;
  frames = 0;
  continued = false;
  rankScore = 0;
  cleared = 0;
  ticks = 0;
  /** 끝난 스테이지들의 보스 격파 · 깬 스테이지 수 */
  bosses = 0;
  clears = 0;

  constructor(readonly info: RunInfo) {
    checkInfo(info);
    this.stage = info.mode === 'arcade' ? info.firstStage : 0;
  }

  static fromJSON(info: RunInfo, j: RunJson | null): RunReplay {
    const r = new RunReplay(info);
    if (!j) return r;
    if (typeof j !== 'object' || j.v !== ACE_RULES) throw new ReplayError('old rules');
    r.stage = j.stage; r.carry = j.carry ? { ...j.carry } : null; r.kills = j.kills; r.frames = j.frames;
    r.continued = j.continued; r.rankScore = j.rankScore; r.cleared = j.cleared; r.ticks = j.ticks;
    r.bosses = Number(j.bosses) || 0; r.clears = Number(j.clears) || 0;
    try {
      r.sim = j.sim ? Sim.restore(simOptions(info, r.stage, r.carry ?? undefined), j.sim) : null;
    } catch {
      throw new ReplayError('bad state');
    }
    return r;
  }

  toJSON(): RunJson {
    return {
      v: ACE_RULES, stage: this.stage, sim: this.sim ? this.sim.snapshot() : null, carry: this.carry, kills: this.kills, frames: this.frames,
      continued: this.continued, rankScore: this.rankScore, cleared: this.cleared, ticks: this.ticks,
      bosses: this.bosses, clears: this.clears,
    };
  }

  /** 스테이지 사이(아케이드) 이거나 아직 시작 전이면 다음 Sim 을 연다 */
  private open(): Sim {
    if (this.sim) return this.sim;
    if (this.info.mode !== 'arcade') {
      if (this.ticks > 0) throw new ReplayError('bad log');
    } else if (this.stage > LAST_STAGE) throw new ReplayError('bad log');
    this.sim = new Sim(simOptions(this.info, this.stage, this.carry ?? undefined));
    return this.sim;
  }

  /** 조각 하나를 이어서 돌린다. 돈 스텝 수 */
  feed(log: unknown, maxTicks: number = SERVER.chunkTicks): number {
    const { items, ticks } = decodeLog(log, maxTicks);
    for (const it of items) {
      if (it === null) { this.continueRun(); continue; }
      const [inp, n] = it;
      for (let k = 0; k < n; k++) this.step(inp);
    }
    return ticks;
  }

  /** 한 스텝 (스테이지 사이면 다음 스테이지를 연다). 판이 끝났으면 ReplayError */
  step(inp: Input) {
    const s = this.open();
    if (s.state !== 'play') throw new ReplayError('bad log');
    s.step(inp);
    this.ticks++;
    if ((s.state as string) === 'clear' && this.info.mode === 'arcade') this.stageCleared(s);
  }

  /** 지금 더 할 수 있나 (스텝을 넣을 수 있다) */
  get canStep() {
    if (this.sim) return this.sim.state === 'play';
    return this.info.mode === 'arcade' ? this.stage <= LAST_STAGE : this.ticks === 0;
  }

  /** 아케이드 이어하기 (게임오버 뒤 1회) */
  continueRun() {
    const s = this.sim;
    if (this.info.mode !== 'arcade' || !s || s.state !== 'over' || this.continued) throw new ReplayError('bad log');
    this.rankScore = s.score;
    this.continued = true;
    s.continueRun();
  }

  private stageCleared(s: Sim) {
    this.cleared = Math.max(this.cleared, this.stage);
    this.kills += s.kills;
    this.frames += s.frame;
    this.bosses += s.bossKills;
    this.clears++;
    this.carry = s.carry();
    this.sim = null;
    this.stage++;
  }

  result(): RunResult {
    const s = this.sim, mode = this.info.mode;
    const score = Math.floor(s ? s.score : this.carry?.score ?? 0);
    const frames = this.frames + (s ? s.frame : 0);
    const playing = !!s && s.state === 'play';
    const over = mode === 'arcade' ? (!!s && s.state === 'over') || this.cleared >= LAST_STAGE : !!s && s.state !== 'play';
    return {
      mode, score, rankScore: Math.floor(mode === 'arcade' && this.continued ? this.rankScore : score),
      kills: this.kills + (s ? s.kills : 0), seconds: Math.floor(frames / 60),
      stage: mode === 'arcade' ? (s ? this.stage : Math.max(this.cleared, this.info.firstStage)) : 0,
      cleared: this.cleared,
      done: mode === 'rush' && !!s && s.state === 'clear' && s.fled === 0,
      bossKills: s ? s.bossKills : 0, bosses: this.bosses + (s ? s.bossKills : 0), clears: this.clears, over, playing, ticks: this.ticks,
    };
  }
}

/** 한 판 전체를 처음부터 (테스트용) */
export function replayAll(info: RunInfo, chunks: string[]): RunResult {
  const r = new RunReplay(info);
  for (const c of chunks) r.feed(c);
  return r.result();
}
