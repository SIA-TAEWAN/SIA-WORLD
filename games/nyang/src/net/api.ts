import type { SupabaseClient } from '@supabase/supabase-js';
import { ATTIC_FURNITURE, BASE_FURNITURE, type ColorId, type PersonalityId, CAT_NEED, CHURU_IDS, CONST, FURNITURE, MAX_CATS, PRESENT_FURNITURE, SEED_IDS, kstDay, loveAt, shelterKittens } from '../data/balance';
import {
  RuleError, adopt, brush, buy, churu, clean, cure, deletePhoto, exchange, expandPots, feed, gift, harvest, newState, payLocal, pet, photo, place, placeAttic, plant, play,
  playStart, release, seen, sell, treat, vase, visit, water, waterPot,
  type AtticLayout, type NyangState, type Present, type RoomLayout,
} from '../game/rules';
import { PRAISE_PER_DAY, givePraise, homeOf, inboxOf, seenAfter, type Home, type HomeCat, type PraiseInbox, type PraiseRec } from '../game/visit';
import { worldSupabase } from './world';

/**
 * 서버 연결. 시아집사는 서버가 진실이다 (PRD 9장): 상태를 바꾸는 것은 모두 서버 함수(supabase/migrations/123_nyang.sql)가
 * 서버 시각으로 계산하고, 화면은 돌려받은 상태를 서버 시각(now())으로 풀어서(game/rules.ts) 보여 주기만 한다.
 * 테스트 모드(?local=1, 개발 서버 · localhost 전용)는 같은 규칙으로 이 기기에만 저장한다.
 *   &time=10  시간 10배 빠르게 · &skip=6h  6시간 지난 것처럼 (한 번) · &love=7  첫 고양이 친밀도 7단계로 (한 번) · &reset=1 처음부터
 *   &toys=1  장난감 모두 (한 번) · &churu=5  츄르 맛마다 5개 더 (한 번) · &gift=1  첫 고양이가 선물을 물어 온 것처럼 (한 번)
 *   4단계: &coins=500 엽전 더 · &sia=50 해피코인 더 · &seeds=3 씨앗 종류마다 3개 더 (모두 한 번)
 *   5단계: &furn=1 가구 모두 · &cats=4 고양이를 그 수까지 바로 입양 (한 번)
 *   다락방: &attic=1 첫 고양이를 다락방이 열리는 단계(CONST.attic_need)까지 올리고 다락방 가구 12개를 주고, 방을 다락방에서 연다 (한 번)
 */
const loc = typeof location === 'undefined' ? null : location;
const params = new URLSearchParams(loc?.search ?? '');
export const LOCAL_MODE = !!loc && params.get('local') === '1' && (import.meta.env.DEV || ['localhost', '127.0.0.1'].includes(loc.hostname));
/** 개발용 &attic=1 (로컬 모드): 방을 다락방에서 연다 — 주소에서 지우기 전에 읽어 둔다 */
export const DEV_ATTIC = LOCAL_MODE && params.get('attic') === '1';

/** 서버가 거절한 까닭 (SQL 의 raise exception 글자 = RuleError 의 글자). 통신 문제는 Error('network') */
export class ApiError extends Error {}

