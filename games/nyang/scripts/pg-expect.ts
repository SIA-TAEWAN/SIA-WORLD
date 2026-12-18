/**
 * PGlite 대조용 기대값: 정해 둔 순서(씨앗이 정해진 무작위 돌보기 400단계 + 둘째 입양)를 기기 규칙(src/game/rules.ts)으로 돌려 단계마다 결과를 낸다.
 *   npx vite-node scripts/pg-expect.ts > <pg 폴더>/nyang-expect.json
 *   npx vite-node scripts/pg-action-check.ts -- <pg 폴더>
 * (PGlite 는 저장소에 넣지 않는다 — games/twelve/PROGRESS.md 의 'SQL 을 실제로 돌려 보기' 참고)
 */
import { ATTIC_FURNITURE, BEHAVIORS, COLOR_IDS, CONST, KST_EPOCH, PERSONALITY_IDS, SPOTS, kstDay, loveAt, shelterKittens } from '../src/data/balance';
import {
  RuleError, adopt, brush, buy, churu, clean, cure, deletePhoto, exchange, expandPots, feed, gift, harvest, pet, photo, place, placeAttic, plant, play, playStart, release, seen, sell, treat, vase,
  visit, water, waterPot, newState,
  cloneState, type NyangState,
} from '../src/game/rules';
import { FURNITURE, POSE_IDS, SHOP, SELL, STYLES } from '../src/data/balance';
import { givePraise, homeOf, inboxOf, seenAfter, type PraiseRec } from '../src/game/visit';

const H = 3600;
let t = 1767193200 + 330 * 86400 + 9 * H;
let seed = 12345;
const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed % n);

type Step = { op: string; t: number; args: unknown[]; out: Record<string, unknown> };
const steps: Step[] = [];
let s: NyangState = newState();

// 집사 랭킹(nyang_ranking): 친밀도 합이 마지막으로 오른 때 (SQL 은 nyang_commit 이 love_at 에 적는다)
const loveSum = (st: NyangState) => st.cats.reduce((a, c) => a + c.love, 0);
let loveT: number | null = null;
function run(op: string, args: unknown[], fn: () => { state: NyangState }) {
  try {
    const { state, ...rest } = fn();
    if (loveSum(state) > loveSum(s)) loveT = t;
    s = state;
    steps.push({ op, t, args, out: { ...rest, state: s } });
  } catch (e) {
    if (!(e instanceof RuleError)) throw e;
    steps.push({ op, t, args, out: { error: e.message } });
  }
}

