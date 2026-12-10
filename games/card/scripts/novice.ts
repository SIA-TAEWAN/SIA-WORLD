/**
 * 첫 판 서툰 사람 측정 (첫 3분 검토, 2026-12-10). 규칙 엔진으로 '처음 해 보는 사람' 두 종류를 돌린다.
 *   npm run novice                 # 영웅마다 300판
 *   npm run novice -- 500 tiger
 * - novice: 의도·방어를 무시하고 손패에서 아무 카드나 낸다(공격을 조금 더 자주), 카드 한 장 낼 때마다 25% 확률로 기력을 남긴 채 턴 끝,
 *   대상은 아무 적, 물약 안 씀, 길은 아무 칸, 보상 카드는 아무거나(30% 건너뛰기), 상점은 그냥 나감, 쉼터는 체력 절반 아래면 쉬기.
 * - decent: tests/bot.ts 의 단순 봇 (들어올 피해만큼 막고 나머지는 공격, 기력을 다 씀).
 * 출력: 첫 전투 승률 · 첫 3전투를 모두 이긴 비율 · 1막 보스까지 간 비율 · 1막을 깬 비율 · 쓰러진 칸(중앙값).
 */
import { HEROES, aliveFoes, apply, canChoose, cardDef, choices, eventDef, newRun, playCost, restHeal, type Input, type RunState } from '../src/game/rules';
import { runInput } from '../tests/bot';

const CAREFUL = process.argv.includes('--careful');
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const N = Math.max(1, Number(args[0]) || 300);
const only = (args[1] ?? '').split(',').filter(Boolean);
const heroes = HEROES.filter((h) => h.ready && (only.length ? only.includes(h.id) : !h.locked));

