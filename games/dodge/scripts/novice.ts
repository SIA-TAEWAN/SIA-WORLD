/**
 * 첫 리그 경기 측정: 내가 조종하는 선수를 '서툰 사람' 봇이 맡는다 (같은 편 · 상대는 게임 AI 그대로).
 *   npm run novice -- [판 수=200] [수준=easy] [팀 번호=1]
 * 봇:
 *  - idle   : 아무것도 안 누른다 (같은 편 AI 만으로 얼마나 되나)
 *  - novice : 반응 느림(0.5초) · 받기는 공이 닿기 0.07초 뒤~0.33초 전 아무 때나 누름 (60%, 20% 옆으로 비킴, 20% 가만히) · 달리기 / 필살 · 패스 안 씀 · 공을 들면 1~3초 망설이다 아무 방향으로 던짐 · 가끔 엉뚱하게 움직임
 *  - decent : 같은 편 AI 와 같은 실력 (AI_MATE) 으로 aiPad 가 대신 조종
 */
import { AI_MATE, LEAGUE, type Level } from '../src/game/data.ts';
import { aiPad } from '../src/game/ai.ts';
import { NO_PAD, areaOf, createMatch, flightPos, hitRadius, inHitBox, step, type Match, type Pad, type Player } from '../src/game/sim.ts';
import { leagueSetup } from '../src/game/setup.ts';

const N = Number(process.argv[2] ?? 200);
const LV = (process.argv[3] ?? 'easy') as Level;
const STAGE = Number(process.argv[4] ?? 1);
const REACT = Number(process.env.REACT ?? 30);
/** 받기를 누르는 때: 공이 몸에 닿기 PRESS_MIN ~ PRESS_MAX 틱 전 중 아무 때 (음수 = 늦음) */
const PRESS_MIN = Number(process.env.PMIN ?? -4);
const PRESS_MAX = Number(process.env.PMAX ?? 20);
const TRY = Number(process.env.TRY ?? 0.6);
const TEAM = ['rat', 'ox', 'tiger', 'rabbit']; // 처음 팀 (app.ts DEFAULT_TEAMS[0])

let seed = 1;
const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);

interface Mem { flight: number; plan: 'catch' | 'side' | 'none'; jitter: number; seeAt: number; side: number; holdPoss: number; throwAt: number; wander: number; wdx: number; wdy: number }
const mem: Mem = { flight: -1, plan: 'none', jitter: 0, seeAt: 0, side: 1, holdPoss: -1, throwAt: 0, wander: 0, wdx: 0, wdy: 0 };

/** 공이 몸에 닿기까지 틱 (ai.ts eta 의 간단판) */
function eta(m: Match, q: Player): number {
  const f = m.ball.fly!;
  for (let k = 1; k <= 60 && f.t + k <= f.T; k++) {
    const [x, y, z] = flightPos(f, (f.t + k) / f.T);
    if (inHitBox(q, x, y, z, hitRadius(f, f.t + k))) return k;
  }
  return 99;
}

