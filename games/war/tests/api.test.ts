import { describe, expect, it } from 'vitest';
import { createLocalApi, normalizeFinish, normalizeInfo, packSaved, rejectOf, unpackSaved, type Store } from '../src/net/api.ts';
import { MapAi, Solo, WAR_RULES, mixSeed, type SoloAct } from '../src/rules.ts';

const mem = (): Store => {
  const m = new Map<string, string>();
  return { getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: k => void m.delete(k) };
};

/** AI 가 사람 대신 두는 한 판 (전투 자동, 액션 포기) */
function playOut(g: Solo, upTo = Infinity) {
  const me = new MapAi(g.human, 'hard', mixSeed(g.setup.seed, 9));
  while (!g.over && g.acts.length < upTo) {
    const p = g.waiting!;
    let a: SoloAct;
    if (p.k === 'orders') {
      const o = me.nextOrder(g.s);
      a = o.t === 'move' ? ['m', o.army, o.to] : o.t === 'merge' ? ['g', o.a, o.b] : o.t === 'split' ? ['s', o.army, o.f.inf, o.f.cav, o.f.art] : ['e'];
    } else if (p.k === 'battle') a = ['b', 0];
    else if (p.k === 'raid') a = ['r', 0];
    else a = g.defending ? ['d', ''] : [p.k === 'fort' ? 'f' : 't', ''];
    g.act(a);
  }
}

describe('테스트 모드 api', () => {
  it('시작 → 저장 → 이어하기 → 끝 (다시 돌려 확인, 별 · 시아코인)', async () => {
    const api = createLocalApi(mem(), 'k', { seed: 4242 });
    await expect(api.start('easy', 0, 'horse')).rejects.toThrow('wrong side');
    await expect(api.start('easy', 0, 'cat')).rejects.toThrow('locked character');
    const st = await api.start('easy', 0, 'tiger');
    expect(st.seed).toBe(4242);
    const g = new Solo({ seed: st.seed, difficulty: 'easy', side: 0 });
    playOut(g, 20);
    expect(await api.save(st.run, g.acts)).toBe(true);
    const info = await api.state();
    expect(info.saved?.run).toBe(st.run);
    expect(info.saved?.rules).toBe(WAR_RULES);
    expect(info.saved?.acts).toEqual(g.acts);
    // 이어하기: 저장한 기록을 새 Solo 에 다시 넣으면 같은 상태
    const g2 = new Solo({ seed: info.saved!.seed, difficulty: info.saved!.difficulty, side: info.saved!.side });
    for (const a of info.saved!.acts) g2.act(a);
    expect(JSON.stringify(g2.s)).toBe(JSON.stringify(g.s));
    playOut(g2);
    const r = await api.finish(st.run, g2.acts);
    expect(r?.verified).toBe(true);
    expect(r?.turns).toBe(g2.result()!.turns);
    expect(r?.result).toBe(g2.result()!.playerWon ? 'win' : g2.result()!.winner === -1 ? 'draw' : 'lose');
    expect(r?.siaCoins).toBe(1);
    expect((await api.state()).saved).toBeNull();
    expect((await api.finish(st.run, g2.acts))?.reason).toBe('no run');
  });

  it('항복 = 기록이 중간에 끝남 → 짐', async () => {
    const api = createLocalApi(mem(), 'k', { seed: 7 });
    const st = await api.start('normal', 1, 'pig');
    const g = new Solo({ seed: st.seed, difficulty: 'normal', side: 1 });
    playOut(g, 5);
    g.act(['q']);
    const r = await api.finish(st.run, g.acts);
    expect(r?.result).toBe('lose');
    expect(r?.why).toBe('resign');
  });

  it('서버 답 정리 · 거절 까닭', () => {
    expect(normalizeInfo({ stars: ['hard', 'x', 'easy'], saved: { run: 'r', side: 1, seed: '5', acts: [['e']] } })).toMatchObject({ stars: ['easy', 'hard'], saved: { run: 'r', side: 1, seed: 5 } });
    expect(normalizeInfo({}).saved).toBeNull();
    // 이어하기 저장의 규칙 판본: 맨 앞 ['v', 판본], 표시 없는 옛 저장은 0 (화면이 이어 하지 않는다)
    expect(normalizeInfo({ saved: { run: 'r', acts: packSaved([['e']]) } }).saved).toMatchObject({ acts: [['e']], rules: WAR_RULES });
    expect(normalizeInfo({ saved: { run: 'r', acts: [['e']] } }).saved).toMatchObject({ acts: [['e']], rules: 0 });
    expect(unpackSaved(packSaved([['m', 1, 2], ['e']], 3))).toEqual({ acts: [['m', 1, 2], ['e']], rules: 3 });
    expect(unpackSaved(null)).toEqual({ acts: [], rules: 0 });
    expect(unpackSaved([])).toEqual({ acts: [], rules: 0 });
    expect(normalizeFinish({ result: 'win', newStar: true }).newStar).toBe(true);
    expect(rejectOf('bad act')).toBe('bad act');
    expect(rejectOf('something else')).toBeNull();
  });
});
