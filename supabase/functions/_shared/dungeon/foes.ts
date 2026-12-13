/**
 * 요괴 · 보스 한 틱 (PRD 「요괴 (적)」, 보스 패턴은 data/enemies.ts BOSSES 표).
 *  - melee: 졸개 · 방패 · 대장 · 망령 · 늪 · 그림자 무사 · 석상 요괴 (다가가 휘두르기)
 *  - thrower: 거리를 두고 밤송이 · club: 내려치기와 잡아 던지기 번갈아 · winged: 떠 있다가 급강하
 *  - caster: 거리를 두고 불 · 얼음, 가끔 순간 이동 · wisp: 천천히 따라옴 (보스가 부름) · boss: bossStep
 */
import {
  BOLT_OFF, COMBAT, DEPTH, ENEMIES, FOE, GIMMICK, HERO_BODY, LIMITS, P, ROCK, clamp, idiv, pct, sign,
  type BossDef, type EnemyKind,
} from './config.ts';
import { randInt } from './rng.ts';
import {
  VIEW_W, active, bdef, bossPhase, clampHero, edef, emit, enemySolid, gOf, hurtHero, killEnemy, newEnemyBase, onScreen, setAct, tip, tryMove, u10, walk10, yMinAt,
} from './core.ts';
import { enemyShot } from './magic.ts';
import type { Enemy, GameState, Hero } from './types.ts';

export const newEnemy = newEnemyBase;

function nearestHero(s: GameState, e: Enemy): Hero | null {
  let best: Hero | null = null;
  let bd = 0;
  for (const p of s.players) {
    if (!active(p)) continue;
    const d = Math.abs(p.x - e.x) + Math.abs(p.y - e.y) * 2;
    if (!best || d < bd) { best = p; bd = d; }
  }
  return best;
}
/** 노리는 사람: 마지막에 자기를 때린 사람 (없으면 가까운 사람) */
function targetOf(s: GameState, e: Enemy): Hero | null {
  const t = s.players[e.target];
  if (t && active(t)) return t;
  const n = nearestHero(s, e);
  if (n) e.target = n.idx;
  return n;
}

function enemyMove(s: GameState, e: Enemy, dx: number, dy: number, solid = true): boolean {
  const d = edef(e);
  let mx = dx, my = dy;
  if (e.weak > 0) { mx = idiv(mx * 6, 10); my = idiv(my * 6, 10); }
  return tryMove(s, 1, e.id, e, mx, my, d.bw * P, d.bd * P, d.h * P, idiv(walk10(d.walkY10), 2), solid && enemySolid(e));
}

/** 바라볼 방향이 바뀌면 돌아서는 시간 (모든 요괴 약 0.3초 — 도적이 등 뒤를 노리는 틈) */
function face(e: Enemy, want: number): boolean {
  if (want === 0 || want === e.dir) return true;
  e.st = 'turn';
  e.t = 0;
  return false;
}

/** 앞쪽 사람을 친다 (휘두르기가 끝나는 틱) */
function strike(s: GameState, e: Enemy, dmg: number, reach: number, down = false) {
  for (const p of s.players) {
    if (!active(p)) continue;
    const fx = (p.x - e.x) * e.dir;
    if (fx >= -8 * P && fx <= reach * P + HERO_BODY.bw * P && Math.abs(p.y - e.y) <= COMBAT.tol * P + HERO_BODY.bd * P && p.z < 56 * P) hurtHero(s, p, dmg, e.x, { down });
  }
}

