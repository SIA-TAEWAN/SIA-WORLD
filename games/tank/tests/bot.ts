/**
 * 시험용 봇: 화면(GameScene)이 하는 것처럼 한 판을 두고, 기기가 서버로 보내는 턴 기록(TurnLog[])을 만든다.
 * 걷기는 움직인 걸음만 기록하고(step), 수리킷은 걷는 중간에 쓰며(usedAt), 아이템 · 필살기 · 시간 초과도 섞는다.
 */
import { Match, type MatchOptions } from '../src/game/match';
import { Rng } from '../src/game/rng';
import type { MapId } from '../src/data/maps';
import type { PlayerSetup, TurnInput } from '../src/game/types';
import type { TurnLog } from '../src/game/replay';
import { decideMove, decideShot } from '../src/ai/ai';

export interface BotGame {
  match: Match;
  log: TurnLog[];
}

/**
 * 판을 끝까지 (또는 maxTurns 턴까지) 둔다.
 * aiRng 를 주면 AI 탱크는 화면(GameScene.updateAi)처럼 둔다: decideMove → 한 걸음씩(막히면 0) → 떨어졌으면 null, 아니면 decideShot.
 */
export function botPlay(setups: PlayerSetup[], mapId: MapId, seed: number, options: MatchOptions, botSeed: number, maxTurns = 400, aiRng?: Rng): BotGame {
  const m = new Match(setups, mapId, seed, options);
  const r = new Rng(botSeed);
  const log: TurnLog[] = [];
  while (!m.over && log.length < maxTurns) {
    m.startTurn();
    if (m.over) break;
    const t = m.cur;
    if (t.ai && aiRng) {
      // GameScene.updateAi 를 그대로 옮긴 것 (replay.ts aiTurn 과 따로 쓴다 — 둘이 같은지 시험한다)
      const runs: number[] = [];
      let move = decideMove(m, t.ai, aiRng);
      while (move !== 0) {
        const dir: 1 | -1 = move > 0 ? 1 : -1;
        if (!m.moveStep(dir)) move = 0;
        else {
          move -= dir;
          const last = runs[runs.length - 1];
          if (last !== undefined && Math.sign(last) === dir) runs[runs.length - 1] += dir;
          else runs.push(dir);
        }
      }
      if (!t.alive) {
        log.push({ turn: m.turn, runs, input: null, facing: t.facing, used: [], usedAt: [], ai: 1 });
        m.checkWinner();
        continue;
      }
      const shot = decideShot(m, t.ai, aiRng);
      t.facing = shot.facing;
      log.push({ turn: m.turn, runs, input: shot, facing: t.facing, used: [], usedAt: [], ai: 1 });
      m.fire(shot);
      continue;
    }
    const runs: number[] = [];
    const used: number[] = [];
    const usedAt: number[] = [];
    let walked = 0;
    const want = r.next() < 0.6 ? r.int(-60, 60) : 0;
    const repairAt = t.items.includes('repair') && t.hp < t.maxHp && r.next() < 0.7 ? r.int(0, Math.abs(want)) : -1;
    const tryRepair = () => {
      if (repairAt >= 0 && walked >= repairAt && !used.length) {
        const slot = t.items.indexOf('repair');
        if (slot >= 0 && m.useItemNow(slot) !== null) {
          used.push(slot);
          usedAt.push(walked);
        }
      }
    };
    tryRepair();
    for (let i = 0; i < Math.abs(want) && t.alive; i++) {
      const dir: 1 | -1 = want > 0 ? 1 : -1;
      if (!m.moveStep(dir)) break;
      const last = runs[runs.length - 1];
      if (last !== undefined && Math.sign(last) === dir) runs[runs.length - 1] += dir;
      else runs.push(dir);
      walked++;
      tryRepair();
    }
    const rec: TurnLog = { turn: m.turn, runs, input: null, facing: t.facing, used, usedAt };
    if (t.ai) rec.ai = 1;
    if (!t.alive) {
      log.push(rec);
      m.checkWinner();
      continue;
    }
    if (r.next() < 0.05) {
      log.push(rec);
      m.skipTurn();
      continue;
    }
    const enemy = m.tanks.find((o) => o.alive && o.team !== t.team) ?? t;
    const facing: 1 | -1 = enemy.x >= t.x ? 1 : -1;
    const slot = t.items.findIndex((it) => it && it !== 'repair');
    const input: TurnInput = {
      angle: r.int(t.def.angleMin, t.def.angleMax),
      facing,
      power: Math.round(r.range(35, 95) * 10) / 10,
      weapon: (m.canUseUlt(t) && r.next() < 0.6 ? 2 : r.next() < 0.4 ? 1 : 0) as 0 | 1 | 2,
      itemSlot: slot >= 0 && r.next() < 0.5 ? slot : null,
    };
    rec.input = input;
    rec.facing = facing;
    log.push(rec);
    t.facing = facing;
    m.fire(input);
  }
  if (!m.over) m.startTurn();
  return { match: m, log };
}
