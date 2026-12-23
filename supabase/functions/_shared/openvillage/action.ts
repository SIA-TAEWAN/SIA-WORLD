/**
 * 오픈빌리지 동작 하나 = 규칙 함수 하나. Edge Function openvillage-action 과 화면의 테스트 모드(?local=1)가 같이 쓴다.
 *
 *   runAction(state, 'build', ['market', 3, 4], t, ctx) → { state, out, spend, coin }
 *     state  새 상태 (Profile + World — 서버가 ov_commit 으로 저장)
 *     out    답에 덧붙일 것 (build → id, collect → got, alba → wage …)
 *     spend  이번에 쓴 해피코인 { n, ref } (랜드마크 · 꾸미기) — 지갑은 SQL(_spend_sia_coin)이 줄인다
 *     coin   받을 해피코인 기록 (알바 한 판 = 1개, _grant_sia_coin 의 ref)
 *     worldChanged  World 를 저장해야 하나 (끝난 공사 마무리 · 내 접속 시각(1시간 안)만 바뀌었으면 false — mustSaveWorld)
 *     worldSize     읽은 World JSON 글자 수 (서버 기록용)
 * 규칙이 거절하면 RuleError. 상태는 복사본을 바꾼다 (거절되면 원래 그대로).
 */
import { kstDay, type TrophyStats } from './data.ts';
import {
  RuleError, alba, build, catchThief, collect, demolish, donate, finishJobs, grab, mark, moveIn, paint, placeDeco, rebuild, seori, settle, trade, tutorial, upgrade, wipe, type GameState,
} from './rules.ts';

export interface ActionCtx {
  newId: () => string;
  /** 다른 게임 판 수 (몬스터 주민 조건) — 서버 ov_load 가 읽어 준다 */
  plays?: Record<string, number>;
  /** 같은 기기 · 같은 IP 로 들어온 다른 계정들 (서버가 정한다) — 이 사람들 것에는 서리 · 알바 · 폐가 철거를 못 한다 */
  sameNet?: (owner: string) => boolean;
  /** 다른 게임 기록 (트로피 장식 조건) — 서버 ov_load 가 읽어 준다 */
  trophy?: TrophyStats;
}
export interface ActionResult {
  state: GameState;
  out: Record<string, unknown>;
  spend: { n: number; ref: string } | null;
  coin: string | null;
  worldChanged: boolean;
  /** 읽은 땅 JSON 의 글자 수 (서버 기록용) */
  worldSize: number;
}
type Act = (s: GameState, a: readonly unknown[], t: number, ctx: ActionCtx) => { out?: Record<string, unknown>; spend?: number; spendRef?: string; coin?: string } | void;

const ACTIONS: Record<string, Act> = {
  state: () => {},
  build: (s, a, t, ctx) => {
    const r = build(s, a[0], a[1], a[2], t, ctx.newId());
    return { out: { id: r.id }, ...(r.coin > 0 ? { spend: r.coin, spendRef: `landmark:${++s.profile.seq}` } : {}) };
  },
  upgrade: (s, a, t) => upgrade(s, a[0], t),
  rebuild: (s, a, t) => rebuild(s, a[0], a[1], t),
  collect: (s, a, t) => ({ out: { got: collect(s, a[0], t) } }),
  demolish: (s, a, t, ctx) => {
    const b = typeof a[0] === 'string' ? s.world.items[a[0]] : undefined;
    return { out: { demolish: demolish(s, a[0], t, !!b && b.o !== s.me && !!ctx.sameNet?.(b.o)) } };
  },
  deco: (s, a, t, ctx) => ({ out: placeDeco(s, a[0], a[1], a[2], t, ctx.newId(), ctx.trophy) }),
  alba: (s, a, t, ctx) => {
    const b = typeof a[0] === 'string' ? s.world.items[a[0]] : undefined;
    const r = alba(s, a[0], a[1], t, !!b && !!ctx.sameNet?.(b.o));
    return { out: { alba: r }, coin: `alba:${kstDay(t)}:${s.profile.albaN}` };
  },
  seori: (s, a, t, ctx) => {
    const b = typeof a[0] === 'string' ? s.world.items[a[0]] : undefined;
    return { out: { seori: seori(s, a[0], t, !!b && !!ctx.sameNet?.(b.o)) } };
  },
  catch: (s, a, t) => ({ out: { catch: catchThief(s, a[0], t) } }),
  mark: (s, a, t, ctx) => {
    const b = typeof a[0] === 'string' ? s.world.items[a[0]] : undefined;
    return { out: { mark: mark(s, a[0], a[1], t, !!b && !!ctx.sameNet?.(b.o)) } };
  },
  wipe: (s, a) => wipe(s, a[0]),
  donate: (s, a, t) => ({ out: { donate: donate(s, a[0], a[1], t) } }),
  grab: (s, _a, t) => ({ out: { grab: grab(s, t) } }),
  trade: (s, a, t) => ({ out: { trade: trade(s, a[0], a[1], t) } }),
  monster: (s, a, _t, ctx) => moveIn(s, a[0], a[1], ctx.plays ?? {}),
  paint: (s, a) => {
    const r = paint(s, a[0], a[1]);
    return { spend: r.coin, spendRef: `paint:${++s.profile.seq}` };
  },
  tutorial: (s, a) => tutorial(s, a[0]),
};
export const isAction = (v: unknown): v is string => typeof v === 'string' && Object.hasOwn(ACTIONS, v);
export const ACTION_NAMES = Object.keys(ACTIONS);

