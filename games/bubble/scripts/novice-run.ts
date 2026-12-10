/**
 * 서툰 사람 봇으로 첫 판 재기: npm run novice -- [판 수=40] [--pro]
 * 초보 = src/bot.ts 의 자동 플레이를 늦게 · 부정확하게 따라 하는 사람 흉내:
 *   · 0.33초(20틱)마다 한 번만 다시 판단하고 그 사이엔 같은 입력을 누르고 있다 (반응 느림)
 *   · 판단의 25% 는 엉뚱하게 (반대 방향 / 가만히 / 아무 때나 점프)
 *   · 쏘기는 판단할 때 절반만
 * --pro = 자동 플레이 그대로 (비교용 — 이 봇도 요괴에 잘 부딪혀서 사람보다 약하다).
 * 판마다 (30분까지): 처음 쓰러질 때까지 걸린 초 · 1지역(8라운드) 클리어 · 끝난 라운드 · 게임 오버까지 걸린 초.
 * 화면 · 서버 규칙에는 쓰지 않는다 (엔진 rng 와 상관없는 자기 난수).
 */
import { botInput, newBotMemo } from '../src/bot.ts';
import { INPUT, createGame, step, type GameState } from '../src/rules.ts';

const all = process.argv.slice(2).filter((a) => a !== '--');
const pro = all.includes('--pro');
const runs = Number(all.find((a) => !a.startsWith('--')) ?? 40);
const MAX_TICKS = 60 * 60 * 30;

function novicePilot(seed: number) {
  let r = seed >>> 0;
  const rnd = () => (r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296;
  const memo = newBotMemo();
  let held = 0;
  let wait = 0;
  return (s: GameState): number => {
    const want = botInput(s, 0, memo); // 봇 기억은 매 틱 (자기가 본 것)
    if (pro) return want;
    if (wait-- > 0) return (held & ~INPUT.FIRE) | (held & INPUT.FIRE && wait % 2 === 0 ? INPUT.FIRE : 0);
    wait = 20;
    const x = rnd();
    if (x < 0.1) held = want & INPUT.LEFT ? INPUT.RIGHT : want & INPUT.RIGHT ? INPUT.LEFT : 0;
    else if (x < 0.18) held = 0;
    else if (x < 0.25) held = INPUT.JUMP;
    else held = (want & ~INPUT.FIRE) | (rnd() < 0.5 ? INPUT.FIRE : 0);
    return held;
  };
}

const sec = (t: number) => (t / 60).toFixed(0);
let firstDeathSum = 0, firstDeathN = 0, r1N = 0, r1Sum = 0, overN = 0, overSum = 0, roundSum = 0;
const ends: number[] = [];
for (let i = 0; i < runs; i++) {
  const seed = 5000 + i * 7;
  const s = createGame({ seed, startRegion: 1, players: [{ character: 'rat' }] });
  const pilot = novicePilot(seed);
  let firstDeath = -1, r1 = -1;
  while (s.phase !== 'over' && s.phase !== 'ending' && s.tick < MAX_TICKS) {
    step(s, [pilot(s)]);
    for (const e of s.events) {
      if (e.t === 'die' && firstDeath < 0) firstDeath = s.tick;
      if (e.t === 'regionClear' && e.region === 1) r1 = s.tick;
    }
  }
  if (firstDeath >= 0) { firstDeathSum += firstDeath; firstDeathN++; }
  if (r1 >= 0) { r1N++; r1Sum += r1; }
  if (s.phase === 'over') { overN++; overSum += s.tick; }
  roundSum += s.round;
  ends.push(s.round);
  console.log(`시드 ${seed}: 라운드 ${s.round} ${s.phase === 'over' ? '게임 오버' : '(30분)'} ${sec(s.tick)}초 · 처음 쓰러짐 ${firstDeath < 0 ? '-' : sec(firstDeath) + '초'} · 1지역 ${r1 < 0 ? '못 깸' : sec(r1) + '초'} · 점수 ${s.players[0].score}`);
}
const at = (n: number) => ends.filter((r) => r >= n).length;
console.log(`\n${pro ? '자동 봇' : '초보 봇'} ${runs}판: 처음 쓰러질 때까지 평균 ${sec(firstDeathSum / Math.max(1, firstDeathN))}초 · ` +
  `게임 오버 ${overN}판 (평균 ${sec(overSum / Math.max(1, overN))}초) · 끝난 라운드 평균 ${(roundSum / runs).toFixed(1)}`);
console.log(`1지역 클리어 ${r1N}/${runs}${r1N ? ` (평균 ${(r1Sum / r1N / 3600).toFixed(1)}분)` : ''} · 라운드 n 이상 간 판: ${[2, 3, 5, 8, 9, 10, 12].map((n) => `${n}라운드 ${at(n)}`).join(' · ')}`);
