/**
 * 시아보글 규칙 엔진 (화면 · 서버 공용, 1인 · 2인 같은 엔진).
 *
 *   const s = createGame({ seed, players: [{ character: 'rat' }], startRegion: 1 });
 *   step(s, [input1P, input2P?]);   // 1틱 (1/60초). s 를 그 자리에서 바꾸고 s 를 돌려준다
 *
 * 입력은 사람마다 비트 (INPUT.LEFT · RIGHT · JUMP · FIRE). 점프 · 쏘기는 누른 순간에만, 거품 밟고 오르기는 점프를 누르고 있을 때.
 * 모든 계산은 정수 (config.ts). 상태는 JSON 으로 저장했다 되살려도 그대로 이어진다 (서버가 지역마다 저장).
 */
import {
  BODY, BOSS_BODY, BUBBLE, BUBBLE_RULES, COLS, CROSS, CROSSES, H, INPUT, ITEM_AT, LIVES, MAX_LIVES, PHYS, REGIONS, ROUND_COUNT,
  ROUNDS_PER_REGION, ROWS, SCORE, SIN64, TILE, TIMES, WALL, ALL_LETTERS, LETTERS, chainScore, foodValue, idiv, losesLife,
} from './config.ts';
import { randInt, seedState } from './rng.ts';
import { ROUNDS } from './rounds.ts';
import type { Bolt, Boss, Bubble, BubbleKind, Enemy, EnemyType, Fireball, Flame, GameState, Item, ItemKind, Player, RoundDef, Shot, ShotKind, Strike, Water } from './types.ts';
import { SPAWNS, WALKERS } from './validate.ts';

export interface GameOptions {
  seed: number;
  players: { character: string }[];
  startRegion: number;
}

const T = TILE;
const MIN_X = WALL * T;
const MAX_X = (COLS - WALL) * T;
/** 나는 것들이 내려갈 수 있는 가장 아래 (바닥 위) */
const FLOOR_Y = (ROWS - 1) * T;
/** 판 전체 폭 (단위) */
const W_ALL = COLS * T;

// ---------- 판 칸 ----------

const solidCache = new Map<number, Uint8Array>();
function solidOf(def: RoundDef): Uint8Array {
  let g = solidCache.get(def.n);
  if (!g) {
    g = new Uint8Array(COLS * ROWS);
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) g[r * COLS + c] = def.rows[r].charCodeAt(c) === 35 ? 1 : 0;
    solidCache.set(def.n, g);
  }
  return g;
}
export const roundDef = (n: number): RoundDef => ROUNDS[n - 1];
/** 지역의 대장전 라운드 */
export const bossRoundOf = (round: number) => (idiv(round - 1, ROUNDS_PER_REGION) + 1) * ROUNDS_PER_REGION;
export const regionOf = (round: number) => idiv(round - 1, ROUNDS_PER_REGION) + 1;

/** 발 높이 feet 바로 아래 줄에 몸(x, w) 밑을 받칠 발판이 있나 */
function supportAt(g: Uint8Array, x: number, w: number, feet: number): boolean {
  if (feet % T !== 0) return false;
  const r = feet / T;
  if (r < 0 || r >= ROWS) return false;
  const c0 = idiv(x + 64, T);
  const c1 = idiv(x + w - 65, T);
  for (let c = c0; c <= c1; c++) if (c >= 0 && c < COLS && g[r * COLS + c]) return true;
  return false;
}

interface Body { x: number; y: number; vx: number; vy: number; grounded: boolean }

/** 걷는 몸 한 틱: 좌우 (벽에 막힘) → 중력 → 발판에 내려섬 (위에서만) → 아래 구멍이면 위에서. 벽에 닿았으면 true */
function moveBody(g: Uint8Array, b: Body, w: number, h: number): boolean {
  let wall = false;
  b.x += b.vx;
  if (b.x < MIN_X) { b.x = MIN_X; wall = true; }
  if (b.x > MAX_X - w) { b.x = MAX_X - w; wall = true; }
  if (b.grounded) {
    if (supportAt(g, b.x, w, b.y + h)) { b.vy = 0; return wall; }
    b.grounded = false;
  }
  b.vy = Math.min(b.vy + PHYS.gravity, PHYS.maxFall);
  const pf = b.y + h;
  b.y += b.vy;
  if (b.vy < 0 && b.y < T) { b.y = T; b.vy = 0; }
  if (b.vy > 0) {
    const nf = b.y + h;
    for (let R = Math.max(0, idiv(pf + T - 1, T)); R * T <= nf && R < ROWS; R++) {
      if (supportAt(g, b.x, w, R * T)) { b.y = R * T - h; b.vy = 0; b.grounded = true; break; }
    }
  }
  if (b.y >= H) b.y -= H;
  return wall;
}

const overlap = (ax: number, ay: number, aw: number, ah: number, bx: number, by: number, bw: number, bh: number, inset: number) =>
  ax + inset < bx + bw - inset && bx + inset < ax + aw - inset && ay + inset < by + bh - inset && by + inset < ay + ah - inset;

// ---------- 만들기 ----------

export function createGame(opts: GameOptions): GameState {
  const n = opts.players.length;
  if (n < 1 || n > 2) throw new Error('bad players');
  if (!Number.isInteger(opts.startRegion) || opts.startRegion < 1 || opts.startRegion > REGIONS) throw new Error('bad region');
  const s: GameState = {
    rules: BUBBLE_RULES, seed: opts.seed, rng: seedState(opts.seed), tick: 0, startRegion: opts.startRegion,
    round: 0, phase: 'intro', phaseT: 0, hurryT: 0, hurry: false, next: 0, freeze: 0, nextId: 1,
    players: opts.players.map((p, idx) => newPlayer(idx, p.character)),
    enemies: [], bubbles: [], items: [], shots: [], waters: [], bolts: [], flames: [],
    fireballs: [], flood: null, storm: null, strikes: [], boss: null,
    regionsCleared: [], ending: 'none', roundItems: [], specialT: 0, events: [],
  };
  goRound(s, (opts.startRegion - 1) * ROUNDS_PER_REGION + 1);
  s.events = [];
  return s;
}

