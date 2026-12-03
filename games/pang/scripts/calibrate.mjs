// 스테이지를 만들고 자동 플레이로 이동 수·별 기준을 정해 supabase/functions/_shared/pang/levels.json 에 쓴다 (몇 분 걸린다).
//   node scripts/calibrate.mjs 101 200    → 그 범위만 다시 만들어 levels.json 에 합친다 (다른 판은 그대로. CPU 수만큼 나눠서)
//   node scripts/calibrate.mjs            → 1 ~ 마지막 판 전부 (시즌1 판도 다시 만들어진다 — 보통은 범위를 준다)
// 방법 (PRD '100스테이지 구성' · '시즌2'):
//   1. 목표 클리어율(장이 갈수록 낮게, 보스는 12%p 낮게)에 맞는 이동 수를 자동 플레이 36판의 분포에서 고른다
//   2. 자동 플레이가 34수를 넘게 쓰면 장애물을 줄여 다시 (구석·구멍 옆처럼 깨기 어려운 칸부터 뺀다)
//   3. 사람 몫 이동 (levelgen 의 margin: 시즌1 챕터 1은 +3, 2~5는 +2, 그 뒤 +1 · 시즌2 11~13장 +2, 그 뒤 +1)
//   4. 별 기준: 시즌1 은 25%·65% 로 만든 뒤 easystars 로 낮췄다. 새로 만드는 판은 바로 P2·P3 (10%·40%)
import { fork } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { fileURLToPath } from 'node:url';
import * as E from '../../../supabase/functions/_shared/pang/engine.ts';
import { build, LAST, margin, P2, P3, seasonOf } from './levelgen.mjs';

const N = 36;
const FILE = new URL('../../../supabase/functions/_shared/pang/levels.json', import.meta.url);
const q = (arr, p) => { const a = arr.slice().sort((x, y) => x - y); if (!a.length) return 0; return a[Math.min(a.length - 1, Math.max(0, Math.floor(p * (a.length - 1) + 0.5)))]; };
function target(L) {
  const ch = L.chapter, j = (L.id - 1) % 10;
  // 시즌2 는 처음 보는 장애물이라 클리어율을 다시 높게 시작해 장마다 3.5%p 씩 내린다 (20장 ≈ 시즌1 마지막 장)
  let t = ch >= 10 ? 0.93 - (ch - 10) * 0.035 : 0.95 - ch * 0.04;
  if (j === 0) t += 0.04;
  if (j === 4) t += 0.03;
  if (j === 9) t -= 0.12;
  t -= (j % 3) * 0.015;
  return Math.max(0.42, Math.min(0.97, t));
}
function calibrate(id) {
  for (let thin = 1; thin > 0.15; thin -= 0.2) {
    const L = build(id, thin);
    const tq = target(L);
    let M, scores = [], wr = 0;
    const scoreOnly = L.goals.length === 1 && L.goals[0].t === 'score';
    if (scoreOnly) {
      M = { 1: 14, 3: 16, 6: 18 }[L.id] || 18;
      const pre = [];
      for (let s = 0; s < N; s++) pre.push(E.playBot({ ...L, goals: [{ t: 'score', n: 1e12 }] }, 1000 + s, { moves: M }).score);
      L.goals[0].n = Math.round(q(pre, 1 - tq) / 100) * 100;
    } else {
      const used = [];
      for (let s = 0; s < N; s++) { const r = E.playBot(L, 1000 + s, { moves: 300 }); used.push(r.won ? r.used : 300); }
      M = Math.max(10, Math.min(50, q(used, tq)));
    }
    // 시한 정령 수가 이동 수 이상이면 터질 일이 없다 (141·156·171 이 그랬다): 사람 몫까지 더한 이동 수보다 2 이상 작게.
    // 클리어율 · 별 기준을 재기 전에 (이동 수가 바뀌면 다시) 맞춘다
    const timer0 = L.bombTimer;
    const capTimer = () => { if (timer0) L.bombTimer = Math.min(timer0, M + margin(L.chapter) - 2); };
    for (let it = 0; it < 4; it++) {
      capTimer();
      let wins = 0; scores = [];
      for (let s = 0; s < N; s++) { const r = E.playBot(L, 5000 + s + it * 100, { moves: M }); if (r.won) { wins++; scores.push(r.score); } }
      wr = wins / N;
      if (wr < tq - 0.12 && M < 50) M++; else if (wr > tq + 0.12 && M > 10) M--; else break;
    }
    if ((M > 34 || wr < tq - 0.2) && thin > 0.3) continue;
    const fresh = seasonOf(id).n > 1;   // 시즌1 은 처음 기준(25%·65%)으로 만든 뒤 easystars 로 낮췄다
    const s2 = Math.round(q(scores, fresh ? P2 : 0.25) / 100) * 100, s3 = Math.round(q(scores, fresh ? P3 : 0.65) / 100) * 100;
    capTimer();   // 마지막 반복에서 이동 수가 바뀌었을 때도 한계 안으로
    const { intro, ...rest } = L;
    return { ...rest, moves: M + margin(L.chapter), stars: [Math.max(s2, 100), Math.max(s3, s2 + (fresh ? 300 : 500))], intro: intro || undefined, botWin: Math.round(wr * 100) / 100 };
  }
}

const [a, b] = process.argv.slice(2).map(Number);
if (process.env.PANG_WORKER) {
  const out = [];
  for (let id = a; id <= b; id++) out.push(calibrate(id));
  process.send(out);
} else {
  const from = a || 1, to = b || LAST;
  const W = Math.max(1, Math.min(12, cpus().length));
  const per = Math.ceil((to - from + 1) / W);
  const jobs = [];
  for (let w = 0; w < W; w++) {
    const f = from + w * per, t = Math.min(to, from + (w + 1) * per - 1);
    if (f > t) break;
    jobs.push(new Promise((res, rej) => { const c = fork(fileURLToPath(import.meta.url), [String(f), String(t)], { env: { ...process.env, PANG_WORKER: '1' } }); c.on('message', res); c.on('error', rej); }));
  }
  const made = (await Promise.all(jobs)).flat().sort((x, y) => x.id - y.id);
  for (const L of made) console.log(L.id, L.name, 'moves', L.moves, 'bot', L.botWin, 'stars', L.stars.join('/'), JSON.stringify(L.goals.map(g => g.t + (g.n ? g.n : ''))));
  let all = [];
  try { all = JSON.parse(readFileSync(FILE, 'utf8')); } catch { /* 처음 */ }
  for (const L of made) { const { botWin, ...keep } = L; void botWin; all[L.id - 1] = keep; }
  all = all.slice(0, LAST);
  writeFileSync(FILE, JSON.stringify(all));
  console.log('supabase/functions/_shared/pang/levels.json 에 썼어요 (' + from + '~' + to + ')');
}
