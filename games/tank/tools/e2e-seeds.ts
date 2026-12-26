/**
 * E2E(e2e/tests/tank-quick.spec.ts)가 두는 판의 씨앗을 새로 고른다: npm run e2e:seeds → 나온 값을 tests/e2eSeeds.ts 에 옮긴다 (길어야 1분).
 * 규칙(탱크 · 무기 · 지형 · 바람)이 바뀌면 같은 씨앗의 판도 달라진다 — tests/e2eSeeds.test.ts 가 알려 준다.
 */
import { Rng } from '../src/game/rng';
import { fits } from '../tests/e2ePlay';
import { E2E_GAME } from '../tests/e2eSeeds';

const NEED = 6;
const { tank, power, dir } = E2E_GAME;
const rng = new Rng(20261226);
/** 16진수 첫 숫자 (서로 달라야 한다 — e2eSeeds.ts) */
const top = (s: number) => Math.floor(s / 0x10000000);
const seeds: number[] = [];
const t0 = Date.now();
let tried = 0;
while (seeds.length < NEED && Date.now() - t0 < 60_000) {
  const seed = rng.int(1, 0x7ffffffe) * 2;
  if (seeds.some((x) => top(x) === top(seed))) continue;
  tried++;
  if (fits(seed, tank, power, dir)) seeds.push(seed);
}
console.log(`${tried}개를 봤다 (${Math.round((Date.now() - t0) / 1000)}초)`);
console.log(seeds.length >= 4 ? `seeds: ${JSON.stringify(seeds)}` : `모자란다 (힘이나 방향을 바꿔 본다): ${JSON.stringify(seeds)}`);
