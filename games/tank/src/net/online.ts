import type { Match, MatchSnapshot } from '../game/match';
import { MAX_TURNS } from '../game/replay';
import type { MatchStatus, NetMsg, Room } from './backend';
import { BACKUP_OVERDUE, type LiveState, type NetHooks, type SceneApi, type TurnRecord } from './protocol';
import type { RoomSession } from './room';
import { Book, SKIP_MS, checkerOf, cleanLive, cleanTurn, sameTurn, type Checked, type Checker } from './trust';

export const DISCONNECT_GRACE = 30;
/** 화면을 이만큼 넘게 가리면 자리 비움(away)으로 알리고, 돌아오면 판 상태를 다시 받는다 */
export const AWAY_AFTER_MS = 2000;
/** 판 상태를 청할 때 되풀이하는 간격 */
const ASK_EVERY_MS = 1500;
/** 돌아온 기기가 다른 기기의 답을 한 번에 기다리는 시간. 그래도 답이 없으면 서버의 답을 본다 */
const ASK_MS = 4000;
/** 화면을 보고 있는 다른 기기가 있으면, 서버가 아직 열린 판이라고 해도 이만큼은 그 기기의 답을 기다린다 (그 기기의 판이 앞서 있다) */
const ASK_ACTIVE_MS = 8000;
/** 다른 기기도 서버도 답하지 않으면 이만큼 뒤에 그만둔다 (방 채널이 끊겨 있는 동안은 세지 않는다) */
const GIVE_UP_MS = 30_000;
/** 같은 때에 돌아온 기기들의 물음을 이만큼 들어 본 뒤에 누가 이어 갈지 정한다 (저마다 ASK_EVERY_MS 마다 묻는다) */
const GATHER_MS = ASK_EVERY_MS + 200;
/** 이만큼 안에 또 물은 기기는 아직 묻고 있는 것으로 본다 (이어 가며 묻는 requestSnap 은 이보다 뜸하다) */
const ASKING_MS = ASK_EVERY_MS + 900;
/** 상대의 결과만 와 있는 판(claimed)을 이어 가도 되는, 판을 놓친 시간 (trusts) */
const CLAIM_TRUST_MS = 60_000;
/** 화면을 보고 있는데 0.5초마다 도는 확인이 이만큼 멈췄으면 기기가 잠들었다 깬 것이다 → 돌아온 것처럼 다시 맞춘다 */
const FROZEN_MS = 10_000;
/** 그 확인이 이만큼 멈췄으면 그동안 온 말은 이제야 들린다 (sentSince) */
const NAP_MS = 3000;
/** 잠든 사이에 온 말은 깨어난 뒤 첫말부터 이 안에 몰려 들린다 */
const BURST_MS = 1000;
/** 통신이 늦게 살아나 그 첫말이 이만큼까지 늦을 수 있다. 판을 다시 받는 중이면(rejoin) 답이 올 때까지, 길어야 WAKE_MS */
const LATE_MS = 3000;
const WAKE_MS = 10_000;
/** 다른 기기는 이미 지나간 턴의 기록을 이만큼은 기다려 본다 (checkMissing) */
const MISSED_MS = 2000;
/** 내 기록을 보낸 뒤 이만큼 안에 기준 기기가 그 턴을 돌렸다는 소식이 없으면 다시 보낸다 (resend) · 이어 가며 둔 것은 이 수까지만 기억한다 (기준 기기가 멈춰 있으면 소식이 끝내 없다) */
const RESEND_MS = 3000;
const RESEND_MAX = 3;
/** 이어 가며 판 상태를 청했을 때(requestSnap) 이만큼 안에 온 답만 본다. 그 밖의 것은 청하지 않은 답이다 */
const ANSWER_MS = 5000;
/** 이만큼 아무 말도 듣지 못하다 다시 이어졌으면, 그 사이 내 탱크를 AI 가 넘겨받았을 수 있다 (통신 지연 몫 5초를 뺐다) */
const OUT_MS = (DISCONNECT_GRACE - 5) * 1000;
/** 다시 이어졌다는 소식보다 이만큼까지는 먼저 새 연결의 말이 들릴 수 있다 (cameBack) */
const BACK_MS = 10_000;
/** 다른 기기는 이 기기보다 이만큼 앞서 판을 시작했을 수 있다 (게임 화면을 불러오는 시간의 차이) */
const LOAD_SLACK_MS = 10_000;
/** 닿았을 내 기록이 없던 일이 되는 것을 한 판에 몇 번까지 받아 주나 (net/trust.ts) */
const UNDO_MAX = 2;

export interface HostView {
  me: string;
  /** 내 화면이 가려져 있는가 */
  meAway: boolean;
  present: ReadonlySet<string>;
  away: ReadonlySet<string>;
  taken: ReadonlySet<string>;
}

/**
 * 기준 기기 후보를 순서대로 (첫째 = 기준 기기, 둘째 = 기준 기기가 멈췄을 때 대신할 기기).
 * 접속해 있고 화면을 보고 있는 기기만 고른다. 모두 화면을 가렸으면 접속해 있는 기기 중에서.
 */
export function hostCandidates(order: readonly string[], v: HostView): string[] {
  const live = order.filter((id) => !v.taken.has(id) && (id === v.me || v.present.has(id)));
  const active = live.filter((id) => !(id === v.me ? v.meAway : v.away.has(id)));
  if (active.length) return active;
  return live.length ? live : [v.me];
}

/** 자리를 비우거나 끊긴 기기는 순서 맨 뒤로 (돌아와도 기준 기기 자리를 다시 빼앗지 않게) */
export function demote(order: readonly string[], id: string): string[] {
  if (!order.includes(id) || order[order.length - 1] === id) return [...order];
  return [...order.filter((x) => x !== id), id];
}

/** 다른 기기가 보낸 순서를 받아들인다 (모르는 사람은 빼고, 빠진 사람은 뒤에 붙인다) */
export function adoptOrder(mine: readonly string[], theirs: unknown): string[] {
  if (!Array.isArray(theirs)) return [...mine];
  const known = new Set(mine);
  const out = [...new Set(theirs.filter((x): x is string => typeof x === 'string' && known.has(x)))];
  for (const id of mine) if (!out.includes(id)) out.push(id);
  return out;
}

/** 이어 갈 판 상태 (이 기기가 기록을 다시 돌려 확인한 것 — net/trust.ts) */
export interface SnapReply {
  snap: MatchSnapshot;
  /** 그 턴(snap.turn)부터 이미 둔 기록 (빠짐없이 이어지는 데까지) */
  records: TurnRecord[];
  elapsed: number;
  /** 판 처음부터 snap.turn 앞까지의 턴 기록 (판 끝에 tank-finish 로 보낸다) */
  log?: TurnRecord[];
}

/** 판 상태를 청한 결과: 받은 판 상태 · keep = 내 화면이 이미 거기까지 갔다 (그대로 이어 간다) · 거절(내 탱크를 AI 가 넘겨받았다) · 답 없음 · lead = 같은 때에 돌아온 기기들 가운데 내가 이어 간다 */
type Asked = SnapReply | 'keep' | 'denied' | 'timeout' | 'lead';

/** 서버 말로는 이 판을 이어 갈 수 없다 (이미 끝났다 · 내가 낀 판이 아니다). null = 다른 기기도 서버도 끝내 답하지 않았다 */
export type OverStatus = Exclude<MatchStatus, 'open'> | null;

