/**
 * 한 판의 계산. 고정 걸음(1/60초)으로 step(state, input) 을 부르면 상태가 한 걸음 나아간다.
 * Phaser·DOM·Math.random 을 쓰지 않는다 (같은 시드·같은 조작이면 언제나 같은 결과).
 * 화면은 이 상태를 그리기만 하고, 화면 없이도 수천 판을 돌려 밸런스를 볼 수 있다 (game/policy.ts).
 */
import { ARENA, BOSS_WARN_SEC, DAILY_COIN_MUL, DEV_LEVEL_PER_SEC, ENDLESS, LIMIT, PLAYER, RUN_SEC, STACKS, TICK, TICKS_PER_SEC, xpNeed, type RunMode } from '../data/balance';
import { BOSSES, BOSS_INDEX } from '../data/bosses';
import { CHARACTER_BY_ID } from '../data/characters';
import { ENEMIES, ENEMY_INDEX } from '../data/enemies';
import { ITEM, ITEMS } from '../data/items';
import { HELL_MAPS, MAPS, MAP_INDEX, hellBossDmg, type SwarmEvent } from '../data/maps';
import { PASSIVES } from '../data/passives';
import { UPGRADES, type UpgradeLevels } from '../data/upgrades';
import { FALLBACK_WEAPON, WEAPONS, WEAPON_INDEX } from '../data/weapons';
import {
  addFx, collect, edgePoint, emit, insideArena, keepIn, endlessMul, nearestEnemy, gainCoins, gainXp, healPlayer, hurtEnemy, hurtPlayer, killEnemy, makePool, makeStats, rand, recalcStats,
  spawnBoss, spawnEnemy, sweep,
} from './core';
import { runBuild, type RunBuild } from './build';
import { updateEnemies } from './enemies';
import { Grid } from './grid';
import { addWeapon, applyCard, canReroll, checkLevelUp, drawCards, openChest, pickCard } from './levelup';
import { EV, FX, MODE, type Enemy, type Input, type RunConfig, type State } from './state';
import { OUT, blocked, pushOut } from './terrain';
import { updateWeapons, weaponReady } from './weapons';

export const makeInput = (): Input => ({ mx: 0, my: 0, pick: -1, reroll: false });

/** 이 캐릭터가 들고 시작하는 무기 번호 (아직 만들지 않은 무기면 표창으로 대신한다) */
export function startWeapon(charId: RunConfig['char']): number {
  const def = WEAPONS[WEAPON_INDEX[CHARACTER_BY_ID[charId].weapon]];
  return def && weaponReady(def) ? WEAPON_INDEX[def.id] : WEAPON_INDEX[FALLBACK_WEAPON];
}

