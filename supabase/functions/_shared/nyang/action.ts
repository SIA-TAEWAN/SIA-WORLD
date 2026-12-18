/**
 * 시아집사 동작 하나 = 규칙 함수 하나 (Edge Function nyang-action 이 서버 시각으로 부른다).
 * 이름과 인자 순서는 예전 SQL RPC(nyang_feed(p_slot, p_food) …)와 같다 — 화면 · PGlite 대조(scripts/pg-expect.ts)가 같은 이름을 쓴다.
 *
 *   runAction(state, 'feed', [1, 'basic'], t) → { state, out: { bonus, sia }, spend }
 *     state  규칙이 돌려준 새 상태 (서버가 nyang_commit 으로 저장한다)
 *     out    state 를 뺀 나머지 결과 (화면에 그대로 간다: bonus · sia · gift · love …)
 *     spend  이번 동작으로 쓴 해피코인 (상점에서 해피코인으로 산 것) — 지갑은 SQL(_spend_sia_coin)이 줄인다
 * 해피코인 받기(siaDue → 지갑)는 규칙이 하지 않는다: 서버는 저장할 때 _nyang_pay 가, 로컬 모드는 payLocal 이 한다.
 * 규칙이 거절하면 RuleError (글자는 예전 SQL 의 raise exception 과 같다). 인자 모양이 틀리면 RuleError('bad input').
 */
import {
  RuleError, adopt, brush, buy, churu, clean, cure, deletePhoto, exchange, expandPots, feed, gift, harvest, pet, photo, place, placeAttic, plant, play,
  playStart, release, seen, sell, treat, vase, visit, water, waterPot,
  type NyangState,
} from './rules.ts';

type Result = { state: NyangState };
type Action = (s: NyangState, a: readonly unknown[], t: number) => Result;

const bad = (): never => {
  throw new RuleError('bad input');
};
/** 정수 인자 (예전 RPC 의 int 와 같다 — 소수는 'bad input'). 값이 맞는지는 규칙이 본다 */
const n = (v: unknown): number => (typeof v === 'number' && Number.isSafeInteger(v) ? v : bad());
const s = (v: unknown): string => (typeof v === 'string' ? v : bad());
const b = (v: unknown): boolean => v === true;

export const ACTIONS: Record<string, Action> = {
  state: (st, a, t) => visit(st, b(a[0]), t),
  // a[3] = 무늬 (2026-12-18, 없으면 무늬 없음 — 옛 화면은 3개만 보낸다)
  adopt: (st, a, t) => adopt(st, s(a[0]), s(a[1]), s(a[2]), t, a[3] == null ? '' : s(a[3])),
  feed: (st, a, t) => feed(st, n(a[0]), a[1] == null ? 'basic' : s(a[1]), t),
  water: (st, a, t) => water(st, n(a[0]), t),
  clean: (st, a, t) => clean(st, n(a[0]), t),
  pet: (st, a, t) => pet(st, n(a[0]), s(a[1]), t),
  cure: (st, a, t) => cure(st, n(a[0]), a[1] == null ? 'blanket' : s(a[1]), t),
  play_start: (st, a, t) => playStart(st, n(a[0]), s(a[1]), t),
  play: (st, a, t) => play(st, n(a[0]), n(a[1]), t),
  brush: (st, a, t) => brush(st, n(a[0]), t),
  churu: (st, a, t) => churu(st, n(a[0]), s(a[1]), t),
  gift: (st, a, t) => gift(st, n(a[0]), t),
  seen: (st, a, t) => seen(st, n(a[0]), s(a[1]), t),
  plant: (st, a, t) => plant(st, n(a[0]), s(a[1]), t),
  water_pot: (st, a, t) => waterPot(st, n(a[0]), t),
  harvest: (st, a, t) => harvest(st, n(a[0]), t),
  expand_pots: (st, _a, t) => expandPots(st, t),
  buy: (st, a, t) => buy(st, s(a[0]), n(a[1]), t),
  sell: (st, a, t) => sell(st, s(a[0]), n(a[1]), t),
  exchange: (st, a, t) => exchange(st, s(a[0]), t),
  treat: (st, a, t) => treat(st, n(a[0]), s(a[1]), t),
  place: (st, a, t) => place(st, a[0], t),
  place_attic: (st, a, t) => placeAttic(st, a[0], t),
  vase: (st, a, t) => vase(st, s(a[0]), t),
  // mate: 같이 찍힌 고양이 칸 (없으면 0 · null)
  photo: (st, a, t) => photo(st, n(a[0]), s(a[1]), s(a[2]), n(a[3]), a[4] == null ? 0 : n(a[4]), a[5] == null ? '' : s(a[5]), t),
  photo_delete: (st, a, t) => deletePhoto(st, n(a[0]), t),
  // 놓아주기 (2026-12-18): 보호소로 돌려보낼 고양이 칸
  release: (st, a, t) => release(st, n(a[0]), t),
};

export const isAction = (name: unknown): name is string => typeof name === 'string' && Object.prototype.hasOwnProperty.call(ACTIONS, name);

/** 저장해도 되는 상태인지: 숫자는 모두 유한한 정수 (규칙이 실수로 NaN · 소수를 만들면 저장하지 않는다) */
export function checkState(st: NyangState): void {
  const walk = (v: unknown, path: string): void => {
    if (typeof v === 'number') {
      if (!Number.isSafeInteger(v)) throw new Error(`state ${path} = ${v}`);
    } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
  };
  walk(st, 'state');
}

export function runAction(st: NyangState, name: string, args: readonly unknown[], t: number): { state: NyangState; out: Record<string, unknown>; spend: number } {
  if (!isAction(name)) throw new RuleError('bad action');
  const { state, ...out } = ACTIONS[name](st, Array.isArray(args) ? args : [], t) as Result & Record<string, unknown>;
  checkState(state);
  return { state, out, spend: Math.max(0, st.profile.sia - state.profile.sia) };
}
