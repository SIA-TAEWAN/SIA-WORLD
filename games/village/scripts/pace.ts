/**
 * 성장 속도 시뮬레이션 (PRD 6장: 첫날 레벨 5, 일주일에 12 안팎, 두 달에 30).
 *   npm run pace              → 60일
 *   npm run pace -- 14        → 14일
 *   npm run pace -- 60 3 2    → 60일, 하루 3번, 한 번에 2분
 * 가정: 하루 4번(9시 · 13시 · 18시 · 22시) 들러 4분씩 한다. 해피코인은 쓰지 않는다 (없어도 레벨 30 까지 가야 한다).
 *   들를 때마다: 다 거두고 → 목표 보상을 받고 → 목표가 시키는 일 → 새로 지을 수 있는 건물 → 업그레이드(마을 회관 먼저, 그다음 싼 것)
 *   → 주민을 일터에 배치 → 들어줄 수 있는 부탁은 들어주고 오늘의 할 일 보상을 받는다
 *   → 남는 쌀로 떡, 떡으로 특산품 → 창고가 차면 장터에 판다 → 엽전이 남으면 장식물.
 * 규칙은 게임과 같은 함수(src/game/rules.ts)를 그대로 쓴다.
 * 주민 비교: PACE_CAT=1 이면 땅 3단계를 열 수 있는 마을 레벨(LAND_NEED[2])이 되는 순간 땅을 3단계로 넓히고 고양이를 산 것으로 한다 (해피코인은 따로 셈하지 않는다).
 *   PACE_CAT=land 는 땅만 넓힌다 (고양이가 없는 같은 조건).
 *   PACE_LAND=1 이면 땅 넓히기 조건(LAND_NEED)이 되는 순간마다 땅을 넓힌다 (해피코인은 따로 셈하지 않는다 — 다른 게임에서 코인을 모으는 사람).
 *     없으면 처음 땅 8×8 그대로라, 일반 건물은 PLAN8 의 개수까지만 짓는다 (땅이 모자라서).
 *   PACE_SKIP=ox 처럼 주면 그 주민은 이사 오되 힘을 내지 않는다 (그 주민이 얼마나 도움이 되는지 견주어 볼 때).
 */
import { CAPPED, CONST, HALL_NEED, LAND_NEED, LEVEL_EXP, SPECIALTIES, UPGRADE_EXP, MARKET_LIMIT } from '../src/data/balance';
import { BUILDING, BUILDINGS, SPECIALTY_SHOPS, isProp, recipesOf, upgradable, type BuildingType } from '../src/data/buildings';
import { GOALS } from '../src/data/goals';
import { CAT_LAND_STAGE, RESIDENT, isResidentId } from '../src/data/residents';
import {
  RuleError, assign, batchMax, charcoalFor, build, busyCount, canHarvest, nextCost, upCost, canPay, claimGoal, countCap, countOf, craft, dailyClaim, fishCast, fishEnergy, fishReel, goalStatus, harvest, hallLevel, lakeCount, market, maxCount, newVillage, placeError, requestDone, requestSkip, sell,
  sellCoins, sellLeft, standing, workplace,
  landRect, settle, slots, storageCap, store, upgrade, type VillageState,
} from '../src/game/rules';

