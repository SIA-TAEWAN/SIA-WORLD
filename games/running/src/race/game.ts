import { makeAiPlan, aiPress, type AiPlan } from '../game/ai';
import { badgesOf, newTally, tallyEvent, type Badge } from '../game/badges';
import { reactionOf, type Reaction } from '../game/reaction';
import { DT, END_AFTER_FIRST, END_AFTER_GO, FALSE_START_PENALTY, TRACK_LEN, type ZodiacId } from '../game/constants';
import { rankResults, type RaceEntry, type RankedEntry } from '../game/ranking';
import { newRunner, stepRunner, type Press, type RunState, type Runner, type SimEvent } from '../game/sim';
import { makeTrack, type Obstacle } from '../game/track';
import { GhostPlayer, GhostRecorder, pressKindOf, replayGhost, type DayRow, type Ghost } from '../game/ghost';
import { serverNow, type MissionView, type RaceApi, type SubmitResult } from '../net/api';
import { hazardsOf, missionStats, type MissionStats } from '../../../../supabase/functions/_shared/race/missions.ts';
import { submitRun, type GhostRun, type RosterEntry, type SoloStart } from '../net/solo';

/** 화면에 그릴 주자 한 명의 지금 모습 */
export interface RunnerView {
  x: number;
  v: number;
  state: RunState;
  jumpT: number;
  /** 슬라이딩한 뒤 흐른 시간 */
  slideT: number;
  stunT: number;
  boost: boolean;
  mud: boolean;
  /** 속도 단계 (퍼펙트 콤보, 0~COMBO_MAX) */
  combo: number;
  /** 통나무 위치 (구르기 전 undefined, 사라졌으면 -1) */
  logX: number | undefined;
  finishMs: number | null;
}

export type RaceEvent = { slot: number; ev: SimEvent | 'foul' | 'falseStart' };

/** 넘어지게 하는 방해물 */
export type HitKind = 'hurdle' | 'banana' | 'log' | 'bar';

/**
 * 한 판의 진행 (오늘의 도전: 나 + AI. 모두 이 기기에서 계산한다).
 * - 고정 간격(DT) 물리, 서버 시각(serverNow) 기준 '준비'·GO.
 * - 화면이 가려졌다 돌아오면 그동안의 걸음을 한꺼번에 따라잡는다 (update 의 while 루프). 모든 자리를 한 걸음씩 함께 돌리고,
 *   끝 시각(1등 도착 뒤 15초 · GO 뒤 90초)을 넘는 걸음은 돌리지 않는다 → 오래 가렸다 와도 끝 시각 뒤 도착은 미완주.
 * - 내 누름은 누른 시각(서버 시각)을 함께 받아, 그 시각이 들어 있는 걸음(그 시각 이후 첫 걸음)에 넣는다
 *   → 프레임 간격이 커도 반응 시간·점프 자리가 실제로 누른 시각에 맞는다.
 * - 카운트(3 · 2 · 1) 중에 누르면 부정 출발: '출발!'(GO) 뒤 FALSE_START_PENALTY 초에 저절로 출발 (그 사이 누름은 무시). 모두 도착(또는 내가 실격)하거나, 1등 도착 뒤 15초 · GO 뒤 90초에 끝난다.
 * - 고스트 자리(role 'ghost'): 그날 1위가 누른 걸음 기록(start.ghost)을 같은 고정 걸음 루프에서 그대로 다시 누른다.
 * - 내가 누른 것은 걸음 번호(GO 뒤 첫 걸음 = 1)로 적어 두었다가(GhostRecorder), 완주하면 race-finish 로 보낸다
 *   (서버가 그날 트랙에서 다시 달려 기록을 정하고, 그 누름을 그날 고스트로 남긴다).
 */
