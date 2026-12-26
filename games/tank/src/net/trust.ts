import { Match, type MatchSnapshot } from '../game/match';
import { MAX_TURNS, applyTurn, checkTurn, roomMap, roomOptions, roomSetups, type TurnLog } from '../game/replay';
import { TURN_SECONDS } from '../game/data';
import type { NetMsg, Room } from './backend';
import { HOST_OVERDUE, type LiveState, type TurnRecord } from './protocol';

/**
 * 다른 기기의 말을 어디까지 믿나 — net/online.ts 가 쓴다 (화면 · 통신 없음, tests/trust.test.ts).
 *
 * 온라인 판의 턴은 기기끼리만 오가고, 판이 끝나면 기기마다 자기가 본 기록을 보내 서버가 다시 돌린다. 방 메시지는 꾸밀 수 있으므로
 * 남의 말로 내 판이 바뀌면 내 기기가 스스로 '졌다'고 보내게 된다. 그래서 비웠다 돌아와 판을 받을 때(checkAnswer):
 *  - 받은 '판 상태'(체력 · 지형 …)는 쓰지 않는다. 턴 기록만 받아, 서버가 정한 판 설정으로 처음부터 다시 돌린 것이 판 상태다 (tank-finish 와 같은 방법).
 *  - 내 차례는 내가 보낸 그대로이거나, 시간이 지나 넘어간 것뿐이다: 걸음은 내가 걸은 데까지만, 넘길 만큼의 시간이 정말 지났을 때만.
 *  - 내가 보낸 기록이 없던 일이 되는 것은, 끊긴 줄 모르고 보낸 것이거나 한 판에 두 번까지뿐이다 (방송은 가끔 빠지고, 느린 기기는 시간이 넘어서야 보낸다).
 *    이어 가던 중에 '너는 못 들었겠지만 내 턴은 벌써 끝났고 네 차례도 넘어갔다'는 것도 그 두 번에 넣는다 (Known.on).
 *  - 답한 기기가 나에게 보냈던 기록은 그 답에도 그대로 있어야 한다.
 * 어긋나는 답은 없는 답으로 친다 (null). 그러면 가진 판으로 이어 가고, 끝에 결과가 서로 다르면 서버가 기록하지 않는다 (disputed):
 * 꾸민 패배가 남는 것보다 낫다.
 */

/** 내 차례가 시간이 지나 넘어가려면, 시작될 수 있던 때부터 적어도 이만큼(ms) 지나야 한다 (기준 기기가 넘기는 때에서 통신 지연 몫 3초를 뺐다) */
export const SKIP_MS = (TURN_SECONDS + HOST_OVERDUE - 3) * 1000;
/** 끊긴 줄 모르고 쏜 내 턴이 답 하나에서 넘어간 것으로 바뀌어 있어도 되는 수 (소켓이 죽은 것을 아는 데 1분쯤 — 그 사이 쏘는 것은 많아야 두세 번) */
const LOST_MAX = 3;

/** 걸음 기록을 한 걸음씩 (부호 = 방향) */
const steps = (runs: readonly number[]) => runs.flatMap((n) => Array.from({ length: Math.abs(n) }, () => Math.sign(n)));
/** a 가 b 의 앞부분인가 */
const begins = (a: readonly unknown[], b: readonly unknown[]) => a.length <= b.length && a.every((v, i) => v === b[i]);

/** 턴 기록의 모양을 보고 아는 칸만 옮겨 담는다 (모르는 칸 · 숫자가 아닌 값이 화면까지 가지 않게). 틀리면 null */
export function cleanTurn(v: unknown, turn = (v as TurnLog | null)?.turn): TurnRecord | null {
  if (!Number.isInteger(turn) || turn! < 1 || turn! > MAX_TURNS) return null;
  let r: TurnRecord;
  try {
    r = checkTurn(v, turn!);
  } catch {
    return null;
  }
  const i = r.input;
  const used = [...(r.used ?? [])];
  const out: TurnRecord = {
    turn: r.turn,
    runs: [...r.runs],
    input: i && { angle: i.angle, facing: i.facing, power: i.power, weapon: i.weapon, itemSlot: i.itemSlot },
    facing: r.facing,
    used,
    usedAt: r.usedAt ? [...r.usedAt] : used.map(() => 0),
  };
  if (r.ai) out.ai = 1;
  if (typeof r.from === 'string') out.from = r.from;
  return out;
}

