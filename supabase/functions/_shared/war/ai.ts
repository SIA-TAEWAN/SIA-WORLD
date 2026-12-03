/**
 * 시아대전 AI (모두 결정적: 같은 상태 · 같은 씨앗이면 같은 판단).
 *   MapAi     지도 명령 하나씩 (nextOrder) · 습격할지 (raid). 쉬움 = 겁 없이 · 엉성하게, 어려움 = 힘을 재고 · 합치고 · 수도를 지킨다.
 *   BattleAi  전투 입력 (틱마다 next). 난이도에 따라 판단 간격(반응 속도) · 포 조준 오차 · 기병 돌진 때 · 후퇴가 다르다.
 *   actionBot 요새 공격 · 열차 습격 자동 플레이 (검사 · 밸런스 확인용).
 *   defenseBot 요새 지키기 · 열차 지키기 자동 플레이 (검사 · 밸런스 확인용).
 * AI 는 자기 Rng 를 따로 가진다 (전투 · 지도 난수를 건드리지 않는다).
 */
import { MAP, type Difficulty, type Side, FP } from './config.ts';
import { ADJ, CAPITAL, DIST, REGIONS, armiesAt, armiesOf, isFort, mirrorKey, reachable, type Army, type MapState, type Order } from './map.ts';
import { AUTO, forcePower } from './autobattle.ts';
import { ART, CAV, INF } from './config.ts';
import { BTL, GO, RETREAT, ST, aliveCount, shellLanding, type Battle } from './battle.ts';
import { ACT, A_DUCK, A_JUMP, A_LEFT, A_PUNCH, A_RIGHT, DEF, stepAction, type ActionSim, type Obstacle } from './action.ts';
import { Rng } from './rng.ts';

// ---------- 지도 ----------

export const MAP_AI = {
  /** 적 부대를 칠 때 필요한 힘 비율 (%) */
  attackNeed: { easy: 70, normal: 100, hard: 110 } as Record<Difficulty, number>,
  /** 판단 흔들림 (점수에 더하는 0~n) */
  noise: { easy: 30, normal: 8, hard: 2 } as Record<Difficulty, number>,
  raidPct: { easy: 40, normal: 70, hard: 100 } as Record<Difficulty, number>,
};



export class MapAi {
  rng: Rng;
  private key = '';
  private done = new Set<number>();
  side: Side;
  diff: Difficulty;
  constructor(side: Side, diff: Difficulty, seed: number) {
    this.side = side;
    this.diff = diff;
    this.rng = new Rng(seed);
  }

  /** 지금 명령 하나 (s.pending 이 이 진영의 orders 일 때) */
  nextOrder(s: MapState): Order {
    const key = `${s.turn}:${s.side}`;
    if (key !== this.key) {
      this.key = key;
      this.done.clear();
    }
    const mine = armiesOf(s, this.side);
    if (this.diff !== 'easy') {
      // 같은 지역에서 아직 안 움직인 부대는 합친다 (다 들어갈 때만)
      for (const a of mine) {
        const b = mine.find((x) => x !== a && x.region === a.region && x.id > a.id && !x.moved && !a.moved
          && a.inf + x.inf <= MAP.cap.inf && a.cav + x.cav <= MAP.cap.cav && a.art + x.art <= MAP.cap.art);
        if (b) return { t: 'merge', a: a.id, b: b.id };
      }
    }
    for (const a of mine) {
      if (a.moved || this.done.has(a.id)) continue;
      const to = this.bestMove(s, a);
      if (to !== null) return { t: 'move', army: a.id, to };
      this.done.add(a.id);
    }
    return { t: 'end' };
  }

  raid(_s: MapState): boolean {
    return this.rng.chance(MAP_AI.raidPct[this.diff]);
  }

