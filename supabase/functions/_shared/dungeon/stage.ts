/**
 * 길 · 장치: 소품 부수기 · 상자 따기 · 덫, 불 (기름병 · 건초), 황소 돌진, 불 뿜는 석상, 석상 밀기 · 발판 · 종,
 * 무리 내보내기, 구간 넘어가기 (걷기 · 승강 · 계단), 절벽 턱 → 숨은 방, 화면(카메라), 둘이 하기 GO 기다림, 보스방.
 */
import {
  BREAKABLE, CLASSES, COMBAT, DEPTH, EASE, EDGE, ENEMIES, GIMMICK, HERO_BODY, LIMITS, P, PERKS, SPELLS, clamp, idiv, ringIndex,
} from './config.ts';
import {
  NONE, VIEW_W, active, activeCount, bossStart, chapterOf, dropItem, edef, emit, enemyHittable, hitEnemy,
  hurtHero, isBoss, laneOf, newEnemyBase, sectionStart, setAct, spellMax, statuePos, tip, u10, yMinAt,
  hitW,
} from './core.ts';
import type { ChapterDef, PuzzleDef, SectionDef, WaveDef } from './chapters/types.ts';
import type { EnemyKind } from './data/enemies.ts';
import { randInt } from './rng.ts';
import type { GameState, Hero, Prop } from './types.ts';

/** 소품 맞는 횟수 (0 = 안 부서짐) */
export const PROP_HP: Record<Prop['kind'], number> = {
  sack: 2, chest: 3, jar: 1, cart: 3, hay: 2, barrel: 2, well: 0, fence: 0, gate: 0, bell: 0, fireStatue: 0,
};

// ---------------- 소품 ----------------

/** 소품 놓기 (장을 시작할 때) */
export function placeProps(s: GameState, ch: ChapterDef) {
  const duo = s.players.length === 2;
  ch.sections.forEach((sec, i) => {
    const x0 = sectionStart(ch, i);
    for (const pd of sec.props) {
      if ((pd.solo && duo) || (pd.duo && !duo)) continue;
      const pr: Prop = {
        id: s.nextId++, kind: pd.t, x: x0 + pd.x * P, y: laneOf(ch, i, pd.y), hp: pd.sealed ? 0 : PROP_HP[pd.t], items: [...(pd.items ?? [])],
        glint: pd.glint || pd.hidden ? 1 : 0, hidden: pd.hidden ? 1 : 0, trap: pd.trap === 'gas' ? 1 : pd.trap === 'boom' ? 2 : 0,
        alt: pd.alt ?? 0, fuel: pd.fuel ? 1 : 0, dir: pd.dir ?? -1, every: pd.every ?? 180, range: pd.range ?? 300, sec: i, broken: 0, hitT: -1,
      };
      if (pd.sealed) pr.sealed = 1;
      s.props.push(pr);
    }
    const pz = sec.puzzle;
    if (pz) {
      const statues = (duo ? pz.duo?.statues : pz.solo?.statues) ?? pz.statues;
      for (const [c, r] of statues) s.statues.push({ id: s.nextId++, sec: i, c, r, c0: c, r0: r });
    }
  });
  placeWake(s, 0);
}

/** 깨어나는 석상 요괴: 그 구간에 들어설 때 놓는다 (앞 구간의 무리가 한 화면 10마리 한도를 나눠 쓰지 않게) */
function placeWake(s: GameState, i: number) {
  const ch = chapterOf(s);
  const pz = ch.sections[i]?.puzzle;
  if (!pz) return;
  const x0 = sectionStart(ch, i);
  for (const [c, r] of pz.wake ?? []) {
    const e = newEnemyBase(s, 'statueFoe', x0 + (pz.x + c * GIMMICK.cell + idiv(GIMMICK.cell, 2)) * P, laneOf(ch, i, r), 0);
    e.st = 'sleep';
    e.wave = -2;
    s.enemies.push(e);
  }
}

export const platesOf = (s: GameState, pz: PuzzleDef) => (s.players.length === 2 ? pz.duo?.plates : pz.solo?.plates) ?? pz.plates;

