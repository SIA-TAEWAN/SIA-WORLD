/**
 * 시아마을 동작 하나 = 규칙 함수 하나 (Edge Function village-action 이 서버 시각으로 부른다, 138_village_action.sql).
 * 이름과 인자 순서는 예전 SQL RPC(village_build(p_type, p_x, p_y) …)에서 'village_' 를 뺀 것과 같다 — 화면 · PGlite 대조(scripts/pg-expect.ts)가 같은 이름을 쓴다.
 *
 *   runAction(state, 'build', ['paddy', 6, 6], t, ctx) → { state, out: { id }, spend }
 *     state  규칙이 돌려준 새 상태 (번영도까지 다시 센 것. 서버가 village_commit 으로 저장한다)
 *     out    답에 state 와 함께 실을 것 (예전 RPC 답의 덧붙인 칸: build → id · harvest → harvest · sell → sold · request_done → gift · monuments → stats · claim_goal → claimed)
 *     spend  이번 동작으로 쓴 해피코인 { n, ref } (특별 건물 'special:<종류>' · 땅 넓히기 'land:<새 단계>') — 지갑은 SQL(_spend_sia_coin)이 줄인다
 *   ctx.newId  새 건물의 id (서버는 crypto.randomUUID — village_buildings.id 가 uuid 다)
 *   ctx.stats  다른 게임의 기록 (_village_game_stats, 기념물 조건). village_load 가 state · monuments 동작일 때만 읽어 준다
 *   ctx.me     내 사용자 id (praise 의 'self' 거절에만 쓴다)
 * praise(받는 사람 id): 내 마을만 바꾼다 (마무리 · 엽전 + · 오늘 칭찬한 마을). 받는 쪽 기록(칭찬 수 · 번영도 · version)은
 *   SQL village_praise_commit 이 저장과 함께 한다 (148). 거기서만 알 수 있는 거절: 'no village' (그런 마을이 없음)
 * 규칙이 거절하면 RuleError (글자는 예전 SQL 의 raise exception 과 같다). 인자 모양이 틀리면 RuleError('bad input').
 * 관리자 계정의 '들어올 때 엽전 · 해피코인 1만'(state(true))은 규칙이 아니라 SQL(village_commit 의 p_entry)이 한다.
 */
import { festClaim, festGive, guardOn, guestPick, quarrelEnd, siegeFight, storyRead, tripBack, tripGo, type FestTotals, type Post } from './fun.ts';
import { noStats, type GameStats } from './monuments.ts';
import {
  RuleError, adminBoost, adminMonuments, adminSetState, assign, build, claimGoal, cloneState, craft, dailyClaim, expand, feast, fishCast, fishMax, fishReel, grantMonuments, harvest, move, place,
  praiseGive, refresh, rename, requestDone, requestSkip, seori, seoriLook, sell, settle, store, turn, upgrade, type VillageState, type WallDir,
} from './rules.ts';

export interface ActionCtx {
  newId: () => string;
  stats?: GameStats;
  me?: string;
  /** 서리 · 서리 보기의 상대 마을 (서버 village_load_target 이 읽은 것. 없는 마을이면 null) — 규칙이 바꾼 것은 ActionResult.other */
  other?: VillageState | null;
  /** 서리의 성공 · 낚시에 잡힐 물고기를 가르는 0 ~ 99 (서버가 crypto 로 뽑는다. 기기에서 정하지 않는다) */
  roll?: number;
  /** 낚시: 입질까지의 ms (CONST.fish_bite_min ~ fish_bite_max, 서버가 crypto 로 뽑는다) */
  bite?: number;
  /** 마을 일(손님 · 탐험 · 습격)의 씨앗 0 ~ 2^32−1 (서버가 crypto 로 뽑는다) */
  seed?: number;
  /** 축제: 이번 달 · 지난달에 모두가 낸 떡 (서버 village_fest_info) */
  fest?: FestTotals;
}
type Out = Record<string, unknown>;
type Action = (s: VillageState, a: readonly unknown[], t: number, ctx: ActionCtx) => Out | void;

