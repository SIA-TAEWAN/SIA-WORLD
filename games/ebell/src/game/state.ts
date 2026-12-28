/**
 * 저장되는 진행 상태와 이야기 규칙: 조건(if) · 일어나는 일(do) · 장면 진행 · 서브 이야기 · 엔딩 갈래.
 * 화면이 없는 순수한 코드라 그대로 시험한다 (tests/state.test.ts).
 */
import { CHAPTERS, ENDINGS, HIDDEN, NOTES, SIDES, ZONES, sceneOf, zoneOf } from '../data/index.ts';
import { ACCS } from '../data/items.ts';
import { KNIGHT } from '../data/knights.ts';
import { KNIGHTS, type Cond, type Do, type KnightId, type Opt, type Say, type Scene, type Side, type Step, type Thing, type Zone } from '../data/types.ts';
import { MAX_LV, MAX_PLUS, MAX_POTION, knightStat, needExp, upCost, type Diff } from '../sim/rules.ts';
import { member, type Member } from '../sim/world.ts';

export const SAVE_V = 1;
export interface Save {
  v: number; diff: Diff;
  /** 지금 있는 구역 · 가 본 구역 · 깬 구역 */
  zone: string; seen: string[]; cleared: string[];
  flags: string[]; knights: KnightId[]; party: KnightId[]; fix: KnightId[] | null;
  lv: number; exp: number;
  /** 무기 단계(0 · 1) · 강화(0 … 5) · 숨은 기술을 넣은 칸 · 낀 장신구 */
  tier: Partial<Record<KnightId, number>>; plus: Partial<Record<KnightId, number>>; hidden: KnightId[]; slot: Partial<Record<KnightId, 0 | 1>>; worn: Partial<Record<KnightId, string[]>>;
  accs: string[]; potions: number; ore: number; gold: number;
  /** 한 번 쓴 것 ('구역:id') · 본 장면 · 쪽지 · 만난 적 */
  used: string[]; scenes: string[]; notes: string[]; foes: string[];
  /** 서브 이야기: 단계 (없으면 0) · 끝낸 것 */
  sides: Record<string, number>; sideDone: string[];
  bell: boolean; endings: string[]; time: number;
  /** 보스 최단 기록 (초) */
  best: Record<string, number>;
  /** 보스 연속 도전의 가장 좋은 기록: n 몇 번째까지 이겼나 · secs 거기까지 걸린 시간(초). 해 본 적 없으면 null */
  rush: { n: number; secs: number } | null;
}
export function newSave(diff: Diff = 1, endings: string[] = []): Save {
  return { v: SAVE_V, diff, zone: '1-1', seen: [], cleared: [], flags: [], knights: ['kai'], party: ['kai'], fix: ['kai'], lv: 1, exp: 0, tier: {}, plus: {}, hidden: [], slot: {}, worn: {}, accs: [], potions: 2, ore: 0, gold: 0, used: [], scenes: [], notes: [], foes: [], sides: {}, sideDone: [], bell: endings.length > 0, endings: [...endings], time: 0, best: {}, rush: null };
}
const isK = (s: string): s is KnightId => (KNIGHTS as readonly string[]).includes(s);
const strs = (v: unknown, max: number): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length <= 40).slice(0, max) : []);
const num = (v: unknown, lo: number, hi: number, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.floor(v))) : d);
/** 받아 온 저장 값을 믿지 않고 모양을 다시 맞춘다 (깨졌으면 null) */
export function fixSave(raw: unknown): Save | null {
  if (!raw || typeof raw !== 'object') return null; const r = raw as Record<string, unknown>, s = newSave();
  if (r.v !== SAVE_V || typeof r.zone !== 'string' || !zoneOf(r.zone)) return null;
  s.diff = num(r.diff, 0, 2, 1) as Diff; s.zone = r.zone; s.seen = strs(r.seen, 80).filter((z) => !!zoneOf(z)); s.cleared = strs(r.cleared, 80).filter((z) => !!zoneOf(z)); s.flags = strs(r.flags, 200);
  s.knights = strs(r.knights, 6).filter(isK); if (!s.knights.includes('kai')) s.knights.unshift('kai');
  s.party = strs(r.party, 6).filter(isK).filter((k) => s.knights.includes(k)); const fx = r.fix === null ? null : strs(r.fix, 2).filter(isK).filter((k) => s.knights.includes(k)); s.fix = fx && fx.length ? fx : null;
  s.lv = num(r.lv, 1, MAX_LV, 1); s.exp = num(r.exp, 0, 1e7, 0);
  const rec = <V>(v: unknown, f: (x: unknown) => V | undefined): Partial<Record<KnightId, V>> => { const o: Partial<Record<KnightId, V>> = {}; if (v && typeof v === 'object') for (const k of KNIGHTS) { const q = f((v as Record<string, unknown>)[k]); if (q !== undefined) o[k] = q; } return o; };
  s.tier = rec(r.tier, (x) => (x === 1 ? 1 : undefined)); s.plus = rec(r.plus, (x) => (typeof x === 'number' ? num(x, 0, MAX_PLUS, 0) : undefined)); s.hidden = strs(r.hidden, 6).filter(isK); s.slot = rec(r.slot, (x) => (x === 0 || x === 1 ? x : undefined));
  s.accs = strs(r.accs, 20).filter((a) => ACCS.some((q) => q.id === a)); s.worn = rec(r.worn, (x) => { const l = strs(x, 2).filter((a) => s.accs.includes(a)); return l.length ? l : undefined; });
  s.potions = num(r.potions, 0, MAX_POTION, 0); s.ore = num(r.ore, 0, 999, 0); s.gold = num(r.gold, 0, 999999, 0);
  s.used = strs(r.used, 900); s.scenes = strs(r.scenes, 600); s.notes = strs(r.notes, 200); s.foes = strs(r.foes, 60); s.sideDone = strs(r.sideDone, 20).filter((id) => SIDES.some((q) => q.id === id));
  s.sides = {}; if (r.sides && typeof r.sides === 'object') for (const q of SIDES) { const v = (r.sides as Record<string, unknown>)[q.id]; if (typeof v === 'number') s.sides[q.id] = num(v, 0, q.steps.length, 0); }
  s.bell = r.bell === true; s.endings = strs(r.endings, 4).filter((e) => ENDINGS.some((q) => q.id === e)); s.time = num(r.time, 0, 1e8, 0);
  s.best = {}; if (r.best && typeof r.best === 'object') for (const [k, v] of Object.entries(r.best as Record<string, unknown>)) if (zoneOf(k) && typeof v === 'number') s.best[k] = num(v, 1, 99999, 99999);
  if (r.rush && typeof r.rush === 'object') { const q = r.rush as Record<string, unknown>, n = num(q.n, 0, 20, 0); if (n > 0) s.rush = { n, secs: num(q.secs, 1, 99999, 99999) }; }
  fitParty(s); return s;
}

