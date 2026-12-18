/**
 * 서버(_nyang_json)가 준 JSON → 규칙(rules.ts)의 NyangState. 화면(games/nyang/src/net/api.ts)과
 * Edge Function nyang-action 이 같이 쓴다 — 서버가 읽은 상태를 규칙에 넣을 때와 화면이 받은 상태를 풀 때 모양이 같아야 한다.
 * 모르는 값은 기본값으로 (숫자는 문자열 숫자도 받는다).
 */
import { POT_START, isPlantId } from './balance.ts';
import type { AtticLayout, Cat, NyangState, Photo, Placed, Pot, Present, Profile, RoomLayout } from './rules.ts';

export const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
export const numOrNull = (v: unknown) => (v == null ? null : num(v));
export const strOrNull = (v: unknown) => (typeof v === 'string' ? v : null);
export function cleanPresent(v: unknown): Present | null {
  const r = v as Record<string, unknown> | null;
  if (!r || typeof r !== 'object') return null;
  const kind = String(r.kind);
  if (kind !== 'coin' && kind !== 'seed' && kind !== 'toy' && kind !== 'furniture') return null;
  return { kind, id: String(r.id ?? ''), n: num(r.n, 1) };
}
export function cleanItems(v: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (v && typeof v === 'object' && !Array.isArray(v)) for (const [k, n] of Object.entries(v)) if (num(n) > 0) out[k] = num(n);
  return out;
}
export function cleanCat(raw: unknown): Cat {
  const r = (raw ?? {}) as Record<string, unknown>;
  return {
    slot: num(r.slot, 1), name: String(r.name ?? ''), color: String(r.color ?? 'white') as Cat['color'], pattern: typeof r.pattern === 'string' ? r.pattern : null,
    personality: String(r.personality ?? 'calm') as Cat['personality'], adoptedAt: num(r.adoptedAt), calcAt: num(r.calcAt), fedAt: num(r.fedAt), fedAmount: num(r.fedAmount),
    waterAt: num(r.waterAt), poopBase: num(r.poopBase), poopAt: num(r.poopAt), moodVal: num(r.moodVal), moodAt: num(r.moodAt), love: num(r.love),
    sickAt: numOrNull(r.sickAt), cureAt: numOrNull(r.cureAt), wellAt: num(r.wellAt), petDay: num(r.petDay, -1), petLove: num(r.petLove), petAt: num(r.petAt),
    playAt: num(r.playAt), playToy: strOrNull(r.playToy), playDay: num(r.playDay, -1), playLove: num(r.playLove), brushDay: num(r.brushDay, -1),
    churuDay: num(r.churuDay, -1), churuN: num(r.churuN), presentAt: num(r.presentAt), present: cleanPresent(r.present),
    seen: Array.isArray(r.seen) ? r.seen.map(String) : [],
    treatDay: num(r.treatDay, -1), treatN: num(r.treatN), nipAt: num(r.nipAt),
  };
}
export function cleanPot(raw: unknown): Pot | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  if (!isPlantId(r.plant)) return null;
  return { slot: num(r.slot, 1), plant: r.plant, plantedAt: num(r.plantedAt), grown: num(r.grown), waterAt: numOrNull(r.waterAt) };
}
export function cleanLayout(v: unknown): RoomLayout {
  const r = v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const out: RoomLayout = {};
  if (Array.isArray(r.items))
    out.items = r.items
      .map((x): Placed | null => {
        if (!x || typeof x !== 'object') return null;
        const p = x as Placed;
        // flip(좌우 뒤집기, 136)은 true 일 때만 남는다 — 빠뜨리면 다시 읽을 때 · 서버가 저장할 때 뒤집기가 지워진다
        return { id: String(p.id ?? ''), x: num(p.x), y: num(p.y), ...(p.flip === true ? { flip: true } : {}) };
      })
      .filter((x): x is Placed => !!x);
  for (const k of ['wall', 'floor', 'window', 'vase'] as const) if (typeof r[k] === 'string') out[k] = r[k] as string;
  return out;
}
export function cleanAttic(v: unknown): AtticLayout {
  const l = cleanLayout(v);
  return l.items ? { items: l.items } : {};
}
export function cleanPhoto(raw: unknown): Photo {
  const r = (raw ?? {}) as Record<string, unknown>;
  const m = r.mate as Record<string, unknown> | null;
  return {
    id: num(r.id), slot: num(r.slot, 1), name: String(r.name ?? ''), color: String(r.color ?? 'white'), behavior: String(r.behavior ?? 'sit'), pose: String(r.pose ?? 'sit'),
    face: num(r.face, 1) < 0 ? -1 : 1, mate: m && typeof m === 'object' ? { slot: num(m.slot), color: String(m.color ?? 'white'), pose: String(m.pose ?? 'sit') } : null, at: num(r.at),
  };
}
export function cleanState(raw: unknown): NyangState {
  const r = (raw ?? {}) as Record<string, unknown>;
  const p = (r.profile ?? {}) as Record<string, unknown>;
  const profile: Profile = {
    coins: num(p.coins), seq: num(p.seq), visitAt: num(p.visitAt), bonusDay: num(p.bonusDay, -1), careDays: num(p.careDays), siaDay: num(p.siaDay, -1),
    siaToday: num(p.siaToday), siaDue: num(p.siaDue), siaPaid: num(p.siaPaid), sia: num(p.sia),
    items: cleanItems(p.items), furniture: Array.isArray(p.furniture) ? p.furniture.map(String) : [], pseq: num(p.pseq),
    pots: num(p.pots, POT_START), buySeq: num(p.buySeq), layout: cleanLayout(p.layout), photoSeq: num(p.photoSeq),
    attic: cleanAttic(p.attic),
    // 놓아주기 (2026-12-18) — 옛 저장본에는 없다
    releaseDay: num(p.releaseDay, -1), released: num(p.released), keepRoom: num(p.keepRoom), keepTop: num(p.keepTop),
  };
  const pots = (Array.isArray(r.pots) ? r.pots : []).map(cleanPot).filter((x): x is Pot => !!x);
  const album = (Array.isArray(r.album) ? r.album : []).map(cleanPhoto);
  const out: NyangState = { profile, cats: (Array.isArray(r.cats) ? r.cats : []).map(cleanCat), pots, album };
  // 서버 시각 (화면이 늦게 온 옛 상태를 버리는 데 쓴다)
  if (typeof r.now === 'number' || typeof r.now === 'string') out.now = num(r.now);
  return out;
}

