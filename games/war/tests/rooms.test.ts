import { describe, expect, it } from 'vitest';
import { BEHIND_MS, ROOM_VERSION, WarRoom, canStart, cleanMeta, cleanStart, hostOf, isQuickCode, newRoomCode, roomsFrom, rulesGap, sideOwner, type MemberInfo, type StartMsg } from '../src/net/rooms.ts';
import type { Channel, Member, NetMsg } from '../src/net/channel.ts';
import { WAR_RULES } from '../src/rules.ts';
import { createLocalApi, type Store } from '../src/net/api.ts';

const m = (id: string, at: number, o: Partial<MemberInfo> = {}): MemberInfo => ({ id, at, name: id, side: -1, general: 'rat', ready: false, away: false, title: '', busy: false, rules: ROOM_VERSION, ...o });

/** 한 방 채널을 흉내 낸다 (presence · broadcast 를 곧바로 전한다). late 에 든 사람은 접속 정보가 아직 남에게 닿지 않았다 (메시지는 닿는다) */
function bus() {
  type Sub = { key: string; meta: unknown; pres: (l: Member<unknown>[]) => void; msg: (m: NetMsg) => void };
  const subs: Sub[] = [];
  const late = new Set<string>();
  const list = (to: string) => subs.filter(s => s.meta && (s.key === to || !late.has(s.key))).map(s => ({ key: s.key, meta: s.meta }));
  const presence = () => subs.forEach(s => s.pres(list(s.key)));
  const sent: NetMsg[] = [];
  function make<M>(_name: string, key: string): Channel<M> {
    const me: Sub = { key, meta: null, pres: () => undefined, msg: () => undefined };
    subs.push(me);
    const flush = presence;
    return {
      onPresence: cb => { me.pres = cb as unknown as Sub['pres']; },
      onMessage: cb => { me.msg = cb; },
      join: async meta => { me.meta = meta; flush(); },
      track: async meta => { me.meta = meta; flush(); },
      send: msg => { sent.push(msg); subs.filter(s => s !== me).forEach(s => s.msg(JSON.parse(JSON.stringify(msg)))); },
      leave: async () => { me.meta = null; flush(); },
      connected: () => true,
    };
  }
  return { make, sent, late, presence };
}

