import type { SupabaseClient } from '@supabase/supabase-js';
import { DAY, HOUR, MIN, NO_TROPHY, type TrophyStats } from '../../../../supabase/functions/_shared/openvillage/data.ts';
import { RuleError, defOf, finishJobs, isReady, newProfile, newWorld, pendingOf, seori, settle, type GameState, type Placed, type Profile, type World } from '../../../../supabase/functions/_shared/openvillage/rules.ts';
import { runAction } from '../../../../supabase/functions/_shared/openvillage/action.ts';
import { cleanProfile, cleanWorld } from '../../../../supabase/functions/_shared/openvillage/state-json.ts';
import { worldSupabase } from './world';

/**
 * 서버 연결. 오픈빌리지는 서버가 진실이다: 모든 동작은 Edge Function openvillage-action 이 규칙(supabase/functions/_shared/openvillage —
 * 이 화면과 같은 코드 한 벌)을 서버 시각으로 돌린다. 화면은 돌려받은 상태와 서버 시각(기기 시계와의 차이를 맞춘 now())으로 보여 주기만 한다.
 * 테스트 모드(?local=1, 개발 서버 · localhost 전용)는 같은 규칙으로 이 기기에만 저장한다 (이웃 몇 명을 봇으로 깔아 둔다).
 */

const loc = typeof location === 'undefined' ? null : location;
const params = new URLSearchParams(loc?.search ?? '');
export const LOCAL_MODE =
  !!loc && params.get('local') === '1' && (import.meta.env.DEV || ['localhost', '127.0.0.1'].includes(loc.hostname));

/** 규칙 · 서버가 거절한 까닭 (영어 글자 — 화면은 reasonText 로 한국어로) */
export class ApiError extends Error {}

export interface Snapshot {
  me: string;
  profile: Profile;
  world: World;
  /** 사용자 id → 닉네임 */
  names: Record<string, string>;
  /** 다른 게임 판 수 (몬스터 주민 조건) */
  plays: Record<string, number>;
  /** 다른 게임 기록 (트로피 장식 조건) */
  trophy: TrophyStats;
  coins: number;
  nickname: string;
  admin: boolean;
  /** 동작의 덧붙인 답 (id · got · alba · seori · demolish · coinGot = 알바 해피코인을 받았나) */
  out: Record<string, unknown>;
}