export function enemyStep(s: GameState, e: Enemy) {
  const d = edef(e);
  e.t++;
  if (e.cd > 0) e.cd--;
  if (e.weak > 0) e.weak--;
  if (bdef(e)) { bossStep(s, e, bdef(e)!); return; }

  // 공중 · 넘어짐 · 쓰러짐
  if (e.st === 'air' || (e.st === 'dying' && e.z > 0)) {
    e.x += e.vx;
    e.vz -= gOf(s);
    e.z += e.vz;
    // 승강대 밖으로 밀려나면 떨어져 바로 쓰러짐 (큰 요괴는 가장자리에서 멈춤)
    if (s.lift && !s.lift.arrived && e.st === 'air') {
      if (e.x < s.camX + 12 * P || e.x > s.camX + VIEW_W - 12 * P) {
        if (!d.big) { emit(s, { t: 'fall', e: e.id }); killEnemy(s, e.target, e, e.vx >= 0 ? 1 : -1); e.z = 0; e.t = 30; return; }
        e.x = clamp(e.x, s.camX + 12 * P, s.camX + VIEW_W - 12 * P);
      }
    }
    if (e.z <= 0) {
      e.z = 0; e.vz = 0; e.vx = 0;
      if (e.st === 'air') { e.st = 'down'; e.t = 0; }
    }
    return;
  }
  if (e.st === 'dying') { if (e.t < 10) e.x += e.vx; return; }
  if (e.st === 'flee') {
    // 도망: 가까운 화면 끝 쪽으로 달려 나간다 (경험치 없음)
    const away = e.x >= s.camX + idiv(VIEW_W, 2) ? 1 : -1;
    e.dir = away;
    e.x += away * u10(FOE.fleeSpeed10);
    if (!onScreen(s, e.x, -80 * P)) { e.st = 'dying'; e.t = 999; }
    return;
  }
  if (e.st === 'down') { if (e.t >= COMBAT.enemyDown) { e.st = 'getup'; e.t = 0; } return; }
  if (e.st === 'getup') {
    if (e.t >= COMBAT.enemyGetup) {
      e.st = 'chase'; e.t = 0; e.alert = 1;
      if (e.hp <= 0) { e.hp = Math.max(1, pct(e.maxHp, d.revivePct ?? 50)); emit(s, { t: 'rise', e: e.id }); }
      // 넘어진 채 얼음 폭풍 · 붙잡기에 걸렸으면 일어나자마자 멈춘다 (규칙 13, holdEnemy)
      if (e.hold > 0) e.st = 'held';
    }
    return;
  }
  if (e.st === 'hurt') { if (e.t >= d.stun) { e.st = 'chase'; e.t = 0; } return; }
  if (e.st === 'held') { e.hold--; if (e.hold <= 0) { e.hold = 0; e.st = 'chase'; e.t = 0; } return; }
  if (e.st === 'turn') { if (e.t >= COMBAT.turn) { e.dir = e.dir === 1 ? -1 : 1; e.st = 'chase'; e.t = 0; } return; }
  if (e.st === 'sleep') {
    // 깨어나는 석상: 다가가면 깨어남
    for (const p of s.players) if (active(p) && Math.abs(p.x - e.x) <= GIMMICK.wakeDist * P && Math.abs(p.y - e.y) <= 40 * P) { e.st = 'chase'; e.t = 0; e.alert = 1; emit(s, { t: 'wake', e: e.id }); break; }
    return;
  }

  if (d.ai === 'wisp') { wispStep(s, e); return; }

  const speedX = walk10(d.walk10), speedY = walk10(d.walkY10);
  if (e.st === 'enter') {
    if (e.z > 0 && d.ai !== 'winged') {
      // 위에서 떨어짐 (그림자 예고) — 깔린 사람은 조금 다침
      e.vz -= gOf(s);
      e.z = Math.max(0, e.z + e.vz);
      if (e.z === 0) {
        e.vz = 0;
        for (const p of s.players) if (active(p) && p.z === 0 && Math.abs(p.x - e.x) < (d.bw + HERO_BODY.bw) * P && Math.abs(p.y - e.y) < (d.bd + HERO_BODY.bd) * P) hurtHero(s, p, FOE.dropDmg, e.x);
        e.st = e.alert ? 'chase' : 'idle'; e.t = 0;
        foeTip(s, e);
      }
      return;
    }
    const dx = e.postX - e.x, dy = e.postY - e.y;
    enemyMove(s, e, clamp(dx, -speedX, speedX), clamp(dy, -speedY, speedY), false);
    if (d.ai === 'winged') e.z = Math.min(FOE.hoverZ * P, e.z + 3 * P);
    if (dx !== 0) e.dir = dx > 0 ? 1 : -1;
    if (Math.abs(dx) <= speedX && Math.abs(dy) <= speedY) {
      e.st = e.alert ? 'chase' : 'idle';
      e.t = 0;
      foeTip(s, e);
    }
    return;
  }

  if (d.ai === 'club' && (e.st === 'gwind' || e.st === 'grab')) { clubGrabStep(s, e); return; }
  if (d.ai === 'winged' && (e.st === 'swoop' || e.st === 'rise')) { swoopStep(s, e); return; }
  if (d.ai === 'caster' && e.st === 'tele') { casterTele(s, e); return; }
  if (d.blink && e.st === 'tele') { blinkBehind(s, e); return; }
  if (d.ai === 'rusher' && e.st === 'rush') { rushStep(s, e); return; }

  if (e.st === 'wind') {
    if (e.t >= d.atk.wind) {
      e.st = 'recover';
      e.t = 0;
      e.cd = d.atk.cd;
      if (d.ai === 'rusher') {
        // 몸을 낮춘 뒤 앞으로 들이받는다 (recover 는 들이받기가 끝난 뒤)
        e.st = 'rush'; e.aimX = 0;
      } else if (d.ai === 'thrower' && d.shot) {
        // 불씨 도깨비: 부채꼴로 여러 발 (가운데 = 자기 줄)
        // 부채 전체를 걷는 띠 안으로 옮긴다 (한 발씩 자르면 바깥 발이 가운데 발과 겹쳐 같은 줄에 두 번 맞음)
        const lo = yMinAt(s, e.x) + 6 * P, hi = DEPTH - 6 * P, half = idiv(d.shot.n - 1, 2) * d.shot.spread * P;
        const c = hi - lo >= 2 * half ? clamp(e.y, lo + half, hi - half) : idiv(lo + hi, 2);
        for (let i = 0; i < d.shot.n; i++) enemyShot(s, e, d.shot.kind, ROCK.speed, d.atk.dmg, clamp(c + (i - idiv(d.shot.n - 1, 2)) * d.shot.spread * P, lo, hi));
        emit(s, { t: 'rock', e: e.id });
      } else if (d.ai === 'thrower') {
        enemyShot(s, e, 'rock', ROCK.speed, d.atk.dmg);
        emit(s, { t: 'rock', e: e.id });
      } else if (d.ai === 'caster') {
        enemyShot(s, e, e.pat % 2 ? 'eice' : 'efire', FOE.spellSpeed, e.pat % 2 ? idiv(d.atk.dmg, 2) : d.atk.dmg);
        e.pat++;
        emit(s, { t: 'rock', e: e.id });
      } else if (d.quake) {
        // 큰 방망이 도깨비: 땅 내려치기 — 둘레 땅에 있는 사람은 넘어짐 (점프로 피함)
        const cx = e.x + e.dir * 40 * P;
        emit(s, { t: 'quake', x: cx, y: e.y, r: d.quake.radius });
        for (const p of s.players) {
          if (!active(p) || p.z > 24 * P) continue;
          if (Math.abs(p.x - cx) <= (d.quake.radius + HERO_BODY.bw) * P && Math.abs(p.y - e.y) <= 56 * P) hurtHero(s, p, d.atk.dmg, e.x, { down: true });
        }
      } else {
        strike(s, e, d.atk.dmg, d.atk.reach, d.ai === 'club');
      }
    }
    return;
  }
  if (e.st === 'recover') { if (e.t >= d.atk.recover) { e.st = 'chase'; e.t = 0; } return; }

  // 날개 요괴: 떠 있는 높이로 돌아감
  if (d.ai === 'winged' && e.z < FOE.hoverZ * P) e.z = Math.min(FOE.hoverZ * P, e.z + 3 * P);

  // 알아보기: 범위 안에 사람이 오면 (화면 안에서), 또는 맞으면 (hitEnemy)
  if (!e.alert) {
    for (const p of s.players) if (active(p) && Math.abs(p.x - e.x) <= d.aggro * P && Math.abs(p.y - e.y) <= 120 * P && onScreen(s, e.x)) e.alert = 1;
  }
  if (!e.alert) {
    const side = idiv(s.tick + e.id * 37, 150) % 2 === 0 ? 1 : -1;
    const wantX = e.postX + side * 30 * P;
    const dx = wantX - e.x;
    if (Math.abs(dx) > speedX) { const want = sign(dx); if (face(e, want)) enemyMove(s, e, want * idiv(speedX, 2), 0); }
    return;
  }

  const h = targetOf(s, e);
  if (!h) return;
  e.st = 'chase';
  const side = e.x >= h.x ? 1 : -1;
  const wantDir = h.x >= e.x ? 1 : -1;
  const ready = onScreen(s, e.x, 20 * P);
  if (d.ai === 'thrower' || d.ai === 'caster' || d.ai === 'rusher') {
    const dist = Math.abs(h.x - e.x);
    const dy = h.y - e.y;
    const near = d.ai === 'caster' ? 220 : d.ai === 'rusher' ? 170 : 150, far = d.ai === 'caster' ? 400 : d.ai === 'rusher' ? 280 : 330;
    let mx = 0;
    if (dist < near * P) mx = side * speedX;
    else if (dist > far * P) mx = -side * speedX;
    if (e.x < s.camX + 40 * P) mx = speedX; else if (e.x > s.camX + VIEW_W - 40 * P) mx = -speedX;
    const my = Math.abs(dy) > 6 * P ? sign(dy) * speedY : 0;
    if (!face(e, wantDir)) return;
    if (mx !== 0 || my !== 0) {
      const solid = onScreen(s, e.x, 10 * P);
      // 규칙 19: 앞뒤 · 옆이 다 막히면 (뒤 줄 소품 사이에 끼임 — 봇 판이 영영 멈추던 것) 줄만 맞추며 소품을 지나간다
      if (!enemyMove(s, e, mx, my, solid) && my !== 0 && !enemyMove(s, e, 0, my, solid)) enemyMove(s, e, 0, my, false);
    }
    if (d.ai === 'caster') {
      e.left++;
      if (e.left >= FOE.teleEvery && ready) { e.left = 0; e.st = 'tele'; e.t = 0; return; }
    }
    if (e.cd === 0 && ready && Math.abs(dy) <= COMBAT.tol * P && dist >= 110 * P && dist <= d.atk.reach * P) { e.st = 'wind'; e.t = 0; }
    return;
  }
  if (d.ai === 'winged') {
    // 사람 옆 위로 날아가 급강하
    // 규칙 19: 설 자리는 화면 안 (사람이 화면 끝에 서면 화면 밖에 떠서 영영 내려오지 않던 것)
    const wantX = clamp(h.x + side * 90 * P, s.camX + 40 * P, s.camX + VIEW_W - 40 * P);
    const dx = wantX - e.x, dy = h.y - e.y;
    if (onScreen(s, e.x, 10 * P) || true) {
      e.x += Math.abs(dx) > 4 * P ? sign(dx) * speedX : 0;
      e.y = clamp(e.y + (Math.abs(dy) > 4 * P ? sign(dy) * speedY : 0), yMinAt(s, e.x) + d.bd * P, DEPTH - d.bd * P);
    }
    e.dir = wantDir as 1 | -1;
    if (e.cd === 0 && ready && Math.abs(dx) < 30 * P && Math.abs(dy) < 10 * P && e.z >= FOE.hoverZ * P - 4 * P) {
      e.st = 'swoop'; e.t = 0; e.aimX = 0; e.aimY = h.x;
    }
    return;
  }
  // 다가가 휘두르기 (졸개 · 방패 · 대장 · 망령 · 늪 · 그림자 무사 · 석상 요괴 · 방망이)
  // 설 자리는 화면 안쪽 (화면 끝에 몰려 '화면 밖'으로 남으면 영영 휘두르지 못하므로)
  const wantX = clamp(h.x + side * (d.atk.reach - 18) * P, s.camX + 30 * P, s.camX + VIEW_W - 30 * P);
  let dx = wantX - e.x;
  const dy = h.y - e.y;
  if (!onScreen(s, e.x, 10 * P)) dx = e.x < s.camX ? VIEW_W : -VIEW_W; // 화면 밖이면 일단 들어온다 (느린 요괴도)
  const mx = Math.abs(dx) > 4 * P ? sign(dx) * speedX : 0;
  const my = Math.abs(dy) > 4 * P ? sign(dy) * speedY : 0;
  if (!face(e, wantDir)) return;
  // 푸른 망령: 가끔 등 뒤로 순간 이동
  if (d.blink) {
    e.left++;
    if (e.left >= d.blink.every && onScreen(s, e.x, 20 * P) && e.cd === 0) { e.left = 0; e.st = 'tele'; e.t = 0; return; }
  }
  // 화면 밖에서는 막히지 않고 들어온다 (석상 조각 · 소품에 걸려 영영 못 들어오던 것)
  if ((mx !== 0 || my !== 0) && !enemyMove(s, e, mx, my, onScreen(s, e.x, 10 * P))) {
    if (mx === 0 && my !== 0) {
      // 줄을 맞추려는데 사람 몸에 막히면 한 걸음 물러나 비켜 간다 (서로 막혀 둘 다 멈추던 것)
      enemyMove(s, e, side * speedX, 0);
    } else if (mx !== 0 && my !== 0) {
      // 규칙 19: 가로 · 세로가 다 막히면 (상자와 사람 몸 사이) 가로로만 다시 — 막히면 옆으로 미끄러져 비켜 간다 (봇 판이 영영 멈추던 것)
      enemyMove(s, e, mx, 0);
    }
  }
  const fx = (h.x - e.x) * e.dir;
  // 근접은 몸이 반쯤 보이면 휘두른다 (사람이 화면 끝에 붙어 서면 요괴가 그 너머에 막혀 영영 못 치던 것)
  const reach = onScreen(s, e.x, -d.bw * P);
  if (e.cd === 0 && reach && fx > 0 && fx <= d.atk.reach * P + HERO_BODY.bw * P && Math.abs(dy) <= COMBAT.tol * P) {
    // 방망이 도깨비: 내려치기와 잡기를 번갈아
    if (d.ai === 'club' && e.pat++ % 2 === 1 && fx <= FOE.grabReach * P + HERO_BODY.bw * P) { e.st = 'gwind'; e.t = 0; return; }
    e.st = 'wind'; e.t = 0;
  }
}