/** 간단한 난수 (봇 손놀림용 — 판의 씨앗과 따로) */
function rnd(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

function noviceInput(run: RunState, R: () => number, stopped: { turn: number }): Input {
  const pick = <T,>(a: readonly T[]) => a[Math.floor(R() * a.length)];
  switch (run.phase) {
    case 'battle': {
      const b = run.battle!;
      if (b.pending) return { t: 'pick', uid: pick(b.hand).uid };
      if (stopped.turn === b.turn) return { t: 'end' };
      const playable = b.hand.filter((c) => playCost(run, b, c) <= b.energy && cardDef(c.id).kind !== 'curse');
      if (!playable.length) return { t: 'end' };
      const atk = playable.filter((c) => cardDef(c.id).kind === 'atk');
      const c = atk.length && R() < 0.6 ? pick(atk) : pick(playable);
      if (R() < 0.25) stopped.turn = b.turn; // 다음 걸음에 턴 끝 (기력 남김)
      return cardDef(c.id).target === 'enemy' ? { t: 'play', uid: c.uid, target: pick(aliveFoes(b)).uid } : { t: 'play', uid: c.uid };
    }
    case 'map': {
      const cols = choices(run);
      // --careful: 정예 칸이 무서운 줄 아는 초보 (체력 75% 아래면 다른 칸이 있을 때 정예를 피함)
      const next = run.map.rows[run.row + 1];
      const safe = CAREFUL && run.hp < run.maxHp * 0.75 ? cols.filter((c) => next[c].type !== 'elite') : cols;
      return { t: 'go', col: pick(safe.length ? safe : cols) };
    }
    case 'reward': {
      const rw = run.reward!;
      for (let i = 0; i < rw.items.length; i++) {
        const it = rw.items[i];
        if (it.taken) continue;
        if (it.k === 'potion') continue;
        if (it.k === 'card') {
          if (R() < 0.3) continue;
          return { t: 'take', i, pick: Math.floor(R() * it.options.length) };
        }
        if (it.k === 'bossRelic') return { t: 'take', i, pick: Math.floor(R() * it.options.length) };
        return { t: 'take', i };
      }
      return { t: 'leave' };
    }
    case 'shop':
      return { t: 'leave' };
    case 'rest':
      if (run.rest!.done) return { t: 'leave' };
      return restHeal(run) > 0 && run.hp < run.maxHp * 0.5 ? { t: 'heal' } : { t: 'leave' };
    case 'event': {
      const e = run.event!;
      if (e.chosen < 0) {
        const ok = eventDef(e.id).choices.map((c, i) => (canChoose(run, c.ops, c.needGold) ? i : -1)).filter((i) => i >= 0);
        return { t: 'choose', i: pick(ok) };
      }
      return runInput(run);
    }
    default:
      return runInput(run);
  }
}

interface Res {
  firstWin: boolean;
  three: boolean;
  reachBoss: boolean;
  act1: boolean;
  deathRow: number;
  turnsToFirstWin: number;
  cause: string;
  hp: number[];
}

function one(hero: string, s: number, kind: 'novice' | 'decent'): Res {
  const seed = (hero.length * 100003 + s * 7919 + hero.charCodeAt(0) * 31) >>> 0;
  const run = newRun({ seed, hero });
  const R = rnd(seed ^ 0x9e3779b9);
  const stopped = { turn: -1 };
  let wins = 0;
  let firstWin = false;
  let reachBoss = false;
  let turnsToFirstWin = 0;
  let steps = 0;
  let lastBattle: unknown = null;
  const hp: number[] = [];
  while (run.phase !== 'dead' && run.phase !== 'won' && run.act === 1 && steps++ < 20000) {
    if (run.phase === 'battle' && run.battle !== lastBattle) {
      lastBattle = run.battle;
      stopped.turn = -1;
      if (run.battle!.kind === 'boss') reachBoss = true;
    }
    const before = run.phase;
    const kindNow = run.battle?.kind;
    const i = kind === 'novice' ? noviceInput(run, R, stopped) : runInput(run);
    const r = apply(run, i);
    if (!r.ok) throw new Error(`refused ${before}: ${JSON.stringify(i)}`);
    if (before === 'battle' && run.phase === 'reward' && kindNow !== 'boss') {
      wins++;
      hp.push(run.hp / run.maxHp);
      if (wins === 1) {
        firstWin = true;
        turnsToFirstWin = run.battle?.turn ?? 0;
      }
    }
  }
  return { firstWin, three: wins >= 3 || run.act > 1, reachBoss, act1: run.act > 1 || run.phase === 'won', deathRow: run.phase === 'dead' && run.act === 1 ? run.row + 1 : 99, turnsToFirstWin, cause: run.phase === 'dead' ? `${run.battle!.kind}#${wins + 1}` : '', hp };
}

const pct = (n: number, d: number) => `${Math.round((n / d) * 100)}%`.padStart(4);
for (const kind of ['novice', 'decent'] as const) {
  console.log(`\n== ${kind} (${N}판씩, 1막만) ==`);
  console.log('영웅      첫전투  3전투  보스도착  1막클리어  쓰러진칸(중앙)');
  const all: Res[] = [];
  for (const h of heroes) {
    const rs: Res[] = [];
    for (let s = 0; s < N; s++) rs.push(one(h.id, s, kind));
    all.push(...rs);
    const deaths = rs.map((r) => r.deathRow).filter((d) => d < 99).sort((a, b) => a - b);
    console.log(
      `${h.name.padEnd(8)} ${pct(rs.filter((r) => r.firstWin).length, N)}   ${pct(rs.filter((r) => r.three).length, N)}    ${pct(rs.filter((r) => r.reachBoss).length, N)}      ${pct(rs.filter((r) => r.act1).length, N)}       ${deaths.length ? deaths[deaths.length >> 1] : '-'}`,
    );
  }
  const M = all.length;
  const deaths = all.map((r) => r.deathRow).filter((d) => d < 99);
  const hist: Record<number, number> = {};
  for (const d of deaths) hist[d] = (hist[d] ?? 0) + 1;
  const causes: Record<string, number> = {};
  for (const r of all) if (r.cause) causes[r.cause.startsWith('battle') ? r.cause : r.cause.split('#')[0]] = (causes[r.cause.startsWith('battle') ? r.cause : r.cause.split('#')[0]] ?? 0) + 1;
  const avgHp = [0, 1, 2, 3, 4].map((k) => { const v = all.map((r) => r.hp[k]).filter((x) => x != null); return v.length ? `${Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100)}%` : '-'; });
  console.log(`쓰러진 곳(종류#몇 번째 전투): ${Object.entries(causes).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${v}`).join(' ')}`);
  console.log(`n번째 승리 뒤 남은 체력 평균: ${avgHp.join(' · ')}`);
  console.log(
    `전체     ${pct(all.filter((r) => r.firstWin).length, M)}   ${pct(all.filter((r) => r.three).length, M)}    ${pct(all.filter((r) => r.reachBoss).length, M)}      ${pct(all.filter((r) => r.act1).length, M)}   쓰러진 칸별: ${Object.entries(hist).map(([k, v]) => `${k}:${v}`).join(' ')}`,
  );
}