/** 실시간 진행 상황의 모양을 본다 (걸음은 내 판에 그대로 적용된다). 틀리면 null */
export function cleanLive(v: unknown): LiveState | null {
  const l = v as LiveState | null;
  if (!l || typeof l !== 'object') return null;
  const { angle, power, facing, weapon, itemSlot } = l;
  const r = cleanTurn({ turn: l.turn, runs: l.runs, input: { angle, power, facing, weapon, itemSlot }, facing, used: l.used, usedAt: l.usedAt });
  if (!r) return null;
  const out: LiveState = { turn: r.turn, runs: r.runs, angle, facing, power, charging: !!l.charging, weapon, itemSlot, used: r.used, usedAt: r.usedAt };
  if (typeof l.from === 'string') out.from = l.from;
  return out;
}

const canon = (r: TurnLog) => {
  const i = r.input;
  const used = r.used ?? [];
  return JSON.stringify([r.runs, i && [i.angle, i.facing, i.power, i.weapon, i.itemSlot ?? null], r.facing, used, r.usedAt ?? used.map(() => 0), r.ai ?? 0]);
};
/** 같은 턴을 두었나 (보낸 기기 from 은 보지 않는다) */
export const sameTurn = (a: TurnLog | undefined, b: TurnLog | undefined): boolean => !!a && !!b && a.turn === b.turn && canon(a) === canon(b);

/** 어떤 차례에 한 것: 걸음 · 바로 쓴 아이템 */
type Doing = Pick<TurnLog, 'turn' | 'runs' | 'used'>;
/** 한 것 a 에 이어서 b 까지 했나 */
const grows = (a: Pick<Doing, 'runs' | 'used'>, b: Doing) => begins(steps(a.runs), steps(b.runs)) && begins(a.used ?? [], b.used ?? []);

/** 내 차례를 '시간이 지나 넘겼다'는 기록인가: 쏘지 않았고, 걸음 · 쓴 아이템이 내가 한 것(did 가운데 하나)의 앞부분이다 (넘기는 기기는 받은 데까지만 안다) */
const isSkip = (r: TurnLog, did: readonly Doing[]): boolean =>
  r.input === null && !r.ai && ((!r.runs.length && !r.used?.length) || did.some((d) => grows(r, d)));

/** 이 기기의 판에 들어온 턴 하나 (내가 보낸 것 · 적용한 것 · 확인한 답에서 받은 것. 듣기만 한 것은 적지 않는다) */
interface Page {
  /** 그 턴이 끝났을 수 있는 가장 이른 때 = 내가 보낸 때 · 적용한 방송이 보내졌을 수 있는 가장 이른 때 */
  at: number;
  /** 내 판에 적용한 기록을 보낸(알려 준) 기기 */
  by?: string;
  /** 내 탱크로 둔 차례라면: 내가 보낸 기록 */
  sent?: TurnRecord;
  /** 끊긴 줄 모르고 보냈다 (닿지 않았다) */
  lost?: boolean;
  /** 비웠다 돌아와 받은 판 상태에서 알았고, 답한 기기는 그때 이 턴의 결과를 보여 주고 있었다 (at 은 받은 때) */
  told?: boolean;
}