/** 소품이 부서짐 (by = 부순 사람, -1 = 장치) */
export function breakProp(s: GameState, pr: Prop, by: number) {
  if (pr.broken) return;
  pr.broken = 1;
  emit(s, { t: 'break', prop: pr.id, kind: pr.kind });
  if (pr.trap) {
    // 덫 상자: 둘레 사람이 다친다 (체력 1 아래로는 안 감) — 깨지는 것도 많다
    const dmg = GIMMICK.trapDmg[pr.trap === 1 ? 'gas' : 'boom'];
    emit(s, { t: 'trap', prop: pr.id, x: pr.x, y: pr.y });
    for (const p of s.players) {
      if (!active(p) || Math.abs(p.x - pr.x) > GIMMICK.trapRadius * P || Math.abs(p.y - pr.y) > idiv(GIMMICK.trapRadius * P, 2)) continue;
      hurtHero(s, p, dmg, pr.x, { noKill: true, unblockable: true });
    }
    tip(s, 'trap');
  }
  // 부수면 포션 · 병이 반쯤 깨진다 (두 번째마다)
  let fragile = 0;
  const items = pr.kind === 'chest' ? pr.items.filter((it) => !(BREAKABLE.includes(it) && fragile++ % 2 === 1)) : pr.items;
  if (pr.kind === 'chest' && pr.trap) items.splice(idiv(items.length, 2));
  scatter(s, pr, items);
  void by;
}

/** 도적 상자 따기: 전부 + 덫 해제 */
export function openChest(s: GameState, pr: Prop, p: Hero) {
  if (pr.broken) return;
  pr.broken = 1;
  pr.trap = 0;
  emit(s, { t: 'open', prop: pr.id, p: p.idx });
  scatter(s, pr, pr.items);
}

function scatter(s: GameState, pr: Prop, items: readonly string[]) {
  items.forEach((it, i) => {
    const x = pr.x + (i - idiv(items.length - 1, 2)) * 26 * P;
    // 한도에 걸려 안 떨어졌으면 높이를 다른 물건에 매기지 않는다
    if (dropItem(s, it, x, pr.y) && pr.alt) s.drops[s.drops.length - 1].z = pr.alt * P;
  });
}

/** 불이 닿음: 불붙는 건초는 타기 시작 */
export function igniteAround(s: GameState, x: number, y: number, radiusPx: number, by: number) {
  for (const pr of s.props) {
    if (pr.broken || !pr.fuel || Math.abs(pr.x - x) > radiusPx * P + 30 * P || Math.abs(pr.y - y) > idiv(radiusPx * P, 2) + 30 * P) continue;
    pr.broken = 1;
    pr.fuel = 0;
    emit(s, { t: 'burn', prop: pr.id });
    s.hazards.push({ id: s.nextId++, kind: 'burn', x: pr.x, y: pr.y, t: 0, life: GIMMICK.burnLife, dir: 0, lane: by, r: GIMMICK.burnRadius, hitP: 0, hitE: [] });
    scatter(s, pr, pr.items);
  }
}

// ---------------- 장치 (한 틱) ----------------