export interface CareOut {
  state: NyangState;
  bonus: number;
  sia: boolean;
}
export interface NyangApi {
  kind: 'supabase' | 'local';
  /** 지금의 서버 시각 (초, 소수). 마지막 답에 실려 온 서버 시각으로 기기 시계와의 차이를 맞춘 값 */
  now(): number;
  /** 내 상태. entry: 게임에 들어올 때만 true → away (떠나 있던 초) */
  state(entry?: boolean): Promise<{ state: NyangState; away: number }>;
  /** pattern: 보호소의 무늬 아기 고양이를 고르면 그 무늬 (없으면 생략) */
  adopt(color: string, personality: string, name: string, pattern?: string | null): Promise<{ state: NyangState; slot: number }>;
  feed(slot: number, food?: string): Promise<CareOut>;
  water(slot: number): Promise<CareOut>;
  clean(slot: number): Promise<CareOut & { gift: number; poops: number }>;
  pet(slot: number, spot: string): Promise<CareOut & { kind: 'like' | 'ok' | 'hate'; love: number }>;
  cure(slot: number, kind?: string): Promise<{ state: NyangState }>;
  playStart(slot: number, toy: string): Promise<{ state: NyangState }>;
  play(slot: number, catches: number): Promise<CareOut & { catches: number; love: number; liked: boolean }>;
  brush(slot: number): Promise<CareOut & { fur: number; love: number }>;
  churu(slot: number, flavor: string): Promise<CareOut & { love: number; liked: boolean; cured: boolean }>;
  gift(slot: number): Promise<{ state: NyangState; present: Present }>;
  seen(slot: number, behavior: string): Promise<{ state: NyangState; added: boolean }>;
  // 4단계: 정원 · 상점
  plant(pot: number, seed: string): Promise<CareOut>;
  waterPot(pot: number): Promise<CareOut>;
  harvest(pot: number): Promise<CareOut & { plant: string }>;
  expandPots(): Promise<{ state: NyangState; price: number }>;
  buy(item: string, n: number): Promise<{ state: NyangState }>;
  sell(item: string, n: number): Promise<{ state: NyangState; coins: number }>;
  exchange(id: string): Promise<{ state: NyangState }>;
  treat(slot: number, kind: string): Promise<CareOut & { love: number }>;
  // 5단계: 꾸미기 · 꽃병 · 앨범
  place(layout: RoomLayout): Promise<{ state: NyangState }>;
  /** 다락방 배치 (가구만) */
  placeAttic(layout: AtticLayout): Promise<{ state: NyangState }>;
  vase(flower: string): Promise<{ state: NyangState }>;
  photo(slot: number, behavior: string, pose: string, face: number, mate: number, matePose: string): Promise<{ state: NyangState; id: number; added: boolean }>;
  deletePhoto(id: number): Promise<{ state: NyangState }>;
  /** 놓아주기: 그 고양이를 보호소로 (하루 한 번). gone = 함께 사라지는 사진 번호 (서버 그림 파일을 지운다) */
  release(slot: number, gone: number[]): Promise<{ state: NyangState; name: string }>;
  /** 찍은 순간의 방 화면(JPEG)을 Storage nyang-photos/<user>/<id>.jpg 에 올린다 (로컬은 하지 않음) */
  savePhotoImage(id: number, img: Blob): Promise<void>;
  /** 사진 그림 주소 (그림이 있는 사진만; 없는 옛 사진은 앨범이 다시 그린다) */
  photoImages(ids: number[]): Promise<Map<number, string>>;
  // 이웃집 구경 · 칭찬 (135): 다른 집사의 거실을 읽기 전용으로 · 칭찬 · 받은 칭찬
  visit(userId: string): Promise<Home>;
  praise(userId: string): Promise<{ visit: Home }>;
  praiseInbox(): Promise<PraiseInbox>;
  /** "다 봤음" (at = praiseInbox 의 now) */
  praiseSeen(at: number): Promise<void>;
}

// ---------- 서버 ----------

import { cleanCat, cleanLayout, cleanPresent, cleanState, num } from '../../../../supabase/functions/_shared/nyang/state-json.ts';
export { cleanState };
function cleanHome(raw: unknown): Home {
  const r = (raw ?? {}) as Record<string, unknown>;
  const l = cleanLayout(r.layout);
  const cats: HomeCat[] = (Array.isArray(r.cats) ? r.cats : []).map((x) => {
    const c = cleanCat(x);
    return { slot: c.slot, name: c.name, color: c.color, pattern: c.pattern, personality: c.personality, love: c.love };
  });
  return {
    userId: String(r.userId ?? ''), nickname: String(r.nickname ?? ''), mine: r.mine === true, praised: r.praised === true,
    praiseLeft: num(r.praiseLeft), praiseCount: num(r.praiseCount), cats,
    layout: { items: l.items ?? [], wall: l.wall ?? 'wall_cream', floor: l.floor ?? 'floor_wood', window: l.window ?? 'window_basic', vase: l.vase ?? null },
  };
}
function cleanInbox(raw: unknown): PraiseInbox {
  const r = (raw ?? {}) as Record<string, unknown>;
  const rows = (Array.isArray(r.rows) ? r.rows : [])
    .map((x) => (x ?? {}) as Record<string, unknown>)
    .filter((x) => typeof x.userId === 'string' && x.userId)
    .map((x) => ({ userId: String(x.userId), nickname: String(x.nickname ?? ''), at: num(x.at), fresh: x.fresh === true }));
  const inList = rows.filter((x) => x.fresh);
  return {
    now: num(r.now), seenAt: num(r.seenAt), rows,
    // 서버의 수가 목록보다 적을 수는 없다
    fresh: Math.max(num(r.fresh), inList.length), freshUsers: Math.max(num(r.freshUsers), new Set(inList.map((x) => x.userId)).size),
  };
}

