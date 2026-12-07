/**
 * 시아대전 밸런스 확인 (npm run sweep -- [판 수]).
 *   ① 전투: 어려움 AI 가 가만히 있는 사람(입력 0)을 지형마다 이기는지
 *   ② 전투: 병종 하나를 뺀 부대(같은 AI)가 기본 부대에 지는지 = 병종마다 쓸모가 있는지
 *   ③ 전투: 난이도끼리 (어려움 > 보통 > 쉬움)
 *   ④ 액션: 봇이 요새 공격(수도 포함) · 열차 습격을 깨는 비율과 걸린 시간, 막기 봇이 요새 지키기(수도 포함) · 열차 지키기를 지키는 비율
 *   ⑤ 지도: AI 끼리 한 판 (같은 난이도, 자동 전투) 청 / 홍 승 · 평균 턴, 가만히 있는 사람을 어려움 AI 가 이기는지
 *   ⑥ 전투 안 🤖 자동(보통 AI, 후퇴 안 함)이 적 AI 난이도마다 얼마나 이기고 얼마나 걸리는지 · 1:1 둘 다 자동일 때 전투 길이
 *   ⑦ 요새 · 수도 방어 (규칙 2, BTL.fortBlock): 같은 공격이 요새 없이 / 요새에서 얼마나 이기는지 (요새 지역 지형: 들판 수도 · 고개 · 강)
 *   ⑧ 지도 밸런스: MapAi 끼리 (aiMapGame, 자동 전투 · 확률 액션) MAPN(기본 400)판씩 — 먼저 하는 쪽 · 청군 승률, 평균 턴, 끝난 까닭, 모병 · 배 · 습격 수
 *      (MAPN=400 npm run sweep -- 0 처럼 ①~⑦ 을 0판으로 두면 ⑧ 만 빨리 본다)
 *   ⑩ 사람 같은 AI (규칙 7, AI 판본 2) ↔ 예전 AI (판본 1): 부관 · 잘하는 사람이 적 전투 AI 난이도마다 이기는 비율, 같은 난이도
 *      전투 · 지도 맞대결 (판본 2 승률), 사람 흉내(지도 = 판본 1 보통 MapAi, 전투 = 부관, 액션 · 막기 = 봇)의 혼자 하기 승률
 *   ⑨ 줄 · 대형 전투 (규칙 5): 같은 병력, 진영 특성 켬. 적 AI 난이도마다 가만히 / 부관(자동, 벌칙 포함) / 잘하는 사람 흉내(서툶 없는 AutoAi)의
 *      승률 · 평균 · 최대 전투 길이 · 시간 끝, 그리고 같은 난이도끼리 청군 · 홍군 승률 (진영 특성 치우침)
 */
import { orderAct, aiMapGame, LogWriter,
  ACT, BattleAi, MapAi, Solo, actionBot, actionLimit, createAction, defenseBot, createBattle, mixSeed, stepAction, stepBattle,
  type Difficulty, type Force, type SoloAct, type Terrain,
} from '../src/rules.ts';
import { AutoAi, Pilot, playerAi } from '../src/ui/pilot.ts';

const N = Number(process.argv.slice(2).filter((a) => a !== '--')[0] ?? 40);
const TERRAINS: Terrain[] = ['field', 'forest', 'mountain', 'river'];
const BASE: Force = { inf: 6, cav: 3, art: 1 };

function battle(seed: number, terrain: Terrain, f0: Force, f1: Force, d0: Difficulty | null, d1: Difficulty, defender: 0 | 1 = 1) {
  const b = createBattle({ seed, terrain, forces: [f0, f1], defender });
  const a0 = d0 ? new BattleAi(0, d0, mixSeed(seed, 11)) : null;
  const a1 = new BattleAi(1, d1, mixSeed(seed, 12));
  while (!b.result) stepBattle(b, a0 ? a0.next(b) : 0, a1.next(b));
  return b.result;
}
const pct = (n: number) => `${Math.round((n * 100) / N)}%`;