export function hazardStep(s: GameState) {
  const ch = chapterOf(s);
  // 불 뿜는 석상
  for (const pr of s.props) {
    if (pr.kind !== 'fireStatue' || pr.broken || s.tick % Math.max(30, pr.every) !== 0 || !(pr.x > s.camX - 200 * P && pr.x < s.camX + VIEW_W + 200 * P)) continue;
    // 그 줄 앞에 석상이 있으면 막힘
    let reach = pr.range * P;
    for (const st of s.statues) {
      const q = statuePos(s, st);
      if (Math.abs(q.y - pr.y) > 10 * P) continue;
      const d = (q.x - pr.x) * pr.dir;
      if (d > 0 && d < reach) reach = d - GIMMICK.statueBw * P;
    }
    s.hazards.push({ id: s.nextId++, kind: 'breath', x: pr.x, y: pr.y, t: 0, life: GIMMICK.breathLen, dir: pr.dir, lane: 0, r: idiv(reach, P), hitP: 0, hitE: [] });
    emit(s, { t: 'breath', prop: pr.id });
  }
  for (const h of s.hazards) {
    h.t++;
    if (h.kind === 'bull' || h.kind === 'rider') {
      if (h.t === -GIMMICK.bullWarn) emit(s, { t: 'bull', lane: h.lane, dir: h.dir, rider: h.kind === 'rider' });
      if (h.t < 0) { h.x = h.dir > 0 ? s.camX - 120 * P : s.camX + VIEW_W + 120 * P; h.y = laneOf(ch, Math.min(s.section, ch.sections.length - 1), h.lane); continue; }
      h.x += h.dir * GIMMICK.bullSpeed * P;
      for (const p of s.players) {
        if (h.hitP & (1 << p.idx) || !active(p) || p.z > 50 * P) continue;
        if (Math.abs(p.x - h.x) < 60 * P && Math.abs(p.y - h.y) < 22 * P) { h.hitP |= 1 << p.idx; hurtHero(s, p, GIMMICK.bullDmg, h.x - h.dir * 40 * P, { down: true, unblockable: true }); }
      }
      // 말 탄 요괴는 요괴 편 — 사람만
      if (h.kind === 'rider') { if ((h.dir > 0 && h.x > s.camX + VIEW_W + 160 * P) || (h.dir < 0 && h.x < s.camX - 160 * P)) h.life = 0; continue; }
      for (const e of s.enemies) {
        if (h.hitE.includes(e.id) || isBoss(e) || !enemyHittable(e) || e.z > 50 * P) continue;
        if (Math.abs(e.x - h.x) < (40 + hitW(e)) * P && Math.abs(e.y - h.y) < 22 * P) { h.hitE.push(e.id); hitEnemy(s, -1, e, GIMMICK.bullFoeDmg, { down: true, kind: 'bull', dir: h.dir as 1 | -1, srcX: h.x - h.dir * 40 * P, over: true }); }
      }
      if ((h.dir > 0 && h.x > s.camX + VIEW_W + 160 * P) || (h.dir < 0 && h.x < s.camX - 160 * P)) h.life = 0;
      continue;
    }
    h.life--;
    if (h.kind === 'breath') {
      // 사람 · 요괴 모두 (한 번씩)
      const inside = (x: number, y: number) => (x - h.x) * h.dir > 0 && (x - h.x) * h.dir <= h.r * P && Math.abs(y - h.y) <= 20 * P;
      const dmg = h.dmg ?? GIMMICK.breathDmg;
      for (const p of s.players) if (!(h.hitP & (1 << p.idx)) && active(p) && p.z < 60 * P && inside(p.x, p.y)) { if (hurtHero(s, p, dmg, h.x, { unblockable: true })) h.hitP |= 1 << p.idx; }
      for (const e of s.enemies) if (!h.hitE.includes(e.id) && !isBoss(e) && enemyHittable(e) && inside(e.x, e.y)) { h.hitE.push(e.id); hitEnemy(s, -1, e, GIMMICK.breathDmg * 2, { kind: 'fire', dir: h.dir as 1 | -1, srcX: h.x, over: true }); }
      continue;
    }
    // 기름병 불 · 타는 건초: 요괴만 (사람이 낸 불은 사람을 다치게 하지 않는다)
    if (h.t % (h.kind === 'fire' ? 30 : GIMMICK.burnEvery) === 0) {
      const dmg = h.kind === 'fire' ? 6 : GIMMICK.burnDmg;
      for (const e of s.enemies) {
        // 기름병 불 (규칙 8): 3연타처럼 넘어뜨리고, 넘어져 있어도 불에 데어 바깥쪽으로 다시 넘어진다
        const oil = h.kind === 'fire';
        if (!(enemyHittable(e) || (oil && (e.st === 'down' || e.st === 'getup' || e.st === 'air'))) || e.z > 40 * P || Math.abs(e.x - h.x) > (h.r + hitW(e)) * P || Math.abs(e.y - h.y) > idiv(h.r * P, 2) + edef(e).bd * P) continue;
        hitEnemy(s, h.kind === 'burn' ? h.lane : -1, e, dmg, oil
          ? { kind: 'fire', dir: e.x >= h.x ? 1 : -1, srcX: h.x, down: true, burn: true, over: true, spell: true }
          : { kind: 'fire', dir: e.x >= h.x ? 1 : -1, srcX: h.x, stun: false, over: true, spell: true });
      }
    }
  }
  s.hazards = s.hazards.filter((h) => h.life > 0);
}

function addBulls(s: GameState, sec: SectionDef, wave: number, when: 'start' | 'clear') {
  for (const b of sec.bulls ?? []) {
    if (b.wave !== wave || b.when !== when) continue;
    s.hazards.push({ id: s.nextId++, kind: b.rider ? 'rider' : 'bull', x: 0, y: 0, t: -b.delay - GIMMICK.bullWarn, life: 1, dir: b.from === 'left' ? 1 : -1, lane: b.lane, r: 0, hitP: 0, hitE: [] });
    tip(s, b.rider ? 'rider' : 'bull');
  }
}

// ---------------- 석상 기믹 ----------------

/**
 * 석상 칸을 왼쪽 끝에서 오른쪽 끝까지 지나갈 수 있나. 사람 몸은 한 칸 안에서만 줄을 바꿀 수 있고
 * (옆 칸 석상 사이 틈 12px < 몸 40px), 위아래 이웃 줄의 석상과는 겹친다 (줄 간격 31px < 42px) — 그래서 칸 격자 그대로 본다.
 */
function statuesPassable(s: GameState, sec: number, cols: number): boolean {
  const full = (c: number, r: number) => s.statues.some((q) => q.sec === sec && q.c === c && q.r === r);
  // 왼쪽 밖에서는 어느 줄로든 들어온다
  let reach = [0, 1, 2, 3, 4].map(() => true);
  for (let c = 0; c < cols; c++) {
    const free = [0, 1, 2, 3, 4].map((r) => !full(c, r));
    const next = free.map((f, r) => f && reach[r]);
    // 한 칸 안에서 위아래로 이어진 빈 줄
    for (let r = 1; r < 5; r++) if (free[r] && next[r - 1]) next[r] = true;
    for (let r = 3; r >= 0; r--) if (free[r] && next[r + 1]) next[r] = true;
    if (!next.some(Boolean)) return false;
    reach = next;
  }
  return true;
}