function newPlayer(idx: number, character: string): Player {
  const sp = SPAWNS[idx];
  return {
    idx, character, x: sp.x * T, y: sp.y * T, vx: 0, vy: 0, dir: sp.dir, grounded: true, mode: 'play', timer: 0, invuln: 0,
    lives: LIVES, score: 0, extendIdx: 0, letters: 0, fireCd: 0, prev: 0,
    shoes: false, candyRange: false, candySpeed: false, candyRate: false,
    walkT: 0, fired: 0, jumps: 0, pops: 0, waterPops: 0, specialPops: 0, crossPops: [0, 0, 0], fireCross: false, carried: 0,
  };
}

function placePlayer(p: Player) {
  const sp = SPAWNS[p.idx];
  p.x = sp.x * T; p.y = sp.y * T; p.vx = 0; p.vy = 0; p.dir = sp.dir; p.grounded = true; p.carried = 0;
}

/** 라운드 n 을 처음부터 (테스트 · 개발 화면용. 서버 다시 돌리기는 쓰지 않는다) */
export function jumpToRound(s: GameState, n: number) {
  if (!Number.isInteger(n) || n < 1 || n > ROUND_COUNT) throw new Error('bad round');
  goRound(s, n);
}

function goRound(s: GameState, n: number) {
  s.round = n;
  const def = roundDef(n);
  s.phase = 'intro'; s.phaseT = 0; s.hurryT = 0; s.hurry = false; s.freeze = 0; s.next = 0; s.specialT = 0;
  s.bubbles = []; s.items = []; s.shots = []; s.waters = []; s.bolts = []; s.flames = []; s.roundItems = [];
  // 십자가 효과는 그 라운드에서만
  s.fireballs = []; s.flood = null; s.storm = null; s.strikes = [];
  for (const p of s.players) p.fireCross = false;
  s.enemies = def.enemies.map((e) => newEnemy(s, e.type, e.x * T, e.y * T, e.dir, false));
  s.boss = def.boss ? newBoss(def.region) : null;
  for (const p of s.players) {
    if (p.mode === 'out') continue;
    if (p.mode === 'dead') {
      if (p.lives <= 0) { p.mode = 'out'; s.events.push({ t: 'out', p: p.idx }); continue; }
      p.mode = 'play';
    }
    // 라운드 시작 뒤 잠깐은 다치지 않는다 (요괴가 자리를 잡는 동안)
    p.invuln = TIMES.invuln;
    placePlayer(p);
  }
  s.events.push({ t: 'round', round: n });
}

function newEnemy(s: GameState, type: EnemyType, x: number, y: number, dir: 1 | -1, angry: boolean): Enemy {
  return { id: s.nextId++, type, x, y, vx: 0, vy: type === 'ghost' ? 1 : 0, dir, grounded: false, angry, t: 0, cd: 60 + randInt(s, 60), base: type === 'wing' ? y : type === 'reaper' ? 8 : 90 + randInt(s, 90) };
}

function newBoss(region: number): Boss {
  const hp = region === REGIONS ? 100 : 20 + region * 4;
  const sp = 8 + region;
  return { region, x: 14 * T, y: 3 * T, vx: sp, vy: sp, hp, maxHp: hp, t: 0, cd: 120, flash: 0, dying: 0, lastHit: 0 };
}

// ---------- 한 틱 ----------

export function step(s: GameState, inputs: readonly number[]): GameState {
  s.events = [];
  if (s.phase === 'over' || s.phase === 'ending') return s;
  s.tick++;
  s.phaseT++;
  const def = roundDef(s.round);
  const g = solidOf(def);
  if (s.phase === 'intro') {
    for (const p of s.players) p.prev = (inputs[p.idx] ?? 0) & 15;
    if (s.phaseT >= TIMES.intro) { s.phase = 'play'; s.phaseT = 0; }
    return s;
  }
  for (const p of s.players) updatePlayer(s, g, p, (inputs[p.idx] ?? 0) & 15);
  updateBubbles(s, def);
  if (s.freeze > 0) s.freeze--;
  else for (const e of [...s.enemies]) updateEnemy(s, def, g, e);
  if (s.boss) updateBoss(s);
  updateShots(s);
  updateWaters(s, g);
  updateBolts(s);
  updateFlames(s, g);
  updateCrosses(s);
  updateItems(s, g);
  collide(s);
  if (s.phase === 'play') {
    spawnSpecials(s, def);
    spawnItems(s, g);
    hurry(s, def);
    if (s.phase === 'play' && roundClear(s)) startClear(s, def);
  }
  if (s.players.every((p) => p.mode === 'out')) {
    s.phase = 'over';
    s.events.push({ t: 'over' });
    return s;
  }
  if (s.phase === 'clear' && s.phaseT >= TIMES.clear) {
    if (s.next > ROUND_COUNT) {
      s.phase = 'ending';
      s.events.push({ t: 'ending', ending: s.ending === 'true' ? 'true' : 'normal' });
    } else goRound(s, s.next);
  }
  return s;
}

// ---------- 사람 ----------

function updatePlayer(s: GameState, g: Uint8Array, p: Player, inp: number) {
  const pressed = inp & ~p.prev;
  p.prev = inp;
  if (p.mode === 'dead') {
    if (--p.timer <= 0) {
      if (p.lives > 0) { p.mode = 'play'; p.invuln = TIMES.invuln; placePlayer(p); }
      else { p.mode = 'out'; s.events.push({ t: 'out', p: p.idx }); }
    }
    return;
  }
  if (p.mode === 'out') return;
  if (p.invuln > 0) p.invuln--;
  if (p.fireCd > 0) p.fireCd--;
  if (p.carried) return;
  const d = (inp & INPUT.RIGHT ? 1 : 0) - (inp & INPUT.LEFT ? 1 : 0);
  if (d) p.dir = d as 1 | -1;
  const sp = p.grounded ? (p.shoes ? PHYS.walkShoes : PHYS.walk) : (p.shoes ? PHYS.airShoes : PHYS.air);
  p.vx = d * sp;
  if (p.grounded && d) p.walkT++;
  if (pressed & INPUT.JUMP && p.grounded) {
    p.vy = -PHYS.jump; p.grounded = false; p.jumps++;
    s.events.push({ t: 'jump', p: p.idx });
  }
  if (pressed & INPUT.FIRE && p.fireCd === 0) fire(s, p);
  moveBody(g, p, BODY, BODY);
}