export class RaceGame {
  readonly obs: Obstacle[];
  readonly roster: RosterEntry[];
  readonly round: number;
  readonly seed: number;
  readonly readyAt: number;
  readonly goAt: number;
  readonly key: string;
  /** 오늘의 도전 날짜 ('YYYY-MM-DD'). 완주 기록이 서버에 올라가면 그날 기록으로도 넣는다 */
  readonly dailyDay: string;
  /** 내 자리 */
  readonly mySlot: number;
  /** 이번 판에 내가 한 일을 센 것 (결과 화면 배지용) */
  private tally = newTally();
  /** 이번 판에 내가 걸려 넘어진 방해물 종류별 횟수 (결과 화면의 '왜 느렸나' 한 줄용, 기록과는 무관) */
  readonly hits: Record<HitKind, number> = { hurdle: 0, banana: 0, log: 0, bar: 0 };
  private runners: Runner[] = [];
  private plans: (AiPlan | null)[] = [];
  /** 고스트 자리의 버튼 (자리 번호 → 재생기) */
  private ghosts: (GhostPlayer | null)[] = [];
  /** GO 뒤 계산한 걸음 수 (모든 자리가 함께 돈다. 고스트 기록·재생의 걸음 번호) */
  private step = 0;
  /** 가장 먼저 도착한 기록 (ms, 아직 없으면 Infinity) */
  private firstMs = Infinity;
  /** 이번 판에 내가 누른 것 (완주하면 고스트로) */
  private recorder = new GhostRecorder();
  /** 같이 달린 고스트 (없으면 null) */
  readonly ghost: GhostRun | null;
  /** 내 고스트를 올린 결과 (완주하고 오늘의 도전 기록이 들어갔을 때) */
  ghostSaved: Promise<boolean> | null = null;
  /** 아직 걸음에 넣지 않은 내 누름 (GO 뒤 초 · 버튼), 누른 순서대로 */
  private pending: { t: number; kind: 'jump' | 'slide' }[] = [];
  private endAt = 0;
  private fouledAt = 0;
  /** 부정 출발했는가 (카운트 중에 누름) */
  falseStart = false;
  /** 이번 판 내 최고 속도 단계 */
  maxCombo = 0;
  /** 이번 프레임에 생긴 일 (화면·소리에서 읽고 비운다) */
  events: RaceEvent[] = [];
  /** 끝났으면 최종 순위 */
  results: RankedEntry[] | null = null;
  /** 내 기록을 올린 결과 (도착했을 때) */
  record: Promise<SubmitResult> | null = null;
  /** 오늘의 도전 기록을 넣은 결과 (들어갔으면 기록된 날짜, 아니면 null) */
  dailySaved: Promise<string | null> | null = null;
  /** 하루 미션 결과 (서버가 다시 달려 센 판 통계로 더한 오늘 진행, 못 받았으면 null) */
  missions: Promise<MissionView | null> | null = null;
  onOver: ((r: RankedEntry[]) => void) | null = null;
  /** 화면이 가려진 동안 도는 타이머 (requestAnimationFrame 이 멈추므로, 내 도착을 제때 서버에 보내려고) */
  private hiddenTick: ReturnType<typeof setInterval> | null = null;
  /** 판 전에 읽은 내 이번 주 순위 (경기 화면이 연다. 순위 없음 null, 못 읽음 undefined) — 결과 화면이 판 뒤 순위와 비교한다 */
  weekBefore: Promise<number | null | undefined> | null = null;
  /** 판 전에 읽은 그날 순위 (경기 화면이 연다, 못 읽으면 null) — 결과 화면이 고스트 기록이 그 자리의 실제 기록인지 본다 (ghostWho) */
  dayBefore: Promise<{ top: DayRow[]; mine: DayRow | null } | null> | null = null;