const bad = (): never => {
  throw new RuleError('bad input');
};
/** 정수 인자 (예전 RPC 의 int 와 같다 — 소수 · 글자는 'bad input'). 값이 맞는지는 규칙이 본다 */
const n = (v: unknown): number => (typeof v === 'number' && Number.isSafeInteger(v) ? v : bad());
const s = (v: unknown): string => (typeof v === 'string' ? v : bad());
const sOrNull = (v: unknown): string | null => (v == null ? null : s(v));
const strs = (v: unknown): string[] => (Array.isArray(v) && v.every((x) => typeof x === 'string') ? (v as string[]) : bad());
const b = (v: unknown): boolean => v === true;
/** 세울 자리 [[주민, x, y], …] */
const posts = (v: unknown): Post[] => (Array.isArray(v) && v.length <= 13 ? v.map((p) => (Array.isArray(p) ? ({ id: s(p[0]), x: n(p[1]), y: n(p[2]) } as Post) : bad())) : bad());
/** 사용자 id 모양 (village_profiles.user_id 는 uuid) */
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const ACTIONS: Record<string, Action> = {
  // 내 마을 읽기 (예전 village_state): 마무리 · 관리자(레벨 · 땅 · 기념물) · 조건을 채운 기념물
  state: (st, _a, t, ctx) => {
    settle(st, t);
    if (adminBoost(st)) settle(st, t);
    adminMonuments(st, t, ctx.newId);
    grantMonuments(st, ctx.stats ?? noStats(), t, ctx.newId);
  },
  build: (st, a, t, ctx) => ({ id: build(st, s(a[0]), n(a[1]), n(a[2]), t, ctx.newId()).id }),
  move: (st, a, t) => move(st, s(a[0]), n(a[1]), n(a[2]), t),
  // 특산품 도감을 다 채우면 명인의 장터 가판 (ctx.newId)
  harvest: (st, a, t, ctx) => ({ harvest: harvest(st, strs(a[0]), t, ctx.newId) }),
  // 둘째 인자(163): true 면 가마터 · 한과방 · 양조장의 엽전 일부를 숯으로
  upgrade: (st, a, t) => upgrade(st, s(a[0]), t, b(a[1])),
  // claimed: 받은 목표의 번호 (예전 village_claim_goal 의 답과 같다)
  claim_goal: (st, _a, t) => {
    claimGoal(st, t);
    return { claimed: st.profile.goal - 1 };
  },
  // 셋째 인자(163): 고른 레시피 (장독대 된장 · 과일청). 없으면 건물에 저장된 것
  craft: (st, a, t) => craft(st, s(a[0]), n(a[1]), t, sOrNull(a[2])),
  sell: (st, a, t) => ({ sold: sell(st, s(a[0]), n(a[1]), t) }),
  store: (st, a, t) => store(st, s(a[0]), t),
  place: (st, a, t) => place(st, s(a[0]), n(a[1]), n(a[2]), t),
  turn: (st, a, t) => turn(st, s(a[0]), n(a[1]) as WallDir, t),
  expand: (st, _a, t) => expand(st, t),
  // 인자(163): [물고기도 낼까, 상차림(특산품 종류별 1개)도 올릴까]
  feast: (st, a, t) => feast(st, t, b(a[0]), b(a[1])),
  assign: (st, a, t) => assign(st, s(a[0]), sOrNull(a[1]), t),
  request_done: (st, a, t, ctx) => ({ gift: requestDone(st, n(a[0]), t, ctx.newId())?.id ?? null }),
  request_skip: (st, a, t) => requestSkip(st, n(a[0]), t),
  daily_claim: (st, a, t) => dailyClaim(st, n(a[0]), t),
  rename: (st, a, t) => rename(st, s(a[0]), t),
  // 칭찬하기 (예전 village_praise(p_user)): 거절 글자는 예전과 같다. 순서는 'self' → 모양이 틀린 id 'no village' → 'already praised' → 'praise limit' →
  // (저장할 때 SQL) 없는 마을 'no village' — 예전은 없는 마을을 'already praised' · 'praise limit' 보다 먼저 거절했다 (둘이 겹칠 때만 다르다, 받아들인 차이)
  praise: (st, a, t, ctx) => {
    const target = typeof a[0] === 'string' ? a[0] : '';
    const me = ctx.me ?? bad();
    if (target !== me && !UUID_RE.test(target)) throw new RuleError('no village');
    praiseGive(st, me, target, t);
  },
  // 서리 (163): [상대 사용자 id, 상대 건물 id]. 두 마을을 바꾼다 — 상대 마을은 village_seori_commit 이 두 version 을 보고 함께 저장한다.
  // 거절 순서: 'self' → 모양이 틀린 id · 없는 마을 'no village' → (규칙) 'already raided' · 'seori limit' · 'need coin' · 'too small' · 'raided enough' ·
  // 'no building' · 'nothing to take' · 'storage full'
  seori: (st, a, t, ctx) => {
    // 사용자 id 는 소문자로 (대소문자만 다른 id 로 '같은 마을은 하루 한 번'을 넘지 못하게 — auth 의 id 는 소문자)
    const target = typeof a[0] === 'string' ? a[0].toLowerCase() : '';
    const me = ctx.me ?? bad();
    if (target === me) throw new RuleError('self');
    if (!UUID_RE.test(target) || !ctx.other) throw new RuleError('no village');
    return { seori: seori(st, me, ctx.other, target, s(a[1]), t, ctx.roll ?? bad()) };
  },
  // 서리 보기 (읽기만: 서버는 저장하지 않고 look 만 돌려준다)
  seori_look: (st, a, t, ctx) => {
    const target = typeof a[0] === 'string' ? a[0].toLowerCase() : '';
    const me = ctx.me ?? bad();
    if (target !== me && (!UUID_RE.test(target) || !ctx.other)) throw new RuleError('no village');
    return { look: seoriLook(st, me, ctx.other ?? st, target, t) };
  },
  // 낚시 (163): [호수 id] → { cast: { bite } } (잡힐 물고기는 상태에만 — 답에서는 hideCast 로 뺀다)
  fish_cast: (st, a, t, ctx) => ({ cast: fishCast(st, s(a[0]), t, ctx.roll ?? bad(), ctx.bite ?? bad()) }),
  // [던진 답을 받은 뒤 누를 때까지의 ms] → { fish: FishResult }
  fish_reel: (st, a, t, ctx) => {
    const dt = n(a[0]);
    if (dt < 0 || dt > 600_000) bad();
    return { fish: fishReel(st, dt, t, ctx.newId) };
  },
  // ── 마을 일 (2026-12-15, fun.ts) ── 답에 gain (받은 것)
  guest_pick: (st, a, t, ctx) => ({ gain: guestPick(st, n(a[0]), t, ctx.seed ?? bad(), ctx.newId, s(a[1])) }),
  story_read: (st, a, t) => ({ gain: storyRead(st, s(a[0]), t) }),
  quarrel_end: (st, a, t, ctx) => ({ gain: quarrelEnd(st, s(a[0]), t, ctx.newId, [a[1], a[2]]) }),
  guard_on: (st, _a, t) => guardOn(st, t),
  trip_go: (st, a, t) => tripGo(st, s(a[0]), strs(a[1]), t),
  trip_back: (st, _a, t, ctx) => ({ gain: tripBack(st, t, ctx.seed ?? bad(), ctx.newId) }),
  siege_fight: (st, a, t, ctx) => ({ gain: siegeFight(st, n(a[0]), posts(a[1]), t, ctx.seed ?? bad(), ctx.newId) }),
  // 축제: 모두가 낸 떡은 서버 표(village_fest_gifts)에 있다 → ctx.fest. fest_look 은 읽기만 (서버는 저장하지 않고 합계만 돌려준다)
  fest_look: () => {},
  fest_give: (st, a, t) => ({ gave: festGive(st, n(a[0]), t) }),
  fest_claim: (st, a, t, ctx) => ({ gain: festClaim(st, s(a[0]), ctx.fest ?? bad(), t, ctx.newId) }),
  // [기념물] 화면: 조건을 다시 보고 다른 게임의 기록과 함께
  monuments: (st, _a, t, ctx) => {
    const stats = ctx.stats ?? noStats();
    settle(st, t);
    grantMonuments(st, stats, t, ctx.newId);
    return { stats };
  },
  // 관리자만: 전시 마을로 바꾸기 (건물 · 주민을 통째로 바꾼다 → village_commit 이 p_action 으로 알아서 지운다)
  admin_set_state: (st, a, t, ctx) => adminSetState(st, (a[0] ?? null) as VillageState, t, ctx.newId),
};

