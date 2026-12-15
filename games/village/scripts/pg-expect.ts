/**
 * PGlite 대조용 기대값 (138 · 148): 씨앗이 정해진 무작위 동작 수백 단계를 규칙(action.ts 의 runAction — Edge Function village-action 과 같은 함수)만으로 돌려
 * 단계마다 결과를 JSON 으로 낸다. scripts/pg-action-check.ts 가 같은 단계를 실제 Postgres(PGlite)에서
 * village_load → runAction → village_commit (칭찬은 village_praise_commit) 으로 돌려 이 값과 비교한다.
 *
 *   npx vite-node scripts/pg-expect.ts > <pg 폴더>/village-expect.json
 *   npx vite-node scripts/pg-action-check.ts -- <pg 폴더>
 *
 * 사람: a 일반 사용자(주된 단계) · m 관리자 · r 서리를 주고받는 이웃 (163) · b 칭찬을 받는 이웃 (규칙 상태는 a · m · r 만 센다).
 * 서리(seori)는 두 마을을 바꾼다: 단계에 roll(서버가 뽑는 값 대신 정한 값)과 상대 마을의 기대 상태(out.other)를 적는다.
 * 규칙 동작 말고 서버에서 직접 바꾸는 준비 단계: setres(자원) · setsia(해피코인) · setlevel(마을 레벨) · setstats(다른 게임 기록) ·
 *   buycat(buy_character) · praised(b → a: b 의 칭찬 동작, a 는 받은 칭찬 수 + 1 → 번영도)
 * 칭찬(a → b)은 규칙 동작 praise 다. 사용자 id 는 ME · B (확인 쪽이 실제 id 로 바꾼다)
 */
import { RES_IDS, kstDay, type Resources } from '../src/data/balance';
import { BUILDING, BUILDING_IDS, recipeOf, recipesOf, type BuildingType } from '../src/data/buildings';
import { FUN, STORIES, autoPosts, festMonth, prevMonth, siegeNext } from '../src/game/fun';
import { noStats, type GameStats } from '../src/data/monuments';
import { CAT_LAND_STAGE, CAT_PRICE, RESIDENT } from '../src/data/residents';
import { makeShowcase } from '../src/data/showcase';
import {
  RuleError, batchMax, canHaveMore, cleanState, landRect, newVillage, placeError, praiseTake, refresh, seoriLook, standing, stored,
  type VillageState,
} from '../src/game/rules';
import { isEntry, runAction } from '../../../supabase/functions/_shared/village/action.ts';

import { B, HALL, ME, NEIGHBORS, NICK, NO_ID } from './pg-ids';

export { HALL, NO_ID };

type Who = 'a' | 'm' | 'r';
export interface Step {
  who: Who | 'b';
  op: string;
  t: number;
  args: unknown[];
  /** 이 단계에서 규칙이 만든 새 건물 id (확인 쪽 newId 가 같은 차례로 돌려준다) */
  ids?: string[];
  out?: Record<string, unknown>;
  spend?: { n: number; ref: string } | null;
  /** 인자 모양이 틀린 단계 (예전 RPC 에서는 형 변환 오류였던 것 — 지금은 표시만) */
  newOnly?: boolean;
  /** 서리 · 낚시: 서버가 뽑는 0 ~ 99 대신 쓸 값 */
  roll?: number;
  /** 낚시(fish_cast): 서버가 뽑는 입질까지 ms 대신 쓸 값 */
  bite?: number;
  /** 마을 일(손님 · 탐험 · 습격): 서버가 뽑는 씨앗 대신 쓸 값 */
  seed?: number;
}

const H = 3600_000;
let t = Date.UTC(2026, 11, 1, 0, 30);
let seed = 20261201;
const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2147483648), Math.floor((seed / 2147483648) * n));
const pick = <T>(xs: readonly T[]): T => xs[rnd(xs.length)];
let idSeq = 0x1000;
const steps: Step[] = [];
const st: Record<Who, VillageState> = { a: newVillage(t, HALL.a), m: newVillage(t, HALL.m), r: newVillage(t, HALL.r) };
st.m.admin = true;
for (const w of ['a', 'm', 'r'] as const) st[w].nickname = NICK[w];
/** 사용자 id 자리 → 사람 */
const whoOf = (id: unknown): Who | null => (['a', 'm', 'r'] as const).find((w) => ME[w] === id) ?? null;
let stats: GameStats = noStats();