  constructor(
    private api: RaceApi,
    start: SoloStart,
  ) {
    this.key = start.key;
    this.round = start.round;
    this.seed = start.seed;
    this.readyAt = start.readyAt;
    this.goAt = start.goAt;
    this.roster = start.roster;
    this.dailyDay = start.day;
    this.obs = makeTrack(start.seed);
    this.mySlot = start.roster.find((r) => r.role === 'me')?.slot ?? -1;
    this.ghost = start.ghost ?? null;
    // 탭이 가려지면 화면(Phaser) 루프가 멈춘다. 그 사이 결승에 닿으면 돌아온 뒤에야 기록을 보내서
    // 서버가 '도착 뒤 6초 안' 검사(late_ms)로 거절했다 ('bad time'). 가려진 동안에도 1초마다 계산해
    // 도착하는 대로 기록을 보낸다 (가려진 탭의 타이머는 1초에 한 번쯤 돈다. 기록을 보낸 뒤에는 멈춘다)
    if (typeof document !== 'undefined' && typeof setInterval !== 'undefined') {
      this.hiddenTick = setInterval(() => {
        if (this.record || this.results) {
          this.stopHiddenTick();
          return;
        }
        if (document.hidden) {
          this.update();
          this.events.length = 0; // 가려진 동안 생긴 일은 소리·효과 없이 버린다 (돌아와서 한꺼번에 터지지 않게)
        }
      }, 1000);
    }
    for (const r of start.roster) {
      this.runners[r.slot] = newRunner();
      this.ghosts[r.slot] = r.role === 'ghost' && this.ghost ? new GhostPlayer(this.ghost.ghost) : null;
      // AI 계획은 (트랙 시드, 자리)로 정한다: 같은 날 같은 자리의 AI 는 늘 같게 달린다
      this.plans[r.slot] = r.role === 'ai' || (r.role === 'ghost' && !this.ghost) ? makeAiPlan(this.seed, r.slot, this.obs) : null;
    }
  }

  // ───────────── 입력 ─────────────

  /**
   * 버튼(출발·점프·슬라이딩). 카운트(readyAt ~ GO) 중에 누르면 부정 출발 — 'GO 뒤 FALSE_START_PENALTY 초'에 저절로 출발하는
   * 누름을 넣고, 그때까지 누름은 무시한다. 출발 전에는 어느 버튼이든 출발.
   * at: 누른 시각 (서버 시각 ms, 기본은 지금). 다음 update 에서 그 시각 이후 첫 걸음에 들어간다.
   */
  press(kind: 'jump' | 'slide' = 'jump', at = serverNow()) {
    const me = this.mySlot >= 0 ? this.runners[this.mySlot] : null;
    if (!me || this.results) return;
    const now = at;
    if (now < this.readyAt) return;
    if (now < this.goAt) {
      if (me.state === 'wait' && !this.falseStart) {
        this.falseStart = true;
        this.pending = [{ t: FALSE_START_PENALTY, kind: 'jump' }];
        this.events.push({ slot: this.mySlot, ev: 'falseStart' });
      }
      return;
    }
    const t = (now - this.goAt) / 1000;
    // 부정 출발 벌칙 동안(저절로 출발하기 전)은 누름을 받지 않는다
    if (this.falseStart && me.state === 'wait' && t < FALSE_START_PENALTY) return;
    // 한 프레임에 여러 번 눌러도 각각 제 걸음에 (너무 많이 쌓이면 오래된 것부터 버린다)
    if (this.pending.length >= 8) this.pending.shift();
    this.pending.push({ t, kind });
  }

  /** 카운트에 보일 숫자 (3 · 2 · 1). 카운트가 아니면 0 */
  countdown(): number {
    const now = serverNow();
    if (now < this.readyAt || now >= this.goAt) return 0;
    return Math.max(1, Math.ceil((this.goAt - now) / 1000 - 1e-9));
  }

  // ───────────── 매 프레임 ─────────────

  /** GO부터 흐른 시간 (초, GO 전에는 음수) */
  clock(): number {
    return (serverNow() - this.goAt) / 1000;
  }

  phase(): 'intro' | 'ready' | 'go' | 'over' {
    if (this.results) return 'over';
    const now = serverNow();
    return now < this.readyAt ? 'intro' : now < this.goAt ? 'ready' : 'go';
  }