/** 이 기기가 보고 들은 것을 턴마다 적은 장부: 남의 말이 그것과 맞는지 볼 때 쓴다. 때(now)는 모두 이 기기의 시계다 */
export class Book {
  private pages = new Map<number, Page>();
  /** 이 화면에서 시작한 턴마다, 다른 기기에서 그 턴이 시작됐을 수 있는 가장 이른 때 */
  private begun = new Map<number, number>();
  /** 이 화면에서 마지막으로 결과를 계산한 턴 (포탄이 날아가기 시작했다) · 그때의 화면 시계 */
  private fired = { turn: 0, clock: 0 };
  /** 방송으로 들은 기록마다, 그것이 보내졌을 수 있는 가장 이른 때 (기록에만 붙여 둔다: 미리 보낸 꾸민 기록이 그 턴의 때를 앞당기지 못한다) */
  private heard = new WeakMap<TurnRecord, number>();
  /** 마지막으로 판을 다시 맞추려고 청한 때: 그 뒤에 적용하는 방송은 그보다 먼저 보낸 것일 수 없다 (먼저 보낸 것이면 답에 들어 있다) */
  private asked = 0;
  /** 턴마다 내가 한 데까지 남에게 알린 것. 판을 다시 받으면 그 턴의 처음부터 다시 하므로 한 턴에 여러 벌일 수 있고, 남은 그 가운데 어느 것이든 들고 있을 수 있다 */
  private shown = new Map<number, Doing[]>();

  constructor(
    readonly me: string,
    /** 어느 턴도 이보다 먼저 시작됐을 수 없다: 판이 시작됐을 수 있는 가장 이른 때 */
    private readonly start: number,
    /** 화면 시계 (SceneApi.clock) */
    private clock: () => number = () => 0,
  ) {}

  page(turn: number): Readonly<Page> | undefined {
    return this.pages.get(turn);
  }

  /** 다른 기기에서 그 턴이 시작됐을 수 있는 가장 이른 때: 앞의 기록을 모두 안 때 · 이 화면에서도 시작했으면 begin 이 셈한 때 */
  openAt(turn: number): number {
    let at = this.start;
    for (const [n, p] of this.pages) if (n < turn && p.at > at) at = p.at;
    for (const [n, b] of this.begun) if (n <= turn && b > at) at = b;
    return at;
  }

  /** 이 화면에서 턴의 결과를 계산했다 (포탄이 날아가기 시작한다) */
  finish(turn: number) {
    this.fired = { turn, clock: this.clock() };
  }

  /**
   * 이 화면에서 턴이 시작됐다. 어느 기기에서나 앞 턴의 결과를 다 보여 준 뒤에 시작되므로, 기록을 안 때에 그 시간(포탄이 날아가고 다음 턴이 될 때까지)을 더한다:
   * 더하지 않으면 상대가 그만큼 내 차례를 일찍 넘길 수 있다. 화면 시계로 재므로, 내 화면이 느려 늦게 시작한 몫은 들어가지 않는다.
   * 돌아온 내가 처음부터 다시 보는 턴(told)에는, 안 때가 아니라 그 턴이 시작된 때에 더한다: 답한 기기에서는 그때 이미 날아가고 있었다
   */
  begin(turn: number) {
    const open = this.openAt(turn);
    const shown = this.fired.turn === turn - 1 ? (this.clock() - this.fired.clock) * 1000 : 0;
    this.begun.set(turn, Math.max(open, (this.pages.get(turn - 1)?.told ? this.openAt(turn - 1) : open) + shown));
  }

  /**
   * 이 화면이 멈춰 있던 만큼(ms) 판도 멈춰 있었던 것으로 치고 turn 턴부터 이어 간다 (남에게도 그렇게 알린다 — OnlineGame.thaw):
   * 그 턴이 시작된 때와 그 턴부터 둔 때를 그만큼 늦춘다. 멈춘 사이에 온 것이면 지금(now)이다.
   * 내가 보낸 것의 때(at)는 닿았는지 볼 때도 쓰므로(cut) 그대로 두고, 그다음 턴이 시작됐을 수 있는 때만 늦춘다 (내 한 발도 날아가다 멈춰 있었다)
   */
  thaw(turn: number, ms: number, now: number) {
    const late = (at: number) => Math.min(now, at + ms);
    for (const [n, b] of this.begun) if (n >= turn) this.begun.set(n, late(b));
    for (const [n, p] of this.pages) {
      if (n < turn) continue;
      if (p.by !== this.me) p.at = late(p.at);
      else this.begun.set(n + 1, Math.max(this.begun.get(n + 1) ?? 0, late(p.at)));
    }
  }