/** 서버가 읽어 주는 모양 (_village_json → cleanState): 칭찬한 마을은 오늘 것만, 칭찬한 날은 그 답의 날 */
function view(s: VillageState, now: number): VillageState {
  const j = JSON.parse(JSON.stringify({ ...s, now }));
  if (s.profile.praisedDay !== kstDay(now)) j.profile.praised = [];
  delete j.profile.praisedDay;
  return cleanState(j);
}

const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v));

/** 달마다 낸 떡 (village_fest_gifts 와 같게: 관리자 m 은 적지 않는다) */
const gifts: Record<number, Partial<Record<Who, number>>> = {};
function festInfo() {
  const m = festMonth(t);
  const list = (Object.entries(gifts[m] ?? {}) as [Who, number][]).map(([w, n]) => ({ nick: NICK[w] as string, n })).sort((x, y) => y.n - x.n);
  const sum = (k: number) => Object.values(gifts[k] ?? {}).reduce((x, y) => x + y, 0);
  return { now: sum(m), old: sum(prevMonth(m)), people: list.length, top: list };
}

function act(who: Who, op: string, args: unknown[], newOnly = false, roll?: number, bite?: number, seed?: number) {
  const fest = op === 'fest_give' || op === 'fest_claim' ? festInfo() : undefined;
  const ids: string[] = [];
  // 서리: 상대 마을 (규칙 상태가 있는 사람만. 내 마을 · 없는 마을이면 null)
  const two = op === 'seori' || op === 'seori_look';
  const target = two ? whoOf(args[0]) : null;
  const ctx = {
    newId: () => {
      const id = `00000000-0000-4000-8000-${(++idSeq).toString(16).padStart(12, '0')}`;
      ids.push(id);
      return id;
    },
    // 다른 게임의 기록은 a 에게만 (m 은 기록 없음)
    // village-action 과 같이: 기록은 들어올 때(state [true]) · [기념물] 화면에서만 읽는다
    stats: (op === 'state' && args[0] === true) || op === 'monuments' ? (who === 'a' ? stats : noStats()) : undefined,
    me: ME[who],
    other: target && target !== who ? view(st[target], t) : null,
    roll,
    bite,
    seed,
    fest,
  };
  try {
    const r = runAction(view(st[who], t), op, args, t, ctx);
    // 서리 보기는 읽기만 (서버는 저장하지 않고 look 만 돌려준다)
    if (op === 'seori_look') {
      steps.push({ who, op, t, args, ids, out: copy(r.out) });
      return;
    }
    // village_commit: 관리자 계정은 들어올 때 엽전 · 해피코인 1만
    if (isEntry(op, args) && r.state.admin) {
      r.state.profile.resources.coin = 10000;
      r.state.sia = 10000;
    }
    st[who] = r.state;
    if (r.other && target) st[target] = r.other;
    if (op === 'fest_give' && who !== 'm') {
      const g = (gifts[festMonth(t)] ??= {});
      g[who] = (g[who] ?? 0) + Number(r.out.gave);
    }
    // 사본으로 적는다 (뒤의 준비 단계가 st 를 고친다)
    steps.push({ who, op, t, args, ids, ...(seed !== undefined ? { seed } : {}), out: copy({ ...r.out, ...(fest ? { fest: festInfo() } : {}), state: r.state, ...(r.other ? { other: r.other } : {}) }), spend: r.spend, ...(newOnly ? { newOnly } : {}), ...(roll !== undefined ? { roll } : {}), ...(bite !== undefined ? { bite } : {}) });
  } catch (e) {
    if (!(e instanceof RuleError)) throw e;
    steps.push({ who, op, t, args, ids, ...(seed !== undefined ? { seed } : {}), out: { error: e.message }, ...(newOnly ? { newOnly } : {}), ...(roll !== undefined ? { roll } : {}), ...(bite !== undefined ? { bite } : {}) });
  }
}
/** 서버에서 직접 바꾸는 준비 단계 (규칙 상태에도 똑같이) */
function setup(who: Who | 'b', op: string, args: unknown[], apply?: (s: VillageState) => void) {
  if (apply && who !== 'b') apply(st[who as Who]);
  steps.push({ who, op, t, args });
}
const setres = (who: Who, r: Partial<Resources>) => setup(who, 'setres', [r], (s) => Object.assign(s.profile.resources, r));
const setsia = (who: Who, n: number) => setup(who, 'setsia', [n], (s) => void (s.sia = n));
const setlevel = (who: Who, lv: number) => setup(who, 'setlevel', [lv], (s) => Object.assign(s.profile, { level: lv, exp: 0 }));