/**
 * 온라인 대전 한 판의 동기화.
 * - 턴마다 이동 기록·발사 입력만 주고받고, 모든 기기가 같은 물리로 계산한다.
 * - 기준 기기(host)는 턴 결과 지문을 보내고, 다른 기기는 자기 지문과 다르면 전체 상태를 받아 맞춘다.
 * - 접속이 끊기면 30초 기다린 뒤 기준 기기가 그 탱크를 AI로 넘긴다.
 * - 화면을 가린 기기(다른 탭·창 내리기)는 Phaser가 멈추므로 자리 비움(away)으로 알리고 기준 기기에서 빠진다.
 *   자리를 비우거나 끊긴 기기는 순서 맨 뒤로 가고, 돌아오면 판 상태를 다시 받은 뒤에야 움직인다.
 * - sync·snap·takeover·AI 턴 기록은 기준 기기(또는 바뀌는 순간의 다음 후보)가 보낸 것만 받는다.
 * - 방송은 꾸밀 수 있다 (판 하나를 상대 기기의 말만으로 이어 간다): 받은 말만으로 내 판이 바뀌지 않는다 (net/trust.ts).
 *   내 차례는 방송이 대신하지 못하고(accepts), 판 상태는 청한 것만 · 기록을 이 기기가 다시 돌려 맞을 때만 받으며(snap · adopt),
 *   'AI 가 내 탱크를 넘겨받았다'는 말은 내 연결이 정말 그만큼 끊겼을 때만 듣는다(mayBeTaken).
 *
 * 비웠다 돌아온 기기 (rejoin — 화면을 가렸다 · 연결이 끊겼다 · 기기가 잠들었다): 가진 상태로 먼저 움직이지 않는다.
 *   ① 방의 다른 기기에게 판 상태를 청한다. 기준 기기가 답하고, 보고 있는 기기가 하나도 없으면 가장 앞선 기기가(leads), 판이 이미 끝났으면 끝까지 본 기기가(ended) 답한다.
 *   ② 아무도 답하지 않으면 서버에 묻는다 (status = tank_match_status). 아직 열려 있는 판일 때만 가진 상태로 이어 가고, 끝난 판이면 결과를 보내지 않고 그만둔다 (whenOver):
 *      끝난 판을 이어서 끝내면 다른 결과가 되고, 그러면 제대로 끝낸 사람의 판까지 기록되지 않는다 (disputed).
 * - 방 채널이 끊겨 있는 동안(lost)은 판을 멈추고 남의 탱크를 AI 로 넘기지도 않는다: 끊긴 것은 나인데 내 접속 목록에서는 남이 나간 것으로 보인다.
 * - 판이 끝난 기기는 끝을 못 본 기기에게 답하려고 판 메시지를 계속 듣는다 (end). 모두 끝까지 봤거나(whenAllDone) 화면이 정한 시간이 지나면 dispose 한다.
 * - done · snap 의 end · snapreq 의 at 은 예전 기기가 모르면 그냥 지나친다 — 그래서 CLIENT_VERSION 은 그대로다.
 */
export class OnlineGame implements NetHooks {
  readonly myIdx: number;
  readonly gameNo: number;
  private ids: string[];
  private hostOrder: string[];
  private scene: SceneApi | null = null;
  private records = new Map<number, TurnRecord>();
  private myHashes = new Map<number, string>();
  private hostHashes = new Map<number, string>();
  private lastSnap: { snap: MatchSnapshot; at: number } | null = null;
  private takenOver = new Set<string>();
  private goneAt = new Map<string, number>();
  private lastSnapReq = 0;
  /** 마지막으로 청한 뒤에 답을 확인해 본 기기 (답 하나마다 판을 처음부터 다시 돌리므로, 한 번 청할 때 기기마다 하나만 본다) */
  private answered = new Set<string>();
  /** 마지막으로 판 상태를 청한 뒤에 오간 턴 기록 (받을 판 상태에 아직 안 들어 있을 수 있다 — adopt). 답이 겹쳐 두 번 올 수 있어, 다음에 청할 때만 비운다 */
  private fresh: TurnRecord[] = [];
  /** 이 기기가 보고 들은 것 (받은 답이 그것과 맞는지 본다) */
  private book: Book;
  /** 닿았을 내 기록이 없던 일이 되는 것을 앞으로 몇 번 받아 주나 */
  private undo = UNDO_MAX;
  /** 이미 확인한 답에서 받은 기록 */
  private checked = new WeakSet<TurnRecord>();
  /** 그때의 기준 기기가 보낸 기록: 내가 기준 기기가 된 뒤에도, 이미 지나간 AI 턴이면 그대로 쓴다 */
  private byHost = new WeakSet<TurnRecord>();
  /** 방 채널에서 마지막으로 판 소식을 들은 때 · 방금 끝난 침묵 (끊겨 있는 동안에는 아무것도 듣지 못한다 — cameBack) */
  private heardAt = Date.now();
  private quiet = { from: 0, to: 0 };
  /** 내 탱크를 AI 가 넘겨받을 만큼 오래 끊겼다가 돌아왔고, 아직 판을 다시 받지 못했다 */
  private wasOut = false;
  /** 새로고침해서 아는 것이 없다: 판을 처음 받는 중 (resume) */
  private blank = false;
  private timer: ReturnType<typeof setInterval>;
  private off: (() => void)[] = [];
  /** 판 메시지 듣기: 판이 끝난 뒤(end)에도 남는다. dispose 가 끊는다 */
  private offMsg: () => void;
  private waitingSnap: ((r: Asked) => void) | null = null;
  /** 지난번에 화면을 보고 있던(접속 + away 아님) 다른 기기 */
  private wasActive: Set<string>;
  /** 내 화면이 가려져 있다고 알렸는가 */
  private away = false;
  private hiddenAt = 0;
  /** 지금 화면이 가려져 있는가 (visibilitychange 로 받은 마지막 값) */
  private hidden = false;
  private awayTimer: ReturnType<typeof setTimeout> | null = null;
  /** 돌아와서 판 상태를 다시 받는 중 (그동안 화면 진행·전송을 멈춘다) */
  private resyncing = false;
  /** 다시 맞추는 까닭이 정말 비웠다 돌아온 것인가 (새로고침도). 아니면 끝났다는 말을 듣고 받는 것이다 (back) */
  private wasAway = true;
  /** 이번에 처음 청한 때 (fresh 를 비운 때) */
  private askedAt = 0;
  /** 서버가 이 판은 이어 가도 된다고 했다 (이번에 돌아온 뒤) */
  private goesOn = false;
  /** 나처럼 판 상태를 청하고 있는 다른 기기: 아는 곳(progress) · 마지막으로 청한 때 · 거듭 청하기 시작한 때 */
  private askers = new Map<string, { at: number; t: number; since: number }>();
  /** 방 채널이 끊겨 있다 (다시 이어지기를 기다리는 중) */
  private lost = false;
  /** 장면을 띄우기 전에 연결이 끊겼다 이어졌다 (그사이의 기록을 놓쳤을 수 있다) */
  private missed = false;
  /** 마지막으로 판을 제대로 따라가던 때 */
  private syncedAt = Date.now();
  /** 이 기기가 마지막으로 깨어 있던 때 (0.5초마다) · 방금 끝난 잠 (타이머가 멈춰 있던 동안: 잠든 때 → 깨어난 때, first = 그 뒤 첫말을 들은 때) */
  private tickAt = Date.now();
  private nap = { from: 0, to: 0, first: 0 };
  /** 내 탱크 위에 붙인 표시 */
  private label: string | null = null;
  /** 다른 기기는 이미 둔 턴의 기록이 나에게 없는 것을 본 때 (0 = 그런 일 없음) */
  private missingAt = 0;
  /** 내가 보냈지만 기준 기기가 그 턴을 돌렸다고 하지 않은 기록 (먼저 둔 것부터) · 마지막으로 보낸 때 */
  private unheard: TurnRecord[] = [];
  private toldAt = 0;
  /** 판을 끝까지 본 다른 기기가 있는데 나는 아직이다 */
  private endSeen = false;
  private kicked = false;
  private disposed = false;
  private onKicked: (() => void) | null = null;
  private over: { st: OverStatus } | null = null;
  private onOver: ((st: OverStatus) => void) | null = null;
  /** 이 기기에서 판이 끝났다 (log = 처음부터의 턴 기록) */
  private ended: { log: TurnRecord[] | null } | null = null;
  /** 판을 끝까지 봤다고 알린 다른 기기 */
  private doneFrom = new Set<string>();
  private onAllDone: (() => void) | null = null;
  desyncs = 0;