  /** 방송으로 기록을 들었다 (at = 보내졌을 수 있는 가장 이른 때). 아직 믿지 않는다 */
  hear(rec: TurnRecord, at: number) {
    this.heard.set(rec, at);
  }

  /** 방송으로 들은 기록이 보내졌을 수 있는 가장 이른 때 (들은 적 없으면 none) */
  sentAt(rec: TurnRecord, none = 0): number {
    return Math.max(this.asked, this.heard.get(rec) ?? none);
  }

  /** 받은 기록을 내 판에 적용한다 */
  use(rec: TurnRecord, now: number) {
    this.pages.set(rec.turn, { ...this.pages.get(rec.turn), at: this.sentAt(rec, now), by: rec.from, told: false });
  }

  /** 내 차례에 한 데까지 알렸다 */
  walk(l: Doing) {
    const list = this.shown.get(l.turn) ?? [];
    const last = list[list.length - 1];
    if (last && grows(last, l)) list.pop();
    list.push({ turn: l.turn, runs: [...l.runs], used: [...(l.used ?? [])] });
    this.shown.set(l.turn, list);
  }

  /** 내 기기에서 턴을 끝내고 보냈다 (mine = 내 탱크의 차례. 아니면 기준 기기로서 넘겼거나 AI 를 두었다) */
  send(rec: TurnRecord, now: number, mine: boolean, lost = false) {
    this.pages.set(rec.turn, { at: now, by: this.me, sent: mine ? rec : undefined, lost });
  }

  /** 연결이 끊겼다 이어졌다: 그 앞에 마지막으로 무언가 들은 때(since) 뒤에 보낸 것은 닿지 않았다 */
  cut(since: number) {
    for (const p of this.pages.values()) if (p.by === this.me && p.at > since) p.lost = true;
  }

  /** 그 차례에 내가 한 것: 보낸 기록 · 알린 것 */
  did(turn: number): Doing[] {
    const sent = this.pages.get(turn)?.sent;
    return [...(sent ? [sent] : []), ...(this.shown.get(turn) ?? [])];
  }

  /** 내 차례를 이 기록으로 지나가도 되는가: 내가 이미 보낸 바로 그 기록이거나, 시간이 정말 지나 넘어간 것 */
  passed(rec: TurnRecord, now: number): boolean {
    if (rec.from === this.me) return this.pages.get(rec.turn)?.sent === rec;
    return isSkip(rec, this.did(rec.turn)) && now >= this.openAt(rec.turn) + SKIP_MS;
  }

  /**
   * 확인한 답을 내 판으로 삼았다 (from = 답한 기기, at = 답의 턴이 시작된 때, asked = 청한 때).
   * how: back = 비웠다 돌아와 받았다 (답의 턴에 둔 것은 답한 기기에서 이미 날아가고 있다) · keep = 화면은 그대로 두고 이어 간다 ·
   * 없으면 이어 가며 청해 받았다 (방송하지 않고 답에만 실어 내 다음 차례를 줄이지 못하게, 보여 주는 시간을 그대로 더한다 — begin).
   * 내 판에 없던 턴 · 달라진 턴은 그 기기에게서 들은 것이 된다. 갈라졌으면 그 뒤의 것은 지운다 (청한 뒤의 것은 남긴다)
   */
  take(c: Checked, from: string, at: number, asked: number, now: number, how?: 'back' | 'keep') {
    const { turn } = c.snap;
    if (!c.same) for (const [n, p] of this.pages) if (n >= turn + c.records.length && p.at < asked) this.pages.delete(n);
    for (const n of c.news) this.pages.set(n, { ...this.pages.get(n), at: n < turn ? at : now, by: from, told: how === 'back' && n === turn });
    this.asked = asked;
    if (how === 'keep') return;
    // 화면은 그 턴의 처음부터 다시 시작한다
    this.begun.clear();
    this.begun.set(turn, at);
  }

