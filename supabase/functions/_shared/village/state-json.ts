/**
 * 서버(_village_json)가 준 JSON → 규칙(rules.ts)의 VillageState. 화면(games/village/src/net/api.ts) · 기기 저장소(테스트 모드)와
 * Edge Function village-action 이 같이 쓴다 — 서버가 읽은 상태를 규칙에 넣을 때와 화면이 받은 상태를 풀 때 모양이 같아야 한다.
 * 규칙이 만든 상태는 JSON 으로 보냈다가 읽어도 그대로다 (tests/action.test.ts). 모르는 값은 기본값으로.
 */
import { CONST, FISH_IDS, GRID_MAX, LAND_SIZES, RES_IDS, SPECIALTIES, isFishId, kstDay, type ResId, type Resources } from './balance.ts';
import { isBuildingType, isRecipe } from './buildings.ts';
import { cleanFun } from './fun-data.ts';
import { MONUMENTS, STAT_IDS, noStats, type GameStats } from './monuments.ts';
import { RESIDENTS, TASKS, isFruitId, isResidentId, type ResidentId, type TaskKind } from './residents.ts';
import { dirMax, wallDir, type Ask, type Building, type BuildingState, type DailyTask, type FishCast, type News, type Resident, type VillageState, type WallDir } from './rules.ts';

const int = (v: unknown, min: number, max: number, d: number) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : d;
};
const STATES: readonly BuildingState[] = ['building', 'upgrading', 'done', 'working', 'stored'];
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.map((x) => (x ?? {}) as Record<string, unknown>) : []);

