import { TURN_SECONDS } from '../src/game/data';
import { Match, type MatchSnapshot } from '../src/game/match';
import type { TankState } from '../src/game/types';
import { BACKUP_OVERDUE, HOST_OVERDUE, type LiveState, type SceneApi, type TurnRecord } from '../src/net/protocol';
import type { OnlineGame, SnapReply } from '../src/net/online';
import { gameOf } from '../src/net/trust';
import type { Room } from '../src/net/backend';

/** 판 기록에는 보낸 기기를 적지 않는다 */
const bare = ({ from: _from, ...r }: TurnRecord): TurnRecord => (void _from, r);

/** 한 발이 날아가고 다음 턴이 시작될 때까지 (초) */
export const FLY = 3;

/**
 * 그림 없는 장면: GameScene 의 온라인 턴 흐름(beginTurn · onRemoteTurn · updateRemote …)만 그대로 옮긴 것.
 * 동기화(net/online.ts)를 진짜 규칙으로 돌려 보는 시험(online-play.test.ts)이 쓴다. GameScene 의 그 부분을 고치면 여기도 고친다
 */
export class NetScene implements SceneApi {
  match: Match;
  phase: 'start' | 'aim' | 'ai' | 'remote' | 'fly' | 'over' = 'start';
  /** 화면을 가렸다 (그리기가 멈춘다) */
  hidden = false;
  /** 내 차례에 이만큼(초) 생각하고 쏜다. null = 가만히 있는다 */
  auto: number | null = 2;
  /** 이 기기의 시계가 가는 빠르기 (화면이 느린 기기는 턴 시간도 천천히 간다 — GameScene.update 의 dt 한도) */
  rate = 1;
  /** 한 발이 날아가고 다음 턴이 시작될 때까지 (초) */
  fly = FLY;
  /** 받은 기록을 걷고 겨누며 보여 주는 시간 (초): 그동안 이 턴은 아직 판 기록(fullLog)에 없다 */
  act = 0;
  private acting: { rec: TurnRecord; left: number } | null = null;
  clock = 0;
  /** 내 차례를 시작한 턴 번호들 */
  readonly aimed: number[] = [];
  loads = 0;
  timeLeft = 0;
  /** AI 가 쏘기까지 남은 시간 */
  private think = 0;
  private log: TurnRecord[] | null = [];
  private records = new Map<number, TurnRecord>();
  private early: TurnRecord[] = [];
  private wait = 0.5;
  /** 이어 하기: 판 상태를 불러온 뒤 첫 턴을 시작할 때의 지난 시간 */
  private resumed: number | null = null;
  private runs: number[] = [];
  private shown: number[] = [];

  constructor(
    private net: OnlineGame,
    room: Room,
    resume?: SnapReply,
  ) {
    const g = gameOf(room);
    this.match = new Match(g.setups, g.mapId, g.seed, g.options);
    if (resume) {
      this.put(resume.snap, resume.records, resume.log);
      this.resumed = resume.elapsed;
    }
    net.attach(this);
  }

  get matchState() {
    return this.match;
  }

  fullLog() {
    return this.log ? [...this.log] : null;
  }

  setConn() {}

  takeover(idx: number) {
    const t = this.match.tanks[idx];
    if (t && !t.ai) t.ai = 'normal';
  }

  private control(t: TankState): 'human' | 'ai' | 'remote' {
    if (t.ai) return this.net.isHost() ? 'ai' : 'remote';
    return t.idx === this.net.myIdx ? 'human' : 'remote';
  }

  /** 0.1초쯤마다 (GameScene.update) */
  step(real: number) {
    const dt = real * this.rate;
    if (this.hidden || this.phase === 'over' || this.net.frozen()) return;
    this.clock += dt;
    if (this.phase === 'start' || this.phase === 'fly') {
      this.wait -= dt;
      if (this.wait > 0) return;
      if (this.resumed === null) return this.nextTurn();
      this.beginTurn(Math.min(TURN_SECONDS - 3, this.resumed));
      this.resumed = null;
      return;
    }
    this.timeLeft -= dt;
    const t = this.match.cur;
    if (this.acting) {
      if ((this.acting.left -= dt) <= 0) this.play(this.acting.rec);
    } else if (this.phase === 'aim') {
      if (this.auto !== null && this.timeLeft <= TURN_SECONDS - this.auto) this.shoot();
      else if (this.timeLeft <= 0) this.shoot(null);
    } else if (this.phase === 'ai') {
      if ((this.think -= dt) <= 0) this.shoot();
    } else if (this.control(t) === 'ai' || (t.ai && this.timeLeft < -BACKUP_OVERDUE && this.net.isBackup())) {
      if (!this.shown.length) this.startAi();
      else {
        this.runs = [...this.shown];
        this.shoot(null);
      }
    } else if ((this.timeLeft < -HOST_OVERDUE && this.net.isHost()) || (this.timeLeft < -HOST_OVERDUE - BACKUP_OVERDUE && this.net.isBackup())) {
      const rec: TurnRecord = { turn: this.match.turn, runs: [...this.shown], input: null, facing: t.facing, used: [], usedAt: [] };
      this.records.set(rec.turn, rec);
      this.net.sendTurn(rec);
      this.finish(rec);
    }
  }

  private nextTurn() {
    if (this.match.over) return this.over();
    this.match.startTurn();
    if (this.match.over) return this.over();
    this.net.turnStarted(this.match);
    this.beginTurn(0);
  }

