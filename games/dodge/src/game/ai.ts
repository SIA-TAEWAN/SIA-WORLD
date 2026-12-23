/**
 * 시아피구 AI: 사람이 조종하지 않는 선수마다 매 틱 조작(Pad)을 만든다. 난수는 m.airng 만 쓴다.
 * 실력(AiSkill)에 따라 반응이 늦고, 받기 타이밍을 놓치고, 필살 걸음을 빗나간다 — 가장 어려운 단계도 100% 받지 않는다.
 */
import { nextRand } from './rng.ts';
import { COURT, COURT_K, HOLD_LIMIT, STEP_TICKS, TEAM_HOLD_LIMIT, dashSpeed, playerDef } from './data.ts';
import { NO_PAD, areaOf, catchWindowOf, dirOf, flightPos, hitRadius, inHitBox, infieldX, pickTarget, zoneClamp, type Ball, type Flight, type Match, type Pad, type Player } from './sim.ts';

const APEX = Math.round(7.2 / 0.42);
/** 코트 기준 자리 · 거리 (코트 크기가 바뀌어도 AI 가 같은 모양으로 움직이게 모두 COURT 에서 셈한다) */
const K = COURT_K;
const MIDY = COURT.h / 2;
/** 내야 세 자리의 줄 (위 · 가운데 · 아래) */
const LANES = [COURT.h * 0.19, COURT.h * 0.5, COURT.h * 0.81];
/** 외야가 뒤쪽으로 돌아갈 때 서는 x (코트 끝에서 40) */
const OUT_BACK = 40;
/** 받기를 고르는 비율 배수 (한 방 탈락 규칙에서 경기가 너무 빨리 끝나지 않게, `npm run balance` 로 맞춤) */
const CATCH_BOOST = 1.8;
/** 패스를 고르는 비율 배수 (같은 까닭) */
const PASS_BOOST = 1.5;
/** 반격슛(저스트 캐치 뒤)을 받기로 고르는 비율 배수 — 반격이 실제로 통하게 (`npm run balance`: 어려움 경기 길이가 예전과 비슷하게) */
const JUST_AI_CATCH = 0.55;
/** 받기를 고르는 비율 상한 */
const CATCH_CAP = 0.85;

export function aiPad(m: Match, q: Player): Pad {
  const pad: Pad = { ...NO_PAD };
  if (q.st === 'out' || q.st === 'down' || q.st === 'skid' || q.st === 'throw') return pad;
  const b = m.ball;
  if (b.mode === 'held' && b.owner === q.i) return holder(m, q, pad);
  const f = b.fly;
  if (b.mode === 'fly' && f && b.live && f.team !== q.team && q.slot < 3) {
    if (f.target === q.i || near(b, q, 70)) return defend(m, q, f, pad);
  }
  if (b.mode === 'loose' && fetcher(m, q)) {
    const [gx, gy] = zoneClamp(q, b.x, b.y);
    steer(pad, q, gx, gy, 2);
    return pad;
  }
  return position(m, q, pad);
}

const near = (b: Ball, q: Player, r: number) => Math.abs(b.x - q.x) < r && Math.abs(b.y - q.y) < r * 0.75;

function steer(pad: Pad, q: Player, gx: number, gy: number, slack: number) {
  // 외야: 위 옆줄 ↔ 아래 옆줄은 코트를 가로지를 수 없으니 뒤쪽으로 돌아간다
  if (q.slot === 3 && ((q.y < 0 && gy > COURT.h) || (q.y > COURT.h && gy < 0))) {
    const backX = q.team === 0 ? COURT.w + OUT_BACK : -OUT_BACK;
    const behind = q.team === 0 ? q.x >= COURT.w + 22 : q.x <= -22;
    gx = backX;
    if (!behind) gy = q.y;
  }
  const dx = gx - q.x;
  const dy = gy - q.y;
  pad.dx = Math.abs(dx) > slack ? Math.sign(dx) : 0;
  pad.dy = Math.abs(dy) > slack ? Math.sign(dy) : 0;
}

/** 떨어진 공이 내 구역에 있고 우리 팀에서 내가 가장 가깝다 */
function fetcher(m: Match, q: Player): boolean {
  const b = m.ball;
  const a = areaOf(b.x, b.y);
  if (a.team !== q.team || a.out !== (q.slot === 3)) return false;
  let best: Player | null = null;
  let bd = Infinity;
  for (const o of m.p) {
    if (o.team !== q.team || o.st === 'out' || o.st === 'down' || (o.slot === 3) !== a.out) continue;
    if (m.human[o.team] && m.ctrl[o.team] === o.i && o.i !== q.i) return false; // 사람이 주우러 간다
    const d = (o.x - b.x) ** 2 + (o.y - b.y) ** 2;
    if (d < bd) { bd = d; best = o; }
  }
  return best === q;
}