/** 새 판을 만든다 */
export function createRun(cfg: RunConfig): State {
  const hell = cfg.mode === 'hell';
  // 헬 모드: 같은 맵에 '요괴 강함'만 헬 배율을 곱하고 엽전 배율을 2배로 한 맵을 쓴다
  const base = (hell ? HELL_MAPS : MAPS)[MAP_INDEX[cfg.map] ?? 0];
  // 오늘의 도전: 잠긴 맵도 누구나 하는 판이라 엽전 배수는 들판과 같은 1 (서버의 상한도 1배로 본다, 084)
  const map = cfg.daily ? { ...base, coinMul: DAILY_COIN_MUL } : base;
  const char = CHARACTER_BY_ID[cfg.char] ?? CHARACTER_BY_ID.rat;
  const upgrades: UpgradeLevels = {};
  for (const u of UPGRADES) upgrades[u.id] = Math.max(0, Math.min(u.max, Math.floor(cfg.upgrades?.[u.id] ?? 0)));
  const s: State = {
    cfg: { ...cfg, numbers: cfg.numbers ?? true },
    endless: cfg.mode === 'endless',
    coinCap: cfg.mode === 'endless' ? map.endlessCoins : Infinity,
    hell,
    bossDmg: hell ? hellBossDmg(map.id) : 1,
    map,
    char,
    upgrades,
    rng: cfg.seed >>> 0,
    terrainSeed: (Math.imul(cfg.seed >>> 0, 2654435761) >>> 0) % 1000003,
    tick: 0,
    time: 0,
    phase: 'play',
    player: { x: 0, y: 0, hp: 0, fx: 1, fy: 0, inv: 0, moving: false, revives: 0, slow: 0, dodge: 0 },
    stats: makeStats(),
    level: 1,
    xp: 0,
    xpNext: xpNeed(1),
    kills: 0,
    bossKills: 0,
    coins: 0,
    cakes: 0,
    rerolls: 0,
    weapons: [],
    passives: [],
    stacks: STACKS.map(() => 0),
    enemies: makePool<Enemy>(LIMIT.enemyPool, () => ({
      uid: 0, kind: 0, boss: -1, x: 0, y: 0, hp: 0, maxHp: 0, r: 0, speed: 0, dmg: 0, xp: 0, flash: 0, t: 0, dead: false, cd: 0,
      pat: 0, patT: 0, sub: 0, ax: 0, ay: 0, slow: 0, hidden: false, guard: 1, look: -1, side: 0, sideT: 0, hitAt: new Int32Array(8),
    })),
    projectiles: makePool(LIMIT.projectiles, () => ({
      kind: 0, mode: 0, slot: 0, weapon: -1, x: 0, y: 0, vx: 0, vy: 0, r: 0, dmg: 0, life: 0, pierce: 0,
      sx: 0, sy: 0, tx: 0, ty: 0, t: 0, dur: 0, a: 0, b: 0, c: 0, every: 0, hit: new Int32Array(LIMIT.enemyPool), hitN: 0, dead: false,
    })),
    zones: makePool(LIMIT.zones, () => ({ kind: 0, owner: 0, slot: 0, weapon: -1, x: 0, y: 0, r: 0, delay: 0, windup: 0, life: 0, maxLife: 0, every: 1, next: 0, dmg: 0, tick: 0, slow: 0, dead: false })),
    pickups: makePool(LIMIT.pickups, () => ({ kind: 0, x: 0, y: 0, value: 0, magnet: false, dead: false })),
    fx: makePool(LIMIT.fx, () => ({ kind: 0, x: 0, y: 0, r: 0, a: 0, b: 0, life: 0, maxLife: 0, dead: false })),
    nums: makePool(LIMIT.nums, () => ({ x: 0, y: 0, v: 0, kind: 0, life: 0, dead: false })),
    grid: new Grid(LIMIT.enemyPool),
    hits: new Int32Array(LIMIT.enemyPool),
    nextUid: 1,
    normals: 0,
    spawnAcc: new Float64Array(map.spawns.length),
    spawnKind: Int32Array.from(map.spawns, (r) => ENEMY_INDEX[r.enemy] ?? 0),
    swarmKind: Int32Array.from(map.swarms, (r) => ENEMY_INDEX[r.enemy] ?? 0),
    bossKind: Int32Array.from(map.bosses, (r) => BOSS_INDEX[r.id] ?? 0),
    swarmNext: 0,
    bossNext: 0,
    bossWarned: false,
    finalUid: -1,
    cards: [0, 1, 2].map(() => ({ type: 0, def: 0, lv: 0, isNew: false })),
    cardN: 0,
    events: Array.from({ length: 48 }, () => ({ t: 0, a: 0, b: 0 })),
    evN: 0,
    killEv: false,
    dmgByWeapon: new Float64Array(WEAPONS.length),
    dmgDealt: 0,
    dmgTaken: 0,
    seenEnemy: new Uint8Array(ENEMIES.length),
    seenBoss: new Uint8Array(BOSSES.length),
    gotWeapon: new Uint8Array(WEAPONS.length),
    gotPassive: new Uint8Array(PASSIVES.length),
  };
  const sum = recalcStats(s);
  s.player.hp = s.stats.maxHp;
  s.player.revives = Math.round(sum.revive);
  s.rerolls = Math.round(sum.reroll);
  addWeapon(s, startWeapon(char.id));
  if (cfg.startAt && cfg.startAt > 0) fastForward(s, cfg.startAt);
  return s;
}

