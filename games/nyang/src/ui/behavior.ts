/**
 * 고양이 머리 (PRD 5장 · 7장): 할 일이 없을 때 무엇을 할지 고른다.
 * 1) 아프면 축 처져 재채기  2) 자기 밥그릇 · 물그릇 · 화장실이 필요하면 그 앞에서 야옹  3) 기분이 낮으면 등을 돌리고 식빵
 * 4) 밤에는 대부분 잔다 (10단계면 집사 옆에서, 친구가 있으면 꼭 붙어서)  5) 그 밖에는 시간대(아침 · 낮 · 저녁 · 밤)마다 다른 비율로 행동을 고른다.
 * 친밀도 단계가 오르면 새 행동이 열린다: 무릎(3) · 따라다니기(4, 바닥을 누르면) · 배 보여 주기(6) · 꾹꾹이(8) · 같이 자기(10).
 * 5단계: 놓인 가구를 실제로 쓴다 — 캣타워 꼭대기로 폴짝 · 숨숨집에 쏙(눈만 반짝) · 방석 · 쿠션 · 바구니에서 자기 · 스크래처 긁기 ·
 *   책상 위 컵 떨어뜨리기 · 꽃병 냄새. 고양이가 둘 이상이면 서로 그루밍 · 꼭 붙어 자기 · 잡기 놀이.
 * 다락방 가구: 캣휠에서 제자리 달리기 · 어항 옆에 앉아 구경 · 해먹 · 소파 · 흔들의자 · 담요 둥지에서 자기(앉는 자리 높이만큼 올려서) ·
 *   열린 트렁크에 쏙(상자처럼) · 계단 화분대 냄새. 밥그릇 · 물그릇 · 화장실은 거실에만 있어 다락방에서는 그 자리에서 조르기만 한다.
 * 처음 보는 행동은 ctx.saw 가 행동 도감(서버)에 남긴다. 지금 하는 행동(v.behavior)은 사진에 남는다.
 */
import { BEHAVIOR, CONST } from '../data/balance';
import { needs } from '../game/rules';
import { BOWL_AREA, type Act, type Spot2 } from './cat';
import { LICK_POSES, walkPose } from './catart';
import { Claims, RECENT_MS, paceOf, pickWeight } from './mind';
import { floatAt, sfx } from './common';
import { mirrorDx, mirrorFrac, sideOf } from './furn-geo';
import { clamp, sleep, type CatView, type FurnView, type RoomCtx, type TimeOfDay } from './ctx';

type Pick = { id: string; w: Record<TimeOfDay, number>; ok?: (ctx: RoomCtx, v: CatView) => boolean; run: (ctx: RoomCtx, v: CatView, t: number) => void };

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const near = (a: Spot2, b: Spot2, d = 0.05) => Math.hypot(a.x - b.x, a.y - b.y) < d;
const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)];
const pose = (v: CatView, p: Act & { kind: 'pose' }) => (v.actor.act = p);
/** 행동 시작: 도감에 남기고 지금 하는 행동으로 */
const begin = (ctx: RoomCtx, v: CatView, id: string) => {
  v.behavior = id;
  if (ctx.level(v.slot) >= (BEHAVIOR[id]?.level ?? 1)) ctx.saw(v, id);
};
/** 걸어간 뒤에 할 일 */
const onArrive = (v: CatView, fn: () => void) => {
  const a = v.actor.act;
  if (a.kind === 'walk') a.arrive = fn;
};

// ---------- 연출 잡기 (가구 쓰기 · 고양이끼리): 쓰다듬기 · 밥 주기가 끼어들면 놓아준다 ----------
const tokens = new WeakMap<CatView, number>();
let tokSeq = 0;
function hold(v: CatView, scene: 'furn' | 'social', mate: number | null = null): number {
  const k = ++tokSeq;
  // 놀아 주기 · 츄르 · 빗질 같은 돌봄 연출 중인 고양이는 잡지 않는다 (토큰만 받고 mine() 이 거짓이라 연출이 바로 손을 뗀다)
  if (v.scene && v.scene !== 'furn' && v.scene !== 'social') return k;
  tokens.set(v, k);
  v.scene = scene;
  v.mate = mate;
  // 앞 연출이 남긴 높이 · 숨기를 지운다
  Object.assign(v.actor, { lift: 0, vanish: false, forcePose: null, sink: 0 });
  return k;
}
/** 아직 이 연출이 고양이를 쥐고 있는지 */
const mine = (v: CatView, k: number) => tokens.get(v) === k && (v.scene === 'furn' || v.scene === 'social');
function release(v: CatView, k: number) {
  if (!mine(v, k)) return;
  const a = v.actor;
  v.scene = null;
  v.mate = null;
  a.forcePose = null;
  a.lift = 0;
  a.vanish = false;
  a.sink = 0;
  a.act = { kind: 'idle', until: performance.now() + 1500 + Math.random() * 2500 };
}
/** 화면 높이로 천천히 올리기 · 내리기 */
async function liftTo(v: CatView, to: number, ms: number) {
  const a = v.actor;
  const from = a.lift;
  const t0 = performance.now();
  for (;;) {
    // 가구 연출이 끝났으면 (놀아 주기 · 츄르로 데려갔으면) 더 올리지 않는다 — 떠 있는 채로 놀았다
    if (v.scene !== 'furn' && v.scene !== 'social') return;
    const k = Math.min(1, (performance.now() - t0) / ms);
    a.lift = from + (to - from) * (1 - (1 - k) * (1 - k));
    if (k >= 1) return;
    await sleep(16);
  }
}

// ---------- 가구 · 자리 예약 (mind.ts Claims): 가구 하나 · 잠자리 하나 · 창가 · 무릎 자리에 한 번에 한 마리 ----------
const claimSets = new WeakMap<RoomCtx, Claims<CatView>>();
/** 예약 열쇠가 가리키는 자리 (가구는 발 자리, 그 밖은 정해진 자리) */
/** 창 가운데 아래 바닥 x — room.ts 가 창을 방 너비 0.45 에 두고 바닥은 0.06 ~ 0.94 라 (0.45 − 0.06) / 0.88 */
const WINDOW_X = (0.45 - 0.06) / 0.88;
const KEY_SPOT: Record<string, Spot2> = { rub: { x: 0.5, y: 0.96 }, lap: { x: 0.5, y: 1.0 } };
/**
 * 지금 방의 창 (바닥 x · 창 반 너비 · 창밖 새 떼가 있나). 거실은 room.ts 의 창(가운데 0.45, 바닥 ±0.2),
 * 다락방은 박공 가운데 창(attic.ts windowAt — 새 떼 그림은 거실 창에만 있다). 다락방 창이 화면 밖이면 null
 */
function windowOf(ctx: RoomCtx): { x: number; half: number; birds: boolean } | null {
  if (ctx.place() !== 'attic') return { x: WINDOW_X, half: 0.2, birds: true };
  const w = ctx.atticWindow?.();
  return w ? { ...w, birds: false } : null;
}
const keySpot = (ctx: RoomCtx, key: string): Spot2 | undefined => {
  if (key !== 'window') return KEY_SPOT[key];
  const w = windowOf(ctx);
  return w ? { x: w.x, y: 0.03 } : undefined;
};
export function claimsOf(ctx: RoomCtx): Claims<CatView> {
  let c = claimSets.get(ctx);
  if (!c) {
    // 예약한 고양이가 연출 중이거나 그 자리 근처(가는 중이면 가는 곳)에 있으면 유지 — 다른 데로 가 버렸으면 저절로 풀린다
    c = new Claims<CatView>((v, key) => {
      if (v.scene) return true;
      const at = keySpot(ctx, key) ?? ctx.furn(key)?.at;
      if (!at) return false;
      const act = v.actor.act;
      const p = act.kind === 'walk' ? act.to : v.actor.pos;
      return Math.abs(p.x - at.x) < 0.25 && Math.abs(p.y - at.y) < 0.2;
    });
    claimSets.set(ctx, c);
  }
  return c;
}
/** 그 가구 · 자리를 v 가 쓸 수 있는지 (비었거나 v 것) */
const freeFor = (ctx: RoomCtx, v: CatView, key: string) => claimsOf(ctx).free(key, v);
/** 예약 (다른 고양이 것이면 false) */
const claim = (ctx: RoomCtx, v: CatView, key: string) => claimsOf(ctx).take(key, v);
/** 방을 옮길 때: 예약을 모두 푼다 */
export const clearClaims = (ctx: RoomCtx) => claimsOf(ctx).clear();
/** 집사 연출(놀이 상자 등)이 가구를 쓸 때 — 그 고양이 것으로 (다른 고양이 예약이면 빼앗는다) */
export function claimFor(ctx: RoomCtx, v: CatView, key: string) {
  const cl = claimsOf(ctx);
  const h = cl.holder(key);
  if (h && h !== v) cl.drop(h);
  cl.take(key, v);
}

/**
 * 잠자리 그림에서 고양이가 눕는 자리 — cx: 그림 너비에 대한 가로 자리, surf: 그림 아래에서 몸 아래쪽까지(그림 높이 비율),
 * raised: 바닥보다 높은 자리(해먹 · 소파 · 흔들의자 — 발은 가구 바로 뒤 바닥에 두고 그 높이만큼 올린다, 아니면 바닥 그 자리에 눕힌다).
 * 잠든 그림의 기준점은 몸 아래쪽 (CAT_SIZE 0.6 기준으로 맞춘 값). 잠자리마다 한 번에 한 마리.
 */