/** Edge Function 이 답하지 않을 때 (차가운 시작 · 멈춘 요청) 화면이 끝없이 기다리지 않게 — 블록 · 카드배틀과 같은 20초 */
const FN_TIMEOUT_MS = 20_000;
/** 사진 그림 버킷 (20261207013004_nyang_photos.sql) */
const PHOTO_BUCKET = 'nyang-photos';
const withTimeout = <T>(p: PromiseLike<T>, ms: number) =>
  Promise.race([Promise.resolve(p), new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

async function createSupabaseApi(): Promise<NyangApi> {
  const sb: SupabaseClient = await worldSupabase();
  let offset = 0;
  async function rpc(fn: string, args: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    const t0 = Date.now() / 1000;
    let res;
    try {
      // 구경 · 칭찬 RPC 도 멈춘 요청을 끝없이 기다리지 않는다 ("이웃집에 가는 중…" 에 멈춰 있었다)
      res = await withTimeout(sb.rpc(fn, args), FN_TIMEOUT_MS);
    } catch {
      throw new Error('network');
    }
    if (res.error) {
      const m = /^[a-z][a-z ]+$/.exec(res.error.message ?? '');
      if (m) throw new ApiError(m[0]);
      throw new Error('network');
    }
    const data = (res.data ?? {}) as Record<string, unknown>;
    const st = data.state as Record<string, unknown> | undefined;
    if (st && typeof st.now === 'number') offset = st.now - (t0 + Date.now() / 1000) / 2;
    return data;
  }
  /**
   * 상태를 바꾸는 동작은 Edge Function nyang-action 이 규칙(_shared/nyang/rules.ts)을 서버 시각으로 돌린다 (137).
   * 답은 예전 RPC 와 같은 모양 { state, ...결과 }. 규칙의 거절은 400 { error: '<글자>' } → ApiError(같은 글자).
   */
  let waiting = 0;
  async function act(action: string, args: unknown[] = []): Promise<Record<string, unknown>> {
    const t0 = Date.now() / 1000;
    let res;
    // 답이 0.7초 넘게 안 오면 위에 작은 기다림 표시 (style.css body.nyang-wait). 빠른 답에는 아무것도 안 보인다
    const slow = setTimeout(() => document.body.classList.add('nyang-wait'), 700);
    waiting++;
    try {
      res = await withTimeout(sb.functions.invoke('nyang-action', { body: { action, args } }), FN_TIMEOUT_MS);
    } catch {
      throw new Error('network');
    } finally {
      clearTimeout(slow);
      if (--waiting <= 0) document.body.classList.remove('nyang-wait');
    }
    if (res.error) {
      const ctx = (res.error as { context?: { status?: number; json?: () => Promise<unknown> } }).context;
      const status = ctx?.status ?? 0;
      if (status === 400 || status === 401) {
        const j = (await ctx?.json?.().catch(() => null)) as { error?: unknown } | null;
        const m = /^[a-z][a-z ]+$/.exec(typeof j?.error === 'string' ? j.error : '');
        if (m) throw new ApiError(m[0]);
        // 게이트웨이가 만료된 JWT 를 막으면 본문이 { code, message } 라 error 글자가 없다 — 그래도 로그인 문제다
        if (status === 401) throw new ApiError('need login');
      }
      throw new Error('network');
    }
    const data = (res.data ?? {}) as Record<string, unknown>;
    const st = data.state as Record<string, unknown> | undefined;
    if (st && typeof st.now === 'number') offset = st.now - (t0 + Date.now() / 1000) / 2;
    return data;
  }
  const uid = async () => (await sb.auth.getSession()).data.session?.user.id ?? '';
  const care = (d: Record<string, unknown>): CareOut => ({ state: cleanState(d.state), bonus: num(d.bonus), sia: d.sia === true });
  return {
    kind: 'supabase',
    now: () => Date.now() / 1000 + offset,
    async state(entry = false) {
      const d = await act('state', [entry]);
      return { state: cleanState(d.state), away: num(d.away) };
    },
    async adopt(color, personality, name, pattern) {
      const d = await act('adopt', pattern ? [color, personality, name, pattern] : [color, personality, name]);
      return { state: cleanState(d.state), slot: num(d.slot, 1) };
    },
    feed: async (slot, food = 'basic') => care(await act('feed', [slot, food])),
    water: async (slot) => care(await act('water', [slot])),
    async clean(slot) {
      const d = await act('clean', [slot]);
      return { ...care(d), gift: num(d.gift), poops: num(d.poops) };
    },
    async pet(slot, spot) {
      const d = await act('pet', [slot, spot]);
      return { ...care(d), kind: d.kind === 'like' || d.kind === 'hate' ? d.kind : 'ok', love: num(d.love) };
    },
    async cure(slot, kind = 'blanket') {
      const d = await act('cure', [slot, kind]);
      return { state: cleanState(d.state) };
    },
    async playStart(slot, toy) {
      const d = await act('play_start', [slot, toy]);
      return { state: cleanState(d.state) };
    },
    async play(slot, catches) {
      const d = await act('play', [slot, Math.max(0, Math.floor(catches))]);
      return { ...care(d), catches: num(d.catches), love: num(d.love), liked: d.liked === true };
    },
    async brush(slot) {
      const d = await act('brush', [slot]);
      return { ...care(d), fur: num(d.fur), love: num(d.love) };
    },
    async churu(slot, flavor) {
      const d = await act('churu', [slot, flavor]);
      return { ...care(d), love: num(d.love), liked: d.liked === true, cured: d.cured === true };
    },
    async gift(slot) {
      const d = await act('gift', [slot]);
      return { state: cleanState(d.state), present: cleanPresent(d.present) ?? { kind: 'coin', id: 'coin', n: 0 } };
    },
    async seen(slot, behavior) {
      const d = await act('seen', [slot, behavior]);
      return { state: cleanState(d.state), added: d.added === true };
    },
    plant: async (pot, seed) => care(await act('plant', [pot, seed])),
    waterPot: async (pot) => care(await act('water_pot', [pot])),
    async harvest(pot) {
      const d = await act('harvest', [pot]);
      return { ...care(d), plant: String(d.plant ?? '') };
    },
    async expandPots() {
      const d = await act('expand_pots', []);
      return { state: cleanState(d.state), price: num(d.price) };
    },
    async buy(item, n) {
      const d = await act('buy', [item, n]);
      return { state: cleanState(d.state) };
    },
    async sell(item, n) {
      const d = await act('sell', [item, n]);
      return { state: cleanState(d.state), coins: num(d.coins) };
    },
    async exchange(id) {
      const d = await act('exchange', [id]);
      return { state: cleanState(d.state) };
    },
    async treat(slot, kind) {
      const d = await act('treat', [slot, kind]);
      return { ...care(d), love: num(d.love) };
    },
    async place(layout) {
      const d = await act('place', [layout]);
      return { state: cleanState(d.state) };
    },
    async placeAttic(layout) {
      const d = await act('place_attic', [layout]);
      return { state: cleanState(d.state) };
    },
    async vase(flower) {
      const d = await act('vase', [flower]);
      return { state: cleanState(d.state) };
    },
    async photo(slot, behavior, pose, face, mate, matePose) {
      const d = await act('photo', [slot, behavior, pose, face, mate, matePose]);
      return { state: cleanState(d.state), id: num(d.id), added: d.added === true };
    },
    async deletePhoto(id) {
      const d = await act('photo_delete', [id]);
      const u = await uid();
      if (u) void sb.storage.from(PHOTO_BUCKET).remove([`${u}/${id}.jpg`]).catch(() => undefined);
      return { state: cleanState(d.state) };
    },
    async release(slot, gone) {
      const d = await act('release', [slot]);
      const st = cleanState(d.state);
      // 그 고양이의 사진 그림 파일도 (실패해도 그만 — 앨범 줄이 없으면 보이지 않는다)
      const left = new Set(st.album.map((p) => p.id));
      const files = gone.filter((id) => !left.has(id));
      const u = files.length ? await uid() : '';
      if (u) void sb.storage.from(PHOTO_BUCKET).remove(files.map((id) => `${u}/${id}.jpg`)).catch(() => undefined);
      return { state: st, name: String(d.name ?? '') };
    },
    async savePhotoImage(id, img) {
      const u = await uid();
      if (!u) throw new ApiError('need login');
      const { error } = await sb.storage.from(PHOTO_BUCKET).upload(`${u}/${id}.jpg`, img, { contentType: 'image/jpeg', upsert: true });
      if (error) throw new Error('network');
    },
    async photoImages(ids) {
      const out = new Map<number, string>();
      const u = await uid();
      if (!u || !ids.length) return out;
      const { data } = await sb.storage.from(PHOTO_BUCKET).createSignedUrls(ids.map((id) => `${u}/${id}.jpg`), 3600);
      for (const [i, r] of (data ?? []).entries()) if (r.signedUrl && !r.error) out.set(ids[i], r.signedUrl);
      return out;
    },
    visit: async (userId) => cleanHome(await rpc('nyang_visit', { p_user: userId })),
    async praise(userId) {
      const d = await rpc('nyang_praise', { p_user: userId });
      return { visit: cleanHome(d.visit) };
    },
    praiseInbox: async () => cleanInbox(await rpc('nyang_praise_inbox')),
    async praiseSeen(at) {
      await rpc('nyang_praise_seen', { p_at: at });
    },
  };
}

// ---------- 테스트 모드 (이 기기에만) ----------

const KEY = 'siaNyang:local';
interface LocalSave {
  state: NyangState;
  /** 이웃집 칭찬 기록 (이웃이 나를 칭찬한 것 + 내가 한 것) · 받은 칭찬을 마지막으로 본 때 */
  praise?: { log: PraiseRec[]; seenAt: number };
  /** 개발 시계: real0(실제 초)일 때 virt0(게임 초), 그 뒤로 factor 배 빠르게 */
  clock: { real0: number; virt0: number; factor: number };
}
/** '6h' · '90m' · '30s' · '2d' · '3600' → 초 */
export function parseSkip(v: string | null): number {
  const m = /^(\d+(?:\.\d+)?)([smhd]?)$/.exec((v ?? '').trim());
  if (!m) return 0;
  return Math.round(Number(m[1]) * ({ s: 1, m: 60, h: 3600, d: 86400 }[m[2] as 's'] ?? 1));
}

function createLocalApi(): NyangApi {
  const real = () => Date.now() / 1000;
  let save: LocalSave | null = null;
  try {
    if (params.get('reset') !== '1') save = JSON.parse(localStorage.getItem(KEY) ?? 'null') as LocalSave | null;
  } catch {
    save = null;
  }
  const factor = Math.max(1, Math.min(3600, Number(params.get('time')) || 1));
  if (!save || !save.state || !save.clock) save = { state: newState(), clock: { real0: real(), virt0: real(), factor } };
  else {
    // 지난번 배속으로 지금까지 흐른 게임 시간을 이어 받고, 이번 배속으로 다시 잰다
    const c = save.clock;
    save.clock = { real0: real(), virt0: c.virt0 + (real() - c.real0) * c.factor, factor };
    save.state = cleanState(save.state);
  }
  const skip = parseSkip(params.get('skip'));
  if (skip) save.clock.virt0 += skip;
  const s = save;
  const now = () => s.clock.virt0 + (real() - s.clock.real0) * s.clock.factor;
  const love = Number(params.get('love'));
  if (love >= 1 && love <= 10) s.state.cats = s.state.cats.map((c) => (c.slot === 1 ? { ...c, love: Math.max(c.love, loveAt(love)) } : c));
  const items = s.state.profile.items;
  if (params.get('toys') === '1') for (const t of ['laser', 'ball', 'box']) items['toy:' + t] = Math.max(1, items['toy:' + t] ?? 0);
  const ch = Math.min(99, Number(params.get('churu')) || 0);
  if (ch > 0) for (const f of CHURU_IDS) items['churu:' + f] = (items['churu:' + f] ?? 0) + ch;
  if (params.get('gift') === '1' && s.state.cats[0]) {
    const kinds: Present[] = [
      { kind: 'coin', id: 'coin', n: 12 }, { kind: 'seed', id: 'catgrass', n: 2 }, { kind: 'toy', id: 'ball', n: 1 }, { kind: 'furniture', id: PRESENT_FURNITURE[0], n: 1 },
    ];
    s.state.cats[0] = { ...s.state.cats[0], present: kinds[Math.floor(Math.random() * kinds.length)] };
  }
  const addCoins = Math.min(100000, Number(params.get('coins')) || 0);
  if (addCoins > 0) s.state.profile.coins += addCoins;
  const addSia = Math.min(10000, Number(params.get('sia')) || 0);
  if (addSia > 0) s.state.profile.sia += addSia;
  const seeds = Math.min(99, Number(params.get('seeds')) || 0);
  if (seeds > 0) for (const id of SEED_IDS) items['seed:' + id] = (items['seed:' + id] ?? 0) + seeds;
  // 5단계: &furn=1 가구 모두 + 상자 + 해바라기 · 장미 3송이씩 · &cats=4 고양이 수까지 바로 입양 (첫 고양이 친밀도를 그만큼 올린다)
  if (params.get('furn') === '1') {
    for (const f of FURNITURE) if (!(BASE_FURNITURE as readonly string[]).includes(f.id) && f.id !== 'box' && !s.state.profile.furniture.includes(f.id)) s.state.profile.furniture.push(f.id);
    items['toy:box'] = Math.max(1, items['toy:box'] ?? 0);
    for (const f of ['sunflower', 'rose']) items['plant:' + f] = (items['plant:' + f] ?? 0) + 3;
  }
  if (DEV_ATTIC && s.state.cats.length) {
    s.state.cats = s.state.cats.map((c) => (c.slot === 1 ? { ...c, love: Math.max(c.love, loveAt(CONST.attic_need)) } : c));
    for (const id of ATTIC_FURNITURE) if (!s.state.profile.furniture.includes(id)) s.state.profile.furniture.push(id);
  }
  const wantCats = Math.min(MAX_CATS, Number(params.get('cats')) || 0);
  if (wantCats > s.state.cats.length && s.state.cats.length) {
    const need = CAT_NEED[wantCats - 2];
    s.state.cats = s.state.cats.map((c) => (c.slot === 1 ? { ...c, love: Math.max(c.love, loveAt(need)) } : c));
    const t0 = s.clock.virt0;
    const kits = shelterKittens(kstDay(Math.floor(t0)));
    const names = ['모모', '콩이', '보리', '두부'];
    while (s.state.cats.length < wantCats) {
      const k = kits[(s.state.cats.length * 2 + 1) % kits.length];
      s.state = adopt(s.state, k.color, k.personality, names[s.state.cats.length - 1], Math.floor(t0)).state;
    }
  }
  // &pattern=tuxedo,calico: 고양이 무늬 그림 보기 (자리 순서대로, 확인용 — 규칙에서는 보호소에 무늬 고양이가 온 날 입양해야 생긴다. none = 무늬 지우기)
  const pats = params.get('pattern');
  if (pats) {
    const list = pats.split(',');
    s.state.cats = s.state.cats.map((c, i) => ({ ...c, pattern: list[i % list.length] === 'none' ? null : list[i % list.length] || null }));
  }
  // 한 번만 쓰는 설정은 주소에서 지운다 (새로 고침해도 다시 걸리지 않게)
  const ONCE = ['skip', 'love', 'reset', 'toys', 'churu', 'gift', 'coins', 'sia', 'seeds', 'furn', 'cats', 'attic'];
  if (loc && ONCE.some((k) => params.has(k))) {
    const u = new URL(loc.href);
    for (const k of ONCE) u.searchParams.delete(k);
    history.replaceState(null, '', u.href);
  }
  const persist = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(s));
    } catch {
      /* 저장이 막힌 기기 */
    }
  };
  persist();
  const t = () => Math.floor(now());
  /** 규칙을 돌리고 저장 (서버처럼 조금 기다렸다가 답한다) */
  async function step<R extends { state: NyangState }>(fn: (st: NyangState, at: number) => R): Promise<R> {
    await new Promise((r) => setTimeout(r, 60));
    try {
      const at = t();
      const r = fn(s.state, at);
      payLocal(r.state.profile);
      s.state = { ...r.state, now: at };
      persist();
      return { ...r, state: s.state };
    } catch (e) {
      if (e instanceof RuleError) throw new ApiError(e.message);
      throw e;
    }
  }
  return {
    kind: 'local',
    now,
    state: (entry = false) => step((st, at) => visit(st, entry, at)),
    adopt: (color, personality, name, pattern) => step((st, at) => adopt(st, color, personality, name, at, pattern ?? '')),
    feed: (slot, food = 'basic') => step((st, at) => feed(st, slot, food, at)),
    water: (slot) => step((st, at) => water(st, slot, at)),
    clean: (slot) => step((st, at) => clean(st, slot, at)),
    pet: (slot, spot) => step((st, at) => pet(st, slot, spot, at)),
    cure: (slot, kind = 'blanket') => step((st, at) => cure(st, slot, kind, at)),
    playStart: (slot, toy) => step((st, at) => playStart(st, slot, toy, at)),
    play: (slot, catches) => step((st, at) => play(st, slot, catches, at)),
    brush: (slot) => step((st, at) => brush(st, slot, at)),
    churu: (slot, flavor) => step((st, at) => churu(st, slot, flavor, at)),
    gift: (slot) => step((st, at) => gift(st, slot, at)),
    seen: (slot, behavior) => step((st, at) => seen(st, slot, behavior, at)),
    plant: (pot, seed) => step((st, at) => plant(st, pot, seed, at)),
    waterPot: (pot) => step((st, at) => waterPot(st, pot, at)),
    harvest: (pot) => step((st, at) => harvest(st, pot, at)),
    expandPots: () => step((st, at) => expandPots(st, at)),
    buy: (item, n) => step((st, at) => buy(st, item, n, at)),
    sell: (item, n) => step((st, at) => sell(st, item, n, at)),
    exchange: (id) => step((st, at) => exchange(st, id, at)),
    treat: (slot, kind) => step((st, at) => treat(st, slot, kind, at)),
    place: (layout) => step((st, at) => place(st, JSON.parse(JSON.stringify(layout)), at)),
    placeAttic: (layout) => step((st, at) => placeAttic(st, JSON.parse(JSON.stringify(layout)), at)),
    vase: (flower) => step((st, at) => vase(st, flower, at)),
    photo: (slot, behavior, pose, face, mate, matePose) => step((st, at) => photo(st, slot, behavior, pose, face, mate, matePose, at)),
    deletePhoto: (id) => step((st, at) => deletePhoto(st, id, at)),
    release: (slot) => step((st, at) => release(st, slot, at)),
    // 로컬: 그림은 앨범(album.ts)이 이번 접속 동안만 들고 있다
    savePhotoImage: async () => undefined,
    photoImages: async () => new Map(),
    // 이웃집: 정해 둔 가짜 이웃 두 집 (서버 없이 구경 · 칭찬을 보려고). 내 id 는 'me'
    visit: (userId) => local(() => homeOf(homeState(userId), userId, nickOf(userId), ME, praises().log, t())),
    praise: (userId) =>
      local(() => {
        const p = praises();
        p.log = givePraise(p.log, ME, userId, !!homeState(userId)?.cats.length, t());
        persist();
        return { visit: homeOf(homeState(userId), userId, nickOf(userId), ME, p.log, t()) };
      }),
    praiseInbox: () => local(() => inboxOf(praises().log, ME, praises().seenAt, t(), nickOf)),
    praiseSeen: (at) =>
      local(() => {
        const p = praises();
        p.seenAt = seenAfter(p.seenAt, at, t());
        persist();
      }),
  };
  /** 서버처럼 조금 기다렸다가, 규칙 거절은 ApiError 로 */
  async function local<R>(fn: () => R): Promise<R> {
    await new Promise((r) => setTimeout(r, 60));
    try {
      return fn();
    } catch (e) {
      if (e instanceof RuleError) throw new ApiError(e.message);
      throw e;
    }
  }
  /** 칭찬 기록 (처음이면 이웃 하나가 두 시간 전에, 다른 하나가 어제 나를 칭찬한 것으로 시작 — 두 시간 전 것만 새 알림) */
  function praises() {
    if (!s.praise) {
      const t0 = t();
      s.praise = {
        seenAt: t0 - 6 * 3600,
        log: [{ from: 'nb-1', to: ME, day: kstDay(t0 - 2 * 3600), at: t0 - 2 * 3600 }, { from: 'nb-2', to: ME, day: kstDay(t0 - 26 * 3600), at: t0 - 26 * 3600 }],
      };
      persist();
    }
    return s.praise;
  }
  function homeState(id: string): NyangState | null {
    if (id === ME) return s.state;
    const nb = NEIGHBOURS.find((x) => x.id === id);
    return nb ? neighbourState(nb, s.clock.virt0) : null;
  }
}