// ── 조건 ──
export const chapterDone = (s: Save, n: number): boolean => { const c = CHAPTERS.find((q) => q.n === n); return !!c && s.cleared.includes(c.zones[c.zones.length - 1].id); };
export function ok(s: Save, cond: Cond[] | undefined, active: KnightId = s.party[0]): boolean {
  for (const c of cond ?? []) {
    const neg = c.startsWith('!'), q = neg ? c.slice(1) : c, at = q.indexOf(':'), k = q.slice(0, at), v = q.slice(at + 1); let r: boolean;
    if (k === 'f') r = s.flags.includes(v); else if (k === 'k') r = s.knights.includes(v as KnightId); else if (k === 'ch') r = chapterDone(s, Number(v)); else if (k === 'z') r = s.cleared.includes(v);
    else if (k === 'sd') r = s.sideDone.includes(v); else if (k === 's') { const [id, n] = v.split('='); r = !s.sideDone.includes(id) && sideOpen(s, id) && (s.sides[id] ?? 0) === Number(n); } else if (k === 'a') r = active === v; else r = false;
    if (r === neg) return false;
  }
  return true;
}

// ── 일어나는 일 ──
/** 화면이 알려 줄 것: 얻은 것 한 줄 · 엔딩 */
export interface Out { toast: string[]; ending?: string }
const add = (l: string[], v: string): void => { if (!l.includes(v)) l.push(v); };
export function fitParty(s: Save): void {
  if (s.fix) { s.party = s.fix.filter((k) => s.knights.includes(k)); if (!s.party.length) s.party = ['kai']; return; }
  s.party = s.party.filter((k, i) => s.knights.includes(k) && s.party.indexOf(k) === i).slice(0, 2);
  for (const k of s.knights) { if (s.party.length >= 2) break; if (!s.party.includes(k)) s.party.push(k); }
}
export function apply(s: Save, dos: Do[] | undefined, out: Out = { toast: [] }): Out {
  for (const d of dos ?? []) {
    const [k, a, b] = d.split(':');
    if (k === 'flag') add(s.flags, a); else if (k === 'unflag') s.flags = s.flags.filter((f) => f !== a);
    else if (k === 'join' && isK(a)) { if (!s.knights.includes(a)) { s.knights.push(a); out.toast.push(`${KNIGHT[a].name} 합류!`); } fitParty(s); }
    else if (k === 'weapon' && isK(a)) { if (!s.tier[a]) { s.tier[a] = 1; out.toast.push(`${KNIGHT[a].name}의 무기: ${KNIGHT[a].weapons[1]}`); } }
    else if (k === 'skill' && isK(a)) { if (!s.hidden.includes(a)) { s.hidden.push(a); s.slot[a] ??= 1; out.toast.push(`숨은 기술: ${KNIGHT[a].hidden.name}`); } }
    else if (k === 'give') {
      if (a === 'potion') { if (s.potions < MAX_POTION) { s.potions++; out.toast.push('물약 +1'); } else { s.gold += 30; out.toast.push('물약이 가득해 30골드로 받았다'); } }
      else if (a === 'ore') { const n = Number(b) + (allWorn(s).includes('lucky') ? 1 : 0); s.ore += n; out.toast.push(`강화 재료 +${n}`); }
      else if (a === 'gold') { s.gold += Number(b); out.toast.push(`${b}골드`); }
      else if (a === 'acc') { const q = ACCS.find((x) => x.id === b); if (q && !s.accs.includes(b)) { s.accs.push(b); out.toast.push(`장신구: ${q.name}`); } else if (q) { s.gold += 100; out.toast.push('같은 장신구라 100골드로 받았다'); } }
    }
    else if (k === 'note') { const n = NOTES.find((x) => x.id === a); if (n && !s.notes.includes(a)) { s.notes.push(a); out.toast.push(`쪽지: ${n.name}`); } }
    else if (k === 'fix') { s.fix = a === 'none' ? null : a.split(',').filter(isK); fitParty(s); }
    else if (k === 'bell') s.bell = true;
    else if (k === 'side') s.sides[a] ??= 0;
    else if (k === 'ending') out.ending = a;
  }
  return out;
}
const allWorn = (s: Save): string[] => s.party.flatMap((k) => s.worn[k] ?? []);

