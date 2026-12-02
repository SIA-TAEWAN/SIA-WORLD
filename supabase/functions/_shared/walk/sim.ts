/**
 * 시아산책 판 시뮬레이션 (1초 60틱 고정, 정수만). 화면과 서버(walk-finish)가 같은 함수로 돌린다.
 *
 *   const run = createRun(stageDef | { endless: true, seed })
 *   const events = step(run, bits)      // bits: 1 ← · 2 → · 4 점프(누르고 있음). 틱마다 한 번.
 *   run.s = 상태 (JSON 으로 저장 가능, 정수만). run.world = 판 세계 (world.ts, 그리기용 자리 함수 platAt · vineTip · emittedAt · yokaiAt)
 *
 * 규칙 요약: 땅에서만 가로 속도가 바뀐다 (공중 방향 조절 없음). 점프는 누른 순간의 속도로 날아가고, 일찍 떼면 낮게 (jumpCut).
 * 발판 끝에서 0.1초(COYOTE_TICKS) 안이면 점프 가능. 땅에 닿기 직전 누른 점프는 기억(JUMP_BUFFER).
 * 물에 빠지거나 위험물에 맞으면 마지막 깃발로 (제한시간은 계속, 노미스 보너스 없어짐). 방울이 있으면 위험물 한 번은 막아 준다.
 * 울타리 · 돌담에 걸리면 뒤로 반 칸 밀리고 1.5초 멈칫 (방울은 막아 주지 않는다 — 방울은 위험물만). 시간이 다 되면 실패.
 * 끝없는 모드는 한 번 걸리면 끝: 빠짐('fall') · 위험물('hit') · 울타리 · 돌담('fence', 규칙 3부터) 모두.
 */
import {
  BELL_SAFE, BODY_H, ENDLESS, TICKS_PER_SEC, BODY_HW, COYOTE_TICKS, DEAD_TICKS, FOOT_HW, GROUND_Y, HOURGLASS_TICKS, JUMP_BUFFER, M_PX, PHYS, RESPAWN_SAFE,
  SCORE, SINK_DEPTH, SIZES, STUMBLE_PUSH, STUMBLE_TICKS, SUB, VIEW_W, WARN_TICKS,
} from './config.ts';
import {
  BIN, buildEndless, buildStage, emittedAt, extendEndless, platAt, vineTip, yokaiAt, type StageDef, type World,
} from './world.ts';

/** 플레이어 상태 */
export const MODE = { ground: 0, air: 1, vine: 2, stumble: 3, dead: 4 } as const;
/** 판 결과 */
export const RESULT = { none: 0, clear: 1, fail: 2 } as const;
/** 끝 까닭: fall 빠짐 · hit 위험물 · fence 울타리 · 돌담에 걸림 (fall · hit · fence 는 끝없는 모드에서만 끝이 된다) */
export type EndWhy = '' | 'clear' | 'time' | 'fall' | 'hit' | 'fence' | 'quit';

export interface WalkState {
  /** 판 시작부터 센 틱 (움직이는 것의 자리 = t 의 함수) */
  t: number;
  /** 발 가운데 (SUB). 화면 px = x / SUB */
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** MODE */
  mode: number;
  /** 바라보는 쪽 1 | -1 */
  face: number;
  prevJ: number;
  /** 점프 기억 남은 틱 */
  buf: number;
  /** 발판 끝 점프 남은 틱 */
  coyote: number;
  /** 약한 중력으로 오르는 중: 1 = 점프 버튼을 누른 채 (떼면 낮은 점프), 2 = 북 (꼭대기까지) */
  holding: number;
  /** 밟고 있는 것: -1 땅, 0 이상 발판 번호, -2 공중 */
  support: number;
  /** 매달린 덩굴 번호 (-1 없음) · 방금 놓은 덩굴 (땅에 닿기 전엔 다시 못 잡음) */
  vine: number;
  vineLock: number;
  /** 멈칫 · 빠진 뒤 남은 틱 */
  stun: number;
  /** 무적 남은 틱 (깜빡임) */
  safe: number;
  /** 남은 시간 (틱) */
  timer: number;
  /** 되돌아갈 깃발 x (px) */
  cp: number;
  flagIdx: number;
  gateIdx: number;
  /** 다음에 넘을 장애물 번호 · 실수해서 점수 없는 장애물 번호 */
  obsIdx: number;
  spoiled: number;
  misses: number;
  stumbles: number;
  /** 방울을 가지고 있나 (0/1) · 방울이 막아 준 횟수 */
  bell: number;
  saves: number;
  score: number;
  combo: number;
  /** 이번 점프가 콤보를 이어 가나 */
  chain: number;
  /** 이 틱까지 뛰면 콤보 */
  comboUntil: number;
  /** 이번 비행에서 장애물을 넘었나 */
  flew: number;
  /** 주운 아이템 · 쓴 북 · 쓴 덩굴 (비트 묶음 31개씩) */
  got: number[];
  usedD: number[];
  usedV: number[];
  gold: number;
  pouches: number;
  /** 가장 멀리 간 x (px) */
  maxX: number;
  /** RESULT */
  result: number;
  why: EndWhy;
  timeBonus: number;
  noMissBonus: number;
  stars: number;
}