function fire(s: GameState, p: Player) {
  if (p.fireCross && !roundDef(s.round).boss) {
    // 불십자가: 거품 대신 불꽃 (거품 수 제한과 상관없이)
    p.fireCd = p.candyRate ? BUBBLE.fireCdCandy : BUBBLE.fireCd;
    p.fired++;
    const x = Math.min(Math.max(p.x + p.dir * T, MIN_X - T), MAX_X - T);
    const f: Fireball = { id: s.nextId++, x, y: p.y, vx: p.dir * CROSS.fireSpeed, owner: p.idx };
    s.fireballs.push(f);
    s.events.push({ t: 'fire', p: p.idx });
    crossKillIn(s, f.x, f.y, BODY, BODY, p.idx);
    return;
  }
  if (s.bubbles.length >= BUBBLE.max) {
    const old = s.bubbles.findIndex((b) => b.kind === 'empty' && b.phase === 'float');
    if (old < 0) return;
    s.bubbles.splice(old, 1);
  }
  p.fireCd = p.candyRate ? BUBBLE.fireCdCandy : BUBBLE.fireCd;
  p.fired++;
  let x = p.x + p.dir * (T + 64);
  let phase: Bubble['phase'] = 'shot';
  if (x < MIN_X || x > MAX_X - BODY) { x = Math.min(Math.max(x, MIN_X), MAX_X - BODY); phase = 'float'; }
  const sp = p.candySpeed ? BUBBLE.shotSpeedCandy : BUBBLE.shotSpeed;
  s.bubbles.push(newBubble(s, 'empty', x, p.y, phase, p.dir * sp, p.candyRange ? BUBBLE.shotTicksCandy : BUBBLE.shotTicks, p.idx));
  s.events.push({ t: 'fire', p: p.idx });
  if (phase === 'shot') shotHits(s, s.bubbles[s.bubbles.length - 1]);
}

function newBubble(s: GameState, kind: BubbleKind, x: number, y: number, phase: Bubble['phase'], vx: number, shotT: number, owner: number): Bubble {
  return { id: s.nextId++, kind, x, y, phase, vx, shotT, age: 0, owner, enemy: null, letter: 0 };
}

function kill(s: GameState, p: Player, byReaper: boolean) {
  p.mode = 'dead'; p.timer = TIMES.dead; p.carried = 0;
  const lose = losesLife(s.round, byReaper);
  if (lose) p.lives--;
  p.vx = 0; p.vy = 0;
  p.shoes = false; p.candyRange = false; p.candySpeed = false; p.candyRate = false;
  s.events.push({ t: 'die', p: p.idx });
  // 저승사자는 물러가고 서둘러 시간은 처음부터 (원작과 같이).
  // 목숨이 그대로인 쓰러짐(1지역 일반 요괴)은 시계를 되돌리지 않는다 — 일부러 쓰러져 저승사자를 무한히 미루지 못하게
  if (!lose) return;
  s.enemies = s.enemies.filter((e) => e.type !== 'reaper');
  s.hurryT = 0; s.hurry = false;
}

function addScore(s: GameState, pi: number, v: number) {
  const p = s.players[pi];
  if (!p) return;
  p.score += v;
  while (p.extendIdx < SCORE.extend.length && p.score >= SCORE.extend[p.extendIdx]) {
    p.extendIdx++;
    if (p.lives < MAX_LIVES) p.lives++;
    s.events.push({ t: 'extend', p: pi });
  }
}

/** 움직일 수 있는 사람 중 (x, y) 에서 가장 가까운 사람 */
function nearest(s: GameState, x: number, y: number): Player | null {
  let best: Player | null = null;
  let bd = 0;
  for (const p of s.players) {
    if (p.mode !== 'play') continue;
    const d = Math.abs(p.x - x) + Math.abs(p.y - y);
    if (!best || d < bd) { best = p; bd = d; }
  }
  return best;
}

// ---------- 거품 ----------

function shotHits(s: GameState, b: Bubble) {
  for (let i = 0; i < s.enemies.length; i++) {
    const e = s.enemies[i];
    if (e.type === 'reaper') continue;
    if (overlap(b.x, b.y, BODY, BODY, e.x, e.y, BODY, BODY, 64)) {
      s.enemies.splice(i, 1);
      b.kind = 'trap'; b.enemy = e.type; b.phase = 'float'; b.age = 0;
      s.events.push({ t: 'trap', p: b.owner, enemy: e.type });
      return;
    }
  }
  const bo = s.boss;
  if (bo && !bo.dying && overlap(b.x, b.y, BODY, BODY, bo.x, bo.y, BOSS_BODY, BOSS_BODY, 64)) {
    s.bubbles.splice(s.bubbles.indexOf(b), 1);
    hitBoss(s, 1, b.owner);
  }
}