// ── 장면 ──
export type Beat = { t: 'say'; say: Say } | { t: 'ask'; ask: string; opts: Opt[]; warn: boolean } | { t: 'end' };
/** 장면을 한 줄씩 넘긴다. do 는 지나가는 순간 일어난다 */
export class Play {
  private stack: { steps: Step[]; i: number }[]; readonly out: Out = { toast: [] }; private wait: Opt[] | null = null; log: Say[] = [];
  constructor(private s: Save, readonly scene: Scene, private active: () => KnightId = () => s.party[0]) { this.stack = [{ steps: scene.steps, i: 0 }]; }
  next(): Beat {
    if (this.wait) throw new Error('고르기를 기다리는 중');
    for (;;) {
      const top = this.stack[this.stack.length - 1]; if (!top) return { t: 'end' };
      if (top.i >= top.steps.length) { this.stack.pop(); continue; }
      const st = top.steps[top.i++];
      if (Array.isArray(st)) { this.log.push(st); return { t: 'say', say: st }; }
      if ('do' in st) { apply(this.s, st.do, this.out); continue; }
      if ('ask' in st) { this.wait = st.opts; return { t: 'ask', ask: st.ask, opts: st.opts, warn: !!st.warn }; }
      this.stack.push({ steps: ok(this.s, st.if, this.active()) ? st.then : st.else ?? [], i: 0 });
    }
  }
  choose(i: number): void { const o = this.wait?.[i]; if (!o) return; this.wait = null; apply(this.s, o.do, this.out); if (o.then) this.stack.push({ steps: o.then, i: 0 }); }
  /** 건너뛰기: 고르기가 나올 때까지 (또는 끝까지) 넘긴다 */
  skip(): Beat { for (;;) { const b = this.next(); if (b.t !== 'say') return b; } }
}
/** 화면 없이 끝까지 (시험 · 건너뛰기): 고르기는 pick 이 고른다 */
export function runScene(s: Save, id: string, zone?: string, pick: (ask: string, opts: Opt[]) => number = () => 0): Out {
  const sc = sceneOf(id, zone); if (!sc) return { toast: [] }; const p = new Play(s, sc);
  for (;;) { const b = p.next(); if (b.t === 'end') break; if (b.t === 'ask') p.choose(pick(b.ask, b.opts)); }
  add(s.scenes, sceneKey(id, zone)); return p.out;
}
export const sceneKey = (id: string, zone?: string): string => (zone ? zone.split('-')[0] : 's') + '/' + id;