/** 기기에 보내기 전에 던진 찌의 물고기를 숨긴다 (서버 답 · _village_json 모양의 상태를 그 자리에서 고친다) */
export function hideCast(state: unknown): void {
  const p = (state as { profile?: { fishCast?: unknown } } | null)?.profile;
  if (p && p.fishCast && typeof p.fishCast === 'object') p.fishCast = { ...(p.fishCast as Record<string, unknown>), fish: '' };
}

/** 키 순서와 상관없이 같은 값인지 */
const sorted = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted((v as Record<string, unknown>)[k])])) : v;
const same = (a: unknown, b: unknown) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

/**
 * 규칙이 저장할 만한 것을 바꾸지 않았나 (그냥 읽기 'state' 를 저장하지 않을지 — village-action).
 * 낚시 기력이 가득이면 fishBank 가 fishAt 을 매번 지금으로 옮기지만, 가득한 동안 fishAt 은 아무 데도 쓰이지 않고
 * 다음 동작의 settle 이 먼저 fishBank 로 다시 적으므로 (최대가 바뀌기 전에) 그 차이만으로는 저장하지 않는다 — 안 그러면 접속한 마을마다 매분 village_commit 이 돈다
 */
export function unchanged(after: VillageState, before: VillageState): boolean {
  if (after.profile.fishN >= fishMax(after) && after.profile.fishAt !== before.profile.fishAt) {
    return same({ ...after, profile: { ...after.profile, fishAt: before.profile.fishAt } }, before);
  }
  return same(after, before);
}