  private bestMove(s: MapState, a: Army): number | null {
    const side = this.side;
    const enemy = (1 - side) as Side;
    const capE = CAPITAL[enemy];
    const capM = CAPITAL[side];
    const dE = DIST[capE];
    const myP = forcePower(a);
    // 다음 차례에 내 수도에 닿을 수 있는 적 부대의 힘
    const threat = armiesOf(s, enemy).filter((e) => reachable(s, e).some(([t]) => t === capM)).reduce((n, e) => n + forcePower(e), 0);
    const guard = this.diff !== 'easy' && a.region === capM && threat > 0 && armiesAt(s, capM, side).length === 1;
    const capEmpty = !armiesAt(s, capM, side).length;
    let best: number | null = null;
    let bestScore = 10;
    // 같은 점수면 적 수도에 가까운 곳 → 위쪽(거울 대칭 번호가 작은 곳) 먼저: 두 진영이 똑같이 판단하게
    const order = reachable(s, a).map(([t]) => t).sort((x, y) => dE[x] - dE[y] || mirrorKey(side, x) - mirrorKey(side, y));
    for (const to of order) {
      const st = REGIONS[to].station ? 20 : 0;
      const def = armiesAt(s, to, enemy);
      let score: number;
      if (def.length) {
        let dp = Math.trunc((def.reduce((n, e) => n + forcePower(e), 0) * AUTO.defBonus[REGIONS[to].terrain]) / 100);
        if (isFort(to)) dp = Math.trunc((dp * AUTO.fortBonus) / 100);
        const ratio = dp > 0 ? Math.trunc((myP * 100) / dp) : 999;
        if (ratio < MAP_AI.attackNeed[this.diff]) continue;
        score = 60 + Math.trunc(Math.min(ratio, 300) / 5) + st + (to === capE ? 500 : 0);
      } else if (to === capE) score = 1000;
      else if (s.owner[to] === enemy && isFort(to)) score = 25 + Math.trunc(MAP.aiFortPct[this.diff] / 3) + st;
      else if (s.owner[to] !== side) score = 45 + st + (st ? 5 : 0) + (s.owner[to] === enemy ? 10 : 0);
      else {
        const progress = dE[a.region] - dE[to];
        score = to === capM && capEmpty && threat > 0 && this.diff !== 'easy' ? 200 : progress > 0 ? 8 * progress + 4 : -1;
        if (score < 0) continue;
      }
      if (guard && to !== capE) continue;
      if (this.diff === 'hard' && to !== capE) {
        // 더 센 적 부대 옆으로는 덜 간다
        const near = ADJ[to].reduce((n, r) => n + armiesAt(s, r, enemy).reduce((m, e) => m + forcePower(e), 0), 0);
        if (near * 100 > myP * 120) score -= 30;
      }
      score += this.rng.int(0, MAP_AI.noise[this.diff]);
      if (score > bestScore) {
        bestScore = score;
        best = to;
      }
    }
    return best;
  }
}

// ---------- 전투 ----------

export const BATTLE_AI = {
  think: { easy: 30, normal: 14, hard: 6 } as Record<Difficulty, number>,
  aimErr: { easy: 7, normal: 3, hard: 1 } as Record<Difficulty, number>,
  /** 내 힘이 적의 이 % 아래면 후퇴 (쉬움은 안 함) */
  retreatPct: { easy: 0, normal: 20, hard: 25 } as Record<Difficulty, number>,
};

export class BattleAi {
  rng: Rng;
  private nextT = 0;
  private plan: 'inf' | 'cav' | 'art' | 'retreat' = 'inf';
  private advance = false;
  private target = 45;
  team: 0 | 1;
  diff: Difficulty;
  /** 힘이 많이 밀리면 스스로 후퇴하는가 (사람 자리를 대신 싸우는 자동 = false — 후퇴는 사람이 정한다) */
  private canRetreat: boolean;
  constructor(team: 0 | 1, diff: Difficulty, seed: number, opts: { retreat?: boolean } = {}) {
    this.team = team;
    this.diff = diff;
    this.rng = new Rng(seed);
    this.canRetreat = opts.retreat ?? true;
  }