/** face: 누운 고양이가 바라보는 쪽 (1 오른쪽 · -1 왼쪽, 뒤집지 않은 그림 기준 — 흔들의자는 등받이가 오른쪽이라 왼쪽을 본다). 뒤집힌 가구면 cx · pair · face 를 거울로 */
export const BED: Record<string, { cx: number; surf: number; raised?: boolean; pair?: [number, number]; face?: 1 | -1 }> = {
  cushion: { cx: 0.5, surf: 0.36 },
  blanket_nest: { cx: 0.52, surf: 0.29 },
  yarn_basket: { cx: 0.5, surf: 0.3 },
  fish_pillow: { cx: 0.5, surf: 0.3 },
  hammock: { cx: 0.5, surf: 0.28, raised: true },
  // pair: 두 마리가 나란히 누울 수 있는 잠자리 (같이 자기) — 두 자리의 cx
  sofa: { cx: 0.5, surf: 0.36, raised: true, pair: [0.38, 0.7] },
  rocking_chair: { cx: 0.44, surf: 0.33, raised: true, face: -1 },
};
/** 빈 잠자리가 있어도 누가 자는 잠자리로 가 보는 확률 — 도착하면 자리싸움 */
const BED_CONTEST = 0.12;
/** 자리싸움에 진 고양이가 화내는 시간 (ms) */
const ANGRY_MS = 1700;
/** 잠자리 그림 속 눕는 자리 (바닥 좌표) — 높은 자리면 가구 바로 뒤 바닥 */
function bedPoint(ctx: RoomCtx, b: FurnView, cx?: number): Spot2 {
  const spec = BED[b.id];
  const r = b.el.getBoundingClientRect();
  if (!spec || !(r.width > 0)) return { x: b.at.x, y: b.at.y - (b.f.w > 1 ? 0.06 : 0.03) };
  const x = r.left + r.width * mirrorFrac(b.flip, cx ?? spec.cx);
  if (spec.raised) return { x: ctx.toFloor(x, r.bottom).x, y: b.at.y - 0.03 };
  return ctx.toFloor(x, r.bottom - r.height * spec.surf);
}
/** 잘 곳 (바닥 좌표): 놓인 잠자리 하나 (없으면 방 앞쪽 바닥) — 예약은 하지 않는다 */
export function bedSpot(ctx: RoomCtx, prefer?: FurnView): Spot2 {
  const beds = ctx.furnUse('bed');
  const b = prefer ?? (beds.length ? pick(beds) : undefined);
  return b ? bedPoint(ctx, b) : { x: 0.56, y: 0.92 };
}
/** 다른 고양이와 떨어진 바닥 자리 (잠자리가 모두 찼을 때 · 잠자리가 없을 때) */
function floorSleepSpot(ctx: RoomCtx, v: CatView): Spot2 {
  const others = ctx.views.filter((u) => u !== v && !u.actor.vanish).map((u) => (u.actor.act.kind === 'walk' ? u.actor.act.to : u.actor.pos));
  let best = { x: 0.56, y: 0.92 };
  let bestD = -1;
  for (let i = 0; i < 16; i++) {
    const p = { x: rand(0.12, 0.88), y: rand(0.55, 0.95) };
    if (onFurniture(ctx, p)) continue;
    // 거실 밥 자리(그릇 줄) 앞은 빼기 — 누운 몸이 밥그릇 · 물그릇을 덮어 누르기 힘들었다 (둘이 같이 자면 왼쪽으로 0.07 더 간다)
    if (ctx.place() === 'living' && p.x < BOWL_AREA.x1 + 0.16 && p.y > BOWL_AREA.food - 0.06) continue;
    const d = others.length ? Math.min(...others.map((o) => Math.hypot((o.x - p.x) * 1.4, o.y - p.y))) : 1;
    if (d > bestD) (best = p), (bestD = d);
  }
  return best;
}
/**
 * 잠자리 고르기: 빈 잠자리를 먼저 (nearest 면 가장 가까운 것 — 밤에 think 가 매번 불러도 이리저리 오가지 않게),
 * 가끔(BED_CONTEST) · 빈 곳이 없으면 누가 자는 잠자리. except: 방금 자리싸움에 진 잠자리 (또 가지 않는다)
 */
function chooseBed(ctx: RoomCtx, v: CatView, nearest: boolean, except?: string): FurnView | undefined {
  const cl = claimsOf(ctx);
  const beds = ctx.furnUse('bed').filter((b) => b.id !== except);
  const free = beds.filter((b) => cl.free(b.id, v));
  // 집사 연출에 잡힌 고양이 자리는 빼앗지 않는다 · 자리싸움에 진 고양이는 또 싸우러 가지 않는다
  const taken = except ? [] : beds.filter((b) => !cl.free(b.id, v) && !cl.holder(b.id)?.scene);
  const pos = v.actor.pos;
  const dist = (b: FurnView) => Math.hypot(b.at.x - pos.x, b.at.y - pos.y);
  if (free.length && (!taken.length || Math.random() > BED_CONTEST)) return nearest ? free.reduce((m, b) => (dist(b) < dist(m) ? b : m)) : pick(free);
  return taken.length ? pick(taken) : undefined;
}
/** 잠자리(또는 바닥)에 눕기 */
/** 잠자리가 없어 바닥에서 자는 자리 (밤에 다시 생각해도 그 자리에서 계속 자게) */
const floorBeds = new WeakMap<CatView, Spot2>();
function lieOn(ctx: RoomCtx, v: CatView, b: FurnView | null, at: Spot2, ms: number, pose: 'sleep' | 'knead' | 'loaf') {
  // 맨 왼쪽 · 오른쪽 칸 잠자리면 누운 몸이 방 테두리 밖으로 잘리지 않게 안쪽으로 (한 칸 잠자리 위에서 조금만 비킨다)
  at = v.actor.keepInside(at, pose);
  if (b) floorBeds.delete(v);
  else floorBeds.set(v, at);
  ctx.walkTo(v, at, { kind: 'pose', pose, until: 0, ms });
  onArrive(v, () => {
    begin(ctx, v, pose === 'sleep' ? 'sleep' : pose);
    if (pose === 'knead') v.actor.say('꾹꾹…', 1600);
    if (b) onBed(ctx, v, pose);
  });
}
/** 화내기: 화난 앉기 그림(angry) · 머리 위 💢 · 부르르 떨기 · 꼬리 탁 */
/** away: 💢 를 띄울 쪽 (1 오른쪽 · -1 왼쪽 — 상대 고양이 말풍선과 겹치지 않게 상대 반대쪽) */
function angry(ctx: RoomCtx, v: CatView, away: 1 | -1 = v.actor.facing) {
  const a = v.actor;
  const now = performance.now();
  a.act = { kind: 'hold', pose: 'angry' };
  // 머리 꼭대기는 화난 자세 기준으로 (다음 장면을 기다리지 않고)
  a.pose = 'angry';
  a.shake = now + 450;
  setTimeout(() => (a.shake = performance.now() + 350), 900);
  // 💢 는 그림 속 머리 꼭대기 오른쪽 위 (말풍선과 같은 기준 — 예전엔 입 자리에서 재어 몸 가운데쯤에 떴다)
  const h = a.headTop();
  const s = a.screen().s;
  floatAt(ctx.room, h.x + 60 * s * away, h.y - 12, ANGER_SVG, 'float anger');
  setTimeout(() => floatAt(ctx.room, a.screen().x + 150 * s * a.facing, a.screen().y - 40 * s, '탁!', 'float tail-tap'), 600);
  sfx('nyangMeow', { rate: 0.75, volume: 0.6 });
}
/** 💢 (코드 그림 — 분홍 --pink, 외곽선 --outline) */
const ANGER_SVG = `<svg viewBox="0 0 40 40" width="34" height="34" aria-hidden="true"><g fill="none" stroke-linecap="round">
  <g stroke="var(--outline)" stroke-width="9"><path d="M6 15 Q15 15 15 6"/><path d="M25 6 Q25 15 34 15"/><path d="M34 25 Q25 25 25 34"/><path d="M15 34 Q15 25 6 25"/></g>
  <g stroke="var(--pink)" stroke-width="5"><path d="M6 15 Q15 15 15 6"/><path d="M25 6 Q25 15 34 15"/><path d="M34 25 Q25 25 25 34"/><path d="M15 34 Q15 25 6 25"/></g></g></svg>`;
/**
 * 자러 가기: 빈 잠자리면 예약하고 눕는다. 누가 자는 잠자리면 앞까지 가서(겹치지 않게) 도착하자마자 자리싸움 — 둘 중 하나(50:50)만 남고,
 * 진 쪽은 화를 내고(💢) 기지개를 켠 뒤 다른 빈 잠자리(없으면 다른 고양이와 떨어진 바닥)로 간다. 이긴 새 고양이는 진 쪽이 비킨 뒤에 눕는다.
 */