describe('1:1 대전 방 규칙', () => {
  it('진영은 먼저 들어온 사람 것, 둘 다 준비 + 진영이 갈리면 시작', () => {
    const a = m('a', 1, { side: 0, ready: true });
    const b = m('b', 2, { side: 0, ready: true });
    expect(sideOwner([b, a], 0)).toBe('a');
    expect(canStart([a, b])).toBe(false);
    expect(canStart([a, { ...b, side: 1 }])).toBe(true);
    expect(canStart([a, { ...b, side: 1, ready: false }])).toBe(false);
    expect(canStart([a])).toBe(false);
  });
  it('방장 = 먼저 들어온 사람, 숨긴 탭(away)은 방장을 넘긴다', () => {
    const a = m('a', 1);
    const b = m('b', 2);
    expect(hostOf([b, a])).toBe('a');
    expect(hostOf([{ ...a, away: true }, b])).toBe('b');
    expect(hostOf([{ ...a, away: true }, { ...b, away: true }])).toBe('a');
    // 세 번째 사람은 자리가 없다 (방장도 못 한다)
    expect(hostOf([{ ...a, away: true }, { ...b, away: true }, m('c', 3)])).toBe('a');
  });
  it('방 목록 · 시작 알림 검사', () => {
    const rooms = roomsFrom([
      { key: 'a', meta: { name: '가', room: 'abcd12', title: '', at: 1, busy: false } },
      { key: 'b', meta: { name: '나', room: 'abcd12', title: '', at: 2, busy: false } },
      { key: 'c', meta: { name: '다', room: 'zzzz99', title: '한판', at: 3, busy: false } },
      { key: 'd', meta: { name: '라', room: null, title: '', at: 4, busy: false } },
    ]);
    expect(rooms.map(r => [r.code, r.count, r.open, r.title])).toEqual([['zzzz99', 1, true, '한판'], ['abcd12', 2, false, '가의 방']]);
    // 빠른 대전 방은 누가 올려도 목록에 나오지 않는다 (남이 들어올 방이 아니다)
    const quickRoom = `q${'0123456789abcdef0123'}`;
    expect(isQuickCode(quickRoom)).toBe(true);
    expect(roomsFrom([{ key: 'q', meta: { name: '마', room: quickRoom, title: '', at: 1, busy: false } }])).toEqual([]);
    // 사람이 만든 방 코드 · 비슷한 글자는 빠른 대전 방이 아니다
    for (const c of [newRoomCode(), 'q', 'qabcd1', quickRoom.slice(0, -1), `${quickRoom}0`, `x${quickRoom.slice(1)}`, quickRoom.replace('f', 'g')]) expect(isQuickCode(c)).toBe(false);
    expect(cleanStart({ t: 'start', no: 1, seed: 5, players: [{ id: 'a', side: 0 }, { id: 'b', side: 0 }] })).toBeNull();
    expect(cleanStart({ t: 'start', no: 1, seed: 5, players: [{ id: 'a', side: 0, name: 'x', general: 'ox' }, { id: 'b', side: 1 }] })?.players[1]).toMatchObject({ id: 'b', side: 1, general: 'rat' });
    // 규칙 판본: 실린 값 그대로, 옛 메시지(없음)는 0
    expect(cleanStart({ t: 'start', no: 1, seed: 5, rules: 7, players: [{ id: 'a', side: 0 }, { id: 'b', side: 1 }] })?.rules).toBe(7);
    expect(cleanStart({ t: 'start', no: 1, seed: 5, players: [{ id: 'a', side: 0 }, { id: 'b', side: 1 }] })?.rules).toBe(0);
  });

  it('규칙 판본이 다르면 시작하지 않고, 옛 판본 쪽을 알려 준다', () => {
    const a = m('a', 1, { side: 0, ready: true });
    const b = m('b', 2, { side: 1, ready: true });
    expect(canStart([a, b])).toBe(true);
    expect(canStart([a, { ...b, rules: ROOM_VERSION - 1 }])).toBe(false);
    // 서버가 여는 판 전의 탭 (rules = WAR_RULES) 과는 짝이 되지 않고, 옛 탭에 새로고침을 안내한다
    expect(canStart([a, { ...b, rules: WAR_RULES }])).toBe(false);
    expect(rulesGap([{ ...a, rules: WAR_RULES }, b], 'a')).toBe('mine');
    expect(canStart([a, { ...b, rules: undefined }])).toBe(false); // 판본을 싣지 않는 옛 탭
    expect(rulesGap([a, b], 'a')).toBeNull();
    expect(rulesGap([a], 'a')).toBeNull();
    expect(rulesGap([a, { ...b, rules: ROOM_VERSION + 1 }], 'a')).toBe('mine');
    expect(rulesGap([a, { ...b, rules: ROOM_VERSION + 1 }], 'b')).toBe('theirs');
    expect(rulesGap([a, { ...b, rules: undefined }], 'a')).toBe('theirs');
  });

  it('방: 판본이 다르면 시작하지 않고, 다른 판본의 시작 알림 · 이어 하기도 받지 않는다', async () => {
    const { make, sent } = bus();
    let t = 100;
    const now = () => t++;
    const host = new WarRoom(make, 'abcd23', { id: 'a', name: 'A' }, 'rat', '', now);
    const old = new WarRoom(make, 'abcd23', { id: 'b', name: 'B' }, 'horse', '', now, ROOM_VERSION - 1);
    await host.join();
    await old.join();
    const refused: number[] = [];
    old.onRulesRefused = r => refused.push(r);
    host.setSide(0, 'rat');
    old.setSide(1, 'horse');
    host.setReady(true);
    old.setReady(true);
    expect(host.current).toBeNull(); // 방장이 판본 차이를 보고 시작하지 않는다
    expect(sent.some(x => x.t === 'start')).toBe(false);
    // 판본 검사를 모르는 방장이 보낸 시작 알림도 받지 않고 준비를 푼다
    const msg: StartMsg = { t: 'start', no: 999, seed: 1, rules: ROOM_VERSION, players: [{ id: 'a', name: 'A', side: 0, general: 'rat' }, { id: 'b', name: 'B', side: 1, general: 'horse' }] };
    host.send(msg);
    host.send(msg); // 다시 보내기는 한 번만 알린다
    expect(old.current).toBeNull();
    expect(old.mine.ready).toBe(false);
    expect(refused).toEqual([ROOM_VERSION]);
    // 이어 하기도 판본이 다르면 받지 않는다
    const re = new WarRoom(make, 'zzzz23', { id: 'b', name: 'B' }, 'horse', '', now, ROOM_VERSION - 1);
    expect(re.resume(msg)).toBe(false);
    const re2 = new WarRoom(make, 'zzzz24', { id: 'b', name: 'B' }, 'horse', '', now);
    expect(re2.resume(msg)).toBe(true);
  });

  it('방: 같은 판본이면 시작한다 (시작 알림에 판본)', async () => {
    const { make, sent } = bus();
    let t = 100;
    const now = () => t++;
    const a = new WarRoom(make, 'abcd23', { id: 'a', name: 'A' }, 'rat', '', now);
    const b = new WarRoom(make, 'abcd23', { id: 'b', name: 'B' }, 'horse', '', now);
    await a.join();
    await b.join();
    a.setSide(0, 'rat');
    b.setSide(1, 'horse');
    a.setReady(true);
    b.setReady(true);
    expect(a.current?.rules).toBe(ROOM_VERSION);
    expect(b.current?.no).toBe(a.current?.no);
    expect(sent.find(x => x.t === 'start')?.rules).toBe(ROOM_VERSION);
    await a.leave();
    await b.leave();
  });

  /** 서버 없이 판을 시작한 방 (a = 먼저 들어온 사람). clock.a · clock.b = 두 기기의 시계 */
  async function playing() {
    const w = bus();
    const clock = { a: 100, b: 5000 };
    const a = new WarRoom(w.make, 'abcd23', { id: 'a', name: 'A' }, 'rat', '', () => clock.a++);
    const b = new WarRoom(w.make, 'abcd23', { id: 'b', name: 'B' }, 'horse', '', () => clock.b++);
    await a.join();
    await b.join();
    a.setSide(0, 'rat');
    b.setSide(1, 'horse');
    const hosts = () => [a.isHost(), b.isHost()];
    return { ...w, clock, a, b, hosts, start: () => { a.setReady(true); b.setReady(true); expect(b.current?.no).toBe(a.current?.no); expect(a.current).not.toBeNull(); } };
  }

  it('판 중에 자리를 비웠다 돌아온 사람은 방장을 되찾지 않는다 — 남아 있던 상대가 그대로 방장이다', async () => {
    const w = await playing();
    // 대기실에서는 탭을 숨겼다 돌아와도 순서가 그대로다 (초대 링크를 보내고 온 사람이 자리를 잃지 않게)
    const at0 = w.a.mine.at;
    w.a.setAway(true);
    expect(w.hosts()).toEqual([false, true]);
    w.a.setAway(false);
    expect(w.a.mine.at).toBe(at0);
    expect(w.hosts()).toEqual([true, false]);
    w.start();
    // 먼저 들어온 a 가 숨겼다 돌아온다 (a 의 시계는 b 보다 느리다)
    w.a.setAway(true);
    expect(w.hosts()).toEqual([false, true]);
    w.a.setAway(false);
    expect(w.hosts()).toEqual([false, true]);
    expect(w.a.joinedAt).toBe(at0); // 방 목록의 순서는 처음 들어온 때 그대로
    // b 가 비우면 a, b 가 돌아와도 a 가 그대로
    w.b.setAway(true);
    expect(w.hosts()).toEqual([true, false]);
    w.b.setAway(false);
    expect(w.hosts()).toEqual([true, false]);
    // 연결이 끊긴 것을 안 a 는 미리 넘겨 둔다
    w.a.yieldHost();
    expect(w.hosts()).toEqual([false, true]);
    // 판 중에 들어온 다른 사람은 방장 자리에 끼지 못한다 (a 는 이제 그 사람보다도 늦게 들어온 사람이다)
    const c = new WarRoom(w.make, 'abcd23', { id: 'c', name: 'C' }, 'rat', '', () => w.clock.b++);
    await c.join();
    w.a.yieldHost();
    w.b.setAway(true);
    expect(w.hosts()).toEqual([true, false]);
    await c.leave();
    // 판이 없으면 아무 일도 없다
    w.a.endGame();
    const at1 = w.a.mine.at;
    w.a.yieldHost();
    expect(w.a.mine.at).toBe(at1);
    await w.a.leave();
    await w.b.leave();
  });

  it('돌아온 사람은 답해 준 상대의 뒤에 선다 (standBehind): 접속 목록이 옛것이거나 비어 있어도, 상대 시계가 앞서 있어도 방장을 되찾지 않는다', async () => {
    const w = await playing();
    w.start();
    // a 의 연결이 끊긴 사이 b 도 화면을 가렸다 돌아왔다 → b 의 '들어온 때'가 늦춰졌는데 a 는 모른다 (a 의 시계는 한참 느리다)
    const list = w.a.members.map(x => ({ ...x }));
    w.a.yieldHost();
    w.clock.b = 90_000;
    w.b.setAway(true);
    w.b.setAway(false);
    expect(w.b.mine.at).toBeGreaterThan(w.a.mine.at);
    // 목록만 보면 a 가 먼저 들어온 사람이다
    expect(w.hosts()).toEqual([true, false]);
    // b 가 답장에 적은 때를 보고 그 뒤에 선다 (a 가 아는 목록은 옛것이어도)
    w.a.members = list;
    w.a.standBehind('b', w.b.mine.at);
    expect(w.a.mine.at).toBe(w.b.mine.at + 1);
    expect(w.hosts()).toEqual([false, true]);
    // 판 중이 아니면 순서를 바꾸지 않는다 · 답장에 때가 없으면 (옛 판본 탭) 목록에서 아는 상대의 뒤에 선다
    const at = w.a.mine.at;
    w.b.yieldHost();
    expect(w.hosts()).toEqual([true, false]);
    w.a.standBehind('b');
    expect(w.a.mine.at).toBe(w.b.mine.at + 1);
    expect(w.a.mine.at).toBeGreaterThan(at);
    expect(w.hosts()).toEqual([false, true]);
    // 이상한 값은 듣지 않는다
    for (const bad of [Infinity, Number.NaN, 1e300, '9' as unknown as number]) {
      w.a.standBehind('b', bad);
      expect(w.a.mine.at).toBe(w.b.mine.at + 1);
    }

    // 막 다시 이어져 상대가 접속 목록에 아직 없다: 나 혼자로 보여도 답해 준 상대가 방장이다. 끝내 안 보이면 나간 것이니 내가 맡는다
    w.late.add('b');
    w.presence();
    expect(w.a.members.map(x => x.id)).toEqual(['a']);
    w.a.standBehind('b', w.b.mine.at);
    expect(w.a.isHost()).toBe(false);
    w.clock.a += BEHIND_MS;
    expect(w.a.isHost()).toBe(true);
    w.a.standBehind('b', w.b.mine.at);
    expect(w.a.isHost()).toBe(false);
    w.late.delete('b');
    w.presence();
    expect(w.hosts()).toEqual([false, true]);
    // 보이던 상대가 떠나면 (기다리지 않고) 바로 맡는다
    w.a.standBehind('b', w.b.mine.at);
    expect(w.a.isHost()).toBe(false);
    await w.b.leave();
    expect(w.a.isHost()).toBe(true);
    const last = w.a.mine.at;
    w.a.endGame();
    w.a.standBehind('b', last + 1000);
    expect(w.a.mine.at).toBe(last);
    await w.a.leave();
  });

  it('끝난 판의 방을 떠난 뒤에도 채널을 잠깐 열어 둔다 (linger): 묻는 말에 답하고, 상대가 끝을 받으면 · 시간이 지나면 · 아주 나가면 닫는다', async () => {
    for (const how of ['done', 'time', 'leave'] as const) {
      const w = await playing();
      w.start();
      w.a.endGame(true);
      const heard: string[] = [];
      const old: string[] = [];
      w.a.onMsg((m) => old.push(m.t));
      let closed = false;
      const done = w.a.linger(how === 'time' ? 20 : 60_000, (m) => {
        heard.push(m.t);
        if (m.t === 'need') w.a.send({ t: 'sync', g: 'g' });
        return m.t === 'done';
      }).then(() => { closed = true; });
      const got: string[] = [];
      w.b.onMsg((m) => got.push(m.t));
      w.b.send({ t: 'need', g: 'g', have: 1 });
      expect(heard).toEqual(['need']);
      expect(old).toEqual([]);                    // 화면 쪽은 이미 나간 방이다
      expect(got).toEqual(['sync']);
      expect(w.b.opponentHere('a')).toBe(true);   // 상대에게는 아직 있는 사람이다 (방장을 넘겨받고 묻기를 그만두지 않게)
      expect(closed).toBe(false);
      if (how === 'done') w.b.send({ t: 'done', g: 'g' });
      if (how === 'leave') await w.a.leave();
      await done;
      expect(closed).toBe(true);
      expect(w.b.opponentHere('a')).toBe(false);
      w.b.send({ t: 'need', g: 'g', have: 1 });
      expect(heard.filter(t => t === 'need')).toHaveLength(1);
      await w.b.leave();
    }
    // 판 중이거나 남은 시간이 없으면 그냥 나간다
    for (const ms of [0, 60_000]) {
      const w = await playing();
      w.start();
      if (!ms) w.a.endGame(true);
      await w.a.linger(ms, () => false);
      expect(w.b.opponentHere('a')).toBe(false);
      await w.b.leave();
    }
  });

  it('나간 방에는 내 정보를 더 올리지 않는다 (판 화면은 방을 나간 뒤에도 안내 창을 닫을 때까지 남는다)', async () => {
    const w = await playing();
    w.start();
    // 돌아오기를 그만둔 기기: 판을 둔 채 방부터 나간다 → 상대가 바로 방장이다
    await w.a.leave();
    expect(w.b.opponentHere('a')).toBe(false);
    expect(w.b.isHost()).toBe(true);
    // 그 뒤에 화면을 가렸다 다시 보고 · 창을 닫는다 — 다시 '방에 있는 사람'으로 보이지 않는다
    w.a.setAway(true);
    w.a.setAway(false);
    w.a.yieldHost();
    w.a.endGame();
    expect(w.a.current).toBeNull();
    expect(w.b.opponentHere('a')).toBe(false);
    expect(w.b.isHost()).toBe(true);
    await w.b.leave();
  });
});