/** 개발용: sec 초 시점으로 건너뛴다. 그때까지 올랐을 법한 레벨을 무작위 카드로 채운다 */
function fastForward(s: State, sec: number) {
  s.tick = Math.round(sec * TICKS_PER_SEC);
  s.time = s.tick * TICK;
  while (swarmTime(s, s.swarmNext) < sec) s.swarmNext++;
  while (bossTime(s, s.bossNext) < sec) s.bossNext++;
  const levels = Math.floor(sec * DEV_LEVEL_PER_SEC);
  for (let i = 0; i < levels; i++) {
    s.level++;
    drawCards(s);
    const c = s.cards[Math.floor(rand(s) * s.cardN)];
    applyCard(s, c.type, c.def, c.lv);
  }
  s.xpNext = xpNeed(s.level);
  s.player.hp = s.stats.maxHp;
  s.evN = 0;
}

const PT = { x: 0, y: 0 };

/**
 * 요괴 종류에 맞는 자리에 나타나게 한다 (data/enemies.ts 의 spawn):
 *   edge 화면 밖 둘레 한 마리 · near 내 근처 바닥에 숨어서 · row 화면 밖에 한 줄로 늘어서서
 */
/** 줄지어 오는 요괴: 줄 끝과 맵 끝 담 사이에 남기는 틈 */
const ROW_MARGIN = 20;
/** 줄지어 오는 요괴가 장애물 위에 나면 비켜 서 볼 자리 (나아가는 방향으로 간격의 몇 배 — 앞이 먼저) */
const ROW_NUDGE = [1, -1, 2, -2];

function spawnByKind(s: State, kind: number) {
  const def = ENEMIES[kind];
  const p = s.player;
  if (def.spawn === 'near') {
    // 내 둘레 300~520 거리의 바닥 (장애물 위는 피한다)
    for (let tries = 0; tries < 4; tries++) {
      const a = rand(s) * Math.PI * 2;
      const d = 300 + rand(s) * 220;
      let ox = Math.cos(a) * d;
      let oy = Math.sin(a) * d;
      // 맵 밖이면 내 자리를 사이에 두고 맞은편 (거리 520 이 맵의 절반보다 짧아서 맞은편은 맵 안이다)
      if (!insideArena(p.x + ox, p.y, def.r + 20)) ox = -ox;
      if (!insideArena(p.x, p.y + oy, def.r + 20)) oy = -oy;
      const x = p.x + ox;
      const y = p.y + oy;
      if (tries < 3 && blocked(s.map.terrain, s.terrainSeed, x, y, def.r)) continue;
      spawnEnemy(s, kind, x, y);
      return;
    }
    return;
  }
  if (def.spawn === 'row') {
    // 한쪽 변에 나란히 서서 같은 방향으로 밀고 들어온다
    const side = Math.floor(rand(s) * 4);
    edgePoint(s, PT, side);
    const n = Math.round(def.extra?.row ?? 5);
    const gap = def.r * 2.3;
    const horizontal = side < 2;
    // 줄 전체가 맵 끝의 담 안쪽에 들어오게 가운데를 옮긴다 (담에 걸친 녀석들이 담에 붙어 한 점에 뭉치지 않게)
    const half = ((n - 1) / 2) * gap;
    const lim = (horizontal ? ARENA.halfW : ARENA.halfH) - def.r - ROW_MARGIN - half;
    if (lim > 0) {
      if (horizontal) PT.x = Math.max(-lim, Math.min(lim, PT.x));
      else PT.y = Math.max(-lim, Math.min(lim, PT.y));
    }
    const dx = p.x - PT.x;
    const dy = p.y - PT.y;
    const d = Math.hypot(dx, dy) || 1;
    for (let i = 0; i < n; i++) {
      if (s.enemies.n >= LIMIT.enemyPool - 6) break;
      const o = (i - (n - 1) / 2) * gap;
      let x = PT.x + (horizontal ? o : 0);
      let y = PT.y + (horizontal ? 0 : o);
      // 장애물(담·대나무·웅덩이) 위에 놓이면 나아가는 방향 앞뒤로 비켜 선다 (한 칸에 겹쳐 밀려나며 뭉치지 않게)
      if (blocked(s.map.terrain, s.terrainSeed, x, y, def.r)) {
        for (const k of ROW_NUDGE) {
          const nx = x + (dx / d) * gap * k;
          const ny = y + (dy / d) * gap * k;
          if (!insideArena(nx, ny, def.r) || blocked(s.map.terrain, s.terrainSeed, nx, ny, def.r)) continue;
          x = nx;
          y = ny;
          break;
        }
      }
      const e = spawnEnemy(s, kind, x, y);
      if (!e) break;
      e.ax = dx / d;
      e.ay = dy / d;
      // 줄에서의 내 자리 (나아가는 방향에 수직으로 얼마나 옆인가): 이만큼 옆을 겨눠서 줄이 흐트러지지 않는다
      e.patT = (horizontal ? o : 0) * -e.ay + (horizontal ? 0 : o) * e.ax;
    }
    return;
  }
  edgePoint(s, PT);
  spawnEnemy(s, kind, PT.x, PT.y);
}