export function goSleep(ctx: RoomCtx, v: CatView, o: { nearest?: boolean; except?: string; ms?: number; pose?: 'sleep' | 'knead' | 'loaf'; bed?: string } = {}) {
  const cl = claimsOf(ctx);
  const ms = o.ms ?? rand(12000, 22000);
  const pose = o.pose ?? 'sleep';
  // 자지 않고 쉬기(loaf) · 꾹꾹이는 빈 잠자리만 (자리싸움은 자러 갈 때만). bed: 개발용 — 그 잠자리로
  const b = o.bed ? ctx.furn(o.bed) : pose === 'sleep' ? chooseBed(ctx, v, !!o.nearest, o.except) : ctx.furnUse('bed').find((x) => cl.free(x.id, v));
  if (!b && pose !== 'sleep') return;
  if (!b) {
    cl.drop(v);
    return lieOn(ctx, v, null, floorSleepSpot(ctx, v), ms, pose);
  }
  const at = bedPoint(ctx, b);
  if (cl.take(b.id, v)) return lieOn(ctx, v, b, at, ms, pose);
  cl.drop(v);
  // 잠자리 옆 앞쪽에서 (바로 앞이면 잠자리 위 고양이(가구보다 앞에 그린다)에 가려져 '내 자리다옹!' 이 남의 머리 위처럼 보였다)
  const side = v.actor.pos.x < at.x ? -1 : 1;
  const sx = at.x + side * (0.1 + b.f.w * 0.05);
  ctx.walkTo(v, { x: clamp(sx < 0.05 || sx > 0.95 ? at.x - side * (0.1 + b.f.w * 0.05) : sx, 0.03, 0.97), y: clamp(at.y + 0.08, 0, 1) }, { kind: 'hold', pose: 'sit' });
  onArrive(v, () => {
    const h = cl.holder(b.id);
    // 그 사이 자리 주인이 집사 연출에 잡혀 갔으면 싸우지 않고 다른 데로
    if (h && h.scene) return goSleep(ctx, v, { except: b.id, ms, pose });
    const r = cl.contest(b.id, v, Math.random());
    if (!r.loser) return lieOn(ctx, v, b, at, ms, pose);
    const loser = r.loser;
    // 진 쪽이 자던 고양이면 화내는 동안은 잠자리 위 그대로 (lift · bedLift 유지 — 걸어 나가면 내려온다)
    loser.behavior = 'sit'; // 사진 · 도감에 남는 행동 id (화난 자세는 화면 전용)
    const winner = r.winner;
    angry(ctx, loser, loser.actor.pos.x < winner.actor.pos.x ? -1 : 1);
    if (loser !== v) v.actor.say('내 자리다옹!', 1400);
    // 진 쪽: 화내고 → 기지개 → 다른 잠자리로 (그 사이 연출에 잡혀 갔으면 그대로 둔다)
    setTimeout(() => {
      if (loser.scene || loser.actor.act.kind !== 'hold') return;
      loser.actor.act = { kind: 'hold', pose: 'stretch' };
      setTimeout(() => {
        if (loser.scene || loser.actor.act.kind !== 'hold') return;
        goSleep(ctx, loser, { except: b.id, ms, pose });
      }, 700);
    }, ANGRY_MS);
    // 이긴 새 고양이: 진 쪽이 비킨 뒤에 눕는다
    if (loser !== v)
      setTimeout(() => {
        if (v.scene || v.actor.act.kind !== 'hold' || !cl.free(b.id, v)) return;
        lieOn(ctx, v, b, at, ms, pose);
      }, ANGRY_MS + 1300);
  });
}
/** 잠자리 가구 위에 누웠으면 가구보다 앞에 그리고, 높은 자리(해먹 · 소파 · 흔들의자)면 그림 속 눕는 면까지 올린다 */
/** pose: 막 누운 자세 (lieOn 에서만 — think 가 부를 때는 아직 이전 자세라 넘기지 않는다) */
function onBed(ctx: RoomCtx, v: CatView, pose?: 'sleep' | 'knead' | 'loaf') {
  const a = v.actor;
  const p = a.pos;
  const b = ctx.furnUse('bed').find((x) => {
    const q = bedPoint(ctx, x);
    return Math.abs(q.x - p.x) < 0.06 + x.f.w / 16 && Math.abs(q.y - p.y) < 0.06;
  });
  // 다른 고양이 잠자리면 올라가지 않는다
  if (!b || !claim(ctx, v, b.id)) return;
  seatOn(ctx, v, b, pose);
}
/** 잠자리 위에 놓기: 가구보다 앞에, 높은 자리(해먹 · 소파 · 흔들의자)면 그림 속 눕는 면까지 올린다 (예약은 하지 않는다) */
function seatOn(ctx: RoomCtx, v: CatView, b: FurnView, pose?: 'sleep' | 'knead' | 'loaf') {
  const a = v.actor;
  a.bedLift = 60;
  const spec = BED[b.id];
  if (spec?.face) a.facing = (b.flip ? -spec.face : spec.face) as 1 | -1;
  if (!spec?.raised) return;
  // 발(바닥) 화면 높이 → 그림 속 눕는 면 높이 (다음 think · 걷기가 lift 를 0 으로 되돌린다)
  const r = b.el.getBoundingClientRect();
  const foot = ctx.room.getBoundingClientRect().top + a.screen().y;
  // 해먹의 surf 는 잠든 그림 기준 — 식빵 · 꾹꾹이는 몸 아래가 천을 뚫고 틀까지 내려와서 조금 더 올린다
  const extra = b.id === 'hammock' && (pose === 'loaf' || pose === 'knead') ? 35 * a.screen().s : 0; // 그림 35px ≈ 폰 화면 9px
  a.lift = Math.max(0, foot - (r.bottom - r.height * spec.surf)) + extra;
}
export const LAP: Spot2 = KEY_SPOT.lap;
/** 쏙 들어가는 상자 (장난감 상자 · 열린 트렁크) — 지금 방에 놓인 것 */
export const boxFurn = (ctx: RoomCtx): FurnView | undefined => ctx.furn('box') ?? ctx.furnUse('box')[0];
/** v 가 들어갈 수 있는 상자 (치워지지 않았고 다른 고양이가 쓰지 않는 것 — 상자 · 트렁크) */
const freeBox = (ctx: RoomCtx, v: CatView): FurnView | undefined =>
  ctx.furnUse('box').find((b) => !b.el.classList.contains('away') && freeFor(ctx, v, b.id));
const boxSpotOf = (b: FurnView): Spot2 => ({ x: b.at.x, y: b.at.y - boxIn(b).dy });
/**
 * 상자 안 자리: dy 발 자리에서 뒤로 (발이 상자 그림 아래 끝보다 위 — 상자 밑으로 발이 삐져나오지 않게),
 * sit · loaf 가라앉는 정도 (boxSink 비율 — 머리 · 어깨가 앞판 위로 보이게. room.ts 가 앞판(front)을 고양이 앞에 둔다)
 */
const BOX_IN: Record<string, { dy: number; sit: number; loaf: number }> = {
  box: { dy: 0.06, sit: 0.18, loaf: 0.1 },
  // loaf 0 이면 앞판(front)이 켜지지 않아 식빵 몸이 트렁크 앞판 위로 떠 보였다
  trunk: { dy: 0.08, sit: 0.05, loaf: 0.04 },
};
const boxIn = (b: FurnView | undefined) => BOX_IN[b?.id ?? 'box'] ?? BOX_IN.box;
export const BOX_SPOT = (ctx: RoomCtx): Spot2 | null => {
  const b = boxFurn(ctx);
  return b ? { x: b.at.x, y: b.at.y - boxIn(b).dy } : null;
};

function hearts(ctx: RoomCtx, v: CatView, n = 3) {
  for (let i = 0; i < n; i++)
    setTimeout(() => {
      const p = v.actor.heartPoint();
      floatAt(ctx.room, p.x, p.y, '♥', 'float heart small');
    }, i * 260);
}

/** 가구 · 그릇 · 화장실 발자리이거나 밥 자리 앞이라 머물지 않는 곳인지 (ctx.freeFloor) */
const onFurniture = (ctx: RoomCtx, p: Spot2) => !ctx.freeFloor(p);
/** 가구 · 그릇 · 화장실 발자리와 밥 자리 앞(ctx.freeFloor)을 피한 바닥 아무 곳 (20번 다시 골라 보고, 안 되면 마지막 것) — 다른 화면(들어올 때 자리)도 쓴다 */
export function freeSpot(ctx: RoomCtx, x0: number, x1: number, y0: number, y1: number): Spot2 {
  let p = { x: rand(x0, x1), y: rand(y0, y1) };
  for (let i = 0; i < 20 && onFurniture(ctx, p); i++) p = { x: rand(x0, x1), y: rand(y0, y1) };
  return p;
}
/**
 * 가구 옆에 앉는 자리 (뒤집지 않으면 왼쪽, 뒤집으면 오른쪽 — 그쪽이 방 끝이면 반대쪽).
 * 그 자리에 다른 가구가 있으면 반대쪽, 그래도 막히면 예전처럼 바짝 붙어(0.08) 선다.
 */
function besideSpot(ctx: RoomCtx, f: FurnView, gap: number, dy: number): { side: 1 | -1; at: Spot2 } {
  const s0 = sideOf(f.at.x, gap, 1, f.flip);
  // y 도 방 안으로 (방 맨 앞 가구 옆이면 바닥 밖으로 나갔다)
  const spot = (side: 1 | -1, g: number) => ({ side, at: { x: clamp(f.at.x - g * side, 0.03, 0.97), y: clamp(f.at.y + dy, 0, 1) } });
  for (const c of [spot(s0, gap), spot(-s0 as 1 | -1, gap)]) if (c.at.x > 0.03 && c.at.x < 0.97 && ctx.freeFloor(c.at)) return c;
  return spot(s0, 0.08);
}
/**
 * 창 아래 바닥 자리: 창 가운데 아래부터 양옆으로 — 그 칸에 가구가 있으면 옆 칸, 다 막혔으면 없음 (창가 행동을 하지 않는다).
 * (예전엔 늘 x 0.5 로 가서, 거기 가구가 있으면 길 찾기가 밀어낸 엉뚱한 자리에서 "짹짹…?" 했다)
 */