// 수치를 바꿔 보는 실험용 (파일을 고치기 전에): PACE_EXP='40,70,…' 레벨 표 · PACE_DIV=20 수확 경험치 나누는 값 · PACE_UP='15,30,…' 업그레이드 경험치
if (process.env.PACE_EXP) LEVEL_EXP.splice(0, LEVEL_EXP.length, ...process.env.PACE_EXP.split(',').map(Number));
if (process.env.PACE_UP) UPGRADE_EXP.splice(0, UPGRADE_EXP.length, ...process.env.PACE_UP.split(',').map(Number));
if (process.env.PACE_COIN) (CONST as { up_coin_pct: number }).up_coin_pct = Number(process.env.PACE_COIN);
if (process.env.PACE_MKT) MARKET_LIMIT.splice(0, MARKET_LIMIT.length, ...process.env.PACE_MKT.split(',').map(Number));
if (process.env.PACE_DIV) (CONST as { harvest_exp_div: number }).harvest_exp_div = Number(process.env.PACE_DIV);
// PACE_EXTRA=50: 예전 최대 개수를 넘는 생산 건물의 수확 경험치 %
if (process.env.PACE_EXTRA) (CONST as { extra_exp_pct: number }).extra_exp_pct = Number(process.env.PACE_EXTRA);
// PACE_GROW=150: 늘어난 만큼 비싸게의 % · PACE_FRUIT=80: 과수원 · 수박밭 생산량을 그 % 로
if (process.env.PACE_GROW) (CONST as { grow_pct: number }).grow_pct = Number(process.env.PACE_GROW);
if (process.env.PACE_FRUIT) for (const t of ['orchard', 'melon'] as const) BUILDING[t].rate = Math.floor((BUILDING[t].rate * Number(process.env.PACE_FRUIT)) / 100);
const PACE_CAT = process.env.PACE_CAT === '1' || process.env.PACE_CAT === 'land';
const PACE_LAND = process.env.PACE_LAND === '1';
/** 8×8 땅에서 지을 일반 건물의 개수 (예전 최대 개수 — 건물 제한을 풀기 전과 같은 땅 쓰임. 과일 건물은 남는 칸에 조금) */
const PLAN8: Partial<Record<BuildingType, number>> = { paddy: 8, lumber: 8, quarry: 7, mill: 4, jar: 3, orchard: 2, melon: 1, kiln: 0, drying: 0, brewery: 0, potter: 0, hangwa: 0, watchtower: 0 } as Partial<Record<string, number>>;
const planOf = (type: BuildingType) => (PACE_LAND ? BUILDING[type].unlock.length : Math.min(BUILDING[type].unlock.length, PLAN8[type] ?? 99));
// PACE_SKIP: 그 주민은 이사 오지만 힘을 내지 않는다 (일터를 이 흉내에서 짓지 않는 사당으로 바꾼다. 개의 15시간은 이사 오기만 해도 되므로 견줄 수 없다)
for (const id of (process.env.PACE_SKIP ?? '').split(',')) if (isResidentId(id)) Object.assign(RESIDENT[id], { work: 'shrine' });
const DAYS = Number(process.argv[2]) || 60;
const VISITS = Number(process.argv[3]) || 4;
const MINUTES = Number(process.argv[4]) || 4;
const HOUR = 3600_000;
const HOURS = { 1: [20], 2: [9, 21], 3: [9, 15, 22], 4: [9, 13, 18, 22], 5: [8, 12, 15, 19, 23], 6: [8, 11, 14, 17, 20, 23] }[VISITS] ?? [9, 13, 18, 22];

let seq = 0;
const s: VillageState = newVillage(9 * HOUR);
const reached: Record<number, number> = { 1: 0 };
const exp = { build: 0, harvest: 0, goal: 0, other: 0 };
const total = () => LEVEL_EXP.slice(0, s.profile.level - 1).reduce((a, b) => a + b, 0) + s.profile.exp;
/** 경험치가 어디서 왔나: 앞뒤 차이로 센다 */
function tally<T>(kind: keyof typeof exp, fn: () => T): T {
  const b0 = total();
  const out = fn();
  exp[kind] += total() - b0;
  return out;
}
/** 엽전이 어디서 들어와 어디로 나갔나: 앞뒤 차이로 센다 */
const coins = { goal: 0, request: 0, daily: 0, sell: 0, upgrade: 0, build: 0 };
function coinOf<T>(kind: keyof typeof coins, fn: () => T): T {
  const c0 = s.profile.resources.coin;
  const out = fn();
  coins[kind] += s.profile.resources.coin - c0;
  return out;
}
const tryDo = (fn: () => void): boolean => {
  try {
    fn();
    return true;
  } catch (e) {
    if (e instanceof RuleError) return false;
    throw e;
  }
};
/** 빈 칸 수 · 앞으로 지을 일반 건물에 남겨 둘 칸 수 (처음 땅 8×8 기준) */
const cellsOf = (kind?: string) => s.buildings.filter((b) => b.state !== 'stored' && (!kind || BUILDING[b.type].kind === kind)).reduce((n, b) => n + BUILDING[b.type].w * BUILDING[b.type].h, 0);
const landCells = () => landRect(s.profile.landStage).size ** 2;
const freeCells = () => landCells() - cellsOf();
const MAIN_CELLS = BUILDINGS.filter((d) => d.kind === 'main').reduce((n, d) => n + d.w * d.h * planOf(d.id), 0);
const reserve = () => MAIN_CELLS - cellsOf('main');
const spot = (type: BuildingType) => {
  for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) if (!placeError(s, type, x, y)) return { x, y };
  return null;
};