/** 석상을 민다 (dc, dr 칸). 밀었으면 true */
export function pushStatue(s: GameState, id: number, dc: number, dr: number, n: number): boolean {
  const st = s.statues.find((q) => q.id === id);
  if (!st || s.solved & (1 << st.sec)) return false;
  const pz = chapterOf(s).sections[st.sec]?.puzzle;
  if (!pz) return false;
  let moved = false;
  for (let k = 0; k < n; k++) {
    const c = st.c + dc, r = st.r + dr;
    if (c < 0 || c >= pz.cols || r < 0 || r > 4) break;
    if (s.statues.some((q) => q !== st && q.sec === st.sec && q.c === c && q.r === r)) break;
    const c1 = st.c, r1 = st.r;
    st.c = c; st.r = r;
    // 길을 완전히 막는 자리로는 밀리지 않는다 (쓰러진 석상 요괴 조각까지 다섯이면 벽이 될 수 있음)
    if (!statuesPassable(s, st.sec, pz.cols)) { st.c = c1; st.r = r1; break; }
    moved = true;
  }
  if (moved) { emit(s, { t: 'push', statue: id }); checkPlates(s, st.sec); }
  return moved;
}

function checkPlates(s: GameState, sec: number) {
  const pz = chapterOf(s).sections[sec]?.puzzle;
  if (!pz) return;
  const plates = platesOf(s, pz);
  // 발판 없는 석상 구간 (동굴 불 뿜는 길 — 불을 막는 용도): '풀림' 이 없다, 계속 밀 수 있다 (규칙 11)
  if (!plates.length) return;
  let on = 0;
  for (const [c, r] of plates) if (s.statues.some((q) => q.sec === sec && q.c === c && q.r === r)) on++;
  emit(s, { t: 'plates', sec, on, all: plates.length });
  if (on < plates.length) return;
  s.solved |= 1 << sec;
  const props = s.props.filter((pr) => pr.sec === sec);
  for (const i of pz.unlock) {
    const pr = props[i];
    if (!pr) continue;
    if (pr.sealed) {
      // 봉인된 상자: 봉인이 풀리며 안의 것이 모두 나온다 (덫 없음)
      pr.sealed = 0;
      pr.broken = 1;
      emit(s, { t: 'unseal', prop: pr.id });
      scatter(s, pr, pr.items);
    } else pr.broken = 1;
  }
  emit(s, { t: 'solved', sec });
}

/** 종: 석상을 처음 자리로 */
export function ringBell(s: GameState, sec: number) {
  if (s.solved & (1 << sec)) return;
  for (const st of s.statues) if (st.sec === sec) { st.c = st.c0; st.r = st.r0; }
  emit(s, { t: 'bell', sec });
}

// ---------------- 무리 ----------------

const LANE_ORDER = [2, 3, 1, 4, 0];

/** 무리 수 (둘이 하기 +30% 올림 — 싸우는 사람이 둘일 때. solo/duo 를 따로 적었으면 그대로) */
export function waveGroups(w: WaveDef, two: boolean) {
  if (two && w.duo) return w.duo.map((g) => ({ ...g }));
  if (!two && w.solo) return w.solo.map((g) => ({ ...g }));
  return w.spawn.map((g) => ({ ...g, n: two ? idiv(g.n * 13 + 9, 10) : g.n }));
}