  /** 이번 틱 입력 (stepBattle 전에 부른다) */
  next(b: Battle): number {
    if (b.t >= this.nextT) {
      this.decide(b);
      this.nextT = b.t + BATTLE_AI.think[this.diff];
    }
    switch (this.plan) {
      case 'retreat':
        return RETREAT;
      case 'cav':
        this.plan = 'inf';
        return CAV | GO;
      case 'art': {
        const a = b.angle[this.team];
        if (a < this.target) return ART | 16;
        if (a > this.target) return ART | 32;
        return ART | GO;
      }
      default:
        return INF | (this.advance ? GO : 0);
    }
  }

  private decide(b: Battle): void {
    const me = this.team;
    const en = (1 - me) as 0 | 1;
    const my = aliveCount(b, me);
    const their = aliveCount(b, en);
    const pct = BATTLE_AI.retreatPct[this.diff];
    if (this.canRetreat && pct > 0 && b.t > 600 && forcePower(my) * 100 < forcePower(their) * pct) {
      this.plan = 'retreat';
      return;
    }
    const dir = me === 0 ? 1 : -1;
    const mine = b.soldiers.filter((s) => s.alive && s.team === me);
    const foes = b.soldiers.filter((s) => s.alive && s.team === en);
    // 적 기병이 돌진해 오면 보병을 세워 쏜다 (걷는 보병은 쏘지 못한다)
    if (my.inf > 0 && foes.some((f) => f.type === CAV && f.st === ST.charge)) {
      this.plan = 'inf';
      this.advance = false;
      return;
    }
    // 기병 돌진
    const cavReady = my.cav > 0 && mine.every((s) => s.type !== CAV || s.st === ST.hold);
    if (cavReady) {
      const art = mine.find((s) => s.type === ART);
      const closeToArt = art && foes.some((f) => Math.abs(f.x - art.x) < 160 * FP);
      const go =
        this.diff === 'hard' ? their.inf <= my.cav * 2 || !!closeToArt || (their.art > 0 && their.inf <= 3)
        : this.diff === 'normal' ? their.inf <= my.cav || !!closeToArt
        : b.t > 240 && this.rng.chance(15);
      if (go) {
        this.plan = 'cav';
        return;
      }
    }
    // 포
    const guns = mine.filter((s) => s.type === ART);
    if (guns.length && guns.some((g) => g.cd <= BATTLE_AI.think[this.diff]) && foes.length) {
      const inf = foes.filter((f) => f.type === INF);
      const pool = inf.length ? inf : foes;
      const tx = Math.trunc(pool.reduce((n, f) => n + f.x, 0) / pool.length);
      const gx = guns[0].x;
      if (Math.abs(tx - gx) > 150 * FP) {
        let bestA = 45;
        let bestE = Infinity;
        for (let ang = BTL.art.angMin; ang <= BTL.art.angMax; ang++) {
          const e = Math.abs(shellLanding(b.cfg.terrain, me, gx, ang) - tx);
          if (e < bestE) {
            bestE = e;
            bestA = ang;
          }
        }
        const err = BATTLE_AI.aimErr[this.diff];
        this.target = Math.max(BTL.art.angMin, Math.min(BTL.art.angMax, bestA + this.rng.int(-err, err)));
        this.plan = 'art';
        return;
      }
    }
    // 보병: 사거리 85% 안으로 다가가서 쏜다
    this.plan = 'inf';
    const front = mine.filter((s) => s.type === INF).reduce<number | null>((m, s) => (m === null || s.x * dir > m * dir ? s.x : m), null);
    if (front === null) {
      this.advance = false;
      return;
    }
    const nearest = foes.reduce((m, f) => Math.min(m, Math.abs(f.x - front)), Infinity);
    this.advance = nearest > Math.trunc((BTL.inf.range * FP * 85) / 100);
  }
}