const ME = 'me';
/** 테스트 모드의 이웃 (닉네임 · 고양이[털 색, 성격, 이름, 친밀도 단계] · 거실 배치) */
const NEIGHBOURS: { id: string; nickname: string; cats: [ColorId, PersonalityId, string, number][]; layout: RoomLayout; furniture: string[] }[] = [
  {
    id: 'nb-1', nickname: '보리언니',
    cats: [['cheese', 'glutton', '보리', 7], ['gray', 'playful', '쿠키', 4]],
    layout: {
      items: [{ id: 'cat_tower', x: 6, y: 0 }, { id: 'vase', x: 3, y: 0 }, { id: 'cushion', x: 3, y: 4 }, { id: 'scratcher', x: 7, y: 4 }, { id: 'paw_rug', x: 4, y: 2 }, { id: 'zodiac_shelf', x: 0, y: 0 }],
      wall: 'wall_mint', floor: 'floor_maple', window: 'window_lace', vase: 'sunflower',
    },
    furniture: ['cat_tower', 'vase', 'scratcher', 'paw_rug', 'zodiac_shelf'],
  },
  {
    id: 'nb-2', nickname: '달빛냥이',
    cats: [['black', 'calm', '까미', 5], ['white', 'timid', '눈송이', 3], ['choco', 'lazy', '모카', 2]],
    layout: {
      items: [{ id: 'desk', x: 6, y: 0, flip: true }, { id: 'hideaway', x: 3, y: 2, flip: true }, { id: 'moon_lamp', x: 0, y: 0 }, { id: 'yarn_basket', x: 0, y: 4 }, { id: 'fish_pillow', x: 6, y: 4 }],
      wall: 'wall_night', floor: 'floor_walnut', window: 'window_star',
    },
    furniture: ['hideaway', 'moon_lamp', 'yarn_basket', 'fish_pillow'],
  },
];
const nickOf = (id: string) => (id === ME ? '나' : NEIGHBOURS.find((x) => x.id === id)?.nickname ?? '');
/** 테스트 모드에서 구경 갈 이웃 (서버에서는 HAPPY WORLD 집사 랭킹 창의 [구경]) */
export const localNeighbours = () => NEIGHBOURS.map((x) => ({ id: x.id, nickname: x.nickname }));
function neighbourState(nb: (typeof NEIGHBOURS)[number], t: number): NyangState {
  let st = newState();
  // 입양 조건(첫 고양이 친밀도)을 넘기려고 잠깐 10단계로 두고 입양한 뒤 정한 단계로
  for (const [color, pers, name] of nb.cats) st = adopt({ ...st, cats: st.cats.map((c) => ({ ...c, love: loveAt(10) })) }, color, pers, name, Math.floor(t)).state;
  st.cats = st.cats.map((c, i) => ({ ...c, love: loveAt(nb.cats[i][3]) }));
  st.profile = { ...st.profile, furniture: [...nb.furniture], layout: JSON.parse(JSON.stringify(nb.layout)) as RoomLayout };
  return st;
}

