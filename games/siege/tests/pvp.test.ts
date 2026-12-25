/**
 * 1:1 보고 확인 (supabase/functions/_shared/siege/pvp.ts checkPvpReport — siege-finish 가 그대로 쓴다) 과
 * 기기가 보내는 것 (net/api.ts): 덱 · 필살기는 서버에 적힌 것만, 기기는 입력 · 밴만.
 * 두 보고를 맞춰 보는 일(기록 · 기다림 · disputed)은 SQL — games/siege/scripts/pg-check.ts 가 PGlite 에서 본다.
 */
import { describe, expect, it } from 'vitest';
import { SIEGE_RULES, replay, type Input, type MatchConfig } from '../src/rules.ts';
import { checkPvpReport, type PvpMatchRow } from '../../../supabase/functions/_shared/siege/pvp.ts';
import { createSupabaseApi } from '../src/net/api.ts';
import { D0, D1, aiMatch } from './helpers.ts';

const HOST = 'aaaaaaaa-0000-4000-8000-000000000001';
const GUEST = 'aaaaaaaa-0000-4000-8000-000000000002';
const row = (over: Partial<PvpMatchRow> = {}): PvpMatchRow => ({
  host: HOST, guest: GUEST, seed: 77, rules: SIEGE_RULES, status: 'playing', joined_at: '2026-12-25T00:00:00Z', mode: 'quick',
  decks: [D0, D1], skills: ['bell', 'horn'], ...over,
});
const cfg: MatchConfig = { mode: 'pvp', seed: 77, decks: [D0, D1], skills: ['bell', 'horn'], bans: [2, 0] };
const played = aiMatch(cfg, ['normal', 'normal']).log;