export function spawnWave(s: GameState, w: WaveDef, waveNo: number) {
  const two = activeCount(s) >= 2;
  const ch = chapterOf(s);
  const sec = Math.min(s.section, ch.sections.length);
  const L = s.camX, R = s.camX + VIEW_W;
  const ly = (lane: number) => laneOf(ch, sec, lane);
  let k = 0;
  for (const g of waveGroups(w, two)) {
    for (let i = 0; i < g.n; i++, k++) {
      const lane = g.lanes ? g.lanes[i % g.lanes.length] : LANE_ORDER[k % LANE_ORDER.length];
      let x: number, y: number, postX: number, postY: number, z = 0, delay = i * 24;
      const right = g.from === 'right' || g.from === 'back' || g.from === 'front' || (g.from === 'sides' && i % 2 === 0);
      const j = g.from === 'sides' ? idiv(i, 2) : i;
      if (g.from === 'door') {
        x = R - 300 * P; y = ly(0); postX = R - (300 + 70 * i) * P; postY = ly(g.lanes ? lane : 1 + (i % 4)); delay = i * 36;
      } else if (g.from === 'top') {
        // 위에서 떨어짐: 화면 안 자리 (사람 둘레를 피해 가장자리 쪽)
        x = R - (180 + ((i * 197) % 560)) * P; y = ly(lane); postX = x; postY = y; z = 320 * P; delay = i * 20;
      } else if (g.from === 'back') {
        x = R + (60 + i * 70) * P; y = ly(g.lanes ? lane : 0); postX = R - (230 + i * 120) * P; postY = y;
      } else if (g.from === 'front') {
        x = R + (60 + i * 70) * P; y = ly(g.lanes ? lane : 4); postX = R - (200 + i * 120) * P; postY = y;
      } else if (right) {
        x = R + (60 + j * 70) * P; y = ly(lane); postX = R - (150 + j * 170) * P; postY = y;
      } else {
        x = L - (60 + j * 70) * P; y = ly(lane); postX = L + (150 + j * 170) * P; postY = y;
      }
      // 변종 섞기 (규칙 19, 장의 mix): 이 종류면 시드 난수로 가끔 다른 요괴 — 판마다 무리가 조금씩 다르다
      let kind = g.e;
      for (const m of ch.mix ?? []) if (m.from === g.e) { if (randInt(s, 100) < m.pct) { kind = m.to; } break; }
      if (ENEMIES[kind].ai === 'winged') z = Math.max(z, 60 * P);
      s.spawns.push({ kind, x, y, z, postX, postY, delay, alert: w.alert || s.lift ? 1 : 0, wave: s.section * 100 + waveNo });
    }
  }
}

export function spawnStep(s: GameState) {
  if (!s.spawns.length) return;
  const keep = [];
  for (const sp of s.spawns) {
    if (sp.delay > 0) { sp.delay--; keep.push(sp); continue; }
    if (s.enemies.length >= LIMITS.enemies) { keep.push(sp); continue; }
    const e = newEnemyBase(s, sp.kind, sp.x, sp.y, sp.alert);
    e.postX = sp.postX; e.postY = sp.postY; e.z = sp.z; e.wave = sp.wave;
    e.dir = sp.postX >= sp.x ? 1 : -1;
    s.enemies.push(e);
  }
  s.spawns = keep;
}

// ---------------- 구간 ----------------

/** 앞사람 x (길에서 싸우는 사람만) */
export function leadX(s: GameState): number {
  let x = NONE;
  for (const p of s.players) if (active(p) && p.x > x) x = p.x;
  return x;
}
/** 무리와 싸우는 중인 요괴 (잠든 석상 · 도망 빼고) */
const fighting = (s: GameState) => s.enemies.some((e) => e.st !== 'dying' && e.st !== 'sleep' && e.st !== 'flee');

function waveCleared(s: GameState, sec: SectionDef) {
  const w = sec.waves[s.wave];
  s.lock = 0;
  s.noHit = 0;
  addBulls(s, sec, s.wave, 'clear');
  if (w?.after) tip(s, w.after);
  s.wave++;
  s.go = 1;
  emit(s, { t: 'go' });
  healAll(s, EASE.waveHealPct);
}

/** 규칙 18: 살아 있는 사람 체력 회복 (최대 체력의 %) */
function healAll(s: GameState, percent: number) {
  for (const p of s.players) {
    if (p.mode !== 'play' || p.hp >= p.maxHp) continue;
    const hp = Math.min(p.maxHp - p.hp, Math.max(1, idiv(p.maxHp * percent, 100)));
    p.hp += hp;
    emit(s, { t: 'heal', p: p.idx, hp });
  }
}

function nextSection(s: GameState) {
  s.section++;
  s.wave = 0;
  s.lift = null;
  emit(s, { t: 'section', section: s.section });
  placeWake(s, s.section);
}