let now = 0;
let catAt = -1;
function tryBuild(type: BuildingType): boolean {
  const d = BUILDING[type];
  if (d.sia > 0 || countOf(s, type) >= countCap(s, type) || (d.kind === 'main' && countOf(s, type) >= planOf(type)) || !canPay(s.profile, nextCost(s, type)) || (d.buildSec > 0 && busyCount(s) >= slots(s))) return false;
  const at = spot(type);
  return !!at && coinOf('build', () => tryDo(() => void build(s, type, at.x, at.y, now, `b${++seq}`)));
}
function tryUpgrade(id: string): boolean {
  const b = s.buildings.find((v) => v.id === id)!;
  if (b.state !== 'done' || !upgradable(b.type) || b.level >= CONST.building_max_level || busyCount(s) >= slots(s)) return false;
  // 숯이 있으면 엽전 대신 (가마터 · 한과방 · 양조장 레벨 6부터)
  const coal = charcoalFor(s, b);
  const c = upCost(s, b);
  if (!canPay(s.profile, { ...c, coin: c.coin - coal * CONST.charcoal_coin })) return false;
  return coinOf('upgrade', () => tryDo(() => upgrade(s, id, now, true)));
}

/** 한 번 손을 댄다 (5초마다 부른다) → 무언가 했으면 true */
function act(): boolean {
  // 고양이를 사려면 땅이 3단계여야 하므로 그때 땅도 넓힌다 (PACE_CAT=land 는 땅만: 고양이의 몫만 견주어 볼 때)
  if (PACE_CAT && catAt < 0 && s.profile.level >= LAND_NEED[CAT_LAND_STAGE - 1]) {
    s.profile.landStage = Math.max(s.profile.landStage, CAT_LAND_STAGE);
    s.catOwned = process.env.PACE_CAT !== 'land';
    catAt = now;
  }
  while (PACE_LAND && s.profile.landStage < LAND_NEED.length && s.profile.level >= LAND_NEED[s.profile.landStage]) s.profile.landStage++;
  tally('build', () => settle(s, now));
  const g = goalStatus(s);
  if (g?.done) {
    coinOf('goal', () => tally('goal', () => claimGoal(s, now)));
    return true;
  }
  // 목표가 시키는 일 먼저
  if (g?.def.kind === 'build' && tryBuild(g.def.type as BuildingType)) return true;
  if (g?.def.kind === 'upgrade') {
    const t = s.buildings.filter((b) => b.type === g.def.type && b.state === 'done').sort((a, b) => b.level - a.level)[0];
    if (t && tryUpgrade(t.id)) return true;
  }
  if (g?.def.kind === 'deco') {
    // 자리가 없으면 놓여 있는 장식물을 보관함에 넣고 산다 (보관함에 든 것도 센다)
    if (freeCells() - reserve() < 1) {
      const placed = s.buildings.find((b) => BUILDING[b.type].kind === 'deco' && b.state === 'done');
      if (placed) tryDo(() => store(s, placed.id, now));
    }
    for (const d of BUILDINGS) if (d.kind === 'deco' && d.w === 1 && d.coin > 0 && !isProp(d.id) && tryBuild(d.id)) return true;
  }
  for (const type of ['paddy', 'lumber', 'quarry', 'storage', 'house', 'market', 'mill', 'jar', 'orchard', 'melon', ...SPECIALTY_SHOPS] as BuildingType[]) if (tryBuild(type)) return true;
  const hall = s.buildings.find((b) => b.type === 'hall')!;
  const hallOpen = hall.level < CONST.building_max_level && s.profile.level >= HALL_NEED[hall.level - 1];
  if (hallOpen && tryUpgrade(hall.id)) return true;
  // 마을 회관을 올릴 수 있는데 자원만 모자라면 다른 데 쓰지 않고 모은다
  if (hallOpen && hall.state === 'done') return false;
  const price = (b: (typeof s.buildings)[number]) => {
    const c = upCost(s, b);
    return c.rice + c.wood + c.stone;
  };
  const ups = s.buildings.filter((b) => b.type !== 'hall' && upgradable(b.type) && b.state === 'done' && b.level < hallLevel(s)).sort((a, b) => price(a) - price(b));
  for (const b of ups) if (tryUpgrade(b.id)) return true;
  return false;
}

