/**
 * 전투 안 🤖 자동 (순수 로직 — tests/pilot.test.ts).
 *
 * 전투는 늘 실시간 전투 화면으로 들어가고, 내 진영 입력은 틱마다 Pilot.bits() 가 정한다:
 *   자동 켜짐(처음) = 자동 AI(AutoAi, 스스로 후퇴는 안 함)의 입력 · 꺼짐 = 내가 누른 버튼 입력.
 *   후퇴는 어느 쪽이든 내가 정한다 (RETREAT 비트를 더한다).
 * 기록(LogWriter)에는 이렇게 실제로 쓴 입력이 들어가므로 war-finish 는 자동을 몰라도 그대로 다시 돌린다.
 * 그래서 AutoAi 는 규칙(WAR_RULES)과 상관없이 고칠 수 있다 — 적 AI(BattleAi)는 서버가 다시 돌리므로 건드리지 않는다.
 *
 * 예전 자동(BattleAi 'normal')은 너무 소극적이었다: 보병은 사거리 끝(명중 약 10%)에서 멈춰 서고, 기병은 적 보병이 내 기병 수
 * 이하일 때만 돌진(기병만 남으면 끝까지 서 있음), 포는 ±3도 오차로 적 보병 평균 위치(무리 사이 빈 땅)를 쏘았다.
 * AutoAi:
 *   포 — 적이 가장 많이 모인 곳을 오차 없이 노리고, 장전이 끝날 무렵에 맞춰 각도를 돌린다 (가까운 적도 쏜다).
 *   기병 — 적 보병이 막 일제 사격을 해 장전 중일 때 · 적 포에 다가갈 때 · 내 보병이 없을 때 돌진한다 (서 있지 않는다).
 *   보병 — 힘이 비슷하거나 앞서면 사거리 55% 까지, 밀리면 80% 까지 다가가 쏜다. 적 보병이 없으면 끝까지 밀고 간다.
 */
import {
  ART, AUTO_BIT, VOLLEY, BITS_MASK, BTL, CAV, DOWN, FP, GO, INF, RETREAT, ST, TPS, UP, Rng, aliveCount, densestLane, shellLanding, sin1024, tlaneBits,
  type Battle, type Force, type Soldier,
} from '../rules.ts';

/** 자동이 다시 생각하는 간격 (틱) */
const THINK = 6;
/** 부관(자동)은 사람보다 조금 서툴다: 포 각도 오차 ±도 (씨앗으로 정해짐) · 기병 돌진을 늦추는 틱 (0.5초) */
export const AUTO_AIM_ERR = 4;
export const AUTO_CAV_DELAY = 30;
/** 힘 (보병 1 · 기병 2 · 포 3) */
const power = (f: Force) => f.inf + f.cav * 2 + f.art * 3;

/** 내 진영(team)을 대신 싸우는 자동 AI (무작위 없음) */
export class AutoAi {
  readonly team: 0 | 1;
  private plan: 'inf' | 'cav' | 'art' = 'inf';
  private advance = false;
  private target = BTL.art.angStart;
  private aimX = 0;
  private aimTol = 0;
  private aimGun = -1;
  /** 지난 생각 때 맨 앞 보병 자리 (걷는데 못 나아가면 = 무너진 다리 · 막힘 → 서서 쏜다) */
  private lastFront: number | null = null;
  private blockedAt: number | null = null;
  private nextT = 0;
  /** 포탄 줄 (가장 많이 모인 줄) */
  private lane = BTL.art.lane;
  /** 기병 돌진을 정한 뒤 실제로 돌진할 틱 (null = 아직 안 정함) */
  private cavAt: number | null = null;
  private rng: Rng;
  /** 서툶 없이 (검사 · 밸런스용 '잘하는 사람' 흉내: 조준 오차 · 돌진 늦춤 없음) */
  private sharp: boolean;
  constructor(team: 0 | 1, seed = 0, sharp = false) {
    this.team = team;
    this.rng = new Rng(seed);
    this.sharp = sharp;
  }

  /** 이번 틱 입력 (stepBattle 전에 부른다). RETREAT 는 내지 않는다 */
  next(b: Battle): number {
    return this.core(b) | tlaneBits(this.lane);
  }