export function sectionStep(s: GameState) {
  const ch = chapterOf(s);
  if (s.bossRoom) return;
  const sec = ch.sections[s.section];
  if (!sec) return;
  const x0 = sectionStart(ch, s.section);
  const end = x0 + sec.length * P;
  const lx = leadX(s);
  const last = s.section === ch.sections.length - 1;
  if (sec.kind === 'lift') { liftStep(s, sec, x0, lx); return; }
  if (lx === NONE) return;

  if (s.lock) {
    s.noHit++;
    if (s.noHit >= COMBAT.wakeAll) for (const e of s.enemies) e.alert = 1;
    const w = sec.waves[s.wave];
    if (w?.tip === 'mega' && fighting(s)) {
      for (const p of s.players) {
        if (!active(p)) continue;
        let near = 0;
        for (const e of s.enemies) if (e.alert && e.st !== 'dying' && Math.abs(e.x - p.x) <= 170 * P && Math.abs(e.y - p.y) <= 60 * P) near++;
        if (near >= 3) tip(s, 'mega');
      }
    }
    if (!fighting(s) && s.spawns.length === 0) {
      waveCleared(s, sec);
      if (s.wave >= sec.waves.length && !last && !sec.exit && !gated(s, s.section)) nextSection(s);
    }
    return;
  }
  // 다음 무리 (둘이 하기: 두 사람 모두 화면 오른쪽 절반에 와야)
  const w = sec.waves[s.wave];
  if (w && lx >= x0 + w.at * P) {
    if (!bothReady(s)) return;
    s.lock = 1;
    s.go = 0;
    s.noHit = 0;
    s.straggle = 0;
    spawnWave(s, w, s.wave);
    addBulls(s, sec, s.wave, 'start');
    emit(s, { t: 'wave', section: s.section, wave: s.wave });
    if (w.tip && w.tip !== 'mega') tip(s, w.tip);
    return;
  }
  // 부서지는 것 · 장치 팁
  for (const pr of s.props) {
    if (pr.broken || pr.x - lx > 240 * P || pr.x - lx < -40 * P) continue;
    if (PROP_HP_TIP[pr.kind]) tip(s, PROP_HP_TIP[pr.kind]!);
    if (pr.alt) tip(s, 'loft');
    if (pr.fuel) tip(s, 'fuel');
  }
  if (sec.puzzle && lx >= x0 + (sec.puzzle.x - 300) * P) tip(s, 'statue');
  // 석상 기믹을 아직 못 풀었으면 문 앞에서 기다림 (cameraStep 이 문을 넘지 않음)
  if (s.wave >= sec.waves.length && !last && !sec.exit && !gated(s, s.section)) { nextSection(s); return; }
  // 출구
  if (s.wave >= sec.waves.length && (last || sec.exit)) {
    if (sec.exitTip && lx >= end - 520 * P) tip(s, sec.exitTip);
    if (s.players.every((p) => !active(p) || p.x >= end - 110 * P)) {
      if (last && sec.exit) {
        // 보스방으로 가는 큰 계단 (요괴 궁궐): 문 대신 계단 연출, 층 +1
        s.phase = 'door'; s.phaseT = 0; s.go = 0;
        s.floor += sec.exit === 'stairsDown' ? -1 : 1;
        emit(s, { t: 'stairs', dir: sec.exit === 'stairsDown' ? 'down' : 'up' });
      } else if (last) { s.phase = 'door'; s.phaseT = 0; s.go = 0; }
      else { s.phase = 'stairs'; s.phaseT = 0; s.go = 0; emit(s, { t: 'stairs', dir: sec.exit === 'stairsDown' ? 'down' : 'up' }); }
    }
  }
}

const PROP_HP_TIP: Partial<Record<Prop['kind'], string>> = { sack: 'break', jar: 'break', chest: 'break', barrel: 'break' };

/** 구간에 아직 안 열린 문이 있음 */
function gated(s: GameState, sec: number) {
  return s.props.some((pr) => pr.sec === sec && pr.kind === 'gate' && !pr.broken);
}

/** 계단: 다음 구간 처음으로 */
export function takeStairs(s: GameState) {
  const ch = chapterOf(s);
  const sec = ch.sections[s.section];
  s.floor += sec?.exit === 'stairsDown' ? -1 : 1;
  nextSection(s);
  const x0 = sectionStart(ch, s.section);
  s.camX = x0;
  s.enemies = s.enemies.filter((e) => e.st === 'sleep');
  s.shots = [];
  s.spawns = [];
  s.hazards = [];
  s.drops = s.drops.filter((d) => d.x >= x0);
  placeHeroes(s, x0 + 120 * P);
}

function placeHeroes(s: GameState, x: number) {
  const ch = chapterOf(s);
  const sec = Math.min(s.section, ch.sections.length);
  s.players.forEach((p, i) => {
    if (p.mode === 'gone') return;
    p.x = x + i * 60 * P;
    p.y = laneOf(ch, sec, s.players.length === 2 ? 1 + i * 2 : 2);
    p.z = 0; p.vz = 0; p.dir = 1;
    if (p.where !== 'main') p.where = 'main';
    if (p.mode === 'play') setAct(p, 'none');
  });
}

// ---------------- 승강 구간 · 절벽 턱 · 숨은 방 ----------------