run('state', [true], () => visit(s, true, t));
run('adopt', ['pink', 'calm', '나비'], () => adopt(s, 'pink', 'calm', '나비', t));
run('adopt', ['cheese', 'glutton', '  치즈  냥 '], () => adopt(s, 'cheese', 'glutton', '  치즈  냥 ', t));
run('adopt', ['black', 'lazy', '까망'], () => adopt(s, 'black', 'lazy', '까망', t));
for (let i = 0; i < 400; i++) {
  const k = rnd(100);
  t += k < 50 ? 5 + rnd(60) : k < 85 ? rnd(6 * H) : k < 97 ? rnd(30 * H) : 40 * H + rnd(20 * H);
  const op = rnd(9);
  const slot = rnd(10) === 1 ? 2 : 1;
  if (op === 0) run('feed', [slot, 'basic'], () => feed(s, slot, 'basic', t));
  else if (op === 1) run('water', [slot], () => water(s, slot, t));
  else if (op === 2 || op === 3) run('clean', [slot], () => clean(s, slot, t));
  else if (op === 4 || op === 5) {
    const spot = SPOTS[rnd(SPOTS.length)];
    run('pet', [slot, spot], () => pet(s, slot, spot, t));
  } else if (op === 6) run('cure', [slot, 'blanket'], () => cure(s, slot, 'blanket', t));
  else {
    const e = rnd(2) === 0;
    run('state', [e], () => visit(s, e, t));
  }
}
// 정해 둔 순서: 사흘 떠나 있기 → 감기 → 다 채우고 담요 → 2시간 뒤 나음 · 너무 잦은 쓰다듬기 · 없는 고양이
t += 3 * 86400;
run('state', [true], () => visit(s, true, t));
run('feed', [1, 'basic'], () => feed(s, 1, 'basic', t));
run('water', [1], () => water(s, 1, t));
for (let i = 0; i < 5; i++) run('clean', [1], () => clean(s, 1, t));
for (let i = 0; i < 4; i++) {
  t += 8;
  run('pet', [1, 'chin'], () => pet(s, 1, 'chin', t));
}
run('pet', [1, 'chin'], () => pet(s, 1, 'chin', t + 3));
run('cure', [1, 'blanket'], () => cure(s, 1, 'blanket', t));
run('cure', [1, 'blanket'], () => cure(s, 1, 'blanket', t));
t += 7199;
run('state', [false], () => visit(s, false, t));
t += 1;
run('state', [false], () => visit(s, false, t));
t += 600;
run('state', [false], () => visit(s, false, t));
run('feed', [3, 'basic'], () => feed(s, 3, 'basic', t));
// 첫 고양이를 4단계로 올린 뒤 둘째 입양 (서버는 love 를 SQL 로 맞춘다)
steps.push({ op: 'setlove', t, args: [1, loveAt(4)], out: {} });
s = { ...s, cats: s.cats.map((c) => (c.slot === 1 ? { ...c, love: loveAt(4) } : c)) };
t += 10;
run('adopt', [COLOR_IDS[3], PERSONALITY_IDS[4], '회색이'], () => adopt(s, COLOR_IDS[3], PERSONALITY_IDS[4], '회색이', t));
run('adopt', ['white', 'calm', '셋째'], () => adopt(s, 'white', 'calm', '셋째', t));
for (let i = 0; i < 40; i++) {
  t += rnd(5 * H);
  const slot = 1 + rnd(2);
  const op = rnd(3);
  if (op === 0) run('feed', [slot, 'basic'], () => feed(s, slot, 'basic', t));
  else if (op === 1) run('clean', [slot], () => clean(s, slot, t));
  else run('pet', [slot, 'chin'], () => pet(s, slot, 'chin', t));
}
// 3단계: 놀아 주기 · 빗질 · 츄르 · 선물 · 행동 도감 · 약 간식 (보관함은 서버도 SQL 로 맞춘다)
const setItem = (key: string, n: number) => {
  steps.push({ op: 'setitem', t, args: [key, n], out: {} });
  s = cloneState(s);
  s.profile.items[key] = n;
};
setItem('toy:laser', 1);
setItem('churu:tuna', 4);
setItem('medicine', 1);
// 아래쪽 비트가 고른 수를 쓴다 (rnd 의 % 작은 수는 주기가 짧다)
const rnd2 = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2147483648), Math.floor(seed / 65536) % n);
const TOYS = ['rod', 'laser', 'ball', 'box', 'yarn'];
const FLAVORS = ['tuna', 'salmon', 'chicken', 'beef'];
const BEH = [...BEHAVIORS.map((b) => b.id), 'dance'];
for (let i = 0; i < 260; i++) {
  const k = rnd2(100);
  t += k < 60 ? 1 + rnd2(40) : k < 90 ? rnd2(5 * H) : rnd2(30 * H);
  const slot = rnd2(6) === 1 ? 2 : 1;
  const op = rnd2(12);
  if (op === 0 || op === 1) {
    const toy = TOYS[rnd2(TOYS.length)];
    run('play_start', [slot, toy], () => playStart(s, slot, toy, t));
  } else if (op === 2 || op === 3) {
    const n = rnd2(22) - 2;
    run('play', [slot, n], () => play(s, slot, n, t));
  } else if (op === 4) run('brush', [slot], () => brush(s, slot, t));
  else if (op === 5) {
    const f = FLAVORS[rnd2(FLAVORS.length)];
    run('churu', [slot, f], () => churu(s, slot, f, t));
  } else if (op === 6) run('gift', [slot], () => gift(s, slot, t));
  else if (op === 7) {
    const b = BEH[rnd2(BEH.length)];
    run('seen', [slot, b], () => seen(s, slot, b, t));
  } else if (op === 8 || op === 9) run('state', [true], () => visit(s, true, t));
  else if (op === 10) run('cure', [slot, 'medicine'], () => cure(s, slot, 'medicine', t));
  else {
    run('feed', [slot, 'basic'], () => feed(s, slot, 'basic', t));
    run('water', [slot], () => water(s, slot, t));
    run('clean', [slot], () => clean(s, slot, t));
  }
}
// 친밀도 10단계 고양이의 선물 (자주) · 같이 자기 도감
steps.push({ op: 'setlove', t, args: [1, loveAt(10)], out: {} });
s = { ...s, cats: s.cats.map((c) => (c.slot === 1 ? { ...c, love: loveAt(10) } : c)) };
for (let i = 0; i < 12; i++) {
  t += 4 * H + rnd2(H);
  run('state', [true], () => visit(s, true, t));
  run('gift', [1], () => gift(s, 1, t));
  run('gift', [2], () => gift(s, 2, t));
  run('feed', [1, 'basic'], () => feed(s, 1, 'basic', t));
  run('water', [1], () => water(s, 1, t));
  for (let k = 0; k < 4; k++) run('clean', [1], () => clean(s, 1, t));
  run('play_start', [1, 'rod'], () => playStart(s, 1, 'rod', t));
  t += 25 + rnd2(20);
  const n = rnd2(18);
  run('play', [1, n], () => play(s, 1, n, t));
  run('churu', [1, 'tuna'], () => churu(s, 1, 'tuna', t));
  run('brush', [1], () => brush(s, 1, t));
}
// 하루 놀이 상한 · 츄르 하루 2개
setItem('churu:chicken', 5);
for (let i = 0; i < 6; i++) {
  run('play_start', [2, 'laser'], () => playStart(s, 2, 'laser', t));
  t += 40;
  run('play', [2, 99], () => play(s, 2, 99, t));
}
for (let i = 0; i < 3; i++) run('churu', [2, 'chicken'], () => churu(s, 2, 'chicken', t));
run('seen', [1, 'together'], () => seen(s, 1, 'together', t));
// 4단계: 베란다 정원 · 상점 · 팔기 · 바꾸기 · 풀 (엽전 · 해피코인은 서버도 SQL 로 맞춘다)
const setCoins = (n: number) => {
  steps.push({ op: 'setcoins', t, args: [n], out: {} });
  s = cloneState(s);
  s.profile.coins = n;
};
const setSia = (n: number) => {
  steps.push({ op: 'setsia', t, args: [n], out: {} });
  s = cloneState(s);
  s.profile.sia = n;
};
setCoins(300);
setSia(40);
setItem('seed:daisy', 3);
setItem('seed:rose', 1);
const ITEMS = [...SHOP.map((i) => i.id), 'seed:tulip', 'furniture:sofa'];
const SELLS = [...Object.keys(SELL), 'plant:moonflower', 'medicine'];
const SEEDS = ['daisy', 'catgrass', 'sunflower', 'catnip', 'rose', 'moonflower', 'tulip'];
for (let i = 0; i < 360; i++) {
  const k = rnd2(100);
  t += k < 55 ? 1 + rnd2(60) : k < 88 ? rnd2(4 * H) : rnd2(20 * H);
  const pot = 1 + rnd2(7);
  const op = rnd2(16);
  if (op <= 2) {
    const seed = SEEDS[rnd2(SEEDS.length)];
    run('plant', [pot, seed], () => plant(s, pot, seed, t));
  } else if (op <= 5) run('water_pot', [pot], () => waterPot(s, pot, t));
  else if (op <= 7) run('harvest', [pot], () => harvest(s, pot, t));
  else if (op === 8) run('expand_pots', [], () => expandPots(s, t));
  else if (op === 9 || op === 10) {
    const id = ITEMS[rnd2(ITEMS.length)];
    const n = [1, 1, 2, 3, 0, 120][rnd2(6)];
    run('buy', [id, n], () => buy(s, id, n, t));
  } else if (op === 11) {
    const id = SELLS[rnd2(SELLS.length)];
    const n = 1 + rnd2(3);
    run('sell', [id, n], () => sell(s, id, n, t));
  } else if (op === 12) run('exchange', ['moon_lamp'], () => exchange(s, 'moon_lamp', t));
  else if (op === 13) {
    const kind = ['catgrass', 'catnip', 'rose'][rnd2(3)];
    const slot = 1 + rnd2(2);
    run('treat', [slot, kind], () => treat(s, slot, kind, t));
  } else if (op === 14) {
    const f = ['tasty', 'premium', 'basic'][rnd2(3)];
    run('feed', [1, f], () => feed(s, 1, f, t));
  } else {
    const e = rnd2(2) === 0;
    run('state', [e], () => visit(s, e, t));
  }
}
// 보름달꽃 3송이 → 보름달 등 · 캣닢 · 상점 사료
setItem('plant:moonflower', 3);
setItem('plant:catnip', 2);
setItem('food:premium', 2);
run('exchange', ['moon_lamp'], () => exchange(s, 'moon_lamp', t));
run('exchange', ['moon_lamp'], () => exchange(s, 'moon_lamp', t));
t += 5 * H;
run('treat', [2, 'catnip'], () => treat(s, 2, 'catnip', t));
run('feed', [2, 'premium'], () => feed(s, 2, 'premium', t));
setCoins(5000);
for (let i = 0; i < 9; i++) run('expand_pots', [], () => expandPots(s, t));
run('buy', ['furniture:zodiac_shelf', 1], () => buy(s, 'furniture:zodiac_shelf', 1, t));
setSia(100);
run('buy', ['furniture:zodiac_shelf', 1], () => buy(s, 'furniture:zodiac_shelf', 1, t));
run('buy', ['furniture:zodiac_shelf', 1], () => buy(s, 'furniture:zodiac_shelf', 1, t));
run('buy', ['churu:tuna', 3], () => buy(s, 'churu:tuna', 3, t));
setItem('seed:daisy', 2);
run('plant', [12, 'daisy'], () => plant(s, 12, 'daisy', t));
run('water_pot', [12], () => waterPot(s, 12, t));
t += 1800;
run('water_pot', [12], () => waterPot(s, 12, t));
setItem('plant:catgrass', 4);
for (let i = 0; i < 3; i++) run('treat', [1, 'catgrass'], () => treat(s, 1, 'catgrass', t));
t += 1800;
run('harvest', [12], () => harvest(s, 12, t));
// 5단계: 꾸미기 · 꽃병 · 사진 · 셋째 · 넷째 입양 (가구 · 무늬는 상점에서 산다)
setCoins(20000);
setSia(200);
for (const id of ['furniture:vase', 'furniture:scratcher', 'furniture:hideaway', 'toy:box', 'style:wall_mint', 'style:floor_pink', 'style:window_lace'])
  run('buy', [id, 1], () => buy(s, id, 1, t));