/** 처음 나오는 요괴 팁 (장 데이터 tips 의 'foe:<kind>') */
function foeTip(s: GameState, e: Enemy) {
  tip(s, `foe:${e.kind}`);
}

function wispStep(s: GameState, e: Enemy) {
  const d = edef(e);
  if (e.life > 0) {
    e.life--;
    if (e.life <= 0) { e.st = 'dying'; e.t = 0; e.noReward = 1; return; }
  }
  const h = targetOf(s, e);
  if (!h) return;
  e.x += sign(h.x - e.x) * walk10(d.walk10);
  e.y += sign(h.y - e.y) * walk10(d.walkY10);
  e.dir = h.x >= e.x ? 1 : -1;
  if (e.cd === 0 && Math.abs(h.x - e.x) <= d.atk.reach * P && Math.abs(h.y - e.y) <= COMBAT.tol * P && h.z < 60 * P) {
    if (hurtHero(s, h, d.atk.dmg, e.x)) e.cd = d.atk.cd;
  }
}

/** 방망이 도깨비: 잡기 준비 → 붙잡음 (사람은 연타로 빠져나옴) → 시간이 지나면 던짐 */
function clubGrabStep(s: GameState, e: Enemy) {
  const d = edef(e);
  if (e.st === 'gwind') {
    if (e.t < FOE.grabWind) return;
    const h = s.players[e.target];
    const fx = h ? (h.x - e.x) * e.dir : -1;
    if (h && active(h) && h.inv === 0 && h.z === 0 && fx > 0 && fx <= FOE.grabReach * P + HERO_BODY.bw * P && Math.abs(h.y - e.y) <= COMBAT.tol * P + HERO_BODY.bd * P &&
      h.act !== 'mega' && h.act !== 'tele' && h.act !== 'down' && h.act !== 'getup' && h.act !== 'grabbed' && !(h.act === 'guard')) {
      setAct(h, 'grabbed');
      h.grab = FOE.grabPresses;
      h.grabBy = e.id;
      h.casting = -1;
      e.st = 'grab'; e.t = 0;
      emit(s, { t: 'grab', p: h.idx, e: e.id });
    } else { e.st = 'recover'; e.t = 0; e.cd = d.atk.cd; }
    return;
  }
  // grab
  const h = s.players.find((q) => q.grabBy === e.id);
  if (!h || h.act !== 'grabbed') { e.st = 'recover'; e.t = 0; e.cd = d.atk.cd; return; }
  h.x = e.x + e.dir * (d.bw + HERO_BODY.bw) * P;
  h.y = e.y;
  if (e.t >= FOE.grabHold) {
    // 던짐: 반대쪽으로 넘어뜨림
    h.grabBy = 0; h.grab = 0;
    setAct(h, 'none');
    e.st = 'recover'; e.t = 0; e.cd = d.atk.cd;
    hurtHero(s, h, FOE.grabDmg, e.x, { down: true, unblockable: true });
    h.mvx = e.dir * 5 * P;
    emit(s, { t: 'thrown', p: h.idx });
  }
}

