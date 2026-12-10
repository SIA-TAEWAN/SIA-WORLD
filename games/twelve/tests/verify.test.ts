import { describe, expect, it } from 'vitest';
import { RuleError, runAction, type ActResult } from '../../../supabase/functions/_shared/twelve/action.ts';
import type { MapRun, TwelveServerState } from '../../../supabase/functions/_shared/twelve/state-json.ts';
import { mapKillMax, mapOf } from '../src/data/maps';
import { applyReport, emptyProfile, rewardOf, type TwelveProfile } from '../src/game/progress';
import { InputLog, TWELVE_REPLAY, newMapRun, newTowerFloor, reportOf, towerNext, type RunInit } from '../src/game/replay';
import { noInput, type RunState } from '../src/game/sim';
import { autoplay } from './bot';

/**
 * 184: 서버(twelve-action)는 기기가 보낸 입력을 같은 전투로 다시 돌려 그 결과로만 준다.
 * 봇이 기기처럼 입력을 적으며 놀고(InputLog), 그 기록을 runAction 에 넘겨 본다 — 정상 판은 받고, 꾸민 판은 거절하거나 실제로 한 만큼만 준다.
 */
const NOW = 1_800_000_000_000;
const server = (p: TwelveProfile, over: Partial<TwelveServerState> = {}): TwelveServerState => ({
  profile: p, now: NOW, cat: false, rand: 4242, run: null, near: [], tower: null, newRun: null, newTower: null, ...over,
});
const finishArg = (log: string, from = 0, deaths = 0) => ({ v: TWELVE_REPLAY, from, log, deaths });

/** 판 시작 (서버 규칙) → 기기처럼 놀기 → 끝내기 직전의 서버 상태 */
function startAndPlay(p: TwelveProfile, map: string, play: (s: RunState, rec: InputLog) => void) {
  const start = runAction(server(p), 'start', [map, 'normal', 'rat']);
  const init = start.init!;
  const s = newMapRun(mapOf(map)!, 'normal', start.seed!, init);
  const rec = new InputLog();
  play(s, rec);
  const nr = start.state.newRun!;
  const run: MapRun = { id: 'r1', map, mode: 'normal', hero: 'rat', seed: nr.seed, level: nr.level, coinPct: nr.coinPct, startedAt: NOW - (Math.ceil(s.t) + 5) * 1000, done: false, sim: nr.sim };
  return { s, rec, run, init, profile: start.state.profile };
}
const bot = (s: RunState, rec: InputLog) => void autoplay(s, 900, { rec });
/** 아무것도 안 하고 서 있기 */
const idle = (sec: number) => (s: RunState, rec: InputLog) => {
  for (let i = 0; i < sec * 60 && s.phase === 'play'; i++) {
    const inp = rec.push(noInput());
    s.events.length = 0;
    void inp;
  }
};

