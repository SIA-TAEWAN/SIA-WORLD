/**
 * 서툰 사람 봇으로 맵 난이도 재기 (시험 · 화면에는 안 들어감).
 *   node --experimental-strip-types scripts/novice.ts [맵=1] [사람 수=10] [novice|decent|sharp] [캐릭터=rat] [--seed=1000] [--tries=4] [--cp=2]
 *
 * 사람 흉내: 앞을 조금만 보고(horizon) 계획을 세우고, 그 계획을 반응 간격(replan)만큼은 고치지 않고 그대로 한다.
 *   하는 동안 손이 서툴다 — 점프를 조금 이르게 · 늦게 누름(jumpEarly · jumpLate 틱), 높은/낮은 점프를 잘못 고름(holdMiss),
 *   공격 버튼을 늘 누르지는 않음(atkOff = 손을 뗀 구간 비율). 계획은 이 실수를 모른다.
 * 한 '도전' = 이어하기를 포함해 깰 때까지 (최대 tries 판). 판마다: 깼나 · 죽은 자리(칸 · 이유 · 보스 방인가) · 걸린 초.
 */
import { distanceField } from '../src/bot.ts';
import {
  BOSSES, BST, IN_ATTACK, IN_DOWN, IN_JUMP, IN_LEFT, IN_RIGHT, IN_UP, MODE, SUB, buildWorld, cloneState, createRun, mapDef, step,
  type CharId, type Run, type World, type YokaiEvent, type YokaiState,
} from '../src/rules.ts';

const argv = process.argv.slice(2).filter(a => a !== '--');
const flags = argv.filter(a => a.startsWith('--'));
const args = argv.filter(a => !a.startsWith('--'));
const mapId = +(args[0] ?? 1);
const runs = +(args[1] ?? 10);
const level = (args[2] ?? 'novice') as keyof typeof SKILL;
const char = (args[3] ?? 'rat') as CharId;
const seed0 = +(flags.find(f => f.startsWith('--seed='))?.slice(7) ?? 1000);
const tries = +(flags.find(f => f.startsWith('--tries='))?.slice(8) ?? 4);
/** --cp=2 : 보스 방 앞 중간 지점부터 (보스만 재기) */
const cp = +(flags.find(f => f.startsWith('--cp='))?.slice(5) ?? 0);

const SKILL = {
  /** 서툰 사람: 0.33초마다 다시 보고, 1초 앞까지만, 점프 4틱 이르게 ~ 6틱 늦게, 4번에 1번 높이 잘못, 공격 20 % 쉼 */
  novice: { replan: 20, horizon: 60, beam: 3, jumpEarly: 4, jumpLate: 6, holdMiss: 0.25, atkOff: 0.2 },
  /** 실수 없음 (봇이 맞는지 확인용) */
  sharp: { replan: 10, horizon: 100, beam: 5, jumpEarly: 0, jumpLate: 0, holdMiss: 0, atkOff: 0 },
  /** 보통 사람 */
  decent: { replan: 10, horizon: 100, beam: 5, jumpEarly: 2, jumpLate: 2, holdMiss: 0.08, atkOff: 0.05 },
} as const;
const P = SKILL[level];

const A = IN_ATTACK, L = IN_LEFT, R = IN_RIGHT, U = IN_UP, D = IN_DOWN, J = IN_JUMP;
/** 사람이 주로 쓰는 점프만: 앞으로 · 제자리 · 뒤로 (공중에서 방향을 뒤집는 묘기는 안 함) */
const COMBOS: [number, number][] = [[1, 1], [1, 0], [0, 0], [-1, -1], [0, 1]];

/** 작은 난수 (봇 실수용, 판 규칙과 무관) */
function mulberry(a: number) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