  private over() {
    this.phase = 'over';
    this.net.end();
  }

  private beginTurn(elapsed: number) {
    const t = this.match.cur;
    const { turn } = this.match;
    const own = this.control(t);
    const came = [this.records.get(turn), ...this.early.filter((r) => r.turn === turn)];
    this.early = this.early.filter((r) => r.turn > turn);
    const rec = came.find((r) => r && this.net.accepts(r, t.idx, !!t.ai, own !== 'remote'));
    if (rec) this.records.set(turn, rec);
    else this.records.delete(turn);
    this.timeLeft = TURN_SECONDS - elapsed;
    this.runs = [];
    this.shown = [];
    if (rec || own === 'remote') {
      this.phase = 'remote';
      if (rec) this.onRemoteTurn(rec);
    } else if (own === 'ai') this.startAi();
    else {
      this.phase = 'aim';
      this.aimed.push(turn);
      this.live();
    }
  }

  private startAi() {
    this.phase = 'ai';
    this.think = 1;
  }

  private live() {
    const t = this.match.cur;
    this.net.sendLive({ turn: this.match.turn, runs: [...this.runs], angle: t.angle, facing: t.facing, power: 0, charging: false, weapon: 0, itemSlot: null, used: [], usedAt: [] });
  }

  /** 내 차례에 걷는다 (부호 = 방향) */
  walk(n: number) {
    const dir = n > 0 ? 1 : -1;
    for (let i = 0; i < Math.abs(n); i++) {
      if (!this.match.moveStep(dir)) break;
      const last = this.runs.length - 1;
      if (last >= 0 && Math.sign(this.runs[last]) === dir) this.runs[last] += dir;
      else this.runs.push(dir);
    }
    this.match.cur.facing = dir;
    this.live();
  }

  /** 내 차례를 끝낸다: 처음 각도 그대로 쏘거나 넘긴다(null). 두 탱크 사이에 떨어져 턴마다 다른 곳을 판다 (한 발이 빠지면 판의 지문이 달라진다) */
  shoot(power: number | null = 28 + (this.match.turn % 6) * 3) {
    const t = this.match.cur;
    const rec: TurnRecord = { turn: this.match.turn, runs: [...this.runs], input: power === null ? null : { angle: t.angle, facing: t.facing, power, weapon: 0, itemSlot: null }, facing: t.facing, used: [], usedAt: [] };
    if (t.ai) rec.ai = 1;
    this.records.set(rec.turn, rec);
    this.net.sendTurn(rec);
    this.finish(rec);
  }

  /** 걸음은 이미 적용했다 */
  private finish(rec: TurnRecord) {
    const m = this.match;
    if (this.log?.length === rec.turn - 1) this.log.push(bare(rec));
    m.cur.facing = rec.facing;
    if (!m.cur.alive) m.checkWinner();
    else if (rec.input) m.fire(rec.input);
    else m.skipTurn();
    this.phase = 'fly';
    this.wait = this.fly;
    this.net.turnDone(m.turn, m.stateHash());
  }

  onRemoteLive(l: LiveState) {
    if (this.phase !== 'remote' || this.acting || l.turn !== this.match.turn || !this.fits(l.runs)) return;
    this.apply(l.runs);
  }

  onRemoteTurn(rec: TurnRecord) {
    const m = this.match;
    if (rec.turn < m.turn) return;
    if (rec.turn > m.turn || m.current < 0) {
      if (this.early.length < 32) this.early.push(rec);
      return;
    }
    const have = this.records.get(rec.turn);
    if (have ? have !== rec : !this.net.accepts(rec, m.cur.idx, !!m.cur.ai, this.control(m.cur) !== 'remote')) return;
    this.records.set(rec.turn, rec);
    if ((this.phase === 'aim' || this.phase === 'ai') && this.net.redraw(rec)) return;
    if (this.phase !== 'remote' || this.acting) return;
    if (!this.fits(rec.runs) && this.net.redraw(rec)) return;
    if (rec.ai) this.takeover(m.current);
    if (this.act > 0) this.acting = { rec, left: this.act };
    else this.play(rec);
  }

  private play(rec: TurnRecord) {
    this.acting = null;
    this.apply(rec.runs);
    this.finish(rec);
  }

  private flat = (runs: number[]) => runs.flatMap((n) => Array.from({ length: Math.abs(n) }, (): 1 | -1 => (n > 0 ? 1 : -1)));

  private fits(runs: number[]) {
    const steps = this.flat(runs);
    return this.flat(this.shown).every((s, i) => s === steps[i]);
  }

  private apply(runs: number[]) {
    for (const s of this.flat(runs).slice(this.flat(this.shown).length)) this.match.moveStep(s);
    this.shown = [...runs];
  }

  private put(snap: MatchSnapshot, records: TurnRecord[], log?: TurnRecord[]) {
    this.match = Match.fromSnapshot(snap);
    this.records = new Map(records.map((r) => [r.turn, r]));
    this.early = [];
    this.acting = null;
    this.log = log?.length === snap.turn - 1 ? log.map((r) => bare(r)) : null;
  }

  loadSnapshot(...[snap, records, elapsed, log]: Parameters<SceneApi['loadSnapshot']>) {
    this.loads++;
    this.put(snap, records, log);
    this.beginTurn(Math.min(TURN_SECONDS - 3, elapsed));
  }
}
