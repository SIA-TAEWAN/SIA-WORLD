import type { MatchStatus, NetMsg, Room } from '../src/net/backend';
import type { RoomSession } from '../src/net/room';

/** 사람마다 한 자리인 온라인 방 (첫 사람이 방장). 편은 번갈아 앉는다 */
export const roomOf = (ids: string[], seed = 1): Room => ({
  id: 'r',
  lobby: 'l',
  name: 'n',
  map: 'hill' as Room['map'],
  status: 'playing',
  players: ids.map((id, i) => ({ id, name: id, tank: 'rat' as never, team: (i % 2) as 0 | 1, items: [] })),
  seed,
  host_id: ids[0],
  game_no: 1,
  created_at: '',
});

interface Dev {
  msgFns: Set<(m: NetMsg) => void>;
  presFns: Set<() => void>;
  reconnFns: Set<() => void>;
  present: Set<string>;
  away: Set<string>;
  awayMe: boolean;
  sent: NetMsg[];
  awayCalls: boolean[];
  up: boolean;
  /** 잠든 동안 온 말 (깨어나면 한꺼번에 듣는다). null = 깨어 있다 */
  held: NetMsg[] | null;
  /** 이 기기가 물으면 서버가 하는 답 · 물은 수 */
  status: MatchStatus | null;
  asked: number;
}

/** 여러 기기를 잇는 가짜 방 채널: 메시지 · 접속 · 자리 비움이 서로에게 간다 (online.test.ts · online-play.test.ts) */
export function linkedRoom(ids: string[]) {
  const devs = new Map<string, Dev>();
  /**
   * dropPresence = 자리 비움 변화가 남에게 가지 않는다 (늦거나 잃어버림). lose(m, 받는 기기) = 이 방송은 닿지 않는다.
   * unaware = 연결이 끊겼는데 아직 모르는 기기 (소켓이 죽은 것은 한참 뒤에야 안다)
   */
  const net = { dropPresence: false, lose: (_m: NetMsg, _to: string): boolean => false, unaware: new Set<string>() };
  const later = (f: () => void) => queueMicrotask(f);
  for (const id of ids) devs.set(id, { msgFns: new Set(), presFns: new Set(), reconnFns: new Set(), present: new Set(ids), away: new Set(), awayMe: false, sent: [], awayCalls: [], up: true, held: null, status: 'open', asked: 0 });
  // 받는 쪽은 복사본을 받는다 (방송은 글자로 오간다)
  const deliver = (o: Dev, m: NetMsg) => {
    if (o.held) o.held.push(m);
    else later(() => o.msgFns.forEach((f) => f(JSON.parse(JSON.stringify(m)))));
  };

  const session = (me: string) => {
    const d = devs.get(me)!;
    return {
      present: d.present,
      away: d.away,
      on: (fn: (m: NetMsg) => void) => (d.msgFns.add(fn), () => d.msgFns.delete(fn)),
      onPresence: (fn: () => void) => (d.presFns.add(fn), () => d.presFns.delete(fn)),
      onReconnect: (fn: () => void) => (d.reconnFns.add(fn), () => d.reconnFns.delete(fn)),
      online: () => d.up || net.unaware.has(me),
      send(m: NetMsg) {
        d.sent.push(m);
        if (!d.up) return;
        for (const [id, o] of devs) if (id !== me && o.up && o.present.has(me) && !net.lose(m, id)) deliver(o, m);
      },
      async setAway(v: boolean) {
        d.awayCalls.push(v);
        if (d.awayMe === v) return;
        d.awayMe = v;
        if (net.dropPresence || !d.up) return;
        for (const [id, o] of devs) {
          if (id === me || !o.up) continue;
          if (v) o.away.add(me);
          else o.away.delete(me);
          later(() => o.presFns.forEach((f) => f()));
        }
      },
    } as unknown as RoomSession;
  };

  return {
    net,
    devs,
    session,
    /** Backend.matchStatus 자리 */
    status: (id: string) => async () => {
      devs.get(id)!.asked++;
      return devs.get(id)!.status;
    },
    /** 누군가(고친 기기)가 이 기기에게 보낸 방송. 보낸 사람은 말하는 대로다 */
    tell: (to: string, m: NetMsg) => deliver(devs.get(to)!, { g: 1, ...m }),
    /** 연결이 끊긴다: 그 기기의 말은 나가지도 들어오지도 않고, 서로의 접속 목록에서 빠진다 */
    cut(...who: string[]) {
      for (const id of who) devs.get(id)!.up = false;
      for (const [k, o] of devs) {
        for (const id of who) if (k !== id) o.present.delete(id);
        if (who.includes(k)) o.present.forEach((x) => x !== k && o.present.delete(x));
      }
      for (const o of devs.values()) o.presFns.forEach((f) => f());
    },
    /** 다시 이어진다 (같은 때에 여럿일 수 있다) */
    heal(...who: string[]) {
      for (const id of who) devs.get(id)!.up = true;
      const on = [...devs].filter(([, o]) => o.up).map(([k]) => k);
      for (const [k, o] of devs) {
        if (!o.up) continue;
        for (const x of on) {
          o.present.add(x);
          if (x !== k && devs.get(x)!.awayMe) o.away.add(x);
          else o.away.delete(x);
        }
        o.presFns.forEach((f) => f());
      }
      for (const id of who) devs.get(id)!.reconnFns.forEach((f) => f());
    },
    /** 다른 기기들이 본 접속 목록에서 id 가 빠졌다 들어온다 (id 자신은 모른다) */
    blip(id: string) {
      for (const [k, o] of devs) {
        if (k === id) continue;
        o.present.delete(id);
        o.presFns.forEach((f) => f());
        o.present.add(id);
        o.presFns.forEach((f) => f());
      }
    },
    /** 기기가 잠든다: 소켓은 살아 있어 그동안 온 말이 쌓인다 */
    hold: (id: string) => void (devs.get(id)!.held = []),
    /** 깨어나 쌓인 말을 듣는다 */
    release(id: string) {
      const d = devs.get(id)!;
      const all = d.held ?? [];
      d.held = null;
      all.forEach((m) => deliver(d, m));
    },
    reconnect: (id: string) => devs.get(id)!.reconnFns.forEach((f) => f()),
  };
}