function updateBubbles(s: GameState, def: RoundDef) {
  const tx = def.flow.x * T;
  const ty = def.flow.y * T;
  for (const b of [...s.bubbles]) {
    b.age++;
    if (b.phase === 'shot') {
      b.x += b.vx;
      let stop = false;
      if (b.x < MIN_X) { b.x = MIN_X; stop = true; }
      if (b.x > MAX_X - BODY) { b.x = MAX_X - BODY; stop = true; }
      if (--b.shotT <= 0) stop = true;
      if (stop) b.phase = 'float';
      shotHits(s, b);
      continue;
    }
    const life = b.kind === 'empty' ? BUBBLE.emptyLife : b.kind === 'trap' ? BUBBLE.trapLife : BUBBLE.specialLife;
    if (b.age >= life) {
      s.bubbles.splice(s.bubbles.indexOf(b), 1);
      if (b.kind === 'trap' && b.enemy) {
        s.enemies.push(newEnemy(s, b.enemy, b.x, b.y, b.x < 16 * T ? 1 : -1, true));
        s.events.push({ t: 'escape', enemy: b.enemy });
      }
      continue;
    }
    const sp = BUBBLE.floatSpeed;
    if (b.y > ty + 64) b.y -= sp;
    else if (b.y < ty - 64) b.y += idiv(sp, 2);
    else if (b.x < tx - 32) b.x += sp;
    else if (b.x > tx + 32) b.x -= sp;
    else b.x += (b.age >> 4) & 1 ? 2 : -2;
  }
  // 서로 밀어 뭉치게 (겹친 만큼 조금씩)
  const fl = s.bubbles;
  for (let i = 0; i < fl.length; i++) {
    const a = fl[i];
    if (a.phase !== 'float') continue;
    for (let j = i + 1; j < fl.length; j++) {
      const b = fl[j];
      if (b.phase !== 'float') continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      if (dx > -448 && dx < 448 && dy > -448 && dy < 448) {
        const sx = dx > 0 ? 1 : dx < 0 ? -1 : 1;
        const sy = dy > 0 ? 1 : dy < 0 ? -1 : 0;
        a.x -= sx * 3; b.x += sx * 3;
        a.y -= sy * 2; b.y += sy * 2;
      }
    }
  }
  for (const b of fl) {
    if (b.x < MIN_X) b.x = MIN_X;
    if (b.x > MAX_X - BODY) b.x = MAX_X - BODY;
    if (b.y < T) b.y = T;
    if (b.y > FLOOR_Y - BODY) b.y = FLOOR_Y - BODY;
  }
}

/** 사람 pi 가 거품 b 를 터뜨림 */
function pop(s: GameState, b: Bubble, pi: number) {
  const p = s.players[pi];
  if (b.kind === 'empty' || b.kind === 'trap') {
    // 붙어 있는 빈 거품 · 갇힌 거품이 같이 터진다
    const chain: Bubble[] = [b];
    const inChain = new Set<number>([b.id]);
    for (let k = 0; k < chain.length; k++) {
      const c = chain[k];
      for (const o of s.bubbles) {
        if (inChain.has(o.id) || o.phase !== 'float' || (o.kind !== 'empty' && o.kind !== 'trap')) continue;
        const dx = o.x - c.x;
        const dy = o.y - c.y;
        if (dx * dx + dy * dy <= BUBBLE.touch * BUBBLE.touch) { inChain.add(o.id); chain.push(o); }
      }
    }
    s.bubbles = s.bubbles.filter((o) => !inChain.has(o.id));
    const traps = chain.filter((c) => c.kind === 'trap');
    const empties = chain.length - traps.length;
    const score = empties * SCORE.emptyPop + (traps.length ? chainScore(traps.length) : 0);
    addScore(s, pi, score);
    p.pops += chain.length;
    for (const c of traps) dropFood(s, c.x, c.y, foodValue(traps.length));
    s.events.push({ t: 'pop', p: pi, bubbles: chain.length, enemies: traps.length, score });
    if (traps.length >= 3) s.bubbles.push(letterBubble(s));
    return;
  }
  s.bubbles.splice(s.bubbles.indexOf(b), 1);
  p.pops++;
  p.specialPops++;
  const ci = b.kind === 'fire' ? 0 : b.kind === 'water' ? 1 : b.kind === 'thunder' ? 2 : -1;
  if (ci >= 0) p.crossPops[ci]++;
  s.events.push({ t: 'special', kind: b.kind, p: pi });
  if (b.kind === 'water') {
    p.waterPops++;
    s.waters.push({ id: s.nextId++, x: b.x, y: b.y, dir: p.dir, vy: 0, trail: [], owner: pi, kills: 0, t: 0 });
  } else if (b.kind === 'thunder') {
    s.bolts.push({ id: s.nextId++, x: b.x, y: b.y, vx: -p.dir * 128, owner: pi, kills: 0, hitBoss: false });
  } else if (b.kind === 'fire') {
    s.flames.push({ id: s.nextId++, x: b.x, y: b.y, w: BODY, falling: true, ttl: 600, owner: pi, kills: 0 });
  } else if (b.kind === 'letter') {
    p.letters |= 1 << b.letter;
    addScore(s, pi, SCORE.letter);
    s.events.push({ t: 'letter', p: pi, letter: b.letter });
    if (p.letters === ALL_LETTERS) {
      p.letters = 0;
      if (p.lives < MAX_LIVES) p.lives++;
      s.events.push({ t: 'extend', p: pi });
      // 다음 라운드로 바로 (대장전 라운드에서는 그대로 계속)
      if (s.phase === 'play' && !roundDef(s.round).boss) {
        s.phase = 'clear'; s.phaseT = TIMES.clear - 60; s.next = s.round + 1;
        s.enemies = []; s.bubbles = s.bubbles.filter((o) => o.kind !== 'trap');
        s.events.push({ t: 'skip', from: s.round, to: s.next });
      }
    }
  }
}

function letterBubble(s: GameState): Bubble {
  const b = newBubble(s, 'letter', 15 * T, FLOOR_Y - BODY, 'float', 0, 0, -1);
  b.letter = randInt(s, LETTERS.length);
  return b;
}

function dropFood(s: GameState, x: number, y: number, value: number, kind: 'food' | 'diamond' = 'food') {
  const vx = (randInt(s, 2) ? 1 : -1) * (16 + randInt(s, 32));
  s.items.push({ id: s.nextId++, kind, x, y, vx, vy: -96, grounded: false, value, ttl: TIMES.foodLife });
}

// ---------- 요괴 ----------

function enemySpeed(def: RoundDef, e: Enemy) {
  return e.angry ? idiv(def.speed * 3, 2) : def.speed;
}