console.log(`== ① 어려움 AI vs 가만히 있는 사람 (${N}판씩, 사람이 지킴) ==`);
for (const t of TERRAINS) {
  let w = 0;
  let ticks = 0;
  for (let i = 1; i <= N; i++) {
    const r = battle(i, t, BASE, BASE, null, 'hard', 0);
    if (r.winner === 1) w++;
    ticks += r.ticks;
  }
  console.log(`${t.padEnd(8)} AI 승 ${pct(w)} · 평균 ${Math.round(ticks / N / 60)}초`);
}

console.log(`\n== ② 다른 구성 vs 기본 부대 6·3·1, 둘 다 보통 AI, 들판, 왼쪽 · 오른쪽 번갈아 ==`);
const VARIANTS: [string, Force][] = [
  ['기본 6·3·1', BASE],
  ['보병 뺌 0·3·1', { inf: 0, cav: 3, art: 1 }],
  ['기병 뺌 6·0·1', { inf: 6, cav: 0, art: 1 }],
  ['포병 뺌 6·3·0', { inf: 6, cav: 3, art: 0 }],
  ['보병만 12·0·0 (힘 같게)', { inf: 12, cav: 0, art: 0 }],
  ['기병만 0·9·0 (힘 같게)', { inf: 0, cav: 9, art: 0 }],
  ['포병만 0·0·7 (힘 같게)', { inf: 0, cav: 0, art: 7 }],
  ['보병·기병 8·3·0 (힘 같게)', { inf: 8, cav: 3, art: 0 }],
  ['보병·포병 9·0·2 (힘 같게)', { inf: 9, cav: 0, art: 2 }],
];
for (const [name, f] of VARIANTS) {
  let w = 0;
  for (let i = 1; i <= N; i++) {
    const swap = i % 2 === 0; // 왼쪽 · 오른쪽을 번갈아
    const r = swap ? battle(i, 'field', BASE, f, 'normal', 'normal', 0) : battle(i, 'field', f, BASE, 'normal', 'normal', 1);
    if ((swap && r.winner === 1) || (!swap && r.winner === 0)) w++;
  }
  console.log(`${name.padEnd(24)} 승 ${pct(w)}`);
}

console.log(`\n== ③ 난이도 맞대결 (같은 병력, 들판, 왼쪽 · 오른쪽 번갈아) ==`);
for (const [x, y] of [['hard', 'normal'], ['normal', 'easy'], ['hard', 'easy']] as [Difficulty, Difficulty][]) {
  let w = 0;
  for (let i = 1; i <= N; i++) {
    const swap = i % 2 === 0;
    const r = swap ? battle(i, 'field', BASE, BASE, y, x, 0) : battle(i, 'field', BASE, BASE, x, y, 1);
    if ((swap && r.winner === 1) || (!swap && r.winner === 0)) w++;
  }
  console.log(`${x} vs ${y}: ${x} 승 ${pct(w)}`);
}

console.log(`\n== ④ 액션 봇 (${N}판씩, 막기는 defenseBot) ==`);
for (const [kind, capital] of [['fort', false], ['fort', true], ['train', false], ['fortdef', false], ['fortdef', true], ['traindef', false]] as const) {
  for (const d of ['easy', 'normal', 'hard'] as Difficulty[]) {
    let w = 0;
    let t = 0;
    let mx = 0;
    const def = kind === 'fortdef' || kind === 'traindef';
    for (let i = 1; i <= N; i++) {
      const a = createAction({ kind, seed: i * 7919, difficulty: d, capital });
      while (!a.result) stepAction(a, def ? defenseBot(a) : actionBot(a));
      if (a.result === 'win') w++;
      t += a.t;
      mx = Math.max(mx, a.t);
    }
    const idle = createAction({ kind, seed: 1, difficulty: d, capital });
    while (!idle.result) stepAction(idle, 0);
    const name = `${kind}${capital ? '(수도)' : ''}`;
    const lim = actionLimit({ kind, seed: 1, difficulty: d, capital }) / 60;
    console.log(`${name.padEnd(12)} ${d.padEnd(6)} 봇 ${def ? '지킴' : '성공'} ${pct(w)} · 평균 ${(t / N / 60).toFixed(1)}초 (최대 ${Math.round(mx / 60)}) / 제한 ${lim}초 · 가만히 있으면 ${idle.result} (${Math.round(idle.t / 60)}초)`);
  }
}
// 열차 올라타기: 맨 앞 객차(가장 짧은 길) · 가운데 · 맨 뒤 객차(가장 긴 길)에 타는 봇
for (const d of ['easy', 'normal', 'hard'] as Difficulty[]) {
  const n = ACT.train.cars[d];
  const parts: string[] = [];
  for (const [name, skip] of [['맨 앞', 0], ['가운데', (n - 2) >> 1], ['맨 뒤', n - 2]] as const) {
    let w = 0;
    let t = 0;
    let mx = 0;
    for (let i = 1; i <= N; i++) {
      const a = createAction({ kind: 'train', seed: i, difficulty: d });
      while (!a.result) stepAction(a, actionBot(a, skip));
      if (a.result === 'win') w++;
      t += a.t;
      mx = Math.max(mx, a.t);
    }
    parts.push(`${name} ${pct(w)} 평균 ${Math.round(t / N / 60)}초 (최대 ${Math.round(mx / 60)})`);
  }
  console.log(`train ${d.padEnd(6)} 올라타는 객차: ${parts.join(' · ')} / 제한 ${ACT.train.limit / 60}초`);
}