/** 지금 땅에서 그 건물이 들어갈 빈 자리 (무작위 차례로 훑는다) */
function freeSpot(s: VillageState, type: BuildingType, ignore?: string): [number, number] | null {
  const { x0, size } = landRect(s.profile.landStage);
  const cells: [number, number][] = [];
  for (let y = x0; y < x0 + size; y++) for (let x = x0; x < x0 + size; x++) cells.push([x, y]);
  for (let i = cells.length - 1; i > 0; i--) {
    const j = rnd(i + 1);
    [cells[i], cells[j]] = [cells[j], cells[i]];
  }
  return cells.find(([x, y]) => placeError(s, type, x, y, ignore) === null) ?? null;
}
const BUILDABLE = BUILDING_IDS.filter((b) => !b.startsWith('gift_') && !b.startsWith('mon_') && b !== 'hall');
const NAMES = ['시아 마을', '하늘', 'Bad!!', '가나다라마바사아자차카타파', ' 앞띄움', '별빛 마을 2'];

function randomAction(who: Who) {
  const s = st[who];
  const k = rnd(100);
  const bs = s.buildings;
  const anyId = () => (bs.length && rnd(10) > 0 ? pick(bs).id : NO_ID);
  if (k < 17) {
    // 짓기: 대개 더 지을 수 있는 것을 빈 자리에, 가끔 아무 것이나 아무 자리에
    const can = BUILDABLE.filter((b) => canHaveMore(s, b));
    const type = can.length && rnd(5) > 0 ? pick(can) : rnd(8) === 0 ? pick(['gift_rat', 'mon_tank1', 'hall', 'castle'] as const) : pick(BUILDABLE);
    const spot = BUILDING[type as BuildingType] ? freeSpot(s, type as BuildingType) : null;
    const [x, y] = spot && rnd(7) > 0 ? spot : [rnd(22) - 1, rnd(22) - 1];
    act(who, 'build', [type, x, y]);
  } else if (k < 35) {
    const ready = bs.filter((b) => stored(s, b, t) > 0 || b.state === 'working').map((b) => b.id);
    const r = rnd(10);
    const ids = r === 0 ? [] : r === 1 ? [...ready, NO_ID] : r === 2 ? ready.filter(() => rnd(2) === 0) : r === 3 ? bs.map((b) => b.id) : ready;
    act(who, 'harvest', [ids.length || r === 0 ? ids : [anyId()]]);
  } else if (k < 42) act(who, 'state', [rnd(4) === 0]);
  else if (k < 50) {
    const up = bs.filter((b) => b.state === 'done' && (BUILDING[b.type].kind === 'main' || BUILDING[b.type].kind === 'special'));
    act(who, 'upgrade', [up.length && rnd(5) > 0 ? pick(up).id : anyId()]);
  } else if (k < 55) {
    const cr = bs.filter((b) => recipeOf(b.type));
    const b = cr.length ? pick(cr) : null;
    // 163: 레시피가 여럿인 건물(장독대)은 레시피도 (가끔 틀린 것 · 다른 건물의 것)
    const rc = b && recipesOf(b.type).length > 1 && rnd(3) > 0 ? [rnd(6) === 0 ? pick(['cake', 'nope']) : pick(recipesOf(b.type)).id] : [];
    act(who, 'craft', [b ? b.id : anyId(), b ? 1 + rnd(batchMax(b.type, b.level) + 1) : 1 + rnd(5), ...rc]);
  } else if (k < 60) act(who, 'sell', [pick([...RES_IDS, 'gold']), 1 + rnd(rnd(3) === 0 ? 3000 : 200)]);
  else if (k < 66) {
    const r = s.residents.length ? pick(s.residents) : null;
    const id = r?.id ?? pick(['rat', 'ox', 'nobody']);
    const work = r ? RESIDENT[r.id].work : '';
    const fit = bs.filter((b) => b.type === work && standing(b));
    const to = rnd(5) === 0 ? null : fit.length && rnd(4) > 0 ? pick(fit).id : rnd(2) ? anyId() : null;
    act(who, 'assign', [id, to]);
  } else if (k < 72) act(who, 'request_done', [rnd(4)]);
  else if (k < 74) act(who, 'request_skip', [rnd(4)]);
  else if (k < 78) act(who, 'daily_claim', [rnd(4)]);
  else if (k < 83) act(who, 'claim_goal', []);
  else if (k < 86) {
    const can = bs.filter((b) => b.type !== 'hall' && b.state === 'done');
    act(who, 'store', [can.length && rnd(4) > 0 ? pick(can).id : anyId()]);
  } else if (k < 89) {
    const inBox = bs.filter((b) => b.state === 'stored');
    const b = inBox.length ? pick(inBox) : null;
    const spot = b ? freeSpot(s, b.type, b.id) : null;
    act(who, 'place', [b ? b.id : anyId(), ...(spot && rnd(6) > 0 ? spot : [rnd(20), rnd(20)])]);
  } else if (k < 92) {
    const b = bs.length ? pick(bs) : null;
    const spot = b && BUILDING[b.type] ? freeSpot(s, b.type, b.id) : null;
    act(who, 'move', [b ? b.id : anyId(), ...(spot && rnd(5) > 0 ? spot : [rnd(20), rnd(20)])]);
  } else if (k < 94) {
    // 돌담(0 ~ 2) · 다른 장식(0 · 1 좌우) · 아닌 것 · 없는 id
    const decos = bs.filter((b) => BUILDING[b.type]?.kind === 'deco');
    act(who, 'turn', [decos.length && rnd(5) > 0 ? pick(decos).id : rnd(2) && bs.length ? pick(bs).id : anyId(), rnd(4)]);
  } else if (k < 96) act(who, rnd(2) ? 'expand' : 'feast', rnd(3) === 0 ? [true] : []);
  else if (k < 97) act(who, 'rename', [pick(NAMES)]);
  else if (k < 98) act(who, 'monuments', []);
  else {
    // 인자 모양이 틀린 것 · 모르는 동작 (새 길만: 예전 RPC 에서는 형 변환 오류)
    const r = rnd(5);
    if (r === 0) act(who, 'build', ['paddy', 1.5, 2], true);
    else if (r === 1) act(who, 'craft', [anyId(), '3'], true);
    else if (r === 2) act(who, 'harvest', ['not-a-list'], true);
    else if (r === 3) act(who, 'toString', [], true);
    else act(who, 'request_done', [null], true);
  }
}