  update() {
    const now = serverNow();
    const t = (now - this.goAt) / 1000;
    if (t >= 0 && !this.results) {
      // 고정 간격으로 지금 시각까지 (단, 끝 시각까지만) 모든 자리를 한 걸음씩 함께 계산한다
      // (화면이 잠깐 멈췄거나 가려졌다 와도 따라잡는다. 1등이 이 루프 안에서 도착하면 끝 시각도 그 걸음부터 당겨진다)
      const fromStep = this.step;
      while ((this.step + 1) * DT <= Math.min(t, this.endT()) + 1e-9) {
        const step = ++this.step;
        const stepT = step * DT;
        for (const entry of this.roster) {
          const s = entry.slot;
          const r = this.runners[s];
          const mine = s === this.mySlot;
          const plan = this.plans[s];
          const ghost = this.ghosts[s];
          let press: Press = false;
          if (mine) {
            // 누른 시각이 이 걸음 안(이 걸음의 끝 시각 이전)이면 이 걸음에 넣는다. 한 걸음에 하나씩
            if (this.pending.length && this.pending[0].t <= stepT + 1e-9) press = this.pending.shift()!.kind;
          } else press = ghost ? ghost.press(step) : plan ? aiPress(r, this.obs, plan) : false;
          const before = r.events.length;
          stepRunner(r, this.obs, press);
          if (mine) {
            // 배지용 집계: 생긴 걸음의 시각으로 센다
            if (r.combo > this.maxCombo) this.maxCombo = r.combo;
            for (let i = before; i < r.events.length; i++) {
              const ev = r.events[i];
              tallyEvent(this.tally, ev, r.t);
              if (ev === 'hurdle' || ev === 'banana' || ev === 'log' || ev === 'bar') this.hits[ev]++;
            }
            // 고스트 기록: 누른 것이 실제로 들어간 걸음만 (출발·점프·슬라이딩이 생긴 걸음)
            if (press) {
              const kind = pressKindOf(r.events.slice(before));
              if (kind !== null) this.recorder.recordPress(step, kind);
            }
          }
          if (r.finishMs !== null && r.finishMs < this.firstMs) this.firstMs = r.finishMs;
        }
      }
      for (const entry of this.roster) {
        const s = entry.slot;
        const r = this.runners[s];
        // 한 번에 많이 따라잡았으면(멈췄다 돌아옴) 그 사이 일은 화면 연출로 넘기지 않는다 (결과·기록과는 무관)
        if (this.step - fromStep <= 30) for (const ev of r.events) this.events.push({ slot: s, ev });
        r.events.length = 0;
        if (s === this.mySlot && r.finishMs !== null && !this.record) this.submit(r.finishMs);
      }
    }
    if (!this.results) this.checkEnd(now, t);
  }

  /** 판이 끝나는 시각 (GO 뒤 초): GO 뒤 90초, 누가 도착했으면 1등 도착 뒤 15초 중 이른 쪽 */
  private endT(): number {
    return Math.min(END_AFTER_GO, this.firstMs / 1000 + END_AFTER_FIRST);
  }

  // ───────────── 화면용 ─────────────

  view(slot: number): RunnerView {
    const r = this.runners[slot];
    if (!r) return { x: 0, v: 0, state: 'wait', jumpT: 0, slideT: 0, stunT: 0, boost: false, mud: false, combo: 0, logX: undefined, finishMs: null };
    const logO = this.obs.find((o) => o.kind === 'log');
    return {
      x: r.x, v: r.v, state: r.state, jumpT: r.jumpT, slideT: r.slideT, stunT: r.stunT, boost: r.boostT > 0, mud: r.inMud,
      combo: r.combo, logX: logO ? r.logX[logO.id] : undefined, finishMs: r.finishMs,
    };
  }

  /** 지금 상태로 본 순위 계산용 목록 */
  entries(): RaceEntry[] {
    return this.roster.map((r) => {
      const v = this.view(r.slot);
      if (v.state === 'foul') return { slot: r.slot, status: 'foul' as const, timeMs: null, x: 0 };
      if (v.finishMs !== null) return { slot: r.slot, status: 'finish' as const, timeMs: v.finishMs, x: TRACK_LEN };
      return { slot: r.slot, status: 'dnf' as const, timeMs: null, x: Math.min(TRACK_LEN, Math.round(v.x * 100) / 100) };
    });
  }

  /** 내가 달리는 중인가 (혼자 판이라 늘 내 자리가 있다) */
  amRacing(): boolean {
    return this.mySlot >= 0;
  }