/** 사람 자리를 AI 로 (자동 전투) 또는 아무것도 안 함(idle: 턴 끝 · 전투 후퇴 · 액션 실패) */
function soloGame(seed: number, d: Difficulty, side: 0 | 1, idle: boolean) {
  // AI 의 요새 공격 · 열차 습격은 막기 화면 대신 확률로 (사람이 없는 판)
  const g = new Solo({ seed, difficulty: d, side }, { aiActions: 'chance' });
  const me = new MapAi(side, d, mixSeed(seed, 9));
  while (!g.over) {
    const p = g.waiting!;
    let a: SoloAct;
    if (p.k === 'orders') {
      const o = idle ? ({ t: 'end' } as const) : me.nextOrder(g.s);
      a = orderAct(o);
    } else if (p.k === 'battle') a = idle ? ['b', 1, ''] : ['b', 0];
    else if (p.k === 'raid') a = ['r', idle ? 0 : 1];
    else a = [p.k === 'fort' ? 'f' : 't', ''];
    g.act(a);
  }
  return g.result()!;
}

console.log(`\n== ⑤ 지도 (${N}판씩) ==`);
for (const d of ['easy', 'normal', 'hard'] as Difficulty[]) {
  const w = [0, 0, 0];
  let turns = 0;
  for (let i = 1; i <= N; i++) {
    const r = soloGame(i, d, (i % 2) as 0 | 1, false);
    w[r.winner + 1]++;
    turns += r.turns;
  }
  let idleWins = 0;
  let idleTurns = 0;
  for (let i = 1; i <= N; i++) {
    const r = soloGame(i, d, (i % 2) as 0 | 1, true);
    if (!r.playerWon) idleWins++;
    idleTurns += r.turns;
  }
  console.log(`${d.padEnd(6)} AI 끼리: 청 ${w[1]} · 홍 ${w[2]} · 무 ${w[0]} · 평균 ${(turns / N).toFixed(1)}턴 | 가만히 있는 사람에게 AI 승 ${pct(idleWins)} · 평균 ${(idleTurns / N).toFixed(1)}턴`);
}