  private core(b: Battle): number {
    if (b.t >= this.nextT) {
      this.decide(b);
      this.nextT = b.t + THINK;
    }
    if (this.plan === 'cav') {
      this.plan = 'inf';
      return CAV | GO;
    }
    if (this.plan === 'art') {
      const a = b.angle[this.team];
      // aim() 이 각도를 푼 그 포 기준 (포가 여럿이면 자리마다 떨어지는 곳이 다르다)
      const gun = b.soldiers.find((s) => s.id === this.aimGun && s.alive && s.cd === 0)
        ?? b.soldiers.find((s) => s.alive && s.team === this.team && s.type === ART && s.cd === 0);
      // 장전된 포가 있고 지금 각도로도 노린 곳 가까이 떨어지면 바로 쏜다 (움직이는 적을 따라 각도만 돌리다 못 쏘는 일이 없게)
      if (gun && Math.abs(shellLanding(b.cfg.terrain, this.team, gun.x, a) - this.aimX) <= this.aimTol) return ART | GO;
      if (a < this.target) return ART | UP;
      if (a > this.target) return ART | DOWN;
      if (gun) return ART | GO;
    }
    return INF | (this.advance ? GO : 0);
  }

  private decide(b: Battle): void {
    const me = this.team;
    const en = (1 - me) as 0 | 1;
    const my = aliveCount(b, me);
    const their = aliveCount(b, en);
    const mine = b.soldiers.filter((s) => s.alive && s.team === me);
    const foes = b.soldiers.filter((s) => s.alive && s.team === en);
    if (!foes.length) return;
    this.plan = 'inf';
    this.decideInf(b, mine, foes, my, their);

    // 적 기병이 돌진해 오면 보병을 세워 쏜다 (걷는 보병은 쏘지 못한다, 돌진하는 기병은 잘 맞는다)
    const foeCharging = foes.some((f) => f.type === CAV && f.st === ST.charge);
    if (foeCharging && my.inf > 0) this.advance = false;

    // 기병 돌진 (정하고 AUTO_CAV_DELAY 틱 뒤에)
    if (my.cav > 0 && mine.every((s) => s.type !== CAV || s.st === ST.hold) && this.cavGo(b, mine, foes, my, their, foeCharging)) {
      if (this.cavAt === null) this.cavAt = b.t + (this.sharp ? 0 : AUTO_CAV_DELAY);
      if (b.t >= this.cavAt) {
        this.cavAt = null;
        this.plan = 'cav';
        return;
      }
    } else this.cavAt = null;
    // 포: 장전이 거의 끝났으면 가장 많이 모인 적을 노린다
    if (my.art > 0 && !(foeCharging && my.inf > 0)) this.aim(b, mine, foes);
  }

  private decideInf(b: Battle, mine: Soldier[], foes: Soldier[], my: Force, their: Force): void {
    const dir = this.team === 0 ? 1 : -1;
    const infs = mine.filter((s) => s.type === INF);
    if (!infs.length) {
      this.advance = false;
      return;
    }
    // 보병 하나하나에서 가장 가까운 적 (적이 옆이나 뒤에 있으면 걸어가지 않고 서서 쏜다 — 걷는 보병은 쏘지 못한다)
    let nearest = Infinity;
    let ahead = false;
    for (const s of infs) {
      for (const f of foes) {
        const d = Math.abs(f.x - s.x);
        if (d < nearest) {
          nearest = d;
          ahead = (f.x - s.x) * dir > 0;
        }
      }
    }
    nearest = Math.trunc(nearest / FP);
    const front = infs.reduce((m, s) => (s.x * dir > m * dir ? s.x : m), infs[0].x);
    // 무너진 다리(강) 앞: 걷는데 못 나아가면 그 자리를 기억한다 (다른 곳은 적 앞줄에 막혀도 적이 물러나면 다시 걸어야 하니 기억하지 않는다)
    const gap = b.cfg.terrain === 'river' && b.bridge === 0;
    if (gap && this.advance && this.lastFront !== null && Math.abs(front - this.lastFront) < FP) this.blockedAt = front;
    this.lastFront = front;
    // 막혔던 자리에 그대로 서 있는 동안은 다시 걷지 않는다 (걷다 서다를 되풀이하지 않게)
    const stuck = gap && this.blockedAt !== null && Math.abs(front - this.blockedAt) < FP * 4;
    if (!stuck) this.blockedAt = null;
    // 적이 옆 · 뒤에 있거나, 걷는데 나아가지 못하면(무너진 다리 앞 · 앞이 막힘) 서서 쏜다
    if (!ahead || stuck) {
      this.advance = false;
      return;
    }
    const range = BTL.inf.range;
    let stop: number;
    if (their.inf === 0) stop = Math.trunc(range * 0.3); // 적 보병이 없다 = 포 · 기병만 남음 → 바짝 붙어 쏜다
    else if (power(my) * 10 >= power(their) * 9 || b.t > 60 * TPS) stop = Math.trunc(range * 0.55);
    else stop = Math.trunc(range * 0.8);
    // 멈췄다 걸었다 떨지 않게 조금 여유를 둔다
    this.advance = nearest > stop + (this.advance ? 0 : 16);
  }