  constructor(
    private session: RoomSession,
    room: Room,
    private me: string,
    /** 이 판이 서버에서 지금 어떻게 됐나 (Backend.matchStatus — 답을 받지 못했으면 null) */
    private status: () => Promise<MatchStatus | null>,
    /** 받은 답을 확인하는 방법 (시험에서만 바꾼다) */
    private check: Checker = checkerOf(room),
  ) {
    this.book = new Book(me, Date.now() - LOAD_SLACK_MS, () => this.scene?.clock ?? 0);
    this.ids = room.players.map((p) => p.id);
    this.myIdx = this.ids.indexOf(me);
    this.gameNo = room.game_no;
    this.hostOrder = [...new Set([room.host_id ?? this.ids[0], ...this.ids])];
    this.offMsg = session.on((m) => this.onMsg(m));
    this.off.push(session.onPresence(() => this.onPresence()));
    // 연결이 끊겼다 이어지면 남들은 나를 순서 뒤로 보냈다 → 돌아온 것처럼 다시 맞춘다
    this.off.push(session.onReconnect(() => this.onReconnect()));
    this.timer = setInterval(() => this.tick(), 500);
    this.wasActive = this.activeIds();
    if (typeof document !== 'undefined') {
      const onVis = () => this.onVisibility(document.hidden);
      document.addEventListener('visibilitychange', onVis);
      this.off.push(() => document.removeEventListener('visibilitychange', onVis));
      // 화면을 가린 채로 시작했으면(새로고침 직후 다른 탭) 바로 자리 비움 준비
      if (document.hidden) this.onVisibility(true);
    }
  }

  /** 이 기기가 이 판에서 할 일이 끝났다 (치웠다 · AI 가 넘겨받았다 · 서버가 끝난 판이라고 했다 · 끝까지 봤다) */
  private get gone(): boolean {
    return this.disposed || this.kicked || !!this.over || !!this.ended;
  }

  /** 지금 기준 기기인가 (끊기거나 화면을 가리면 다음 사람이 이어받는다) */
  isHost(): boolean {
    return this.currentHost() === this.me;
  }

  /** 기준 기기가 멈췄을 때 대신 턴을 넘길 기기인가 (후보 둘째) */
  isBackup(): boolean {
    return this.candidates()[1] === this.me;
  }

  /** 판 상태를 다시 받는 중이거나 방 채널이 끊겨 있으면 게임 화면은 진행하지 않는다 */
  frozen(): boolean {
    return this.resyncing || this.lost || this.gone;
  }

  /** 기준 기기만 보내는 것(sync·snap·takeover·AI 턴)을 믿을 수 있는 보낸 사람인가 */
  trusted(from?: string): boolean {
    // 보낸 사람이 없는 메시지는 기준 기기 것으로 보지 않는다
    if (typeof from !== 'string') return false;
    const c = this.candidates();
    // 기준 기기가 바뀌는 순간이나 대신 넘길 때는 둘째 후보가 보낸 것도 받는다
    return from === c[0] || from === c[1];
  }

  /** 남이 두는 턴의 기록을 보낸 기기가 맞는가 */
  private turnFrom(from: string | undefined, idx: number, ai: boolean, skip: boolean): boolean {
    if (typeof from !== 'string') return false;
    const owner = this.ids[idx];
    if (!ai && owner !== undefined && from === owner) return true;
    // 시간 초과로 넘긴 사람 탱크의 턴 · AI 탱크의 턴: 기준 기기(또는 대신 넘기는 다음 후보)만
    return (ai || skip) && this.trusted(from);
  }

  accepts(rec: TurnRecord, idx: number, ai: boolean, mine: boolean): boolean {
    const ok =
      this.checked.has(rec) ||
      // AI 가 두었다는 기록은 그 탱크를 AI 가 넘겨받은 것을 이미 알 때만: 꾸민 표시 하나로 남의 탱크가 AI 의 것이 되지 않게 (화면은 그 표시를 보고 넘긴다)
      (!mine ? (ai || !rec.ai) && this.turnFrom(rec.from, idx, ai, rec.input === null)
      : ai ? this.byHost.has(rec)
      : (rec.from === this.me || this.trusted(rec.from)) && this.book.passed(rec, Date.now()));
    // 남에게 답할 때 싣는 기록도 내 판에 쓴 것과 같게 (먼저 온 꾸민 기록이 남아 있지 않게)
    if (ok) {
      this.records.set(rec.turn, rec);
      if (!this.checked.has(rec) && rec.from !== this.me) this.book.use(rec, Date.now());
    } else if (this.records.get(rec.turn) === rec) this.records.delete(rec.turn);
    return ok;
  }

  redraw(rec: TurnRecord): boolean {
    const s = this.lastSnap;
    if (!this.scene || s?.snap.turn !== rec.turn) return false;
    this.load({ snap: s.snap, records: [rec], elapsed: (Date.now() - s.at) / 1000, log: this.scene.fullLog()?.filter((x) => x.turn < rec.turn) });
    return true;
  }

  private candidates(): string[] {
    return hostCandidates(this.hostOrder, { me: this.me, meAway: this.away, present: this.session.present, away: this.session.away, taken: this.takenOver });
  }

  private currentHost(): string {
    return this.candidates()[0];
  }

  private activeIds(): Set<string> {
    return new Set(this.ids.filter((id) => id !== this.me && this.session.present.has(id) && !this.session.away.has(id)));
  }

  /** 아직 사람이 두는 다른 자리 (AI 가 넘겨받은 자리는 뺀다) */
  private others(): string[] {
    return this.ids.filter((id) => id !== this.me && !this.takenOver.has(id));
  }

  private onPresence() {
    // 화면을 가렸거나 끊긴 기기는 순서 맨 뒤로
    const now = this.activeIds();
    for (const id of this.wasActive) if (!now.has(id)) this.hostOrder = demote(this.hostOrder, id);
    this.wasActive = now;
    this.tick();
  }

  /** 화면이 가려지면 잠시 뒤 자리 비움으로 알리고, 돌아오면 판 상태를 다시 받는다 */
  private onVisibility(hidden: boolean) {
    this.hidden = hidden;
    if (this.gone) return;
    if (hidden) {
      this.hiddenAt = Date.now();
      if (this.awayTimer) clearTimeout(this.awayTimer);
      this.awayTimer = setTimeout(() => this.goAway(), AWAY_AFTER_MS);
      return;
    }
    if (this.awayTimer) clearTimeout(this.awayTimer);
    this.awayTimer = null;
    // 가려 둔 동안 느려진 타이머 때문에 또 다시 맞추지 않게 (tick)
    this.beat(Date.now());
    // 아이폰은 잠그는 순간 타이머가 멈춰 away를 못 보낼 수 있어 가려져 있던 시간으로도 판단한다
    const long = this.hiddenAt > 0 && Date.now() - this.hiddenAt >= AWAY_AFTER_MS;
    this.hiddenAt = 0;
    if (!this.scene) {
      // 아직 게임 화면 전(재접속 중)이면 판 상태는 resume()이 받아오므로 자리 비움만 푼다
      if (this.away) {
        this.away = false;
        void this.session.setAway(false).catch(() => undefined);
      }
      return;
    }
    // 다시 맞추는 중에 잠깐 가렸다 온 것이면 away 는 다시 맞추느라 켜 둔 것이다: 비운 것이 아니다
    if (this.away || long) void this.rejoin(long);
  }

  private goAway() {
    this.awayTimer = null;
    if (this.away || this.gone) return;
    this.away = true;
    this.hostOrder = demote(this.hostOrder, this.me);
    void this.session.setAway(true).catch(() => undefined);
  }

  /** 소켓이 다시 이어짐: 남들은 내가 나갔다 들어온 것으로 보고 나를 순서 뒤로 보냈으므로 나도 뒤로 가서 판 상태를 다시 받는다 */
  private onReconnect() {
    if (this.gone) return;
    this.cameBack();
    this.setLost(false);
    this.regrace();
    if (this.scene) void this.rejoin();
    else this.missed = true;
  }