const FIDS = [...FURNITURE.map((f) => f.id), 'sofa'];
const SIDS = [...STYLES.map((x) => x.id), 'wall_gold'];
const randLayout = (): unknown => {
  const k = rnd2(20);
  if (k === 0) return [1, 2];
  if (k === 1) return { items: 'desk' };
  if (k === 2) return { items: [{ id: 'desk', x: 1.5, y: 0 }] };
  if (k === 3) return { items: [null] };
  const items = [];
  const n = rnd2(6);
  // 136: 좌우 뒤집기 — 대개 true/false/없음, 가끔 불리언이 아닌 값(거절)
  const FLIPS: unknown[] = [true, false, true, 'yes', null, 1];
  for (let i = 0; i < n; i++) {
    const it: Record<string, unknown> = { id: FIDS[rnd2(FIDS.length)], x: rnd2(9) - (rnd2(15) === 0 ? 1 : 0), y: rnd2(6) };
    const fk = rnd2(12);
    if (fk < FLIPS.length) it.flip = FLIPS[fk];
    items.push(it);
  }
  const out: Record<string, unknown> = { items };
  if (rnd2(3) === 0) out.wall = SIDS[rnd2(SIDS.length)];
  if (rnd2(3) === 0) out.floor = SIDS[rnd2(SIDS.length)];
  if (rnd2(3) === 0) out.window = SIDS[rnd2(SIDS.length)];
  if (rnd2(8) === 0) out.wall = null;
  return out;
};
for (let i = 0; i < 160; i++) {
  t += rnd2(600);
  const L = randLayout();
  run('place', [L], () => place(s, L, t));
}
// 확실히 되는 배치 몇 가지
const GOOD = [
  { items: [{ id: 'desk', x: 6, y: 0, flip: true }, { id: 'vase', x: 3, y: 0 }, { id: 'box', x: 5, y: 4, flip: false }, { id: 'hideaway', x: 3, y: 2, flip: true }], wall: 'wall_mint', floor: 'floor_pink', window: 'window_lace' },
  { items: [{ id: 'scratcher', x: 7, y: 4 }, { id: 'cushion', x: 0, y: 4 }], window: 'window_basic' },
  { items: [] },
];
for (const L of GOOD) run('place', [L], () => place(s, L, t));
// 136: 불리언이 아닌 flip 은 거절 (가지고 있는 가구라도)
for (const bad of ['yes', null, 1, {}]) {
  const L = { items: [{ id: 'desk', x: 6, y: 0, flip: bad }] };
  run('place', [L], () => place(s, L, t));
}
setItem('plant:rose', 2);
setItem('plant:sunflower', 1);
for (const f of ['rose', 'daisy', 'sunflower', 'sunflower', '', 'rose', 'rose', '']) run('vase', [f], () => vase(s, f, t));
run('place', [GOOD[0]], () => place(s, GOOD[0], t));
// 다락방 (134): 첫 고양이 CONST.attic_need 단계 전에는 잠김 → 열리면 다락방 가구 사기 · 배치 · 같은 가구는 한 방에만 (서버는 love 를 SQL 로 맞춘다)
const setLove = (lv: number, d = 0) => {
  steps.push({ op: 'setlove', t, args: [1, loveAt(lv) + d], out: {} });
  s = { ...s, cats: s.cats.map((c) => (c.slot === 1 ? { ...c, love: loveAt(lv) + d } : c)) };
};
setLove(CONST.attic_need, -1);
run('buy', ['furniture:hammock', 1], () => buy(s, 'furniture:hammock', 1, t));
run('place_attic', [{ items: [] }], () => placeAttic(s, { items: [] }, t));
setLove(CONST.attic_need);
for (const id of ATTIC_FURNITURE) run('buy', [`furniture:${id}`, 1], () => buy(s, `furniture:${id}`, 1, t));
run('buy', ['furniture:hammock', 1], () => buy(s, 'furniture:hammock', 1, t));
for (let i = 0; i < 160; i++) {
  t += rnd2(600);
  const L = randLayout();
  if (rnd2(4) === 0) run('place', [L], () => place(s, L, t));
  else run('place_attic', [L], () => placeAttic(s, L, t));
}
const ATTIC_GOOD = [
  { items: [{ id: 'hammock', x: 0, y: 2, flip: true }, { id: 'cat_wheel', x: 5, y: 1 }, { id: 'desk', x: 2, y: 0 }, { id: 'star_lights', x: 0, y: 0 }, { id: 'cat_steps', x: 6, y: 1 }, { id: 'fish_bowl', x: 7, y: 4 }] },
  { items: [{ id: 'sofa', x: 3, y: 3 }, { id: 'vase', x: 0, y: 0 }, { id: 'knit_rug', x: 0, y: 4 }], wall: 'wall_night' },
];
for (const L of ATTIC_GOOD) run('place_attic', [L], () => placeAttic(s, L, t));
run('place', [GOOD[0]], () => place(s, GOOD[0], t));
run('place_attic', [ATTIC_GOOD[0]], () => placeAttic(s, ATTIC_GOOD[0], t));
run('state', [false], () => visit(s, false, t));
setLove(10);
// 셋째 · 넷째 (첫 고양이 10단계)
run('adopt', ['choco', 'playful', '셋째'], () => adopt(s, 'choco', 'playful', '셋째', t));
run('adopt', ['cream', 'timid', '넷째'], () => adopt(s, 'cream', 'timid', '넷째', t));
run('adopt', ['cream', 'timid', '다섯째'], () => adopt(s, 'cream', 'timid', '다섯째', t));
const PBEH = ['sit', 'walk', 'loaf', 'groom', 'cuddle', 'chase', 'tower', 'knead', 'together', 'dance'];
const PPOSE = [...POSE_IDS, 'fly'];
for (let i = 0; i < 90; i++) {
  t += rnd2(300);
  const slot = 1 + rnd2(5);
  const b = PBEH[rnd2(PBEH.length)];
  const pose = PPOSE[rnd2(PPOSE.length)];
  const face = [1, -1, 0, -3][rnd2(4)];
  const mate = rnd2(3) === 0 ? 1 + rnd2(5) : 0;
  const mp = mate ? PPOSE[rnd2(PPOSE.length)] : '';
  if (rnd2(5) === 0) {
    const id = 1 + rnd2(Math.max(1, s.profile.photoSeq + 2));
    run('photo_delete', [id], () => deletePhoto(s, id, t));
  } else run('photo', [slot, b, pose, face, mate, mp], () => photo(s, slot, b, pose, face, mate, mp, t));
}
// 약 간식으로 나은 뒤 바로 다시 감기에 걸리지 않는다 (바닥인 채 sick_sec 는 나은 때부터 다시 센다)
t += 50 * H;
run('state', [true], () => visit(s, true, t));
setItem('medicine', 1);
run('cure', [1, 'medicine'], () => cure(s, 1, 'medicine', t));
t += 2 * H + 5;
run('state', [false], () => visit(s, false, t));
t += 26 * H;
run('state', [false], () => visit(s, false, t));
t += 2 * H;
run('state', [false], () => visit(s, false, t));
// 마지막: 집사 랭킹 줄 (친밀도 합 · 고양이 수 · 돌본 날 수 · 달성 시각)
steps.push({ op: 'rank', t, args: [], out: { love: loveSum(s), cats: s.cats.length, careDays: s.profile.careDays, at: loveT } });