console.log(`\n== ⑥ 전투 안 🤖 자동 (사람 자리 = AutoAi, 스스로 후퇴 안 함 · ui/pilot.ts), 기본 부대, ${N}판씩 ==`);
{
  // 혼자 하기: 내 자동 vs 적 AI 난이도 (지형마다), 1:1: 둘 다 자동
  for (const d of ['easy', 'normal', 'hard'] as Difficulty[]) {
    const row: string[] = [];
    for (const t of TERRAINS) {
      let w = 0;
      let ticks = 0;
      let max = 0;
      for (let i = 1; i <= N; i++) {
        const b = createBattle({ seed: i, terrain: t, forces: [BASE, BASE], defender: (i % 2) as 0 | 1 });
        const me = new Pilot(0, i);
        const foe = new BattleAi(1, d, mixSeed(i, 1));
        while (!b.result) stepBattle(b, me.bits(b, 0), foe.next(b));
        if (b.result.winner === 0) w++;
        ticks += b.result.ticks;
        max = Math.max(max, b.result.ticks);
      }
      row.push(`${t} 승 ${pct(w)} ${Math.round(ticks / N / 60)}초(최대 ${Math.round(max / 60)})`);
    }
    console.log(`자동 vs ${d.padEnd(6)} ${row.join(' · ')}`);
  }
  const row: string[] = [];
  for (const t of TERRAINS) {
    let ticks = 0;
    let max = 0;
    let timeUp = 0;
    for (let i = 1; i <= N; i++) {
      const b = createBattle({ seed: i, terrain: t, forces: [BASE, BASE], defender: (i % 2) as 0 | 1 });
      const p0 = new Pilot(0, i);
      const p1 = playerAi(1, i);
      while (!b.result) stepBattle(b, p0.bits(b, 0), p1.next(b));
      ticks += b.result.ticks;
      max = Math.max(max, b.result.ticks);
      if (b.result.why === 'time') timeUp++;
    }
    row.push(`${t} ${Math.round(ticks / N / 60)}초(최대 ${Math.round(max / 60)}, 시간 끝 ${timeUp})`);
  }
  console.log(`1:1 둘 다 자동: ${row.join(' · ')}`);
}

console.log(`
== ⑦ 요새 · 수도 방어 (지키는 병사가 맞아도 23% 를 막는다), ${N}판씩: 공격 승률 요새 없이 → 요새 ==`);
{
  const FORT_TERRAINS: Terrain[] = ['field', 'mountain', 'river'];
  const BIG: Force = { inf: 9, cav: 4, art: 2 };
  const cases: [string, Force, Force, 'auto' | Difficulty, Difficulty][] = [
    ['같은 병력 · 공격 자동 vs 보통', BASE, BASE, 'auto', 'normal'],
    ['같은 병력 · 어려움 vs 어려움', BASE, BASE, 'hard', 'hard'],
    ['1.5배 병력 · 공격 자동 vs 보통', BIG, BASE, 'auto', 'normal'],
    ['1.5배 병력 · 공격 자동 vs 어려움', BIG, BASE, 'auto', 'hard'],
    ['1.5배 병력 · 어려움 vs 어려움', BIG, BASE, 'hard', 'hard'],
  ];
  for (const [name, fa, fd, da, dd] of cases) {
    const row: string[] = [];
    for (const t of FORT_TERRAINS) {
      const w = [0, 0];
      const left = [0, 0];
      for (const [k, fort] of [[0, false], [1, true]] as const) {
        for (let i = 1; i <= N; i++) {
          const b = createBattle({ seed: i, terrain: t, forces: [fa, fd], defender: 1, fort });
          const me = da === 'auto' ? new Pilot(0, i) : null;
          const a0 = da === 'auto' ? null : new BattleAi(0, da, mixSeed(i, 11));
          const a1 = new BattleAi(1, dd, mixSeed(i, 12));
          while (!b.result) stepBattle(b, me ? me.bits(b, 0) : a0!.next(b), a1.next(b));
          if (b.result.winner === 0) w[k]++;
          left[k] += b.result.survivors[1].inf + b.result.survivors[1].cav + b.result.survivors[1].art;
        }
      }
      row.push(`${t} ${pct(w[0])}→${pct(w[1])} (지킨 쪽 남음 ${(left[0] / N).toFixed(1)}→${(left[1] / N).toFixed(1)})`);
    }
    console.log(`${name.padEnd(28)} ${row.join(' · ')}`);
  }
}