  /** 이 기기는 지금 깨어 있다 → 타이머가 멈춰 있던 시간 */
  private beat(now: number): number {
    const from = this.tickAt;
    this.tickAt = now;
    if (now - from >= NAP_MS) this.nap = { from, to: now, first: 0 };
    return now - from;
  }

  /**
   * 지금 들은 말이 보내졌을 수 있는 가장 이른 때. 잠들었던 기기는 그동안 온 말을 깨어나서 한꺼번에 듣는다:
   * 들은 때로 적으면 이미 지나간 내 차례가 방금 시작된 것이 되고(accepts · checkAnswer 가 진짜 답을 거절한다), 끊겨 있던 것도 모른다(cameBack).
   * 남이 말이 없던 시간은 보지 않는다 (일부러 늦게 보낸 것일 수 있다) — 내가 잠들었던 것만, 깨어난 바로 뒤에 몰려온 말에만 센다
   */
  private sentSince(now: number): number {
    const { from, to, first } = this.nap;
    if (now - to >= (this.back ? WAKE_MS : LATE_MS)) return now;
    return this.back || now - first < BURST_MS ? from : now;
  }

  /** 정말 비웠다 돌아와 판을 다시 받는 중인가. 끝났다는 말(done)을 듣고 받는 것은 이어 가며 청한 것과 같게 본다: 그 말은 꾸밀 수 있다 */
  private get back() {
    return this.wasAway && (this.resyncing || !!this.waitingSnap);
  }

  /** 판 소식을 들었다 */
  private hear() {
    const now = Date.now();
    if (!this.nap.first) this.nap.first = now;
    const q = this.quiet;
    if (now - q.to > BACK_MS || now - this.heardAt >= q.to - q.from) this.quiet = { from: this.heardAt, to: now };
    this.heardAt = Math.max(this.heardAt, this.sentSince(now));
  }

  /**
   * 끊겼던 방 채널이 다시 이어졌다: 마지막으로 무언가 들은 뒤에 보낸 것은 닿지 않았고, 침묵이 길었으면 그 사이 내 탱크를 AI 가 넘겨받았을 수 있다.
   * 이어졌다는 소식보다 새 연결의 첫 말이 먼저 들렸을 수도 있다 — 그때는 방금 끝난 침묵이 끊겨 있던 동안이다
   */
  private cameBack() {
    const now = Date.now();
    const q = this.quiet;
    const since = now - q.to < BACK_MS && q.to - q.from > now - this.heardAt ? q.from : this.heardAt;
    this.book.cut(since);
    if (now - since >= OUT_MS) this.wasOut = true;
  }

  /**
   * 내 탱크를 AI 가 넘겨받았다는 말을 들을 때인가: 새로고침해서 아는 것이 없거나, 정말 그만큼(30초) 끊겼던 때만.
   * 그 말은 누구나 꾸며 보낼 수 있고, 들으면 결과를 보내지 못한 채 판에서 나가게 된다
   */
  private mayBeTaken(): boolean {
    return this.blank || this.wasOut;
  }

  /** 방 채널이 끊겼다 / 다시 이어졌다 */
  private setLost(v: boolean) {
    if (this.lost === v) return;
    this.lost = v;
    if (!v) this.regrace();
    this.showLabel();
  }

  /** 끊겨 있던 동안의 접속 목록은 믿을 수 없다: '연결 끊김' 30초를 지금부터 다시 센다 */
  private regrace() {
    const now = Date.now();
    for (const id of this.goneAt.keys()) this.goneAt.set(id, now);
  }

  /** 멈춰 있는 까닭을 내 탱크 위에 적는다 */
  private showLabel() {
    const text = this.gone ? null : this.lost ? '다시 연결하는 중…' : this.resyncing ? '판 상태를 받는 중…' : null;
    if (text === this.label) return;
    this.label = text;
    this.scene?.setConn(this.myIdx, text);
  }

  /**
   * 돌아왔다 (이 class 맨 위 '비웠다 돌아온 기기'): 판 상태를 맞춘 뒤에야 다시 움직이고 away를 푼다.
   * away 타이머가 못 돌았으면(아이폰 잠금·탭 타이머 지연) 남들은 아직 나를 기준 기기로 알고 있으므로
   * 먼저 away를 알려서 다음 후보가 기준 기기가 되어 답하게 한다.
   */
  private async rejoin(wasAway = true) {
    this.wasAway = wasAway || (this.resyncing && this.wasAway);
    // 이 기기에서 이미 승패가 났으면 (결과 화면으로 가는 몇 초) 다시 맞출 것이 없다
    if (this.resyncing || this.gone || !this.scene || this.scene.matchState.over) return;
    this.resyncing = true;
    this.goesOn = false;
    this.fresh = [];
    this.askedAt = Date.now();
    if (!this.away) {
      this.away = true;
      this.hostOrder = demote(this.hostOrder, this.me);
      // 접속 정보를 올렸다는 답이 늦어도(소켓이 죽은 것을 아직 모른다) 청하는 일은 시작한다: 청하는 말만 듣고도 남들은 나를 뒤로 보낸다
      await Promise.race([this.session.setAway(true).catch(() => undefined), new Promise((ok) => setTimeout(ok, ASK_EVERY_MS))]);
    }
    let since = Date.now();
    let alone = true;
    // 사람이 두는 다른 자리가 없으면 물을 기기도, 따로 끝낸 기기도 없다: 가진 상태로 바로 이어 간다
    for (let round = 0; !this.gone && this.others().length; round++) {
      // 보고 있는 기기가 있으면 대개 바로 답한다 → 서버에는 그 답이 없을 때만 묻는다
      const asked = round > 0 || !this.activeIds().size ? this.askServer() : null;
      const r = await this.ask(ASK_MS);
      if (this.gone) return;
      if (r === 'denied') return this.kick();
      if (r === 'lead') break;
      if (r !== 'timeout') {
        alone = false;
        if (r !== 'keep') this.load(r);
        break;
      }
      const st = asked && (await asked);
      if (this.gone) return;
      if (this.lost) since = Date.now();
      else if (this.trusts(st)) {
        // 곧 답할 기기가 있으면 조금 더 기다린다: 보고 있는 기기 · 같은 때에 돌아와 나보다 먼저 이어 갈 기기 (물음이 하나 빠졌을 수 있다)
        if (!(this.activeIds().size || this.outranked(ASK_MS)) || Date.now() - since >= ASK_ACTIVE_MS) break;
      } else if (st !== null && st !== 'open') return this.stopOver(st);
      else if (Date.now() - since >= GIVE_UP_MS) return this.stopOver(null);
    }
    if (this.gone) return;
    if (alone) this.book.alone(this.askedAt);
    this.thaw();
    this.resyncing = false;
    this.showLabel();
    // 다시 맞추는 사이에 화면을 또 가렸으면 away 그대로 (돌아오면 다시 맞춘다)
    if (this.hidden) return;
    this.away = false;
    void this.session.setAway(false).catch(() => undefined);
  }

  private async askServer(): Promise<MatchStatus | null> {
    const st = await this.status().catch(() => null);
    this.goesOn = this.trusts(st);
    return st;
  }

  /**
   * 서버의 답을 듣고 가진 상태로 이어 가도 되는가.
   * 상대의 결과만 와 있는 판(claimed)은 잠깐 비운 사이였을 때만 이어 간다: 내가 잠깐 끊긴 틈에 상대가 혼자 '이겼다'고 보내 두면 내 판이 그대로 끝나 버리지 않게.
   * 오래 비웠으면 상대의 판이 정말 끝난 것이다 (끊긴 지 30초면 내 탱크를 AI 가 넘겨받는다)
   */
  private trusts(st: MatchStatus | null): boolean {
    return st === 'open' || (st === 'claimed' && Date.now() - this.syncedAt < CLAIM_TRUST_MS);
  }