function novice(m: Match): Pad {
  let q = m.p[m.ctrl[0]];
  const pad: Pad = { ...NO_PAD };
  const b = m.ball;
  if (b.mode === 'held' && b.owner === q.i) {
    if (mem.holdPoss !== b.poss) { mem.holdPoss = b.poss; mem.throwAt = m.tick + 60 + Math.floor(rnd() * 120); }
    if (m.tick >= mem.throwAt) { pad.act = true; pad.dy = Math.floor(rnd() * 3) - 1; }
    else if (rnd() < 0.3) pad.dx = 1; // 앞으로 조금
    return pad;
  }
  const f = b.fly;
  if (b.mode === 'fly' && f && b.live && f.team !== 0) {
    // 날아오는 공의 목표가 다음 틱부터 내가 조종하는 선수가 된다 (sim chooseCtrl) — 그 선수로 본다
    const tg = m.p[f.target];
    if (tg && tg.team === 0 && tg.slot < 3) q = tg;
    if (mem.flight !== f.id) {
      mem.flight = f.id;
      mem.seeAt = m.tick + REACT; // 0.5초 뒤에야 알아챔
      const r = rnd();
      mem.plan = f.target === q.i ? (r < TRY ? 'catch' : r < TRY + (1 - TRY) / 2 ? 'side' : 'none') : 'none';
      mem.jitter = PRESS_MIN + Math.floor(rnd() * (PRESS_MAX - PRESS_MIN + 1)); // 닿기 0.07초 뒤 ~ 0.33초 전
      mem.side = rnd() < 0.5 ? -1 : 1;
    }
    if (m.tick < mem.seeAt) return pad;
    if (mem.plan === 'catch') {
      const e = eta(m, q);
      if (e <= mem.jitter && e < 99) pad.act = true;
    } else if (mem.plan === 'side') pad.dy = mem.side;
    return pad;
  }
  if (b.mode === 'loose' && areaOf(b.x, b.y).team === 0 && !areaOf(b.x, b.y).out && q.slot < 3) {
    if (rnd() < 0.85) { pad.dx = Math.sign(b.x - q.x); pad.dy = Math.abs(b.y - q.y) > 8 ? Math.sign(b.y - q.y) : 0; }
    return pad;
  }
  // 그 밖: 가끔 아무렇게나 걸음
  if (--mem.wander <= 0) { mem.wander = 30 + Math.floor(rnd() * 90); mem.wdx = rnd() < 0.5 ? 0 : rnd() < 0.5 ? -1 : 1; mem.wdy = rnd() < 0.5 ? 0 : rnd() < 0.5 ? -1 : 1; }
  pad.dx = mem.wdx; pad.dy = mem.wdy;
  return pad;
}

function decent(m: Match): Pad {
  const q = m.p[m.ctrl[0]];
  const saved = m.skill[0];
  m.skill[0] = AI_MATE;
  const p = aiPad(m, q);
  m.skill[0] = saved;
  return p;
}

type Bot = (m: Match) => Pad | null;
const bots: Record<string, Bot> = { idle: () => null, novice, decent };

for (const [name, bot] of Object.entries(bots)) {
  let win = 0, lose = 0, draw = 0, secs = 0, myOut = 0, catches = 0, hits = 0;
  const why: Record<string, number> = {};
  for (let i = 0; i < N; i++) {
    seed = 77 + i * 31;
    mem.flight = -1; mem.holdPoss = -1; mem.wander = 0;
    const setup = leagueSetup(LV, STAGE, { seed: 5000 + i, myTeam: TEAM, cutin: 'full' });
    // 비교용: CATCHK · MINT · FETCH=0 으로 도움을 바꿔 잰다 (없으면 게임 그대로)
    if (process.env.CATCHK || process.env.MINT || process.env.FETCH) setup.assist = { fetch: process.env.FETCH !== '0', catchK: Number(process.env.CATCHK ?? 1), minT: Number(process.env.MINT ?? 0) };
    const m = createMatch(setup);
    while (!m.over && m.tick < 60 * 60 * 8) step(m, [bot(m), null]);
    const w = m.over?.winner ?? -1;
    if (w === 0) win++; else if (w === 1) lose++; else draw++;
    why[m.over?.why ?? 'none'] = (why[m.over?.why ?? 'none'] ?? 0) + 1;
    secs += m.tick / 60;
    myOut += m.p.filter((q) => q.team === 0 && q.st === 'out').length;
    for (const q of m.p.filter((p) => p.team === 0)) { catches += q.stats.catches; hits += q.stats.hits; }
  }
  console.log(`${name.padEnd(7)} ${LEAGUE[STAGE - 1].name}(${LV}) ${N}판 — 승 ${Math.round((100 * win) / N)}% · 패 ${lose} · 무 ${draw} · 평균 ${Math.round(secs / N)}초 · 우리 탈락 ${(myOut / N).toFixed(1)} · 우리 받기 ${(catches / N).toFixed(1)} · 맞힘 ${(hits / N).toFixed(1)}`, why);
}
