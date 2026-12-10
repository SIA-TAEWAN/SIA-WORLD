/**
 * 서툰 사람 봇 대 AI 1:1 (첫 판 난이도 확인용). 사람 봇은 걷지 않고, 바람을 보지 않으며(windTrust 0),
 * 첫 발은 크게 빗나가고(spread) 다음 발부터 지난 발의 빗나감을 조금씩만 고친다(keep). 기본탄만 쏘고 필살기는 반쯤 쓴다.
 * 판마다 맵 · 두 탱크를 씨앗으로 고르고, 서든데스(30턴) · 바람 느리게(설정 화면 기본값) — 화면의 AI 1:1 처럼.
 *
 *   npm run novice -- normal 200            # 초보 · 서툰 사람 봇 대 AI 보통
 *   npm run novice -- easy 200 easy         # 셋째 인자: 게임 모드 (easy = 초보 모드, 내 탄이 적 쪽으로 휜다)
 */
import { Match, type GameMode } from '../src/game/match';
import { Rng } from '../src/game/rng';
import { RANDOM_TANK_IDS } from '../src/game/data';
import { RANDOM_MAP_IDS } from '../src/data/maps';
import type { Difficulty, PlayerSetup, TurnInput } from '../src/game/types';
import { aiItems, bestAim, decideMove, decideShot, zeroOf } from '../src/ai/ai';
import { SUDDEN_TURN } from '../src/game/sudden';

interface Human {
  spread: number;
  keep: number;
  jitter: number;
  ult: number;
}
const HUMANS: Record<string, Human> = {
  novice: { spread: 360, keep: 0.75, jitter: 120, ult: 0.5 },
  decent: { spread: 220, keep: 0.5, jitter: 60, ult: 0.8 },
};

const tri = (r: Rng) => r.next() + r.next() - 1;

function humanShot(m: Match, h: Human, r: Rng): TurnInput {
  const me = m.cur;
  const target = m.tanks.find((t) => t.alive && t.team !== me.team)!;
  const zero = zeroOf(m, me, target);
  const off = Math.round(zero ? zero.miss * h.keep + tri(r) * h.jitter : tri(r) * h.spread + tri(r) * h.jitter);
  const weapon: 0 | 2 = m.canUseUlt(me) && r.next() < h.ult ? 2 : 0;
  const aim = bestAim(m, me, target, m.weaponOf(me, weapon), 0, off); // 바람은 안 본다
  return { angle: Math.round(aim.angle), power: Math.round(aim.power), facing: aim.facing, weapon, itemSlot: null };
}

const [diff = 'normal', sn = '200', mode = 'normal', who = 'novice'] = process.argv.slice(2);
const games = Number(sn);
const h = HUMANS[who];
let win = 0, lose = 0, draw = 0, turns = 0, firstHit = 0, firstHitN = 0, hitShots = 0, shots = 0;
for (let g = 0; g < games; g++) {
  const seed = (Math.imul(g + 1, 0x9e3779b1) ^ 0x51f15e) >>> 0;
  const pick = new Rng(seed ^ 0x1234567);
  const map = pick.pick(RANDOM_MAP_IDS);
  const tanks = [pick.pick(RANDOM_TANK_IDS), pick.pick(RANDOM_TANK_IDS)];
  const aiRng = new Rng(seed ^ 0x5bd1e995);
  const hr = new Rng(seed ^ 0x27d4eb2f);
  const setups: PlayerSetup[] = [
    { name: 'me', tank: tanks[0], team: 0, ai: null, items: [] },
    { name: 'ai', tank: tanks[1], team: 1, ai: diff as Difficulty, items: aiItems(diff as Difficulty, aiRng) as PlayerSetup['items'] },
  ];
  const m = new Match(setups, map, seed, { sudden: SUDDEN_TURN, wind: 'slow', mode: mode as GameMode });
  let t = 0, myShots = 0, gotFirst = false;
  while (!m.over && t < 200) {
    m.startTurn();
    if (m.over) break;
    t++;
    const me = m.cur;
    if (me.ai) {
      const mv = decideMove(m, me.ai, aiRng);
      for (let i = 0; i < Math.abs(mv); i++) if (!m.moveStep(mv > 0 ? 1 : -1)) break;
      if (!me.alive) { m.checkWinner(); continue; }
      if (m.over) break;
      const input = decideShot(m, me.ai, aiRng);
      me.facing = input.facing;
      m.fire(input);
    } else {
      const before = me.damageDealt;
      const input = humanShot(m, h, hr);
      me.facing = input.facing;
      m.fire(input);
      myShots++;
      shots++;
      if (me.damageDealt > before) {
        hitShots++;
        if (!gotFirst) { gotFirst = true; firstHit += myShots; firstHitN++; }
      }
    }
  }
  turns += t;
  if (m.winner === 0) win++;
  else if (m.winner === 1) lose++;
  else draw++;
}
const pct = (x: number) => ((100 * x) / games).toFixed(1);
console.log(`${who} vs AI ${diff} (모드 ${mode}): ${games}판, 승 ${pct(win)}% · 패 ${pct(lose)}% · 무 ${pct(draw)}% · 평균 ${(turns / games).toFixed(1)}턴`);
console.log(`  사람 명중 ${((100 * hitShots) / Math.max(1, shots)).toFixed(0)}% · 첫 명중까지 평균 ${(firstHit / Math.max(1, firstHitN)).toFixed(1)}발 (명중 못 한 판 ${games - firstHitN})`);
