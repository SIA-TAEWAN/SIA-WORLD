import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RuleError, buildReply, isAction, loadArgs, parseReport, runAction, type ActResult } from '../../../supabase/functions/_shared/twelve/action.ts';
import { normalize, parseProfile, parseServerState, type TwelveServerState } from '../../../supabase/functions/_shared/twelve/state-json.ts';
import { mapKillMax, mapOf } from '../src/data/maps';
import { applyReport, dropCtx, emptyProfile, loadoutOf, type RunReport, type TwelveProfile } from '../src/game/progress';
import { applyTowerFloor, beginTower } from '../src/game/tower';
import { TWELVE_REPLAY } from '../src/game/replay';

/** 여러 일을 겪은 기록 (맵 · 열쇠 · 확정 보정 · 얻어 본 것 · 탑 · 보관함 · 잠금 · 강화) */
function richProfile(): TwelveProfile {
  const p = emptyProfile();
  for (let n = 1; n <= 8; n++) {
    const m = mapOf(`1-${n}`)!;
    const max = mapKillMax(m, 'normal');
    const r: RunReport = { run: '', map: m.id, mode: 'normal', hero: 'rat', time: 100, cleared: true, kills: { ...max.kinds }, elites: max.elites, boss: !!m.boss, chest: true, deaths: 0 };
    applyReport(p, r, 1000 + n);
  }
  p.pity.hard['3'] = { elite: 4, boss: 1, key: 2 };
  p.items[1].lock = true;
  p.items[2].plus = 3;
  p.items[3].box = true;
  p.eq.acc = null;
  p.mode = 'hard';
  const run = beginTower(p, 1, 'rat', 't', 5, 1_700_000_000_000);
  applyTowerFloor(p, run, 1, 20, undefined, 1_700_000_020_000);
  p.tower!.cps['10'] = 250;
  return p;
}
/** 모든 경로의 열쇠 (값이 빠지면 여기서 드러난다) */
const paths = (v: unknown, at = ''): string[] =>
  Array.isArray(v) ? v.flatMap((x, i) => paths(x, `${at}[${i}]`)) : v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => [`${at}.${k}`, ...paths(x, `${at}.${k}`)]) : [];

const INIT = { v: TWELVE_REPLAY, lo: { hero: 'rat' as const, level: 3, weapon: 'sword' as const, weaponAtk: 2, armorHp: 0, armorDef: 0, fx: [], bonus: {} }, stock: [[5, 0, 0], [3, 0, 0]] };
const server = (p: TwelveProfile, over: Partial<TwelveServerState> = {}): TwelveServerState => ({
  profile: p, now: 1_800_000_000_000, cat: false, rand: 777, run: null, near: [], tower: null, newRun: null, newTower: null, ...over,
});

describe('state-json: 서버 JSON ↔ 상태', () => {
  it('프로필은 JSON 을 거쳐도 그대로다 (빠지는 값 없음)', () => {
    const p = richProfile();
    const back = parseProfile(JSON.parse(JSON.stringify(p)));
    expect(paths(back).sort()).toEqual(paths(p).sort());
    expect(back).toEqual(p);
    // 화면용 손질(normalize)도 바르게 생긴 기록은 바꾸지 않는다
    expect(normalize(JSON.parse(JSON.stringify(p)))).toEqual(p);
  });

  it('서버 상태(판 · 겹침 · 탑 판 · 새 판)도 JSON 을 거쳐도 그대로다', () => {
    const p = richProfile();
    const st: TwelveServerState = server(p, {
      run: { id: 'a1', map: '1-3', mode: 'hard', hero: 'ox', seed: 99, level: 7, coinPct: 10, startedAt: 1_799_999_000_000, done: true, time: 120, cleared: true, exp: 40, coins: 30, report: { time: 120, kills: { imp: 2 } }, sim: null },
      near: [{ startedAt: 1_799_998_000_000, time: 300 }],
      tower: { id: 't1', hero: 'tiger', seed: 5, coinPct: 3, floor: 12, base: 200, played: 240, at: 1_799_999_500_000, done: false, startedAt: 1_799_999_000_000, sim: { init: INIT, stock: [[1, 0, 0], [0, 0, 0]], carry: { hp: 123.25, mp: 7.5 } } },
      newRun: { map: '1-4', mode: 'normal', hero: 'rat', seed: 12, level: 8, coinPct: 0, sim: { init: INIT, ticks: 30, snap: '{"t":0.5}' } },
      newTower: { id: '', hero: 'rat', seed: 6, coinPct: 0, floor: 10, base: 250, played: 0, at: 1_800_000_000_000, done: false, startedAt: 1_800_000_000_000, sim: { init: INIT, stock: [[5, 0, 0], [3, 0, 0]], carry: null } },
      cat: true,
    });
    const back = parseServerState(JSON.parse(JSON.stringify(st)));
    expect(paths(back).sort()).toEqual(paths(st).sort());
    expect(back).toEqual(st);
  });

  it('서버(_twelve_state_json)의 모양: 장비 번호 · 착용은 글자, 탑 날짜는 Postgres 글자 그대로', () => {
    const p = parseProfile({ ...emptyProfile(), items: [{ id: 501, base: 'w-sword-0', plus: 0, lock: false, box: false }], eq: { weapon: '501', armor: null, acc: null }, tower: { floor: 3, time: 60, level: 2, hero: 'ox', at: '2026-12-01T02:33:00.123456+00:00', cps: {} } });
    expect(p.items[0].id).toBe('501');
    expect(p.tower!.at).toBe('2026-12-01T02:33:00.123456+00:00');
  });
});