// ---------- 이웃집 구경 · 칭찬 (135) ----------
// 사람은 글자로: a = nyang1(고양이 없음 · 집 없음), b = nyang2(위에서 돌본 집 s), c ~ g = nyang3 ~ nyang7 (한 마리씩 입양, 배치 저장 안 함)
// pg-action-check 가 글자를 실제 id 로 바꾸고, 서버 답의 id 를 다시 글자로 바꿔 맞춰 본다. 닉네임은 로그인 이름 (signUp)
const homes: Record<string, NyangState | null> = { a: null, b: s };
const NICK: Record<string, string> = { a: 'nyang1', b: 'nyang2', c: 'nyang3', d: 'nyang4', e: 'nyang5', f: 'nyang6', g: 'nyang7', z: '' };
let plog: PraiseRec[] = [];
const seenAt: Record<string, number | null> = { a: null, b: 0, c: 0, d: 0, e: 0, f: 0, g: 0 };
function vrun(op: string, args: unknown[], fn: () => Record<string, unknown>) {
  try {
    steps.push({ op, t, args, out: fn() });
  } catch (e) {
    if (!(e instanceof RuleError)) throw e;
    steps.push({ op, t, args, out: { error: e.message } });
  }
}
const homeV = (me: string, who: string) => homeOf(homes[who] ?? null, who, NICK[who], me, plog, t);
const kits: [string, string, string][] = [['white', 'timid', '나비'], ['gray', 'calm', '회색이'], ['black', 'lazy', '까망'], ['choco', 'playful', '초코'], ['cream', 'glutton', '크림']];
['c', 'd', 'e', 'f', 'g'].forEach((u, i) => {
  const [col, per, nm] = kits[i];
  homes[u] = adopt(newState(), col, per, nm, t).state;
  steps.push({ op: 'v_adopt', t, args: [u, col, per, nm], out: {} });
});
vrun('v_visit', ['a', 'b'], () => ({ ...homeV('a', 'b') }));
vrun('v_visit', ['b', 'a'], () => ({ ...homeV('b', 'a') }));
vrun('v_visit', ['a', 'c'], () => ({ ...homeV('a', 'c') }));
vrun('v_visit', ['b', 'b'], () => ({ ...homeV('b', 'b') }));
vrun('v_visit', ['a', 'z'], () => ({ ...homeV('a', 'z') }));
const praise = (me: string, to: string) =>
  vrun('v_praise', [me, to], () => {
    plog = givePraise(plog, me, to, !!homes[to]?.cats.length, t);
    return { visit: homeV(me, to) };
  });