function windowSpot(ctx: RoomCtx): Spot2 | null {
  // 창 너비 안에서만, 가운데부터 양옆으로 (거실: 방 너비 최대 0.36 = 바닥 ±0.2 → 0 · ±0.08 · ±0.15)
  const w = windowOf(ctx);
  if (!w) return null;
  for (const k of [0, -0.4, 0.4, -0.75, 0.75]) {
    const p = { x: w.x + k * w.half, y: 0.03 };
    if (ctx.freeFloor(p)) return p;
  }
  return null;
}
/** 화장실 앞에서 기다리는 자리: 고양이마다 다른 자리 (여럿이 한 점에 겹치지 않게) — 가구가 없는 곳만 */
function litterWaitSpot(ctx: RoomCtx, v: CatView, at: Spot2): Spot2 {
  const i = Math.max(0, ctx.views.indexOf(v));
  // 화장실 바로 앞(0, +0.14)은 빼고 (누르는 화장실 · ! 를 가렸다), 후보끼리 0.14 이상 떨어지게 (4마리가 겹쳤다)
  const cands = [[0.2, 0.06], [-0.16, 0.12], [0.36, 0.12], [0.14, 0.22], [-0.24, 0.24], [0.32, 0.28], [0, 0.3]]
    .map(([dx, dy]) => ({ x: clamp(at.x + dx, 0.04, 0.96), y: clamp(at.y + dy, 0, 1) }))
    .filter((p) => ctx.freeFloor(p));
  return cands.length ? cands[i % cands.length] : { x: clamp(at.x + 0.2, 0.04, 0.96), y: clamp(at.y + 0.08, 0, 1) };
}
/**
 * 밥 자리 오른쪽에서 그릇을 보고 조르는 자리 (그릇 앞을 막지 않게 — 그릇 · 물그릇을 누르기 힘들었다).
 * 고양이마다 조금씩 비켜 선다 (여러 마리가 한꺼번에 배고파도 겹치지 않게).
 */
export function bowlBegSpot(ctx: RoomCtx, v: CatView, row: number): Spot2 {
  const i = Math.max(0, ctx.views.indexOf(v));
  // 밥 자리 오른쪽 자리 후보 (가로 3 × 세로 3) 중 가구 · 화장실이 없는 칸에서 고양이 순서대로
  const spots: Spot2[] = [];
  for (let k = 0; k < 9; k++) {
    const p = { x: clamp(BOWL_AREA.x1 + 0.14 + (k % 3) * 0.15, 0.03, 0.97), y: clamp(row + 0.02 + (Math.floor(k / 3) - (row > 0.7 ? 1 : 0)) * 0.12, 0.05, 1) };
    if (ctx.freeFloor(p)) spots.push(p);
  }
  return spots.length ? spots[i % spots.length] : { x: clamp(BOWL_AREA.x1 + 0.14 + (i % 2) * 0.15, 0.03, 0.97), y: clamp(row + 0.02, 0, 1) };
}

