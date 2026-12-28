/**
 * 화면이 보는 상태. 서버가 진실이고 (30초마다 접속 확인 · 동작마다 답), 그 사이는 같은 규칙(advance)으로 미리 계산해 보여 준다.
 * 누른 동작은 먼저 이 기기에서 같은 규칙으로 적용해 바로 보여 주고(낙관적), 서버 답이 오면 그 값으로 맞춘다. 서버가 거절하면 서버 값으로 되돌린다.
 */
import { RuleError, advance, runAction, type ActionId, type IdleState } from '../../../../supabase/functions/_shared/idle/rules.ts';
import { ApiError, type IdleApi } from '../net/api';
import { MAX_MS, QUIET_MS, canBatch, mergeArgs } from './batch';

const copy = (s: IdleState): IdleState => JSON.parse(JSON.stringify(s));
const PING_MS = 30_000;
/** 서버에 보낼 동작 하나 (꾹 누른 것은 여럿이 하나로 모인다: done 이 그만큼) */
interface Job { action: ActionId; args: unknown[]; quiet: boolean; firstAt: number; lastAt: number; done: ((ok: boolean) => void)[] }

export interface StoreEvents {
  /** 상태가 바뀌었다 (동작 · 서버 답). 메뉴를 다시 그린다 */
  change(): void;
  /** 해피코인을 받았다 */
  coins(n: number): void;
  /** 거절 · 통신 문제 */
  fail(reason: string): void;
}

export class Store {
  /** 지금 보여 줄 상태 (미리 계산한 값) */
  cur: IdleState;
  sia = 0;
  /** 서버와 끊겼다 (접속 확인이 연달아 실패) */
  offline = false;
  /** 방금 부른 do 가 이 기기의 규칙을 지났는가 (서버 답을 기다리지 않고 바로 반짝일 때 본다) */
  accepted = false;
  private outbox: Job[] = [];
  private busy = false;
  private pumpTimer = 0;
  private waiting = 0;
  private fails = 0;
  private pingTimer = 0;

  constructor(private api: IdleApi, first: { state: IdleState; sia: number }, private ev: StoreEvents) {
    this.cur = first.state;
    this.sia = first.sia;
    document.addEventListener('visibilitychange', () => {
      // 화면을 내리면 모으던 것을 바로 보낸다 (기다리다 잃지 않게)
      if (document.hidden) { window.clearTimeout(this.pingTimer); this.pump(true); }
      else { void this.ping(); }
    });
    window.addEventListener('pagehide', () => this.pump(true));
    this.schedule();
  }
  now(): number { return this.api.now(); }
  /** 시간을 지금까지 흘린다 (화면이 프레임마다 부른다) */
  tick(): IdleState {
    advance(this.cur, this.api.now());
    return this.cur;
  }
  private schedule(): void {
    window.clearTimeout(this.pingTimer);
    // 화면을 내리면 접속 확인을 멈춘다 (1분 뒤부터 방치 보상)
    this.pingTimer = window.setTimeout(() => { if (!document.hidden) void this.ping(); }, PING_MS);
  }
  ping(): Promise<boolean> { return this.send('ping', [], true); }
  /** 동작 하나. 이 기기에서 먼저 적용하고 서버에 보낸다. 규칙이 바로 거절하면 false */
  do(action: ActionId, args: unknown[] = []): Promise<boolean> {
    const trial = copy(this.cur);
    this.accepted = false;
    try {
      runAction(trial, action, args, this.api.now());
    } catch (e) {
      if (e instanceof RuleError) { this.ev.fail(e.message); return Promise.resolve(false); }
      throw e;
    }
    this.accepted = true;
    this.cur = trial;
    this.ev.change();
    return this.send(action, args, false);
  }
  /**
   * 줄을 세운다. 한 번에 하나씩 차례로 보낸다. 꾹 눌러 이어진 같은 동작(훈련 · 강화 · 수련 · 유물)은 아직 안 보낸 맨 뒤 것에 합쳐
   * 서버 호출 한 번이 된다 (batch.ts): 마지막으로 누른 뒤 QUIET_MS, 길어도 MAX_MS 를 모으고, 뒤에 다른 동작이 서면 바로 보낸다.
   */
  private send(action: ActionId, args: unknown[], quiet: boolean): Promise<boolean> {
    const at = performance.now();
    const tail = this.outbox[this.outbox.length - 1];
    const merged = tail && !quiet && !tail.quiet && tail.action === action ? mergeArgs(action, tail.args, args) : null;
    const run = new Promise<boolean>((done) => {
      if (tail && merged) { tail.args = merged; tail.lastAt = at; tail.done.push(done); }
      else { this.waiting++; this.outbox.push({ action, args, quiet, firstAt: at, lastAt: at, done: [done] }); }
    });
    this.pump();
    return run;
  }
  /** 줄 맨 앞 것을 보낸다. now = 모으는 시간을 기다리지 않는다 */
  private pump(now = false): void {
    window.clearTimeout(this.pumpTimer);
    const job = this.outbox[0];
    if (this.busy || !job) return;
    if (!now && this.outbox.length === 1 && !job.quiet && canBatch(job.action)) {
      const t = performance.now();
      const wait = Math.min(job.lastAt + QUIET_MS, job.firstAt + MAX_MS) - t;
      if (wait > 0) { this.pumpTimer = window.setTimeout(() => this.pump(), wait); return; }
    }
    this.outbox.shift();
    this.busy = true;
    void this.call(job.action, job.args, job.quiet).then((ok) => {
      this.busy = false;
      for (const done of job.done) done(ok);
      this.pump();
    });
  }
  private async call(action: ActionId, args: unknown[], quiet: boolean): Promise<boolean> {
    try {
      const r = await this.api.act(action, args);
      this.waiting--;
      this.fails = 0;
      this.offline = false;
      this.sia = r.sia;
      // 줄 선 동작이 남아 있으면 그것까지 적용된 답이 올 때 맞춘다 (중간 값으로 화면이 되돌아가지 않게)
      if (this.waiting === 0) this.cur = r.state;
      if (r.paid > 0) this.ev.coins(r.paid);
      this.ev.change();
      return true;
    } catch (e) {
      this.waiting--;
      if (e instanceof ApiError) {
        if (!quiet || e.message === 'need login' || e.message === 'game closed') this.ev.fail(e.message);
        // 서버 값으로 되돌린다
        if (!quiet) void this.ping();
      } else {
        this.fails++;
        if (this.fails >= 2) this.offline = true;
        if (!quiet) { this.ev.fail('network'); void this.ping(); }
        else this.ev.change();
      }
      return false;
    } finally {
      this.schedule();
    }
  }
}