  /** 판이 멈춰 있던 시간은 턴 시간으로 세지 않는다 (이 기기의 장면도 멈춰 있었다): 나에게 판 상태를 받는 기기의 남은 시간이 맞게, 그 기기가 제때 넘긴 내 차례를 내가 거절하지 않게 */
  private thaw() {
    const now = Date.now();
    const s = this.lastSnap;
    if (s) {
      const ms = Math.max(0, now - Math.max(this.syncedAt, s.at));
      s.at += ms;
      this.book.thaw(s.snap.turn, ms, now);
    }
    this.syncedAt = now;
  }

  /** 판 상태로 화면을 다시 맞춘다 */
  private load(r: SnapReply) {
    if (!this.scene) return;
    this.syncedAt = Date.now();
    this.myHashes.clear();
    this.scene.loadSnapshot(r.snap, r.records, r.elapsed, r.log);
    // 넘겨받은 탱크부터 적는다: 그 턴의 처음으로 돌아가면 그 턴에 넘겨받은 탱크는 다시 사람 것이라, 그대로 두면 AI 의 기록이 거절된다
    this.reapplyTaken();
    this.feed();
  }

  /** 아직 확인하지 않은 기록을 장면에 넘긴다: 지난 턴의 것은 장면이 버리고, 나머지는 그 턴이 시작될 때 써도 되는지 하나씩 묻는다 (accepts). 확인한 것은 판 상태와 함께 이미 넘겼다 */
  private feed() {
    for (const rec of new Set([...this.records.values(), ...this.fresh])) if (!this.checked.has(rec)) this.scene?.onRemoteTurn(rec);
  }

  /** 내 탱크를 AI가 넘겨받았을 때 (자리를 오래 비움) → 화면이 판에서 나간다. 이미 그랬으면 바로 부른다 */
  whenKicked(fn: () => void) {
    this.onKicked = fn;
    if (this.kicked && !this.disposed) fn();
  }

  private kick() {
    if (this.gone) return;
    this.kicked = true;
    this.resyncing = false;
    this.waitingSnap?.('denied');
    this.onKicked?.();
  }

  /** 비운 사이에 판이 끝나 이어 갈 수 없을 때 → 화면이 판에서 나간다 (결과는 보내지 않는다). 이미 그랬으면 바로 부른다 */
  whenOver(fn: (st: OverStatus) => void) {
    this.onOver = fn;
    if (this.over && !this.disposed) fn(this.over.st);
  }

  private stopOver(st: OverStatus) {
    if (this.gone) return;
    this.over = { st };
    this.resyncing = false;
    this.onOver?.(st);
  }

  attach(scene: SceneApi) {
    this.scene = scene;
    // 판 상태(턴 시작 때 찍은 것)에는 턴 중간에 넘겨받은 AI 가 빠져 있을 수 있다
    this.reapplyTaken();
    // 게임을 불러오는 동안 도착한 턴 기록을 넘겨준다
    this.feed();
    this.tick();
    if (this.missed) {
      this.missed = false;
      void this.rejoin();
    }
  }

  private send(m: NetMsg) {
    this.session.send({ ...m, g: this.gameNo });
  }

  /** 화면을 가렸거나 끊겼거나 다시 맞추는 중이면 보내지 않는다 (오래된 상태로 남을 되돌리지 않게) */
  private get stale() {
    return this.away || this.frozen();
  }

  sendLive(l: LiveState) {
    if (this.stale) return;
    this.book.walk(l);
    this.send({ t: 'live', l: { ...l, from: this.me } });
  }

  sendTurn(r: TurnRecord) {
    const rec: TurnRecord = { ...r, from: this.me };
    const cur = this.scene?.matchState.cur;
    this.book.send(rec, Date.now(), cur?.idx === this.myIdx && !cur.ai, this.stale);
    if (this.stale) return;
    this.records.set(rec.turn, rec);
    this.note(rec);
    this.tell(rec);
    // 내가 기준 기기면 알려 줄 기기가 없다: 받지 못한 기기가 내 소식을 듣고 청한다 (checkMissing)
    if (!this.isHost()) this.unheard = [...this.unheard.slice(1 - RESEND_MAX), rec];
  }

  private tell(rec: TurnRecord) {
    this.send({ t: 'turn', r: rec });
    this.toldAt = Date.now();
  }

  /**
   * 내 기록이 닿지 않은 것 같으면 다시 보낸다 (방송은 가끔 빠진다): 기준 기기는 그 턴을 돌리면 곧 알린다 (sync).
   * 그대로 두면 기준 기기가 시간이 지났다고 내 차례를 넘겨, 쏜 것이 없던 일이 된다. 두 번 닿아도 받는 기기는 먼저 온 것만 쓴다.
   * 앞의 것이 없으면 뒤의 것을 돌리지 못하고, 기준 기기만 멈춰 있으면 셋째 기기는 뒤의 것을 기다린다: 모두 다시 보낸다. 그 사이 내가 기준 기기가 됐으면 한 번만 더 보낸다 (이제 알려 줄 기기가 없다)
   */
  private resend(now: number) {
    if (!this.unheard.length || this.stale || now - this.toldAt < RESEND_MS) return;
    for (const r of this.isHost() ? this.unheard.splice(0) : this.unheard) this.tell(r);
  }

  private note(rec: TurnRecord) {
    this.fresh.push(rec);
    if (this.fresh.length > 32) this.fresh.shift();
  }

  /**
   * 확인한 답(c)을 내 판으로 삼는다: 내가 기준 기기가 되면 남에게도 이걸로 답한다 (옛 턴 · 답 없음이 되지 않게).
   * 들고 있던 기록은 버린다 — 끊긴 줄 모르고 혼자 이어 간 기록일 수 있다. 두 가지만 남긴다:
   *  · 답이 내 판의 앞부분일 뿐이면(한 턴도 다르지 않다) 내 판의 나머지. 내가 둔 것은 그 기기에 닿지 않은 것이므로 다시 보낸다
   *  · 청한 뒤에 오간 기록 (답한 기기가 상태를 보낸 바로 그 순간에 온 기록이 빠지면, 그 턴에서 멈춰 버린다)
   * 내 화면이 이미 거기까지 갔으면(keeps) 화면은 그대로 두고, 몰랐던 기록만 화면에 넘긴다
   */
  private adopt(c: Checked, m: NetMsg, now: number): SnapReply | 'keep' {
    const { snap } = c;
    const next = snap.turn + c.records.length;
    const rest = (c.same && this.scene?.fullLog()?.slice(next - 1).map((r): TurnRecord => ({ ...r, from: this.sender(r) }))) || [];
    const keep = this.keeps(c, m);
    const records = keep ? c.records.filter((r) => c.news.includes(r.turn)) : [...c.records, ...rest];
    for (const r of records) this.checked.add(r);
    // 그 턴이 시작된 때는 답한 기기의 말이지만, 내가 아는 가장 이른 때보다 앞설 수는 없다 (내 차례의 남은 시간이 줄지 않게)
    const at = Math.min(now, Math.max(c.since, now - (Number(m.elapsed) || 0) * 1000));
    this.book.take(c, m.from, at, this.askedAt, now, keep ? 'keep' : this.back ? 'back' : undefined);
    this.undo -= c.undone;
    this.wasOut = false;
    this.missed = false;
    // 깨어난 뒤에 청한 것의 답이다: 이제부터 들리는 말은 잠든 사이에 온 것이 아니고, 연결도 살아 있다
    this.nap = { from: 0, to: 0, first: 0 };
    this.quiet = { from: 0, to: 0 };
    this.heardAt = now;
    this.unheard = rest.filter((r) => r.from === this.me);
    for (const r of this.unheard) this.tell(r);
    if (keep) {
      for (const r of records) this.records.set(r.turn, r);
      for (const r of records) this.scene!.onRemoteTurn(r);
      return 'keep';
    }
    this.lastSnap = { snap, at };
    this.records.clear();
    for (const r of [...records, ...this.fresh]) if (r.turn >= snap.turn && !this.records.has(r.turn)) this.records.set(r.turn, r);
    return { snap, records, elapsed: (now - at) / 1000, log: c.log };
  }