  private cavGo(b: Battle, mine: Soldier[], foes: Soldier[], my: Force, their: Force, foeCharging: boolean): boolean {
    if (their.inf === 0) return true; // 포 · 기병만 남은 적은 바로 친다
    if (my.inf === 0 && !foeCharging) return true; // 내 보병이 없으면 서 있지 않고 친다
    const dir = this.team === 0 ? 1 : -1;
    const art = mine.find((s) => s.type === ART);
    // 내 포 앞으로 다가온 적 (돌진은 앞으로만 간다 — 옆 · 뒤 적이나 돌아가는 기병은 칠 수 없다)
    if (art && foes.some((f) => f.st !== ST.ret && (f.x - art.x) * dir > 0 && (f.x - art.x) * dir < 180 * FP)) return true;
    if (foeCharging) return false; // 마주 돌진하면 보병에게 맡긴다
    // 적 보병 절반 넘게가 방금 쏘고 장전 중 → 다가가는 동안 덜 맞는다
    const foeInf = foes.filter((f) => f.type === INF);
    const reloading = foeInf.filter((f) => f.cd > 50).length * 2 > foeInf.length;
    if (!reloading) return false;
    return their.inf <= my.cav * 2 || their.art > 0 || b.t > 30 * TPS;
  }

  /** cx 근처(tol 안)에 떨어지는 각도(낮게 · 높게 두 갈래) 가운데 지금 각도에서 가장 덜 돌리는 것, 없으면 -1.
   *  갈래를 오가며 돌리기만 하다 못 쏘는 일이 없게 */
  private solve(b: Battle, gx: number, cx: number, tol: number): number {
    const cur = b.angle[this.team];
    let bestA = -1;
    for (let ang = BTL.art.angMin; ang <= BTL.art.angMax; ang++) {
      if (Math.abs(shellLanding(b.cfg.terrain, this.team, gx, ang) - cx) > tol) continue;
      if (bestA < 0 || Math.abs(ang - cur) < Math.abs(bestA - cur)) bestA = ang;
    }
    return bestA;
  }

  private aim(b: Battle, mine: Soldier[], foes: Soldier[]): void {
    const guns = mine.filter((s) => s.type === ART);
    // 장전이 가장 먼저 끝나는 포로 노린다
    const gun = guns.reduce((m, g) => (g.cd < m.cd ? g : m), guns[0]);
    const gx = gun.x;
    const cd = gun.cd;
    // 닿는 곳 가운데 적이 가장 많이 맞을 곳 (터지는 반지름 안 적 수 × 쓰러뜨릴 확률, 돌진 중인 기병은 빼고)
    let best: { x: number; score: number; r: number; a: number } | null = null;
    const tried = new Set<number>();
    for (const f of foes) {
      const dist = Math.abs(f.x - gx) / FP;
      let r = BTL.art.r0 + Math.trunc(dist / BTL.art.rDiv);
      if (b.cfg.terrain === 'forest') r = Math.trunc((r * BTL.forest.blastPct) / 100);
      // 터짐 가운데를 둘레 적들의 가운데로
      const near = foes.filter((o) => Math.abs(o.x - f.x) <= r * FP);
      const cx = Math.trunc(near.reduce((n, o) => n + o.x, 0) / near.length);
      const score = near.reduce((n, o) => n + (o.type === CAV && o.st !== ST.hold ? 0 : BTL.art.kill[o.type]), 0);
      if (score === 0 || (best && score <= best.score) || tried.has(cx)) continue;
      tried.add(cx);
      const tol = Math.trunc((r * FP) / 3);
      let tx = cx;
      let bestA = this.solve(b, gx, tx, tol);
      if (bestA < 0) continue; // 닿지 않는 곳
      // 걸어오는 무리는 포탄이 나는 동안 다가온다 → 그만큼 앞을 노린다
      const walking = near.filter((o) => o.type === INF && o.st === ST.walk).length * 2 > near.length;
      if (walking) {
        const flight = Math.trunc((2 * Math.trunc((BTL.art.v * sin1024(bestA)) / 1024)) / BTL.art.g);
        tx = cx - (this.team === 0 ? 1 : -1) * BTL.inf.speed * flight;
        const led = this.solve(b, gx, tx, tol);
        if (led >= 0) bestA = led;
        else tx = cx;
      }
      best = { x: tx, score, r, a: bestA };
    }
    if (!best) return;
    // 부관의 조준 오차 (씨앗으로 정해짐): 각도를 틀고 그 각도가 떨어지는 곳을 노린다
    const err = this.sharp ? 0 : this.rng.int(-AUTO_AIM_ERR, AUTO_AIM_ERR);
    const bestA = Math.max(BTL.art.angMin, Math.min(BTL.art.angMax, best.a + err));
    if (bestA !== best.a) best.x = shellLanding(b.cfg.terrain, this.team, gx, bestA);
    this.lane = densestLane(b, foes.filter((o) => Math.abs(o.x - best!.x) <= best!.r * FP));
    const turn = Math.abs(bestA - b.angle[this.team]) * BTL.art.angTicks;
    if (cd > turn + THINK) return; // 아직 장전 중 — 그동안 보병을 움직인다
    this.target = bestA;
    this.aimX = best.x;
    this.aimTol = Math.trunc((best.r * FP) / 2);
    this.aimGun = gun.id;
    this.plan = 'art';
  }
}

