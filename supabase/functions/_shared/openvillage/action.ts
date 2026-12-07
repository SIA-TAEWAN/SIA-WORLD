/**
 * 오픈빌리지 동작 하나 = 규칙 함수 하나. Edge Function openvillage-action 과 화면의 테스트 모드(?local=1)가 같이 쓴다.
 *
 *   runAction(state, 'build', ['market', 3, 4], t, ctx) → { state, out, spend, coin }
 *     state  새 상태 (Profile + World — 서버가 ov_commit 으로 저장)
 *     out    답에 덧붙일 것 (build → id, collect → got, alba → wage …)
 *     spend  이번에 쓴 해피코인 { n, ref } (랜드마크 · 꾸미기) — 지갑은 SQL(_spend_sia_coin)이 줄인다
 *     coin   받을 해피코인 기록 (알바 한 판 = 1개, _grant_sia_coin 의 ref)
 *     worldChanged  World 를 바꿨나 (그냥 읽기에서 안 바뀌었으면 World 는 다시 쓰지 않는다)
 * 규칙이 거절하면 RuleError. 상태는 복사본을 바꾼다 (거절되면 원래 그대로).
 */
import { kstDay } from './data.ts';
import {
  RuleError, alba, build, collect, demolish, moveIn, paint, placeDeco, rebuild, seori, settle, tutorial, upgrade, type GameState,
} from './rules.ts';

export interface ActionCtx {
  newId: () => string;
  /** 다른 게임 판 수 (몬스터 주민 조건) — 서버 ov_load 가 읽어 준다 */
  plays?: Record<string, number>;
  /** 같은 기기 · 같은 IP 로 들어온 다른 계정들 (서버가 정한다) — 이 사람들 것에는 서리 · 알바 · 폐가 철거를 못 한다 */
  sameNet?: (owner: string) => boolean;
}
export interface ActionResult {
  state: GameState;
  out: Record<string, unknown>;
  spend: { n: number; ref: string } | null;
  coin: string | null;
  worldChanged: boolean;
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
  deco: (s, a, t, ctx) => ({ out: placeDeco(s, a[0], a[1], a[2], t, ctx.newId()) }),
  alba: (s, a, t, ctx) => {
    const b = typeof a[0] === 'string' ? s.world.items[a[0]] : undefined;
    const r = alba(s, a[0], a[1], t, !!b && !!ctx.sameNet?.(b.o));
    return { out: { alba: r }, coin: `alba:${kstDay(t)}:${s.profile.albaN}` };
  },
  seori: (s, a, t, ctx) => {
    const b = typeof a[0] === 'string' ? s.world.items[a[0]] : undefined;
    return { out: { seori: seori(s, a[0], t, !!b && !!ctx.sameNet?.(b.o)) } };
  },
  monster: (s, a, _t, ctx) => moveIn(s, a[0], a[1], ctx.plays ?? {}),
  paint: (s, a) => {
    const r = paint(s, a[0], a[1]);
    return { spend: r.coin, spendRef: `paint:${++s.profile.seq}` };
  },
  tutorial: (s, a) => tutorial(s, a[0]),
};
export const isAction = (v: unknown): v is string => typeof v === 'string' && Object.hasOwn(ACTIONS, v);
export const ACTION_NAMES = Object.keys(ACTIONS);

export function cloneState(s: GameState): GameState {
  return JSON.parse(JSON.stringify(s)) as GameState;
}

export function runAction(s0: GameState, action: string, args: readonly unknown[], t: number, ctx: ActionCtx): ActionResult {
  if (!isAction(action)) throw new RuleError('bad action');
  const s = cloneState(s0);
  const before = JSON.stringify(s0.world);
  settle(s, t);
  const r = ACTIONS[action](s, args, t, ctx) ?? {};
  let worldChanged = JSON.stringify(s.world) !== before;
  // 어떤 동작이든 '내 접속 시각'만 바뀐 것은 1시간에 한 번만 저장한다 (모두가 같은 땅 한 줄을 쓰니 부딪힘을 줄인다).
  // 땅의 다른 것이 바뀌었으면 접속 시각도 함께 적는다 (어차피 다시 쓰므로)
  if (worldChanged) {
    const probe = cloneState(s);
    probe.world.seen[s.me] = s0.world.seen[s.me] ?? -1;
    if (JSON.stringify(probe.world) === before && t - (s0.world.seen[s.me] ?? 0) < 3_600_000) {
      worldChanged = false;
      s.world.seen[s.me] = s0.world.seen[s.me];
    }
  }
  return {
    state: s,
    out: r.out ?? {},
    spend: r.spend ? { n: r.spend, ref: r.spendRef! } : null,
    coin: r.coin ?? null,
    worldChanged,
  };
}