  /**
   * 화면을 다시 불러오지 않아도 되는 답인가: 답한 기기가 이어 갈 기기로 나를 가리켰고(그 기기는 화면을 가려 가린 때의 턴에 멈춰 있다), 내 화면은 이미 그 턴을 지났거나 그 턴이다.
   * 그대로 불러오면 다 본 턴을 또 보게 되고, 두고 있던 내 차례도 처음으로 돌아간다
   */
  private keeps(c: Checked, m: NetMsg): boolean {
    const order = adoptOrder(this.hostOrder, m.order);
    if (!c.same || !this.scene?.fullLog() || c.snap.turn > this.scene.matchState.turn || order.indexOf(this.me) > order.indexOf(m.from)) return false;
    // 다시 불러와야 풀리는 것: 화면이 기록과 어긋났다 · 끊긴 줄 모르고 AI 로 넘긴 탱크가 남아 있다 ·
    // 화면이 답과 다른 기록을 이미 받아 두었다 (돌리는 중이면 아직 판 기록에 없고, 다음 턴의 것이면 먼저 온 것이 쓰인다)
    const clash = c.records.some((r) => this.records.has(r.turn) && !sameTurn(this.records.get(r.turn), r));
    return !clash && !this.strayed(c) && [...this.takenOver].every((id) => Array.isArray(m.taken) && m.taken.includes(id));
  }

  /** 내 판의 기록을 보낸 기기. 지금 턴에 사람이 쏜 것은 그 탱크의 주인이 보낸 것이다: 판 상태로 받아 안 턴이면 장부에는 답해 준 기기가 적혀 있다 (markTaken 이 주인을 본다) */
  private sender(r: TurnRecord): string | undefined {
    const m = this.scene!.matchState;
    const owner = r.turn === m.turn && r.input && !r.ai ? this.ids[m.current] : undefined;
    return owner ?? this.book.page(r.turn)?.by;
  }

  turnStarted(m: Match) {
    this.book.begin(m.turn);
    this.markTaken();
    this.lastSnap = { snap: m.snapshot(), at: Date.now() };
    // 오래된 기록 정리
    for (const k of this.records.keys()) if (k < m.turn - 2) this.records.delete(k);
  }

  turnDone(turn: number, hash: string) {
    this.myHashes.set(turn, hash);
    this.book.finish(turn);
    this.markTaken();
    if (this.stale) return;
    // 넘겨받은 탱크 목록도 함께 보낸다 (오래 자리를 비웠다 돌아온 기기가 알 수 있게)
    if (this.isHost()) this.send({ t: 'sync', turn, hash, from: this.me, taken: [...this.takenOver] });
    else this.compare(turn);
  }

  private compare(turn: number) {
    const mine = this.myHashes.get(turn);
    const host = this.hostHashes.get(turn);
    if (mine === undefined || host === undefined || mine === host) return;
    this.desyncs++;
    console.warn(`[시아탱크] ${turn}턴 화면이 기준 기기와 달라 다시 맞춥니다`);
    this.requestSnap();
  }

  /** 판 진행 중에 판 상태를 다시 청한다 (화면이 어긋났다 · 기록이 빠졌다) — 멈추지 않고 이어 가다 답이 오면 맞춘다 */
  private requestSnap() {
    if (Date.now() - this.lastSnapReq < 2500) return;
    this.fresh = [];
    this.askedAt = Date.now();
    this.sendReq();
  }

  private sendReq() {
    this.lastSnapReq = Date.now();
    this.answered.clear();
    this.send({ t: 'snapreq', from: this.me, at: this.progress() });
  }

  /** 이 기기가 아는 곳 = 기록을 아직 모르는 첫 턴 (판 상태가 없으면 -1). 같은 판에서 큰 쪽이 더 나아갔다 */
  private progress(): number {
    if (!this.lastSnap) return -1;
    let t = this.lastSnap.snap.turn;
    while (this.records.has(t)) t++;
    return t;
  }

  /** 판 상태를 청하고 답을 기다린다 (답이 올 때까지 되풀이해 청한다) */
  private ask(timeoutMs: number): Promise<Asked> {
    return new Promise((resolve) => {
      const done = (r: Asked) => {
        clearInterval(iv);
        clearTimeout(to);
        if (this.waitingSnap === done) this.waitingSnap = null;
        resolve(r);
      };
      const iv = setInterval(() => this.sendReq(), ASK_EVERY_MS);
      const to = setTimeout(() => done('timeout'), timeoutMs);
      this.waitingSnap = done;
      this.sendReq();
    });
  }

  /** 재접속(새로고침): 방의 다른 기기에게 판 상태를 받아온다 */
  async resume(timeoutMs = 15000): Promise<SnapReply | 'denied' | 'timeout'> {
    this.blank = true;
    const r = await this.ask(timeoutMs);
    this.blank = false;
    return r === 'lead' || r === 'keep' ? 'timeout' : r;
  }

  /** 판 상태를 청한 기기(from)에게 답한다. at = 그 기기가 아는 곳 (progress — 예전 기기는 보내지 않는다) */
  private answer(from: string, at: unknown) {
    // 판이 끝난 기기는 기준 기기가 아니어도 답한다 (기준 기기는 이미 나갔을 수 있다)
    if (this.ended) return this.reply(from);
    // 판 상태를 청하는 기기는 기준 기기 노릇을 못 한다 (돌아오는 중). 내가 아직 그 기기를 기준으로 알면
    // 순서 뒤로 보내 다음 후보(대개 나)가 답하게 한다 — 그 기기도 스스로 뒤로 갔으므로 순서가 같아진다
    if (this.currentHost() === from) this.hostOrder = demote(this.hostOrder, from);
    if (!this.stale) {
      if (this.isHost()) this.reply(from);
      return;
    }
    if (typeof at !== 'number' || !this.leads(from, at)) return;
    if (!this.resyncing) {
      // 화면을 가린 채 답한다: 이어 갈 기기는 청한 쪽이다
      this.hostOrder = demote(this.hostOrder, this.me);
      return this.reply(from);
    }
    // 같은 때에 돌아온 기기들 가운데 내가 이어 간다: 기준 기기도 나
    this.hostOrder = [this.me, ...this.hostOrder.filter((id) => id !== this.me)];
    this.thaw();
    this.reply(from);
    this.waitingSnap?.('lead');
  }

  /**
   * 화면을 보고 있는 기기가 하나도 없을 때(모두 가렸다 · 같은 때에 끊겼다 돌아와 서로 청하고 있다) 내 상태로 이어 갈까:
   * 가장 많이 나아간 기기, 같으면 자리 순서가 앞선 기기가 답한다. 아무도 답하지 않으면 저마다 기준 기기가 되어 판이 갈라지고, 새로고침한 기기는 판을 잃는다.
   * 청하고 있는 기기 = 때를 두고 거듭 청한 기기. 한꺼번에 들린 것은 내가 잠든 사이에 쌓인 지난 일일 수 있다: 그 기기가 이미 판을 이어 가고 있는데 나도 이어 가면 판이 갈라진다
   */
  private leads(from: string, at: number): boolean {
    const now = Date.now();
    const had = this.askers.get(from);
    this.askers.set(from, { at, t: now, since: had && now - had.t < ASKING_MS ? had.since : now });
    if (this.gone || this.lost || !this.lastSnap) return false;
    const asking = (id: string) => {
      const x = this.askers.get(id);
      return !!x && now - x.t < ASKING_MS && x.t - x.since >= BURST_MS;
    };
    // 보고 있는 다른 기기가 있으면 그 기기가 답한다 (가린 사이의 오래된 상태로 남을 되돌리지 않게)
    for (const id of this.activeIds()) if (id !== from && !asking(id)) return false;
    // 화면만 가린 기기: 장면은 멈췄지만 기록은 계속 받았다. 아는 곳이 같아도 답한다 (답이 없으면 돌아온 기기는 그 사이의 일을 언제의 일인지 모르는 것으로 친다)
    if (!this.resyncing) return this.progress() >= at;
    // 나보다 먼저 이어 갈 기기가 있으면 그 기기에 맡긴다 (물음을 아직 한 번밖에 듣지 못했어도)
    if (!asking(from) || this.outranked(ASKING_MS)) return false;
    // 나도 놓친 것이 있을 수 있다: 다른 자리가 모두 여기 있거나(청하는 중 · 가린 채 접속해 있다), 서버가 아직 열린 판이라고 했을 때만 이어 간다
    if (this.others().every((id) => asking(id) || (this.session.present.has(id) && this.session.away.has(id)))) return true;
    return this.goesOn && now - this.askedAt >= GATHER_MS;
  }