export interface Run {
  world: World;
  s: WalkState;
}

export type WalkEvent =
  | { type: 'jump'; x: number; y: number }
  | { type: 'land'; x: number; y: number }
  | { type: 'stumble'; x: number; y: number }
  | { type: 'splash'; x: number; y: number }
  | { type: 'hit'; x: number; y: number }
  | { type: 'bell-save'; x: number; y: number }
  | { type: 'respawn'; x: number }
  | { type: 'pickup'; kind: string; index: number; x: number; y: number; points: number }
  | { type: 'flag'; index: number; x: number }
  | { type: 'trampoline'; index: number; points: number }
  | { type: 'vine-grab'; index: number }
  | { type: 'vine-release'; index: number; points: number }
  | { type: 'obstacle'; index: number; kind: string; points: number; combo: number }
  | { type: 'time-warning' }
  | { type: 'gate'; add: number }
  | { type: 'clear'; score: number; timeBonus: number; noMissBonus: number; stars: number }
  | { type: 'fail'; why: EndWhy };

export type RunTarget = StageDef | World | { endless: true; seed: number };

export function createRun(target: RunTarget): Run {
  const world = 'ground' in target ? target : 'endless' in target ? buildEndless(target.seed) : buildStage(target);
  const s: WalkState = {
    t: 0, x: world.startX * SUB, y: GROUND_Y * SUB, vx: 0, vy: 0, mode: MODE.ground, face: 1, prevJ: 0, buf: 0, coyote: 0, holding: 0,
    support: -1, vine: -1, vineLock: -1, stun: 0, safe: 0, timer: world.limit, cp: world.startX, flagIdx: 0, gateIdx: 0, obsIdx: 0, spoiled: -1,
    misses: 0, stumbles: 0, bell: 0, saves: 0, score: 0, combo: 0, chain: 0, comboUntil: -1, flew: 0, got: [], usedD: [], usedV: [], gold: 0, pouches: 0,
    maxX: world.startX, result: RESULT.none, why: '', timeBonus: 0, noMissBonus: 0, stars: 0,
  };
  return { world, s };
}

/** 상태 복사 (봇 · 되감기용) */
export function cloneState(s: WalkState): WalkState {
  return { ...s, got: s.got.slice(), usedD: s.usedD.slice(), usedV: s.usedV.slice() };
}

const has = (m: number[], i: number) => ((m[(i / 31) | 0] ?? 0) & (1 << i % 31)) !== 0;
const mark = (m: number[], i: number) => {
  const k = (i / 31) | 0;
  while (m.length <= k) m.push(0);
  m[k] |= 1 << i % 31;
};

/** 발 상자가 땅 위에 있나 (x: SUB) */
function onGround(w: World, x: number): boolean {
  const l = x - FOOT_HW * SUB;
  const r = x + FOOT_HW * SUB;
  const g = w.ground;
  // x0 < r 인 마지막 땅
  let lo = 0;
  let hi = g.length - 1;
  let k = -1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (g[m].x0 * SUB < r) { k = m; lo = m + 1; } else hi = m - 1;
  }
  return k >= 0 && g[k].x1 * SUB > l;
}

const footOver = (x: number, a: number, b: number) => x + FOOT_HW * SUB > a * SUB && x - FOOT_HW * SUB < b * SUB;

