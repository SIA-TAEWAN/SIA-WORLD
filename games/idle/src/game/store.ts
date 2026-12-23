/**
 * 화면이 보는 상태. 서버가 진실이고 (30초마다 접속 확인 · 동작마다 답), 그 사이는 같은 규칙(advance)으로 미리 계산해 보여 준다.
 * 누른 동작은 먼저 이 기기에서 같은 규칙으로 적용해 바로 보여 주고(낙관적), 서버 답이 오면 그 값으로 맞춘다. 서버가 거절하면 서버 값으로 되돌린다.
 */
import { RuleError, advance, runAction, type ActionId, type IdleState } from '../../../../supabase/functions/_shared/idle/rules.ts';
import { ApiError, type IdleApi } from '../net/api';

const copy = (s: IdleState): IdleState => JSON.parse(JSON.stringify(s));
const PING_MS = 30_000;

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
  private queue: Promise<void> = Promise.resolve();
  private waiting = 0;
  private fails = 0;
  private pingTimer = 0;

  constructor(private api: IdleApi, first: { state: IdleState; sia: number }, private ev: StoreEvents) {
    this.cur = first.state;
    this.sia = first.sia;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) window.clearTimeout(this.pingTimer);
      else { void this.ping(); }
    });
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
    try {
      runAction(trial, action, args, this.api.now());
    } catch (e) {
      if (e instanceof RuleError) { this.ev.fail(e.message); return Promise.resolve(false); }
      throw e;
    }
    this.cur = trial;
    this.ev.change();
    return this.send(action, args, false);
  }
  private send(action: ActionId, args: unknown[], quiet: boolean): Promise<boolean> {
    this.waiting++;
    const run = this.queue.then(async () => {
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
    });
    this.queue = run.then(() => undefined);
    return run;
  }
}