  /** 요즈음(ms 안에) 판 상태를 청한 기기 가운데 나보다 먼저 이어 갈 기기가 있는가: 더 나아간 기기, 같으면 자리가 앞선 기기 */
  private outranked(ms: number): boolean {
    const now = Date.now();
    const mine = this.progress();
    return [...this.askers].some(([id, x]) => now - x.t < ms && (x.at > mine || (x.at === mine && this.ids.indexOf(id) < this.myIdx)));
  }

  private reply(to: string) {
    // AI 가 넘겨받은 사람은 다시 들어오지 못한다
    if (this.takenOver.has(to)) return this.send({ t: 'snap', to, from: this.me, denied: true });
    const s = this.lastSnap;
    if (!s) return;
    const turn = s.snap.turn;
    // 그 뒤 턴의 기록도 싣는다: 화면을 가린 기기에는 장면이 멈춘 사이에 받은 기록이 여러 턴 쌓여 있다
    const records = [...this.records.values()].filter((x) => x.turn >= turn).sort((a, b) => a.turn - b.turn);
    const all = this.ended ? this.ended.log : this.scene?.fullLog();
    // 화면을 가린 기기의 턴 시계는 가린 때에 멈췄다: 가려 둔 시간까지 지난 것으로 알리면 이어 가는 기기의 차례가 곧 끝나 버린다
    const till = this.stale ? Math.max(this.syncedAt, s.at) : Date.now();
    const m: NetMsg = { t: 'snap', to, from: this.me, order: this.hostOrder, taken: [...this.takenOver], snap: s.snap, records, elapsed: (till - s.at) / 1000, log: all?.filter((x) => x.turn < turn) ?? undefined };
    if (this.ended) m.end = true;
    this.send(m);
  }

  private onMsg(m: NetMsg) {
    if (m.g !== this.gameNo) return;
    // 판이 끝난 기기는 끝을 못 본 기기의 물음과 '끝까지 봤다'만 듣는다
    if (this.gone && !(this.ended && !this.disposed && (m.t === 'snapreq' || m.t === 'done'))) return;
    // 잠들었다 깨어나 타이머보다 쌓인 말을 먼저 듣는다: 깨어난 것부터 안다 (잠든 때의 판으로 남에게 답하지 않게)
    if (Date.now() - this.tickAt >= NAP_MS) this.tick();
    this.hear();
    switch (m.t) {
      case 'live': {
        const l = cleanLive(m.l);
        const cur = this.scene?.matchState.cur;
        if (!l || !cur || typeof l.from !== 'string') break;
        // 지금 턴 탱크의 기기가 보낸 것만 (AI 탱크면 기준 기기)
        if (cur.ai ? !this.trusted(l.from) : l.from !== this.ids[cur.idx]) break;
        this.scene?.onRemoteLive(l);
        break;
      }
      case 'turn': {
        const r = cleanTurn(m.r);
        // 내 이름으로 온 것은 꾸민 것이다 (내가 보낸 방송은 나에게 돌아오지 않는다)
        if (!r || typeof r.from !== 'string' || r.from === this.me || !this.ids.includes(r.from)) break;
        if (r.from === this.currentHost()) this.byHost.add(r);
        this.book.hear(r, this.sentSince(Date.now()));
        // 이미 받은(적용한) 턴 기록은 덮어쓰지 않는다: 늦게 온 다른 기록이 스냅샷 답장에 실리면 다시 맞춘 기기가 어긋난다
        if (!this.records.has(r.turn)) this.records.set(r.turn, r);
        this.note(r);
        this.scene?.onRemoteTurn(r);
        break;
      }
      case 'sync':
        if (m.from === this.me || !this.trusted(m.from)) break;
        // 넘겨받은 목록은 기준 기기(와 다음 후보)가 보낸 것만 합친다 (내가 들어 있으면 판에서 나간다).
        // 넘겨받기는 그 기기들만 하고 기준 기기가 턴마다 목록을 다시 싣는다 — 다른 기기가 지어낸 목록으로 남을 내보내지 못하게
        this.mergeTaken(m.taken);
        if (!Number.isInteger(m.turn) || m.turn < 1 || m.turn > MAX_TURNS || typeof m.hash !== 'string') break;
        this.hostHashes.set(m.turn, m.hash);
        this.unheard = this.unheard.filter((r) => r.turn > m.turn);
        this.compare(m.turn);
        break;
      case 'snapreq':
        if (m.from !== this.me && this.ids.includes(m.from)) this.answer(m.from, m.at);
        break;
      case 'snap': {
        if (m.to !== this.me || m.from === this.me || !this.ids.includes(m.from)) break;
        const waiting = this.waitingSnap;
        if (m.denied) {
          // 다시 들어오려다 거절됐거나, 판 중간에 거절됐으면(내 탱크를 AI가 넘겨받음) 판에서 나간다
          if (!this.mayBeTaken()) break;
          if (waiting) waiting('denied');
          else if (this.trusted(m.from)) this.kick();
          break;
        }
        const now = Date.now();
        // 이어 가며 청했으면 기준 기기의 답만, 청한 지 얼마 안 됐을 때만. 끝난 판의 상태(end)는 돌아온 내가 기다리는 동안에만 쓴다
        if (!waiting && (m.end || !this.scene || this.stale || !this.trusted(m.from) || now - this.lastSnapReq > ANSWER_MS)) break;
        // 이 기기에서 이미 승패가 났으면 바꿀 것이 없다
        if (this.scene?.matchState.over || this.answered.has(m.from)) break;
        this.answered.add(m.from);
        const c = this.check(m, { me: this.myIdx, from: m.from, log: this.scene ? (this.scene.fullLog() ?? []) : null, book: this.book, heard: this.records, undo: this.undo, on: !this.back, now });
        // 내가 아는 것과 어긋나는 답은 없는 답이다. 이어 가던 중이면 새로 알려 주는 것이 있거나 내 화면이 틀렸을 때만 다시 맞춘다
        if (!c || (!waiting && !c.news.length && !this.strayed(c))) break;
        const reply = this.adopt(c, m, now);
        if (!waiting) {
          if (reply !== 'keep') this.load(reply);
          break;
        }
        // 기다리던 답: 보낸 기기가 아는 순서 · 넘겨받은 목록을 따른다 (내가 끊긴 줄 모르고 남의 탱크를 AI 로 넘겼을 수 있다 — 그 목록이 남으면 그 사람이 거절된다)
        this.hostOrder = adoptOrder(this.hostOrder, m.order);
        this.takenOver.clear();
        this.mergeTaken(m.taken, false);
        if (m.end) this.doneFrom.add(m.from);
        waiting(reply);
        break;
      }
      case 'takeover':
        // 넘겨받기는 기준 기기(와 다음 후보)만 한다: 다른 기기가 보낸 것은 나를 내보내지도 못한다
        if (!this.trusted(m.from)) break;
        if (m.id !== this.me) this.applyTakeover(m.id);
        else if (this.mayBeTaken()) this.kick();
        break;
      case 'done':
        // 한 기기가 한 번만 알린다 (되풀이해 보내 나를 자꾸 멈춰 세우지 못하게 — checkMissing)
        if (m.from === this.me || !this.ids.includes(m.from) || this.doneFrom.has(m.from)) break;
        this.doneFrom.add(m.from);
        if (!this.ended) this.endSeen = true;
        else if (this.allDone()) this.onAllDone?.();
        break;
    }
  }