// ───────────────────────── 출현: 등장 표 · 떼 · 보스 ─────────────────────────
/**
 * i번째 보스·떼가 오는 시각 (없으면 Infinity).
 * 무한 모드는 표가 끝난 뒤로도 정해진 간격마다 그 맵의 보스·떼가 번갈아 다시 온다 (data/balance.ts 의 ENDLESS)
 */
function bossTime(s: State, i: number): number {
  const list = s.map.bosses;
  if (i < list.length) return list[i].at;
  return s.endless && list.length > 0 ? RUN_SEC + (i - list.length + 1) * ENDLESS.bossEvery : Infinity;
}
function swarmTime(s: State, i: number): number {
  const list = s.map.swarms;
  if (i < list.length) return list[i].at;
  return s.endless && list.length > 0 ? RUN_SEC + (i - list.length + 0.5) * ENDLESS.swarmEvery : Infinity;
}

/** 떼로 몰려온다: n 마리가 한꺼번에 (ring 사방 · side 한쪽) */
function spawnSwarm(s: State, sw: SwarmEvent, kind: number, n: number) {
  const side = sw.shape === 'side' ? Math.floor(rand(s) * 4) : -1;
  const special = ENEMIES[kind].spawn === 'near' || ENEMIES[kind].spawn === 'row';
  for (let i = 0; i < n; i++) {
    // 풀에 보스가 들어올 자리는 남겨 둔다
    if (s.enemies.n >= LIMIT.enemyPool - 6) break;
    if (special) {
      // 숨어 있는 요괴·줄지어 오는 요괴는 제 방식대로 (줄은 한 번에 여러 마리)
      spawnByKind(s, kind);
      if (ENEMIES[kind].spawn === 'row') i += Math.round(ENEMIES[kind].extra?.row ?? 5) - 1;
      continue;
    }
    edgePoint(s, PT, side);
    spawnEnemy(s, kind, PT.x, PT.y);
  }
  emit(s, EV.swarm, kind);
}

function updateSpawns(s: State) {
  const map = s.map;
  const t = s.time;
  // 무한 모드: 4분 뒤로는 등장 수가 계속 는다 (그 밖에는 1)
  const more = endlessMul(s, ENDLESS.count);
  for (let i = 0; i < map.spawns.length; i++) {
    const row = map.spawns[i];
    if (t < row.from || t >= row.to) continue;
    const k = row.to - row.from > 10000 ? 0 : (t - row.from) / (row.to - row.from);
    s.spawnAcc[i] += (row.rate0 + (row.rate1 - row.rate0) * k) * map.power.count * more * TICK;
    while (s.spawnAcc[i] >= 1) {
      s.spawnAcc[i]--;
      if (s.normals >= LIMIT.enemies) continue;
      spawnByKind(s, s.spawnKind[i]);
    }
  }
  // 떼로 몰려오는 이벤트
  while (t >= swarmTime(s, s.swarmNext)) {
    // 표의 끝을 지나면(무한 모드) 처음부터 번갈아 다시 온다
    const i = s.swarmNext++ % map.swarms.length;
    spawnSwarm(s, map.swarms[i], s.swarmKind[i], Math.round(map.swarms[i].count * map.power.count * more));
  }
  // 보스: 등장 3초 전에 경고, 시각이 되면 등장. 표의 마지막 보스가 최종 보스 (무한 모드는 그 뒤로도 번갈아 다시 나온다)
  const at = bossTime(s, s.bossNext);
  if (t >= at - BOSS_WARN_SEC) {
    const kind = s.bossKind[s.bossNext % map.bosses.length];
    if (!s.bossWarned) {
      s.bossWarned = true;
      emit(s, EV.bossWarn, kind);
    }
    if (t >= at) {
      // 위쪽 화면 밖 (내가 맵 위쪽 벽에 붙어 있으면 아래쪽에서). 화면 쪽으로 200 들어와서 나온다
      edgePoint(s, PT, 0);
      const e = spawnBoss(s, kind, PT.x, PT.y + (PT.y < s.player.y ? 200 : -200));
      if (e) {
        if (s.bossNext === map.bosses.length - 1) s.finalUid = e.uid;
        s.bossNext++;
        s.bossWarned = false;
      }
    }
  }
}