/** 들를 때 한 번: 가공을 돌리고, 넘치는 것은 팔고, 엽전이 남으면 꾸민다 */
function chores() {
  const cap = storageCap(s);
  const r = s.profile.resources;
  // 주민: 쉬고 있으면 제 일터 가운데 레벨이 가장 높은 건물에 배치
  for (const v of s.residents) {
    const work = RESIDENT[v.id].work;
    if (!work || workplace(s, v.id)) continue;
    const b = s.buildings.filter((x) => x.type === work && standing(x)).sort((a, c) => c.level - a.level)[0];
    if (b) tryDo(() => assign(s, v.id, b.id, now));
  }
  // 호수 (163): 남는 칸이 넉넉하면 짓고, 들를 때마다 기력을 다 써서 낚는다 (열에 여덟은 성공). 호수가 없으면 물고기 부탁은 넘긴다
  if (lakeCount(s) === 0 && freeCells() - reserve() >= 4 && r.coin >= BUILDING.lake.coin * 2) tally('build', () => tryBuild('lake'));
  const lake = s.buildings.find((b) => b.type === 'lake' && standing(b));
  if (lake) {
    for (let e = fishEnergy(s, now).n; e > 0; e--) {
      const dt = ++seq % 5 === 0 ? 100 : 2100;
      if (!tryDo(() => void fishCast(s, lake.id, now, (seq * 37) % 100, 2000))) break;
      // 오가는 시간 없이: 던진 시각을 지금 − dt 로 (기기 안의 테스트 모드와 같다)
      s.profile.fishCast!.at = now - dt;
      tryDo(() => void fishReel(s, dt, now, () => `b${++seq}`));
    }
  } else for (const q of s.requests) if (q.state === 'open' && q.res === 'fish') tryDo(() => requestSkip(s, q.slot, now));
  // 만들 공방이 없는 특산품 부탁은 넘긴다 (163: 좋아하는 특산품 부탁)
  const makes = (res: string) => s.buildings.some((b) => standing(b) && recipesOf(b.type).some((rc) => rc.out === res));
  for (const q of s.requests) if (q.state === 'open' && q.res && (SPECIALTIES as readonly string[]).includes(q.res) && r[q.res] < q.n && !makes(q.res)) tryDo(() => requestSkip(s, q.slot, now));
  // 부탁: 가진 것으로 들어줄 수 있으면 들어준다. 오늘의 할 일: 받을 수 있는 보상을 받는다
  for (const q of s.requests.map((v) => ({ ...v }))) {
    if (q.state === 'open' && q.res && r[q.res] >= q.n) coinOf('request', () => tally('other', () => tryDo(() => void requestDone(s, q.slot, now, `g${++seq}`))));
  }
  for (const t of s.daily.map((v) => ({ ...v }))) if (!t.claimed && t.progress >= t.n) coinOf('daily', () => tally('other', () => tryDo(() => dailyClaim(s, t.slot, now))));
  coinOf('daily', () => tally('other', () => tryDo(() => dailyClaim(s, 3, now))));
  // 떡이 있으면 특산품 (장독대: 된장 · 과일청 가운데 더 많이 만들 수 있는 것), 쌀이 넉넉하면 떡
  for (const b of s.buildings.filter((v) => v.type === 'jar' && v.state === 'done')) {
    const can = recipesOf('jar').map((rc) => ({ id: rc.id, n: Math.min(batchMax(b.type, b.level, rc.id), Math.floor(r[rc.in1] / rc.n1), rc.in2 ? Math.floor(r[rc.in2] / rc.n2) : 99) }));
    const best = can.sort((a, c) => c.n - a.n)[0];
    if (best.n >= 1) tryDo(() => craft(s, b.id, best.n, now, best.id));
  }
  // 특산품 공방 (163): 재료가 창고의 40% 를 넘는 만큼만 (덕장은 물고기를 다)
  for (const b of s.buildings.filter((v) => SPECIALTY_SHOPS.includes(v.type) && v.state === 'done')) {
    const rc = recipesOf(b.type)[0];
    const keep = (k: string) => (k === 'fish' || k === 'cake' || k === 'fruit' ? 0 : cap * 0.4);
    const n = Math.min(batchMax(b.type, b.level), Math.floor((r[rc.in1] - keep(rc.in1)) / rc.n1), rc.in2 ? Math.floor((r[rc.in2] - keep(rc.in2)) / rc.n2) : 99);
    if (n >= 1) tryDo(() => craft(s, b.id, n, now));
  }
  for (const b of s.buildings.filter((v) => v.type === 'mill' && v.state === 'done')) {
    const n = Math.min(batchMax(b.type, b.level), Math.floor((r.rice - cap * 0.4) / 3));
    if (n >= 1) tryDo(() => craft(s, b.id, n, now));
  }
  // 창고의 90% 를 넘은 자원은 30% 를 판다. 특산품은 다 판다
  if (market(s)) {
    for (const k of CAPPED) {
      if (r[k] < cap * 0.9) continue;
      let n = Math.floor(r[k] * 0.3);
      while (n > 0 && sellCoins(s, k, n, now) > sellLeft(s, now, k)) n = Math.floor(n * 0.8);
      if (n > 0 && sellCoins(s, k, n, now) >= 1) coinOf('sell', () => tryDo(() => void sell(s, k, n, now)));
    }
    // 숯은 업그레이드에 쓰려고 남긴다 (가마터 · 한과방 · 양조장이 있을 때)
    const keepCoal = s.buildings.some((b) => b.type === 'potter' || b.type === 'hangwa' || b.type === 'brewery');
    for (const k of SPECIALTIES) {
      if (k === 'charcoal' && keepCoal) continue;
      let n = r[k];
      while (n > 0 && sellCoins(s, k, n, now) > sellLeft(s, now, k)) n--;
      if (n > 0) coinOf('sell', () => tryDo(() => void sell(s, k, n, now)));
    }
  }
  // 엽전이 값의 두 배를 넘으면 장식물을 하나 놓는다 (비싼 것부터)
  const decos = BUILDINGS.filter((d) => d.kind === 'deco' && d.w === 1 && d.coin > 0 && !isProp(d.id)).sort((a, b) => b.coin - a.coin);
  for (const d of decos) {
    if (r.coin < d.coin * 2 || countOf(s, d.id) >= maxCount(d.id, s.profile.level)) continue;
    // 자리가 없으면 놓여 있는 가장 싼 장식물을 보관함에 넣고 더 좋은 것을 놓는다
    if (freeCells() - reserve() < 1) {
      const cheap = s.buildings.filter((b) => BUILDING[b.type].kind === 'deco' && b.state === 'done' && BUILDING[b.type].coin > 0).sort((a, b) => BUILDING[a.type].coin - BUILDING[b.type].coin)[0];
      if (!cheap || BUILDING[cheap.type].coin >= d.coin) continue;
      tryDo(() => store(s, cheap.id, now));
    }
    if (tally('build', () => tryBuild(d.id))) break;
  }
}