interface Fields { door: Int32Array; room: Int32Array }
function cellDist(w: World, f: Int32Array, s: YokaiState): number {
  const c = Math.floor(s.x / SUB / 32);
  for (const dy of [20, 4]) {
    const r = Math.floor((s.y / SUB - dy) / 32);
    const v = c >= 0 && c < w.W && r >= 0 && r < w.H ? f[r * w.W + c] : -1;
    if (v >= 0) return v;
  }
  return 99999;
}
function value(w: World, F: Fields, s: YokaiState): number {
  if (s.result === 'clear') return 4e7;
  if (s.key === 2) return 3e7 - cellDist(w, F.door, s);
  if (s.key === 1) return 2e7 - Math.floor((Math.abs(s.x - s.keyX) + Math.abs(s.y - s.keyY)) / SUB);
  if (s.lock || s.bossIdx > 0) {
    const b = s.boss;
    const dealt = b ? b.max - b.hp : 0;
    return 1e7 + s.bossIdx * 1e5 + dealt * 100 - (b ? Math.floor(Math.abs(s.x - b.x) / SUB / 64) : 0);
  }
  return -cellDist(w, F.room, s) * 64 + Math.floor(s.x / SUB / 8);
}

/** v = 지금 값, m = 이 길에서 가장 좋았던 값, mt = 그 값에 처음 닿은 틱 (늦장 부리는 계획을 막는다) */
interface Node { s: YokaiState; bits: number[]; v: number; m: number; mt: number }
/** 더 앞섬(한 칸 단위) → 같으면 더 빨리 닿은 것 */
const better = (a: Node, b: Node | null) => !b || Math.floor(a.m / 64) > Math.floor(b.m / 64) || (Math.floor(a.m / 64) === Math.floor(b.m / 64) && a.mt < b.mt);

/** 지금 상태에서 horizon 틱 앞까지 빔 탐색 → 가장 좋은 입력 줄 (죽지 않는 것 우선) */
function plan(run: Run, F: Fields, from: YokaiState, atk: number): number[] {
  const w = run.world;
  const end = from.t + P.horizon;
  const buckets = new Map<number, Node[]>();
  /** 8틱 창마다 모아서 가장 앞선 beam 개만 펼친다 */
  let curWin = -1;
  const put = (n: Node) => { const k = Math.max(curWin + 1, (Math.min(n.s.t, end) - from.t) >> 3); (buckets.get(k) ?? buckets.set(k, []).get(k)!).push(n); };
  let best: Node | null = null;
  let safe: Node | null = null;
  const sim = (n: Node, fixed: readonly number[], air: number | null) => {
    run.s = cloneState(n.s);
    const bits = n.bits.slice();
    const dead = () => run.s.mode === MODE.dead || run.s.deaths > n.s.deaths || run.s.result === 'fail';
    for (const b of fixed) { step(run, b, null); bits.push(b); if (dead()) return; if (run.s.result) break; }
    if (air !== null) {
      let k = 0;
      while (!run.s.result && run.s.mode === MODE.air && k++ < 120) { step(run, air, null); bits.push(air); if (dead()) return; }
    }
    const v = value(w, F, run.s);
    const node: Node = { s: run.s, bits, v, m: v > n.m ? v : n.m, mt: v > n.m ? run.s.t : n.mt };
    if (run.s.result || run.s.t >= end) { if (better(node, best)) best = node; return; }
    if (better(node, safe)) safe = node;
    put(node);
  };
  { const v0 = value(w, F, from); put({ s: from, bits: [], v: v0, m: v0, mt: from.t }); }
  const seen = new Set<string>();
  for (let win = 0; win <= (P.horizon >> 3); win++) {
    const list = buckets.get(win);
    if (!list) continue;
    buckets.delete(win);
    curWin = win;
    list.sort((a, b) => b.v - a.v);
    let kept = 0;
    for (const n of list) {
      if (kept >= P.beam) break;
      const s = n.s;
      if (s.t >= end) continue;
      const key = `${s.t >> 3}|${s.mode}|${s.x >> 11}|${s.y >> 11}|${s.key}|${s.boss ? s.boss.hp : -1}`;
      if (seen.has(key)) continue;
      seen.add(key);
      kept++;
      expand(n);
    }
  }
  function expand(n: Node) {
    const s = n.s;
    if (s.mode === MODE.ladder) {
      sim(n, Array(8).fill(U), null); sim(n, Array(8).fill(D), null);
      sim(n, [...(s.prevB & J ? [0] : []), J], 0);
      return;
    }
    if (s.mode === MODE.air) { sim(n, [], atk); sim(n, [], R | atk); return; }
    if (s.mode !== MODE.ground) { sim(n, Array(8).fill(0), null); return; }
    sim(n, Array(6).fill(R | atk), null);
    sim(n, Array(6).fill(L | atk), null);
    sim(n, Array(6).fill(atk), null);
    if (s.lock || s.boss) sim(n, Array(6).fill(U | A), null);
    for (const [d, a] of COMBOS) {
      const dirB = d > 0 ? R : d < 0 ? L : 0;
      const airB = (a > 0 ? R : a < 0 ? L : 0) | atk;
      for (const high of [true, false]) {
        const pre = s.prevB & J ? [dirB | atk] : [];
        const seq = [...pre, ...Array(high ? 14 : 2).fill(dirB | J | atk)];
        sim(n, seq.map((b, i) => (i >= pre.length + 4 ? (b & ~(L | R)) | (airB & (L | R)) : b)), airB);
      }
    }
    sim(n, Array(8).fill(U), U);
    sim(n, [...(s.prevB & J ? [D] : []), D | J, D], 0);
    sim(n, Array(8).fill(D), D);
  }
  const pick = (best ?? safe) as Node | null;
  return pick && pick.bits.length ? pick.bits : Array(P.replan).fill(R | atk);
}