// ───────────────────────── 투사체 ─────────────────────────
function updateProjectiles(s: State) {
  const list = s.projectiles.items;
  const enemies = s.enemies.items;
  const p = s.player;
  const n = s.projectiles.n;
  for (let i = 0; i < n; i++) {
    const pr = list[i];
    if (pr.dead) continue;
    pr.life -= TICK;
    if (pr.mode === MODE.line) {
      pr.x += pr.vx * TICK;
      pr.y += pr.vy * TICK;
      const m = collect(s, pr.x, pr.y, pr.r);
      for (let k = 0; k < m && !pr.dead; k++) {
        const e = enemies[s.hits[k]];
        // 같은 투사체는 같은 적을 한 번만 때린다 (맞힌 적을 모두 기억한다. 칸은 적 풀 크기만큼)
        const mem = Math.min(pr.hitN, pr.hit.length);
        let seen = false;
        for (let h = 0; h < mem; h++) {
          if (pr.hit[h] === e.uid) {
            seen = true;
            break;
          }
        }
        if (seen) continue;
        pr.hit[pr.hitN++ % pr.hit.length] = e.uid;
        hurtEnemy(s, e, pr.dmg, pr.weapon);
        if (pr.pierce-- <= 0) pr.dead = true;
      }
    } else if (pr.mode === MODE.lob) {
      pr.t += TICK / pr.dur;
      if (pr.t >= 1) {
        // 떨어진 자리가 터진다
        pr.dead = true;
        const m = collect(s, pr.tx, pr.ty, pr.b);
        for (let k = 0; k < m; k++) hurtEnemy(s, enemies[s.hits[k]], pr.dmg, pr.weapon);
        addFx(s, FX.burst, pr.tx, pr.ty, pr.b, 0, 0, 0.3);
      } else {
        pr.x = pr.sx + (pr.tx - pr.sx) * pr.t;
        pr.y = pr.sy + (pr.ty - pr.sy) * pr.t;
      }
    } else if (pr.mode === MODE.orbit) {
      pr.a += pr.c * TICK;
      pr.x = p.x + Math.cos(pr.a) * pr.b;
      pr.y = p.y + Math.sin(pr.a) * pr.b;
      const m = collect(s, pr.x, pr.y, pr.r);
      for (let k = 0; k < m; k++) {
        const e = enemies[s.hits[k]];
        if (s.tick - e.hitAt[pr.slot] < pr.every) continue;
        e.hitAt[pr.slot] = s.tick;
        hurtEnemy(s, e, pr.dmg, pr.weapon);
      }
    } else if (pr.mode === MODE.minion) {
      // 동료 강아지: 가까운 적을 쫓아가 문다. 내게서 너무 멀어지면 돌아온다
      pr.life = 1e9;
      let tx = p.x + Math.cos(pr.a) * 46;
      let ty = p.y + Math.sin(pr.a) * 46;
      const away = Math.hypot(pr.x - p.x, pr.y - p.y);
      if (away > 700) {
        pr.x = tx;
        pr.y = ty;
      }
      const ti = away < 420 ? nearestEnemy(s, pr.x, pr.y, 300) : -1;
      if (ti >= 0) {
        tx = enemies[ti].x;
        ty = enemies[ti].y;
      }
      const dx = tx - pr.x;
      const dy = ty - pr.y;
      const d = Math.hypot(dx, dy);
      if (d > 3) {
        const v = Math.min(d, pr.c * TICK);
        pr.x += (dx / d) * v;
        pr.y += (dy / d) * v;
        pr.vx = dx;
      }
      // 무는 간격은 강아지마다 따로 센다 (t: 다음에 물 수 있을 때까지 남은 걸음)
      if (pr.t > 0) pr.t--;
      else {
        const m = collect(s, pr.x, pr.y, pr.r);
        for (let k = 0; k < m; k++) hurtEnemy(s, enemies[s.hits[k]], pr.dmg, pr.weapon);
        if (m > 0) pr.t = pr.every;
      }
    } else {
      // 적이 쏜 것: 내게 닿으면 피해
      pr.x += pr.vx * TICK;
      pr.y += pr.vy * TICK;
      const dx = p.x - pr.x;
      const dy = p.y - pr.y;
      const rr = pr.r + PLAYER.r * 0.8;
      if (dx * dx + dy * dy < rr * rr) {
        hurtPlayer(s, pr.dmg);
        pr.dead = true;
      }
    }
    if (pr.life <= 0) pr.dead = true;
  }
}