// ---------- a: 일반 사용자 ----------
act('a', 'state', [true]);
act('a', 'build', ['paddy', 6, 6]);
act('a', 'build', ['paddy', 6, 6]); // occupied
act('a', 'build', ['house', 7, 6]);
act('a', 'admin_set_state', [makeShowcase(t)]); // not admin
setres('a', { rice: 1500, wood: 1500, stone: 400, cake: 150, fruit: 300, coin: 2000 });
setsia('a', 400);
// 163: 귤 상자는 12월에만 (t 는 12월 1일에서 시작)
act('a', 'build', ['tangerine', 2, 2]);
for (let i = 0; i < 520; i++) {
  const g = rnd(100);
  t += g < 45 ? 1000 + rnd(120_000) : g < 80 ? rnd(2 * H) : g < 96 ? rnd(14 * H) : 20 * H + rnd(30 * H);
  if (i % 70 === 35) setres('a', rnd(2) ? { rice: 1800, wood: 1800, stone: 600, cake: 200, fruit: 400, coin: 3000 } : { rice: 40, wood: 60, stone: 5, cake: 0, fruit: 10 });
  if (i === 90) setlevel('a', 8);
  if (i === 180) setlevel('a', 14);
  if (i === 280) setlevel('a', 20);
  if (i === 380) setlevel('a', 26);
  if (i % 120 === 60) setsia('a', 300 + rnd(200));
  if (i === 150) {
    stats = { ...noStats(), tank_wins: 3, race_plays: 1 };
    setup('a', 'setstats', [stats]);
  }
  if (i === 330) {
    stats = { ...noStats(), tank_wins: 12, race_plays: 2, twelve_keys: 6, daily_days: 8 };
    setup('a', 'setstats', [stats]);
  }
  const s = st.a;
  if (!s.catOwned && s.profile.landStage >= CAT_LAND_STAGE && s.sia >= CAT_PRICE && rnd(4) === 0) {
    setup('a', 'buycat', [], (v) => {
      v.sia -= CAT_PRICE;
      v.catOwned = true;
    });
    continue;
  }
  if (i % 97 === 50) {
    // a → b 칭찬 (규칙: 내 마을을 마무리하고 엽전 + · 오늘 칭찬한 마을. b 의 기록은 SQL village_praise_commit)
    act('a', 'praise', [B]);
    continue;
  }
  if (i % 131 === 70) {
    // b → a 칭찬 (받은 칭찬 수 + 1, 번영도는 SQL 칭찬이 바로 다시 센다)
    setup('b', 'praised', []);
    praiseTake(st.a);
    refresh(st.a, t);
    continue;
  }
  randomAction('a');
}
// 163: 12월이 아니면 귤 상자는 'out of season' · 과일 팔기 (과일·물고기 한도는 따로)
t = Math.max(t, Date.UTC(2027, 0, 5, 3)) + 1000;
setres('a', { rice: 900, wood: 900, stone: 300, fruit: 3000, coin: 3000 });
act('a', 'build', ['tangerine', 3, 3]);
act('a', 'sell', ['fruit', 2000]);
act('a', 'sell', ['fruit', 100]);
act('a', 'sell', ['rice', 300]);
// ---------- 163: 서리 (a ↔ r, 두 마을 저장) ----------
{
  const day = () => kstDay(t);
  const spot = (type: BuildingType) => freeSpot(st.r, type) ?? [0, 0];
  const idOf = (type: BuildingType, i = 0) => st.r.buildings.filter((b) => b.type === type)[i]?.id ?? NO_ID;
  /** 그 마을에서 지금 서리할 수 있는 건물 (없으면 NO_ID) */
  const item = (from: Who, to: Who, res?: string) => seoriLook(view(st[from], t), ME[from], view(st[to], t), ME[to], t).items.find((x) => !res || x.res === res)?.id ?? NO_ID;
  t += H;
  act('r', 'state', [true]);
  setres('r', { rice: 3000, wood: 3000, stone: 1500, cake: 200, fruit: 300, coin: 500 });
  setlevel('r', 4);
  for (const type of ['paddy', 'paddy', 'lumber'] as const) {
    act('r', 'build', [type, ...spot(type)]);
    t += H;
  }
  act('a', 'seori', [ME.r, idOf('paddy')], false, 0); // 레벨 5 미만 → too small
  act('a', 'seori_look', [ME.r]);
  setlevel('r', 10);
  for (const type of ['mill', 'orchard', 'melon'] as const) {
    act('r', 'build', [type, ...spot(type)]);
    t += H;
  }
  act('r', 'craft', [idOf('mill'), 10]);
  setres('r', { rice: 100, wood: 100, stone: 100, cake: 0, fruit: 0, coin: 500 });
  t += 3 * H;
  act('a', 'seori', [ME.a, idOf('paddy')], false, 0); // self
  act('a', 'seori', [NO_ID, idOf('paddy')], false, 0); // 없는 마을
  act('a', 'seori', ['B', idOf('paddy')], false, 0); // 모양이 틀린 id
  act('a', 'seori', [ME.r, NO_ID], false, 0); // 없는 건물
  act('a', 'seori', [ME.r, idOf('melon')], false, 0); // 덜 익은 수박밭 → nothing to take
  act('a', 'seori', [ME.r, st.r.buildings[0].id], false, 0); // 마을 회관 → nothing to take
  act('a', 'seori', [ME.r, 5], false, 0); // 인자 모양
  act('a', 'seori_look', [ME.r]);
  act('a', 'seori', [ME.r, idOf('paddy')], false, 0); // 성공
  act('a', 'seori', [ME.r, idOf('paddy', 1)], false, 0); // 같은 마을 → already raided
  act('r', 'seori', [ME.a, item('r', 'a', 'rice')], false, 99); // 실패: a 에게 엽전 20 (잠금 순서가 반대인 쪽)
  act('r', 'seori_look', [ME.a]);
  // 오늘 이미 세 마을 → seori limit (서버 칸을 직접 채운다)
  const three = [NEIGHBORS[0], NEIGHBORS[1], NEIGHBORS[2]];
  setup('a', 'setseori', [day(), three], (s) => Object.assign(s.profile, { seoriDay: day(), seoriDone: three }));
  act('r', 'seori', [ME.a, item('r', 'a', 'wood')], false, 0); // r 은 아직 한 번 → 성공 (a 는 오늘 두 번째로 당함)
  setup('r', 'setseori', [day(), []], (s) => Object.assign(s.profile, { seoriDay: day(), seoriDone: [] }));
  t += 1000;
  act('a', 'seori', [ME.r, idOf('lumber')], false, 0);
  // 다음 날: 엽전이 모자라면 · 내 창고가 가득하면 (과일) · 허수아비 55% 에 roll 60 은 실패
  t += 24 * H;
  setres('a', { coin: 10 });
  act('a', 'seori', [ME.r, idOf('paddy')], false, 0);
  setres('a', { coin: 3000, fruit: 999999 });
  act('a', 'seori', [ME.r, item('a', 'r', 'fruit')], false, 0);
  setres('a', { fruit: 0 });
  act('r', 'build', ['scarecrow', ...spot('scarecrow')]);
  t += H;
  act('a', 'seori_look', [ME.r]);
  act('a', 'seori', [ME.r, item('a', 'r', 'cake')], false, 60);
  // 하루 다섯 번 당한 마을 (서버 칸을 직접 채운다)
  t += 24 * H;
  setup('r', 'setraid', [day(), 5], (s) => Object.assign(s.profile, { raidDay: day(), raidN: 5 }));
  act('a', 'seori', [ME.r, idOf('paddy')], false, 0);
  // 다음 날: 익은 수박밭 성공 · r → a 성공
  t += 24 * H;
  act('a', 'seori', [ME.r, item('a', 'r', 'fruit')], false, 0);
  act('r', 'seori', [ME.a, item('r', 'a')], false, 0);
  act('a', 'state', [false]);
  act('r', 'state', [false]);
}
// 칭찬: 같은 날 같은 마을 두 번 · 내 마을 · 모양이 틀린 id · 없는 마을 (SQL 만 아는 거절)
t += 1000;
act('a', 'praise', [B]);
t += 1000;
act('a', 'praise', [B]);
act('a', 'praise', [ME.a]);
act('a', 'praise', ['B'], true);
{
  // 없는 마을: 규칙은 받아들이고(엽전 +) 저장할 때 SQL 이 'no village' → 아무것도 바뀌지 않는다
  let error = 'no village';
  try {
    runAction(view(st.a, t), 'praise', [NO_ID], t, { newId: () => 'x', me: ME.a });
  } catch (e) {
    if (!(e instanceof RuleError)) throw e;
    error = e.message;
  }
  steps.push({ who: 'a', op: 'praise', t, args: [NO_ID], ids: [], out: { error } });
}
// 다음 날: 다시 칭찬할 수 있고, 하루 다섯 번까지 (여섯 번째는 praise limit)
t += 24 * H;
act('a', 'praise', [B]);
for (const n of NEIGHBORS) {
  t += 1000;
  act('a', 'praise', [n]);
}