function harvestAll() {
  tally('build', () => settle(s, now));
  const ids = s.buildings.filter((b) => canHarvest(s, b, now)).map((b) => b.id);
  for (let i = 0; i < ids.length; i += CONST.harvest_max) tally('harvest', () => harvest(s, ids.slice(i, i + CONST.harvest_max), now));
}

const rows: string[] = [];
let top = 1;
for (let day = 0; day < DAYS; day++) {
  for (const h of HOURS) {
    const start = (day * 24 + h) * HOUR;
    for (now = start; now <= start + MINUTES * 60_000; now += 5000) {
      const first = now === start;
      const last = now + 5000 > start + MINUTES * 60_000;
      if (first || last) harvestAll();
      for (let i = 0; i < 6 && act(); i++);
      if (first || last) chores();
      for (let l = top + 1; l <= s.profile.level; l++) reached[l] = now;
      top = s.profile.level;
    }
  }
  if ([1, 2, 3, 4, 5, 6, 7, 10, 14, 21, 30, 45, 60].includes(day + 1) || day + 1 === DAYS) {
    const r = s.profile.resources;
    const kinds = BUILDINGS.filter((d) => d.kind === 'main')
      .map((d) => `${d.name} ${s.buildings.filter((b) => b.type === d.id).map((b) => b.level).join('·') || '-'}`)
      .join(' / ');
    const decos = s.buildings.filter((b) => BUILDING[b.type].kind === 'deco').length;
    rows.push(
      `${String(day + 1).padStart(3)}일째 끝  레벨 ${String(s.profile.level).padStart(2)}  누적 경험치 ${String(total()).padStart(6)}  주민 ${String(s.residents.length).padStart(2)}  (목표 ${String(s.profile.goal).padStart(3)}/${GOALS.length}, 쌀 ${r.rice} 나무 ${r.wood} 돌 ${r.stone} 떡 ${r.cake} 과일 ${r.fruit} 엽전 ${r.coin} / 창고 ${storageCap(s)}, 장식물 ${decos})  ${kinds}`,
    );
  }
}