// ── 서브 이야기 ──
/** 인물 도감: 이 사람을 만났는가 (data/people.ts 의 at — 구역에 가 봤다 · k:기사가 합류 · foe:싸워 봤다 · side:이야기:n 번째 단계를 지났다) */
export const metPerson = (s: Save, at: string[]): boolean => at.some((c) => { const [k, a, n] = c.split(':'); return k === 'k' ? s.knights.includes(a as KnightId) : k === 'foe' ? s.foes.includes(a) : k === 'side' ? s.sideDone.includes(a) || (s.sides[a] ?? 0) > Number(n ?? 0) : s.seen.includes(c); });
export const sideOpen = (s: Save, id: string): boolean => { const q = SIDES.find((x) => x.id === id); return !!q && (id in s.sides || ok(s, q.open)); };
/** 지금 진행할 수 있는 서브 이야기와 그 단계 */
export const sidesNow = (s: Save): { side: Side; step: number }[] => SIDES.filter((q) => !s.sideDone.includes(q.id) && sideOpen(s, q.id)).map((side) => ({ side, step: Math.min(side.steps.length - 1, s.sides[side.id] ?? 0) }));
/** 서브 이야기의 단계를 하나 넘긴다. 끝이면 보상 */
export function sideStep(s: Save, id: string, out: Out = { toast: [] }): Out {
  const q = SIDES.find((x) => x.id === id); if (!q || s.sideDone.includes(id)) return out; const n = (s.sides[id] ?? 0) + 1; s.sides[id] = n;
  if (n >= q.steps.length) { s.sideDone.push(id); apply(s, q.reward, out); out.toast.push(`'${q.name}' 끝 — ${q.done}`); } else out.toast.push(`${q.name}: ${q.steps[n].goal}`);
  return out;
}