describe('맵 판: 서버가 입력을 다시 돌려 결과를 낸다', () => {
  it('봇이 깬 판: 기기가 낸 결과와 서버 결과가 같다 (한 번에 · 조각으로)', { timeout: 60000 }, () => {
    const p = emptyProfile();
    const { s, rec, run, profile } = startAndPlay(p, '1-1', bot);
    expect(s.phase).toBe('clear');
    const want = structuredClone(profile);
    const res = applyReport(want, reportOf(s, run, 0), run.seed, run.coinPct);
    // 한 번에
    const a = runAction(server(profile, { run }), 'finish', ['r1', finishArg(rec.encode())]);
    expect(a.state.profile).toEqual(want);
    expect(a.result).toMatchObject({ exp: res.exp, coins: res.coins, stars: res.stars });
    expect(a.state.run).toMatchObject({ done: true, cleared: true, time: Math.floor(s.t) });
    // 조각으로: 앞 1000 간격을 먼저 (서버가 돌려 둔 상태가 판 줄에 남는다) → 나머지로 끝
    const c = runAction(server(profile, { run }), 'run_chunk', ['r1', 0, rec.encode(0, 1000)]);
    expect(c.reply).toBe('chunk');
    expect(c.ticks).toBe(1000);
    const run2 = c.state.run!;
    expect(run2.sim!.ticks).toBe(1000);
    expect(typeof run2.sim!.snap).toBe('string');
    // 같은 조각을 다시 보내면 (답만 못 받았다) 그대로
    expect(runAction(server(profile, { run: run2 }), 'run_chunk', ['r1', 0, rec.encode(0, 1000)]).ticks).toBe(1000);
    expect(() => runAction(server(profile, { run: run2 }), 'run_chunk', ['r1', 2000, rec.encode(2000, 3000)])).toThrow('bad tick');
    expect(() => runAction(server(profile, { run: run2 }), 'run_chunk', ['r1', 500, rec.encode(500, 1200)])).toThrow('bad tick');
    const b = runAction(server(profile, { run: run2 }), 'finish', ['r1', finishArg(rec.encode(1000), 1000)]);
    expect(b.state.profile).toEqual(want);
    // 마지막 조각이 닿았는데 답만 못 받아 끝에 같은 입력을 다시 보냈다
    const c2 = runAction(server(profile, { run: run2 }), 'run_chunk', ['r1', 1000, rec.encode(1000)]);
    const d = runAction(server(profile, { run: c2.state.run! }), 'finish', ['r1', finishArg(rec.encode(1000), 1000)]);
    expect(d.state.profile).toEqual(want);
    expect(() => runAction(server(profile, { run: run2 }), 'finish', ['r1', finishArg(rec.encode(0), 0)])).toThrow('bad tick');
  });

  it("'안 쓰러지고' 별: 기기가 보낸 deaths 가 아니라 서버가 센 앞의 깨지 못한 판 수(fails)로", { timeout: 60000 }, () => {
    const { rec, run, profile } = startAndPlay(emptyProfile(), '1-1', bot);
    const NO_DEATH = 2;
    // 쓰러지고 이어 온 판인데 기기가 0 이라고 한다 → 별 없음
    const a = runAction(server(profile, { run: { ...run, fails: 1 } }), 'finish', ['r1', finishArg(rec.encode(), 0, 0)]);
    expect((a.result!.stars as number) & NO_DEATH).toBe(0);
    expect((a.state.run!.report as { deaths: number }).deaths).toBe(1);
    // 서버가 센 것이 0 이면 기기가 무엇을 보내든 별
    const b = runAction(server(profile, { run: { ...run, fails: 0 } }), 'finish', ['r1', finishArg(rec.encode(), 0, 5)]);
    expect((b.result!.stars as number) & NO_DEATH).toBe(NO_DEATH);
  });

  it('보고한 숫자는 쓰지 않는다: 입력 없이 "깼다"고 해도 처치 0 · 클리어 아님 · 경험치 0', () => {
    const p = emptyProfile();
    const { run, profile } = startAndPlay(p, '1-1', idle(0));
    const r = runAction(server(profile, { run: { ...run, startedAt: NOW - 200_000 } }), 'finish', [
      'r1',
      { ...finishArg(''), time: 100, cleared: true, kills: { imp: 99 }, elites: 9, boss: true, chest: true },
    ]);
    expect(r.result).toMatchObject({ exp: 0, coins: 0, first: false });
    expect(r.state.run).toMatchObject({ cleared: false, time: 0 });
    expect(r.grants).toEqual([]);
    expect(r.state.profile.maps.normal['1-1']).toBeUndefined();
  });

  it('예전 모양(숫자 보고)은 184 뒤에 시작한 판에서 old version', () => {
    const { run, profile } = startAndPlay(emptyProfile(), '1-1', idle(0));
    const m = mapOf('1-1')!;
    const report = { time: 100, cleared: true, kills: { ...mapKillMax(m, 'normal').kinds }, elites: 0, boss: false, chest: true, deaths: 0, potions: null };
    expect(() => runAction(server(profile, { run }), 'finish', ['r1', report])).toThrow('old version');
    expect(() => runAction(server(profile, { run }), 'finish', ['r1', { ...finishArg(''), v: TWELVE_REPLAY + 1 }])).toThrow('old version');
    expect(() => runAction(server(profile, { run: { ...run, sim: { ...run.sim!, init: { ...run.sim!.init, v: 0 } } } }), 'finish', ['r1', finishArg('')])).toThrow('old version');
  });

  it('입력이 이상하면 bad log, 판 시간보다 빨리 보내면 too early', { timeout: 60000 }, () => {
    const { s, rec, run, profile } = startAndPlay(emptyProfile(), '1-1', bot);
    expect(() => runAction(server(profile, { run }), 'finish', ['r1', finishArg('zz!')])).toThrow('bad log');
    // 깬 뒤에 입력이 더 있다
    expect(() => runAction(server(profile, { run }), 'finish', ['r1', finishArg(`${rec.encode()},0`)])).toThrow('bad log');
    // 3분이 넘는 조각은 받지 않는다 (CPU 한도)
    const big = new InputLog();
    for (let i = 0; i < 11_000; i++) big.push(noInput());
    expect(() => runAction(server(profile, { run }), 'run_chunk', ['r1', 0, big.encode()])).toThrow('bad log');
    // 서버가 잰 시간보다 긴 판
    expect(() => runAction(server(profile, { run: { ...run, startedAt: NOW - 10_000 } }), 'finish', ['r1', finishArg(rec.encode())])).toThrow(RuleError);
    expect(() => runAction(server(profile, { run: { ...run, startedAt: NOW - Math.floor(s.t / 2) * 1000 } }), 'run_chunk', ['r1', 0, rec.encode(0, rec.ticks - 10)])).toThrow('too early');
  });

  it('쓰러진 판: 실제로 잡은 요괴의 경험치만 (엽전 · 드랍 · 해피코인 없음, PRD "죽으면")', { timeout: 60000 }, () => {
    const p = emptyProfile();
    for (let n = 1; n <= 7; n++) p.maps.normal[`1-${n}`] = { stars: 7, clears: 1, best: 100 };
    // 맨몸 Lv1 서툰 사람(구르기 없음)은 보스 맵을 끝까지 버티지 못한다 (2026-12-10 완화 뒤에는 잘하는 자동 조종은 깬다)
    const { s, rec, run, profile } = startAndPlay(p, '1-8', (st, r) => void autoplay(st, 900, { rec: r, novice: true }));
    expect(s.phase).toBe('dead');
    const r = runAction(server(profile, { run }), 'finish', ['r1', finishArg(rec.encode(), 0, 0)]);
    const raw = rewardOf('1-8', 'normal', { kills: s.kills, elites: s.eliteKills, boss: s.bossDead, chest: s.chest });
    expect(r.result).toMatchObject({ coins: 0, items: [], key: false, first: false, exp: raw.exp });
    expect(r.grants).toEqual([]);
  });
});