describe('checkPvpReport', () => {
  it('서버에 적힌 덱 · 필살기로 다시 돌린다 — 기기가 보낸 decks · skills 는 쓰지 않는다', () => {
    const want = replay(cfg, played);
    const weak = ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake'].reverse();
    const c = checkPvpReport(row(), HOST, { kind: 'pvp', inputs: played, bans: [2, 0], decks: [D0, weak], skills: ['drum', 'drum'] });
    if (!c.ok || c.kind !== 'report') throw new Error('report 가 아님');
    expect(c.result.hash).toBe(want.hash);
    expect(c.result.winner).toBe(want.winner);
    expect(c.bans).toEqual([2, 0]);
    expect(c.stats).toHaveLength(2);
    expect(c.inputs).toBe(played);
  });
  it('보낸 사람 쪽에서 본 결과: 같은 기록이면 한쪽은 win, 다른 쪽은 lose (무승부는 둘 다 draw)', () => {
    const a = checkPvpReport(row(), HOST, { inputs: played, bans: [2, 0] });
    const b = checkPvpReport(row(), GUEST, { inputs: played, bans: [2, 0] });
    if (!a.ok || a.kind !== 'report' || !b.ok || b.kind !== 'report') throw new Error('report 가 아님');
    const w = a.result.winner;
    expect(a.claim).toBe(w === -1 ? 'draw' : w === 0 ? 'win' : 'lose');
    expect(b.claim).toBe(w === -1 ? 'draw' : w === 1 ? 'win' : 'lose');
  });
  it('상대 항복을 지어낸 기록은 보낸 사람이 이긴 것 (SQL 이 기다리게 한다), 내 항복은 lose', () => {
    const fake: Input[] = [[0, 1, 'quit']];
    const a = checkPvpReport(row(), HOST, { inputs: fake });
    expect(a).toMatchObject({ ok: true, kind: 'report', claim: 'win', result: { winner: 0, quitBy: 1 } });
    const b = checkPvpReport(row(), GUEST, { inputs: fake });
    expect(b).toMatchObject({ ok: true, kind: 'report', claim: 'lose' });
  });
  it('두 사람이 아니면 not player, 손님이 안 들어왔으면 not joined, 없는 판은 no match', () => {
    expect(checkPvpReport(row(), 'someone-else', { inputs: [] })).toEqual({ ok: false, error: 'not player', status: 403 });
    expect(checkPvpReport(row({ joined_at: null }), HOST, { inputs: [] })).toEqual({ ok: false, error: 'not joined', status: 409 });
    expect(checkPvpReport(null, HOST, { inputs: [] })).toEqual({ ok: false, error: 'no match', status: 404 });
  });
  it('덱이 서버에 없는 판(옛 방식으로 연 판)은 old rules — 기기가 덱을 보내도 기록하지 않는다', () => {
    const old = { kind: 'pvp', decks: [D0, D1], skills: ['drum', 'drum'], bans: [-1, -1], inputs: played };
    expect(checkPvpReport(row({ decks: null, skills: null }), HOST, old)).toEqual({ ok: false, error: 'old rules', status: 409 });
    expect(checkPvpReport(row({ decks: [D0, ['rat']] }), HOST, old)).toMatchObject({ ok: false, error: 'old rules' });
    expect(checkPvpReport(row({ rules: SIEGE_RULES - 1 }), HOST, { inputs: played })).toMatchObject({ ok: false, error: 'old rules', status: 409 });
  });
  it('밴: 모양이 틀리거나 친구 대전의 밴은 bad ban, 없으면 금지 없음', () => {
    expect(checkPvpReport(row(), HOST, { inputs: [], bans: [6, 0] })).toMatchObject({ ok: false, error: 'bad ban', status: 400 });
    expect(checkPvpReport(row(), HOST, { inputs: [], bans: [0] })).toMatchObject({ ok: false, error: 'bad ban' });
    expect(checkPvpReport(row({ mode: 'friend' }), HOST, { inputs: [], bans: [1, -1] })).toMatchObject({ ok: false, error: 'bad ban' });
    const c = checkPvpReport(row({ mode: 'friend' }), HOST, { inputs: [[5, 0, 'quit']] });
    expect(c).toMatchObject({ ok: true, kind: 'report', bans: [-1, -1], claim: 'lose', inputs: null });
  });
  it('입력이 틀리면 4xx 까닭 (함수가 죽지 않는다)', () => {
    expect(checkPvpReport(row(), HOST, { inputs: 'x' })).toEqual({ ok: false, error: 'bad inputs', status: 400, void: true });
    expect(checkPvpReport(row(), HOST, {})).toEqual({ ok: false, error: 'bad inputs', status: 400, void: true });
    expect(checkPvpReport(row(), HOST, null)).toMatchObject({ ok: false, error: 'bad inputs' });
    expect(checkPvpReport(row(), HOST, { inputs: [[9, 0, 'summon', 9]] })).toMatchObject({ ok: false, error: 'bad slot' });
    expect(checkPvpReport(row(), HOST, { inputs: [[9, 0, 'quit'], [3, 1, 'jar']] })).toMatchObject({ ok: false, error: 'out of order' });
  });
  it('두 사람 중 하나의 틀린 보고(입력 · 밴)는 void 표시 → siege-finish 가 그 사람의 무효로 남긴다. 남의 판 · 옛 판은 아니다', () => {
    // 상대 기기가 입력을 쏟아부어 한도를 넘긴 목록
    const flood = Array.from({ length: 6001 }, (_, k) => [k % 4000, 1, 'jar']);
    expect(checkPvpReport(row(), HOST, { inputs: flood })).toEqual({ ok: false, error: 'too many', status: 400, void: true });
    expect(checkPvpReport(row(), GUEST, { inputs: 'x' })).toMatchObject({ ok: false, void: true });
    expect(checkPvpReport(row(), HOST, { inputs: [], bans: [6, 0] })).toMatchObject({ ok: false, error: 'bad ban', void: true });
    for (const c of [
      checkPvpReport(row(), 'someone-else', { inputs: 'x' }),
      checkPvpReport(row({ joined_at: null }), HOST, { inputs: 'x' }),
      checkPvpReport(row({ decks: null }), HOST, { inputs: 'x' }),
      checkPvpReport(row({ rules: SIEGE_RULES - 1 }), HOST, { inputs: 'x' }),
      checkPvpReport(null, HOST, { inputs: 'x' }),
    ]) expect(c.ok === false && c.void).toBeFalsy();
    // 이미 닫힌 판은 틀린 보고라도 상태만
    expect(checkPvpReport(row({ status: 'done' }), HOST, { inputs: flood })).toEqual({ ok: true, kind: 'status' });
  });
  it('무효 · 상태 묻기 · 이미 닫힌 판은 다시 돌리지 않는다', () => {
    expect(checkPvpReport(row(), HOST, { void: true })).toEqual({ ok: true, kind: 'void' });
    expect(checkPvpReport(row(), HOST, { check: true })).toEqual({ ok: true, kind: 'status' });
    expect(checkPvpReport(row({ status: 'done' }), GUEST, { inputs: 'x' })).toEqual({ ok: true, kind: 'status' });
    expect(checkPvpReport(row({ status: 'disputed' }), GUEST, { void: true })).toEqual({ ok: true, kind: 'status' });
  });
});