// ------------------------------------------------------------------ 공을 가졌을 때

function holder(m: Match, q: Player, pad: Pad): Pad {
  const sk = m.skill[q.team];
  const mem = m.ai[q.i];
  const b = m.ball;
  const r = () => nextRand(m.airng);
  const fwd = dirOf(q.team);
  if (mem.poss !== b.poss) {
    mem.poss = b.poss;
    mem.wait = Math.round(sk.hold * (m.overtime ? 0.5 + r() : 1 + r() * 1.2)); // 한 방 탈락이라 서두르지 않는다 (예전 0.5~1.5배)
    mem.aimStep = 0;
    const roll = r();
    // 한 방 탈락이라 패스로 빈틈을 더 노린다 (PASS_BOOST). 팀 소유 시간(15초)이 반을 넘으면 패스는 그만
    const pass = b.teamT > TEAM_HOLD_LIMIT / 2 ? 0 : Math.min(0.6, sk.pass * PASS_BOOST);
    if (q.counter || q.just > 0) { mem.plan = 'throw'; if (q.just > 0) mem.wait = Math.min(mem.wait, 15); } // 반격슛은 식기 전에
    else if (q.slot === 3) mem.plan = roll < pass * 0.7 ? 'pass' : 'throw';
    else if (roll < pass) mem.plan = 'pass';
    else if (roll < pass + sk.dash) mem.plan = r() < 0.3 ? 'jumpdash' : 'dash';
    else mem.plan = 'throw';
  }
  // 빈틈이 가장 큰 상대(가깝고 받기 어려운 상태) 쪽으로 조준
  const weak = pickTarget(m, q, 0, true);
  const aimDy = weak && Math.abs(weak.y - q.y) > 50 * K ? Math.sign(weak.y - q.y) : 0;
  const late = b.holdT > HOLD_LIMIT - 50 || b.teamT > TEAM_HOLD_LIMIT - 50;
  if (late || q.brake > 0) {
    pad.throw = true;
    pad.dy = aimDy;
    return pad;
  }
  if (mem.plan === 'pass' || mem.plan === 'throw') {
    if (mem.wait > 0) {
      mem.wait--;
      // 던지기 전에 조금 앞으로
      if (q.slot < 3) {
        const [x0, x1] = infieldX(q.team);
        const goal = q.team === 0 ? x1 - 90 * K : x0 + 90 * K;
        if (Math.abs(q.x - goal) > 30 * K && mem.wait % 40 < 25) pad.dx = Math.sign(goal - q.x);
      } else {
        pad.dy = aimDy;
      }
      return pad;
    }
    if (mem.plan === 'pass') pad.pass = true;
    else { pad.throw = true; pad.dy = aimDy; }
    return pad;
  }
  // 달려서 던지기: 뒤로 물러난 뒤 앞으로 달린다
  const def = playerDef(q.id);
  if (q.dashT < 0 && q.jumpT < 0) {
    const [x0, x1] = infieldX(q.team);
    // 필살 걸음까지 달릴 거리 (+ 한 걸음 여유)
    const need = (def.step + 1) * STEP_TICKS * dashSpeed(q.s);
    const backX = q.team === 0 ? Math.max(x0 + 10, x1 - need) : Math.min(x1 - 10, x0 + need);
    if ((q.x - backX) * fwd > 12) {
      pad.dx = -fwd;
      pad.dy = Math.abs(q.y - MIDY) > COURT.h / 4 ? Math.sign(MIDY - q.y) : 0;
      return pad;
    }
    if (mem.wait > 0) { mem.wait = Math.max(0, mem.wait - 3); return pad; }
    pad.run = true;
    pad.dx = fwd;
    const good = r() < sk.special;
    const at = def.step * STEP_TICKS;
    mem.aimStep = good ? at + Math.round((r() - 0.5) * 6) : (2 + Math.floor(r() * 3)) * STEP_TICKS + (r() < 0.5 ? 0 : at + 14);
    return pad;
  }
  pad.dx = fwd;
  pad.dy = aimDy;
  if (mem.plan === 'jumpdash') {
    if (q.jumpT < 0 && q.dashT >= 3 * STEP_TICKS) { pad.jump = true; mem.aimStep = r() < sk.special ? APEX + Math.round((r() - 0.5) * 6) : APEX + 9 + Math.floor(r() * 4); }
    if (q.jumpT >= 0 && q.jumpT >= mem.aimStep) pad.throw = true;
    return pad;
  }
  if (q.dashT >= mem.aimStep) pad.throw = true;
  return pad;
}