  /** 기록은 같은데 내 화면의 판이 그 기록대로가 아니다 (확인한 답은 이 기기가 처음부터 다시 돌린 것이다) */
  private strayed(c: Checked): boolean {
    const mine = c.end && this.myHashes.get(c.end.turn);
    return mine !== undefined && mine !== c.end!.hash;
  }

  private mergeTaken(list: unknown, kickMe = true) {
    if (!Array.isArray(list)) return;
    for (const id of list) {
      if (typeof id !== 'string' || !this.ids.includes(id)) continue;
      if (id !== this.me) this.applyTakeover(id);
      else if (kickMe && this.mayBeTaken()) this.kick();
    }
  }

  /**
   * 넘겨받은 탱크를 장면에 AI 로 적는다. 그 사람이 떠나기 전에 둔 턴을 이 화면이 아직 다 돌리지 않았으면 그 뒤에 적는다 (턴이 시작될 때 · 끝날 때 다시 부른다):
   * 지금 바꾸면 그 기록이 거절되고(turnFrom), 초보 모드의 유도는 사람이 쏜 것에만 걸리므로 그 한 발이 기록과 달라진다.
   * 그 탱크의 차례가 왔는데 그 턴의 기록이 없으면 더 기다리지 않는다
   */
  private markTaken() {
    const m = this.scene?.matchState;
    for (const id of this.takenOver) {
      const i = this.ids.indexOf(id);
      if (!m?.tanks[i] || m.tanks[i].ai) continue;
      const now = m.current === i && !this.myHashes.has(m.turn);
      const left = [...this.records.values()].some((r) => r.from === id && !r.ai && (now ? r.turn === m.turn : r.turn > m.turn));
      if (!left) this.scene!.takeover(i);
    }
  }

  /** 판 상태를 다시 불러온 뒤 넘겨받은 탱크를 다시 AI 로 */
  private reapplyTaken() {
    this.markTaken();
    // 판 상태에 이미 ai 가 들어 있는 탱크에는 표시가 빠져 있다
    for (const [i, id] of this.ids.entries()) if (this.takenOver.has(id)) this.scene?.setConn(i, 'AI 조종 중');
  }

  private applyTakeover(id: string) {
    if (this.takenOver.has(id)) return;
    this.takenOver.add(id);
    this.goneAt.delete(id);
    this.markTaken();
    // 넘겨받았다는 말을 놓쳤다가 이제야 알았으면, AI 가 둔 이번 턴의 기록은 벌써 와서 거절됐다(accepts): 다시 묻는다. 판을 받는 중이면 그 뒤에 다시 넘긴다 (feed)
    const turn = this.scene?.matchState.turn;
    if (!this.waitingSnap) for (const r of this.fresh) if (r.turn === turn) this.scene!.onRemoteTurn(r);
  }

  /** 0.5초마다 (접속 목록이 바뀔 때도): 내 연결 · 빠진 기록 · 남의 접속 끊김 확인 */
  private tick() {
    const now = Date.now();
    const slept = this.beat(now);
    if (!this.scene || this.gone) return;
    if (!this.session.online()) {
      this.setLost(true);
      return;
    }
    if (this.lost) {
      this.cameBack();
      this.setLost(false);
      void this.rejoin();
    } else if (!this.hidden && slept >= FROZEN_MS) void this.rejoin();
    this.showLabel();
    if (!this.stale) this.syncedAt = now;
    const match = this.scene.matchState;
    this.resend(now);
    this.checkMissing(match, now);
    this.ids.forEach((id, idx) => {
      if (id === this.me || this.takenOver.has(id)) return;
      const tank = match.tanks[idx];
      if (this.session.present.has(id) || !tank?.alive) {
        if (this.goneAt.delete(id)) this.scene!.setConn(idx, null);
        return;
      }
      if (!this.goneAt.has(id)) this.goneAt.set(id, now);
      const left = Math.ceil(DISCONNECT_GRACE - (now - this.goneAt.get(id)!) / 1000);
      if (left > 0) this.scene!.setConn(idx, `연결 끊김 ${left}초`);
      // 기준 기기가 멈춰 있으면 BACKUP_OVERDUE초 더 기다렸다 다음 후보가 넘긴다
      else if (!this.stale && (this.isHost() || (left <= -BACKUP_OVERDUE && this.isBackup()))) {
        this.send({ t: 'takeover', id, from: this.me });
        this.applyTakeover(id);
      }
    });
  }

  /**
   * 다른 기기는 이미 지나간 턴인데 나에게는 그 기록이 없다 (방송은 가끔 빠진다): 잠시 기다려도 오지 않으면 판 상태를 다시 받는다.
   * 그대로 두면 이 턴에서 멈춰 있다가 (판이 이미 끝났으면) 혼자 다른 결과로 끝내게 된다.
   * 지나갔다는 소식(done · sync)까지 빠질 수도 있으므로, 남의 턴 시간이 다 지났으면 소식이 없어도 물어본다 — 기다리는 사이에 시작된 내 차례가 넘어가기 전에.
   * 내 차례는 소식이 있어도 시간이 다 지난 뒤에만 의심한다: 꾸민 소식이 두고 있는 나를 멈춰 세우지 못하게
   */
  private checkMissing(match: Match, now: number) {
    const told = this.endSeen || this.hostHashes.has(match.turn);
    const late = now >= this.book.openAt(match.turn) + SKIP_MS;
    const past = match.current === this.myIdx && !match.cur.ai ? told && late : told || (late && !this.isHost());
    const missing = past && !this.stale && !match.over && match.current >= 0 && !this.records.has(match.turn);
    if (!missing) this.missingAt = 0;
    else if (!this.missingAt) this.missingAt = now;
    else if (now - this.missingAt >= MISSED_MS) {
      this.missingAt = 0;
      if (this.endSeen) {
        // 끝까지 본 기기가 이미 나갔으면 답이 없다 — 한 번만 청해 보고 이어 간다
        this.endSeen = false;
        void this.rejoin(false);
      } else this.requestSnap();
    }
  }

  presentIds(): string[] {
    return this.ids.filter((id) => id === this.me || this.session.present.has(id));
  }

  /**
   * 이 기기에서 판이 끝났다 (결과 화면으로 간다): 판을 따라가는 일은 그만두고, 끝을 못 본 기기(끊겼다 돌아온 상대)에게 끝을 알려 주는 일만 남긴다.
   * 그 기기가 스스로 끝까지 보고 결과를 보내야 판이 바로 기록된다. 방 채널은 부른 쪽이 dispose 할 때까지 열어 둔다
   */
  end() {
    if (this.disposed || this.ended) return;
    this.ended = { log: this.scene?.fullLog() ?? null };
    this.stop();
    this.send({ t: 'done', from: this.me });
  }

  /** 사람이 두던 다른 기기가 모두 판을 끝까지 봤는가 (= 더 답할 일이 없다) */
  allDone(): boolean {
    return this.others().every((id) => this.doneFrom.has(id));
  }

  /** 판이 끝난 뒤(end), 다른 기기도 모두 끝까지 봤을 때. 이미 그랬으면 바로 부른다 */
  whenAllDone(fn: () => void) {
    this.onAllDone = fn;
    if (this.ended && !this.disposed && this.allDone()) fn();
  }

  private stop() {
    clearInterval(this.timer);
    if (this.awayTimer) clearTimeout(this.awayTimer);
    this.awayTimer = null;
    this.onKicked = null;
    this.onOver = null;
    this.waitingSnap?.('timeout');
    // 게임방 채널은 대기방에서도 쓰므로 자리 비움 표시를 지운다
    this.away = false;
    void this.session.setAway(false).catch(() => undefined);
    this.off.splice(0).forEach((f) => f());
    this.scene = null;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.onAllDone = null;
    this.stop();
    this.offMsg();
  }
}