const PICKS: Pick[] = [
  {
    id: 'wander', w: { morning: 4, day: 3, dusk: 4, night: 1 },
    run: (ctx, v) => {
      begin(ctx, v, 'walk');
      ctx.walkTo(v, freeSpot(ctx, 0.08, 0.92, 0.3, 0.95));
    },
  },
  {
    id: 'loaf', w: { morning: 2, day: 4, dusk: 2, night: 1 },
    run: (ctx, v, t) => {
      const rug = ctx.furnUse('rug').find((x) => freeFor(ctx, v, x.id));
      if (rug && Math.random() < 0.5 && claim(ctx, v, rug.id)) {
        // 러그 위에서 식빵
        // 러그 그림 가운데쯤 (예전: 러그 발 자리 = 그림 아래 끝이라 러그 앞 바닥에 앉았다)
        const rr = rug.el.getBoundingClientRect();
        const at = rr.width > 0 ? ctx.toFloor(rr.left + rr.width * rand(0.4, 0.6), rr.bottom - rr.height * 0.45) : { x: rug.at.x, y: rug.at.y - 0.02 };
        ctx.walkTo(v, at, { kind: 'pose', pose: 'loaf', until: 0, ms: rand(7000, 14000) });
        return onArrive(v, () => begin(ctx, v, 'loaf'));
      }
      begin(ctx, v, 'loaf');
      pose(v, { kind: 'pose', pose: 'loaf', until: t + rand(7000, 15000) });
    },
  },
  {
    id: 'window', w: { morning: 3, day: 2, dusk: 3, night: 0.3 },
    ok: (ctx, v) => freeFor(ctx, v, 'window') && !!windowSpot(ctx),
    run: (ctx, v) => {
      claim(ctx, v, 'window');
      const w = windowOf(ctx) ?? { x: WINDOW_X, half: 0.2, birds: false };
      const at = windowSpot(ctx) ?? { x: w.x, y: 0.03 };
      // 창 가운데 쪽을 본다 (창 오른쪽에 앉으면 왼쪽을 보고)
      const face = at.x > w.x + 0.01 ? -1 : 1;
      ctx.walkTo(v, at, { kind: 'pose', pose: 'sit', until: 0, ms: 6500, face });
      onArrive(v, () => {
        begin(ctx, v, 'window');
        // 새 떼는 거실 창에만 (다락방 창은 하늘만 보인다)
        if (w.birds) ctx.room.classList.add('birds');
        setTimeout(() => v.actor.say(w.birds ? '짹짹…?' : '구름이다…', 1800), 700);
        setTimeout(() => (v.actor.facing = -face as 1 | -1), 2600);
        if (w.birds) setTimeout(() => ctx.room.classList.remove('birds'), 6000);
      });
    },
  },
  {
    id: 'zoomies', w: { morning: 1, day: 1, dusk: 3, night: 0.3 },
    run: (ctx, v) => {
      begin(ctx, v, 'zoomies');
      v.actor.say('우다다!', 1200);
      let act: Act | undefined;
      for (let i = 0; i < 4; i++) act = { kind: 'walk', to: freeSpot(ctx, 0.06, 0.94, 0.25, 0.98), speed: 460, then: act };
      v.actor.act = act!;
    },
  },
  {
    id: 'stretch', w: { morning: 3, day: 1, dusk: 1, night: 0.5 },
    run: (ctx, v, t) => {
      begin(ctx, v, 'stretch');
      pose(v, { kind: 'pose', pose: 'stretch', until: t + 2000 });
    },
  },
  {
    // 책상 위 컵 떨어뜨리기
    id: 'knock', w: { morning: 1, day: 1.5, dusk: 1.5, night: 0.3 },
    ok: (ctx, v) => !!ctx.furn('desk') && !ctx.furn('desk')!.el.classList.contains('knocked') && freeFor(ctx, v, 'desk'),
    run: (ctx, v) => {
      const tb = ctx.furn('desk')!;
      claim(ctx, v, 'desk');
      // 컵이 놓인 쪽(뒤집지 않은 책상은 오른쪽)에 앉는다 — 그쪽이 방 끝이면 반대쪽. s: 1 = 책상 왼쪽에서 오른쪽을 본다
      const s = sideOf(tb.at.x, 0.15, -1, tb.flip);
      const side = -s;
      ctx.walkTo(v, { x: clamp(tb.at.x - 0.15 * s, 0.03, 0.97), y: tb.at.y + 0.02 }, { kind: 'pose', pose: 'sit', until: 0, ms: 1400, face: s });
      onArrive(v, () => {
        begin(ctx, v, 'knock');
        const act0 = v.actor.act;
        setTimeout(() => {
          // 그사이 밥 · 놀이 · 쓰다듬기 · 방 옮기기로 다른 일을 하면 덮어쓰지 않는다
          if (ctx.furn('desk') !== tb || v.scene || v.behavior !== 'knock' || v.actor.act !== act0) return;
          v.actor.act = { kind: 'pose', pose: 'pounce', until: performance.now() + 700, face: side > 0 ? -1 : 1 };
          tb.el.classList.toggle('flip', side < 0);
          tb.el.classList.add('knocked');
          sfx('nyangDrop', { rate: 1.4 });
          v.actor.say('툭', 1000);
          setTimeout(() => tb.el.classList.remove('knocked'), 8100);
        }, 900);
      });
    },
  },
  {
    id: 'rub', w: { morning: 2, day: 1.5, dusk: 1.5, night: 0.5 },
    ok: (ctx, v) => freeFor(ctx, v, 'rub') && freeFor(ctx, v, 'lap'),
    run: (ctx, v) => {
      claim(ctx, v, 'rub');
      const y = 0.96;
      let act: Act = { kind: 'pose', pose: 'blink', until: 0, ms: 1500 };
      for (let i = 0; i < 3; i++) act = { kind: 'walk', to: { x: i % 2 ? 0.44 : 0.56, y }, speed: 80, then: act };
      ctx.walkTo(v, { x: 0.5, y }, act);
      onArrive(v, () => {
        begin(ctx, v, 'rub');
        v.actor.say('부비부비', 1500);
        hearts(ctx, v, 4);
        sfx('nyangPurr', { volume: 0.6 });
      });
    },
  },
  {
    id: 'box', w: { morning: 1, day: 2, dusk: 1, night: 0.5 },
    ok: (ctx, v) => !!freeBox(ctx, v),
    run: (ctx, v) => {
      const bx = freeBox(ctx, v)!;
      claim(ctx, v, bx.id);
      ctx.walkTo(v, boxSpotOf(bx), { kind: 'pose', pose: 'sit', until: 0, ms: rand(8000, 14000), face: 1 });
      onArrive(v, () => {
        begin(ctx, v, 'box');
        v.actor.sink = boxSink(v) * boxIn(bx).sit;
      });
    },
  },
  {
    // 방석 · 쿠션 · 바구니에서 낮잠
    id: 'nap', w: { morning: 0.5, day: 3, dusk: 1, night: 0 },
    run: (ctx, v) => goSleep(ctx, v),
  },
  {
    id: 'lap', w: { morning: 1, day: 2, dusk: 2, night: 1 }, ok: (ctx, v) => ctx.level(v.slot) >= BEHAVIOR.lap.level && freeFor(ctx, v, 'lap') && freeFor(ctx, v, 'rub'),
    run: (ctx, v) => {
      claim(ctx, v, 'lap');
      ctx.walkTo(v, LAP, { kind: 'pose', pose: 'loaf', until: 0, ms: rand(9000, 15000) });
      onArrive(v, () => {
        begin(ctx, v, 'lap');
        v.actor.say('(무릎 위) 골골…', 2200);
        sfx('nyangPurr', { volume: 0.6 });
        hearts(ctx, v);
      });
    },
  },
  {
    id: 'belly', w: { morning: 1, day: 2, dusk: 1, night: 0.5 }, ok: (ctx, v) => ctx.level(v.slot) >= BEHAVIOR.belly.level,
    run: (ctx, v, t) => {
      begin(ctx, v, 'belly');
      pose(v, { kind: 'pose', pose: 'belly', until: t + rand(6000, 10000) });
      setTimeout(() => v.actor.say('냐앙~', 1400), 500);
    },
  },
  {
    id: 'knead', w: { morning: 1, day: 1, dusk: 1, night: 1 },
    ok: (ctx, v) => ctx.level(v.slot) >= BEHAVIOR.knead.level && ctx.furnUse('bed').some((b) => freeFor(ctx, v, b.id)),
    run: (ctx, v) => goSleep(ctx, v, { ms: 6500, pose: 'knead' }),
  },
  {
    // 잠자리(흔들의자 · 소파 · 해먹 · 방석 …)에 올라가 느긋하게 식빵 — 얌전이가 좋아한다
    id: 'rest', w: { morning: 0.6, day: 0.8, dusk: 0.8, night: 0.2 },
    ok: (ctx, v) => ctx.furnUse('bed').some((b) => freeFor(ctx, v, b.id)),
    run: (ctx, v) => goSleep(ctx, v, { ms: rand(8000, 14000), pose: 'loaf' }),
  },
  {
    // 밥그릇 근처를 서성이다 조르기 — 먹보가 좋아한다 (거실에만 그릇이 있다)
    id: 'beg', w: { morning: 0.5, day: 0.4, dusk: 0.5, night: 0.1 },
    ok: (ctx) => ctx.place() === 'living',
    run: (ctx, v) => {
      const bw = ctx.bowl(v.slot).food;
      ctx.walkTo(v, bowlBegSpot(ctx, v, bw.at.y), { kind: 'pose', pose: 'beg', until: 0, ms: rand(2500, 4000), face: -1 });
      onArrive(v, () => {
        begin(ctx, v, 'sit');
        v.actor.say(pick(['밥…?', '간식 없냥?', '(그릇 쳐다보기)']), 1600);
      });
    },
  },
  // ---------- 5단계: 가구 쓰기 ----------
  {
    id: 'tower', w: { morning: 2, day: 2.5, dusk: 2.5, night: 0.4 },
    ok: (ctx, v) => !!ctx.furn('cat_tower') && freeFor(ctx, v, 'cat_tower'),
    run: (ctx, v) => {
      const tw = ctx.furn('cat_tower')!;
      claim(ctx, v, tw.id);
      ctx.walkTo(v, { x: tw.at.x + mirrorDx(tw.flip, -0.01), y: tw.at.y + 0.012 }, { kind: 'hold', pose: 'sit' });
      onArrive(v, () => void climbTower(ctx, v, tw));
    },
  },
  {
    id: 'hide', w: { morning: 1, day: 2, dusk: 1.5, night: 0.6 },
    ok: (ctx, v) => !!ctx.furn('hideaway') && freeFor(ctx, v, 'hideaway'),
    run: (ctx, v) => {
      const hd = ctx.furn('hideaway')!;
      claim(ctx, v, hd.id);
      // 숨숨집 구멍(그림 왼쪽 — 뒤집으면 오른쪽) 앞
      ctx.walkTo(v, { x: hd.at.x + mirrorDx(hd.flip, -0.02), y: hd.at.y + 0.01 }, { kind: 'hold', pose: 'loaf' });
      onArrive(v, () => void hideIn(ctx, v, hd));
    },
  },
  {
    id: 'scratch', w: { morning: 2, day: 1, dusk: 2, night: 0.3 },
    ok: (ctx, v) => !!ctx.furn('scratcher') && freeFor(ctx, v, 'scratcher'),
    run: (ctx, v) => {
      const sc = ctx.furn('scratcher')!;
      claim(ctx, v, sc.id);
      // 장난감 공이 달린 반대쪽(뒤집지 않으면 왼쪽)에 서서 긁는다 — 그쪽이 방 끝이면 반대쪽 (방 밖에 서지 않게)
      // 0.125: 기지개 앞발 끝이 기둥에 닿는 거리 (0.075 일 때는 머리가 기둥을 가리고 받침 너머 바닥을 짚었다)
      const side = sideOf(sc.at.x, 0.125, 1, sc.flip);
      ctx.walkTo(v, { x: clamp(sc.at.x - 0.125 * side, 0.03, 0.97), y: sc.at.y + 0.012 }, { kind: 'hold', pose: 'sit' });
      onArrive(v, () => void scratchPost(ctx, v, sc, side as 1 | -1));
    },
  },
  {
    // 꽃병 냄새 (꽃을 꽂아 두었을 때) · 계단 화분대 냄새
    id: 'sniff', w: { morning: 1.2, day: 1, dusk: 1, night: 0.2 },
    ok: (ctx, v) => sniffables(ctx, v).length > 0,
    run: (ctx, v) => {
      const vs = pick(sniffables(ctx, v));
      claim(ctx, v, vs.id);
      // 뒤집지 않으면 왼쪽(화분대는 낮은 계단 쪽)에서, 뒤집으면 오른쪽에서 — 그쪽이 방 끝이면 반대쪽
      // 앉은 고양이 반폭(≈0.115)보다 멀리 — 0.08 일 때는 꽃병 · 화분대 앞에 앉아 가렸다 (화분대는 그림이 넓어 더)
      const { side, at } = besideSpot(ctx, vs, vs.id === 'plant_stand' ? 0.18 : 0.16, 0.01);
      ctx.walkTo(v, at, { kind: 'pose', pose: 'sit', until: 0, ms: 3200, face: side as 1 | -1 });
      onArrive(v, () => {
        begin(ctx, v, 'sit');
        v.actor.say(pick(['킁킁… 꽃냄새', '좋은 냄새다옹', '킁킁']), 1800);
      });
    },
  },
  // ---------- 다락방 가구 ----------
  {
    // 캣휠: 안에 올라가 제자리에서 달린다
    id: 'wheel', w: { morning: 1.5, day: 2, dusk: 2.5, night: 0.3 },
    ok: (ctx, v) => ctx.furnUse('wheel').some((x) => freeFor(ctx, v, x.id)),
    run: (ctx, v) => {
      const wh = ctx.furnUse('wheel').find((x) => freeFor(ctx, v, x.id))!;
      claim(ctx, v, wh.id);
      ctx.walkTo(v, { x: wh.at.x, y: wh.at.y + 0.012 }, { kind: 'hold', pose: 'sit' });
      onArrive(v, () => void runWheel(ctx, v, wh));
    },
  },
  {
    // 어항: 옆에 앉아 물고기 구경 (가끔 앞발로 톡)
    id: 'fish', w: { morning: 1.5, day: 1.5, dusk: 1.2, night: 0.3 },
    ok: (ctx, v) => ctx.furnUse('watch').some((x) => freeFor(ctx, v, x.id)),
    run: (ctx, v) => {
      const fb = ctx.furnUse('watch').find((x) => freeFor(ctx, v, x.id))!;
      claim(ctx, v, fb.id);
      // 뒤집지 않으면 어항 왼쪽에서, 뒤집으면 오른쪽에서 본다 — 그쪽이 방 끝이면 반대쪽
      const { side, at } = besideSpot(ctx, fb, 0.16, 0.012);
      ctx.walkTo(v, at, { kind: 'pose', pose: 'sit', until: 0, ms: 6500, face: side as 1 | -1 });
      onArrive(v, () => {
        begin(ctx, v, 'fish');
        v.actor.say(pick(['뻐끔뻐끔…', '물고기다옹!', '(초롱초롱)']), 1800);
        const act0 = v.actor.act;
        setTimeout(() => {
          if (v.scene || v.behavior !== 'fish' || v.actor.act !== act0 || ctx.furn(fb.id) !== fb) return;
          v.actor.act = { kind: 'pose', pose: 'pounce', until: performance.now() + 800, face: side as 1 | -1 };
          fb.el.classList.add('tapped');
          setTimeout(() => fb.el.classList.remove('tapped'), 700);
        }, 3200);
      });
    },
  },
];