// ------------------------------------------------------------------ 공이 날아올 때

/** 앞으로 길을 따라 미리 볼 틱 수 (받기 여유보다 넉넉히) */
const LOOK = 40;
/** 몸에 닿는 틱에 더하는 틱 (받기를 누르는 때를 조금 늦춘다 — 실력 맞춤, `npm run balance`) */
const PRESS_LAG = 2;

/** 공이 이 선수에게 닿기까지 남은 틱 (대강) */
function eta(b: Ball, f: Flight, q: Player): number {
  if (!f.free && f.kind !== 'homing') {
    const [nx, ny, nz] = flightPos(f, Math.min(1, (f.t + 1) / f.T));
    const v = Math.max(1, Math.sqrt((nx - b.x) ** 2 + (ny - b.y) ** 2 + (nz - b.z) ** 2));
    // 앞으로 길을 따라가 보고 몸(맞는 범위)에 처음 닿는 틱 + PRESS_LAG — 휘거나 도는 공(똬리) · 커지는 공(쇠뿔) · 큰 공(대포)도
    // 닿는 때에 맞춰 누른다 (예전엔 공 한가운데까지 거리로 재서 이런 공은 거의 못 받았다)
    for (let k = 1; k <= LOOK && f.t + k <= f.T; k++) {
      const [x, y, z] = flightPos(f, (f.t + k) / f.T);
      if (inHitBox(q, x, y, z, hitRadius(f, f.t + k))) return k + PRESS_LAG;
    }
    // 앞에서 못 찾으면 (멀거나 비켜 감): 길이 끝나는 때와, 지금 빠르기로 몸(가슴 높이)에 닿는 때 중 이른 쪽
    const d = Math.sqrt((b.x - q.x) ** 2 + (b.y - q.y) ** 2 + (b.z - q.z - 30) ** 2);
    return Math.max(0, Math.min(f.T - f.t, d / v));
  }
  const v = Math.max(1, Math.sqrt(b.vx * b.vx + b.vy * b.vy));
  return Math.max(0, Math.sqrt((b.x - q.x) ** 2 + (b.y - q.y) ** 2) - (hitRadius(f, f.t) - 22)) / v;
}

function defend(m: Match, q: Player, f: Flight, pad: Pad): Pad {
  const sk = m.skill[q.team];
  const mem = m.ai[q.i];
  const b = m.ball;
  const r = () => nextRand(m.airng);
  if (mem.seen !== f.id) {
    mem.seen = f.id;
    const sp = f.shot === 'special';
    // 한 번 맞으면 탈락이라 받기를 더 자주 노린다 (CATCH_BOOST) — 그래도 85% 를 넘지 않는다
    // 연장(서든 데스)에서는 받기를 덜 노린다 — 무승부로 끝나지 않게
    // 필살은 받기를 덜 고른다 (0.3 + 버티기): 받기 타이밍을 제대로 재게 된 뒤 어려움 경기가 너무 길어져서 (`npm run balance`)
    const catchP = Math.min(CATCH_CAP, (m.overtime ? 0.9 : CATCH_BOOST) * sk.catchSkill * (0.55 + q.s.cat * 0.12) * (sp ? 0.3 + q.s.tuf * 0.05 : f.just ? JUST_AI_CATCH : f.shot === 'dash' ? 0.85 : 1) * (f.kind === 'pulse' ? 0.8 : 1));
    const low = f.kind === 'skip' || f.kind === 'crawl';
    const roll = r();
    if (f.target !== q.i) mem.act = r() < sk.dodge ? 'side' : 'none';
    else if (roll < catchP) mem.act = 'catch';
    // 피하기: 낮게 오는 공은 점프, 나머지는 옆으로 (가슴 높이 공은 점프로 못 넘는다)
    else if (roll < catchP + sk.dodge * 0.7) mem.act = low ? 'jump' : 'side';
    else mem.act = r() < 0.4 ? 'none' : 'catch';
    // 'catch' 인데 실력 밖이면 타이밍을 놓친다 (너무 이르게)
    mem.at = f.t + sk.react + Math.floor(r() * 4);
    mem.side = Math.abs(b.y - q.y) > 8 ? Math.sign(q.y - b.y) : r() < 0.5 ? -1 : 1;
    if (q.y < COURT.h * 0.14) mem.side = 1;
    if (q.y > COURT.h * 0.86) mem.side = -1;
    mem.aimStep = mem.act === 'catch' && roll >= catchP ? 1 : 0; // 1 = 놓칠 받기
    // 2 = 저스트 캐치를 노린다 (난이도별 비율, 필살은 받기 창이 짧아 따로 노리지 않는다)
    if (mem.act === 'catch' && mem.aimStep === 0 && !sp && (sk.just ?? 0) > 0 && r() < (sk.just ?? 0)) mem.aimStep = 2;
  }
  if (f.t < mem.at) return pad;
  const e = eta(b, f, q);
  const w = catchWindowOf(q, f);
  switch (mem.act) {
    case 'catch':
      if (q.catchT === 0 && q.catchCd === 0) {
        // 저스트: 닿을 때 받기 창의 한가운데가 되게 조금 일찍 (보통 받기는 닿기 직전이라 가운데보다 늦다)
        const pressAt = mem.aimStep === 1 ? w + 6 : mem.aimStep === 2 ? Math.round((w - 1) / 2) + 1 + PRESS_LAG : Math.max(1 + PRESS_LAG, Math.floor(w / 2)); // 받기 여유가 짧아도 닿기 한 틱 전에는 누른다
        if (e <= pressAt) pad.catch = true;
      }
      break;
    case 'jump':
      if (e <= 9 && e >= 4) pad.jump = true;
      break;
    case 'side':
      pad.dy = mem.side;
      if (f.kind === 'drop' || f.kind === 'meteor') pad.dx = -dirOf(q.team);
      break;
    default:
      break;
  }
  return pad;
}