export interface Api {
  kind: 'local' | 'supabase';
  /** 서버 시각 (ms) */
  now(): number;
  act(action: string, args?: unknown[]): Promise<Snapshot>;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const strMap = (v: unknown): Record<string, string> =>
  Object.fromEntries(Object.entries((v ?? {}) as Record<string, unknown>).filter(([, x]) => typeof x === 'string')) as Record<string, string>;
const numMap = (v: unknown): Record<string, number> => Object.fromEntries(Object.entries((v ?? {}) as Record<string, unknown>).map(([k, x]) => [k, num(x)]));

const OUT_KEYS = ['id', 'got', 'alba', 'seori', 'demolish', 'coinGot', 'catch', 'mark', 'donate', 'grab', 'trade'];
/** world: 서버가 땅을 보내지 않았을 때(null) 대신 쓸 땅 (기기가 가진 것) */
export function cleanSnapshot(d: Record<string, unknown>, t: number, world?: World): Snapshot {
  return {
    me: String(d.me ?? ''),
    profile: cleanProfile(d.profile, t),
    world: world ?? cleanWorld(d.world),
    names: strMap(d.names),
    plays: numMap(d.plays),
    trophy: { ...NO_TROPHY, ...numMap(d.trophy) },
    coins: num(d.coins),
    nickname: typeof d.nickname === 'string' ? d.nickname : '',
    admin: d.admin === true,
    out: Object.fromEntries(OUT_KEYS.filter((k) => k in d).map((k) => [k, d[k]])),
  };
}

/** 이 기기의 표시 (부계정 막기 — 서버는 소금 친 해시만 저장한다) */
function deviceId(): string {
  try {
    let v = localStorage.getItem('openvillage:device');
    if (!v) {
      v = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
      localStorage.setItem('openvillage:device', v);
    }
    return v;
  } catch {
    return '';
  }
}

const FN_TIMEOUT_MS = 15_000;
type Invoke = { functions: { invoke(name: string, opts: { body: unknown; signal?: AbortSignal }): PromiseLike<{ data: unknown; error: unknown }> } };

export function createSupabaseApi(sb: SupabaseClient | Invoke): Api {
  let offset = 0;
  const device = deviceId();
  // 가진 땅과 그 버전: 서버는 땅이 그대로면 world: null 로 답한다 (30초 읽기마다 땅 전체(약 1 MB)를 받지 않게)
  let known: { v: number; world: World } | null = null;
  const api: Api = {
    kind: 'supabase',
    now: () => Math.floor(Date.now() + offset),
    async act(action, args = []) {
      const ctrl = typeof AbortController === 'undefined' ? null : new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<'late'>((resolve) => {
        timer = setTimeout(() => {
          ctrl?.abort();
          resolve('late');
        }, FN_TIMEOUT_MS);
      });
      const sent = Date.now();
      let res: { data: unknown; error: unknown } | 'late';
      try {
        res = await Promise.race([
          Promise.resolve((sb as Invoke).functions.invoke('openvillage-action', { body: { action, args, device, ...(known ? { worldVersion: known.v } : {}) }, ...(ctrl ? { signal: ctrl.signal } : {}) })),
          late,
        ]);
      } catch {
        res = { data: null, error: new Error('network') };
      } finally {
        clearTimeout(timer);
      }
      if (res === 'late') throw new Error('network');
      if (res.error) {
        const ctx = (res.error as { context?: { status?: number; json?: () => Promise<unknown> } }).context;
        const status = ctx?.status ?? 0;
        if (status === 400 || status === 401) {
          const j = (await Promise.resolve(ctx?.json?.()).catch(() => null)) as { error?: unknown } | null;
          const m = /^[a-z][a-z ]+$/.exec(typeof j?.error === 'string' ? j.error : '');
          if (m) throw new ApiError(m[0]);
          if (status === 401) throw new ApiError('need login');
        }
        // 땅 한 줄에 사람이 몰려 6번 다시 해도 저장하지 못함
        if (status === 503) throw new ApiError('busy_server');
        throw new Error('network');
      }
      const d = res.data as Record<string, unknown> | null;
      if (!d || typeof d !== 'object') throw new Error('network');
      const got = Date.now();
      if (typeof d.now === 'number') offset = d.now - (sent + got) / 2;
      const t = num(d.now) || got;
      const v = typeof d.worldVersion === 'number' && Number.isSafeInteger(d.worldVersion) ? d.worldVersion : null;
      if (d.world === null) {
        if (known && v === known.v) {
          // 서버 땅이 그대로: 가진 땅에 끝난 공사만 마무리한다 (서버도 저장하지 않고 같은 계산을 한다 — 시각만으로 정해진다)
          finishJobs(known.world, t);
          return cleanSnapshot(d, t, known.world);
        }
        // 가진 땅과 버전이 어긋남 (보통은 없음): 동작은 이미 됐으니 땅만 다시 받는다
        known = null;
        const fresh = await api.act('state');
        return { ...cleanSnapshot(d, t, fresh.world), profile: fresh.profile, coins: fresh.coins };
      }
      const snap = cleanSnapshot(d, t);
      known = v === null ? null : { v, world: snap.world };
      return snap;
    },
  };
  return api;
}

// ---------------- 테스트 모드 ----------------

const LOCAL_KEY = 'openvillage:local';
/** 테스트 모드: 트로피 장식 조건을 모두 채운 것으로 */
const LOCAL_TROPHY: TrophyStats = { dodgeChamps: 3, dodgeHard: 1, siegeStars: 36, siegeRating: 1300 };
const BOTS: Record<string, string> = { bot1: '이웃 토끼', bot2: '이웃 호랑이', bot3: '떠난 이웃' };

/** 테스트 모드의 처음 땅: 봇 이웃 둘(가게 · 집) + 오래 비운 이웃 하나(폐가 — 철거 시험) */
function seedWorld(t: number): World {
  const w = newWorld();
  let n = 0;
  const put = (o: string, type: string, x: number, y: number, extra: Partial<Placed> = {}) => {
    const id = `seed${++n}`;
    w.items[id] = { id, o, t: type, x, y, lv: 1, acc: t - 3 * HOUR, bank: 0, taken: 0, dev: 0, spent: { m: 300, w: 10, s: 5 }, tint: 0, ...extra };
  };
  put('bot1', 'market', -6, -4);
  put('bot1', 'house', -4, -4);
  put('bot1', 'paddy', -6, -2);
  put('bot1', 'well', -4, -2, { dev: 2 });
  put('bot2', 'jar', 5, -5);
  put('bot2', 'house', 7, -5);
  put('bot2', 'lumber', 5, -3);
  put('bot2', 'scarecrow', 7, -3, { dev: 1 });
  put('bot3', 'mill', -3, 6);
  put('bot3', 'house', -1, 6);
  w.seen = { bot1: t - 30 * MIN, bot2: t - 2 * HOUR, bot3: t - 4 * DAY };
  w.joined = { bot1: t - 10 * DAY, bot2: t - 10 * DAY, bot3: t - 20 * DAY };
  return w;
}

export function createLocalApi(nickname: string): Api {
  const me = 'local';
  const load = (): GameState => {
    try {
      const raw = JSON.parse(localStorage.getItem(LOCAL_KEY) ?? 'null') as { profile?: unknown; world?: unknown } | null;
      if (raw?.world) return { me, profile: cleanProfile(raw.profile, Date.now()), world: cleanWorld(raw.world) };
    } catch {
      /* 처음부터 */
    }
    const t = Date.now();
    const s: GameState = { me, profile: newProfile(t), world: seedWorld(t) };
    // 테스트 모드는 가입 3일이 지난 것으로 (서리를 바로 해 볼 수 있게)
    s.profile.joinedAt = t - 4 * DAY;
    settle(s, t);
    return s;
  };
  let state = load();
  let coins = 1000;
  const save = () => {
    try {
      localStorage.setItem(LOCAL_KEY, JSON.stringify({ profile: state.profile, world: state.world }));
    } catch {
      /* 저장 못 해도 이번 판은 된다 */
    }
  };
  let n = 0;
  // 봇 이웃(bot1)이 5분마다 내 건물을 서리한다 (현장 잡기를 해 볼 수 있게). 처음은 1분 뒤, 털 것이 없으면 20초 뒤에 다시 본다
  let nextBot = Date.now() + MIN;
  const botHeist = (t: number) => {
    if (t < nextBot) return;
    nextBot = t + 20_000;
    const w = state.world;
    const mine = Object.values(w.items)
      .filter((p) => p.o === me && isReady(p) && (defOf(p)?.income ?? 0) > 0 && !p.taken && !p.heist)
      .sort((p, q) => pendingOf(w, q, t) - pendingOf(w, p, t))[0];
    if (!mine) return;
    try {
      seori({ me: 'bot1', profile: newProfile(t - 10 * DAY), world: w }, mine.id, t);
      nextBot = t + 5 * MIN;
    } catch {
      /* 털 것이 없음 */
    }
  };
  return {
    kind: 'local',
    now: () => Date.now(),
    async act(action, args = []) {
      const t = Date.now();
      // 봇 이웃 둘은 늘 접속해 있는 것으로 (폐가가 되지 않게)
      state.world.seen.bot1 = t - 30 * MIN;
      state.world.seen.bot2 = t - 2 * HOUR;
      botHeist(t);
      let r;
      try {
        r = runAction(state, action, args, t, { newId: () => `L${t.toString(36)}${++n}`, plays: { defense: 50, survival: 50, card: 50, dungeon: 50 }, trophy: LOCAL_TROPHY });
      } catch (e) {
        if (e instanceof RuleError) throw new ApiError(e.message);
        throw e;
      }
      if (r.spend) {
        if (coins < r.spend.n) throw new ApiError('not enough coin');
        coins -= r.spend.n;
      }
      if (r.coin) coins += 1;
      state = r.state;
      save();
      return {
        me, profile: state.profile, world: state.world, names: { ...BOTS, [me]: nickname }, plays: { defense: 50, survival: 50, card: 50, dungeon: 50 },
        trophy: LOCAL_TROPHY, coins, nickname, admin: false, out: r.coin ? { ...r.out, coinGot: true } : r.out,
      };
    },
  };
}

export async function getApi(nickname: string): Promise<Api> {
  if (LOCAL_MODE) return createLocalApi(nickname);
  return createSupabaseApi(await worldSupabase());
}

/** 거절 글자 → 화면 글 */
const REASONS: Record<string, string> = {
  'not enough': '돈 · 목재 · 돌이 모자라요',
  'not enough coin': '해피코인이 모자라요',
  'not empty': '그 자리는 비어 있지 않아요',
  busy: '동시에 공사는 2개까지예요',
  'busy item': '이 건물은 공사 중이에요',
  locked: '아직 열리지 않은 단계예요 (발전도를 올려 주세요)',
  'need dev': '발전도가 모자라요',
  'landmark taken': '그 랜드마크는 이미 마을에 있어요',
  'need parking': '3칸 안에 주차장이 있어야 해요',
  'max level': '이미 3단계예요',
  'cannot upgrade': '강화할 수 없는 건물이에요',
  'cannot rebuild': '재건축할 수 없는 건물이에요',
  'lower stage': '더 낮은 단계로는 재건축할 수 없어요',
  'not ruined': '3일 넘게 비운 건물만 철거할 수 있어요',
  'demolish limit': '철거는 하루 3번까지예요',
  'too far': '장식 · 바닥은 내 건물에서 2칸 안에만 놓을 수 있어요',
  'deco limit': '장식 · 바닥을 더 놓을 수 없어요',
  'need trophy': '그 게임에서 조건을 채워야 놓을 수 있는 트로피예요',
  'trophy have': '이 트로피는 이미 놓았어요 (하나씩만)',
  'no alba': '알바를 할 수 없는 곳이에요',
  ruined: '폐가에서는 알바를 할 수 없어요',
  'same device': '같은 기기 · 인터넷으로 들어온 계정끼리는 할 수 없어요',
  'alba limit': '알바는 하루 5번까지예요',
  'alba done': '이 가게에서는 오늘 이미 알바했어요',
  'new player': '가입 3일 동안은 서리를 할 수 없어요',
  protected: '가입 3일이 안 된 이웃이라 보호 중이에요',
  'seori limit': '서리는 하루 3번까지예요',
  'seori done': '이 이웃은 오늘 이미 서리했어요',
  'already taken': '이미 털린 건물이에요 (주인이 수확하면 다시 쌓여요)',
  nothing: '가져갈 것이 없어요',
  'no heist': '서리가 이미 끝났어요 (30초가 지났거나 없던 일이 됐어요)',
  'no mark': '흔적을 남길 수 없는 곳이에요',
  'mark limit': '흔적은 하루 5번까지예요',
  'mark done': '이 건물에는 이미 흔적을 남겼어요',
  'mark full': '이 건물에는 흔적이 가득해요 (3개까지)',
  'no doodle': '지울 낙서가 없어요',
  'no coop': '지금은 함께 짓는 축제탑이 없어요',
  'no event': '지금은 그 이벤트가 없어요',
  'not yet': '낮 12시부터 할 수 있어요',
  'event taken': '이미 누가 가져갔어요',
  'trade done': '떠돌이 상인과는 하루 한 번만 거래할 수 있어요',
  'trade max': '한 번에 거래할 수 있는 양을 넘었어요',
  'coop enough': '그 재료는 이미 다 모였어요',
  'not unlocked': '아직 입주 조건을 채우지 못했어요',
  'not a home': '주거 건물에만 살 수 있어요',
  'home full': '집이 가득 찼어요',
  'one rare': '희귀 주민은 집 하나에 한 명이에요',
  'not yours': '내 것이 아니에요',
  yours: '내 것이에요',
  same: '이미 그 색이에요',
  'no item': '없어진 것 같아요',
  'game closed': '지금은 닫혀 있어요',
  'need login': '다시 로그인해 주세요',
  busy_server: '사람이 몰려서 잠시 뒤에 다시 해 주세요',
};
export function reasonText(e: unknown): string {
  if (e instanceof ApiError) return REASONS[e.message] ?? `할 수 없어요 (${e.message})`;
  return '통신이 원활하지 않아요. 잠시 뒤에 다시 해 주세요';
}