describe('끝없는 탑: 층마다 다시 돌려 깼을 때만', () => {
  it('깬 층만 받고, 다음 층은 서버가 이어 간 체력 · 물약으로 연다', { timeout: 60000 }, () => {
    const p = emptyProfile();
    p.level = 30;
    const s0 = runAction(server(p), 'tower_start', [1, 'rat']);
    const init: RunInit = s0.init!;
    let st = server(s0.state.profile, { tower: { ...s0.state.newTower!, id: 'tw' } });
    let stock = init.stock;
    let carry: { hp: number; mp: number } | null = null;
    let last: ActResult | null = null;
    for (let f = 1; f <= 3; f++) {
      const s = newTowerFloor(f, s0.seed!, init, stock, carry);
      const rec = new InputLog();
      autoplay(s, 600, { rec });
      expect(s.phase).toBe('clear');
      st = { ...st, now: st.now + (Math.ceil(s.t) + 5) * 1000 };
      // 깨지 못한 입력(빈 기록)은 not cleared
      expect(() => runAction(st, 'tower_floor', ['tw', f, { v: TWELVE_REPLAY, log: '' }])).toThrow('not cleared');
      expect(() => runAction(st, 'tower_floor', ['tw', f, 20, null])).toThrow('old version');
      last = runAction(st, 'tower_floor', ['tw', f, { v: TWELVE_REPLAY, log: rec.encode() }]);
      ({ stock, carry } = towerNext(s, f));
      expect(last.state.tower!.sim).toEqual({ init, stock, carry });
      expect(last.result).toMatchObject({ floor: f });
      st = { ...last.state, now: st.now };
    }
    // 마지막 층에서 쓰러졌다: 그 층의 입력으로 쓴 물약만 빠진다
    const s = newTowerFloor(4, s0.seed!, init, stock, carry);
    const rec = new InputLog();
    for (let i = 0; i < 120; i++) {
      const inp = rec.push({ ...noInput(), potion: [i === 0, false] });
      void inp;
    }
    const before = st.profile.potions.map((r) => [...r]);
    const end = runAction(st, 'tower_end', ['tw', { v: TWELVE_REPLAY, log: rec.encode() }]);
    expect(end.state.tower!.done).toBe(true);
    // (처음 간격에 체력 물약 — 체력이 가득이면 먹지 않는다)
    expect(end.state.profile.potions.flat().reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(before.flat().reduce((a, b) => a + b, 0));
    void s;
  });
});