/** 'state(true)' 처럼 들어올 때 하는 일인가 (village_commit 의 p_entry) */
export const isEntry = (name: string, args: readonly unknown[]) => name === 'state' && b(args[0]);

export const isAction = (name: unknown): name is string => typeof name === 'string' && Object.prototype.hasOwnProperty.call(ACTIONS, name);

/** 저장해도 되는 상태인지: 숫자는 모두 유한한 정수 (규칙이 실수로 NaN · 소수를 만들면 저장하지 않는다) */
export function checkState(st: VillageState): void {
  const walk = (v: unknown, path: string): void => {
    if (typeof v === 'number') {
      if (!Number.isSafeInteger(v)) throw new Error(`state ${path} = ${v}`);
    } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
  };
  walk(st, 'state');
}

export interface ActionResult {
  state: VillageState;
  /** 서리: 규칙이 바꾼 상대 마을 (번영도까지 다시 센 것. 그 밖의 동작은 null) */
  other: VillageState | null;
  out: Out;
  /** 쓴 해피코인 (없으면 null) */
  spend: { n: number; ref: string } | null;
}

export function runAction(st0: VillageState, name: string, args: readonly unknown[], t: number, ctx: ActionCtx): ActionResult {
  if (!isAction(name)) throw new RuleError('bad action');
  const st = cloneState(st0);
  const other = name === 'seori' && ctx.other ? cloneState(ctx.other) : null;
  const out = ACTIONS[name](st, Array.isArray(args) ? args : [], t, other ? { ...ctx, other } : ctx) ?? {};
  if (other) {
    refresh(other, t);
    checkState(other);
  }
  // 서버는 답을 보내기 직전에 번영도를 다시 센다 (저장된 번영도는 늘 규칙이 센 값 — 랭킹 뷰 · 칭찬 저장(148)이 이것을 믿는다)
  refresh(st, t);
  checkState(st);
  const paid = st0.sia - st.sia;
  let spend: ActionResult['spend'] = null;
  if (paid > 0) {
    // 해피코인을 쓰는 동작은 둘뿐 — 기록 번호(ref)는 지운 예전 RPC 가 쓰던 것과 같은 모양이다 (예전에 쓴 기록과도 이어진다: 한 번 쓴 ref 는 다시 못 쓴다, _spend_sia_coin 'already spent')
    if (name === 'build') spend = { n: paid, ref: `special:${String(args[0])}` };
    else if (name === 'expand') spend = { n: paid, ref: `land:${st.profile.landStage}` };
    else throw new Error(`${name} spent sia coins`);
  } else if (paid < 0) throw new Error(`${name} gave sia coins`);
  return { state: st, out, spend, other };
}