// ---------- m: 관리자 ----------
t += H;
act('m', 'state', [true]);
act('m', 'state', [false]);
act('m', 'build', ['jisin', 3, 3]);
act('m', 'build', ['hall', 12, 12]);
for (let i = 0; i < 25; i++) {
  t += rnd(3 * H);
  randomAction('m');
}
act('m', 'admin_set_state', [{ buildings: [{ type: 'paddy', x: 1, y: 1 }] }]); // 마을 회관 없음 → bad state
act('m', 'admin_set_state', [makeShowcase(t)]);
for (let i = 0; i < 30; i++) {
  t += rnd(3 * H);
  randomAction('m');
}
act('m', 'state', [true]);

// ---------- 163: 호수와 낚시 (a, 12월 — 빙어가 나온다) ----------
{
  t = Math.max(t, Date.UTC(2027, 11, 10, 3)) + 1000;
  setres('a', { wood: 2000, stone: 2000, coin: 20000, cake: 300, fish: 0 });
  act('a', 'state', [false]);
  const lakeId = () => st.a.buildings.find((b) => b.type === 'lake' && standing(b))?.id ?? NO_ID;
  if (lakeId() === NO_ID) {
    act('a', 'build', ['lake', ...(freeSpot(st.a, 'lake') ?? [0, 0])]);
    t += H;
    act('a', 'state', [false]);
  }
  const lake = lakeId();
  /** 던지고 dt(기기가 잰 ms) 뒤에, 서버에는 lag 만큼 늦게 닿는다 */
  const fish = (roll: number, bite: number, dt: number, lag = 120) => {
    act('a', 'fish_cast', [lake], false, roll, bite);
    t += dt + lag;
    act('a', 'fish_reel', [dt]);
    t += 1000;
  };
  act('a', 'fish_reel', [1000]); // no cast
  act('a', 'fish_cast', [NO_ID], false, 0, 1000); // no building
  act('a', 'fish_cast', [st.a.buildings[0].id], false, 0, 1000); // no building (마을 회관)
  fish(0, 2000, 2100); // 붕어
  fish(99, 3000, 3200); // 용왕의 비늘 → 용궁 석등
  fish(99, 1000, 1100); // 다시: 물고기 5
  fish(60, 1500, 1100); // 이르다 (잉어 놓침)
  fish(95, 4000, 4300, -250); // 금붕어: 서버에 기기가 잰 것보다 0.25초 일찍 닿았다 (> 0.2초) → 놓침
  fish(95, 4000, 4300, 3200); // 금붕어: 서버에 허용 + 3초 넘게 늦게 → 놓침
  fish(95, 4000, 4300, 1500); // 금붕어: 오가는 시간 1.5초여도 기기가 제때 눌렀으면 잡힌다
  fish(95, 4000, 4300, 300); // 금붕어
  fish(60, 1000, 1500, 100); // 잉어
  fish(85, 5000, 5300); // 메기
  fish(45, 2500, 2700); // 빙어 → 도감 완성: 강태공 · 낚시꾼 허수아비
  act('a', 'fish_reel', ['soon'], true);
  act('a', 'fish_reel', [-5], true);
  // 기력이 바닥날 때까지 (놓쳐도 쓴다)
  for (let i = 0; i < 16; i++) fish(rnd(100), 1000 + rnd(4001), rnd(6000), rnd(400));
  t += 31 * 60_000;
  fish(0, 1000, 1200);
  // 물고기 칸이 가득하면 던질 수 없다 · 팔기(과일·물고기 한도) · 잔치에 물고기
  setres('a', { fish: 999_999 });
  act('a', 'fish_cast', [lake], false, 0, 1000);
  act('a', 'sell', ['fish', 60]);
  act('a', 'sell', ['fish', 5000]);
  setres('a', { fish: 19, cake: 300, rice: 2000, wood: 2000, stone: 2000 });
  t += 2 * 24 * H;
  if (!st.a.buildings.some((b) => b.type === 'feast' && standing(b))) {
    setsia('a', 100);
    act('a', 'build', ['feast', ...(freeSpot(st.a, 'feast') ?? [0, 0])]);
    t += H;
  }
  act('a', 'feast', [true]); // 물고기가 모자라다
  setres('a', { fish: 25 });
  act('a', 'feast', [true]);
  act('a', 'state', [false]);
  // 관리자는 기력을 쓰지 않는다
  const ml = st.m.buildings.find((b) => b.type === 'lake' && standing(b))?.id ?? NO_ID;
  for (let i = 0; i < 12; i++) {
    act('m', 'fish_cast', [ml], false, rnd(100), 1000 + rnd(4001));
    t += 1500;
  }
  act('m', 'fish_reel', [1300]);
}