/** 캣휠: 휠 안 바닥으로 폴짝 → 걷기 칸을 돌려 제자리 달리기 (휠이 흔들린다) → 내려온다 */
async function runWheel(ctx: RoomCtx, v: CatView, wh: FurnView) {
  const k = hold(v, 'furn');
  const a = v.actor;
  begin(ctx, v, 'wheel');
  const h = wh.el.getBoundingClientRect().height;
  a.act = { kind: 'hold', pose: 'jump' };
  await liftTo(v, h * 0.2, 260);
  if (!mine(v, k)) return;
  a.act = { kind: 'hold', pose: 'sit' };
  a.facing = Math.random() < 0.5 ? 1 : -1;
  a.bedLift = 60;
  wh.el.classList.add('spinning');
  const until = performance.now() + rand(5000, 9000);
  let i = 0;
  while (performance.now() < until && mine(v, k) && ctx.furnUse('wheel')[0] === wh) {
    a.forcePose = walkPose(i++);
    await sleep(65);
  }
  a.forcePose = null;
  wh.el.classList.remove('spinning');
  if (!mine(v, k)) {
    a.bedLift = 0;
    return;
  }
  a.say(pick(['헥헥… 신난다옹', '한 바퀴 더!', '우다다다']), 1400);
  a.act = { kind: 'hold', pose: 'jump' };
  await liftTo(v, 0, 260);
  a.bedLift = 0;
  release(v, k);
}

/** 냄새 맡을 것 (꽃을 꽂은 꽃병 · 계단 화분대) 중 비어 있는 것 */
const sniffables = (ctx: RoomCtx, v: CatView) =>
  [ctx.state().profile.layout.vase ? ctx.furn('vase') : undefined, ctx.furn('plant_stand')].filter((x): x is FurnView => !!x && freeFor(ctx, v, x.id));

/** 캣타워: 두 번 폴짝 뛰어 꼭대기 방석에 앉았다가 내려온다 */
async function climbTower(ctx: RoomCtx, v: CatView, tw: FurnView) {
  const k = hold(v, 'furn');
  const a = v.actor;
  begin(ctx, v, 'tower');
  const h = tw.el.getBoundingClientRect().height;
  a.facing = Math.random() < 0.5 ? 1 : -1;
  a.act = { kind: 'hold', pose: 'jump' };
  sfx('click', { rate: 1.6, volume: 0.5 });
  // 그림(furniture-cat-tower) 발판 높이: 가운데 둥근 발판 ≈ 0.6, 꼭대기 방석 ≈ 0.88 (바닥에서 그림 높이 비율)
  await liftTo(v, h * 0.6, 300);
  if (!mine(v, k)) return;
  a.act = { kind: 'hold', pose: 'sit' };
  await sleep(500);
  if (!mine(v, k)) return;
  a.act = { kind: 'hold', pose: 'jump' };
  await liftTo(v, h * 0.88, 300);
  if (!mine(v, k)) return;
  a.act = { kind: 'hold', pose: Math.random() < 0.5 ? 'loaf' : 'sit' };
  a.say(pick(['높다옹!', '여기가 내 자리', '다 보인다옹']), 1800);
  await sleep(rand(8000, 15000));
  if (!mine(v, k) || ctx.furn('cat_tower') !== tw) return release(v, k);
  a.act = { kind: 'hold', pose: 'jump' };
  await liftTo(v, 0, 420);
  release(v, k);
}
/** 숨숨집: 쏙 들어가 구멍으로 눈만 반짝 → 잠시 뒤 나온다 */
async function hideIn(ctx: RoomCtx, v: CatView, hd: FurnView) {
  const k = hold(v, 'furn');
  begin(ctx, v, 'hide');
  v.actor.vanish = true;
  hd.el.classList.add('occupied');
  sfx('click', { rate: 0.8, volume: 0.4 });
  const r = hd.el.getBoundingClientRect();
  const rr = ctx.room.getBoundingClientRect();
  setTimeout(() => floatAt(ctx.room, r.left - rr.left + r.width * mirrorFrac(hd.flip, 0.42), r.top - rr.top + r.height * 0.1, '…', 'float heart small'), 1500);
  // 놀아 주기 등으로 데려가면 바로 구멍의 눈을 끈다 (고양이가 둘로 보였다)
  const until = performance.now() + rand(8000, 14000);
  while (performance.now() < until && mine(v, k)) await sleep(250);
  hd.el.classList.remove('occupied');
  if (!mine(v, k)) {
    v.actor.vanish = false;
    return;
  }
  v.actor.vanish = false;
  release(v, k);
  ctx.walkTo(v, { x: v.actor.pos.x, y: clamp(v.actor.pos.y + 0.14, 0, 1) }, { kind: 'pose', pose: 'stretch', until: 0, ms: 1500 });
}
/** 스크래처: 일어서서 북북 긁기 */
async function scratchPost(ctx: RoomCtx, v: CatView, sc: FurnView, side: 1 | -1) {
  const k = hold(v, 'furn');
  const a = v.actor;
  begin(ctx, v, 'scratch');
  a.facing = side;
  a.act = { kind: 'hold', pose: 'stretch' };
  sc.el.classList.add('scratching');
  const r = sc.el.getBoundingClientRect();
  const rr = ctx.room.getBoundingClientRect();
  for (let i = 0; i < 6 && mine(v, k); i++) {
    a.shake = performance.now() + 200;
    if (i % 2 === 0) floatAt(ctx.room, r.left - rr.left + r.width * 0.5 + rand(-8, 8), r.top - rr.top + r.height * rand(0.3, 0.6), '///', 'float scratch');
    sfx('nyangScoop', { rate: 1.7, volume: 0.35 });
    await sleep(420);
  }
  sc.el.classList.remove('scratching');
  if (!mine(v, k)) return;
  a.say('시원하다옹', 1300);
  release(v, k);
}

// ---------- 5단계: 고양이끼리 ----------
function partnerOf(ctx: RoomCtx, v: CatView): CatView | null {
  const list = ctx.views.filter((u) => u !== v && !u.scene && !u.actor.vanish && !ctx.levels(u.slot).sick && u.actor.act.kind !== 'pet');
  return list.length ? pick(list) : null;
}
async function waitStill(vs: CatView[], ks: number[], ms = 12000) {
  const t0 = performance.now();
  while (performance.now() - t0 < ms) {
    if (vs.some((v, i) => !mine(v, ks[i]))) return false;
    if (vs.every((v) => v.actor.act.kind !== 'walk')) return true;
    await sleep(60);
  }
  return false;
}
/** 서로 그루밍: 한 마리가 다가가 혀로 핥아 주고, 받는 고양이는 눈을 감고 골골 */
async function groom(ctx: RoomCtx, v: CatView, u: CatView) {
  const kv = hold(v, 'social', u.slot);
  const ku = hold(u, 'social', v.slot);
  begin(ctx, v, 'groom');
  begin(ctx, u, 'groom');
  u.actor.act = { kind: 'hold', pose: 'loaf' };
  const side = v.actor.pos.x < u.actor.pos.x ? -1 : 1;
  const to = { x: clamp(u.actor.pos.x + side * 0.11, 0.04, 0.96), y: clamp(u.actor.pos.y + 0.006, 0, 1) };
  if (Math.abs(to.x - u.actor.pos.x) < 0.08) to.x = clamp(u.actor.pos.x - side * 0.11, 0.04, 0.96);
  ctx.walkTo(v, to, { kind: 'hold', pose: 'sit' });
  if (!(await waitStill([v, u], [kv, ku]))) return (release(v, kv), release(u, ku));
  v.actor.facing = u.actor.pos.x > v.actor.pos.x ? 1 : -1;
  u.actor.act = { kind: 'hold', pose: 'blink' };
  u.actor.say('골골…', 1800);
  sfx('nyangPurr', { volume: 0.5 });
  let i = 0;
  const t0 = performance.now();
  while (performance.now() - t0 < 5200 && mine(v, kv) && mine(u, ku)) {
    v.actor.forcePose = LICK_POSES[i++ % LICK_POSES.length];
    if (i % 10 === 0) hearts(ctx, u, 1);
    await sleep(125);
  }
  v.actor.forcePose = null;
  if (mine(u, ku)) hearts(ctx, u, 3);
  release(v, kv);
  release(u, ku);
}
/**
 * 둘이 나란히 눕는 자리 c(가운데 발 자리, 두 마리는 ±0.07)가 비었나: 발 자리 줄(조금 뒤까지)이 빈 바닥이고,
 * 누운 두 몸 그림(화면 px)이 바닥 가구 그림과 겹치지 않아야 — 발 자리 두 점만 보면 몸 반쪽이 옆 방석 · 바구니에 얹히거나 앞 가구에 가려졌다
 */