/** 날개 요괴 급강하 → 다시 오름 */
function swoopStep(s: GameState, e: Enemy) {
  const d = edef(e);
  if (e.st === 'swoop') {
    const k = Math.min(FOE.swoopT, e.t);
    e.z = Math.max(16 * P, FOE.hoverZ * P - idiv((FOE.hoverZ - 16) * P * k, FOE.swoopT));
    e.x += e.dir * walk10(d.walk10);
    if (!e.aimX) {
      for (const p of s.players) {
        if (!active(p) || Math.abs(p.x - e.x) > (d.atk.reach + HERO_BODY.bw) * P || Math.abs(p.y - e.y) > COMBAT.tol * P + HERO_BODY.bd * P) continue;
        if (Math.abs(p.z + 70 * P - e.z) > 90 * P) continue;
        if (hurtHero(s, p, d.atk.dmg, e.x)) e.aimX = 1;
      }
    }
    if (e.t >= FOE.swoopT + 8) { e.st = 'rise'; e.t = 0; e.cd = d.atk.cd; }
    return;
  }
  e.z = Math.min(FOE.hoverZ * P, e.z + idiv((FOE.hoverZ - 16) * P, FOE.riseT));
  if (e.t >= FOE.riseT) { e.st = 'chase'; e.t = 0; }
}

/** 요술 요괴 순간 이동: 사라졌다가 사람 둘레 다른 자리에 나타남 (시드 난수) */
function casterTele(s: GameState, e: Enemy) {
  const d = edef(e);
  if (e.t === 10) {
    const h = targetOf(s, e);
    const base = h ? h.x : e.x;
    const side = randInt(s, 2) ? 1 : -1;
    const dist = (240 + randInt(s, 120)) * P;
    e.x = clamp(base + side * dist, s.camX + 60 * P, s.camX + VIEW_W - 60 * P);
    const y0 = yMinAt(s, e.x) + d.bd * P;
    e.y = y0 + randInt(s, Math.max(1, DEPTH - d.bd * P - y0));
    e.dir = h && h.x >= e.x ? 1 : -1;
    emit(s, { t: 'eTele', e: e.id });
  }
  if (e.t >= 22) { e.st = 'chase'; e.t = 0; }
}