// ── 구역 ──
export interface Placed { thing: Thing; side?: string; used: boolean; key: string }
/** 이 구역에 지금 놓인 것들 */
export function thingsOf(s: Save, z: Zone, active: KnightId = s.party[0]): Placed[] {
  const out: Placed[] = [];
  for (const t of z.things ?? []) { if (!ok(s, t.if, active)) continue; const key = z.id + ':' + t.id; out.push({ thing: t, used: s.used.includes(key), key }); }
  for (const { side, step } of sidesNow(s)) { const st = side.steps[step]; if (st.zone === z.id) out.push({ thing: st.thing, side: side.id, used: false, key: z.id + ':' + st.thing.id }); }
  return out;
}
/** npc 가 지금 틀 장면 */
export const talkOf = (s: Save, t: Thing, active: KnightId): string | null => t.talk?.find((q) => ok(s, q.if, active))?.scene ?? null;
/** 다음 · 앞 구역 (같은 장 안에서, 그리고 장의 끝에서 다음 장으로) */
export function nextZone(id: string): string | null { if (id === HIDDEN?.id) return null; const i = ZONES.findIndex((z) => z.id === id), n = ZONES[i + 1]; return n && n.id !== HIDDEN?.id ? n.id : null; }
export function prevZone(id: string): string | null { const i = ZONES.findIndex((z) => z.id === id), z = ZONES[i], p = ZONES[i - 1]; return z && p && p.id.split('-')[0] === z.id.split('-')[0] ? p.id : null; }
/** 구역을 깼다: 처음이면 그 구역의 레벨까지 바로 오른다 */
export function clearZone(s: Save, z: Zone, exp: number, out: Out = { toast: [] }): { first: boolean; out: Out } {
  const first = !s.cleared.includes(z.id); if (first) s.cleared.push(z.id);
  const before = s.lv; if (first && s.lv < z.lv) { s.lv = Math.min(MAX_LV, z.lv); s.exp = 0; }
  s.exp += exp; while (s.lv < MAX_LV && s.exp >= needExp(s.lv)) { s.exp -= needExp(s.lv); s.lv++; } if (s.lv >= MAX_LV) s.exp = 0;
  if (s.lv > before) out.toast.push(`레벨 ${s.lv}`);
  return { first, out };
}
/** 시대 지도: 3장을 끝낸 뒤 열린다. 가 본 마을과 저장 지점이 있는 구역으로 갈 수 있다 */
export const mapOpen = (s: Save): boolean => chapterDone(s, 3);
export const mapZones = (s: Save): Zone[] => ZONES.filter((z) => z.id !== HIDDEN?.id && s.seen.includes(z.id) && (z.kind === 'town' || (z.things ?? []).some((t) => t.t === 'save')));
/** 숨은 보스방: '끊긴 다리' 를 끝내면 시대 지도에서 간다 */
export const hiddenOpen = (s: Save): boolean => !!HIDDEN && s.flags.includes('era_bridge');

// ── 편성 · 성장 ──
export function members(s: Save, ids: KnightId[] = s.party): Member[] {
  return ids.map((id) => { const st = knightStat(KNIGHT[id], s.lv, s.tier[id] ?? 0, s.plus[id] ?? 0); return member(id, st.hp, st.atk, { hidden: s.hidden.includes(id) ? s.slot[id] ?? 1 : null, accs: s.worn[id] ?? [] }); });
}
/** 싸울 기사들: 무와의 싸움은 여섯 모두 */
export const partyFor = (s: Save, z: Zone): KnightId[] => (z.boss === 'mu' && !s.fix ? [...s.knights] : s.party);
export function setParty(s: Save, ids: KnightId[]): boolean { if (s.fix) return false; const l = ids.filter((k, i) => s.knights.includes(k) && ids.indexOf(k) === i).slice(0, 2); if (!l.length) return false; s.party = l; fitParty(s); return true; }
export function upgrade(s: Save, id: KnightId): boolean { const p = s.plus[id] ?? 0, c = upCost(p); if (p >= MAX_PLUS || s.ore < c.ore || s.gold < c.gold) return false; s.ore -= c.ore; s.gold -= c.gold; s.plus[id] = p + 1; return true; }
export function wear(s: Save, id: KnightId, acc: string): void {
  if (!s.accs.includes(acc)) return; const l = s.worn[id] ?? []; if (l.includes(acc)) { s.worn[id] = l.filter((a) => a !== acc); return; }
  for (const k of KNIGHTS) if (k !== id && s.worn[k]?.includes(acc)) s.worn[k] = s.worn[k]!.filter((a) => a !== acc); // 하나뿐인 물건이다
  s.worn[id] = [...l, acc].slice(-2);
}
export const buyPotion = (s: Save): boolean => { const c = 40 + s.lv * 4; if (s.potions >= MAX_POTION || s.gold < c) return false; s.gold -= c; s.potions++; return true; };
export const potionCost = (s: Save): number => 40 + s.lv * 4;