// ───────────────────────── 지대 (독 지대 · 보스의 범위 공격) ─────────────────────────
function updateZones(s: State) {
  const list = s.zones.items;
  const enemies = s.enemies.items;
  const p = s.player;
  for (let i = 0; i < s.zones.n; i++) {
    const z = list[i];
    if (z.dead) continue;
    if (z.owner === 1) {
      if (z.delay > 0) {
        z.delay -= TICK;
        if (z.delay <= 0) {
          // 미리 보여 준 범위가 터진다
          const dx = p.x - z.x;
          const dy = p.y - z.y;
          const rr = z.r + PLAYER.r * 0.5;
          if (dx * dx + dy * dy < rr * rr && hurtPlayer(s, z.dmg) && z.slow > 0) p.slow = z.slow;
          addFx(s, FX.shock, z.x, z.y, z.r, 0, 0, 0.3);
          emit(s, EV.boom);
          z.maxLife = z.life;
          z.next = z.every;
        }
        continue;
      }
      z.life -= TICK;
      if (z.life <= 0) z.dead = true;
      else if (z.tick > 0 && --z.next <= 0) {
        // 바닥에 남은 불길·독: 그 안에 있으면 간격마다 피해
        z.next = z.every;
        const dx = p.x - z.x;
        const dy = p.y - z.y;
        if (dx * dx + dy * dy < z.r * z.r) hurtPlayer(s, z.tick);
      }
      continue;
    }
    z.life -= TICK;
    if (z.life <= 0) {
      z.dead = true;
      continue;
    }
    if (--z.next > 0) continue;
    z.next = z.every;
    const m = collect(s, z.x, z.y, z.r);
    for (let k = 0; k < m; k++) {
      const e = enemies[s.hits[k]];
      if (z.slow > 0 && e.boss < 0) e.slow = z.slow;
      hurtEnemy(s, e, z.dmg, z.weapon);
    }
  }
}

// ───────────────────────── 아이템 ─────────────────────────
/** 부적: 화면에 보이는 일반 요괴를 모두 물리친다 */
function useTalisman(s: State) {
  const p = s.player;
  const list = s.enemies.items;
  for (let i = 0; i < s.enemies.n; i++) {
    const e = list[i];
    if (e.dead || e.boss >= 0) continue;
    if (Math.abs(e.x - p.x) > 420 || Math.abs(e.y - p.y) > 800) continue;
    killEnemy(s, e, true);
  }
  addFx(s, FX.shock, p.x, p.y, 520, 0, 0, 0.45);
}