console.log(`\n시아마을 성장 속도 — 하루 ${HOURS.length}번(${HOURS.join('·')}시) × ${MINUTES}분, ${DAYS}일, 해피코인 0\n`);
console.log(rows.join('\n'));
console.log('\n레벨별 도달 시각 (시작 = 첫날 9시)');
const line: string[] = [];
for (let l = 2; l <= s.profile.level; l++) {
  const t = reached[l] - 9 * HOUR;
  line.push(`Lv${l} ${t < 24 * HOUR ? `${(t / HOUR).toFixed(1)}시간` : `${(t / (24 * HOUR)).toFixed(1)}일`}`);
}
console.log(line.join('  '));
const sum = exp.build + exp.harvest + exp.goal + exp.other || 1;
const pct = (n: number) => `${Math.round((n / sum) * 100)}%`;
console.log(`\n경험치 출처: 건설·업그레이드 ${pct(exp.build)} · 수확·가공 ${pct(exp.harvest)} · 마을 목표 ${pct(exp.goal)}${exp.other ? ` · 부탁·오늘의 할 일 ${pct(exp.other)}` : ''}  (합 ${sum})`);
const cells = s.buildings.filter((b) => b.state !== 'stored').reduce((n, b) => n + BUILDING[b.type].w * BUILDING[b.type].h, 0);
const decoStored = s.buildings.filter((b) => b.state === 'stored').length;
console.log(`쓴 칸 ${cells}/${landCells()} (땅 ${landRect(s.profile.landStage).size}×${landRect(s.profile.landStage).size}): 일반 건물 ${cellsOf('main')}칸 (다 지으면 ${MAIN_CELLS}칸) · 장식물 ${cellsOf('deco')}칸 · 길 ${cellsOf('road')}칸 · 보관함 ${decoStored}개`);
const got = coins.goal + coins.request + coins.daily + coins.sell;
console.log(`엽전 수지 (${DAYS}일): 번 것 ${got} = 목표 ${coins.goal} + 부탁 ${coins.request} + 오늘의 할 일 ${coins.daily} + 장터 ${coins.sell}  ·  쓴 것 ${-(coins.upgrade + coins.build)} = 업그레이드 ${-coins.upgrade} + 건설·장식물 ${-coins.build}  ·  남은 것 ${s.profile.resources.coin}`);
if (PACE_CAT) console.log(`${s.catOwned ? '고양이' : '땅 3단계(고양이 없음)'}: ${catAt < 0 ? '못 함' : `${((catAt - 9 * HOUR) / (24 * HOUR)).toFixed(1)}일째부터`}`);
console.log('목표 속도 (PRD): 첫날 레벨 5 · 일주일에 12 안팎 · 두 달에 30\n');