/** 돌진 도깨비: 앞으로 들이받음 — 처음 닿은 사람마다 한 번 넘어뜨림, 화면 끝이나 rushT 틱에서 멈추고 긴 빈틈 */
function rushStep(s: GameState, e: Enemy) {
  const d = edef(e);
  e.x += e.dir * FOE.rushSpeed * P;
  for (const p of s.players) {
    const bit = 1 << p.idx;
    if (e.aimX & bit || !active(p)) continue;
    if (Math.abs(p.x - e.x) <= (d.bw + HERO_BODY.bw) * P && Math.abs(p.y - e.y) <= (d.bd + HERO_BODY.bd) * P && p.z < 50 * P) {
      if (hurtHero(s, p, d.atk.dmg, e.x - e.dir * 30 * P, { down: true })) e.aimX |= bit;
    }
  }
  const edge = e.x < s.camX + 30 * P || e.x > s.camX + VIEW_W - 30 * P;
  if (edge) e.x = clamp(e.x, s.camX + 30 * P, s.camX + VIEW_W - 30 * P);
  if (e.t >= FOE.rushT || edge) { e.st = 'recover'; e.t = 0; e.aimX = 0; }
}

/** 푸른 망령: 사라졌다가 노리는 사람 등 뒤에 나타나 곧바로 휘두름 */
function blinkBehind(s: GameState, e: Enemy) {
  const d = edef(e);
  if (e.t === FOE.blinkAt) {
    const h = targetOf(s, e);
    if (h) {
      e.x = clamp(h.x - h.dir * d.blink!.dist * P, s.camX + 40 * P, s.camX + VIEW_W - 40 * P);
      e.y = clamp(h.y, yMinAt(s, e.x) + d.bd * P, DEPTH - d.bd * P);
      e.dir = h.x >= e.x ? 1 : -1;
    }
    emit(s, { t: 'eTele', e: e.id });
  }
  // 나타난 뒤 blinkEnd 까지 서 있다가 휘두르기 시작 — wind 는 처음부터 (뒤에 나타난 것을 보고 피할 틈)
  if (e.t >= FOE.blinkEnd) { e.st = 'wind'; e.t = 0; }
}

// ---------------- 보스 ----------------

const paced = (v: number, pacePct?: number) => (pacePct ? idiv(v * pacePct, 100) : v);

function toGap(e: Enemy, gap: number, pace?: number) {
  e.st = 'bGap';
  e.t = 0;
  e.left = paced(gap, pace);
}

/** 번개 자리 (가운데 = 기술을 시작할 때 노린 사람 자리 aimX/aimY) — 화면이 예고 그림자를 그릴 때도 이것을 쓴다 */
export function boltSpots(s: GameState, e: Enemy): { x: number; y: number }[] {
  const b = bdef(e);
  const n = b?.bolt?.n ?? 0;
  const out: { x: number; y: number }[] = [];
  const y0 = yMinAt(s, e.aimX) + 10 * P;
  for (let i = 0; i < n && i < BOLT_OFF.length; i++) {
    out.push({
      x: clamp(e.aimX + BOLT_OFF[i][0] * P, s.camX + 60 * P, s.camX + VIEW_W - 60 * P),
      y: clamp(e.aimY + BOLT_OFF[i][1] * P, y0, DEPTH - 10 * P),
    });
  }
  return out;
}

/** 보스 탄 한 발 (줄 y 로) */
function bossShot(s: GameState, e: Enemy, kind: 'efire' | 'eice' | 'rock', speed: number, dmg: number, y: number) {
  const n = s.shots.length;
  enemyShot(s, e, kind, speed, dmg, clamp(y, yMinAt(s, e.x) + 6 * P, DEPTH - 6 * P));
  // 보스 탄은 땅에 깔려 날아온다 (점프로 넘을 수 있게)
  if (s.shots.length > n) s.shots[n].z = BOSS_SHOT_Z * P;
}
/** 보스 탄 높이 px (요괴 탄은 40) */
export const BOSS_SHOT_Z = 12;

