import type { MatchResult, MatchSetup, RecordOutcome } from '../match/game';
import type { SaveResult, VolleyApi } from './api';
import { isLockedError } from '../game/unlock';
import type { Part } from '../../../../supabase/functions/_shared/volleyball/verify.ts';

/**
 * 내 몫을 올린 뒤 '기다리는 중'이면, 이 간격으로 기록됐는지 물어본다 (합 12초).
 * 두 기기가 거의 같은 때에 올리므로 대개 첫 물음에서 끝난다.
 */
export const SETTLE_WAITS_MS = [1500, 2500, 8000] as const;
export const SETTLE_AFTER_MS = SETTLE_WAITS_MS.reduce((a, b) => a + b, 0);
/** AI 대전 서버(056)의 최소 경기 시간과 같은 값 (tests/sql.test.ts 가 대조한다) */
export const MIN_MATCH_MS = 15000;
/** 경기에 들어가는(join) 요청이 통신 실패면 이만큼 뒤에 한 번 더 */
export const BEGIN_RETRY_MS = 2500;
/** 내 몫 올리기가 통신 실패(서버가 답하지 않음)면 이만큼씩 쉬고 다시 보낸다. 그래도 안 되면 기기에 적어 두고 다음에 보낸다 */
export const REPORT_RETRY_MS = [1500, 2000] as const;
/** 기록을 기다리는 경기를 기억해 두는 시간 (서버는 3시간이 지난 경기를 지운다) */
export const PENDING_KEEP_MS = 2 * 60 * 60 * 1000;
/** 못 올린 몫(큰 기록)을 기기에 적어 두는 경기 수 */
export const PENDING_PARTS_MAX = 3;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// ---------- 기록을 기다리는 경기 (페이지를 떠나도 다음에 확정할 수 있게 적어 둔다) ----------

export interface PendingEntry {
  id: string;
  at: number;
  /** 올리지 못한 내 몫: 다음에 이것부터 다시 보낸다 */
  part?: Part;
}

export interface PendingStore {
  load(): PendingEntry[];
  save(list: PendingEntry[]): void;
}

const isPart = (v: unknown) => !!v && typeof v === 'object' && ((v as Part).side === 0 || (v as Part).side === 1) && Array.isArray((v as Part).pk);

/** 브라우저 저장소(localStorage)에 사용자별로 적어 둔다 */
export function pendingStore(uid: string): PendingStore {
  const key = `siavolley:pending2:${uid}`;
  return {
    load() {
      try {
        const v = JSON.parse(localStorage.getItem(key) ?? '[]') as unknown;
        if (!Array.isArray(v)) return [];
        return v
          .filter((e): e is PendingEntry => !!e && typeof (e as PendingEntry).id === 'string' && Number.isFinite((e as PendingEntry).at))
          .map((e) => (e.part === undefined || isPart(e.part) ? e : { id: e.id, at: e.at }))
          .slice(-20);
      } catch {
        return [];
      }
    },
    save(list) {
      // 큰 기록(몫)은 최근 몇 개만 남긴다
      let parts = 0;
      const trimmed = list
        .slice(-20)
        .reverse()
        .map((e) => (e.part && ++parts > PENDING_PARTS_MAX ? { id: e.id, at: e.at } : e))
        .reverse();
      try {
        if (trimmed.length) localStorage.setItem(key, JSON.stringify(trimmed));
        else localStorage.removeItem(key);
      } catch {
        // 저장소가 가득 찼으면 몫 없이라도 적는다
        try {
          localStorage.setItem(key, JSON.stringify(trimmed.map((e) => ({ id: e.id, at: e.at }))));
        } catch {
          /* 저장 못 해도 계속 */
        }
      }
    },
  };
}

function addPending(store: PendingStore | null, id: string, now: number, part?: Part) {
  if (!store) return;
  const list = store.load().filter((e) => e.id !== id);
  list.push(part ? { id, at: now, part } : { id, at: now });
  store.save(list);
}
function removePending(store: PendingStore | null, id: string) {
  if (!store) return;
  const list = store.load();
  if (list.some((e) => e.id === id)) store.save(list.filter((e) => e.id !== id));
}

/**
 * 지난번에 기록을 확인하지 못하고 떠난 경기를 다시 본다 (로비에 들어올 때 한 번).
 * 올리지 못한 몫이 있으면 그것부터 보낸다 (내가 나간 경기의 '나갔다' 알림도 이렇게 늦게 닿을 수 있다). → 이번에 끝난(기록 · 무효) 경기 수
 */
export async function settlePending(api: VolleyApi, store: PendingStore, now = Date.now()): Promise<number> {
  if (api.kind === 'local') return 0;
  const all = store.load();
  const list = all.filter((e) => now - e.at < PENDING_KEEP_MS);
  let settled = 0;
  const keep: PendingEntry[] = [];
  for (const e of list) {
    let r: SaveResult;
    try {
      r = e.part ? await api.submit(e.id, e.part) : await api.settle(e.id);
    } catch {
      keep.push(e);
      continue;
    }
    if (r.status === 'done' || r.status === 'void') settled++;
    // 몫이 닿았다: 다음에는 기록됐는지만 물어본다
    else if (r.status === 'waiting') keep.push({ id: e.id, at: e.at });
    // 통신이 또 안 됐으면 다음에 다시, 서버가 거절했으면(너무 늦음 등) 지운다
    else if (!r.code) keep.push(e);
  }
  // 서버를 기다리는 사이 새로 적힌 경기(방금 끝난 경기의 못 보낸 몫 등)는 지우지 않고 합친다
  const added = store.load().filter((e) => !all.some((a) => a.id === e.id));
  store.save([...keep, ...added]);
  return settled;
}