describe('action: 동작 하나 = 규칙 하나', () => {
  it('이름 · 인자: 모르는 동작은 bad action, 정수가 아닌 장비 번호는 bad input, 예전 RPC 의 null 거절 글자는 그대로', () => {
    const st = server(emptyProfile());
    expect(isAction('buy')).toBe(true);
    expect(isAction('twelve_buy')).toBe(false);
    expect(() => runAction(st, 'nope', [])).toThrow(new RuleError('bad action'));
    expect(() => runAction(st, 'equip', [1.5])).toThrow('bad input');
    expect(() => runAction(st, 'equip', ['3'])).toThrow('bad input');
    expect(() => runAction(st, 'equip', [null])).toThrow('no item');
    expect(() => runAction(st, 'buy', [null, 1])).toThrow('bad item');
    expect(() => runAction(st, 'buy', ['bag', null])).toThrow('bad count');
    expect(() => runAction(st, 'sell', [null])).toThrow('bad item');
    expect(() => runAction(st, 'unequip', [null])).toThrow('bad slot');
    expect(() => runAction(st, 'set_mode', ['easy'])).toThrow('bad mode');
    expect(() => runAction(st, 'start', ['1-1', 'easy', 'rat'])).toThrow('bad mode');
    expect(() => runAction(st, 'start', ['1-1', 'normal', 'cat'])).toThrow('locked character');
    expect(() => runAction(st, 'tower_start', [null, 'rat'])).toThrow('bad floor');
    expect(() => runAction(st, 'finish', ['x', {}])).toThrow('no run');
  });

  it('runAction 은 받은 상태를 고치지 않는다 (복사본을 고친다)', () => {
    const st = server(emptyProfile());
    st.profile.coins = 1000;
    const r = runAction(st, 'buy', ['potion:0:0', 2]);
    expect(st.profile.coins).toBe(1000);
    expect(r.state.profile.coins).toBeLessThan(1000);
  });

  it('start: 새 판은 서버가 고른 씨앗(rand)으로, 답은 { run, seed, init } (init = 전투를 만드는 데 쓸 것, 판 줄의 sim 에 적힌다)', () => {
    const p = emptyProfile();
    const r = runAction(server(p), 'start', ['1-1', 'normal', 'rat']);
    const init = { v: TWELVE_REPLAY, lo: loadoutOf(p, 'rat'), stock: p.potions, drops: dropCtx(p, '1-1', 'normal', 777) };
    expect(r.state.newRun).toEqual({ map: '1-1', mode: 'normal', hero: 'rat', seed: 777, level: 1, coinPct: 0, sim: { init, ticks: 0, snap: null } });
    expect(buildReply(r, { state: {}, version: 1, run: 'uuid-1' })).toEqual({ run: 'uuid-1', seed: 777, init });
  });

  it('finish (184 전에 시작한 판 — sim 없음): 보고를 예전처럼 받는다. 판 씨앗으로 드랍, 겹침 · 시간 검사, 답은 { state, result }', () => {
    const m = mapOf('1-8')!;
    const max = mapKillMax(m, 'normal');
    const run = { id: 'r1', map: '1-8', mode: 'normal' as const, hero: 'rat', seed: 4242, level: 1, coinPct: 0, startedAt: 1_800_000_000_000 - 200_000, done: false, sim: null };
    const p = emptyProfile();
    for (let n = 1; n <= 7; n++) p.maps.normal[`1-${n}`] = { stars: 7, clears: 1, best: 100 };
    const report = { time: 100, cleared: true, kills: { ...max.kinds }, elites: max.elites, boss: true, chest: true, deaths: 0, potions: null };
    const r = runAction(server(p, { run }), 'finish', ['r1', report]);
    // 기기 규칙과 같은 결과
    const q = structuredClone(p);
    const want = applyReport(q, { ...report, run: 'r1', map: '1-8', mode: 'normal', hero: 'rat', potions: undefined }, 4242, 0);
    expect(r.state.profile).toEqual(q);
    expect(r.result).toMatchObject({ exp: want.exp, coins: want.coins, stones: want.stones, key: want.key, siaCoin: false });
    expect(r.grants).toEqual(['r1']);
    expect(r.state.run).toMatchObject({ done: true, time: 100, cleared: true, exp: want.exp });
    const items = (r.result!.items as { id: string }[]).map((it) => it.id);
    const ids = Object.fromEntries(items.map((id, i) => [id, String(9000 + i)]));
    const reply = buildReply(r, { state: { level: 9 }, version: 2, ids, sia: true }) as { state: unknown; result: Record<string, unknown> };
    expect(Object.keys(reply).sort()).toEqual(['result', 'state']);
    expect(reply.result.siaCoin).toBe(true);
    expect((reply.result.items as { id: string; base: string; box: boolean }[]).map((it) => it.id)).toEqual(items.map((_, i) => String(9000 + i)));
    for (const it of reply.result.items as object[]) expect(Object.keys(it).sort()).toEqual(['base', 'box', 'id']);
    expect(JSON.stringify(reply)).not.toContain('4242');
    // 끝난 판 · 겹침 · 너무 이름 · 늦음
    expect(() => runAction(server(p, { run: { ...run, done: true } }), 'finish', ['r1', report])).toThrow('already finished');
    expect(() => runAction(server(p, { run, near: [{ startedAt: run.startedAt + 50_000, time: 30 }] }), 'finish', ['r1', report])).toThrow('overlap');
    expect(() => runAction(server(p, { run: { ...run, startedAt: 1_800_000_000_000 - 90_000 } }), 'finish', ['r1', report])).toThrow('too early');
    expect(() => runAction(server(p, { run: { ...run, startedAt: 1_800_000_000_000 - 8_000_000 } }), 'finish', ['r1', report])).toThrow('too late');
    // 판 번호가 다르면 (함수가 다른 판을 읽었다) no run
    expect(() => runAction(server(p, { run }), 'finish', ['r2', report])).toThrow('no run');
  });

  it('판 결과 읽기: 예전 SQL 처럼 값이 빠지면 bad result, 글자 숫자는 받는다', () => {
    const run = { id: 'r', map: '1-1', mode: 'normal' as const, hero: 'rat' };
    const ok = { time: 100, cleared: true, kills: {}, elites: 0, boss: false, chest: false, deaths: 0 };
    expect(() => parseReport(null, run)).toThrow('bad result');
    expect(() => parseReport({ ...ok, time: 'x' }, run)).toThrow('bad result');
    expect(() => parseReport({ ...ok, time: 1.5 }, run)).toThrow('bad result');
    expect(() => parseReport({ ...ok, deaths: undefined }, run)).toThrow('bad result');
    expect(() => parseReport({ ...ok, kills: [1] }, run)).toThrow('bad kills');
    expect(() => parseReport({ ...ok, kills: [1], time: 5000 }, run)).toThrow('bad time');
    expect(parseReport({ ...ok, time: '100', cleared: 'true' }, run)).toMatchObject({ time: 100, cleared: true, map: '1-1' });
  });

  it('탑 (184 전에 시작한 판 — sim 없음): 층 답은 { state, result }, 10층마다 시아코인 기록 번호 "판:층"', () => {
    const p = emptyProfile();
    const s = runAction(server(p), 'tower_start', [1, 'rat']);
    expect(buildReply(s, { state: {}, version: 1, tower: 'tw' })).toEqual({ run: 'tw', seed: 777, base: 0, init: s.state.newTower!.sim!.init });
    const tower = { ...s.state.newTower!, id: 'tw', sim: null, startedAt: s.state.now };
    let st = server(s.state.profile, { tower });
    let last: ActResult | null = null;
    for (let f = 1; f <= 10; f++) {
      st = { ...st, now: st.now + 20_000, tower: { ...st.tower!, at: st.now } };
      last = runAction(st, 'tower_floor', ['tw', f, f * 20, null]);
      st = { ...last.state, now: st.now };
      expect(last.grants).toEqual(f === 10 ? ['tw:10'] : []);
    }
    const reply = buildReply(last!, { state: {}, version: 1, sia: true }) as { result: Record<string, unknown> };
    expect(Object.keys(reply.result).sort()).toEqual(['best', 'coins', 'floor', 'items', 'siaCoin', 'stones', 'time']);
    expect(reply.result).toMatchObject({ floor: 10, siaCoin: true, time: 200 });
    // 층 보고의 답을 못 받았을 때: 탑 판이 어디까지 기록됐는지 (상태는 그대로)
    const seen = runAction(st, 'tower_run', ['TW']);
    expect(seen.state).toEqual(st);
    expect(buildReply(seen, { state: { x: 2 }, version: 1 })).toEqual({ state: { x: 2 }, tower: { floor: 10, done: false } });
    expect(() => runAction(st, 'tower_run', ['other'])).toThrow('no run');
    const end = runAction(st, 'tower_end', ['tw', null]);
    expect(end.state.tower!.done).toBe(true);
    expect(buildReply(runAction(end.state, 'tower_run', ['tw']), { state: {}, version: 1 })).toMatchObject({ tower: { floor: 10, done: true } });
    expect(buildReply(end, { state: { x: 1 }, version: 1 })).toEqual({ x: 1 });
    // 184 전 판도 시작한 지 2시간이 지나면 받지 않는다 (배포 뒤 예전 길이 닫힌다)
    const stale = server(s.state.profile, { now: st.now + 7_300_000, tower: { ...tower, at: st.now + 7_200_000 } });
    expect(() => runAction(stale, 'tower_floor', ['tw', 1, 20, null])).toThrow('old version');
  });

  it('load 에 넘길 판 번호: finish 는 맵 판, tower_floor · tower_end 는 탑 판 (uuid 만)', () => {
    const id = '0f5c6c1e-2b7e-4c41-9d0e-6f1a8b9c0d12';
    expect(loadArgs('finish', [id, {}])).toEqual({ run: id, tower: null });
    expect(loadArgs('run_chunk', [id, 0, ''])).toEqual({ run: id, tower: null });
    expect(loadArgs('tower_floor', [id, 1, 20, null])).toEqual({ run: null, tower: id });
    expect(loadArgs('tower_end', ['nope'])).toEqual({ run: null, tower: null });
    expect(loadArgs('tower_run', [id])).toEqual({ run: null, tower: id });
    expect(loadArgs('buy', [id])).toEqual({ run: null, tower: null });
  });

  it('Edge Function 은 load → runAction → commit, conflict 면 다시 (최대 4번), 거절은 400', () => {
    const src = readFileSync(new URL('../../../supabase/functions/twelve-action/index.ts', import.meta.url), 'utf8');
    expect(src).toContain("sb.rpc('twelve_load', { p_user: userId, p_run: ids.run, p_tower: ids.tower })");
    expect(src).toContain("sb.rpc('twelve_commit', {");
    expect(src).toContain('for (let attempt = 0; attempt < 4; attempt++)');
    expect(src).toContain("if (saveErr.message === 'conflict') { await pause(attempt); continue; }");
    expect(src).toContain('if (e instanceof RuleError) return json({ error: e.message }, 400);');
    expect(src).toContain('return json(buildReply(r, saved));');
  });
});