/** 계획에 손 실수를 넣는다: 점프 누르는 순간이 조금 이르거나 늦고, 누르는 길이를 잘못 고른다 */
function clumsy(bits: number[], rnd: () => number, atkOn: boolean): number[] {
  const out: number[] = [];
  for (let i = 0; i < bits.length; i++) {
    const b = bits[i];
    const pressed = (b & J) && !(i > 0 && bits[i - 1] & J);
    if (pressed) {
      // 누르는 순간: jumpEarly 틱 일찍 ~ jumpLate 틱 늦게 (고르게)
      const off = Math.floor(rnd() * (P.jumpEarly + P.jumpLate + 1)) - P.jumpEarly;
      const before = i > 0 ? bits[i - 1] & ~J : b & ~J;
      for (let k = 0; k < off; k++) out.push(before);
      for (let k = 0; k < -off && out.length && !(out[out.length - 1] & J); k++) out.pop();
      let hold = 0;
      while (i + hold < bits.length && bits[i + hold] & J) hold++;
      let want = hold;
      if (rnd() < P.holdMiss) want = hold >= 4 ? 2 : 14;
      for (let k = 0; k < want; k++) out.push(k < hold ? bits[i + k] : (bits[i + hold - 1] ?? b));
      i += hold - 1;
      continue;
    }
    out.push(b);
  }
  return atkOn ? out : out.map(b => b & ~A);
}

interface Death { col: number; why: string; boss: boolean; t: number; pat: string }
interface RunOut { clear: boolean; ticks: number; deaths: Death[]; reached: number; bossHp: number }