  /**
   * 청했지만(asked = 그때) 아무도 답하지 않아 가진 상태로 이어 간다: 들었지만 아직 내 판에 적용하지 않은 기록은 언제 둔 것인지 모르므로 청한 때의 것으로 친다.
   * 잠든 사이에 온 말로 치면, 답하지 않은 기기가 이제 막 시작한 내 차례를 바로 넘길 수 있다
   */
  alone(asked: number) {
    this.asked = asked;
  }
}

/** 답을 받는 이 기기가 아는 것 */
export interface Known {
  /** 내 탱크의 번호 */
  me: number;
  /** 답한 기기 */
  from: string;
  /** 이 기기가 1턴부터 적용한 기록. 새로고침해서 아는 것이 없으면 null — 그때는 규칙대로 둔 판인지만 볼 수 있다 */
  log: readonly TurnLog[] | null;
  book: Book;
  /** 방송으로 들은 기록 (턴마다 하나. 내 화면이 아직 거기까지 가지 못했을 수 있다) */
  heard?: ReadonlyMap<number, TurnRecord>;
  /** 닿았을 내 기록이 없던 일이 되는 것(과 아래 on)을 몇 번까지 받아 주나 */
  undo: number;
  /**
   * 이어 가며 청했다 (비웠다 돌아온 것이 아니다): 그 앞 턴이 끝난 것도 이 답에서 처음 알게 된 내 차례가 이미 넘어갔다는 것은 undo 에 넣는다 —
   * 상대가 제 턴을 알려 주지 않고 시간을 끈 것일 수 있다
   */
  on?: boolean;
  now: number;
}

/** 확인을 마친 답 */
export interface Checked {
  /** 답한 기기가 있는 턴을 막 시작한 판 (이 기기가 다시 돌린 것) */
  snap: MatchSnapshot;
  /** 1턴부터 그 앞 턴까지의 기록 */
  log: TurnRecord[];
  /** 그 턴부터 이미 둔 기록 (빠짐없이 이어지는 데까지) */
  records: TurnRecord[];
  /** 위의 기록이 내 판과 한 턴도 다르지 않다 (한쪽이 더 나아갔을 수는 있다) */
  same: boolean;
  /** 내 판에 없거나 내 판과 다른 턴 */
  news: number[];
  /** snap 의 턴이 시작됐을 수 있는 가장 이른 때 */
  since: number;
  /** 닿았을 내 기록 가운데 없던 일이 되는 수 (known.undo 에서 뺀다) */
  undone: number;
  /** 마지막 기록까지 둔 판의 지문: 내 기록과 같은데 이것이 내 화면의 지문과 다르면, 내 화면의 판이 기록과 어긋난 것이다 */
  end?: { turn: number; hash: string };
}
export type Checker = (answer: NetMsg, known: Known) => Checked | null;

/** 방의 판 설정: 모든 기기와 서버(tank-finish)가 같은 규칙으로 정한다 (_shared/tank/replay.ts — 잠긴 열두빛 · 넘치는 아이템도 같게 고친다. 서든데스는 늘 켠다) */
export function gameOf(room: Room) {
  const seed = room.seed ?? 1;
  const mapId = roomMap(room.map, room.seed ?? 0);
  return { setups: roomSetups(room.players, seed, room.map), mapId, seed, options: roomOptions(room.wind ?? 'slow', room.mode ?? 'normal', mapId) };
}

/** 이 방의 판에서 받은 답을 확인하는 함수 */
export function checkerOf(room: Room): Checker {
  const g = gameOf(room);
  return (answer, known) => {
    try {
      return checkAnswer(new Match(g.setups, g.mapId, g.seed, g.options), answer, known);
    } catch {
      // 다시 돌리다 멈춘 기록 (규칙에 없는 값): 없는 답
      return null;
    }
  };
}