// ---------- 163: 특산품 여러 가지 (a: 공방 다섯 · 도감 · 인기 특산품 · 상차림 · 숯 · 좋아하는 특산품 부탁) ----------
{
  t += 2 * 24 * H;
  setlevel('a', 24);
  setres('a', { rice: 3000, wood: 3000, stone: 3000, cake: 500, fruit: 500, fish: 200, coin: 40000 });
  setsia('a', 1000);
  act('a', 'state', [false]);
  const shops = ['kiln', 'drying', 'brewery', 'potter', 'hangwa'] as const;
  for (const type of shops) {
    act('a', 'build', [type, ...(freeSpot(st.a, type) ?? [0, 0])]);
    t += 31 * 60_000;
  }
  t += H;
  act('a', 'state', [false]);
  const one = (type: string) => st.a.buildings.find((b) => b.type === type && b.state === 'done')?.id ?? NO_ID;
  const jar = st.a.buildings.filter((b) => b.type === 'jar' && b.state === 'done').map((b) => b.id);
  for (const type of shops) act('a', 'craft', [one(type), 2]);
  if (jar[0]) act('a', 'craft', [jar[0], 1, 'doenjang']);
  if (jar[1]) act('a', 'craft', [jar[1], 1, 'fruitjam']);
  t += 4 * H;
  act('a', 'harvest', [st.a.buildings.filter((b) => b.state === 'working' || b.jobN > 0).map((b) => b.id)]);
  // 과일청까지 만들면 도감이 다 찬다 → 명인의 장터 가판 (새 id)
  if (jar[0]) {
    act('a', 'craft', [jar[0], 1, 'fruitjam']);
    t += 2 * H;
    act('a', 'harvest', [[jar[0]]]);
    act('a', 'harvest', [[jar[0]]]); // 두 번 받지 않는다
  }
  // 장터: 특산품은 일반 한도 (인기 특산품은 +30%)
  for (const res of ['special', 'jam', 'charcoal', 'gulbi', 'makgeolli', 'pottery', 'yakgwa']) act('a', 'sell', [res, 1]);
  // 상차림 잔치 (+ 물고기)
  t += 2 * 24 * H;
  setres('a', { cake: 300, fish: 100, jam: 2, gulbi: 2, makgeolli: 1, pottery: 1, yakgwa: 1, special: 1, charcoal: 1 });
  act('a', 'feast', [false, true]);
  t += 2 * 24 * H;
  setres('a', { jam: 0, gulbi: 0, makgeolli: 0, pottery: 0, yakgwa: 0, special: 1, charcoal: 1 });
  act('a', 'feast', [true, true]); // 두 가지뿐 → not enough
  // 숯: 레벨 6 아래면 쓰지 않는다 · 인자 모양
  setres('a', { charcoal: 20 });
  act('a', 'upgrade', [one('potter'), true]);
  act('a', 'upgrade', [one('hangwa'), 'yes'], true);
  t += 2 * H;
  act('a', 'state', [false]);
  // 덕장은 호수가 있어야 (r 은 호수가 없다)
  setlevel('r', 24);
  setres('r', { wood: 3000, stone: 3000, coin: 40000 });
  act('r', 'build', ['drying', ...(freeSpot(st.r, 'drying') ?? [0, 0])]);
  act('r', 'state', [false]);
}