export function bossStep(s: GameState, e: Enemy, b: BossDef) {
  const d = edef(e);
  if (e.stagCd > 0 && e.st !== 'bStag') e.stagCd--;
  const h = targetOf(s, e);
  const { ph, i: phaseNo } = bossPhase(e, b);
  // summons = 부른 수(0~7비트) · 단계(8~15비트) · 이 단계에서 부른 수(16비트~). 단계가 바뀌면 이 단계 수는 0 부터
  // 비트 24 = 이 단계의 첫 기술 (opener) 을 아직 안 씀 (규칙 19)
  if (phaseNo > ((e.summons >> 8) & 255)) { e.summons = (phaseNo << 8) | (e.summons & 255) | (ph.opener ? OPENER_BIT : 0); emit(s, { t: 'phase', n: phaseNo }); }
  const pace = ph.pacePct;
  const margin = Math.max(d.bw + 30, b.margin) * P;
  const minX = s.camX + margin, maxX = s.camX + VIEW_W - margin;
  const y0 = yMinAt(s, e.x) + d.bd * P, y1 = DEPTH - d.bd * P;
  switch (e.st) {
    case 'dying':
      return;
    case 'bStag':
      if (e.t >= b.staggerLen) { e.st = 'chase'; e.t = 0; e.stagCd = b.staggerCd; }
      return;
    case 'bWarn':
      if (e.t >= paced(b.charge.warn, pace)) { e.st = 'bCharge'; e.t = 0; e.aimX = 0; }
      return;
    case 'bCharge': {
      e.x += e.dir * b.charge.speed * P;
      for (const p of s.players) {
        const bit = 1 << p.idx;
        if (e.aimX & bit || !active(p)) continue;
        if (Math.abs(p.x - e.x) <= (d.bw + HERO_BODY.bw) * P && Math.abs(p.y - e.y) <= (d.bd + HERO_BODY.bd) * P && p.z < 70 * P) {
          if (hurtHero(s, p, b.charge.dmg, e.x - e.dir * 40 * P, { down: true })) e.aimX |= bit;
        }
      }
      if ((e.dir > 0 && e.x >= maxX) || (e.dir < 0 && e.x <= minX)) {
        e.x = clamp(e.x, minX, maxX);
        if (e.left > 0) {
          e.left--; e.dir = e.dir > 0 ? -1 : 1; e.st = 'bWarn'; e.t = 30; emit(s, { t: 'bossWarn', kind: 'charge' });
          if (h) e.y = clamp(e.y + clamp(h.y - e.y, -20 * P, 20 * P), y0, y1);
        } else if (b.charge.dizzy) { e.st = 'bDizzy'; e.t = 0; emit(s, { t: 'dizzy' }); }
        else { e.st = 'bGap'; e.t = 0; e.left = paced(b.charge.gap, pace); }
      }
      return;
    }
    case 'bDizzy':
      if (e.t >= b.charge.dizzy) { e.st = 'chase'; e.t = 0; }
      return;
    case 'bUp':
      e.z = e.t * 14 * P;
      if (e.t >= b.slam.up) { e.st = 'bAir'; e.t = 0; }
      return;
    case 'bAir': {
      e.x = e.aimX; e.y = e.aimY;
      const warn = paced(b.slam.warn, pace);
      e.z = Math.max(0, (warn - e.t) * 5 * P);
      if (e.t >= warn) {
        e.z = 0;
        emit(s, { t: 'bossSlam', x: e.x, y: e.y });
        const r = b.slam.radius * P, ry = idiv(r * 45, 100);
        for (const p of s.players) {
          if (!active(p) || p.z > 40 * P) continue;
          if (Math.abs(p.x - e.x) <= r && Math.abs(p.y - e.y) <= ry) hurtHero(s, p, b.slam.dmg, e.x, { down: true });
        }
        if (e.left > 0 && h) {
          // 이어 내려찍기 (slamTimes): 사람을 따라 다시 뛰어오른다
          e.left--;
          e.st = 'bUp'; e.t = 0;
          e.aimX = clamp(h.x, minX, maxX);
          e.aimY = clamp(h.y, y0, y1);
          emit(s, { t: 'bossWarn', kind: 'slam' });
        } else { e.st = 'bGap'; e.t = 0; e.left = paced(b.slam.gap, pace); }
      }
      return;
    }
    case 'bThrow':
      if (e.t === paced(b.throw.wind, pace)) {
        // 큰 바위를 굴린다: 사람이 있는 줄로 (점프로 넘거나 다른 줄로)
        enemyShot(s, e, 'boulder', b.throw.speed, b.throw.dmg);
      }
      if (e.t >= paced(b.throw.wind, pace) + 10) { e.st = 'bGap'; e.t = 0; e.left = paced(b.throw.gap, pace); }
      return;
    case 'bStomp':
      if (e.t === paced(b.stomp.warn, pace)) {
        // 땅 울리기: 그 순간 점프 중이 아닌 사람은 넘어짐
        emit(s, { t: 'stomp', x: e.x, y: e.y });
        for (const p of s.players) if (active(p) && p.z === 0 && p.vz === 0) hurtHero(s, p, b.stomp.dmg, e.x, { down: true, unblockable: true });
      }
      if (e.t >= paced(b.stomp.warn, pace) + 10) { e.st = 'bGap'; e.t = 0; e.left = paced(b.stomp.gap, pace); }
      return;
    case 'bGap':
      if (e.t >= e.left) { e.st = 'chase'; e.t = 0; e.left = 0; }
      return;
    case 'bVolley': {
      // 탄 여러 발: 한꺼번에 부채꼴 (every 0) 또는 every 틱마다 그때 사람 줄로
      const v = b.volley!;
      const wind = paced(v.wind, pace);
      const k = e.t - wind;
      // 방향 · 줄은 기술을 시작할 때 정한 것 그대로 (예고를 보고 줄을 바꾸면 피할 수 있게)
      if (k >= 0 && k < v.n * Math.max(1, v.every) && (v.every === 0 ? k === 0 : k % v.every === 0)) {
        if (v.every === 0) for (let i = 0; i < v.n; i++) bossShot(s, e, v.kind, v.speed, v.dmg, e.aimY + (i - idiv(v.n - 1, 2)) * v.spread * P);
        else bossShot(s, e, v.kind, v.speed, v.dmg, e.aimY + VOLLEY_STEP[idiv(k, v.every) % VOLLEY_STEP.length] * v.spread * P);
        emit(s, { t: 'rock', e: e.id });
      }
      if (e.t >= wind + (v.every === 0 ? 1 : v.n * v.every) + 10) toGap(e, v.gap, pace);
      return;
    }
    case 'bBlink': {
      // 사라졌다가 (맞지 않음) 노리는 사람 등 뒤에 나타나 앞을 벤다
      const k = b.blink!;
      if (e.t === k.out) {
        e.aimX = 0;
        if (h) {
          e.x = clamp(h.x - h.dir * k.dist * P, minX, maxX);
          e.y = clamp(h.y, y0, y1);
          e.dir = h.x >= e.x ? 1 : -1;
        }
        emit(s, { t: 'eTele', e: e.id });
      }
      const at = k.out + paced(k.wind, pace);
      if (e.t === at) {
        for (const p of s.players) {
          if (!active(p)) continue;
          const fx = (p.x - e.x) * e.dir;
          if (fx >= -20 * P && fx <= (k.reach + d.bw) * P && Math.abs(p.y - e.y) <= (COMBAT.tol + HERO_BODY.bd + d.bd) * P && p.z < 70 * P) hurtHero(s, p, k.dmg, e.x, { down: true });
        }
      }
      if (e.t >= at + 10) toGap(e, k.gap, pace);
      return;
    }
    case 'bBolt': {
      // 번개: 예고한 자리마다 (점프로는 못 피함)
      const k = b.bolt!;
      const warn = paced(k.warn, pace);
      if (e.t === warn) {
        const r = k.radius * P, ry = idiv(r * 60, 100);
        const spots = boltSpots(s, e);
        for (const q of spots) emit(s, { t: 'bolt', x: q.x, y: q.y });
        for (const p of s.players) {
          if (!active(p)) continue;
          if (spots.some((q) => Math.abs(p.x - q.x) <= r && Math.abs(p.y - q.y) <= ry)) hurtHero(s, p, k.dmg, p.x - p.dir * P, { down: true, unblockable: true });
        }
      }
      if (e.t >= warn + 12) toGap(e, k.gap, pace);
      return;
    }
    case 'bBreath': {
      // 줄 불길: 예고 뒤 그 줄 화면 끝까지 (점프로 넘거나 다른 줄로). 부른 졸개도 맞는다
      const k = b.breath!;
      const warn = paced(k.warn, pace);
      if (e.t === warn) {
        const x = e.x + e.dir * d.bw * P;
        s.hazards.push({ id: s.nextId++, kind: 'breath', x, y: e.y, t: 0, life: k.len, dir: e.dir, lane: 0, r: VIEW_W / P + 200, hitP: 0, hitE: [], dmg: k.dmg });
        emit(s, { t: 'bossBreath', x, y: e.y, dir: e.dir });
      }
      if (e.t >= warn + k.len) toGap(e, k.gap, pace);
      return;
    }
    case 'bGust': {
      // 회오리 바람: 사람을 보스 반대쪽으로 민다 (막기는 절반)
      const k = b.gust!;
      const warn = paced(k.warn, pace);
      if (e.t === warn) {
        emit(s, { t: 'gust', dir: e.dir });
        for (const p of s.players) if (active(p) && inGust(e, p)) hurtHero(s, p, k.dmg, e.x);
      }
      if (e.t > warn && e.t <= warn + k.len) {
        for (const p of s.players) {
          if (!active(p) || p.act === 'grabbed' || !inGust(e, p)) continue;
          const away = p.x >= e.x ? 1 : -1;
          const push = (p.act === 'guard' ? idiv(k.push, 2) : k.push) * P;
          tryMove(s, 0, p.idx, p, away * push, 0, HERO_BODY.bw * P, HERO_BODY.bd * P, HERO_BODY.h * P, 0, true);
          clampHero(s, p);
        }
      }
      if (e.t >= warn + k.len) toGap(e, k.gap, pace);
      return;
    }
    case 'bSweep': {
      // 꼬리 · 날개 휩쓸기: 둘레 땅에 있는 사람은 넘어짐 (점프로 피함)
      const k = b.sweep!;
      const warn = paced(k.warn, pace);
      if (e.t === warn) {
        emit(s, { t: 'sweep', x: e.x, y: e.y });
        for (const p of s.players) {
          if (!active(p) || p.z > 24 * P) continue;
          if (Math.abs(p.x - e.x) <= (k.radius + HERO_BODY.bw) * P && Math.abs(p.y - e.y) <= 70 * P) hurtHero(s, p, k.dmg, e.x, { down: true, unblockable: true });
        }
      }
      if (e.t >= warn + 12) toGap(e, k.gap, pace);
      return;
    }
    case 'bRain': {
      // 떨어지는 것: 예고한 자리마다 (점프로는 못 피함)
      const k = b.rain!;
      const warn = paced(k.warn, pace);
      if (e.t === warn) {
        const r = k.radius * P, ry = idiv(r * 55, 100);
        const spots = rainSpots(s, e);
        for (const q of spots) emit(s, { t: 'rain', x: q.x, y: q.y });
        for (const p of s.players) {
          if (!active(p)) continue;
          if (spots.some((q) => Math.abs(p.x - q.x) <= r && Math.abs(p.y - q.y) <= ry)) hurtHero(s, p, k.dmg, p.x - p.dir * P, { unblockable: true });
        }
      }
      if (e.t >= warn + 12) { e.left = 0; toGap(e, k.gap, pace); }
      return;
    }
    case 'bWall': {
      // 탄 벽: 비운 줄 (aimX) 말고 다섯 줄 모두로 한꺼번에
      const k = b.wall!;
      const wind = paced(k.wind, pace);
      if (e.t === wind) {
        for (const y of wallLanes(s, e)) bossShot(s, e, k.kind, k.speed, k.dmg, y);
        emit(s, { t: 'rock', e: e.id });
      }
      if (e.t >= wind + 10) toGap(e, k.gap, pace);
      return;
    }
    case 'bSummon':
      if (e.t === 24 && ph.summon) {
        emit(s, { t: 'summon' });
        for (let i = 0; i < ph.summon.n; i++) {
          if (s.enemies.length >= LIMITS.enemies) break;
          const w = newEnemyBase(s, ph.summon.e, clamp(e.x + (i - 1) * 90 * P, s.camX + 40 * P, s.camX + VIEW_W - 40 * P), clamp(y0 + idiv((y1 - y0) * i, Math.max(1, ph.summon.n - 1)), y0, y1), 1);
          w.st = 'chase'; w.noReward = 1;
          if (ph.summon.e === 'wisp') { w.life = b.summonLife; w.z = 40 * P; }
          s.enemies.push(w);
        }
      }
      if (e.t >= b.summonLen) { e.st = 'chase'; e.t = 0; }
      return;
    default:
      break;
  }
  // 걷기 → 패턴
  if (!h) return;
  e.st = 'chase';
  const dy = h.y - e.y;
  const wantX = h.x + (e.x >= h.x ? 1 : -1) * 200 * P;
  const dx = clamp(wantX, minX, maxX) - e.x;
  e.x += Math.abs(dx) > 4 * P ? sign(dx) * walk10(d.walk10) : 0;
  e.x = clamp(e.x, minX, maxX);
  e.y = clamp(e.y + (Math.abs(dy) > 4 * P ? sign(dy) * walk10(d.walkY10) : 0), y0, y1);
  e.dir = h.x >= e.x ? 1 : -1;
  if (e.t < paced(b.idle, pace)) return;
  e.t = 0;
  e.pat++;
  const summoned = e.summons & 255;
  const live = s.enemies.some((q) => q !== e && q.noReward && q.st !== 'dying');
  const phaseSummons = (e.summons >> 16) & 255;
  const opener = e.summons & OPENER_BIT ? ph.opener : undefined;
  e.summons &= ~OPENER_BIT;
  if (!opener && ph.summon && phaseSummons < ph.summon.times && !live && e.pat % 3 === 0) {
    e.summons = (e.summons & 0xffff) | ((phaseSummons + 1) << 16);
    e.summons = (e.summons & ~255) | (summoned + 1);
    e.st = 'bSummon';
    return;
  }
  const move = opener ?? ph.moves[e.pat % ph.moves.length];
  if (move === 'charge') {
    e.st = 'bWarn';
    e.left = ph.doubleCharge ? 1 : 0;
    emit(s, { t: 'bossWarn', kind: 'charge' });
  } else if (move === 'slam') {
    e.st = 'bUp';
    e.left = Math.max(0, (ph.slamTimes ?? 1) - 1);
    e.aimX = clamp(h.x, minX, maxX);
    e.aimY = clamp(h.y, y0, y1);
    emit(s, { t: 'bossWarn', kind: 'slam' });
  } else if (move === 'throw') {
    e.st = 'bThrow';
    // 사람이 있는 줄에서 굴린다
    e.y = clamp(h.y, y0, y1);
    emit(s, { t: 'bossWarn', kind: 'throw' });
  } else if (move === 'stomp') {
    e.st = 'bStomp';
    emit(s, { t: 'bossWarn', kind: 'stomp' });
  } else {
    // 3장부터의 기술: 기술 숫자가 없는 보스면 걷기 다음으로 (표 실수 방지)
    if (!b[move]) { e.t = paced(b.idle, pace) - 10; return; }
    e.st = MOVE_ST[move];
    e.aimX = move === 'blink' ? 1 : clamp(h.x, minX - 200 * P, maxX + 200 * P);
    e.aimY = clamp(h.y, y0, y1);
    if (move === 'rain') { e.aimX = clamp(h.x, s.camX + 60 * P, s.camX + VIEW_W - 60 * P); e.left = 1 + randInt(s, 0x7fff); }
    if (move === 'wall') { e.aimX = randInt(s, 5); e.dir = h.x >= e.x ? 1 : -1; }
    if (move === 'breath') e.y = clamp(h.y, y0, y1);
    if (move === 'volley') e.dir = h.x >= e.x ? 1 : -1;
    emit(s, { t: 'bossWarn', kind: move });
  }
}