export interface RecorderOptions {
  /** 지금 시각 (ms). 테스트에서 바꿔 끼운다 */
  now?: () => number;
  /** 기록을 기다리는 경기를 적어 둘 곳 (없으면 적지 않는다) */
  store?: PendingStore | null;
  /** 방장: 경기를 서버에 열 때 거절된 까닭 (VolleyRoom.openErrorOf) */
  openError?: string;
}

/**
 * 온라인 한 경기의 결과 저장 (서버가 다시 돌려 보는 방식, supabase/migrations/186_volleyball_verify.sql · volleyball-finish).
 * - 방장은 경기를 열 때(VolleyRoom.start → api.open) 받은 경기 id 를 setup.matchId 로 받는다.
 * - 상대는 경기 시작 때 api.join 으로 그 경기에 들어간다 (내가 그 경기의 상대라는 것을 서버가 확인).
 * - 끝나면(내가 나간 경우도) finish(결과, 내 몫)가 몫을 올리고, 기다리는 중이면 기록됐는지 물어본다.
 * 실패해도 경기 화면은 그대로 진행한다 (결과 화면에 '기록을 올리지 못했어요'만).
 */
export class MatchRecorder {
  private matchId: Promise<string | null>;
  private now: () => number;
  private store: PendingStore | null;
  /** 서버가 '같은 상대와 하루 30판'을 채웠다고 거절했는가 */
  private limit = false;
  /** 잠긴 캐릭터(안 연 고양이)라서 서버가 시작을 거절했다 */
  private locked = false;

  constructor(
    private api: VolleyApi,
    private setup: MatchSetup,
    opts: RecorderOptions = {},
  ) {
    this.now = opts.now ?? (() => Date.now());
    this.store = opts.store ?? null;
    const me = setup.mySide;
    const opp = setup.fighters[me === 0 ? 1 : 0];
    const seen = (err: string | undefined) => {
      if (!err) return;
      if (/daily limit/.test(err)) this.limit = true;
      if (isLockedError(err)) this.locked = true;
    };
    if (api.kind === 'local' || !opp.id || !setup.matchId) {
      seen(opts.openError);
      this.matchId = Promise.resolve(null);
    } else if (me === 0) {
      this.matchId = Promise.resolve(setup.matchId);
    } else {
      const id = setup.matchId;
      this.matchId = (async () => {
        const call = () => api.join(id, setup.fighters[me].char).catch(() => null);
        let r = await call();
        // 통신 실패(답 없음)면 잠깐 뒤 한 번 더 (못 들어가면 이 경기는 기록되지 않는다)
        if (!r) {
          await sleep(BEGIN_RETRY_MS);
          r = await call();
        }
        if (r && 'error' in r) {
          seen(r.error);
          return null;
        }
        return r ? id : null;
      })().catch(() => null);
    }
  }

  /** 경기가 끝났다 (내가 나간 경우도): 내 몫을 올리고 기록을 기다린다 */
  async finish(result: Pick<MatchResult, 'reason' | 'leaver'>, part: Part | null): Promise<RecordOutcome> {
    const api = this.api;
    if (api.kind === 'local') return { state: 'none' };
    // 내가 나갔다고 서버에 알리는 몫만 '나간 경기' (알리지 않은 몫은 다른 경기처럼 결과를 기다린다)
    const iLeft = result.reason === 'leave' && result.leaver === this.setup.mySide && part?.left != null;
    try {
      const id = await this.matchId;
      if (this.limit) return { state: 'limit' };
      if (this.locked) return { state: 'locked' };
      if (!id || !part) return { state: iLeft ? 'left' : 'failed' };
      const submit = () => api.submit(id, part).catch((): SaveResult => ({ status: 'error' }));
      let r: SaveResult = await submit();
      // 통신 실패(code 없음): 조금 쉬고 다시. 그래도 안 되면 몫을 기기에 적어 두고 다음에 로비에서 보낸다
      for (let i = 0; i < REPORT_RETRY_MS.length && r.status === 'error' && !r.code; i++) {
        await sleep(REPORT_RETRY_MS[i]);
        r = await submit();
      }
      if (r.status === 'error' && !r.code) {
        addPending(this.store, id, this.now(), part);
        return { state: iLeft ? 'left' : 'failed' };
      }
      // 여기서 페이지를 떠나도 다음에 확인할 수 있게 적어 둔다
      if (r.status === 'waiting') addPending(this.store, id, this.now());
      // 상대 몫을 기다린다 (내가 나간 경기는 기다리지 않는다: 남은 사람이 끝까지 하는 중이다)
      for (const ms of iLeft ? [] : SETTLE_WAITS_MS) {
        if (r.status !== 'waiting') break;
        await sleep(ms);
        r = await api.settle(id);
      }
      if (r.status === 'done' || r.status === 'void') removePending(this.store, id);
      if (iLeft) return { state: 'left' };
      if (r.status === 'done') return { state: 'saved', wins: r.wins, losses: r.losses };
      if (r.status === 'void') return { state: 'void', ...(await api.myRecord().catch(() => null)) };
      if (r.status === 'waiting') return { state: 'waiting' };
      return { state: 'failed' };
    } catch {
      return { state: 'failed' };
    }
  }
}
