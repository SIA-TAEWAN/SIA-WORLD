/**
 * 시아피구 AI: 사람이 조종하지 않는 선수마다 매 틱 조작(Pad)을 만든다. 난수는 m.airng 만 쓴다.
 * 실력(AiSkill)에 따라 반응이 늦고, 받기 타이밍을 놓치고, 필살 걸음을 빗나간다 — 가장 어려운 단계도 100% 받지 않는다.
 */
import { nextRand } from './rng.ts';
import { COURT, HOLD_LIMIT, STEP_TICKS, playerDef } from './data.ts';
import { NO_PAD, areaOf, catchWindowOf, dirOf, infieldX, pickTarget, zoneClamp, type Ball, type Flight, type Match, type Pad, type Player } from './sim.ts';

const APEX = Math.round(7.2 / 0.42);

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
    const backX = q.team === 0 ? COURT.w + 40 : -40;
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
    mem.wait = Math.round(sk.hold * (0.5 + r()));
    mem.aimStep = 0;
    const roll = r();
    if (q.counter) mem.plan = 'throw';
    else if (q.slot === 3) mem.plan = roll < sk.pass * 0.7 ? 'pass' : 'throw';
    else if (roll < sk.pass) mem.plan = 'pass';
    else if (roll < sk.pass + sk.dash) mem.plan = r() < 0.3 ? 'jumpdash' : 'dash';
    else mem.plan = 'throw';
  }
  // 약한 상대 쪽으로 조준
  const weak = pickTarget(m, q, 0, true);
  const aimDy = weak && Math.abs(weak.y - q.y) > 50 ? Math.sign(weak.y - q.y) : 0;
  const late = b.holdT > HOLD_LIMIT - 50;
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
        const goal = q.team === 0 ? x1 - 90 : x0 + 90;
        if (Math.abs(q.x - goal) > 30 && mem.wait % 40 < 25) pad.dx = Math.sign(goal - q.x);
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
    const need = (def.step + 1) * STEP_TICKS * 6.5;
    const backX = q.team === 0 ? Math.max(x0 + 10, x1 - need) : Math.min(x1 - 10, x0 + need);
    if ((q.x - backX) * fwd > 12) {
      pad.dx = -fwd;
      pad.dy = Math.abs(q.y - 180) > 90 ? Math.sign(180 - q.y) : 0;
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

/** 공이 이 선수에게 닿기까지 남은 틱 (대강) */
function eta(b: Ball, f: Flight, q: Player): number {
  if (!f.free && f.kind !== 'homing') return Math.max(0, f.T - f.t);
  const v = Math.max(1, Math.sqrt(b.vx * b.vx + b.vy * b.vy));
  return Math.sqrt((b.x - q.x) ** 2 + (b.y - q.y) ** 2) / v;
}

function defend(m: Match, q: Player, f: Flight, pad: Pad): Pad {
  const sk = m.skill[q.team];
  const mem = m.ai[q.i];
  const b = m.ball;
  const r = () => nextRand(m.airng);
  if (mem.seen !== f.id) {
    mem.seen = f.id;
    const sp = f.shot === 'special';
    const catchP = sk.catchSkill * (0.55 + q.s.cat * 0.12) * (sp ? 0.5 : f.shot === 'dash' ? 0.85 : 1) * (f.kind === 'pulse' ? 0.7 : 1);
    const low = f.kind === 'skip' || f.kind === 'crawl';
    const roll = r();
    if (f.target !== q.i) mem.act = r() < sk.dodge ? 'side' : 'none';
    else if (roll < catchP) mem.act = 'catch';
    else if (roll < catchP + sk.dodge * 0.7) mem.act = low ? 'jump' : f.kind === 'drop' || f.kind === 'orbit' || r() < 0.55 ? 'side' : 'jump';
    else mem.act = r() < 0.6 ? 'none' : 'catch';
    // 'catch' 인데 실력 밖이면 타이밍을 놓친다 (너무 이르게)
    mem.at = f.t + sk.react + Math.floor(r() * 4);
    mem.side = Math.abs(b.y - q.y) > 8 ? Math.sign(q.y - b.y) : r() < 0.5 ? -1 : 1;
    if (q.y < 50) mem.side = 1;
    if (q.y > 310) mem.side = -1;
    mem.aimStep = mem.act === 'catch' && roll >= catchP ? 1 : 0; // 1 = 놓칠 받기
  }
  if (f.t < mem.at) return pad;
  const e = eta(b, f, q);
  const w = catchWindowOf(q, f);
  switch (mem.act) {
    case 'catch':
      if (q.catchT === 0 && q.catchCd === 0) {
        const pressAt = mem.aimStep === 1 ? w + 6 : Math.max(1, Math.floor(w / 2));
        if (e <= pressAt) pad.catch = true;
      }
      break;
    case 'jump':
      if (e <= 9 && e >= 4) pad.jump = true;
      break;
    case 'side':
      pad.dy = mem.side;
      if (f.kind === 'drop') pad.dx = -dirOf(q.team);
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
      const avgY = opp.length ? opp.reduce((s, o) => s + o.y, 0) / opp.length : 180;
      const xMid = q.team === 0 ? 900 : 300;
      const roll = r();
      if (roll < 0.4) { mem.gx = xMid + (r() - 0.5) * 360; mem.gy = avgY < 180 ? COURT.h + 30 : -30; }
      else if (roll < 0.75) { mem.gx = q.team === 0 ? COURT.w + 40 : -40; mem.gy = 60 + r() * 240; }
      else { mem.gx = xMid + (r() - 0.5) * 360; mem.gy = avgY >= 180 ? COURT.h + 30 : -30; }
    } else {
      const [x0, x1] = infieldX(q.team);
      const back = q.team === 0 ? x0 : x1;
      const fwd = dirOf(q.team);
      const lane = [70, 180, 290][q.slot];
      let gx = back + fwd * (120 + r() * 220);
      let gy = lane + (r() - 0.5) * 90;
      if (oppHolds && holderP) {
        if (holderP.slot === 3) {
          // 상대 외야가 뒤에서 노린다 → 가운데 쪽으로
          gx = back + fwd * (300 + r() * 160);
        } else {
          gx = back + fwd * (60 + r() * 170);
        }
        if (Math.abs(gy - holderP.y) < 80) gy += gy < holderP.y ? -70 : 70;
      }
      mem.gx = gx;
      mem.gy = Math.max(20, Math.min(340, gy));
    }
  }
  mem.regoal--;
  const [gx, gy] = zoneClamp(q, mem.gx, mem.gy);
  steer(pad, q, gx, gy, 10);
  return pad;
}