// ------------------------------------------------------------------ 자리 잡기

function position(m: Match, q: Player, pad: Pad): Pad {
  const mem = m.ai[q.i];
  const b = m.ball;
  const r = () => nextRand(m.airng);
  const holderP = b.mode === 'held' ? m.p[b.owner] : null;
  const oppHolds = holderP && holderP.team !== q.team;
  // 상대가 공을 새로 잡으면 한 번만 자리를 다시 고른다. (예전에는 '상대가 공을 가짐 && regoal > 40' 이라
  // 새 regoal(50~109)이 늘 40 을 넘어 매 틱 목표를 새로 뽑았다 → 공을 든 상대 앞에서 이리저리 안절부절)
  const newHold = !!oppHolds && mem.oppPoss !== b.poss;
  if (newHold) mem.oppPoss = b.poss;
  if (mem.regoal <= 0 || newHold) {
    mem.regoal = 50 + Math.floor(r() * 60);
    if (q.slot === 3) {
      const opp = m.p.filter((o) => o.team !== q.team && o.slot < 3 && o.st !== 'out');
      const avgY = opp.length ? opp.reduce((s, o) => s + o.y, 0) / opp.length : MIDY;
      // 상대 코트 한가운데 x
      const xMid = q.team === 0 ? COURT.mid + COURT.w / 4 : COURT.w / 4;
      const spread = COURT.w * 0.3;
      const roll = r();
      if (roll < 0.4) { mem.gx = xMid + (r() - 0.5) * spread; mem.gy = avgY < MIDY ? COURT.h + 30 : -30; }
      else if (roll < 0.75) { mem.gx = q.team === 0 ? COURT.w + OUT_BACK : -OUT_BACK; mem.gy = COURT.h * (0.17 + r() * 0.66); }
      else { mem.gx = xMid + (r() - 0.5) * spread; mem.gy = avgY >= MIDY ? COURT.h + 30 : -30; }
    } else {
      const [x0, x1] = infieldX(q.team);
      const back = q.team === 0 ? x0 : x1;
      const fwd = dirOf(q.team);
      const lane = LANES[q.slot];
      let gx = back + fwd * (120 + r() * 220) * K;
      let gy = lane + (r() - 0.5) * 90 * K;
      if (oppHolds && holderP) {
        if (holderP.slot === 3) {
          // 상대 외야가 뒤에서 노린다 → 가운데 쪽으로
          gx = back + fwd * (300 + r() * 160) * K;
        } else {
          gx = back + fwd * (60 + r() * 170) * K;
        }
        if (Math.abs(gy - holderP.y) < 80 * K) gy += (gy < holderP.y ? -70 : 70) * K;
      }
      mem.gx = gx;
      mem.gy = Math.max(20, Math.min(COURT.h - 20, gy));
    }
  }
  mem.regoal--;
  const [gx, gy] = zoneClamp(q, mem.gx, mem.gy);
  steer(pad, q, gx, gy, 10);
  return pad;
}
