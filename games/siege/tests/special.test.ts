/**
 * 테스트 모드(createLocalApi) 의 새 방식: 성 필살기 저장 · 오늘의 도전 · 무한 방어 · 다시 보기.
 * 서버(siege_special_start · siege-finish → siege_special_verified · siege_replay_*)와 같은 셈인지는 scripts/pg-check.ts 가 본다.
 */
import { describe, expect, it } from 'vitest';
import { createLocalApi, localDailySeed, specialCfg, ApiError } from '../src/net/api.ts';
import { cleanMeta, type RoomMeta } from '../src/net/room.ts';
import { ECON, SIEGE_RULES, SiegeAi, createSim, dailyScore, endlessCoins, playAi, replay, stepSim, type Input, type MatchConfig } from '../src/rules.ts';

function memStore(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: () => null,
    get length() {
      return m.size;
    },
  } as Storage;
}
const D0 = ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake'];
const bot = (cfg: MatchConfig, sides: (0 | 1)[] = [0]): Input[] => {
  const sim = createSim(cfg);
  return playAi(sim, [0, 1].map((s) => (sides.includes(s as 0 | 1) ? new SiegeAi(s as 0 | 1, 'hard', cfg.seed) : null)), (s, i) => {
    stepSim(s, i);
  });
};

describe('테스트 모드: 새 방식', () => {
  it('잠김: 지역 보스를 깨기 전에는 시작할 수 없다', async () => {
    const api = createLocalApi(memStore(), { reset: true });
    await expect(api.specialStart('daily', D0)).rejects.toThrow(ApiError);
    await expect(api.specialStart('endless', D0)).rejects.toThrow('locked stage');
  });

  it('성 필살기를 저장하고 판에 실린다', async () => {
    const api = createLocalApi(memStore(), { reset: true, all: true });
    expect((await api.state()).skill).toBe('drum');
    expect((await api.saveSkill('horn')).skill).toBe('horn');
    await expect(api.saveSkill('fire' as never)).rejects.toThrow('bad skill');
    expect((await api.start('1-1', D0)).skill).toBe('horn');
    expect((await api.specialStart('endless', D0)).skill).toBe('horn');
  });

  it('오늘의 도전: 그날 씨앗 · 점수 · 엽전은 하루 한 번 · 최고 점수 유지', async () => {
    const api = createLocalApi(memStore(), { reset: true, all: true });
    const s0 = await api.state();
    expect(s0.daily.seed).toBe(localDailySeed(s0.daily.day));
    expect(s0.daily.best).toBeNull();
    const st = await api.specialStart('daily', D0);
    expect(st.seed).toBe(s0.daily.seed);
    const cfg = specialCfg('daily', st, D0);
    const ins = bot(cfg);
    const want = dailyScore(replay(cfg, ins));
    const f = (await api.finishSpecial(st.run, ins))!;
    expect(f).toMatchObject({ ok: true, kind: 'daily', score: want, best: want, improved: true, coins: ECON.dailyCoins });
    expect(f.state!.coins).toBe(s0.coins + ECON.dailyCoins);
    expect(f.state!.daily).toMatchObject({ best: want, plays: 1, coins: ECON.dailyCoins });
    // 둘째 판: 바로 그만두기 → 0점, 엽전 없음, 최고 점수 그대로
    const st2 = await api.specialStart('daily', D0);
    const f2 = (await api.finishSpecial(st2.run, [[0, 0, 'quit']]))!;
    expect(f2).toMatchObject({ ok: true, score: 0, best: want, improved: false, coins: 0 });
    expect(f2.state!.daily.plays).toBe(2);
    expect((await api.dailyRanking()).mine).toMatchObject({ place: 1, score: want, plays: 2 });
    // 같은 판을 두 번 끝낼 수 없다
    expect((await api.finishSpecial(st2.run, []))!.ok).toBe(false);
  });

  it('무한 방어: 버틴 틱이 기록, 엽전은 틱 ÷ endlessTicksPerCoin 을 하루 한도까지', async () => {
    const api = createLocalApi(memStore(), { reset: true, all: true });
    const c0 = (await api.state()).coins;
    const st = await api.specialStart('endless', D0);
    const cfg = specialCfg('endless', st, D0);
    const ins = bot(cfg);
    const out = replay(cfg, ins);
    const f = (await api.finishSpecial(st.run, ins))!;
    const coins = Math.min(ECON.endlessDailyCap, endlessCoins(out.ticks, ECON.endlessTicksPerCoin));
    expect(f).toMatchObject({ ok: true, kind: 'endless', score: out.ticks, best: out.ticks, improved: true, coins });
    expect(f.state).toMatchObject({ coins: c0 + coins, endlessBest: out.ticks, endlessToday: coins });
    // 한도까지만
    let today = coins;
    for (let i = 0; i < 6 && today < ECON.endlessDailyCap; i++) {
      const s = await api.specialStart('endless', D0);
      const g = (await api.finishSpecial(s.run, bot(specialCfg('endless', s, D0))))!;
      today += g.coins;
    }
    expect(today).toBeLessThanOrEqual(ECON.endlessDailyCap);
    // 30초 안에 그만두면 엽전 없음
    const q = await api.specialStart('endless', D0);
    expect((await api.finishSpecial(q.run, [[100, 0, 'quit']]))!.coins).toBe(0);
  });

  it('다시 보기: 1:1 판을 이 기기에 최근 5판 두고, 받은 것을 다시 돌리면 같은 판', async () => {
    const store = memStore();
    const api = createLocalApi(store, { reset: true });
    const decks: [string[], string[]] = [D0, D0.slice().reverse()];
    let lastHash = 0;
    for (let i = 0; i < 6; i++) {
      const cfg: MatchConfig = { mode: 'pvp', seed: 1000 + i, decks, skills: ['bell', 'horn'], bans: [i % 6, -1] };
      const ins = bot(cfg, [0, 1]);
      lastHash = replay(cfg, ins).hash;
      const f = (await api.finishPvp(`m${i}`, decks, ins, { skills: ['bell', 'horn'], bans: [i % 6, -1], seed: 1000 + i, names: ['가', '나'], me: 1 }))!;
      expect(f.ok).toBe(true);
    }
    const list = await api.replayList();
    expect(list.mine.map((r) => r.match)).toEqual(['m5', 'm4', 'm3', 'm2', 'm1']);
    expect(list.top).toEqual([]);
    const d = await api.replayGet('m5');
    expect(d).toMatchObject({ seed: 1005, rules: SIEGE_RULES, skills: ['bell', 'horn'], bans: [5, -1], names: ['가', '나'], me: 1 });
    expect(replay({ mode: 'pvp', seed: d.seed, decks: d.decks, skills: d.skills, bans: d.bans }, d.inputs).hash).toBe(lastHash);
    await expect(api.replayGet('m0')).rejects.toThrow('no match');
    // 새로 연 뒤에도 남아 있다 (reset 이면 지운다)
    expect((await createLocalApi(store).replayList()).mine.length).toBe(5);
    expect((await createLocalApi(store, { reset: true }).replayList()).mine.length).toBe(0);
  });

  it('대기실 meta: 모르는 필살기는 천둥 북으로 (옛 판본 기기는 skill 이 없다)', () => {
    const m = (skill: unknown) => cleanMeta({ id: 'a', name: 'a', deck: D0.slice(), ready: true, at: 1, rating: 1000, rules: SIEGE_RULES, skill } as RoomMeta);
    expect(m(undefined).skill).toBe('drum');
    expect(m('<img>').skill).toBe('drum');
    expect(m('bell').skill).toBe('bell');
  });
});
