// 다시 보기 재생기 (화면 없음): 끝난 판의 입력 기록(조각)을 규칙의 RunReplay 로 한 스텝씩 다시 돌린다.
// 화면(StageScene 의 다시 보기) · 보여 주기 전 확인(checkReplay) · tests/playback.test.ts 가 모두 이 길 하나를 쓴다.
// 읽은 기록을 순서대로 RunReplay.step · continueRun 에 넣을 뿐이라 결과는 replayAll 과 같다 (그 테스트가 확인한다).
// 판을 시작하거나 기록하지 않는다: 서버 · 저장소 · 입력 기록기를 모른다.
import { Sim, type SimOptions } from './sim';
import { ACE_RULES, ReplayError, RunReplay, decodeLog, simOptions, type RunInfo, type RunResult } from '../../../../supabase/functions/_shared/ace/replay.ts';

/** advance() 한 번에 생긴 일: 한 스텝 · 스테이지를 깨서 다음 스테이지로 넘어감(아케이드) · 이어하기 · 기록 끝 */
export type PlayStep = 'step' | 'stage' | 'continue' | 'end';

type Item = ReturnType<typeof decodeLog>['items'][number];

export class Playback {
  readonly info: RunInfo;
  private readonly rr: RunReplay;
  private readonly chunks: readonly string[];
  /** 다음에 풀 조각 (조각은 하나씩 풀어 쓴다 — 긴 판도 메모리를 한 조각만큼만) */
  private next = 0;
  /** 지금 조각의 토큰 · 그 안의 자리 · 지금 토큰을 돌린 횟수 */
  private items: Item[] = [];
  private at = 0;
  private rep = 0;

  /** info 가 이상하면 ReplayError */
  constructor(info: RunInfo, chunks: readonly string[]) {
    this.info = info;
    this.rr = new RunReplay(info);
    this.chunks = chunks;
  }

  /** 아케이드: 지금 하는 (스테이지 사이면 다음에 열) 스테이지 번호. 보스 러시 · 끝없는 모드는 0 */
  get stage() { return this.rr.stage; }
  /** 지금까지 돌린 스텝 수 */
  get ticks() { return this.rr.ticks; }

  /** 기록이 더 남았나 */
  get more(): boolean {
    if (this.at < this.items.length) return true;
    for (let i = this.next; i < this.chunks.length; i++) if (this.chunks[i]) return true;
    return false;
  }

  /** 지금 스테이지를 여는 Sim 설정 (화면이 그 스테이지 그림을 읽을 때 쓴다 — RunReplay 가 Sim 을 여는 설정과 같다) */
  options(): SimOptions { return simOptions(this.info, this.rr.stage, this.rr.carry ?? undefined); }

  /**
   * 화면이 그릴 Sim. 스테이지 사이(또는 시작 전)면 다음 스테이지를 연다 — RunReplay 가 다음 스텝에 스스로 여는 것과 같은 Sim 이고,
   * 열어 두면 RunReplay 는 그 Sim 을 그대로 이어 쓴다. 더 할 수 없는 판이면 ReplayError
   */
  open(): Sim {
    const rr = this.rr;
    if (!rr.sim) {
      if (!rr.canStep) throw new ReplayError('bad log');
      rr.sim = new Sim(this.options());
    }
    return rr.sim;
  }

  /** 기록의 다음 한 칸 (입력 한 스텝 또는 이어하기) 을 돌린다. 기록이 이상하면 ReplayError (RunReplay.feed 와 같은 때에) */
  advance(): PlayStep {
    while (this.at >= this.items.length) {
      if (this.next >= this.chunks.length) return 'end';
      this.items = decodeLog(this.chunks[this.next++]).items;
      this.at = 0; this.rep = 0;
    }
    const it = this.items[this.at];
    if (it === null) { this.at++; this.rr.continueRun(); return 'continue'; }
    const stage = this.rr.stage;
    this.rr.step(it[0]);
    if (++this.rep >= it[1]) { this.at++; this.rep = 0; }
    return this.rr.stage !== stage ? 'stage' : 'step';
  }

  /**
   * 화면 없이 최대 max 칸. 'end' = 기록 끝, 'stage' = (stopAtStage 일 때) 스테이지가 바뀐 데서 멈춤, 'more' = 아직 남음.
   * 보여 주기 전 확인 · '다음 스테이지로' 가 쓴다 (한 번에 다 돌리면 화면이 굳으니 나눠 부른다)
   */
  run(max: number, stopAtStage = false): 'stage' | 'end' | 'more' {
    for (let n = 0; n < max; n++) {
      const r = this.advance();
      if (r === 'end') return 'end';
      if (r === 'stage' && stopAtStage) return 'stage';
    }
    return 'more';
  }

  /** 지금까지의 결과 (서버가 남기는 RunResult 와 같은 모양) */
  result(): RunResult { return this.rr.result(); }
}

/** 다시 볼 판: 설정 · 그 판의 규칙 판본 · 입력 기록 조각(순서대로) · 저장된 결과 (서버가 다시 돌려 남긴 것. 방금 끝난 판은 기기가 아는 값) */
export interface ReplaySource {
  info: RunInfo;
  rules: number;
  chunks: string[];
  want: Partial<RunResult> | null;
}

/** 다시 돌린 결과가 저장된 결과와 같은가: 스텝 수 · 점수는 꼭 있어야 하고, 둘 다 아는 칸은 모두 같아야 한다 */
export function sameResult(got: RunResult, want: Partial<RunResult> | null | undefined): boolean {
  if (!want || typeof want !== 'object' || typeof want.ticks !== 'number' || typeof want.score !== 'number') return false;
  for (const k of Object.keys(got) as (keyof RunResult)[]) if (k in want && want[k] !== got[k]) return false;
  return true;
}

/**
 * 보여 주기 전에: 화면이 쓰는 Playback 그대로 화면 없이 처음부터 끝까지 돌려 본다.
 * 그대로 다시 볼 수 있으면 그 결과, 아니면 null — 규칙 판본이 지금과 다르거나, 기록이 이상하거나, 싸우는 중에 끊긴 판이거나
 * (끝을 보내지 않은 판), 저장된 결과와 다르면.
 * rest = slice 칸마다 부른다 (화면이 굳지 않게 쉬는 곳. false 를 돌려주면 그만두고 null)
 */
export async function checkReplay(src: ReplaySource, rest?: () => Promise<boolean>, slice = 2000): Promise<RunResult | null> {
  if (src.rules !== ACE_RULES) return null;
  try {
    const p = new Playback(src.info, src.chunks);
    while (p.run(slice) !== 'end') if (rest && !(await rest())) return null;
    const got = p.result();
    return !got.playing && sameResult(got, src.want) ? got : null;
  } catch {
    return null;
  }
}