function updateEnemy(s: GameState, def: RoundDef, g: Uint8Array, e: Enemy) {
  e.t++;
  if (e.cd > 0) e.cd--;
  const sp = enemySpeed(def, e);
  const tgt = nearest(s, e.x, e.y);
  if (WALKERS.includes(e.type)) {
    if (e.type === 'spring') {
      if (e.grounded) { e.vy = -idiv(PHYS.jump * 3, 4); e.grounded = false; }
      e.vx = e.dir * sp;
      if (moveBody(g, e, BODY, BODY)) e.dir = -e.dir as 1 | -1;
      return;
    }
    if (e.grounded) {
      e.vx = e.dir * sp;
      // 발판 끝: 사람이 아래에 있으면 떨어지고, 아니면 돌아선다
      if (!supportAt(g, e.x + e.vx, BODY, e.y + BODY) && !(tgt && tgt.y > e.y + T)) { e.dir = -e.dir as 1 | -1; e.vx = e.dir * sp; }
      // 사람이 위에 있으면 가끔 뛰어오름
      if (tgt && e.cd === 0 && tgt.y < e.y - 2 * T && Math.abs(tgt.x - e.x) < 8 * T) {
        e.cd = 60;
        if (randInt(s, 3) === 0) { e.vy = -PHYS.jump; e.grounded = false; }
      }
    }
    if (moveBody(g, e, BODY, BODY)) e.dir = -e.dir as 1 | -1;
    if (e.base > 0) e.base--;
    if (tgt && e.base === 0 && e.type !== 'wisp' && e.grounded) {
      const dx = tgt.x - e.x;
      if (Math.abs(tgt.y - e.y) < T && Math.sign(dx) === e.dir && Math.abs(dx) < 14 * T) {
        throwShot(s, e);
        e.base = (e.angry ? 90 : 150) + randInt(s, 90);
      }
    }
    return;
  }
  if (e.type === 'ghost') {
    e.x += e.dir * sp;
    e.y += (e.vy > 0 ? 1 : -1) * sp;
    if (e.x < MIN_X) { e.x = MIN_X; e.dir = 1; }
    if (e.x > MAX_X - BODY) { e.x = MAX_X - BODY; e.dir = -1; }
    if (e.y < T) { e.y = T; e.vy = 1; }
    if (e.y > FLOOR_Y - BODY) { e.y = FLOOR_Y - BODY; e.vy = -1; }
    return;
  }
  if (e.type === 'wing') {
    e.x += e.dir * sp;
    if (e.x < MIN_X) { e.x = MIN_X; e.dir = 1; }
    if (e.x > MAX_X - BODY) { e.x = MAX_X - BODY; e.dir = -1; }
    if (tgt) e.base += tgt.y > e.base ? 2 : tgt.y < e.base ? -2 : 0;
    e.base = Math.min(Math.max(e.base, 2 * T), FLOOR_Y - BODY - 2 * T);
    e.y = e.base + idiv(SIN64[(e.t * 2) & 63] * 384, 256);
    return;
  }
  if (e.type === 'laser') {
    e.y += idiv(sp, 3) + 1;
    if (e.y >= H) e.y -= H;
    if (tgt) {
      const dx = tgt.x - e.x;
      if (dx > T) e.x += 4; else if (dx < -T) e.x -= 4;
      if (e.base > 0) e.base--;
      if (e.base === 0 && Math.abs(dx) < 2 * T && tgt.y > e.y) {
        addShot(s, 'laser', e.x + 192, e.y + BODY, 128, 512, 0, 96, 0);
        e.base = e.angry ? 100 : 160;
      }
    }
    e.x = Math.min(Math.max(e.x, MIN_X), MAX_X - BODY);
    return;
  }
  // 저승사자: 벽을 뚫고 가장 가까운 사람에게, 점점 빨라짐
  if (e.t % 90 === 0 && e.base < 36) e.base++;
  if (tgt) {
    const dx = tgt.x - e.x;
    const dy = tgt.y - e.y;
    e.x += Math.sign(dx) * Math.min(e.base, Math.abs(dx));
    e.y += Math.sign(dy) * Math.min(e.base, Math.abs(dy));
    e.dir = dx < 0 ? -1 : 1;
  }
}

function throwShot(s: GameState, e: Enemy) {
  const y = e.y + 128;
  if (e.type === 'rock') addShot(s, 'rock', e.x + (e.dir > 0 ? BODY : -T), y, T, T, e.dir * 48, 0, 0);
  else if (e.type === 'fire') addShot(s, 'fire', e.x + (e.dir > 0 ? BODY : -384), y, 384, T, e.dir * 40, 0, 0);
  else if (e.type === 'bottle') addShot(s, 'bottle', e.x + (e.dir > 0 ? BODY : -T), y, T, T, e.dir * 72, 0, -e.dir * 2);
}

function addShot(s: GameState, kind: ShotKind, x: number, y: number, w: number, h: number, vx: number, vy: number, ax: number) {
  s.shots.push({ id: s.nextId++, kind, x, y, w, h, vx, vy, ax, t: 0 });
}

function updateShots(s: GameState) {
  s.shots = s.shots.filter((o: Shot) => {
    o.t++;
    o.vx += o.ax;
    o.x += o.vx;
    o.y += o.vy;
    if (o.x < MIN_X - o.w || o.x > MAX_X || o.y > H || o.y < -o.h) return false;
    if (o.kind === 'bottle' && o.t > 72) return false;
    if (o.t > 600) return false;
    return true;
  });
}

// ---------- 대장 ----------

const DIR16: [number, number][] = Array.from({ length: 16 }, (_, i) => [SIN64[(i * 4 + 16) & 63], SIN64[(i * 4) & 63]]);