/** 서버(또는 기기 저장소)가 준 상태를 믿을 수 있는 모양으로 */
export function cleanState(raw: unknown): VillageState {
  const r = (raw ?? {}) as { nickname?: unknown; profile?: Record<string, unknown>; buildings?: unknown; residents?: unknown; requests?: unknown; daily?: unknown; sia?: unknown; catOwned?: unknown; now?: unknown; monuments?: unknown; admin?: unknown };
  const p = r.profile ?? {};
  const res = (p.resources ?? {}) as Record<string, unknown>;
  const resources = Object.fromEntries(RES_IDS.map((k) => [k, int(res[k], 0, 1e12, 0)])) as Resources;
  const buildings: Building[] = [];
  for (const b of list(r.buildings)) {
    if (!isBuildingType(b.type) || typeof b.id !== 'string') continue;
    const state: BuildingState = STATES.includes(b.state as BuildingState) ? (b.state as BuildingState) : 'done';
    const timed = state === 'building' || state === 'upgrading' || state === 'working';
    const banked = int(b.banked, 0, 1e12, 0);
    // 방향: 돌담 0 ~ 2 · 다른 장식 0 · 1 (좌우) · 나머지는 없음
    const dir = Math.min(wallDir(b.dir), dirMax(b.type));
    buildings.push({
      id: b.id, type: b.type, level: int(b.level, 1, CONST.building_max_level, 1), x: int(b.x, 0, GRID_MAX - 1, 0), y: int(b.y, 0, GRID_MAX - 1, 0), state,
      finishAt: timed ? Number(b.finishAt) || 0 : null,
      startAt: timed ? Number(b.startAt) || 0 : null,
      collectedAt: Number(b.collectedAt) || 0,
      jobN: state === 'working' ? int(b.jobN, 0, 1e6, 0) : 0,
      banked,
      // 적어 둔 양이 없으면 쌓기 시작한 시각은 뜻이 없다 (서버도 0 으로 보낸다)
      accFrom: banked > 0 ? Number(b.accFrom) || 0 : 0,
      ...(dir ? { dir: dir as WallDir } : {}),
      // 고른 레시피 (163. 그 건물 종류의 레시피가 아니면 버린다 — 없으면 첫 레시피)
      ...(isRecipe(b.type, b.recipe) ? { recipe: b.recipe } : {}),
    });
  }
  const residents: Resident[] = [];
  for (const v of list(r.residents)) {
    if (!isResidentId(v.id) || residents.some((x) => x.id === v.id)) continue;
    residents.push({ id: v.id, affinity: int(v.affinity, 0, 1e6, 0), building: typeof v.building === 'string' ? v.building : null, gifted: v.gifted === true });
  }
  // 이사 온 순서 = 십이지 순서 (고양이는 끝)
  residents.sort((a, b) => RESIDENTS.findIndex((d) => d.id === a.id) - RESIDENTS.findIndex((d) => d.id === b.id));
  const requests: Ask[] = [];
  for (const v of list(r.requests)) {
    const open = v.state === 'open' && isResidentId(v.resident) && RES_IDS.includes(v.res as ResId);
    requests.push({
      slot: int(v.slot, 0, 9, 0), state: open ? 'open' : 'wait', readyAt: open ? 0 : Number(v.readyAt) || 0,
      resident: open ? (v.resident as ResidentId) : '', res: open ? (v.res as ResId) : '', n: open ? int(v.n, 0, 1e9, 0) : 0,
      coin: open ? int(v.coin, 0, 1e9, 0) : 0, exp: open ? int(v.exp, 0, 1e9, 0) : 0, aff: open ? int(v.aff, 0, 1000, 0) : 0,
      // 163 전의 부탁 · 과일이 아닌 부탁은 ''
      item: open && v.res === 'fruit' && isFruitId(v.item) ? v.item : '',
    });
  }
  requests.sort((a, b) => a.slot - b.slot);
  const daily: DailyTask[] = [];
  for (const v of list(r.daily)) {
    if (!TASKS.some((t) => t.task === v.task)) continue;
    daily.push({ slot: int(v.slot, 0, 9, 0), task: v.task as TaskKind, n: int(v.n, 1, 1e9, 1), progress: int(v.progress, 0, 1e9, 0), claimed: v.claimed === true, coin: int(v.coin, 0, 1e9, 0), exp: int(v.exp, 0, 1e9, 0) });
  }
  daily.sort((a, b) => a.slot - b.slot);
  // 마을 소식 (163 서리). 모양이 틀린 줄은 버린다
  const news: News[] = [];
  for (const v of list(p.news)) {
    if ((v.kind !== 'took' && v.kind !== 'caught') || typeof v.who !== 'string') continue;
    news.push({ t: int(v.t, 0, 1e15, 0), kind: v.kind, who: v.who, nick: typeof v.nick === 'string' ? v.nick : '', res: RES_IDS.includes(v.res as ResId) ? (v.res as ResId) : '', n: int(v.n, 0, 1e9, 0) });
    if (news.length >= CONST.news_max) break;
  }
  // 낚시 (163). 찌의 물고기는 서버 답에서 빠져 '' 로 온다 (hideCast)
  const fc = p.fishCast && typeof p.fishCast === 'object' ? (p.fishCast as Record<string, unknown>) : null;
  const fishCast: FishCast | null = fc && typeof fc.lake === 'string'
    ? { lake: fc.lake, at: int(fc.at, 0, 1e15, 0), bite: int(fc.bite, CONST.fish_bite_min, CONST.fish_bite_max, CONST.fish_bite_min), fish: isFishId(fc.fish) ? fc.fish : '' }
    : null;
  const dex = Array.isArray(p.fishDex) ? p.fishDex : [];
  return {
    nickname: typeof r.nickname === 'string' ? r.nickname : '',
    profile: {
      name: typeof p.name === 'string' ? p.name : '', level: int(p.level, 1, CONST.max_level, 1), exp: int(p.exp, 0, 1e9, 0), resources,
      landStage: int(p.landStage, 0, LAND_SIZES.length - 1, 0), prosperity: int(p.prosperity, 0, 1e9, 0), prosperityAt: int(p.prosperityAt, 0, 1e15, 0), praiseCount: int(p.praiseCount, 0, 1e9, 0),
      // 서버는 오늘 칭찬한 마을만 보낸다 (날짜는 그 답의 서버 시각)
      praisedDay: p.praisedDay !== undefined ? int(p.praisedDay, -1e6, 1e6, 0) : typeof r.now === 'number' ? kstDay(r.now) : 0,
      praised: Array.isArray(p.praised) ? p.praised.filter((x): x is string => typeof x === 'string') : [],
      goal: int(p.goal, 0, 9999, 0), goalProgress: int(p.goalProgress, 0, 1e9, 0),
      marketDay: int(p.marketDay, -1e6, 1e6, 0), marketSold: int(p.marketSold, 0, 1e9, 0), marketSideSold: int(p.marketSideSold, 0, 1e9, 0),
      feastFrom: int(p.feastFrom, 0, 1e15, 0), feastUntil: int(p.feastUntil, 0, 1e15, 0), feastPct: int(p.feastPct, 0, 1000, 0),
      reqSeq: int(p.reqSeq, 0, 1e9, 0), dailyDay: int(p.dailyDay, -1e6, 1e6, 0), dailyBonusDay: int(p.dailyBonusDay, -1e6, 1e6, 0), roosterDay: int(p.roosterDay, -1e6, 1e6, 0),
      seoriDay: int(p.seoriDay, -1e6, 1e6, 0), seoriDone: Array.isArray(p.seoriDone) ? p.seoriDone.filter((x): x is string => typeof x === 'string').slice(0, CONST.seori_per_day) : [],
      seoriWins: int(p.seoriWins, 0, 1e9, 0), raidDay: int(p.raidDay, -1e6, 1e6, 0), raidN: int(p.raidN, 0, 1e6, 0), news,
      fishN: int(p.fishN, 0, 1000, CONST.fish_energy), fishAt: int(p.fishAt, 0, 1e15, 0), fishDex: FISH_IDS.filter((id) => dex.includes(id)), fishCast,
      specDex: SPECIALTIES.filter((id) => Array.isArray(p.specDex) && p.specDex.includes(id)),
      fun: cleanFun(p.fun),
    },
    buildings,
    sia: int(r.sia, 0, 1e12, 0),
    catOwned: r.catOwned === true,
    residents,
    requests,
    daily,
    monuments: MONUMENTS.map((m) => m.id).filter((id) => Array.isArray(r.monuments) && r.monuments.includes(id)),
    admin: r.admin === true,
  };
}

/** 서버가 준 게임 기록(_village_game_stats)을 다듬는다 (없는 값은 0) */
export function cleanStats(raw: unknown): GameStats {
  const r = (raw ?? {}) as Record<string, unknown>;
  const out = noStats();
  for (const k of STAT_IDS) out[k] = Math.max(0, Math.floor(Number(r[k]) || 0));
  return out;
}