function collectItem(s: State, kind: number, value: number) {
  switch (kind) {
    case ITEM.gemS:
    case ITEM.gemM:
    case ITEM.gemL:
      gainXp(s, value);
      break;
    case ITEM.coin:
      gainCoins(s, value);
      break;
    case ITEM.cake:
      s.cakes++;
      healPlayer(s, ITEMS.cakeHeal);
      break;
    case ITEM.pouch:
      // 복주머니: 바닥의 구슬·엽전을 모두 끌어당긴다
      for (let i = 0; i < s.pickups.n; i++) if (s.pickups.items[i].kind <= ITEM.coin) s.pickups.items[i].magnet = true;
      break;
    case ITEM.talisman:
      useTalisman(s);
      break;
    case ITEM.chest:
      openChest(s);
      break;
  }
  emit(s, EV.pick, kind);
}

function updatePickups(s: State) {
  const p = s.player;
  const list = s.pickups.items;
  const reach = s.stats.pickup * s.stats.pickup;
  const touch = PLAYER.r + ITEMS.touch;
  const step = PLAYER.magnetSpeed * TICK;
  for (let i = 0; i < s.pickups.n; i++) {
    const it = list[i];
    if (it.dead) continue;
    const dx = p.x - it.x;
    const dy = p.y - it.y;
    const d2 = dx * dx + dy * dy;
    if (!it.magnet) {
      if (d2 > reach) continue;
      it.magnet = true;
    }
    const d = Math.sqrt(d2);
    if (d <= touch + step) {
      it.dead = true;
      collectItem(s, it.kind, it.value);
      continue;
    }
    it.x += (dx / d) * step;
    it.y += (dy / d) * step;
  }
}

function tickLife<T extends { life: number; dead: boolean }>(list: T[], n: number) {
  for (let i = 0; i < n; i++) {
    list[i].life -= TICK;
    if (list[i].life <= 0) list[i].dead = true;
  }
}

/** 부활: 체력을 절반 채우고 둘레의 일반 요괴를 날려 버린다 */
function revive(s: State) {
  const p = s.player;
  p.revives--;
  p.hp = Math.round(s.stats.maxHp * 0.5);
  p.inv = Math.round(PLAYER.reviveInvSec * TICKS_PER_SEC);
  const r2 = PLAYER.reviveBlastR * PLAYER.reviveBlastR;
  const list = s.enemies.items;
  for (let i = 0; i < s.enemies.n; i++) {
    const e = list[i];
    if (e.dead || e.boss >= 0) continue;
    const dx = e.x - p.x;
    const dy = e.y - p.y;
    if (dx * dx + dy * dy < r2) killEnemy(s, e, true);
  }
  sweep(s.enemies);
  addFx(s, FX.shock, p.x, p.y, PLAYER.reviveBlastR, 0, 0, 0.45);
  emit(s, EV.revive);
}

