/**
 * 저장된 JSON(ov_world.state · ov_profiles.state) · 기기 저장소 → 규칙의 World · Profile. 모르는 값은 기본값으로.
 * 규칙이 만든 상태는 JSON 으로 보냈다가 읽어도 그대로다 (tests/rules.test.ts).
 */
import { CONST, MAX_LEVEL, MONSTER_BY_ID, TINTS, isBuildingId, isDecoId, kstDay } from './data.ts';
import { newProfile, newWorld, TUT_DONE, type Job, type Mail, type News, type Placed, type Profile, type World } from './rules.ts';

const int = (v: unknown, min: number, max: number, d: number) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : d;
};
const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const strs = (v: unknown, max = 500): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, max) : []);
const BIG = 1e13;

function cleanJob(v: unknown): Job | undefined {
  const j = obj(v);
  if (j.k !== 'build' && j.k !== 'up' && j.k !== 're') return undefined;
  if (j.k === 're' && !isBuildingId(j.to)) return undefined;
  return { k: j.k, end: num(j.end), ...(j.k === 're' ? { to: j.to as string } : {}) };
}
function cleanMail(v: unknown): Mail | null {
  const m = obj(v);
  if (typeof m.text !== 'string') return null;
  const out: Mail = { t: num(m.t), text: m.text.slice(0, 200) };
  for (const k of ['money', 'wood', 'stone', 'dev'] as const) if (typeof m[k] === 'number') out[k] = Math.floor(m[k] as number);
  if (typeof m.by === 'string') out.by = m.by;
  return out;
}

export function cleanWorld(raw: unknown): World {
  const r = obj(raw);
  const w = newWorld();
  w.r = int(r.r, CONST.start_radius, CONST.max_radius, CONST.start_radius);
  for (const [id, v] of Object.entries(obj(r.items))) {
    const p = obj(v);
    if (typeof p.o !== 'string' || !(isBuildingId(p.t) || isDecoId(p.t))) continue;
    const sp = obj(p.spent);
    const item: Placed = {
      id, o: p.o, t: p.t as string, x: int(p.x, -CONST.max_radius, CONST.max_radius, 0), y: int(p.y, -CONST.max_radius, CONST.max_radius, 0),
      lv: int(p.lv, 1, MAX_LEVEL, 1), acc: num(p.acc), bank: Math.max(0, num(p.bank)), taken: Math.max(0, num(p.taken)), dev: int(p.dev, 0, BIG, 0),
      spent: { m: int(sp.m, 0, BIG, 0), w: int(sp.w, 0, BIG, 0), s: int(sp.s, 0, BIG, 0) }, tint: int(p.tint, 0, TINTS.length - 1, 0),
    };
    const job = cleanJob(p.job);
    if (job) item.job = job;
    if (p.rare === 1) item.rare = 1;
    w.items[id] = item;
  }
  for (const [k, v] of Object.entries(obj(r.seen))) if (typeof v === 'number') w.seen[k] = v;
  for (const [k, v] of Object.entries(obj(r.joined))) if (typeof v === 'number') w.joined[k] = v;
  for (const [k, v] of Object.entries(obj(r.mail))) {
    const box = (Array.isArray(v) ? v : []).map(cleanMail).filter((m): m is Mail => !!m);
    if (box.length) w.mail[k] = box.slice(-CONST.mail_max);
  }
  for (const [k, v] of Object.entries(obj(r.net))) w.net[k] = strs(v, 8);
  return w;
}

export function cleanProfile(raw: unknown, t: number): Profile {
  const r = obj(raw);
  const p = newProfile(num(r.joinedAt, t) || t);
  if (!Object.keys(r).length) return p;
  p.money = int(r.money, 0, BIG, p.money);
  p.wood = int(r.wood, 0, BIG, p.wood);
  p.stone = int(r.stone, 0, BIG, p.stone);
  p.dev = int(r.dev, 0, BIG, 0);
  p.keep = int(r.keep, 0, BIG, 0);
  p.stage = int(r.stage, 0, 2, 0) as 0 | 1 | 2;
  p.day = int(r.day, 0, 1e7, kstDay(t));
  p.albaN = int(r.albaN, 0, 99, 0);
  p.albaDone = strs(r.albaDone, 50);
  p.seoriN = int(r.seoriN, 0, 99, 0);
  p.seoriDone = strs(r.seoriDone, 50);
  p.demolishN = int(r.demolishN, 0, 99, 0);
  p.attendDay = int(r.attendDay, -1, 1e7, -1);
  p.upkeepDay = int(r.upkeepDay, 0, 1e7, kstDay(t));
  p.tut = int(r.tut, -1, TUT_DONE, 0);
  p.seq = int(r.seq, 0, 1e9, 0);
  p.news = (Array.isArray(r.news) ? r.news : [])
    .map((v) => obj(v))
    .filter((n) => typeof n.text === 'string')
    .slice(0, CONST.news_max)
    .map((n): News => ({ t: num(n.t), text: String(n.text).slice(0, 200), ...(typeof n.by === 'string' ? { by: n.by } : {}) }));
  const seen = new Set<string>();
  p.monsters = (Array.isArray(r.monsters) ? r.monsters : [])
    .map((v) => obj(v))
    .filter((m) => typeof m.id === 'string' && !!MONSTER_BY_ID[m.id as string] && !seen.has(m.id as string) && !!seen.add(m.id as string))
    .map((m) => ({ id: m.id as string, home: typeof m.home === 'string' ? m.home : null }));
  return p;
}