function playOne(seed: number, rnd: () => number): RunOut {
  const run = createRun(mapId, char, seed, cp ? { cp } : {});
  const w = run.world;
  const F: Fields = {
    door: distanceField(w, Math.floor(w.door!.x / 32), Math.floor((w.door!.y - 16) / 32)),
    room: distanceField(w, Math.floor((w.room!.x0 + 200) / 32), Math.floor((w.room!.floor - 16) / 32)),
  };
  const deaths: Death[] = [];
  let queue: number[] = [];
  let reached = 0;
  const real = run.s;
  let s = real;
  let atkOn = true;
  const ev: YokaiEvent[] = [];
  while (!s.result) {
    if (s.mode === MODE.dead) { run.s = s; step(run, 0, null); s = run.s; queue = []; continue; }
    if (!queue.length) {
      if (rnd() < P.atkOff) atkOn = !atkOn; else atkOn = true;
      const p = plan(run, F, s, A);
      run.s = s;
      const q = clumsy(p, rnd, atkOn);
      // 점프 버튼을 누르는 도중에 끊지 않는다 (사람 손은 누른 길이를 이미 정했다)
      let k = Math.min(P.replan, q.length);
      while (k < q.length && q[k - 1] & J) k++;
      queue = q.slice(0, k);
    }
    run.s = s;
    ev.length = 0;
    step(run, queue.shift()!, ev);
    s = run.s;
    reached = Math.max(reached, Math.floor(s.x / SUB / 32));
    // TRACE=1 : 0.5초마다 자리 · 요괴 칸
    if (process.env.TRACE && s.t % 30 === 0) console.log(s.t, (s.x / SUB / 32).toFixed(1), (s.y / SUB / 32).toFixed(1), s.mode, s.prevB, s.foes.map(f => `${f.x >> 13}`).join(','));
    for (const e of ev) {
      if (e.type !== 'die') continue;
      const b = s.boss;
      // 보스 방에서 죽었으면 그때 보스가 하던 공격 (쉬는 중이면 rest, 불려 온 요괴가 있으면 +요괴)
      const pat = b ? (b.st === BST.act || b.st === BST.warn ? BOSSES[b.id].patterns[b.pat].kind : b.st === BST.rest ? 'rest' : 'intro') + (s.foes.length ? '+요괴' : '') : '';
      deaths.push({ col: Math.floor(e.x / 32), why: e.why, boss: !!(s.lock || s.boss), t: s.t, pat });
    }
  }
  return { clear: s.result === 'clear', ticks: s.t, deaths, reached, bossHp: s.boss ? s.boss.hp : -1 };
}

const w = buildWorld(mapDef(mapId));
console.log(`맵 ${mapId} (${w.W}칸, 보스 방 ${Math.floor(w.room!.x0 / 32)}칸~, 중간 지점 ${w.cps.map(c => Math.floor(c.x / 32)).join('·')}칸, 제한 ${Math.floor(w.limitTicks / 60)}초) · ${level} · ${char} · ${runs}명 × 최대 ${tries}판`);
let firstRunClears = 0, everClears = 0, totalRuns = 0, sumMin = 0;
const deathCols = new Map<string, number>();
const t0 = Date.now();
for (let i = 0; i < runs; i++) {
  const rnd = mulberry(seed0 + i * 7919);
  let ticks = 0;
  const line: string[] = [];
  for (let k = 0; k < tries; k++) {
    const r = playOne(seed0 + i * 31 + k, rnd);
    totalRuns++;
    ticks += r.ticks;
    for (const d of r.deaths) {
      const key = d.boss ? `보스(${d.pat || d.why})` : `${Math.floor(d.col / 10) * 10}~${Math.floor(d.col / 10) * 10 + 9}칸 ${d.why}`;
      deathCols.set(key, (deathCols.get(key) ?? 0) + 1);
    }
    line.push(`${r.clear ? '깸' : `실패(최대 ${r.reached}칸${r.bossHp >= 0 ? ` 보스hp ${r.bossHp}` : ''})`} ${Math.round(r.ticks / 60)}초 죽음 ${r.deaths.length} [${r.deaths.map(d => (d.boss ? 'B' : d.col) + d.why[0]).join(' ')}]`);
    if (r.clear) {
      if (k === 0) firstRunClears++;
      everClears++;
      sumMin += ticks / 3600;
      break;
    }
  }
  console.log(`#${i + 1} ${line.join(' → ')}`);
}
console.log(`첫 판에 깸 ${firstRunClears}/${runs} · ${tries}판 안에 깸 ${everClears}/${runs} · 깬 사람 평균 ${everClears ? (sumMin / everClears).toFixed(1) : '-'}분 (이어하기 포함) · 판 ${totalRuns} · ${((Date.now() - t0) / 1000).toFixed(0)}초`);
console.log('죽은 자리:', [...deathCols.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(' · '));
