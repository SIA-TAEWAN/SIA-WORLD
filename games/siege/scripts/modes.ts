/**
 * 판본 2 방식 밸런스 — `node --experimental-strip-types scripts/modes.ts [--pvp 300] [--endless 6] [--daily 40]`
 *   1. 성 필살기: AI(어려움) 둘이 무작위 덱 · 무작위 필살기로 → 필살기별 승률 (상대와 다른 필살기일 때만 센다, 무 = 반 승)
 *   2. 무한 방어: 봇(어려움)이 영웅 레벨 1 · 4 · 8 · 12 로 버틴 시간
 *   3. 오늘의 도전: 씨앗마다 봇(어려움)의 조건별 승률 · 점수
 */
import {
  DAILY_MODS, HERO_IDS, Rng, SKILL_IDS, SiegeAi, createSim, dailyDef, dailyScore, mixSeed, playAi, resultOf, stepSim,
  type MatchConfig, type SkillId,
} from '../../../supabase/functions/_shared/siege/index.ts';
import { soloDeckFor } from './solo-deck.ts';

const arg = (name: string, def: number) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? Number(process.argv[i + 1]) : def;
};
const play = (cfg: MatchConfig, sides: number) => {
  const sim = createSim(cfg);
  playAi(sim, sides === 2 ? [new SiegeAi(0, 'hard', cfg.seed), new SiegeAi(1, 'hard', cfg.seed)] : [new SiegeAi(0, 'hard', cfg.seed)], (s, i) => void stepSim(s, i));
  return resultOf(sim);
};
const deck = (rng: Rng) => {
  const pool = HERO_IDS.slice();
  const out: string[] = [];
  while (out.length < 6) out.push(pool.splice(rng.u32() % pool.length, 1)[0]);
  return out;
};

{
  const n = arg('pvp', 300);
  const rng = new Rng(4321);
  const sc: Record<SkillId, { g: number; w: number }> = { drum: { g: 0, w: 0 }, bell: { g: 0, w: 0 }, horn: { g: 0, w: 0 } };
  const pair: Record<string, { g: number; w: number }> = {};
  let draws = 0;
  for (let i = 0; i < n; i++) {
    const a = SKILL_IDS[i % 3];
    const b = SKILL_IDS[(i + 1 + (Math.floor(i / 3) % 2)) % 3];
    // 같은 덱 두 벌을 편을 바꿔 가며 (덱 · 자리 차이를 지운다)
    const d0 = deck(rng), d1 = deck(rng);
    for (const sw of [0, 1]) {
      const r = play({ mode: 'pvp', seed: mixSeed(99, i), decks: sw ? [d1, d0] : [d0, d1], skills: sw ? [b, a] : [a, b] }, 2);
      const va = r.winner === -1 ? 0.5 : r.winner === sw ? 1 : 0;
      if (r.winner === -1) draws++;
      sc[a].g++; sc[a].w += va; sc[b].g++; sc[b].w += 1 - va;
      const k = `${a}>${b}`;
      (pair[k] ??= { g: 0, w: 0 }).g++;
      pair[k].w += va;
    }
  }
  console.log(`== 성 필살기 (${n * 2}판, 무승부 ${Math.round((draws * 100) / (n * 2))}%) ==`);
  for (const k of SKILL_IDS) console.log(k.padEnd(6), `${Math.round((sc[k].w * 100) / sc[k].g)}%`, `(${sc[k].g}판)`);
  console.log(Object.entries(pair).map(([k, v]) => `${k} ${Math.round((v.w * 100) / v.g)}%`).join('  '));
}
{
  const n = arg('endless', 6);
  console.log(`\n== 무한 방어: 봇(어려움) 버틴 시간 (씨앗 ${n}개, 초) ==`);
  for (const lv of [1, 4, 8, 12]) {
    for (const skill of SKILL_IDS) {
      const t: number[] = [];
      for (let s = 0; s < n; s++) {
        const d = soloDeckFor(Math.min(12, lv));
        const r = play({ mode: 'solo', seed: mixSeed(5, s), endless: true, decks: [d, []], levels: Object.fromEntries(d.map((h) => [h, lv])), skills: [skill] }, 1);
        t.push(Math.round(r.ticks / 20));
      }
      t.sort((a, b) => a - b);
      console.log(`Lv${String(lv).padStart(2)} ${skill.padEnd(5)} 가운데 ${t[Math.floor(n / 2)]}  (${t.join(' ')})`);
    }
  }
}
{
  const n = arg('daily', 40);
  console.log(`\n== 오늘의 도전: 봇(어려움) 조건별 (씨앗 ${n}개) ==`);
  const by: Record<string, { g: number; w: number; score: number }> = {};
  for (let s = 0; s < n; s++) {
    const seed = mixSeed(2026, s);
    const def = dailyDef(seed);
    const r = play({ mode: 'solo', seed, daily: true, decks: [soloDeckFor(def.region), []] }, 1);
    const b = (by[def.mod] ??= { g: 0, w: 0, score: 0 });
    b.g++;
    if (r.winner === 0) b.w++;
    b.score += dailyScore(r);
  }
  for (const m of DAILY_MODS) {
    const b = by[m.id];
    console.log(m.id.padEnd(8), b ? `${b.w}/${b.g} 승, 평균 점수 ${Math.round(b.score / b.g)}` : '-');
  }
}