const HOUR_MS = 3_600_000;

export function runAction(s0: GameState, action: string, args: readonly unknown[], t: number, ctx: ActionCtx): ActionResult {
  if (!isAction(action)) throw new RuleError('bad action');
  // 땅(약 1 MB)은 글자로 한 번만 바꾸고, 그 글자로 복사본을 만든다 (비교에도 같은 글자를 쓴다)
  const before = JSON.stringify(s0.world);
  const s: GameState = { me: s0.me, profile: JSON.parse(JSON.stringify(s0.profile)), world: JSON.parse(before) };
  // 끝난 공사 마무리는 시각만으로 정해진다 (rules.ts finishJobs) — 저장하지 않아도 다음에 읽는 쪽이 같게 다시 계산한다.
  // 마무리 직후 모습을 건물별로 적어 두었다가, 동작 뒤에도 그대로면 '바뀐 것'으로 치지 않는다
  const done = finishJobs(s.world, t);
  const doneJson = done.map((id) => JSON.stringify(s.world.items[id]));
  settle(s, t);
  const r = ACTIONS[action](s, args, t, ctx) ?? {};
  return {
    state: s,
    out: r.out ?? {},
    spend: r.spend ? { n: r.spend, ref: r.spendRef! } : null,
    coin: r.coin ?? null,
    worldChanged: mustSaveWorld(s0, s, before, done, doneJson, t),
    worldSize: before.length,
  };
}

/**
 * 땅을 다시 저장해야 하나. 모두가 같은 땅 한 줄을 쓰니 쓰기를 줄인다:
 *   - 바뀐 것이 끝난 공사 마무리(시각만으로 정해짐)와 내 접속 시각뿐이면 저장하지 않는다
 *   - 단 내 접속 시각은 1시간에 한 번은 적는다 (폐가 · 랭킹이 그것을 본다). 적을 때는 끝난 공사도 함께 적힌다
 * 비교는 끝난 건물을 원래 것으로, 내 접속 시각을 원래 값으로 잠깐 되돌려 놓고 땅 글자 하나를 처음 글자와 견준다 (복사본을 더 만들지 않는다).
 * 저장하지 않으면 답의 땅에서도 내 접속 시각을 원래대로 둔다 (저장된 것과 같게)
 */
function mustSaveWorld(s0: GameState, s: GameState, before: string, done: string[], doneJson: string[], t: number): boolean {
  const w = s.world;
  const me = s.me;
  for (let i = 0; i < done.length; i++) {
    const it = w.items[done[i]];
    // 동작이 끝난 건물을 더 바꿨거나(수확 · 강화 …) 없앴으면 진짜 바뀐 것
    if (!it || JSON.stringify(it) !== doneJson[i]) return true;
  }
  const seenOld = s0.world.seen[me];
  const seenNow = w.seen[me];
  const swapped = done.map((id) => w.items[id]);
  for (const id of done) w.items[id] = s0.world.items[id];
  if (seenOld === undefined) delete w.seen[me];
  else w.seen[me] = seenOld;
  const same = JSON.stringify(w) === before;
  done.forEach((id, i) => (w.items[id] = swapped[i]));
  if (!same) {
    w.seen[me] = seenNow;
    return true;
  }
  if (seenOld === undefined || t - seenOld >= HOUR_MS) {
    w.seen[me] = seenNow;
    return true;
  }
  // 저장하지 않는다: 내 접속 시각은 원래 값 그대로 둔다
  return false;
}