let stampN = 0;
const seen = new Map<number, number>();
/** 플레이어 근처 칸들의 번호 (겹친 것 한 번씩) */
function near(w: World, x: number, key: 'f' | 'd' | 'p' | 'v' | 'e' | 'y' | 'i'): number[] {
  const px = Math.floor(x / SUB);
  const a = Math.floor((px - 64) / BIN) + w.binOff;
  const b = Math.floor((px + 64) / BIN) + w.binOff;
  if (a === b) return w.bins[a]?.[key] ?? EMPTY;
  stampN++;
  const out: number[] = [];
  for (let i = Math.max(0, a); i <= b; i++) {
    const list = w.bins[i]?.[key];
    if (!list) continue;
    for (const n of list) {
      if (seen.get(n) === stampN) continue;
      seen.set(n, stampN);
      out.push(n);
    }
  }
  if (seen.size > 4096) seen.clear();
  return out;
}
const EMPTY: number[] = [];

/** 한 틱. 끝난 판이면 아무것도 안 한다. out = null 이면 사건을 모으지 않는다 (봇) */
export function step(run: Run, bits: number, out: WalkEvent[] | null = []): WalkEvent[] {
  const ev = out ?? NOEV;
  const s = run.s;
  const w = run.world;
  if (s.result) return ev;
  const emit = (e: WalkEvent) => { if (out) out.push(e); };
  s.t++;
  const t = s.t;
  const J = bits & 4 ? 1 : 0;
  const L = bits & 1;
  const R = bits & 2;
  if (J && !s.prevJ) s.buf = JUMP_BUFFER;
  else if (s.buf > 0) s.buf--;
  s.prevJ = J;
  if (s.safe > 0) s.safe--;
  const G = GROUND_Y * SUB;
  const px = () => Math.floor(s.x / SUB);
  const py = () => Math.floor(s.y / SUB);

  const finish = (result: number, why: EndWhy) => {
    s.result = result;
    s.why = why;
    if (result === RESULT.clear) {
      s.timeBonus = Math.floor(s.timer / 60) * SCORE.perSec;
      s.noMissBonus = s.misses === 0 ? SCORE.noMiss : 0;
      s.score += s.timeBonus + s.noMissBonus;
      s.stars = s.misses ? 1 : s.gold > 0 ? 3 : 2;
      emit({ type: 'clear', score: s.score, timeBonus: s.timeBonus, noMissBonus: s.noMissBonus, stars: s.stars });
    } else {
      if (w.endless) s.score = endlessDistance(w, s);
      emit({ type: 'fail', why });
    }
  };
  const resetCombo = () => { s.combo = 0; s.chain = 0; s.comboUntil = -1; s.flew = 0; };
  const miss = (why: 'fall' | 'hit') => {
    s.misses++;
    resetCombo();
    s.spoiled = s.obsIdx;
    s.vine = -1;
    s.holding = 0;
    emit({ type: why === 'fall' ? 'splash' : 'hit', x: px(), y: py() });
    if (w.endless) { finish(RESULT.fail, why); return; }
    s.mode = MODE.dead;
    s.stun = DEAD_TICKS;
    s.vx = 0;
    s.vy = 0;
  };
  const takeoff = (vy: number, button: boolean) => {
    s.vy = -vy;
    s.mode = MODE.air;
    s.holding = button ? 1 : 0;
    s.buf = 0;
    s.coyote = 0;
    s.support = -2;
    s.chain = t <= s.comboUntil ? 1 : 0;
    s.flew = 0;
  };

  // ---- 움직임 ----
  if (s.mode === MODE.dead) {
    if (--s.stun <= 0) {
      s.x = s.cp * SUB; s.y = G; s.vx = 0; s.vy = 0; s.mode = MODE.ground; s.support = -1; s.safe = RESPAWN_SAFE;
      s.holding = 0; s.buf = 0; s.vineLock = -1; s.face = 1;
      emit({ type: 'respawn', x: s.cp });
    }
  } else if (s.mode === MODE.stumble) {
    s.vx = 0;
    if (--s.stun <= 0) { s.mode = MODE.ground; s.support = -1; }
  } else if (s.mode === MODE.vine) {
    const v = w.vines[s.vine];
    if (J && s.buf === JUMP_BUFFER) {
      // 놓기: 덩굴 끝의 속도로 날아간다
      const a = vineTip(v, t);
      const b = vineTip(v, t + 1);
      s.x = a.x * SUB; s.y = (a.y + BODY_H) * SUB;
      takeoff(0, false);
      s.vx = (b.x - a.x) * SUB;
      s.vy = (b.y - a.y) * SUB - PHYS.vineBoost;
      s.vineLock = s.vine;
      let points = 0;
      if (!has(s.usedV, s.vine)) { mark(s.usedV, s.vine); points = SCORE.special; s.score += points; }
      emit({ type: 'vine-release', index: s.vine, points });
      s.vine = -1;
      if (s.vx) s.face = s.vx > 0 ? 1 : -1;
    } else {
      const a = vineTip(v, t);
      s.x = a.x * SUB; s.y = (a.y + BODY_H) * SUB;
    }
  } else {
    if (s.mode === MODE.ground) {
      const dir = R && !L ? 1 : L && !R ? -1 : 0;
      const max = PHYS.maxSpeed;
      if (dir === 0) s.vx = s.vx > 0 ? Math.max(0, s.vx - PHYS.friction) : Math.min(0, s.vx + PHYS.friction);
      else {
        s.face = dir;
        const along = dir * s.vx;
        if (along < 0) s.vx += dir * PHYS.turn;
        else if (along < max) s.vx = dir * Math.min(along + PHYS.accel, max);
        else s.vx = dir * Math.max(along - PHYS.friction, max);
      }
      if (s.buf > 0) { takeoff(PHYS.jumpVy, true); emit({ type: 'jump', x: px(), y: py() }); }
    } else if (s.coyote > 0) {
      if (s.buf > 0) { s.y = Math.min(s.y, G); takeoff(PHYS.jumpVy, true); emit({ type: 'jump', x: px(), y: py() }); }
      else s.coyote--;
    }
    // 발판에 실려 간다
    if (s.mode === MODE.ground && s.support >= 0) {
      const p = w.plats[s.support];
      const a = platAt(p, t - 1);
      const b = platAt(p, t);
      s.x += (b.x - a.x) * SUB;
      s.y = b.y * SUB;
    }
    if (s.mode === MODE.air) {
      if (s.holding) {
        if (s.holding === 1 && !J) { s.holding = 0; if (s.vy < -PHYS.jumpCut) s.vy = -PHYS.jumpCut; }
        else if (s.vy >= 0) s.holding = 0;
      }
      // 누르고 오르는 동안만 약한 중력, 떼거나 내려올 때는 강한 중력 (꼭대기에서 떠 있지 않게)
      s.vy = Math.min(s.vy + (s.holding && s.vy < 0 ? PHYS.gravity : PHYS.fallGravity), PHYS.maxFall);
    }
    const prevFeet = s.y;
    s.x += s.vx;
    if (s.x < w.minX * SUB) { s.x = w.minX * SUB; s.vx = 0; }
    if (s.mode === MODE.air) s.y += s.vy;

    // ---- 밟을 곳 ----
    if (s.mode === MODE.ground) {
      let ok = false;
      if (s.support >= 0) {
        const p = w.plats[s.support];
        const at = platAt(p, t);
        ok = footOver(s.x, at.x, at.x + p.w);
        if (!ok && at.y === GROUND_Y && onGround(w, s.x)) { s.support = -1; ok = true; }
      } else {
        ok = onGround(w, s.x);
        if (!ok) {
          for (const i of near(w, s.x, 'p')) {
            const p = w.plats[i];
            const at = platAt(p, t);
            if (at.y === GROUND_Y && footOver(s.x, at.x, at.x + p.w)) { s.support = i; ok = true; break; }
          }
        }
      }
      if (!ok) { s.mode = MODE.air; s.support = -2; s.vy = 0; s.coyote = COYOTE_TICKS; s.flew = 0; }
    } else if (s.mode === MODE.air && s.vy >= 0) {
      let top = Infinity;
      let sup = -2;
      if (prevFeet <= G && s.y >= G && onGround(w, s.x)) { top = G; sup = -1; }
      for (const i of near(w, s.x, 'p')) {
        const p = w.plats[i];
        const at = platAt(p, t);
        const prev = platAt(p, t - 1);
        const y = at.y * SUB;
        const tol = Math.abs(at.y - prev.y) * SUB + SUB;
        if (prevFeet <= y + tol && s.y >= y && footOver(s.x, at.x, at.x + p.w) && y < top) { top = y; sup = i; }
      }
      if (sup !== -2) {
        s.y = top; s.vy = 0; s.mode = MODE.ground; s.support = sup; s.vineLock = -1; s.coyote = 0;
        if (s.flew) s.comboUntil = t + SCORE.comboTicks;
        s.chain = 0; s.flew = 0;
        emit({ type: 'land', x: px(), y: py() });
      } else if (s.y > G + SINK_DEPTH * SUB) {
        miss('fall');
      }
    }
  }

  if (!s.result && (s.mode === MODE.ground || s.mode === MODE.air || s.mode === MODE.vine)) {
    const feet = s.y;
    const head = s.y - BODY_H * SUB;
    const bl = s.x - BODY_HW * SUB;
    const br = s.x + BODY_HW * SUB;
    // 울타리 · 돌담
    if (s.mode !== MODE.vine) {
      for (const i of near(w, s.x, 'f')) {
        const f = w.fences[i];
        if (br > f.x * SUB && bl < (f.x + f.w) * SUB && feet > (GROUND_Y - f.h) * SUB && head < G) {
          const left = s.x < (f.x * 2 + f.w) * (SUB / 2);
          s.x = (left ? f.x - BODY_HW - STUMBLE_PUSH : f.x + f.w + BODY_HW + STUMBLE_PUSH) * SUB;
          s.y = G; s.vx = 0; s.vy = 0; s.mode = MODE.stumble; s.stun = STUMBLE_TICKS; s.support = -1; s.holding = 0;
          s.stumbles++; s.spoiled = s.obsIdx; resetCombo();
          emit({ type: 'stumble', x: px(), y: py() });
          // 끝없는 모드: 울타리에 걸려도 끝 (방울은 울타리를 막지 않는다 — 모험 모드와 같다)
          if (w.endless) finish(RESULT.fail, 'fence');
          break;
        }
      }
    }
    // 북
    if (s.mode === MODE.ground || (s.mode === MODE.air && s.vy >= 0)) {
      for (const i of near(w, s.x, 'd')) {
        const d = w.drums[i];
        if (footOver(s.x, d.x, d.x + d.w) && s.y >= (GROUND_Y - SIZES.drumH) * SUB && s.y <= G + SUB) {
          s.y = (GROUND_Y - SIZES.drumH) * SUB;
          takeoff(PHYS.drumVy, false);
          s.holding = 2;
          let points = 0;
          if (!has(s.usedD, i)) { mark(s.usedD, i); points = SCORE.special; s.score += points; }
          emit({ type: 'trampoline', index: i, points });
          break;
        }
      }
    }
    // 덩굴 잡기
    if (s.mode === MODE.air) {
      for (const i of near(w, s.x, 'v')) {
        if (i === s.vineLock) continue;
        const tip = vineTip(w.vines[i], t);
        if (Math.abs(s.x - tip.x * SUB) <= SIZES.grabX * SUB && Math.abs(s.y - BODY_H * SUB - tip.y * SUB) <= SIZES.grabY * SUB) {
          s.mode = MODE.vine; s.vine = i; s.vx = 0; s.vy = 0; s.holding = 0;
          s.x = tip.x * SUB; s.y = (tip.y + BODY_H) * SUB;
          emit({ type: 'vine-grab', index: i });
          break;
        }
      }
    }
    // 위험물
    // 이 틱에 이미 끝났으면 (끝없는 모드 울타리) 위험물을 또 보지 않는다 — fail 이 두 번 나가고 why 가 hit 로 바뀌던 것
    if (!s.result && s.safe === 0) {
      let hit = false;
      const bx0 = s.x - BODY_HW * SUB, bx1 = s.x + BODY_HW * SUB, by0 = s.y - BODY_H * SUB, by1 = s.y;
      const touch = (cx: number, cy: number, half: number) =>
        bx1 > (cx - half) * SUB && bx0 < (cx + half) * SUB && by1 > (cy - half) * SUB && by0 < (cy + half) * SUB;
      for (const i of near(w, s.x, 'e')) {
        const e = w.emitters[i];
        const half = e.r - SIZES.hazardShrink;
        for (const o of emittedAt(e, t)) if (touch(o.x, o.y - e.r, half)) { hit = true; break; }
        if (hit) break;
      }
      if (!hit) {
        for (const i of near(w, s.x, 'y')) {
          const p = yokaiAt(w.yokai[i], t);
          if (touch(p.x, p.y, SIZES.yokaiR - SIZES.hazardShrink)) { hit = true; break; }
        }
      }
      if (hit) {
        if (s.bell) { s.bell = 0; s.saves++; s.safe = BELL_SAFE; emit({ type: 'bell-save', x: px(), y: py() }); }
        else miss('hit');
      }
    }
  }

  if (!s.result && s.mode !== MODE.dead) {
    // 아이템
    const R2 = SIZES.itemR;
    for (const i of near(w, s.x, 'i')) {
      if (has(s.got, i)) continue;
      const it = w.items[i];
      if (s.x + BODY_HW * SUB > (it.x - R2) * SUB && s.x - BODY_HW * SUB < (it.x + R2) * SUB && s.y > (it.y - R2) * SUB && s.y - BODY_H * SUB < (it.y + R2) * SUB) {
        mark(s.got, i);
        let points = 0;
        if (it.kind === 'pouch') { points = SCORE.pouch; s.pouches++; }
        else if (it.kind === 'gold') { points = SCORE.gold; s.gold++; }
        // 끝없는 모드는 시간 문과 같은 상한까지만 (넘겨 두면 다음 시간 문이 상한으로 깎아 시간이 줄어든다)
        else if (it.kind === 'hourglass') s.timer = w.endless ? Math.min(s.timer + HOURGLASS_TICKS, ENDLESS.maxSec * TICKS_PER_SEC) : s.timer + HOURGLASS_TICKS;
        else if (it.kind === 'bell') s.bell = 1;
        s.score += points;
        emit({ type: 'pickup', kind: it.kind, index: i, x: it.x, y: it.y, points });
      }
    }
    const solid = s.mode === MODE.ground || (s.mode === MODE.air && s.y <= G) || s.mode === MODE.vine || s.mode === MODE.stumble;
    // 장애물 넘기
    while (solid && s.obsIdx < w.obstacles.length && s.x >= w.obstacles[s.obsIdx].x1 * SUB) {
      const i = s.obsIdx++;
      if (i === s.spoiled) continue;
      if (s.chain) s.combo = Math.min(SCORE.comboMax, s.combo + 1);
      else s.combo = 0;
      s.flew = 1;
      if (s.mode === MODE.ground) s.comboUntil = t + SCORE.comboTicks;
      const points = Math.floor((SCORE.obstacle * (10 + s.combo)) / 10);
      s.score += points;
      emit({ type: 'obstacle', index: i, kind: w.obstacles[i].kind, points, combo: s.combo });
    }
    // 깃발
    while (solid && s.flagIdx < w.flags.length && s.x >= w.flags[s.flagIdx] * SUB) {
      s.cp = w.flags[s.flagIdx];
      emit({ type: 'flag', index: s.flagIdx, x: s.cp });
      s.flagIdx++;
    }
    // 끝없는 모드 시간 문
    while (s.gateIdx < w.gates.length && s.x >= w.gates[s.gateIdx].x * SUB) {
      const add = w.gates[s.gateIdx++].add;
      s.timer = Math.max(s.timer, Math.min(s.timer + add, ENDLESS.maxSec * TICKS_PER_SEC));
      emit({ type: 'gate', add });
    }
    const pxx = Math.floor(s.x / SUB);
    if (pxx > s.maxX) s.maxX = pxx;
    if (w.endless && pxx > w.builtTo - 2 * VIEW_W) extendEndless(w, w.builtTo + 2 * VIEW_W);
    // 결승
    if (w.goal >= 0 && s.x >= w.goal * SUB && solid) finish(RESULT.clear, 'clear');
  }

  if (!s.result) {
    const before = s.timer;
    s.timer--;
    if (before > WARN_TICKS && s.timer <= WARN_TICKS) emit({ type: 'time-warning' });
    if (s.timer <= 0) { s.timer = 0; finish(RESULT.fail, 'time'); }
  }
  return ev;
}
const NOEV: WalkEvent[] = [];

/** 끝없는 모드 거리 (m) */
export function endlessDistance(w: World, s: WalkState): number {
  return Math.max(0, Math.floor((s.maxX - w.startX) / M_PX));
}

/** 판을 그만둠 (포기) — 기록 끝에서 아직 안 끝났으면 서버도 이렇게 본다 */
export function quit(run: Run): void {
  const s = run.s;
  if (s.result) return;
  s.result = RESULT.fail;
  s.why = 'quit';
  if (run.world.endless) s.score = endlessDistance(run.world, s);
}