function cuddleFree(ctx: RoomCtx, v: CatView, c: Spot2): boolean {
  if (c.x - 0.17 < 0.02 || c.x + 0.17 > 0.98) return false;
  for (const dx of [-0.17, -0.11, -0.05, 0, 0.05, 0.11, 0.17]) {
    for (const dy of [0, -0.05]) if (!ctx.freeFloor({ x: c.x + dx, y: c.y + dy })) return false;
  }
  // 잠든 그림(sleep)의 불투명 부분: 기준점에서 왼쪽 207 · 오른쪽 171 · 위 329 (그림 px) — 마주 보니 양쪽 다 207, 가장자리 15% 는 둥근 몸이라 뺀다
  const s = v.actor.screen(c).s;
  const fw = v.actor.floor.width;
  const p = ctx.toScreen(c);
  const half = 0.07 * fw + 207 * s * 0.85;
  const body = { l: p.x - half, r: p.x + half, t: p.y - 329 * s * 0.85, b: p.y };
  const room = ctx.room.getBoundingClientRect();
  const floorTop = ctx.toScreen({ x: 0, y: 0 }).y;
  for (const el of ctx.room.querySelectorAll<HTMLElement>('.furn')) {
    if (el.classList.contains('use-rug') || el.classList.contains('away')) continue;
    const q = el.getBoundingClientRect();
    if (!(q.width > 0)) continue;
    // 그림 가장자리 투명한 곳은 10% 씩 빼고, 벽 가구(바닥 위로 안 내려오는 것)는 빼기
    const fl = q.left - room.left + q.width * 0.1;
    const fr = q.right - room.left - q.width * 0.1;
    const ft = q.top - room.top + q.height * 0.1;
    const fb = q.bottom - room.top - q.height * 0.05;
    if (fb < floorTop) continue;
    if (fl < body.r && fr > body.l && ft < body.b && fb > body.t) return false;
  }
  return true;
}
/** 둘이 같이 잘 빈 바닥 (가운데 발 자리) — 다른 고양이와 떨어진 곳, 칸을 고르게 훑는다. 없으면 null */
function cuddleSpot(ctx: RoomCtx, v: CatView, u: CatView): Spot2 | null {
  const others = ctx.views.filter((w) => w !== v && w !== u && !w.actor.vanish).map((w) => (w.actor.act.kind === 'walk' ? w.actor.act.to : w.actor.pos));
  let best: Spot2 | null = null;
  let bestD = -1;
  for (let y = 0.55; y <= 0.981; y += 0.035) {
    for (let x = 0.2; x <= 0.801; x += 0.03) {
      const p = { x: x + rand(-0.01, 0.01), y };
      if (!cuddleFree(ctx, v, p)) continue;
      const d = (others.length ? Math.min(...others.map((o) => Math.hypot((o.x - p.x) * 1.4, o.y - p.y))) : 1) + rand(0, 0.15);
      if (d > bestD) (best = p), (bestD = d);
    }
  }
  return best;
}
/** 꼭 붙어 자기: 같은 잠자리에 나란히 */
async function cuddle(ctx: RoomCtx, v: CatView, u: CatView) {
  const kv = hold(v, 'social', u.slot);
  const ku = hold(u, 'social', v.slot);
  // 두 마리가 누울 수 있는 빈 잠자리(소파)면 그 위에 나란히 — 방석 면에 맞춰 올린다 (v 가 예약)
  const free = ctx.furnUse('bed').filter((b) => freeFor(ctx, v, b.id));
  const pb = free.find((b) => BED[b.id]?.pair);
  // 아니면 빈 잠자리 앞 바닥 (그 잠자리는 v 가 예약 — 다른 고양이가 위에 와서 겹쳐 자지 않게), 없으면 다른 고양이와 떨어진 바닥
  const fb = pb ?? free[0];
  if (fb) claim(ctx, v, fb.id);
  if (pb) {
    const [c0, c1] = BED[pb.id].pair!;
    ctx.walkTo(v, bedPoint(ctx, pb, c0), { kind: 'hold', pose: 'sleep' });
    const p1 = bedPoint(ctx, pb, c1);
    ctx.walkTo(u, { x: p1.x, y: p1.y + 0.004 }, { kind: 'hold', pose: 'sleep' });
  } else {
    // 잠자리 가구 앞 바닥 (bedPoint 는 그림 안쪽 · 가구 뒤라 두 마리가 가구 테두리에 가려졌다) — 가구 그림과 겹치지 않게 조금 더 앞에
    const bed = fb ? { x: bedPoint(ctx, fb).x, y: fb.at.y } : floorSleepSpot(ctx, v);
    // 잠자리 앞이 다른 가구로 막혀 있으면 (겹쳐 놓은 배치) 조금씩 더 앞으로 — 가구 뒤에 가려 눕지 않게
    // 두 마리의 누운 몸 전체(발 자리 ±0.07 에서 양옆 · 조금 뒤까지)가 빈 바닥이어야 — 발 자리 두 점만 보면 몸 반쪽이 옆 방석 · 바구니에 얹혔다
    const pairFree = (c: Spot2, dy: number) => c.y + dy <= 1 && cuddleFree(ctx, v, { x: c.x, y: c.y + dy });
    let c = bed;
    let dy = 0.07;
    while (dy < 0.3 && !pairFree(c, dy)) dy += 0.05;
    // 앞이 다 막혔으면 잠자리와 상관없는 빈 바닥에서 같이 잔다
    if (dy >= 0.3) {
      const s = cuddleSpot(ctx, v, u);
      // 둘이 누울 빈 바닥이 없으면 (가구로 꽉 찬 방) 같이 자지 않는다 — 가구 위 · 뒤에 반쯤 걸쳐 눕던 것
      if (!s) {
        if (fb) claimsOf(ctx).drop(v);
        return (release(v, kv), release(u, ku));
      }
      (c = s), (dy = 0);
    }
    // 가운데를 먼저 정하고 두 마리를 ±0.07 — 방 끝에서 한 마리만 안쪽으로 당겨져 둘이 겹치지 않게
    const cy = clamp(c.y + dy, 0, 1);
    const pv = v.actor.keepInside({ x: c.x - 0.07, y: cy }, 'sleep');
    const pu = u.actor.keepInside({ x: c.x + 0.07, y: cy }, 'sleep');
    const shift = pv.x - (c.x - 0.07) || pu.x - (c.x + 0.07);
    ctx.walkTo(v, { x: c.x - 0.07 + shift, y: cy }, { kind: 'hold', pose: 'sleep' });
    ctx.walkTo(u, { x: c.x + 0.07 + shift, y: clamp(cy + 0.005, 0, 1) }, { kind: 'hold', pose: 'sleep' });
  }
  if (!(await waitStill([v, u], [kv, ku], 15000))) return (release(v, kv), release(u, ku));
  if (pb) {
    seatOn(ctx, v, pb);
    seatOn(ctx, u, pb);
  }
  begin(ctx, v, 'cuddle');
  begin(ctx, u, 'cuddle');
  // 서로 마주 보게 (뒤집은 소파면 자리가 좌우로 바뀐다)
  v.actor.facing = v.actor.pos.x <= u.actor.pos.x ? 1 : -1;
  u.actor.facing = (-v.actor.facing) as 1 | -1;
  v.actor.say('zZ', 2200);
  hearts(ctx, u, 3);
  const until = performance.now() + rand(14000, 24000);
  while (performance.now() < until && mine(v, kv) && mine(u, ku)) await sleep(250);
  release(v, kv);
  release(u, ku);
}
/** 잡기 놀이: 한 마리가 도망가고 다른 한 마리가 뒤쫓다가 폴짝 */
async function chase(ctx: RoomCtx, v: CatView, u: CatView) {
  const kv = hold(v, 'social', u.slot);
  const ku = hold(u, 'social', v.slot);
  begin(ctx, v, 'chase');
  begin(ctx, u, 'chase');
  const path: Spot2[] = [];
  for (let i = 0; i < 4; i++) path.push({ x: rand(0.42, 0.94), y: rand(0.25, 0.98) });
  let ua: Act | undefined;
  for (let i = path.length - 1; i >= 0; i--) ua = { kind: 'walk', to: path[i], speed: 440, then: ua };
  u.actor.act = ua!;
  u.actor.say('잡아 봐라옹!', 1300);
  const trail = [{ ...u.actor.pos }, ...path.slice(0, -1), { x: clamp(path[3].x + (path[3].x > 0.5 ? -0.09 : 0.09), 0.04, 0.96), y: path[3].y }];
  let va: Act | undefined = { kind: 'hold', pose: 'jump' };
  for (let i = trail.length - 1; i >= 0; i--) va = { kind: 'walk', to: trail[i], speed: 400, then: va };
  setTimeout(() => mine(v, kv) && ((v.actor.act = va!), (v.actor.perky = true)), 350);
  await sleep(500);
  if (!(await waitStill([v, u], [kv, ku], 15000))) return (release(v, kv), release(u, ku), (v.actor.perky = false));
  v.actor.perky = false;
  v.actor.facing = u.actor.pos.x > v.actor.pos.x ? 1 : -1;
  u.actor.act = { kind: 'hold', pose: 'belly' };
  v.actor.say('잡았다옹!', 1300);
  sfx('nyangMeow', { rate: 1.4, volume: 0.6 });
  await sleep(1800);
  release(v, kv);
  release(u, ku);
}
/** 친구가 있으면 어울리기 (true = 시작했다) */
function social(ctx: RoomCtx, v: CatView, night: boolean): boolean {
  const u = partnerOf(ctx, v);
  if (!u) return false;
  const r = Math.random();
  if (night || r < 0.3) void cuddle(ctx, v, u);
  else if (r < 0.65) void groom(ctx, v, u);
  else void chase(ctx, v, u);
  return true;
}

/** 상자 속에 숨을 때 가라앉는 깊이 (화면 px) */
export function boxSink(v: CatView) {
  return 300 * v.actor.screen().s;
}