describe('1:1 판은 서버가 연다 (178_war_pvp_match.sql)', () => {
  const mem = (): Store => {
    const m = new Map<string, string>();
    return { getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: k => void m.delete(k) };
  };
  const A = '11111111-1111-4111-8111-111111111111';
  const B = '22222222-2222-4222-8222-222222222222';
  const tick = async () => { for (let i = 0; i < 5; i++) await new Promise(r => setTimeout(r, 0)); };
  /** 같은 '서버'(저장소)를 쓰는 두 사람의 api */
  function pair() {
    const store = mem();
    const apiA = createLocalApi(store, 'k', { me: A });
    const apiB = createLocalApi(store, 'k', { me: B });
    return { apiA, apiB };
  }

  it('방장이 서버에서 받은 번호 · 씨앗으로 시작하고, 손님은 서버 판에 들어간 뒤 같은 판을 시작한다', async () => {
    const { make, sent } = bus();
    const { apiA, apiB } = pair();
    let t = 100;
    const now = () => t++;
    const a = new WarRoom(make, 'abcd23', { id: A, name: 'A' }, 'rat', '', now);
    const b = new WarRoom(make, 'abcd23', { id: B, name: 'B' }, 'horse', '', now);
    const opened: [string, string, number][] = [];
    a.server = { open: (c, o, sd) => { opened.push([c, o, sd]); return apiA.pvpOpen(c, o, sd); }, join: k => apiA.pvpJoin(k), void: k => apiA.pvpVoid(k) };
    b.server = { open: (c, o, sd) => apiB.pvpOpen(c, o, sd), join: k => apiB.pvpJoin(k), void: k => apiB.pvpVoid(k) };
    await a.join();
    await b.join();
    a.setSide(0, 'rat');
    b.setSide(1, 'horse');
    a.setReady(true);
    b.setReady(true);
    expect(a.current).toBeNull(); // 서버 답을 기다린다
    await tick();
    expect(opened).toEqual([['abcd23', B, 0]]);
    expect(a.current).not.toBeNull();
    expect(b.current).toEqual(a.current);
    expect(sent.filter(x => x.t === 'start')).toHaveLength(1);
    // 손님이 들어간 판이라 기록을 받는다 (둘 다 보내도 한 번)
    const room = `abcd23:${a.current!.no}`;
    const log = [['q', 1]] as never;
    const r1 = await apiB.pvpFinish({ room, seed: 0, players: ['x', 'y'], log }, B);
    expect(r1?.error).toBeUndefined();
    expect(r1).toMatchObject({ recorded: true, winner: 0 });
    expect(await apiA.pvpFinish({ room, seed: 0, players: [A, B], log }, A)).toMatchObject({ recorded: false, winner: 0 });
  });

  it('서버가 열지 않은 판 · 손님이 들어가지 않은 판은 기록하지 않는다', async () => {
    const { apiA, apiB } = pair();
    const log = [['q', 1]] as never;
    expect(await apiA.pvpFinish({ room: 'abcd23:1', seed: 0, players: [A, B], log }, A)).toMatchObject({ recorded: false, error: 'no game' });
    const o = await apiA.pvpOpen('abcd23', B, 0);
    const room = `abcd23:${o!.no}`;
    expect(await apiA.pvpFinish({ room, seed: 0, players: [A, B], log }, A)).toMatchObject({ recorded: false, error: 'not joined' });
    // 방장은 자기 판에 손님으로 들어갈 수 없다
    expect(await apiA.pvpJoin(room)).toBeNull();
    expect(await apiB.pvpJoin(room)).toMatchObject({ seed: o!.seed, players: [A, B] });
  });

  it('테스트 모드 pvpJoin: 방장이 쓴 판이 손님 탭에 늦게 보여도 기다렸다가 들어간다', async () => {
    // 두 탭은 localStorage 를 같이 쓰지만 방장 탭이 쓴 값이 손님 탭에 조금 늦게 보일 수 있다 (E2E war-pvp 가 가끔 깨지던 까닭)
    const host = mem();
    const guest = mem();
    const apiA = createLocalApi(host, 'k', { me: A });
    let waits = 0;
    const apiB = createLocalApi(guest, 'k', { me: B, wait: async () => { if (++waits === 3) guest.setItem('k', host.getItem('k')!); } });
    const o = await apiA.pvpOpen('abcd23', B, 0);
    expect(await apiB.pvpJoin(`abcd23:${o!.no}`)).toMatchObject({ seed: o!.seed, players: [A, B] });
    expect(waits).toBe(3);
  });

  it('테스트 모드 pvpJoin: 끝내 안 보이는 판은 몇 번 기다린 뒤 null (끝없이 기다리지 않는다)', async () => {
    let waits = 0;
    const api = createLocalApi(mem(), 'k', { me: B, wait: async () => { waits++; } });
    expect(await api.pvpJoin('abcd23:1')).toBeNull();
    expect(waits).toBeGreaterThan(0);
    expect(waits).toBeLessThan(20);
  });

  it('손님: 서버 판과 다른 시작 알림은 받지 않고 refuse 를 보내 방장도 방으로 돌아간다', async () => {
    const { make, sent } = bus();
    const { apiA, apiB } = pair();
    let t = 100;
    const now = () => t++;
    const a = new WarRoom(make, 'abcd23', { id: A, name: 'A' }, 'rat', '', now);
    const b = new WarRoom(make, 'abcd23', { id: B, name: 'B' }, 'horse', '', now);
    // 방장이 서버 씨앗과 다른 씨앗을 보낸다
    a.server = { open: async (c, o, sd) => { const r = await apiA.pvpOpen(c, o, sd); return r && { ...r, seed: r.seed + 1 }; }, join: k => apiA.pvpJoin(k), void: k => apiA.pvpVoid(k) };
    b.server = { open: (c, o, sd) => apiB.pvpOpen(c, o, sd), join: k => apiB.pvpJoin(k), void: k => apiB.pvpVoid(k) };
    const refusedA: boolean[] = [];
    const refusedB: boolean[] = [];
    a.onRefused = mine => refusedA.push(mine);
    b.onRefused = mine => refusedB.push(mine);
    await a.join();
    await b.join();
    a.setSide(0, 'rat');
    b.setSide(1, 'horse');
    a.setReady(true);
    b.setReady(true);
    await tick();
    expect(b.current).toBeNull();
    expect(b.mine.ready).toBe(false);
    expect(refusedB).toEqual([true]);
    expect(sent.some(x => x.t === 'refuse')).toBe(true);
    expect(a.current).toBeNull();
    expect(refusedA).toEqual([false]);
    // 손님이 들어갔던 그 판은 서버에서도 없던 일이 됐다 (방장이 뒤에 혼자 '내가 이김'을 보내도 기록되지 않는다)
    const no = (sent.find(x => x.t === 'start') as unknown as StartMsg).no;
    expect(await apiA.pvpFinish({ room: `abcd23:${no}`, seed: 0, players: [A, B], log: [['q', 1]] as never }, A)).toMatchObject({ recorded: false, error: 'no game' });
  });

  /** 두 사람이 서버 판을 시작한 방 (a 방장 · b 손님). voidA = 방장의 '판 접기' 를 바꿔 끼운다 */
  async function started(voidA?: (k: string, real: (k: string) => Promise<boolean>) => Promise<boolean>) {
    const { make, sent } = bus();
    const { apiA, apiB } = pair();
    let t = 100;
    const now = () => t++;
    const a = new WarRoom(make, 'abcd23', { id: A, name: 'A' }, 'rat', '', now);
    const b = new WarRoom(make, 'abcd23', { id: B, name: 'B' }, 'horse', '', now);
    const asked: string[] = [];
    const joinsA: string[] = [];
    const realA = (k: string) => apiA.pvpVoid(k);
    a.server = { open: (c, o, sd) => apiA.pvpOpen(c, o, sd), join: k => { joinsA.push(k); return apiA.pvpJoin(k); }, void: (k) => { asked.push(k); return voidA ? voidA(k, realA) : realA(k); } };
    b.server = { open: (c, o, sd) => apiB.pvpOpen(c, o, sd), join: k => apiB.pvpJoin(k), void: k => apiB.pvpVoid(k) };
    a.voidRetryMs = [0, 0];
    const refusedA: boolean[] = [];
    a.onRefused = mine => refusedA.push(mine);
    await a.join();
    await b.join();
    a.setSide(0, 'rat');
    b.setSide(1, 'horse');
    a.setReady(true);
    b.setReady(true);
    await tick();
    expect(a.current).not.toBeNull();
    expect(b.current).toEqual(a.current);
    const no = a.current!.no;
    /** 상대 기기(손님)가 방에 보낸 것처럼 메시지를 넣는다 */
    const fromB = make<unknown>('war:abcd23', B);
    return { a, b, apiA, apiB, sent, refusedA, asked, joinsA, no, room: `abcd23:${no}`, say: (msg: NetMsg) => fromB.send(msg) };
  }
  const WIN_B = [['q', 0]] as never; // 청군(a) 항복 = 손님 b 가 이겼다는 기록

  it("상대의 'refuse' 만으로는 판을 접지 않는다: 서버가 받아 주지 않으면 판은 그대로 간다 (한 판에 한 번만 묻는다)", async () => {
    const w = await started(async () => false);
    // 다른 판 번호 · 내가 보낸 것은 묻지도 않는다 (아직 한 번도 묻지 않은 판에서 본다)
    w.say({ t: 'refuse', no: w.no + 1, from: B });
    w.say({ t: 'refuse', no: w.no, from: A });
    await tick();
    expect(w.asked).toEqual([]);
    w.say({ t: 'refuse', no: w.no, from: B });
    await tick();
    expect(w.asked).toEqual([w.room]);
    expect(w.a.current?.no).toBe(w.no);
    expect(w.refusedA).toEqual([]);
    w.say({ t: 'refuse', no: w.no, from: B });
    await tick();
    expect(w.asked).toHaveLength(1);
    expect(w.a.current?.no).toBe(w.no);
  });

  /** 두 사람(파란 쪽 A · 붉은 쪽 B)의 'start' */
  const startOf = (o: { no: number; seed: number }, other = B): StartMsg => (
    { t: 'start', no: o.no, seed: o.seed, rules: ROOM_VERSION, players: [{ id: A, name: 'A', side: 0, general: 'rat' }, { id: other, name: 'X', side: 1, general: 'horse' }] });

  it("판 중에 온 다른 판의 'start' 는 받지 않는다: 서버 판에 들어가지 않고, 그 판의 'refuse' 로 두던 판을 접지도 않는다", async () => {
    const w = await started();
    // 상대의 고친 기기가 같은 두 사람의 판을 하나 더 열고 'start' 를 보낸다
    const o = await w.apiB.pvpOpen('abcd23', A, 1);
    const fake = startOf(o!);
    expect(fake.no).toBeGreaterThan(w.no);
    w.say(fake);
    await tick();
    expect(w.joinsA).toEqual([]);            // 그 판에 들어가지 않았다
    expect(w.a.current?.no).toBe(w.no);      // 지금 판은 화면의 판 그대로
    expect(w.sent.filter(x => x.t === 'refuse' && x.no === fake.no && x.from === A)).toHaveLength(1); // 그 판에 없다고 답한다
    // 그 판에 '못 들어왔다'고 알려 와도 두던 판은 그대로 간다 (서버에 묻지도 않는다)
    w.say({ t: 'refuse', no: fake.no, from: B });
    await tick();
    expect(w.asked).toEqual([]);
    expect(w.a.current?.no).toBe(w.no);
    expect(w.refusedA).toEqual([]);
    // 들어가지 않은 판이라, 보낸 쪽 혼자 보내는 '내가 이김'은 기록되지 않는다 — 두던 판은 그대로 서버에 있다
    expect(await w.apiB.pvpFinish({ room: `abcd23:${fake.no}`, seed: 0, players: [A, B], log: WIN_B }, B)).toMatchObject({ recorded: false, error: 'not joined' });
    expect(await w.apiA.pvpVoid(w.room)).toBe(true); // (막 열린 판이라 아직 무를 수 있다 = 서버에 그대로 있었다)
    await w.a.leave();
    await w.b.leave();
  });

  it("내가 준비하지 않았거나 자리에 없는 사람과의 'start' 는 받지 않는다 (서버 판에 들어가지 않는다)", async () => {
    const T = '33333333-3333-4333-8333-333333333333';
    const { make, sent } = bus();
    const store = mem();
    const apiA = createLocalApi(store, 'k', { me: A });
    const apiB = createLocalApi(store, 'k', { me: B });
    const apiT = createLocalApi(store, 'k', { me: T });
    let t = 100;
    const now = () => t++;
    const a = new WarRoom(make, 'abcd23', { id: A, name: 'A' }, 'rat', '', now);
    const b = new WarRoom(make, 'abcd23', { id: B, name: 'B' }, 'horse', '', now);
    const joins: string[] = [];
    const refused: boolean[] = [];
    a.server = { open: (c, o, sd) => apiA.pvpOpen(c, o, sd), join: k => { joins.push(k); return apiA.pvpJoin(k); }, void: k => apiA.pvpVoid(k) };
    a.onRefused = mine => refused.push(mine);
    await a.join();
    await b.join();
    a.setSide(0, 'rat');
    b.setSide(1, 'horse');
    const fromB = make<unknown>('war:abcd23', B);
    const fromT = make<unknown>('war:abcd23', T);
    const refusals = (no: number) => sent.filter(x => x.t === 'refuse' && x.no === no && x.from === A).length;
    // ① 나는 아직 준비하지 않았다: 자리의 상대가 판을 열고 'start' 를 보내도 시작되지 않는다
    const o1 = await apiB.pvpOpen('abcd23', A, 1);
    fromB.send(startOf(o1!));
    await tick();
    expect(joins).toEqual([]);
    expect(a.current).toBeNull();
    expect(refusals(o1!.no)).toBe(1);
    // ② 준비는 했지만 'start' 의 상대가 이 방의 자리에 없는 사람이다 (방 코드를 아는 다른 사람이 자기 판을 열어 보냈다).
    // 접속 정보가 늦는 것일 수 있어 잠깐 들고 있다가, 끝내 접속 목록에 보이지 않으면 거절한다
    a.setReady(true);
    a.startHoldMs = 0;
    const o2 = await apiT.pvpOpen('abcd23', A, 1);
    fromT.send(startOf(o2!, T));
    expect(refusals(o2!.no)).toBe(0);
    await tick();
    expect(joins).toEqual([]);
    expect(a.current).toBeNull();
    expect(refusals(o2!.no)).toBe(1);
    expect(a.mine.ready).toBe(true); // 내 준비는 그대로다 (자리의 상대를 기다린다)
    expect(refused).toEqual([]);
    // 들어가지 않았으므로 그 판들은 누구의 기록도 되지 않는다
    expect(await apiT.pvpFinish({ room: `abcd23:${o2!.no}`, seed: 0, players: [A, T], log: WIN_B }, T)).toMatchObject({ recorded: false, error: 'not joined' });
    // ③ 준비했고 자리의 상대가 보낸 판은 받는다
    const o3 = await apiB.pvpOpen('abcd23', A, 1);
    fromB.send(startOf(o3!));
    await tick();
    expect(joins).toEqual([`abcd23:${o3!.no}`]);
    expect(a.current?.no).toBe(o3!.no);
    await a.leave();
    await b.leave();
  });

  /** 손님(a)이 준비하고 상대(b)의 'start' 를 기다리는 방. joins 의 go() 를 부르면 들어가기의 답이 온다 */
  async function waitingGuest() {
    const w = bus();
    const { apiA, apiB } = pair();
    let t = 100;
    const now = () => t++;
    const a = new WarRoom(w.make, 'abcd23', { id: A, name: 'A' }, 'rat', '', now);
    const b = new WarRoom(w.make, 'abcd23', { id: B, name: 'B' }, 'horse', '', now);
    const joins: { key: string; go: (fail?: boolean) => void }[] = [];
    a.server = {
      open: (c, o, sd) => apiA.pvpOpen(c, o, sd),
      join: k => new Promise(done => { joins.push({ key: k, go: fail => { if (fail) done(null); else void apiA.pvpJoin(k).then(done); } }); }),
      void: k => apiA.pvpVoid(k),
    };
    await b.join();
    await a.join();
    b.setSide(1, 'horse');
    a.setSide(0, 'rat');
    a.setReady(true);
    const start = startOf((await apiB.pvpOpen('abcd23', A, 1))!);
    const fromB = w.make<unknown>('war:abcd23', B);
    const refusals = () => w.sent.filter(x => x.t === 'refuse' && x.no === start.no && x.from === A).length;
    return { ...w, a, b, joins, start, say: () => fromB.send(start), refusals, close: async () => { await a.leave(); await b.leave(); } };
  }

  it("서버 판에 들어가는 사이 준비를 풀어도, 다시 온 같은 'start' 를 거절하지 않는다 — 판은 그대로 시작된다", async () => {
    const w = await waitingGuest();
    w.say();
    await tick();
    expect(w.joins).toHaveLength(1);
    w.a.setReady(false);
    w.say(); // 방장이 몇 번 다시 보내는 'start'
    await tick();
    expect(w.refusals()).toBe(0); // 거절하면 방장은 서버에 물어 판을 접는데, 내 들어가기는 성공해 나 혼자 판에 남는다
    expect(w.joins).toHaveLength(1);
    w.joins[0].go();
    await tick();
    expect(w.a.current?.no).toBe(w.start.no);
    expect(w.refusals()).toBe(0);
    await w.close();
  });

  it("들어가지 못한 판의 'start' 가 다시 오면 다시 거절한다 (첫 'refuse' 가 닿지 않았을 수 있다)", async () => {
    const w = await waitingGuest();
    w.say();
    await tick();
    w.joins[0].go(true);
    await tick();
    expect(w.a.current).toBeNull();
    expect(w.refusals()).toBe(1);
    w.say();
    await tick();
    expect(w.refusals()).toBe(2);
    expect(w.joins).toHaveLength(1); // 다시 들어가지는 않는다
    await w.close();
  });

  it("'start' 가 보낸 사람의 접속 정보보다 먼저 오면 들고 있다가, 접속 목록에 보이면 시작한다 (거절하지 않는다)", async () => {
    const w = await waitingGuest();
    // b 의 접속 정보가 아직 닿지 않았다: 내 화면에는 나 혼자다
    w.late.add(B);
    w.presence();
    expect(w.a.opponent()).toBeUndefined();
    w.say();
    w.say();
    await tick();
    expect(w.refusals()).toBe(0);
    expect(w.joins).toEqual([]);
    w.late.delete(B);
    w.presence();
    await tick();
    expect(w.joins.map(x => x.key)).toEqual([`abcd23:${w.start.no}`]);
    w.joins[0].go();
    await tick();
    expect(w.a.current?.no).toBe(w.start.no);
    expect(w.refusals()).toBe(0);
    await w.close();

    // 들고 있는 사이 내가 준비를 풀었으면, 보이는 때에 거절한다
    const x = await waitingGuest();
    x.late.add(B);
    x.presence();
    x.say();
    x.a.setReady(false);
    x.late.delete(B);
    x.presence();
    await tick();
    expect(x.joins).toEqual([]);
    expect(x.refusals()).toBe(1);
    await x.close();
  });

  it("들고 있던 'start' 는 버려지지 않는다: 방을 나가거나 다른 판을 시작하면 거절한다 (보낸 쪽이 혼자 판에 남지 않게)", async () => {
    const w = await waitingGuest();
    w.late.add(B);
    w.presence();
    w.say();
    expect(w.refusals()).toBe(0);
    await w.a.leave();
    expect(w.refusals()).toBe(1);
    await w.b.leave();

    // 접속 목록에 없는 사람(T)의 'start' 를 들고 있는 사이 자리의 상대(b)와 판이 시작된다
    const T = '33333333-3333-4333-8333-333333333333';
    const x = await waitingGuest();
    x.make<unknown>('war:abcd23', T).send(startOf({ no: x.start.no - 1, seed: 1 }, T));
    x.say();
    await tick();
    x.joins[0].go();
    await tick();
    expect(x.a.current?.no).toBe(x.start.no);
    expect(x.sent.filter(m => m.t === 'refuse' && m.from === A).map(m => m.no)).toEqual([x.start.no - 1]);
    await x.close();
  });

  it('끝난 판에 답하려고 열어 둔 방(linger)에서는 새 판이 시작되지 않는다 (준비를 눌러 둔 채 나갔어도)', async () => {
    const w = await started();
    w.a.endGame(true);
    w.b.endGame();
    w.a.setReady(true);
    void w.a.linger(60_000, () => false);
    expect(w.b.opponent()?.ready).toBe(false);
    w.b.setReady(true);
    await tick();
    expect([w.a.current, w.b.current]).toEqual([null, null]);
    expect(w.sent.filter(m => m.t === 'start')).toHaveLength(1);
    await w.a.leave();
    await w.b.leave();
  });

  it("서버 판에 들어가는 사이 다른 판이 시작됐으면 늦게 들어간 판은 없던 일로 하고 'refuse' 로 알린다 (보낸 쪽이 혼자 남지 않게)", async () => {
    for (const firstDone of [0, 1] as const) {
      const { make, sent } = bus();
      const { apiA, apiB } = pair();
      let t = 100;
      const now = () => t++;
      const a = new WarRoom(make, 'abcd23', { id: A, name: 'A' }, 'rat', '', now);
      const b = new WarRoom(make, 'abcd23', { id: B, name: 'B' }, 'horse', '', now);
      // 들어가기의 답을 손으로 돌려준다 (두 판에 거의 같이 들어가는 중)
      const waiting: { key: string; go: () => void }[] = [];
      const voided: string[] = [];
      const refused: boolean[] = [];
      a.server = {
        open: (c, o, sd) => apiA.pvpOpen(c, o, sd),
        join: (k) => new Promise((done) => { waiting.push({ key: k, go: () => void apiA.pvpJoin(k).then(done) }); }),
        void: (k) => { voided.push(k); return apiA.pvpVoid(k); },
      };
      a.onRefused = mine => refused.push(mine);
      await a.join();
      await b.join();
      a.setSide(0, 'rat');
      b.setSide(1, 'horse');
      a.setReady(true);
      const fromB = make<unknown>('war:abcd23', B);
      const o1 = await apiB.pvpOpen('abcd23', A, 1);
      const o2 = await apiB.pvpOpen('abcd23', A, 1);
      fromB.send(startOf(o1!));
      fromB.send(startOf(o2!));
      await tick();
      expect(waiting.map(x => x.key)).toEqual([`abcd23:${o1!.no}`, `abcd23:${o2!.no}`]);
      const [won, lost] = firstDone === 0 ? [o1!, o2!] : [o2!, o1!];
      waiting[firstDone].go();
      await tick();
      expect(a.current?.no).toBe(won.no);
      waiting[1 - firstDone].go();
      await tick();
      // 먼저 시작한 판이 화면의 판이다. 늦은 판은 서버에서 없던 일이 되고, 그 판에 없다고 알린다
      expect(a.current?.no).toBe(won.no);
      expect(voided).toEqual([`abcd23:${lost.no}`]);
      expect(sent.filter(x => x.t === 'refuse' && x.no === lost.no && x.from === A)).toHaveLength(1);
      expect(refused).toEqual([]); // 내 화면은 그대로다 (준비를 풀거나 '못 들어갔다'고 알리지 않는다)
      expect(await apiB.pvpFinish({ room: `abcd23:${lost.no}`, seed: 0, players: [A, B], log: WIN_B }, B)).toMatchObject({ recorded: false, error: 'no game' });
      await a.leave();
      await b.leave();
    }
  });

  it("상대의 'refuse' → 서버가 그 판을 없던 일로 해 주면 접는다 — 보낸 쪽이 뒤에 혼자 보내는 '내가 이김'은 기록되지 않는다", async () => {
    const w = await started();
    w.say({ t: 'refuse', no: w.no, from: B });
    await tick();
    expect(w.asked).toEqual([w.room]);
    expect(w.a.current).toBeNull();
    expect(w.refusedA).toEqual([false]);
    expect(await w.apiB.pvpFinish({ room: w.room, seed: 0, players: [A, B], log: WIN_B }, B)).toMatchObject({ recorded: false, error: 'no game' });
    expect((await w.apiB.state()).pvpWins).toBe(0);
    await w.a.leave();
    await w.b.leave();
  });

  it('판 접기를 물었는데 답을 못 받으면 몇 번 다시 묻고, 끝내 못 받으면 접지 않는다', async () => {
    let n = 0;
    const w = await started(async (k, real) => { if (++n < 3) throw new Error('timeout'); return real(k); });
    w.say({ t: 'refuse', no: w.no, from: B });
    await tick();
    await tick();
    expect(w.asked).toHaveLength(3);
    expect(w.a.current).toBeNull();
    expect(w.refusedA).toEqual([false]);
    const x = await started(async () => { throw new Error('timeout'); });
    x.say({ t: 'refuse', no: x.no, from: B });
    await tick();
    await tick();
    expect(x.asked).toHaveLength(3);
    expect(x.a.current?.no).toBe(x.no);
    expect(x.refusedA).toEqual([]);
  });

  it('dropGame: 서버 판이 아니면 (테스트 방) 바로 접고, 판이 없으면 아무것도 하지 않는다', async () => {
    const { make } = bus();
    const a = new WarRoom(make, 'abcd23', { id: A, name: 'A' }, 'rat', '');
    const b = new WarRoom(make, 'abcd23', { id: B, name: 'B' }, 'horse', '');
    await a.join();
    await b.join();
    expect(await a.dropGame()).toBe(false);
    a.setSide(0, 'rat');
    b.setSide(1, 'horse');
    a.setReady(true);
    b.setReady(true);
    expect(a.current).not.toBeNull();
    expect(await a.dropGame()).toBe(true);
    expect(a.current).toBeNull();
  });

  it('손님이 서버 판에 들어가는 사이 방을 나가면: 못 들어간 것으로 알리고, 들어가기가 닿은 판은 없던 일이 된다', async () => {
    for (const landed of [false, true]) {
      const { make, sent } = bus();
      const store = mem();
      const apiA = createLocalApi(store, 'k', { me: A, wait: async () => undefined });
      const apiB = createLocalApi(store, 'k', { me: B, wait: async () => undefined });
      const a = new WarRoom(make, 'abcd23', { id: A, name: 'A' }, 'rat', '');
      const b = new WarRoom(make, 'abcd23', { id: B, name: 'B' }, 'horse', '');
      let release = () => {};
      const gate = new Promise<void>((r) => { release = r; });
      const voided: string[] = [];
      let lost = landed ? 1 : 0; // 들어가기가 닿은 쪽에서는 손님의 첫 '없던 일로' 가 길에서 사라진다 → 다시 보낸다
      b.voidRetryMs = [0, 0];
      a.server = { open: (c, o, sd) => apiA.pvpOpen(c, o, sd), join: k => apiA.pvpJoin(k), void: k => apiA.pvpVoid(k) };
      // landed = 들어가기는 서버에 닿았고 답만 늦는다 · 아니면 아직 닿지 않았다
      b.server = {
        open: (c, o, sd) => apiB.pvpOpen(c, o, sd),
        join: async (k) => { const m = landed ? await apiB.pvpJoin(k) : null; await gate; return landed ? m : apiB.pvpJoin(k); },
        void: (k) => { voided.push(k); return lost-- > 0 ? Promise.reject(new Error('timeout')) : apiB.pvpVoid(k); },
      };
      const refusedA: boolean[] = [];
      a.onRefused = mine => refusedA.push(mine);
      await a.join();
      await b.join();
      a.setSide(0, 'rat');
      b.setSide(1, 'horse');
      a.setReady(true);
      b.setReady(true);
      await tick();
      // 방장은 판을 시작했고, 손님은 들어가는 중이다
      const no = a.current!.no;
      const room = `abcd23:${no}`;
      expect(b.current).toBeNull();
      expect(b.joining).toBe(true);
      await b.leave();
      await tick();
      expect(sent.filter(x => x.t === 'refuse')).toEqual([{ t: 'refuse', no, from: B }]);
      // 방장은 서버에 물어 그 판을 접었다
      expect(a.current).toBeNull();
      expect(refusedA).toEqual([false]);
      release();
      await tick();
      // 손님 쪽도 늦게 온 답을 보고 그 판을 없던 일로 해 둔다 (방장의 물음이 닿지 않았어도 판이 남지 않게)
      expect(b.joining).toBe(false);
      expect(b.current).toBeNull();
      expect(voided).toEqual(landed ? [room, room] : [room]);
      expect(await apiA.pvpFinish({ room, seed: 0, players: [A, B], log: [['q', 1]] as never }, A)).toMatchObject({ recorded: false, error: 'no game' });
      await a.leave();
    }
  });

  it('방장이 판을 여는 사이 방을 나가면 연 판은 없던 일이 된다', async () => {
    const { make, sent } = bus();
    const store = mem();
    const apiA = createLocalApi(store, 'k', { me: A, wait: async () => undefined });
    const apiB = createLocalApi(store, 'k', { me: B, wait: async () => undefined });
    const a = new WarRoom(make, 'abcd23', { id: A, name: 'A' }, 'rat', '');
    const b = new WarRoom(make, 'abcd23', { id: B, name: 'B' }, 'horse', '');
    let release = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    let key = '';
    a.server = {
      open: async (c, o, sd) => { const r = await apiA.pvpOpen(c, o, sd); key = `${c}:${r!.no}`; await gate; return r; },
      join: k => apiA.pvpJoin(k), void: k => apiA.pvpVoid(k),
    };
    b.server = { open: (c, o, sd) => apiB.pvpOpen(c, o, sd), join: k => apiB.pvpJoin(k), void: k => apiB.pvpVoid(k) };
    await a.join();
    await b.join();
    a.setSide(0, 'rat');
    b.setSide(1, 'horse');
    a.setReady(true);
    b.setReady(true);
    await tick();
    expect(key).not.toBe('');
    await a.leave();
    release();
    await tick();
    expect(sent.some(x => x.t === 'start')).toBe(false);
    // 그 판은 서버에 없다: 손님이 판 번호를 알아내 들어가 보려 해도 못 들어간다
    expect(await apiB.pvpJoin(key)).toBeNull();
    await b.leave();
  });

  it('서버가 판을 열지 못하면 시작하지 않고 준비를 푼다', async () => {
    const { make, sent } = bus();
    const a = new WarRoom(make, 'abcd23', { id: A, name: 'A' }, 'rat', '');
    const b = new WarRoom(make, 'abcd23', { id: B, name: 'B' }, 'horse', '');
    a.server = { open: async () => { throw new Error('daily limit'); }, join: async () => null, void: async () => true };
    const why: string[] = [];
    a.onOpenFailed = w => why.push(w);
    await a.join();
    await b.join();
    a.setSide(0, 'rat');
    b.setSide(1, 'horse');
    a.setReady(true);
    b.setReady(true);
    await tick();
    expect(a.current).toBeNull();
    expect(a.mine.ready).toBe(false);
    expect(why[0]).toContain('내일');
    expect(sent.some(x => x.t === 'start')).toBe(false);
  });
});

describe('상대 기기가 보낸 자리 정보 정리 (cleanMeta)', () => {
  it('이름이 글자가 아니어도 글자로, 진영 · 준비는 아는 값만', () => {
    const bad = { name: { a: 1 }, side: 7, general: 5, ready: 'yes', at: 10, away: 1, title: null, busy: 0, rules: 'x' } as unknown as Parameters<typeof cleanMeta>[0];
    const m = cleanMeta(bad);
    expect(typeof m.name).toBe('string');
    expect(m.name.length).toBeLessThanOrEqual(12);
    expect(m.side).toBe(-1);
    expect(m.general).toBe('');
    expect(m.ready).toBe(false);
    expect(m.title).toBe('');
    expect('rules' in m).toBe(false);
  });
  it('바른 값은 그대로', () => {
    const ok = { name: '얀별', side: 1 as const, general: 'lee', ready: true, at: 5, away: false, title: '방', busy: false, rules: 601 };
    expect(cleanMeta(ok)).toEqual(ok);
  });
});