{
  const M = Number(process.env.MAPN ?? 400);
  console.log(`
== ⑧ 지도 밸런스: MapAi 끼리 ${M}판씩 (씨앗 1~${M}, 자동 전투) ==`);
  for (const d of ['hard', 'normal', 'easy'] as Difficulty[]) {
    let first = 0;
    let blue = 0;
    let draw = 0;
    let turns = 0;
    const why: Record<string, number> = {};
    const cnt = { buy: 0, sail: 0, raided: 0, winter: 0 };
    for (let i = 1; i <= M; i++) {
      const s = aiMapGame(i, [d, d]);
      if (s.winner === -1) draw++;
      else {
        if (s.winner === s.first) first++;
        if (s.winner === 0) blue++;
      }
      turns += s.turn;
      why[s.why!] = (why[s.why!] ?? 0) + 1;
      for (const e of s.log) if (e.k in cnt) cnt[e.k as keyof typeof cnt]++;
    }
    const p = (n: number) => `${Math.round((n * 100) / Math.max(1, M - draw))}%`;
    const per = (n: number) => (n / M).toFixed(1);
    console.log(`${d.padEnd(6)} 먼저 하는 쪽 승 ${p(first)} · 청군 승 ${p(blue)} · 무 ${draw} · 평균 ${per(turns)}턴 · ${Object.entries(why).map(([k, v]) => `${k} ${v}`).join(' ')} · 판마다 모병 ${per(cnt.buy)} 배 ${per(cnt.sail)} 습격 ${per(cnt.raided)} 겨울 손실 ${per(cnt.winter)}`);
  }
}

console.log(`
== ⑨ 줄 · 대형 전투 (규칙 5), 같은 병력 6·3·1, 진영 특성 켬, 지형 4가지 × ${N}판 ==`);
{
  type P = 'idle' | 'auto' | 'sharp';
  const NAME: Record<P, string> = { idle: '가만히', auto: '부관(자동)', sharp: '잘하는 사람' };
  for (const p0 of ['idle', 'auto', 'sharp'] as P[]) {
    for (const d of ['easy', 'normal', 'hard'] as Difficulty[]) {
      let w = 0;
      let ticks = 0;
      let max = 0;
      let timeUp = 0;
      for (const t of TERRAINS) {
        for (let i = 1; i <= N; i++) {
          const side = (i % 2) as 0 | 1;
          const b = createBattle({ seed: i, terrain: t, forces: [BASE, BASE], defender: side, sides: [side, (1 - side) as 0 | 1] });
          const pl = p0 === 'auto' ? new Pilot(0, i) : null;
          const sh = p0 === 'sharp' ? new AutoAi(0, i, true) : null;
          const foe = new BattleAi(1, d, mixSeed(i, 1));
          while (!b.result) stepBattle(b, pl ? pl.bits(b, 0) : sh ? sh.next(b) : 0, foe.next(b));
          if (b.result.winner === 0) w++;
          ticks += b.result.ticks;
          max = Math.max(max, b.result.ticks);
          if (b.result.why === 'time') timeUp++;
        }
      }
      const n = N * TERRAINS.length;
      console.log(`${NAME[p0].padEnd(8)} vs ${d.padEnd(6)} 승 ${Math.round((w * 100) / n)}% · 평균 ${Math.round(ticks / n / 60)}초 · 최대 ${Math.round(max / 60)}초 · 시간 끝 ${timeUp}`);
    }
  }
  for (const d of ['easy', 'normal', 'hard'] as Difficulty[]) {
    let blue = 0;
    let ticks = 0;
    for (let i = 1; i <= N; i++) {
      // 청군이 왼쪽 · 오른쪽을 번갈아, 지키는 쪽도 번갈아
      const left = (i % 2) as 0 | 1;
      const b = createBattle({ seed: i, terrain: TERRAINS[i % 4], forces: [BASE, BASE], defender: ((i >> 1) % 2) as 0 | 1, sides: [left, (1 - left) as 0 | 1] });
      const a0 = new BattleAi(0, d, mixSeed(i, 11));
      const a1 = new BattleAi(1, d, mixSeed(i, 12));
      while (!b.result) stepBattle(b, a0.next(b), a1.next(b));
      if (b.cfg.sides![b.result.winner] === 0) blue++;
      ticks += b.result.ticks;
    }
    console.log(`${d} vs ${d} 진영 특성: 청군 승 ${pct(blue)} · 평균 ${Math.round(ticks / N / 60)}초`);
  }
}