/** 내 진영(team)을 대신 싸우는 자동 AI (조준 오차는 seed 로 정해진다) */
export function playerAi(team: 0 | 1, seed: number): AutoAi {
  return new AutoAi(team, seed);
}

export class Pilot {
  /** 자동 켜짐 (화면은 꺼짐으로 시작한다) */
  auto = true;
  readonly ai: AutoAi;
  constructor(team: 0 | 1, seed: number, auto = true) {
    this.ai = playerAi(team, seed);
    this.auto = auto;
  }
  /** 이번 틱 내 입력: 자동이면 AI(+ AUTO_BIT = 부관 벌칙), 아니면 manual. retreat = 후퇴를 눌렀다 */
  bits(b: Battle, manual: number, retreat = false): number {
    const v = this.auto ? (this.ai.next(b) & ~RETREAT) | AUTO_BIT : manual & ~AUTO_BIT;
    return retreat ? v | RETREAT : v;
  }
}

/**
 * 1:1 방장 기기의 상대(손님) 자리: 손님이 'in' 으로 보낸 입력 · 자동 여부를 받아 틱마다 상대 입력을 정한다.
 * 손님이 자동이거나 자리에 없으면(나감 · 숨김) 그 자리 자동 AI (후퇴만은 손님이 누른 그대로).
 * 손님이 사라지면 받은 입력을 버리고 자동으로 돌린다 — 손으로 조종하다 새로고침한 손님이 돌아왔을 때
 * 예전 버튼 입력(멈춘 채 눌린 전진 등)을 몇 초씩 쓰지 않게, 돌아온 뒤 새 'in' 이 올 때까지 자동.
 */
export class RemoteSeat {
  /** 손님이 보낸 입력 (0~BITS_MASK) */
  input = 0;
  /** 받았지만 아직 안 쓴 '누른 순간' 비트 (줄 옮기기 · 일제 사격) — 빨리 눌렀다 뗀 것도 한 틱은 쓴다 */
  private taps = 0;
  /** 손님 자동 켜짐 (처음 켜짐) */
  auto = true;
  private here = true;
  readonly ai: AutoAi;
  constructor(team: 0 | 1, seed: number) {
    this.ai = playerAi(team, seed);
  }
  /** 손님이 지금 방에 있고 탭을 보고 있는가 (없어지면 받은 입력을 버린다) */
  present(here: boolean): void {
    if (!here) {
      this.input = 0;
      this.taps = 0;
      this.auto = true;
    }
    this.here = here;
  }
  /** 손님의 'in' (자리에 없을 때 늦게 온 것은 버린다) */
  receive(bits: number, auto: boolean): void {
    if (!this.here) return;
    this.input = bits & BITS_MASK;
    this.taps |= this.input & (UP | DOWN | VOLLEY);
    this.auto = auto;
  }
  /** 이번 틱 상대 입력 (자동 = AUTO_BIT 와 함께) */
  bits(b: Battle): number {
    if (this.auto || !this.here) {
      this.taps = 0;
      return (this.ai.next(b) & ~RETREAT) | AUTO_BIT | (this.input & RETREAT);
    }
    // 누른 비트는 이번 틱에 한 번 쓴다 (다음 틱은 지금 누르고 있는 것만)
    const v = (this.input | this.taps) & ~AUTO_BIT;
    this.taps = 0;
    return v;
  }
}