function liftStep(s: GameState, sec: SectionDef, x0: number, lx: number) {
  if (!s.lift) {
    if (s.camX < x0 || lx === NONE || lx < x0 + sec.waves[0]?.at * P) return;
    if (!bothReady(s)) return;
    s.lift = { t: 0, next: 0, arrived: 0, ledge: 0, wave: 0, room: 0 };
    s.lock = 1;
    s.go = 0;
    tip(s, 'lift');
    return;
  }
  const L = s.lift;
  if (L.arrived) {
    // 도착: 다음 구간으로 걸어감
    if (s.section < chapterOf(s).sections.length - 1) {
      if (lx !== NONE && lx >= x0 + (sec.length - 200) * P) nextSection(s);
    } else if (s.players.every((p) => !active(p) || p.x >= x0 + (sec.length - 110) * P)) { s.phase = 'door'; s.phaseT = 0; }
    return;
  }
  L.t++;
  if (L.ledge > 0) {
    L.ledge--;
    if (L.ledge === 0) L.ledge = -1;
    // 오른쪽 끝에서 오른쪽으로 뛰면 숨은 방
    for (const p of s.players) {
      // 올려치기로 뜬 것 (jatkUsed 2) 은 뛴 것으로 치지 않는다
      if (!active(p) || p.z <= 0 || p.jatkUsed === 2 || p.dir !== 1 || p.x < s.camX + VIEW_W - EDGE - GIMMICK.ledgeEdge * P) continue;
      enterRoom(s, p, sec);
    }
  }
  // 숨은 방으로 모두 갔으면 (혼자 · 둘 다) 남은 무리는 건너뜀
  const inMain = s.players.filter(active).length;
  const inRoom = s.players.some((p) => p.mode === 'play' && p.where !== 'main');
  if (inRoom && inMain === 0) {
    for (const e of s.enemies) if (e.st !== 'dying') { e.st = 'dying'; e.t = 999; e.noReward = 1; }
    s.spawns = [];
    arrive(s);
    return;
  }
  if (fighting(s) || s.spawns.length) { s.noHit++; return; }
  if (L.next > 0) { L.next--; if (L.next === 0) spawnLiftWave(s, sec); return; }
  if (L.wave === 0) { spawnLiftWave(s, sec); return; }
  // 앞 무리를 물리침
  const done = L.wave - 1;
  if (sec.waves[done]?.after) tip(s, sec.waves[done].after!);
  if (sec.ledge && sec.ledge.afterWave === done && L.ledge === 0) { L.ledge = GIMMICK.ledgeLen; emit(s, { t: 'ledge' }); tip(s, 'ledge'); }
  if (L.wave >= sec.waves.length) { if (L.ledge <= 0) arrive(s); return; }
  L.next = sec.waves[L.wave].delay ?? GIMMICK.liftNext;
}

function spawnLiftWave(s: GameState, sec: SectionDef) {
  const L = s.lift!;
  const w = sec.waves[L.wave];
  if (!w) return;
  spawnWave(s, w, L.wave);
  emit(s, { t: 'wave', section: s.section, wave: L.wave });
  if (w.tip) tip(s, w.tip);
  L.wave++;
  s.wave = L.wave;
}

function arrive(s: GameState) {
  const L = s.lift!;
  const sec = chapterOf(s).sections[s.section];
  L.arrived = 1;
  L.ledge = -1;
  s.lock = 0;
  s.go = 1;
  s.wave = sec.waves.length;
  s.floor += sec.dir === 'down' ? -1 : 1;
  emit(s, { t: 'arrive' });
  emit(s, { t: 'go' });
  healAll(s, EASE.waveHealPct);
  // 숨은 방에서 기다리던 사람이 돌아옴
  for (const p of s.players) if (p.where === 'wait') backToMain(s, p);
}

function enterRoom(s: GameState, p: Hero, sec: SectionDef) {
  const L = s.lift!;
  p.where = 'room';
  p.x = 140 * P;
  p.y = idiv(DEPTH, 2);
  p.z = 0; p.vz = 0;
  setAct(p, 'none');
  emit(s, { t: 'room', p: p.idx, enter: true });
  if (!L.room && sec.ledge) {
    L.room = 1;
    sec.ledge.room.forEach((it, i) => dropItem(s, it, (520 + i * 60) * P, idiv(DEPTH, 2), 1));
  }
}

/** 숨은 방 한 틱: 오른쪽 끝(출구)에 가면 나감 — 승강대가 아직이면 기다림 */
export function roomStep(s: GameState) {
  for (const p of s.players) {
    if (p.mode !== 'play' || p.where !== 'room') continue;
    if (p.x < VIEW_W - EDGE - 30 * P || p.z > 0) continue;
    emit(s, { t: 'room', p: p.idx, enter: false });
    if (s.lift && !s.lift.arrived) { p.where = 'wait'; setAct(p, 'none'); } else backToMain(s, p);
  }
}