console.log(`
== ⑩ 사람 같은 AI (판본 2) ↔ 예전 AI (판본 1), 같은 병력 6·3·1, 진영 특성 켬, 지형 4가지 × ${N}판 ==`);
{
  for (const gen of [1, 2] as const) {
    for (const p0 of ['auto', 'sharp'] as const) {
      const row: string[] = [];
      for (const d of ['easy', 'normal', 'hard'] as Difficulty[]) {
        let w = 0;
        for (const t of TERRAINS) for (let i = 1; i <= N; i++) {
          const side = (i % 2) as 0 | 1;
          const b = createBattle({ seed: i, terrain: t, forces: [BASE, BASE], defender: side, sides: [side, (1 - side) as 0 | 1] });
          const pl = p0 === 'auto' ? new Pilot(0, i) : null;
          const sh = p0 === 'sharp' ? new AutoAi(0, i, true) : null;
          const foe = new BattleAi(1, d, mixSeed(i, 1), { gen });
          while (!b.result) stepBattle(b, pl ? pl.bits(b, 0) : sh!.next(b), foe.next(b));
          if (b.result.winner === 0) w++;
        }
        row.push(`${d} ${Math.round((w * 100) / (N * TERRAINS.length))}%`);
      }
      console.log(`전투 판본 ${gen}: ${p0 === 'auto' ? '부관' : '잘하는 사람'} 승 ${row.join(' · ')}`);
    }
  }
  const M = Number(process.env.MAPN ?? 400);
  for (const d of ['easy', 'normal', 'hard'] as Difficulty[]) {
    let bw = 0;
    for (const t of TERRAINS) for (let i = 1; i <= N; i++) {
      const sw = i % 2 === 0;
      const b = createBattle({ seed: i, terrain: t, forces: [BASE, BASE], defender: ((i >> 1) % 2) as 0 | 1, sides: [0, 1] });
      const a = new BattleAi(0, d, mixSeed(i, 11), { gen: sw ? 1 : 2 });
      const c = new BattleAi(1, d, mixSeed(i, 12), { gen: sw ? 2 : 1 });
      while (!b.result) stepBattle(b, a.next(b), c.next(b));
      if (b.result.winner === (sw ? 1 : 0)) bw++;
    }
    let mw = 0;
    for (let i = 1; i <= M; i++) {
      const g2 = (i % 2) as 0 | 1;
      const s = aiMapGame(i, [d, d], { gens: g2 === 0 ? [2, 1] : [1, 2] });
      if (s.winner === g2) mw++;
    }
    console.log(`${d.padEnd(6)} 판본 2 vs 판본 1: 전투 ${Math.round((bw * 100) / (N * TERRAINS.length))}% · 지도 ${Math.round((mw * 100) / M)}% (${M}판)`);
  }
  for (const rules of [6, 7]) {
    const row: string[] = [];
    for (const d of ['easy', 'normal', 'hard'] as Difficulty[]) {
      let w = 0;
      for (let i = 1; i <= N; i++) {
        const setup = { seed: i * 7919, difficulty: d, side: (i % 2) as 0 | 1, rules };
        const g = new Solo(setup);
        const me = new MapAi(setup.side, 'normal', mixSeed(i, 9), { gen: 1 });
        while (!g.over) {
          const p = g.waiting!;
          if (p.k === 'orders') g.act(orderAct(me.nextOrder(g.s)));
          else if (p.k === 'battle') {
            const b = createBattle(g.battleConfig());
            const pl = new Pilot(0, i);
            const foe = g.battleAi();
            const wr = new LogWriter();
            while (!b.result) { const bits = pl.bits(b, 0); wr.push(bits); stepBattle(b, bits, foe.next(b)); }
            g.act(['b', 1, wr.toString()]);
          } else if (p.k === 'raid') g.act(['r', 1]);
          else {
            const a = createAction(g.actionConfig());
            const wr = new LogWriter();
            const def = g.defending;
            while (!a.result) { const bits = def ? defenseBot(a) : actionBot(a); wr.push(bits); stepAction(a, bits); }
            g.act(def ? ['d', wr.toString()] : [p.k === 'fort' ? 'f' : 't', wr.toString()]);
          }
        }
        if (g.result()!.playerWon) w++;
      }
      row.push(`${d} ${Math.round((w * 100) / N)}%`);
    }
    console.log(`혼자 하기 규칙 ${rules} (적 AI 판본 ${rules >= 7 ? 2 : 1}): 사람 흉내 승 ${row.join(' · ')}`);
  }
}