  /** 내가 이번 판에 받은 배지. finished: 결과에 적힌 내 완주 여부 */
  badges(finished = true): Badge[] {
    if (this.mySlot < 0) return [];
    return badgesOf(this.tally, this.obs.filter((o) => o.kind === 'boost').length, finished);
  }

  /** 하루 미션: 이번 판의 지금까지 통계 (판 중 알림용, 서버 race-finish 가 다시 달려 세는 것과 같은 셈) */
  missionStats(): MissionStats | null {
    if (this.mySlot < 0) return null;
    const r = this.runners[this.mySlot];
    if (!r) return null;
    const t = this.tally;
    return missionStats({ jumps: t.jumps, slides: t.slides, boosts: t.boosts, falls: t.falls }, hazardsOf(this.obs), r.finishMs);
  }

  /** 이번 판 퍼펙트 · 헛점프 횟수와 최고 속도 단계 (결과 화면 한 줄) */
  skill(): { perfects: number; wastes: number; maxCombo: number } {
    return { perfects: this.tally.perfects, wastes: this.tally.wastes, maxCombo: this.maxCombo };
  }

  /** 내 출발 반응 (GO 부터 내가 출발한 걸음까지). 출발 전·실격이면 null */
  reaction(): Reaction | null {
    if (this.mySlot < 0) return null;
    return reactionOf(this.tally.startT);
  }

  myChar(): ZodiacId | null {
    return this.mySlot >= 0 ? this.roster[this.mySlot].char : null;
  }

  // ───────────── 끝 판정 · 기록 ─────────────

  private checkEnd(now: number, t: number) {
    const entries = this.entries();
    const mine = this.mySlot >= 0 ? entries[this.mySlot] : null;
    const iFouled = mine?.status === 'foul';
    const allDone = entries.every((e) => e.status !== 'dnf');
    const first = Math.min(...entries.map((e) => e.timeMs ?? Infinity));
    let end = false;
    if (iFouled || allDone) {
      // 내가 실격이면 바로 끝 (실격 표시를 볼 시간만 준다)
      if (!this.endAt) this.endAt = now + (iFouled ? 1500 : 1200);
      end = now >= this.endAt;
    }
    // 끝 시각 (update 는 이 시각 뒤의 걸음을 돌리지 않는다)
    if (t >= END_AFTER_GO) end = true;
    if (Number.isFinite(first) && t >= first / 1000 + END_AFTER_FIRST) end = true;
    if (end) this.finish(rankResults(this.entries()));
  }

  private finish(results: RankedEntry[]) {
    if (this.results) return;
    this.results = results;
    this.onOver?.(results);
  }

  private submit(ms: number) {
    const char = this.myChar();
    if (!char) return;
    // 누름 기록을 서버(race-finish)가 그날 트랙에서 다시 달려 본다. 그날 고스트도 서버가 이 기록으로 남긴다
    const r = submitRun(this.api, { room: this.key, round: this.round, day: this.dailyDay, char, ms, presses: this.recorder.log() });
    this.record = r.record;
    this.dailySaved = r.dailySaved;
    this.ghostSaved = r.ghostSaved;
    this.missions = r.missions;
  }

  /** 이번 판의 내 고스트 (완주했을 때). 기록이 넘쳤거나 다시 달린 기록이 다르면 null */
  myGhost(ms: number): Ghost | null {
    const char = this.myChar();
    if (!char) return null;
    const g = this.recorder.build(this.dailyDay, char, ms);
    if (!g || replayGhost(g, this.obs).finishMs !== ms) return null;
    return g;
  }

  /** 실격한 뒤 흐른 시간 (ms). 실격이 아니면 0 */
  fouledFor(): number {
    return this.fouledAt ? serverNow() - this.fouledAt : 0;
  }

  private stopHiddenTick() {
    if (this.hiddenTick !== null) clearInterval(this.hiddenTick);
    this.hiddenTick = null;
  }

  dispose() {
    this.onOver = null;
    this.stopHiddenTick();
  }
}