// ── 보스 연속 도전 ──
/** 이긴 보스들과 차례로 다시 싸운다 (이야기 순서, 숨은 보스는 맨 끝). 조건은 기록 도전과 같고, 체력과 물약은 다음 보스로 이어진다. 보상은 없고 기록만 남는다 */
export const rushZones = (s: Save): Zone[] => ZONES.filter((z) => z.kind === 'boss' && !!z.boss && s.cleared.includes(z.id));
/** 이긴 보스가 둘은 있어야 '연속' 이다 */
export const rushOpen = (s: Save): boolean => rushZones(s).length >= 2;
/** 연속 도전의 물약 수 · 보스를 이길 때마다 잃은 체력에서 돌려받는 몫 (쓰러진 기사도 이만큼 채워 일어난다) */
export const RUSH_POTIONS = 3, RUSH_REST = 0.5;
/** 다음 보스로 넘어갈 때의 체력 (가득 = 1) */
export const rushRest = (hp: number, max: number): number => { const r = Math.min(1, Math.max(0, hp / Math.max(1, max))); return r + (1 - r) * RUSH_REST; };
/** 기록을 적는다: 더 여러 번째까지 갔거나, 같은 곳까지 더 빨리 갔을 때만. 새 기록이면 true */
export function rushNote(s: Save, n: number, secs: number): boolean {
  const t = Math.max(1, Math.round(secs)), old = s.rush; if (n <= 0 || (old && (n < old.n || (n === old.n && t >= old.secs)))) return false;
  s.rush = { n, secs: t }; return true;
}
/** 초 → '3분 12초' */
export const clock = (secs: number): string => { const t = Math.max(0, Math.round(secs)), m = Math.floor(t / 60); return m ? `${m}분 ${t % 60}초` : `${t}초`; };

// ── 엔딩 ──
export const sideCount = (s: Save): { knight: number; era: number } => ({ knight: SIDES.filter((q) => q.kind === 'knight' && s.sideDone.includes(q.id)).length, era: SIDES.filter((q) => q.kind === 'era' && s.sideDone.includes(q.id)).length });
/** 종을 울렸을 때의 엔딩: 여섯이 모이기 전이면 혼자의 종, 모였으면 서브 이야기에 따라 */
export function endingAtBell(s: Save): 'one' | 'ashen' | 'six' { if (s.knights.length < 6) return 'one'; const c = sideCount(s); return c.knight >= 6 && c.era >= 4 ? 'six' : 'ashen'; }
/** 여섯이 모이기 전에 종을 울릴 수 있는가 (5장에서 제안을 거절한 뒤, 또는 한 번 끝낸 뒤 새로 시작) */
export const canRingAlone = (s: Save): boolean => s.bell && s.knights.length < 6;
export function finish(s: Save, id: string): void { add(s.endings, id); }
/** 12개를 다 끝낸 진엔딩인가 */
export const allSides = (s: Save): boolean => SIDES.length > 0 && SIDES.every((q) => s.sideDone.includes(q.id));