// ---------- 마을 일 (a: 손님 · 지키기 · 탐험 · 이야기 · 다툼 · 습격 · 축제) ----------
{
  const s = () => rnd(1 << 30);
  t += 2 * 24 * H;
  setlevel('a', 24);
  act('a', 'state', [false]);
  for (let i = 0; i < 40; i++) {
    if (i % 8 === 0) setres('a', { rice: 4000, wood: 4000, stone: 4000, cake: 600, fruit: 600, coin: 20000 });
    act('a', 'state', [false]);
    act('a', 'guest_pick', [i % 3, st.a.profile.fun.guest?.id ?? 'fox'], false, undefined, undefined, s());
    const crew = st.a.residents.slice(i % 3, (i % 3) + 1 + (i % 3)).map((x) => x.id);
    act('a', 'trip_back', [], false, undefined, undefined, s());
    act('a', 'trip_go', [pick(['hill', 'bamboo', 'temple', 'valley', 'cave', 'palace', 'moon']), crew]);
    act('a', 'quarrel_end', [pick(['a', 'b', 'cake', 'x']), st.a.profile.fun.quarrel?.a ?? 'ox', st.a.profile.fun.quarrel?.b ?? 'rat']);
    act('a', 'guard_on', []);
    const x = STORIES[i % STORIES.length];
    act('a', 'story_read', [x.id]);
    const stage = i % 9 === 8 ? FUN.siege_stages : siegeNext(st.a);
    const posts = autoPosts(st.a, stage).map((p) => [p.id, p.x, p.y]);
    act('a', 'siege_fight', [stage, i % 11 === 10 ? [['rat', 0, 0]] : posts], false, undefined, undefined, s());
    act('a', 'fest_give', [pick([1, 10, 25, 200])]);
    act('a', 'fest_claim', [pick(['now', 'old'])]);
    t += pick([20 * 60_000, 2 * H, 5 * H, 13 * H]);
  }
  setres('m', { cake: 100 });
  act('m', 'fest_give', [10]); // 관리자는 합계에 들지 않는다
  setlevel('r', 12);
  setres('r', { cake: 300 });
  act('r', 'fest_give', [30]);
  // 되갚기: r 이 a 를 서리하면 a 에게 되갚을 기회
  for (const roll of [0, 99]) {
    const look = seoriLook(view(st.r, t), ME.r, view(st.a, t), ME.a, t);
    act('r', 'seori', [ME.a, look.items[0]?.id ?? NO_ID], false, roll);
    t += 25 * H;
    setres('r', { rice: 500, coin: 5000 });
    act('r', 'state', [false]);
    const back = seoriLook(view(st.a, t), ME.a, view(st.r, t), ME.r, t);
    act('a', 'seori_look', [ME.r]);
    act('a', 'seori', [ME.r, back.items[0]?.id ?? NO_ID], false, roll);
  }
}

process.stdout.write(JSON.stringify({ hall: HALL, steps }));
