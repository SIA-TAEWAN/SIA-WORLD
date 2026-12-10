/**
 * 첫 판 체감 (첫 3분 검토, 2026-12-10): 강화 0 · 들판 · 처음 열린 세 캐릭터로 '서툰 사람'·'보통 실력'·'가만히' 봇의 첫 판을 잰다.
 *   npm run novice -- [판 수] [novice|normal|idle]   (봇을 빼면 셋 다. 60판 × 3 = 몇 분)
 * 보는 것: 평균 생존 시간, 1분·1분 20초(중간 보스)·2분까지 살아남은 비율, 중간 보스를 잡은 비율, 첫 판 엽전, 10초 단위 사망 분포.
 */
import { presetUpgrades } from '../src/data/upgrades';
import { idlePolicy, normalPolicy, novicePolicy, simulate, type Policy } from '../src/game/policy';

const runs = Number(process.argv[2]) || 60;
const only = process.argv[3] ?? '';
const CHARS = ['rat', 'ox', 'tiger'] as const;
const bots: [string, string, (i: number) => Policy][] = [
  ['novice', '서툰 사람', (i) => novicePolicy(31 + i)],
  ['normal', '보통 실력', (i) => normalPolicy(31 + i)],
  ['idle', '가만히', () => idlePolicy],
];
const pct = (n: number) => `${Math.round((n / runs) * 100)}%`.padStart(4);
for (const [id, name, mk] of bots) {
  if (only && only !== id) continue;
  let time = 0;
  let s60 = 0;
  let s80 = 0;
  let s120 = 0;
  let boss = 0;
  let coins = 0;
  let level = 0;
  let clear = 0;
  const times: number[] = [];
  const hist: Record<number, number> = {};
  for (let i = 0; i < runs; i++) {
    const r = simulate({ seed: 1 + i * 7919, char: CHARS[i % CHARS.length], map: 'field', upgrades: presetUpgrades(0) }, mk(i));
    time += r.time;
    times.push(r.time);
    const b = Math.floor(r.time / 10) * 10;
    hist[b] = (hist[b] ?? 0) + 1;
    if (r.time >= 60) s60++;
    if (r.time >= 80) s80++;
    if (r.time >= 120) s120++;
    if (r.bossKills > 0) boss++;
    if (r.cleared) clear++;
    coins += r.coins;
    level += r.level;
  }
  times.sort((a, b) => a - b);
  console.log(
    `${name.padEnd(5, '　')} 평균 ${(time / runs).toFixed(0).padStart(3)}초 (중앙 ${times[runs >> 1]}초)  1분 ${pct(s60)} · 1:20 ${pct(s80)} · 2분 ${pct(s120)}  중간보스 처치 ${pct(boss)}  클리어 ${pct(clear)}  레벨 ${(level / runs).toFixed(1)}  엽전 ${(coins / runs).toFixed(0)}`,
  );
  console.log(`   사망 시각(10초 단위): ${Object.entries(hist).map(([k, v]) => `${k}s:${v}`).join(' ')}`);
}