/** 회오리 바람이 닿는 곳: 보스 앞 400px, 보스 줄 위아래 GUST_DY px (줄을 바꾸면 피함) */
export const GUST_DY = 46;
const inGust = (e: Enemy, p: Hero) => (p.x - e.x) * e.dir > 0 && Math.abs(p.x - e.x) <= 400 * P && Math.abs(p.y - e.y) <= GUST_DY * P;

/** 차례로 쏘는 탄의 줄 (가운데 → 앞 → 뒤 …, spread 배) */
const VOLLEY_STEP = [0, 1, -1, 2, -2];

const MOVE_ST = { volley: 'bVolley', blink: 'bBlink', bolt: 'bBolt', breath: 'bBreath', gust: 'bGust', sweep: 'bSweep', rain: 'bRain', wall: 'bWall' } as const;
/** Enemy.summons 의 '단계 첫 기술을 아직 안 씀' 비트 (0~23 비트는 부른 수 · 단계 · 이 단계 부른 수) */
const OPENER_BIT = 1 << 24;

/**
 * 떨어지는 자리 (규칙 19, 화면 예고도 이것): 첫 자리 = 기술을 시작할 때 노린 사람 자리 (aimX/aimY),
 * 나머지는 시드 (left) 로 화면 폭을 고르게 나눈 칸 안에서 — Math.imul 만 쓰는 정수 계산이라 어디서나 같다.
 */