// ---------- 액션 봇 ----------

/** 요새 공격 · 열차 습격을 알아서 하는 입력 (검사용, 꽤 잘한다) */
/**
 * 열차 올라타기: 땅에서는 → 로 달리다가, 지금 뛰면 사다리를 잡는 순간에만 점프 (앞을 내다보는 흉내 계산).
 * skip = 앞에서부터 그냥 보낼 객차 수 (검사용, 0 = 처음 오는 사다리를 노림).
 */
function boardBot(a: ActionSim, skip: number): number {
  if (a.phase !== 'board' || a.y !== 0 || a.vy !== 0 || a.prev & A_JUMP) return A_RIGHT;
  const sim = JSON.parse(JSON.stringify(a)) as ActionSim;
  for (let k = 0; k < 48 && sim.phase === 'board' && !sim.result; k++) {
    stepAction(sim, k === 0 ? A_RIGHT | A_JUMP : A_RIGHT);
    if (k > 0 && sim.y === 0) break;
  }
  return sim.phase === 'climb' && sim.boardCar <= a.cars.length - 2 - skip ? A_RIGHT | A_JUMP : A_RIGHT;
}

export function actionBot(a: ActionSim, skip = 0): number {
  if (a.phase !== 'run') return boardBot(a, skip);
  let bits = A_RIGHT;
  const grounded = a.y === 0 && a.vy === 0;
  for (const o of a.obs) {
    if (!o.alive) continue;
    const d = Math.trunc((o.x - a.x) / FP);
    if (o.k === 'bullet' && d > -4 && d < 60) bits = A_DUCK;
    else if (o.k === 'barrel' && o.on && d > 0 && d < 50) bits = A_RIGHT | A_JUMP;
    else if ((o.k === 'dog' || o.k === 'enemy') && d > -6 && d < 36) bits = A_RIGHT | A_PUNCH;
    else if (o.k === 'beam' && o.on && d > -12 && d < 70) bits = A_DUCK;
    else if (o.k === 'bomb' && o.on && Math.abs(d) < 75 && o.t < 50) bits = d > 0 ? A_LEFT : A_RIGHT;
  }
  if (a.cfg.kind === 'train' && grounded) {
    const car = a.cars.find(([s, e]) => a.x >= s && a.x <= e);
    if (car && car !== a.cars[a.cars.length - 1] && car[1] - a.x <= 16 * FP) bits = A_RIGHT | A_JUMP;
  }
  if (a.prev & A_JUMP) bits &= ~A_JUMP;
  if (a.prev & A_PUNCH) bits &= ~A_PUNCH;
  return bits;
}

// ---------- 막기 봇 ----------

/**
 * 요새 지키기 · 열차 지키기를 알아서 하는 입력 (검사 · 밸런스 확인용, 꽤 잘한다).
 * 요새: 가장 먼저 꼭대기에 닿을 적 중 시간 안에 갈 수 있는 사다리로 가서, 그 사다리에 둘 이상이면 통, 아니면 꼭대기 가까이 왔을 때 주먹.
 *       사수가 겨눈 곳에 있으면 쏘기 직전에 엎드린다.
 * 열차: 기관차에 가장 먼저 닿을 적 쪽으로 가서 (객차 사이는 점프) 주먹, 신호 다리는 엎드린다.
 */
export function defenseBot(a: ActionSim): number {
  const bits = a.cfg.kind === 'fortdef' ? fortDefBot(a) : trainDefBot(a);
  let b = bits;
  if (a.prev & A_JUMP) b &= ~A_JUMP;
  if (a.prev & A_PUNCH) b &= ~A_PUNCH;
  return b;
}