function updateBoss(s: GameState) {
  const bo = s.boss!;
  bo.t++;
  if (bo.flash > 0) bo.flash--;
  if (bo.dying) {
    bo.dying++;
    bo.y += 16;
    if (bo.dying > 120) s.boss = null;
    return;
  }
  if (s.freeze > 0) return;
  bo.x += bo.vx;
  bo.y += bo.vy;
  if (bo.x < MIN_X) { bo.x = MIN_X; bo.vx = -bo.vx; }
  if (bo.x > MAX_X - BOSS_BODY) { bo.x = MAX_X - BOSS_BODY; bo.vx = -bo.vx; }
  if (bo.y < T) { bo.y = T; bo.vy = -bo.vy; }
  if (bo.y > FLOOR_Y - BOSS_BODY) { bo.y = FLOOR_Y - BOSS_BODY; bo.vy = -bo.vy; }
  if (--bo.cd <= 0) {
    bo.cd = Math.max(60, 150 - bo.region * 6);
    const tgt = nearest(s, bo.x, bo.y);
    if (!tgt) return;
    const cx = bo.x + 384;
    const cy = bo.y + 384;
    const dx = tgt.x - cx;
    const dy = tgt.y - cy;
    let bi = 0;
    let bd = -Infinity;
    for (let i = 0; i < 16; i++) {
      const d = DIR16[i][0] * dx + DIR16[i][1] * dy;
      if (d > bd) { bd = d; bi = i; }
    }
    const n = 2 + idiv(bo.region, 3);
    for (let k = 0; k < n; k++) {
      const [ux, uy] = DIR16[(bi + k - idiv(n, 2) + 16) & 15];
      addShot(s, 'orb', cx, cy, T, T, idiv(ux * 40, 256), idiv(uy * 40, 256), 0);
    }
  }
}

function hitBoss(s: GameState, dmg: number, pi: number) {
  const bo = s.boss;
  if (!bo || bo.dying) return;
  bo.hp = Math.max(0, bo.hp - dmg);
  bo.flash = 8;
  if (pi >= 0) bo.lastHit = pi;
  s.events.push({ t: 'bossHit', hp: bo.hp });
  if (bo.hp === 0) {
    bo.dying = 1;
    addScore(s, bo.lastHit, SCORE.boss);
    dropFood(s, bo.x + 384, bo.y + 384, SCORE.bossFood);
    s.shots = [];
    s.events.push({ t: 'bossDown', p: bo.lastHit });
  }
}

// ---------- 특수 거품의 효과 ----------

function killEnemiesIn(s: GameState, x: number, y: number, w: number, h: number): number {
  let n = 0;
  s.enemies = s.enemies.filter((e) => {
    if (e.type === 'reaper' || !overlap(x, y, w, h, e.x, e.y, BODY, BODY, 32)) return true;
    n++;
    dropFood(s, e.x, e.y, foodValue(1));
    return false;
  });
  return n;
}

function finishEffect(s: GameState, owner: number, kills: number) {
  if (kills > 0) {
    const score = chainScore(kills);
    addScore(s, owner, score);
    s.events.push({ t: 'pop', p: owner, bubbles: 0, enemies: kills, score });
  }
}

function updateWaters(s: GameState, g: Uint8Array) {
  s.waters = s.waters.filter((w: Water) => {
    w.t++;
    const b = { x: w.x, y: w.y, vx: 0, vy: w.vy, grounded: false };
    b.grounded = supportAt(g, w.x, BODY, w.y + BODY);
    if (b.grounded) b.vx = w.dir * 48;
    const prevY = w.y;
    if (moveBody(g, b, BODY, BODY)) w.dir = -w.dir as 1 | -1;
    const drained = b.y < prevY - 4 * T; // 아래 구멍으로 빠짐
    w.x = b.x; w.y = b.y; w.vy = b.vy;
    w.trail.push(w.x, w.y);
    if (w.trail.length > 16) w.trail.splice(0, 2);
    for (let i = 0; i < w.trail.length; i += 2) w.kills += killEnemiesIn(s, w.trail[i], w.trail[i + 1], BODY, BODY);
    for (const p of s.players) {
      if (p.mode !== 'play') continue;
      if (p.carried === w.id || (!p.carried && overlap(p.x, p.y, BODY, BODY, w.x, w.y, BODY, BODY, 96))) {
        p.carried = w.id; p.x = w.x; p.y = w.y; p.vx = 0; p.vy = 0; p.grounded = false;
      }
    }
    if (drained || w.t > 600) {
      for (const p of s.players) if (p.carried === w.id) { p.carried = 0; p.invuln = Math.max(p.invuln, 30); }
      finishEffect(s, w.owner, w.kills);
      return false;
    }
    return true;
  });
}

function updateBolts(s: GameState) {
  s.bolts = s.bolts.filter((b: Bolt) => {
    b.x += b.vx;
    b.kills += killEnemiesIn(s, b.x, b.y, BODY, BODY);
    const bo = s.boss;
    if (bo && !b.hitBoss && !bo.dying && overlap(b.x, b.y, BODY, BODY, bo.x, bo.y, BOSS_BODY, BOSS_BODY, 0)) {
      b.hitBoss = true;
      hitBoss(s, 3, b.owner);
    }
    if (b.x < MIN_X - BODY || b.x > MAX_X) { finishEffect(s, b.owner, b.kills); return false; }
    return true;
  });
}

function updateFlames(s: GameState, g: Uint8Array) {
  s.flames = s.flames.filter((f: Flame) => {
    f.ttl--;
    if (f.falling) {
      const b = { x: f.x, y: f.y, vx: 0, vy: 32, grounded: false };
      moveBody(g, b, BODY, BODY);
      f.x = b.x; f.y = b.y;
      f.kills += killEnemiesIn(s, f.x, f.y, BODY, BODY);
      if (b.grounded) {
        // 발판 위에 5칸 불길
        f.falling = false; f.w = 5 * T; f.x = Math.min(Math.max(f.x - 384, MIN_X), MAX_X - f.w); f.ttl = TIMES.fireLife;
      }
    } else f.kills += killEnemiesIn(s, f.x, f.y + T, f.w, T);
    if (f.ttl <= 0) { finishEffect(s, f.owner, f.kills); return false; }
    return true;
  });
}

// ---------- 십자가 ----------

/**
 * 십자가로 (x, y, w, h) 안의 요괴 · 갇힌 요괴를 없앤다 (저승사자는 빼고). 마리마다 SCORE.crossKill (연쇄 점수 없음) + 다이아몬드 간식.
 * 없앤 수를 돌려준다.
 */