const inbox = (me: string) => vrun('v_inbox', [me], () => inboxOf(plog, me, seenAt[me] ?? t, t, (id) => NICK[id]) as unknown as Record<string, unknown>);
const seenAt0 = (me: string, at: number | null) =>
  vrun('v_seen', [me, at], () => {
    if (seenAt[me] == null) return { now: t, seenAt: t };
    seenAt[me] = seenAfter(seenAt[me]!, at, t);
    return { now: t, seenAt: seenAt[me] };
  });
praise('a', 'a');
praise('a', 'z');
praise('a', 'b');
t += 30;
praise('a', 'b');
praise('c', 'b');
praise('b', 'c');
for (const u of ['c', 'd', 'e', 'f']) {
  t += 7;
  praise('a', u);
}
praise('a', 'g');
vrun('v_visit', ['a', 'g'], () => ({ ...homeV('a', 'g') }));
inbox('b');
inbox('a');
inbox('c');
t += 60;
seenAt0('b', t - 100);
inbox('b');
seenAt0('b', t + 5000);
inbox('b');
seenAt0('b', 5);
seenAt0('a', t);
seenAt0('c', -3);
// 다음 날 (한국 날짜): 다시 칭찬할 수 있다
t += 86400;
praise('a', 'b');
t += 5;
praise('d', 'b');
praise('a', 'g');
inbox('b');
vrun('v_visit', ['c', 'b'], () => ({ ...homeV('c', 'b') }));

