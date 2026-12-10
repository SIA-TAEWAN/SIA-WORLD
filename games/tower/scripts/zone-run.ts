/**
 * 구역별 난이도 표: npm run zones -- [씨앗 수] [첫 씨앗] [구역들(쉼표)] [novice|pro]
 * 구역마다 체크포인트(1구역은 새 캐릭터, 그 밖은 tests/start.ts)에서 그 구역 보스까지 봇으로 오르고,
 * 층마다 첫 도전 시간 · 받은 피해(최대 체력 대비) · 쓰러진 횟수 · 층 끝 레벨을 씨앗 평균으로 찍는다.
 * 기본은 초보 봇(BotOptions.novice — 피하지 않고 공격 연타). PROGRESS.md '난이도 (초보 봇)'.
 * 여섯째 값 old = 12-10 완화 전 값으로 (받는 피해 · 독 · 보스 체력 · 초반 층 · 층 보너스 배수를 빼고) 잰다 — before/after 표 (아니면 new).
 * 일곱째 값 boss = 구역 보스층만, 상점에서 아무것도 사지 않은 사람처럼 상자에서 나온 만큼만 회복약(소) 4 · (대) 4, 부활 부적 없이 (보스 앞 레벨은 초보 봇이 닿은 값).
 */
import growth from '../../../supabase/functions/_shared/tower/data/growth.ts';
import enemies from '../../../supabase/functions/_shared/tower/data/enemies.ts';
import floors from '../../../supabase/functions/_shared/tower/data/floors.ts';

if (process.argv[6] === 'old') {
  // 규칙 모듈을 읽기 전에 데이터에서 12-10 값을 뺀다 (data/index.ts 가 읽을 때 기본값 1)
  for (const k of ['hurtMul', 'bossHurtMul', 'statusMul', 'clearBonusAt']) delete (growth as Record<string, unknown>)[k];
  delete (enemies as Record<string, unknown>).bossHp;
  delete (floors as Record<string, unknown>).early;
}
// 여덟째 값: 보스층 피해 배수(구역마다, 쉼표)를 이 값으로 바꿔 본다 (밸런스 찾기)
if (process.argv[8]) (growth as Record<string, unknown>).bossHurtMul = process.argv[8].split(',').map(Number);
const { botTower } = await import('../tests/bot');
const { startData } = await import('../tests/start');
const { newData } = await import('../src/game/progress');

const runs = Number(process.argv[2] ?? 3);
const first = Number(process.argv[3] ?? 1000);
const zones = (process.argv[4] ?? '1,2,3,4,5,6,7,8,9,10').split(',').map(Number);
const novice = (process.argv[5] ?? 'novice') !== 'pro';
const bossOnly = process.argv[7] === 'boss';
/** 보스층에 들어설 때 레벨 (12-10 초보 봇 측정 — x9층을 깬 뒤) */
const BOSS_LV = [10, 20, 31, 41, 53, 62, 69, 77, 85, 94];

for (const z of zones) {
  const from = z * 10 - 9;
  const last = z * 10;
  const rows = new Map<number, { t: number[]; dmg: number[]; deaths: number[]; lv: number[] }>();
  for (let f = bossOnly ? last : from; f <= last; f++) rows.set(f, { t: [], dmg: [], deaths: [], lv: [] });
  let failed = 0;
  for (let i = 0; i < runs; i++) {
    const seed = first + i;
    let d = z === 1 ? newData(seed) : startData(seed, from);
    if (bossOnly) {
      d = startData(seed, from === 1 ? 11 : from);
      for (const k of Object.keys(d.items) as (keyof typeof d.items)[]) d.items[k] = 0;
      d.items.potionS = 4;
      d.items.potionL = 4;
      Object.assign(d, { level: BOSS_LV[z - 1], floor: last, best: last - 1, checkpoint: from });
    }
    const log = botTower(d, last, 12, { novice });
    if (log.data.best < last) failed++;
    for (let f = from; f <= last; f++) {
      const tries = log.floors.filter((r) => r.floor === f);
      if (!tries.length) continue;
      const row = rows.get(f)!;
      row.t.push(tries[0].time);
      row.dmg.push(tries[0].dmg / tries[0].maxHp);
      row.deaths.push(tries.filter((r) => r.result === 'dead').length);
      const clear = tries.find((r) => r.result === 'clear');
      if (clear) row.lv.push(clear.level);
    }
  }
  const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
  console.log(`\n${z}구역 (${novice ? '초보' : '봇'}, 씨앗 ${runs}${failed ? `, 끝까지 못 감 ${failed}` : ''})`);
  console.log('층  | 첫도전(초) | 받은 피해(최대체력×) | 쓰러짐 평균(최대) | 깬 뒤 Lv');
  let dsum = 0;
  let n = 0;
  for (const [f, r] of rows) {
    if (!r.t.length) continue;
    const d = avg(r.deaths);
    if (f % 10 !== 0) {
      dsum += d;
      n++;
    }
    console.log(`${String(f).padStart(3)} | ${avg(r.t).toFixed(0).padStart(6)} | ${avg(r.dmg).toFixed(2).padStart(6)} | ${d.toFixed(2)} (${Math.max(...r.deaths)}) | ${avg(r.lv).toFixed(1)}`);
  }
  console.log(`일반·정예·휴식층 쓰러짐 평균 ${(dsum / Math.max(1, n)).toFixed(2)}`);
}
