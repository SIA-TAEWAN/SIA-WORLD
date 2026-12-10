/**
 * 서툰 사람 기준 측정 (npm run novice): 12지형 96맵을 '초보' 자동 조종(tests/bot.ts 의 novice — 구르기 없음,
 * 스킬은 대기마다, 체력 35% 아래면 물약)과 잘하는 자동 조종으로 한 판씩 돌려 본다.
 * 차림 = 그 지형의 고향 대원 · 잘 다루는 무기 · 맵 권장 레벨 · 그 레벨에 살 수 있는 일반 무기·방어구(+0) · 체력 물약(소) 8개.
 *   npm run novice               → 1~12지형, 씨앗 3개
 *   npm run novice -- 1 2 5      → 1~2지형, 씨앗 5개
 *   npm run novice -- par        → 보통 모드 별 시간 표(data/maps/easy-par.ts)를 다시 만든다:
 *                                   잘하는 자동 조종 시간(씨앗 3개 평균) × 사람 1.3 × 여유 PAR_SLACK, 10초 단위 (최종보스맵 포함)
 * 표: 깬 판 수 · 깬 판의 평균 시간 · 평균 물약 · 쓰러진 판의 평균 시각 · 잘하는 자동 조종의 시간 · 남은 체력 · 물약
 */
import { POTION_SIZES } from '../src/data/economy';
import { regionTier } from '../src/data/economy';
import { defaultLoadout } from '../src/data/growth';
import { heroOf } from '../src/data/heroes';
import { itemDef, itemStats, normalArmor } from '../src/data/items';
import { writeFileSync } from 'node:fs';
import { FINAL, MAPS, mapPar, type MapDef } from '../src/data/maps';
import { mapLevel, regionOf } from '../src/data/regions';
import { tierAtk, tierForLevel } from '../src/data/weapons';
import { createRun } from '../src/game/sim';
import { autoplay } from '../tests/bot';

const PAR_MODE = process.argv[2] === 'par';
const PAR_SLACK = 1.35;
const args = (PAR_MODE ? [] : process.argv.slice(2)).map(Number);
const from = args[0] || 1;
const to = args[1] || (args[0] ? args[0] : 12);
const seeds = args[2] || 3;
const POTIONS = 8;

function runOnce(m: MapDef, seed: number, novice: boolean) {
  const lv = mapLevel(m.region, m.no, 'normal');
  const tier = Math.min(regionTier(m.region, 'normal'), tierForLevel(lv));
  const hero = regionOf(m.region).home;
  const weapon = heroOf(hero).weapon;
  const armor = itemStats(itemDef(normalArmor(tier))!, 0);
  const stock = [[POTIONS, 0, 0].slice(0, POTION_SIZES), [4, 0, 0]];
  const s = createRun(m, 'normal', { ...defaultLoadout(hero, lv, weapon, tier), weaponAtk: tierAtk(tier), armorHp: armor.hp, armorDef: armor.def }, { seed, stock });
  const r = autoplay(s, 900, { novice });
  return { clear: r.phase === 'clear', t: s.t, potions: s.used[0].reduce((a, b) => a + b, 0), hp: r.hpLeft, dead: r.phase === 'dead' };
}

if (PAR_MODE) {
  const lines: string[] = [];
  for (const m of [...MAPS, FINAL]) {
    const t = [0, 1, 2].map((i) => runOnce(m, 101 + i * 13, false).t).reduce((a, b) => a + b, 0) / 3;
    lines.push(`  '${m.id}': ${Math.max(60, Math.round((t * 1.3 * PAR_SLACK) / 10) * 10)},`);
  }
  const file = new URL('../../../supabase/functions/_shared/twelve/data/maps/easy-par.ts', import.meta.url);
  writeFileSync(
    file,
    `/**\n * 보통 모드의 별 기준 시간 (초). \`npm run novice -- par\` 가 만든 파일이다 (손으로 고치지 않는다):\n * 잘하는 자동 조종 시간(씨앗 3개 평균) × 사람 1.3 × 여유 ${PAR_SLACK}, 10초 단위. 2026-12-10 보통 모드 완화로 맵이 짧아져서\n * 맵 파일의 par(예전 길이 — 어려움 모드가 × HARD.par 로 쓴다) 대신 maps.ts 의 mapPar 가 이 표를 쓴다.\n */\nexport const EASY_PAR: Readonly<Record<string, number>> = {\n${lines.join('\n')}\n};\n`,
  );
  console.log(`${lines.length}개 맵의 별 시간을 적었어요`);
  process.exit(0);
}

const f = (v: number) => (Number.isFinite(v) ? `${Math.floor(v / 60)}:${String(Math.round(v % 60)).padStart(2, '0')}` : '-');
console.log(`| 맵 | Lv | 별 | 초보 깬 판 | 초보 시간 | 초보 물약 | 쓰러진 시각 | 자동 시간 | 자동 물약 | 자동 남은 체력 |`);
console.log('|---|---|---|---|---|---|---|---|---|---|');
const sum = { maps: 0, all: 0, cleared: 0, boss: 0, bossCleared: 0 };
for (const m of MAPS.filter((x) => x.region >= from && x.region <= to)) {
  const nov = Array.from({ length: seeds }, (_, i) => runOnce(m, 101 + i * 13, true));
  const pro = Array.from({ length: seeds }, (_, i) => runOnce(m, 101 + i * 13, false));
  const ok = nov.filter((r) => r.clear);
  const died = nov.filter((r) => r.dead);
  const avg = (l: { [k: string]: number | boolean }[], k: string) => (l.length ? l.reduce((a, r) => a + (r[k] as number), 0) / l.length : NaN);
  sum.maps++;
  sum.all += seeds;
  sum.cleared += ok.length;
  if (m.boss) (sum.boss += seeds), (sum.bossCleared += ok.length);
  console.log(
    `| ${m.id} | ${mapLevel(m.region, m.no, 'normal')} | ${f(mapPar(m, 'normal'))} | ${ok.length}/${seeds} | ${f(avg(ok, 't'))} | ${avg(nov, 'potions').toFixed(1)} | ${died.length ? f(avg(died, 't')) : '-'} | ${f(avg(pro, 't'))} ${pro.filter((r) => r.clear).length}/${seeds} | ${avg(pro, 'potions').toFixed(1)} | ${Math.round(avg(pro, 'hp') * 100)}% |`,
  );
}
console.log(`\n초보 클리어: 전체 ${sum.cleared}/${sum.all} · 보스 맵 ${sum.bossCleared}/${sum.boss}`);