function fortDefBot(a: ActionSim): number {
  const D = DEF.fortdef;
  const top = D.climb * FP;
  const v = D.climbV[a.cfg.difficulty] + (a.cfg.capital ? D.capital.climbV : 0);
  // 쏘기 직전 겨눈 곳 안이면 엎드린다
  for (const o of a.obs) if (o.alive && o.k === 'aim' && o.t <= 4 && Math.abs(o.x - a.x) <= (D.shotR + 4) * FP) return A_DUCK;
  const climbers = a.obs.filter((o) => o.alive && o.k === 'climber');
  if (!climbers.length) return 0;
  const left = (o: Obstacle) => Math.trunc((top - o.h!) / v);
  const travel = (x: number) => Math.trunc(Math.max(0, Math.abs(x - a.x) - 6 * FP) / ACT.run);
  let target: Obstacle | null = null;
  for (const o of climbers) {
    const ok = travel(o.x) + ACT.punch.from + 1 < left(o);
    const tOk = target ? travel(target.x) + ACT.punch.from + 1 < left(target) : false;
    if (!target || (ok && !tOk) || (ok === tOk && left(o) < left(target))) target = o;
  }
  const t = target!;
  const dx = t.x - a.x;
  if (Math.abs(dx) > 6 * FP) return dx > 0 ? A_RIGHT : A_LEFT;
  const onLad = climbers.filter((o) => o.lad === t.lad);
  // 같은 사다리에 둘 이상 (또는 통이 넉넉할 때 막 오르기 시작한 적도 꼭대기 적과 같이) → 통
  if (a.barrels > 0 && a.barrelCd === 0 && onLad.length >= 2) return A_JUMP;
  const punchable = onLad.some((o) => o.h! >= (D.climb - D.punchTop) * FP);
  if (punchable && a.punchT === 0) return A_PUNCH;
  // 아직 닿지 않으면, 다른 사다리 적이 더 급하지 않은 한 여기서 기다린다
  return 0;
}

function trainDefBot(a: ActionSim): number {
  const D = DEF.traindef;
  for (const o of a.obs) {
    if (!o.alive || o.k !== 'beam' || !o.on) continue;
    const d = Math.trunc((o.x - a.x) / FP);
    if (d > -12 && d < 70) return a.y === 0 && a.vy === 0 ? A_DUCK : 0;
  }
  const raiders = a.obs.filter((o) => o.alive && o.k === 'raider');
  if (!raiders.length) return 0;
  // 기관차에 가장 먼저 닿을 적 (기어오르는 중이면 그만큼 늦게)
  const eta = (o: Obstacle) => Math.trunc((a.goal - o.x) / D.raiderV[a.cfg.difficulty]) + (o.on ? 0 : o.t);
  let t = raiders[0];
  for (const o of raiders) if (eta(o) < eta(t)) t = o;
  const d = (t.x - a.x) * a.face;
  if (d >= -8 * FP && d <= (D.reach - 6) * FP && a.punchT === 0 && a.stunT === 0) return A_PUNCH;
  // 적의 오른쪽(기관차 쪽) 20px 에 서서 왼쪽을 본다
  const want = t.x + 20 * FP;
  let dir = 0;
  if (a.x > want + 4 * FP) dir = -1;
  else if (a.x < t.x - 4 * FP) dir = 1;
  else if (a.face !== -1 && t.x <= a.x) dir = -1;
  if (!dir) return 0;
  let bits = dir > 0 ? A_RIGHT : A_LEFT;
  // 객차 끝이 가까우면 점프 (다음 객차가 있을 때)
  if (a.y === 0 && a.vy === 0) {
    const i = a.cars.findIndex(([s, e]) => a.x >= s && a.x <= e);
    if (i >= 0) {
      const edge = dir > 0 ? a.cars[i][1] - a.x : a.x - a.cars[i][0];
      const more = dir > 0 ? i < a.cars.length - 1 : i > 0;
      const far = dir > 0 ? want - a.cars[i][1] : a.cars[i][0] - want;
      if (more && edge <= 14 * FP && far > 0) bits |= A_JUMP;
    }
  }
  return bits;
}