// ───────────────────────── 한 걸음 ─────────────────────────
export function step(s: State, input: Input) {
  s.evN = 0;
  s.killEv = false;
  if (s.phase === 'levelup') {
    // 레벨업 중에는 게임이 멈추고 카드 고르기만 받는다
    if (input.reroll && canReroll(s)) {
      s.rerolls--;
      drawCards(s);
    } else if (input.pick >= 0) pickCard(s, input.pick);
    return;
  }
  if (s.phase !== 'play') return;
  s.tick++;
  s.time = s.tick * TICK;

  // 이동 (조작은 이동뿐이다)
  const p = s.player;
  let mx = input.mx;
  let my = input.my;
  const len = Math.hypot(mx, my);
  if (len > 1) {
    mx /= len;
    my /= len;
  }
  p.moving = len > 0.01;
  if (p.slow > 0) p.slow--;
  if (p.moving) {
    // 야광귀에게 맞으면 잠시 절반 빠르기
    const speed = s.stats.speed * (p.slow > 0 ? 0.5 : 1);
    p.x += mx * speed * TICK;
    p.y += my * speed * TICK;
    // 지형: 대나무·담·물길은 지나갈 수 없다 (비스듬히 닿으면 미끄러지듯 돌아간다)
    if (pushOut(s.map.terrain, s.terrainSeed, p.x, p.y, PLAYER.r, true)) {
      p.x = OUT.x;
      p.y = OUT.y;
    }
    // 맵의 끝: 담 너머로는 갈 수 없다 (ARENA)
    keepIn(p, PLAYER.r);
    p.fx = mx / Math.min(1, len);
    p.fy = my / Math.min(1, len);
  }
  if (p.inv > 0) p.inv--;
  if (p.dodge > 0) p.dodge--;
  if (s.stats.regen > 0 && p.hp < s.stats.maxHp) p.hp = Math.min(s.stats.maxHp, p.hp + s.stats.regen * TICK);

  updateSpawns(s);
  s.grid.build(s.enemies.items, s.enemies.n, p.x, p.y);
  updateEnemies(s);
  updateWeapons(s);
  updateProjectiles(s);
  updateZones(s);
  updatePickups(s);
  tickLife(s.fx.items, s.fx.n);
  tickLife(s.nums.items, s.nums.n);

  // 죽은 것을 풀로 돌려보낸다
  sweep(s.enemies);
  sweep(s.projectiles);
  sweep(s.zones);
  sweep(s.pickups);
  sweep(s.fx);
  sweep(s.nums);
  let normals = 0;
  for (let i = 0; i < s.enemies.n; i++) if (s.enemies.items[i].boss < 0) normals++;
  s.normals = normals;

  if (s.phase !== 'play') return; // 최종 보스를 물리쳐 끝났다
  // 무한 모드의 시간 상한 (서버가 받는 가장 긴 판. 실제로는 한참 전에 죽는다)
  if (s.endless && s.time >= ENDLESS.maxSec) p.hp = 0;
  if (p.hp <= 0) {
    if (p.revives > 0 && !(s.endless && s.time >= ENDLESS.maxSec)) revive(s);
    else {
      p.hp = 0;
      s.phase = 'over';
      emit(s, EV.over);
      return;
    }
  }
  checkLevelUp(s);
}

/** 지금 살아 있는 보스 (없으면 null). 여럿이면 가장 늦게 나온 것 */
export function activeBoss(s: State): Enemy | null {
  let best: Enemy | null = null;
  for (let i = 0; i < s.enemies.n; i++) {
    const e = s.enemies.items[i];
    if (e.boss >= 0 && !e.dead && (!best || e.uid > best.uid)) best = e;
  }
  return best;
}

/** 판 결과 (4단계에서 이 모양 그대로 저장한다: survival_runs) */
export interface RunSummary {
  map: string;
  character: string;
  /** 모드 (없으면 4분 모드: 예전에 보관해 둔 결과) */
  mode?: RunMode;
  /** 생존 시간 (초. 4분 모드는 최대 240, 무한 모드는 죽을 때까지) */
  time: number;
  kills: number;
  level: number;
  /** 주운 엽전 (포기·게임 오버여도 지급) */
  coins: number;
  cleared: boolean;
  bossKills: number;
  cakes: number;
  /** 도감: 이번 판에 만난 요괴·보스, 얻은 무기·패시브의 id */
  codex: Codex;
  /** 든 무기·패시브와 무기별 피해 (결과 화면의 빌드 요약용. 서버에는 보내지 않는다) */
  build?: RunBuild;
}

export interface Codex {
  enemies: string[];
  bosses: string[];
  weapons: string[];
  passives: string[];
}

const marked = <T extends { id: string }>(flags: Uint8Array, defs: readonly T[]) => defs.filter((_, i) => flags[i] === 1).map((d) => d.id);

export function summarize(s: State): RunSummary {
  return {
    map: s.map.id,
    character: s.char.id,
    mode: s.endless ? 'endless' : s.hell ? 'hell' : 'normal',
    time: Math.min(s.endless ? ENDLESS.maxSec : RUN_SEC, Math.floor(s.time)),
    kills: s.kills,
    level: s.level,
    coins: Math.floor(s.coins),
    cleared: s.phase === 'clear' && !s.endless,
    bossKills: s.bossKills,
    cakes: s.cakes,
    codex: {
      enemies: marked(s.seenEnemy, ENEMIES),
      bosses: marked(s.seenBoss, BOSSES),
      weapons: marked(s.gotWeapon, WEAPONS),
      passives: marked(s.gotPassive, PASSIVES),
    },
    build: runBuild(s),
  };
}