function backToMain(s: GameState, p: Hero) {
  p.where = 'main';
  p.x = s.camX + VIEW_W - 120 * P;
  p.y = clamp(idiv(DEPTH, 2), yMinAt(s, p.x) + HERO_BODY.bd * P, DEPTH - HERO_BODY.bd * P);
  p.z = 0; p.vz = 0;
  p.dir = -1;
  setAct(p, 'none');
}

// ---------------- 화면 · 둘이 하기 GO ----------------

/** 둘이 하기: 다음 무리는 두 사람 모두 화면 오른쪽 절반에 와야 (10초 지나면 뒤 사람을 데려옴) */
function bothReady(s: GameState): boolean {
  const heroes = s.players.filter(active);
  if (heroes.length < 2) return true;
  const half = s.camX + idiv(VIEW_W, 2);
  if (heroes.every((p) => p.x >= half)) { s.straggle = 0; return true; }
  s.straggle++;
  if (s.straggle < GIMMICK.straggle) return false;
  const front = heroes[0].x >= heroes[1].x ? heroes[0] : heroes[1];
  const back = front === heroes[0] ? heroes[1] : heroes[0];
  back.x = Math.max(half + 20 * P, front.x - 70 * P);
  back.y = front.y;
  back.z = 0; back.vz = 0;
  if (back.act !== 'grabbed') setAct(back, 'none');
  emit(s, { t: 'pull', p: back.idx });
  s.straggle = 0;
  return true;
}

export function cameraStep(s: GameState) {
  if (s.lock || s.bossRoom) return;
  const ch = chapterOf(s);
  const heroes = s.players.filter(active);
  if (!heroes.length) return;
  let want: number;
  if (heroes.length === 1) want = heroes[0].x - idiv(VIEW_W * 42, 100);
  else {
    want = idiv(heroes[0].x + heroes[1].x, 2) - idiv(VIEW_W, 2);
    // 뒤에 있는 사람이 화면 밖으로 밀려나지 않게
    want = Math.min(want, Math.min(heroes[0].x, heroes[1].x) - EDGE);
  }
  const sec = ch.sections[s.section];
  let max = sectionStart(ch, s.section) + (sec ? sec.length * P : 0) - VIEW_W;
  // 안 열린 문 앞에서 멈춤
  for (const pr of s.props) if (pr.kind === 'gate' && !pr.broken && pr.sec === s.section) max = Math.min(max, pr.x + 60 * P - VIEW_W);
  // 지붕 위 추격: 무리와 싸우지 않는 동안 화면이 저절로 간다 (뒤처진 사람은 왼쪽 끝에 밀려 따라옴)
  if (sec?.scroll && !s.lift) want = Math.max(want, s.camX + u10(sec.scroll));
  if (want > s.camX) s.camX = Math.min(want, Math.max(s.camX, max));
  if (s.go && s.camX > 0) {
    const w = sec?.waves[s.wave];
    if (w && leadX(s) >= sectionStart(ch, s.section) + (w.at - 260) * P) s.go = 0;
  }
}

// ---------------- 보스방 ----------------

export function enterBoss(s: GameState) {
  const ch = chapterOf(s);
  const x0 = bossStart(ch);
  s.bossRoom = 1;
  s.section = ch.sections.length;
  s.camX = x0;
  s.lock = 1;
  s.go = 0;
  s.enemies = [];
  s.shots = [];
  s.drops = [];
  s.spawns = [];
  s.hazards = [];
  s.lift = null;
  s.noHit = 0;
  placeHeroes(s, x0 + 150 * P);
  healAll(s, EASE.bossHealPct);
  for (const p of s.players) {
    // 마법사 명상: 보스방 문 앞에서 주문 횟수 절반(올림)이 다시 참
    if (p.cls === 'mage' && p.mode === 'play') {
      emit(s, { t: 'meditate', p: p.idx });
      meditate(s, p);
    }
  }
  spawnBoss(s, ch.boss.e);
  emit(s, { t: 'boss' });
  tip(s, 'boss');
}

/** 보스를 보스방 오른쪽에 (연전의 다음 보스도) */
export function spawnBoss(s: GameState, kind: EnemyKind) {
  const ch = chapterOf(s);
  const b = newEnemyBase(s, kind, bossStart(ch) + 720 * P, laneOf(ch, ch.sections.length, 2), 1);
  b.st = 'chase';
  b.t = 0;
  b.dir = -1;
  b.cd = 0;
  s.enemies.push(b);
  return b;
}

function meditate(s: GameState, p: Hero) {
  for (const id of CLASSES[p.cls].spells) {
    if (SPELLS[id].once) continue;
    const max = spellMax(s, p, id);
    const k = ringIndex(id);
    p.ring[k] = Math.min(max, p.ring[k] + idiv(max * PERKS.meditatePct + 99, 100));
  }
}