function checkAnswer(m: Match, a: NetMsg, k: Known): Checked | null {
  const turn: unknown = a.snap?.turn;
  const lists: unknown[] = [a.log, a.records ?? []];
  if (typeof turn !== 'number' || !Number.isInteger(turn) || turn < 1 || turn > MAX_TURNS || !lists.every((x) => Array.isArray(x) && x.length <= MAX_TURNS)) return null;
  const given = new Map<unknown, unknown>();
  for (const r of (lists as unknown[][]).flat()) {
    const n = (r as TurnLog | null)?.turn;
    if (!given.has(n)) given.set(n, r);
  }
  const { book } = k;
  const out: Checked = { snap: null as unknown as MatchSnapshot, log: [], records: [], same: true, news: [], since: 0, undone: 0 };
  let lost = 0;
  /** 내 판과 갈라진 뒤에 그 판의 턴이 시작됐을 수 있는 가장 이른 때 (내 판의 때는 갈라진 데까지만 쓸 수 있다) */
  let at = 0;
  /** 바로 앞 턴이 끝난 것을 이 답을 받기 전에 알고 있었다 */
  let knew = true;
  const openAt = (n: number) => (out.same ? Math.max(at, book.openAt(n)) : at);
  for (let n = 1; ; n++) {
    m.startTurn();
    // 물이 차올라 끝났다: 답한 기기가 있는 턴은 시작한 턴이므로 그 앞에서 끝날 수 없다
    if (m.over) return n > turn && reaches(n) ? out : null;
    if (n === turn) {
      out.snap = m.snapshot();
      if (k.log) out.since = openAt(n);
    }
    const raw = given.get(n);
    if (raw === undefined) return n >= turn && reaches(n) ? out : null;
    const rec = cleanTurn(raw, n);
    if (!rec) return null;
    const mine = m.current === k.me;
    // 내 탱크를 AI 가 두고 있는 판에는 다시 들어가지 않는다 (그런 기기는 판 상태가 아니라 거절을 보낸다)
    if (mine && (m.cur.ai || rec.ai)) return null;
    if (!k.log) out.news.push(n);
    else if (!fits(n, rec, mine)) return null;
    applyTurn(m, rec);
    (n < turn ? out.log : out.records).push(rec);
    if (m.over || !given.has(n + 1)) out.end = { turn: n, hash: m.stateHash() };
    if (m.over) return n >= turn && reaches(n + 1) ? out : null;
  }

  /** n 턴의 기록(rec)이 이 기기가 아는 것과 맞는가 */
  function fits(n: number, rec: TurnRecord, mine: boolean): boolean {
    const p = book.page(n);
    const had = k.log![n - 1] ?? p?.sent;
    const heard = k.heard?.get(n);
    const was = knew;
    knew = sameTurn(rec, had) || sameTurn(rec, heard);
    if (sameTurn(rec, had)) {
      if (!k.log![n - 1]) out.news.push(n);
      return true;
    }
    // 그 기기가 전에 나에게 보낸 것과 다르다
    if (had && p?.by === k.from) return false;
    at = openAt(n);
    if (mine && !sameTurn(rec, p?.sent)) {
      if (!isSkip(rec, book.did(n))) return false;
      at += SKIP_MS;
      if (at > k.now) return false;
      if (k.on && !was && !had) out.undone++;
    } else if (knew) at = Math.max(at, book.sentAt(heard!));
    // 내가 보낸 기록이 없던 일이 된다 (내 차례를 쏘지 않고 넘긴 것이었으면 잃는 것이 없다)
    if (had && p?.by === book.me && !(mine && !had.input)) {
      if (!p.lost) out.undone++;
      else if (mine) lost++;
    }
    if (out.undone > k.undo || lost > LOST_MAX) return false;
    if (had) out.same = false;
    out.news.push(n);
    return true;
  }

  /** 답이 next 앞까지다: 답한 기기가 나에게 보냈던 기록까지는 들어 있어야 한다 (이미 둔 판을 되돌리지 못하게) */
  function reaches(next: number): boolean {
    for (let n = next; n <= (k.log?.length ?? 0); n++) if (book.page(n)?.by === k.from) return false;
    return true;
  }
}