export function rainSpots(s: GameState, e: Enemy): { x: number; y: number }[] {
  const b = bdef(e);
  const n = b?.rain?.n ?? 0;
  const out: { x: number; y: number }[] = [];
  if (!n) return out;
  const y0 = yMinAt(s, e.aimX) + 10 * P, y1 = DEPTH - 10 * P;
  out.push({ x: e.aimX, y: clamp(e.aimY, y0, y1) });
  let r = e.left | 0;
  const cell = idiv(VIEW_W - 120 * P, Math.max(1, n - 1));
  for (let i = 1; i < n; i++) {
    r = (Math.imul(r, 1103515245) + 12345) & 0x7fffffff;
    const x = s.camX + 60 * P + cell * (i - 1) + (r % Math.max(1, cell));
    r = (Math.imul(r, 1103515245) + 12345) & 0x7fffffff;
    out.push({ x: clamp(x, s.camX + 60 * P, s.camX + VIEW_W - 60 * P), y: y0 + (r % Math.max(1, y1 - y0)) });
  }
  return out;
}

/** 탄 벽의 줄 (비운 줄 aimX 를 뺀 다섯 줄의 깊이) — 화면 예고도 이것 */
export function wallLanes(s: GameState, e: Enemy): number[] {
  const d = edef(e);
  const y0 = yMinAt(s, e.x) + d.bd * P, y1 = DEPTH - d.bd * P;
  const out: number[] = [];
  for (let i = 0; i < 5; i++) if (i !== e.aimX) out.push(y0 + idiv((y1 - y0) * i, 4));
  return out;
}
/** 탄 벽의 비운 줄 깊이 (화면 · 봇) */
export function wallGap(s: GameState, e: Enemy): number {
  const d = edef(e);
  const y0 = yMinAt(s, e.x) + d.bd * P, y1 = DEPTH - d.bd * P;
  return y0 + idiv((y1 - y0) * clamp(e.aimX, 0, 4), 4);
}

/** 장 데이터의 kind 가 맞는지 (검사용) */
export const knownEnemy = (k: string): k is EnemyKind => k in ENEMIES;