function crossKillIn(s: GameState, x: number, y: number, w: number, h: number, pi: number): number {
  let n = 0;
  const hit = (ex: number, ey: number) => {
    n++;
    addScore(s, pi, SCORE.crossKill);
    dropFood(s, ex, ey, SCORE.diamond, 'diamond');
    s.events.push({ t: 'crossKill', p: pi, x: ex, y: ey });
  };
  s.enemies = s.enemies.filter((e) => {
    if (e.type === 'reaper' || !overlap(x, y, w, h, e.x, e.y, BODY, BODY, 32)) return true;
    hit(e.x, e.y);
    return false;
  });
  s.bubbles = s.bubbles.filter((b) => {
    if (b.kind !== 'trap' || !overlap(x, y, w, h, b.x, b.y, BODY, BODY, 32)) return true;
    hit(b.x, b.y);
    return false;
  });
  return n;
}

function updateCrosses(s: GameState) {
  // 불꽃: 곧게 날아가며 닿는 요괴를 모두 없앤다 (뚫고 지나감), 옆 벽에서 사라짐. 발판은 지나간다
  s.fireballs = s.fireballs.filter((f: Fireball) => {
    f.x += f.vx;
    if (f.x < MIN_X - BODY || f.x > MAX_X) return false;
    crossKillIn(s, f.x, f.y, BODY, BODY, f.owner);
    return true;
  });
  // 대홍수: 물이 위에서부터 차올라 잠긴 요괴가 사라진다. 마지막 틱에는 판 전체
  const fl = s.flood;
  if (fl) {
    fl.t++;
    if (fl.t <= TIMES.flood) {
      const level = fl.t === TIMES.flood ? 3 * H : idiv(H * fl.t, TIMES.flood);
      crossKillIn(s, -W_ALL, -H, 3 * W_ALL, H + level, fl.owner);
    }
    if (fl.t >= TIMES.floodEnd) s.flood = null;
  }
  // 번개 폭풍: TIMES.strikeEvery 마다 번개 하나 (홀수 번째는 요괴 하나를 노리고, 짝수 번째는 아무 데나). 경고 뒤 세로 기둥 전체를 내리친다
  const st = s.storm;
  if (st) {
    st.t++;
    if (st.t <= TIMES.storm && (st.t - 1) % TIMES.strikeEvery === 0) {
      st.n++;
      const foes = s.enemies.filter((e) => e.type !== 'reaper');
      let x: number;
      if (st.n % 2 === 1 && foes.length) {
        const e = foes[randInt(s, foes.length)];
        x = e.x + idiv(BODY - CROSS.strikeW, 2);
      } else x = (WALL + randInt(s, COLS - 2 * WALL - 2)) * T;
      x = Math.min(Math.max(x, MIN_X), MAX_X - CROSS.strikeW);
      s.strikes.push({ id: s.nextId++, x, t: 0, owner: st.owner });
    }
    if (st.t > TIMES.storm && s.strikes.length === 0) s.storm = null;
  }
  s.strikes = s.strikes.filter((k: Strike) => {
    k.t++;
    if (k.t === TIMES.strikeWarn) {
      s.events.push({ t: 'strike', x: k.x });
      crossKillIn(s, k.x, -H, CROSS.strikeW, 3 * H, k.owner);
    }
    return k.t < TIMES.strikeWarn + TIMES.strikeShow;
  });
}

// ---------- 간식 · 아이템 ----------

function updateItems(s: GameState, g: Uint8Array) {
  s.items = s.items.filter((it: Item) => {
    if (--it.ttl <= 0) return false;
    if (!it.grounded) {
      moveBody(g, it, BODY, BODY);
      if (it.grounded) it.vx = 0;
    } else if (!supportAt(g, it.x, BODY, it.y + BODY)) it.grounded = false;
    return true;
  });
}

function spawnItem(s: GameState, g: Uint8Array, kind: ItemKind, value: number) {
  let x = 15 * T;
  let y = T;
  for (let k = 0; k < 40; k++) {
    const c = WALL + randInt(s, COLS - 2 * WALL - 1);
    const r = 2 + randInt(s, ROWS - 5);
    if (!g[r * COLS + c] && !g[r * COLS + c + 1] && !g[(r + 1) * COLS + c] && !g[(r + 1) * COLS + c + 1] && (g[(r + 2) * COLS + c] || g[(r + 2) * COLS + c + 1])) {
      x = c * T; y = r * T;
      break;
    }
  }
  s.items.push({ id: s.nextId++, kind, x, y, vx: 0, vy: 0, grounded: false, value, ttl: kind === 'food' ? TIMES.foodLife : TIMES.itemLife });
  s.roundItems.push(kind);
  s.events.push({ t: 'item', kind });
}

function spawnItems(s: GameState, g: Uint8Array) {
  if (s.phaseT === TIMES.bonusFoodAt) spawnItem(s, g, 'food', SCORE.bonusFood);
  for (const p of s.players) {
    if (p.mode !== 'play') continue;
    // 한 라운드에 능력 아이템은 하나만 (간식 제외). 조건 · 확률은 그대로 — 이미 하나 나왔으면 다음 라운드로 미룬다
    const can = (_k: string) => !s.roundItems.some((k) => k !== 'food');
    // 십자가: 같은 종류 특수 거품 5개. 대장전 라운드에는 안 나온다 (수는 남아 다음 라운드에). 다른 아이템보다 먼저 본다
    if (!roundDef(s.round).boss) {
      for (let i = 0; i < CROSSES.length; i++) {
        if (p.crossPops[i] >= ITEM_AT.cross && can(CROSSES[i])) { p.crossPops[i] = 0; spawnItem(s, g, CROSSES[i], 0); }
      }
    }
    if (!p.shoes && p.walkT >= ITEM_AT.shoes && can('shoes')) { p.walkT = 0; spawnItem(s, g, 'shoes', 0); }
    if (!p.candyRange && p.fired >= ITEM_AT.candyRange && can('candyRange')) { p.fired = 0; spawnItem(s, g, 'candyRange', 0); }
    if (!p.candySpeed && p.jumps >= ITEM_AT.candySpeed && can('candySpeed')) { p.jumps = 0; spawnItem(s, g, 'candySpeed', 0); }
    if (!p.candyRate && p.pops >= ITEM_AT.candyRate && can('candyRate')) { p.pops = 0; spawnItem(s, g, 'candyRate', 0); }
    if (p.waterPops >= ITEM_AT.umbrella && can('umbrella') && !roundDef(s.round).boss) {
      p.waterPops = 0;
      spawnItem(s, g, 'umbrella', [3, 3, 3, 5, 5, 7][randInt(s, 6)]);
    }
    if (p.specialPops >= ITEM_AT.clock && can('clock')) { p.specialPops = 0; spawnItem(s, g, 'clock', 0); }
  }
}