export async function getApi(): Promise<NyangApi> {
  return LOCAL_MODE ? createLocalApi() : createSupabaseApi();
}

/** 거절 까닭 → 화면에 보일 글 */
export function errorText(e: unknown): string {
  if (!(e instanceof ApiError)) return '서버와 통신하지 못했어요. 잠시 뒤 다시 해 주세요';
  return (
    {
      'bowl full': '밥그릇이 아직 가득해요',
      'water fresh': '물이 아직 깨끗해요',
      'no poop': '화장실이 깨끗해요',
      'too soon': '조금 있다가 다시 쓰다듬어 주세요',
      'need care': '밥 · 물 · 화장실 · 기분을 모두 채워 주어야 해요',
      'not sick': '아프지 않아요',
      'already curing': '담요를 덮고 쉬는 중이에요',
      'no room': '지금은 더 입양할 수 없어요',
      'bad name': '이름은 한글 · 영문 · 숫자로 1~8글자예요',
      'bad pattern': '그 아기 고양이는 벌써 다른 집으로 갔어요. 보호소를 다시 봐 주세요',
      'need login': '로그인이 필요해요',
      'game closed': '지금은 닫혀 있는 게임이에요',
      'no toy': '아직 없는 장난감이에요',
      'no play': '놀이 시간이 지났어요',
      'brushed today': '오늘은 벌써 빗질했어요',
      'churu full': '오늘은 츄르를 그만 먹을래요',
      'no churu': '이 맛 츄르가 없어요',
      'no present': '선물이 없어요',
      'no medicine': '약 간식이 없어요',
      'no food': '그 사료가 없어요',
      'bad pot': '없는 화분이에요',
      'pot busy': '이미 심은 화분이에요',
      'no seed': '씨앗이 없어요',
      'no plant': '빈 화분이에요',
      'pot ready': '다 자랐어요. 눌러서 수확해요',
      'pot wet': '아직 흙이 촉촉해요',
      'not ready': '아직 덜 자랐어요',
      'max pots': '화분은 12칸까지예요',
      'no coins': '엽전이 모자라요',
      'not enough coin': '해피코인이 모자라요',
      'already spent': '잠시 뒤 다시 해 주세요',
      'locked': '친밀도가 더 오르면 열려요',
      'have it': '이미 가지고 있어요',
      'no item': '보관함에 없어요',
      'bad amount': '개수가 맞지 않아요',
      'treat full': '오늘은 풀을 그만 먹을래요',
      'bad layout': '그 자리에는 놓을 수 없어요',
      'not owned': '아직 없는 것이에요',
      'no vase': '꽃병이 없어요',
      'bad flower': '꽃병에 꽂을 수 없는 꽃이에요',
      'album full': '앨범이 가득 찼어요. 사진을 지우고 찍어요',
      'no photo': '없는 사진이에요',
      'no cat': '그 고양이는 이제 집에 없어요',
      'released today': '놓아주기는 하루에 한 번만 할 수 있어요. 내일 다시 해 주세요',
      'bad pose': '사진을 찍지 못했어요',
      'bad behavior': '사진을 찍지 못했어요',
      'too early': '아직 찍을 수 없어요',
      'no home': '아직 고양이가 없는 집이에요',
      'self': '내 집이에요',
      'already praised': '오늘은 이 집을 이미 칭찬했어요',
      'praise limit': `칭찬은 하루에 ${PRAISE_PER_DAY}번까지 할 수 있어요`,
    } as Record<string, string>
  )[e.message] ?? '할 수 없어요';
}