// ---------- 놓아주기 · 다시 입양 · 무늬 입양 (2026-12-18, 20261218014025_nyang_release.sql) ----------
// 네 마리(첫 고양이 10단계 · 사진 여러 장)에서: 없는 고양이 → 둘째 놓아주기(자리 다시 매기기 · 사진 지우기 · 같이 찍힌 고양이) → 같은 날 또 → 다시 입양
// → 다음 날 첫 고양이 놓아주기 (입양 칸 · 다락방이 그대로) → 무늬 고양이가 온 날 무늬 입양 → 하나씩 모두 놓아준 뒤 첫 입양 (선물 츄르 없음)
/** 한국 날짜 d 의 오전 10시로 */
const nextDay = (d: number) => {
  t = KST_EPOCH + d * 86400 + 10 * H;
};
run('state', [true], () => visit(s, true, t));
run('release', [9], () => release(s, 9, t));
run('release', [2], () => release(s, 2, t));
run('release', [1], () => release(s, 1, t));
run('adopt', ['white', 'calm', '새식구'], () => adopt(s, 'white', 'calm', '새식구', t));
run('brush', [4], () => brush(s, 4, t));
run('photo', [2, 'sit', 'sit', 1, 3, 'loaf'], () => photo(s, 2, 'sit', 'sit', 1, 3, 'loaf', t));
nextDay(kstDay(t) + 1);
run('release', [1], () => release(s, 1, t));
run('adopt', ['gray', 'lazy', '회색둘'], () => adopt(s, 'gray', 'lazy', '회색둘', t));
run('adopt', ['gray', 'lazy', '다섯째'], () => adopt(s, 'gray', 'lazy', '다섯째', t));
run('place_attic', [ATTIC_GOOD[0]], () => placeAttic(s, ATTIC_GOOD[0], t));
run('brush', [4], () => brush(s, 4, t));
// 집사 랭킹: 놓아준 고양이 줄이 빠진 합 · 고양이 수 (love_at 은 자리를 옮긴 고양이의 것을 이어 받아 대조에서 뺀다)
steps.push({ op: 'rank', t, args: [], out: { love: loveSum(s), cats: s.cats.length, careDays: s.profile.careDays } });
// 무늬 고양이가 온 날
let pd = kstDay(t) + 1;
while (!shelterKittens(pd).some((k) => k.pattern)) pd++;
nextDay(pd);
const pk = shelterKittens(pd).find((k) => k.pattern)!;
const other = shelterKittens(pd).find((k) => !k.pattern)!;
run('release', [3], () => release(s, 3, t));
run('adopt', [other.color, other.personality, '아닌무늬', pk.pattern], () => adopt(s, other.color, other.personality, '아닌무늬', t, pk.pattern!));
run('adopt', [pk.color, pk.personality, '무늬냥', pk.pattern], () => adopt(s, pk.color, pk.personality, '무늬냥', t, pk.pattern!));
// 하루 하나씩 모두 놓아주기 → 고양이 없이 들어오기 → 첫 입양 (입양 선물 츄르는 처음 한 번만)
while (s.cats.length) {
  nextDay(kstDay(t) + 1);
  run('release', [s.cats.length], () => release(s, s.cats.length, t));
}
run('state', [true], () => visit(s, true, t));
run('photo', [1, 'sit', 'sit', 1, 0, ''], () => photo(s, 1, 'sit', 'sit', 1, 0, '', t));
run('adopt', ['cheese', 'glutton', '다시치즈'], () => adopt(s, 'cheese', 'glutton', '다시치즈', t));
run('adopt', ['black', 'calm', '둘째'], () => adopt(s, 'black', 'calm', '둘째', t));
run('release', [1], () => release(s, 1, t));
t += 60;
run('feed', [1, 'basic'], () => feed(s, 1, 'basic', t));
console.log(JSON.stringify(steps));