describe('기기가 보내는 것 (createSupabaseApi)', () => {
  const memStore = (): Storage => {
    const m = new Map<string, string>();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k), clear: () => m.clear(), key: () => null, get length() { return m.size; } };
  };
  function fake(answer: (body: Record<string, unknown>) => { data?: unknown; error?: { message: string; context?: { status?: number } } }) {
    const rpcs: [string, Record<string, unknown> | undefined][] = [];
    const sent: Record<string, unknown>[] = [];
    const sb = {
      rpc: async (fn: string, args?: Record<string, unknown>) => {
        rpcs.push([fn, args]);
        return { data: fn === 'siege_pvp_open' ? { match: 5, seed: 9 } : { match: 5, seed: 9, decks: [D0, D1], skills: ['drum', 'bell'] }, error: null };
      },
      functions: {
        invoke: async (_n: string, o: { body: unknown }) => {
          sent.push(o.body as Record<string, unknown>);
          const a = answer(o.body as Record<string, unknown>);
          return { data: a.data ?? null, error: a.error ?? null };
        },
      },
    };
    const store = memStore();
    return { api: createSupabaseApi(sb, 'u1', store), rpcs, sent, store };
  }

  it('판 열기 · 들어가기: 내 덱 · 필살기(와 방장이 본 상대 것)를 서버에 낸다, 손님은 서버에 적힌 것을 받는다', async () => {
    const f = fake(() => ({}));
    await f.api.pvpOpen('opp', 'quick', { deck: D0, skill: 'drum', oppDeck: D1, oppSkill: 'bell' });
    expect(f.rpcs[0]).toEqual(['siege_pvp_open', { p_opp: 'opp', p_mode: 'quick', p_deck: D0, p_skill: 'drum', p_opp_deck: D1, p_opp_skill: 'bell' }]);
    const j = await f.api.pvpJoin('5', D1, 'bell');
    expect(f.rpcs[1]).toEqual(['siege_pvp_join', { p_match: 5, p_deck: D1, p_skill: 'bell' }]);
    expect(j).toEqual({ match: '5', seed: 9, decks: [D0, D1], skills: ['drum', 'bell'] });
  });
  it('끝 기록: 입력 · 밴만 보낸다 (덱 · 필살기는 보내지 않는다), 기다림 · 어긋남을 그대로 알려 준다', async () => {
    const f = fake(() => ({ data: { ok: true, winner: null, recorded: false, done: false, pending: true, disputed: false } }));
    const fin = await f.api.finishPvp('5', [D0, D1], played, { skills: ['drum', 'bell'], bans: [2, 0] });
    expect(f.sent[0]).toEqual({ kind: 'pvp', match: 5, inputs: played, bans: [2, 0], rules: SIEGE_RULES });
    expect(fin).toMatchObject({ ok: true, pending: true, done: false, disputed: false, recorded: false });
    expect(f.api.pending()).toBe(0);
    const st = await f.api.pvpStatus('5');
    expect(f.sent[1]).toEqual({ kind: 'pvp', match: 5, check: true });
    expect(st?.pending).toBe(true);
  });
  it('보내지 못한 끝 기록 · 무효 알림은 기기에 두었다 다시 보낸다, 서버가 거절(4xx)하면 버린다', async () => {
    let down = true;
    const f = fake(() => (down ? { error: { message: 'boom', context: { status: 503 } } } : { data: { ok: true, done: true, winner: 0, recorded: true } }));
    expect(await f.api.finishPvp('5', [D0, D1], played, { skills: ['drum', 'bell'], bans: [-1, -1] })).toBeNull();
    expect(f.api.pending()).toBe(1);
    down = false;
    expect(await f.api.flush()).toBe(1);
    expect(f.api.pending()).toBe(0);
    expect(f.sent.at(-1)).toMatchObject({ kind: 'pvp', match: 5, bans: [-1, -1] });
    down = true;
    await f.api.voidPvp('6');
    expect(f.api.pending()).toBe(1);
    expect(f.sent.at(-1)).toEqual({ kind: 'pvp', match: 6, void: true, rules: SIEGE_RULES });
    const g = fake(() => ({ error: { message: 'x', context: { status: 409, json: async () => ({ error: 'old rules' }) } as never } }));
    expect(await g.api.finishPvp('7', [D0, D1], played)).toMatchObject({ ok: false, reason: 'old rules' });
    expect(g.api.pending()).toBe(0);
    expect(g.sent).toHaveLength(1);
  });
  it('서버가 끝 기록을 거절(입력이 틀림 등)하면 무효 알림을 보낸다 — 보고가 사라진 채 상대의 승리만 남지 않게', async () => {
    const f = fake((b) => (b.void ? { data: { ok: true, disputed: true } } : { error: { message: 'x', context: { status: 400, json: async () => ({ error: 'too many' }) } as never } }));
    expect(await f.api.finishPvp('8', [D0, D1], played, { skills: ['drum', 'bell'], bans: [-1, -1] })).toMatchObject({ ok: false, reason: 'too many' });
    await new Promise((r) => setTimeout(r, 0));
    expect(f.sent.map((b) => !!b.void)).toEqual([false, true]);
    expect(f.sent[1]).toEqual({ kind: 'pvp', match: 8, void: true, rules: SIEGE_RULES });
    expect(f.api.pending()).toBe(0);
    // 무효 알림이 닿지 못하면 기기에 두었다 다시 보낸다
    let down = false;
    const g = fake((b) => (b.void ? (down ? { error: { message: 'boom', context: { status: 503 } } } : { data: { ok: true } }) : { error: { message: 'x', context: { status: 400, json: async () => ({ error: 'bad input' }) } as never } }));
    down = true;
    await g.api.finishPvp('9', [D0, D1], played);
    await new Promise((r) => setTimeout(r, 0));
    expect(g.api.pending()).toBe(1);
    down = false;
    expect(await g.api.flush()).toBe(1);
    expect(g.api.pending()).toBe(0);
    // 무효 알림 자체가 거절되면 되풀이하지 않는다
    const h = fake(() => ({ error: { message: 'x', context: { status: 400, json: async () => ({ error: 'bad inputs' }) } as never } }));
    await h.api.voidPvp('10');
    await new Promise((r) => setTimeout(r, 0));
    expect(h.sent).toHaveLength(1);
  });
});