/** 할 일이 없을 때 (room.ts 의 매 장면에서 부른다) */
export function think(ctx: RoomCtx, v: CatView, t: number) {
  const a = v.actor;
  v.behavior = null;
  v.mate = null;
  a.sink = 0;
  a.lift = 0;
  a.bedLift = 0;
  a.vanish = false;
  a.perky = false;
  // 잠자리 위에서 깼으면 그 자리 높이 그대로 (제자리 식빵 · 기지개가 가구 뒤 바닥으로 떨어지지 않게 — 걸으면 내려온다)
  onBed(ctx, v);
  a.forcePose = null;
  const c = ctx.cat(v.slot);
  const lv = ctx.levels(v.slot);
  const nd = needs(c, Math.floor(ctx.now()));
  const r = Math.random();
  if (lv.sick) {
    if (r < 0.4) {
      a.say('에취!', 1400, t);
      sfx('nyangMeow', { rate: 1.6, volume: 0.5 });
      begin(ctx, v, 'sneeze');
    }
    a.act = { kind: 'pose', pose: 'loaf', until: t + 5000 + Math.random() * 5000 };
    return;
  }
  if ((nd.food || nd.water || nd.litter) && ctx.place() === 'attic') {
    // 다락방에는 그릇 · 화장실이 없다 — 그 자리에서 집사를 보고 조른다 (거실로 내려가 돌봐 준다)
    a.facing = a.pos.x > 0.5 ? -1 : 1;
    if (t > v.nextMeow) {
      a.say(nd.food ? '배고파옹… (거실에)' : nd.water ? '목말라옹… (거실에)' : '화장실이…', 2200, t);
      sfx('nyangMeow', { rate: 0.9 + Math.random() * 0.2 });
      v.nextMeow = t + 9000;
    }
    a.act = { kind: 'pose', pose: 'sit', until: t + 3500 };
    return;
  }
  if (nd.food || nd.water || nd.litter) {
    // 자기 그릇 앞 (그릇 오른쪽에서 왼쪽을 본다) · 화장실 옆
    const bw = ctx.bowl(v.slot);
    const target = nd.food ? bw.food : nd.water ? bw.water : ctx.props.litter;
    const isLitter = target === ctx.props.litter;
    const spot = isLitter ? litterWaitSpot(ctx, v, target.at) : bowlBegSpot(ctx, v, target.at.y);
    if (!near(a.pos, spot)) return ctx.walkTo(v, spot);
    a.facing = -1;
    const words = nd.food ? '배고파옹…' : nd.water ? (lv.spoiled ? '물이 이상해옹' : '목말라옹…') : '화장실이…';
    if (t > v.nextMeow) {
      a.say(words, 2200, t);
      sfx('nyangMeow', { rate: 0.9 + Math.random() * 0.2 });
      v.nextMeow = t + 9000;
    }
    if (nd.water) target.el.classList.add('tap'), setTimeout(() => target.el.classList.remove('tap'), 700);
    a.act = { kind: 'pose', pose: 'sit', until: t + 3500 };
    return;
  }
  if (nd.mood) {
    // 심심해서 등을 돌리고 식빵 (상자가 있으면 상자 속에서 — 상자 놀이 중이라 상자가 치워졌으면 바닥에서)
    const bf = freeBox(ctx, v);
    const bs = bf ? boxSpotOf(bf) : null;
    if (bs && r < 0.5) {
      claim(ctx, v, bf!.id);
      if (!near(a.pos, bs, 0.03)) return ctx.walkTo(v, bs);
      a.sink = boxSink(v) * boxIn(bf).loaf;
    }
    a.facing = -1;
    if (r < 0.3) a.say('…', 1500, t);
    a.act = { kind: 'pose', pose: 'loaf', until: t + 6000 };
    return;
  }
  // 캣닢을 먹고 10분 동안은 신나서 우다다 (4단계)
  if (ctx.now() - c.nipAt < CONST.nip_sec && r < 0.75) {
    begin(ctx, v, 'zoomies');
    if (r < 0.3) a.say(['냥냥냥!', '우다다다!', '신난다옹!'][Math.floor(Math.random() * 3)], 1200, t);
    let act: Act | undefined;
    for (let i = 0; i < 4; i++) act = { kind: 'walk', to: freeSpot(ctx, 0.06, 0.94, 0.25, 0.98), speed: 500, then: act };
    a.act = act!;
    return;
  }
  const night = ctx.timeOfDay() === 'night';
  // 친구가 있으면 가끔 어울린다 (밤에는 꼭 붙어 자기)
  if (ctx.views.length > 1 && Math.random() < (night ? 0.35 : 0.2) && social(ctx, v, night)) return;
  if (night && r < 0.8) {
    const ms = 20000 + Math.random() * 20000;
    // 집사 옆(무릎 자리)은 한 마리만
    const together = ctx.level(v.slot) >= BEHAVIOR.together.level && Math.random() < 0.5 && claim(ctx, v, 'lap');
    // 이미 자기 잠자리 · 자기 바닥 자리에 있으면 그대로 계속 잔다 (예약은 맨 위 onBed 가 이어 둔다)
    const key = claimsOf(ctx).keyOf(v);
    const myBed = key ? ctx.furnUse('bed').find((b) => b.id === key) : undefined;
    const here = together ? LAP : myBed ? bedPoint(ctx, myBed) : floorBeds.get(v);
    if (!together && !(here && near(a.pos, here, 0.05))) return goSleep(ctx, v, { nearest: true, ms });
    if (!near(a.pos, here!, 0.04)) return ctx.walkTo(v, here!);
    begin(ctx, v, together ? 'together' : 'sleep');
    a.act = { kind: 'pose', pose: 'sleep', until: t + ms };
    if (!together) onBed(ctx, v);
    if (Math.random() < 0.5) a.say(together ? '(집사 옆) zZ' : 'zZ', 2500, t);
    return;
  }
  const pers = c.personality;
  const pace = paceOf(pers, v.slot);
  // 쉬는 틈 (성격 · 고양이마다 다르게 — 여러 마리가 한꺼번에 다음 행동으로 넘어가지 않게)
  if (Math.random() < 0.15 * pace) {
    begin(ctx, v, 'sit');
    a.act = { kind: 'idle', until: t + rand(1500, 4000) * pace };
    return;
  }
  const tod = ctx.timeOfDay();
  const recent = recentOf(ctx);
  const list = PICKS.filter((p) => !p.ok || p.ok(ctx, v)).map((p) => {
    const rs = recent.get(p.id);
    return { p, w: pickWeight(p.w[tod], p.id, v.slot, pers, !!rs && rs.slot !== v.slot && t - rs.t < RECENT_MS) };
  });
  const sum = list.reduce((s, q) => s + q.w, 0);
  let x = Math.random() * sum;
  for (const q of list) {
    x -= q.w;
    if (x <= 0) {
      recent.set(q.p.id, { slot: v.slot, t });
      return q.p.run(ctx, v, t);
    }
  }
  begin(ctx, v, 'sit');
  a.act = { kind: 'idle', until: t + (3000 + Math.random() * 3000) * pace };
}
/** 행동마다 마지막으로 시작한 고양이 · 시각 (같은 순간에 같은 행동을 시작하지 않게) */
const recents = new WeakMap<RoomCtx, Map<string, { slot: number; t: number }>>();
function recentOf(ctx: RoomCtx) {
  let m = recents.get(ctx);
  if (!m) recents.set(ctx, (m = new Map()));
  return m;
}

/** 바닥을 눌렀을 때: 친밀도 4단계부터 꼬리를 세우고 따라온다 */
export function follow(ctx: RoomCtx, v: CatView, to: Spot2) {
  const a = v.actor;
  if (v.scene || a.act.kind === 'pet') return;
  if (ctx.levels(v.slot).sick) return;
  if (ctx.level(v.slot) < BEHAVIOR.follow.level) {
    // 아직은 쳐다보기만
    a.facing = to.x > a.pos.x ? 1 : -1;
    if (Math.random() < 0.3) a.say('?', 900);
    return;
  }
  v.behavior = 'follow';
  a.sink = 0;
  a.perky = true;
  ctx.walkTo(v, to, { kind: 'pose', pose: 'sit', until: 0, ms: 2500 });
  // 가구 · 그릇을 누른 자리면 그 앞 닿는 칸에서 멈춘다 (가구 위로 올라가지 않게)
  if (a.act.kind === 'walk') a.act.enter = false;
  ctx.saw(v, 'follow');
  if (Math.random() < 0.4) a.say('냥!', 900);
}

/** 개발용 (?local=1): 행동 하나를 바로 시키기 — window.__nyang.act(slot, 'tower' | 'groom' | …) */
export function devAct(ctx: RoomCtx, v: CatView, id: string) {
  const u = ctx.views.find((x) => x !== v);
  const bed = /^(sleep|loaf|knead):(.+)$/.exec(id);
  if (bed) return goSleep(ctx, v, { bed: bed[2], pose: bed[1] as 'sleep', ms: 60000 });
  if (u && (id === 'groom' || id === 'cuddle' || id === 'chase')) {
    u.scene = null;
    return void (id === 'groom' ? groom : id === 'cuddle' ? cuddle : chase)(ctx, v, u);
  }
  const p = PICKS.find((x) => x.id === id);
  // 가구가 없거나 다른 고양이가 쓰는 중이면 하지 않는다 (예약 규칙 그대로)
  if (p && (!p.ok || p.ok(ctx, v))) p.run(ctx, v, performance.now());
}