function eat(s: GameState, p: Player, it: Item) {
  s.items.splice(s.items.indexOf(it), 1);
  const v = it.kind === 'food' || it.kind === 'diamond' ? it.value : SCORE.item;
  addScore(s, p.idx, v);
  s.events.push({ t: 'eat', p: p.idx, kind: it.kind, value: v });
  if (it.kind === 'shoes') p.shoes = true;
  else if (it.kind === 'candyRange') p.candyRange = true;
  else if (it.kind === 'candySpeed') p.candySpeed = true;
  else if (it.kind === 'candyRate') p.candyRate = true;
  else if (it.kind === 'clock') s.freeze = TIMES.clockFreeze;
  else if (it.kind === 'fireCross' || it.kind === 'waterCross' || it.kind === 'thunderCross') {
    // 십자가는 대장전 라운드에서는 아무 일도 하지 않는다 (나오지도 않지만)
    if (roundDef(s.round).boss) return;
    if (it.kind === 'fireCross') p.fireCross = true;
    else if (it.kind === 'waterCross') s.flood = { t: 0, owner: p.idx };
    else s.storm = { t: 0, n: 0, owner: p.idx };
  }
  else if (it.kind === 'umbrella' && s.phase === 'play') {
    // 우산: 대장전 라운드는 건너뛰지 않는다
    const to = Math.min(s.round + it.value, bossRoundOf(s.round));
    if (to > s.round) {
      s.phase = 'clear'; s.phaseT = TIMES.clear - 60; s.next = to;
      s.enemies = []; s.bubbles = s.bubbles.filter((o) => o.kind !== 'trap');
      s.events.push({ t: 'skip', from: s.round, to });
    }
  }
}

// ---------- 부딪힘 ----------

function collide(s: GameState) {
  for (const p of s.players) {
    if (p.mode !== 'play') continue;
    // 거품: 위에서 점프를 누른 채 내려오면 튕겨 오르고, 아니면 터뜨린다
    if (!p.carried) {
      for (const b of [...s.bubbles]) {
        if (b.phase !== 'float' || !s.bubbles.includes(b)) continue;
        if (!overlap(p.x, p.y, BODY, BODY, b.x, b.y, BODY, BODY, 64)) continue;
        if (p.vy > 0 && p.prev & INPUT.JUMP && p.y + BODY <= b.y + T) {
          p.vy = -PHYS.jump; p.grounded = false;
          s.events.push({ t: 'jump', p: p.idx });
          continue;
        }
        pop(s, b, p.idx);
      }
    }
    for (const it of [...s.items]) if (overlap(p.x, p.y, BODY, BODY, it.x, it.y, BODY, BODY, 64)) eat(s, p, it);
    if (p.invuln > 0 || p.carried || p.mode !== 'play') continue;
    const touching = s.enemies.filter((e) => overlap(p.x, p.y, BODY, BODY, e.x, e.y, BODY, BODY, 96));
    const byReaper = touching.some((e) => e.type === 'reaper');
    let hit = touching.length > 0;
    if (!hit) hit = s.shots.some((o) => overlap(p.x, p.y, BODY, BODY, o.x, o.y, o.w, o.h, 48));
    const bo = s.boss;
    if (!hit && bo && !bo.dying) hit = overlap(p.x, p.y, BODY, BODY, bo.x, bo.y, BOSS_BODY, BOSS_BODY, 128);
    if (hit) kill(s, p, byReaper);
  }
}

// ---------- 라운드 흐름 ----------

function spawnSpecials(s: GameState, def: RoundDef) {
  const kind = def.boss ? 'thunder' : def.special;
  if (kind === 'none') return;
  s.specialT++;
  const every = def.boss ? TIMES.bossSpecialEvery : TIMES.specialEvery;
  if (s.specialT < every) return;
  s.specialT = 0;
  if (s.bubbles.filter((b) => b.kind !== 'empty' && b.kind !== 'trap').length >= 3) return;
  if (kind === 'letter') s.bubbles.push(letterBubble(s));
  else s.bubbles.push(newBubble(s, kind, (8 + randInt(s, 15)) * T, FLOOR_Y - BODY, 'float', 0, 0, -1));
}

function hurry(s: GameState, def: RoundDef) {
  if (def.boss) return;
  s.hurryT++;
  if (s.hurryT === TIMES.hurry) {
    s.hurry = true;
    for (const e of s.enemies) e.angry = true;
    s.events.push({ t: 'hurry' });
  }
  if (s.hurryT === TIMES.hurry + TIMES.reaperDelay) {
    s.enemies.push(newEnemy(s, 'reaper', 15 * T, T, 1, true));
    s.events.push({ t: 'reaper' });
  }
}

function roundClear(s: GameState): boolean {
  if (s.boss) return false;
  if (s.enemies.some((e) => e.type !== 'reaper')) return false;
  return !s.bubbles.some((b) => b.kind === 'trap');
}

function startClear(s: GameState, def: RoundDef) {
  s.phase = 'clear';
  s.phaseT = 0;
  s.next = s.round + 1;
  s.enemies = [];
  s.hurry = false;
  s.events.push({ t: 'clear', round: s.round });
  if (def.boss) {
    s.regionsCleared.push(def.region);
    s.events.push({ t: 'regionClear', region: def.region });
    if (s.round >= ROUND_COUNT) {
      const alive = s.players.filter((p) => p.mode !== 'out' && (p.mode !== 'dead' || p.lives > 0)).length;
      s.ending = s.players.length === 2 && alive === 2 ? 'true' : 'normal';
    }
  }
}
