/**
 * 시아대전 AI (모두 결정적: 같은 상태 · 같은 씨앗이면 같은 판단).
 *   MapAi     지도 명령 하나씩 (nextOrder) · 습격할지 (raid). 쉬움 = 겁 없이 · 엉성하게, 어려움 = 힘을 재고 · 합치고 · 수도를 지킨다.
 *   BattleAi  전투 입력 (틱마다 next). 난이도에 따라 판단 간격(반응 속도) · 포 조준 오차 · 기병 돌진 때 · 후퇴가 다르다.
 *   actionBot 요새 공격 · 열차 습격 자동 플레이 (검사 · 밸런스 확인용).
 * AI 는 자기 Rng 를 따로 가진다 (전투 · 지도 난수를 건드리지 않는다).
 */
import { MAP, type Difficulty, type Side, FP } from './config.ts';
import { ADJ, CAPITAL, DIST, REGIONS, armiesAt, armiesOf, isFort, mirrorKey, reachable, type Army, type MapState, type Order } from './map.ts';
import { AUTO, forcePower } from './autobattle.ts';
import { ART, CAV, INF } from './config.ts';
import {
  BTL, DOWN, FORM, GO, RETREAT, ST, UP, VOLLEY, aliveCount, densestLane, formBits, laneWith, shellFall, shellLanding, tlaneBits,
  type Battle, type Shell, type Soldier,
} from './battle.ts';
import { A_DUCK, A_JUMP, A_LEFT, A_PUNCH, A_RIGHT, stepAction, type ActionSim } from './action.ts';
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

const ICAV = 1;

/**
 * 적 전투 AI. 난이도별 줄 쓰기:
 *   쉬움   포탄 줄은 그대로(줄 1) · 대형 · 일제 사격 · 피하기 · 돌아 들어가기 없음
 *   보통   포탄을 적이 가장 많이 모인 줄에 · 적 포가 있으면 흩어져 · 다가가며 일제 사격 · 기병이 이미 빈 줄에 있으면 돌진
 *   어려움 + 날아오는 포탄을 보고 보병 줄을 옮겨 피하고 · 적 포가 있으면 흩어져, 포 · 기병이 없으면 모여 ·
 *          기병을 적 보병이 없는 줄로 옮겨 돌아 들어가 포를 친다
 * 줄 옮기기 · 일제 사격은 누른 순간만 쓰이므로 한 틱만 누르고(pulse) 앞 틱과 겹치면 한 틱 쉬었다 누른다.
 */
export class BattleAi {
  rng: Rng;
  private nextT = 0;
  private plan: 'inf' | 'cav' | 'art' | 'retreat' = 'inf';
  private advance = false;
  private target = 45;
  /** 포탄 줄 · 보병 대형 (늘 같이 보낸다, 쉬움은 안 보냄) */
  private lane = BTL.art.lane;
  private form: number = FORM.normal;
  /** 한 틱만 누를 입력 (줄 옮기기 · 일제 사격) */
  private pulse = 0;
  private last = 0;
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
    const v = this.core(b);
    this.last = v;
    return v;
  }

  private core(b: Battle): number {
    const keep = this.diff === 'easy' ? 0 : tlaneBits(this.lane) | formBits(this.form);
    if (this.pulse) {
      const edge = this.pulse & (UP | DOWN | VOLLEY);
      // 앞 틱에 같은 비트가 눌려 있었으면 '누른 순간'이 안 되니 한 틱 떼었다 누른다
      if (this.last & edge) return (this.pulse & 3) | keep;
      const p = this.pulse;
      this.pulse = 0;
      return p | keep;
    }
    switch (this.plan) {
      case 'retreat':
        return RETREAT;
      case 'cav':
        this.plan = 'inf';
        return CAV | GO | keep;
      case 'art': {
        const a = b.angle[this.team];
        if (a < this.target) return ART | UP | keep;
        if (a > this.target) return ART | DOWN | keep;
        return ART | GO | keep;
      }
      default:
        return INF | (this.advance ? GO : 0) | keep;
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
    const easy = this.diff === 'easy';
    const hard = this.diff === 'hard';
    // 대형
    if (!easy) {
      this.form = hard
        ? their.art > 0 ? FORM.open : their.cav === 0 ? FORM.closed : FORM.normal
        : their.art > 0 ? FORM.open : FORM.normal;
    }
    // 날아오는 포탄 피하기 (어려움)
    if (hard && my.inf > 0 && b.lm[me][INF] === 0 && this.dodge(b, mine)) return;
    // 적 기병이 돌진해 오면 보병을 세워 쏜다 (걷는 보병은 쏘지 못한다), 가까우면 일제 사격
    if (my.inf > 0 && foes.some((f) => f.type === CAV && f.st === ST.charge)) {
      this.plan = 'inf';
      this.advance = false;
      const close = foes.some((f) => f.type === CAV && f.st === ST.charge && mine.some((s) => s.type === INF && Math.abs(s.x - f.x) < 90 * FP));
      if (!easy && close && this.loaded(mine) * 2 >= my.inf) this.pulse = INF | VOLLEY;
      return;
    }
    // 기병: 어려움은 적 보병이 없는 줄로 옮겨 돌아 들어간다
    const cavIdle = my.cav > 0 && b.lm[me][ICAV] === 0 && mine.every((s) => s.type !== CAV || s.st === ST.hold);
    let flankOk = false;
    if (!easy && cavIdle && their.inf > 0) {
      if (hard) {
        const want = this.flankOff(b, mine, foes);
        const cur = b.off[me][ICAV];
        if (want !== cur) {
          this.pulse = CAV | (want < cur ? UP : DOWN);
          return;
        }
      }
      // 보통은 옮기지 않고, 기병 절반 넘게가 이미 적 보병 없는 줄에 있으면 돌진한다
      const cav = mine.filter((s) => s.type === CAV);
      flankOk = cav.filter((s) => !foes.some((f) => f.type === INF && f.lane === s.lane)).length * 2 >= cav.length;
    }
    // 기병 돌진
    if (cavIdle) {
      const art = mine.find((s) => s.type === ART);
      const closeToArt = art && foes.some((f) => Math.abs(f.x - art.x) < 160 * FP);
      const go =
        hard ? their.inf <= my.cav * 2 || !!closeToArt || (their.art > 0 && their.inf <= 3) || (flankOk && (their.art > 0 || b.t > 600))
        : this.diff === 'normal' ? their.inf <= my.cav || !!closeToArt || (flankOk && b.t > 600)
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
        if (!easy) this.lane = densestLane(b, pool);
        this.plan = 'art';
        return;
      }
    }
    // 보병: 사거리 85% 안으로 다가가서 쏜다 (보통 · 어려움은 가까워지면 다가가며 일제 사격)
    this.plan = 'inf';
    const front = mine.filter((s) => s.type === INF).reduce<number | null>((m, s) => (m === null || s.x * dir > m * dir ? s.x : m), null);
    if (front === null) {
      this.advance = false;
      return;
    }
    const nearest = foes.reduce((m, f) => Math.min(m, Math.abs(f.x - front)), Infinity);
    this.advance = nearest > Math.trunc((BTL.inf.range * FP * 85) / 100);
    if (!easy && this.advance && nearest < Math.trunc((BTL.inf.range * FP * (hard ? 95 : 90)) / 100) && this.loaded(mine) * 3 >= my.inf * 2) {
      this.pulse = INF | GO | VOLLEY;
    }
  }

  /** 장전된 보병 수 */
  private loaded(mine: Soldier[]): number {
    return mine.filter((s) => s.type === INF && s.cd === 0).length;
  }

  /** 날아오는 적 포탄이 내 보병에 떨어지면 줄을 하나 옮겨 피한다 (옮길 시간이 있을 때만). 옮겼으면 true */
  private dodge(b: Battle, mine: Soldier[]): boolean {
    const me = this.team;
    const infs = mine.filter((s) => s.type === INF);
    const off = b.off[me][INF];
    const cost = (o: number, sh: Shell, x: number, r: number) =>
      infs.reduce((n, s) => (Math.abs(s.x - x) > r * FP ? n : n + BTL.lane.shellPct[Math.abs(laneWith(s.slot, INF, o, b.form[me]) - sh.lane)]), 0);
    for (const sh of b.shells) {
      if (sh.team === me) continue;
      const f = shellFall(b, sh);
      if (!f || f.ticks <= BTL.lane.move + 2) continue;
      const now = cost(off, sh, f.x, f.r);
      if (now < 100) continue;
      let best = off;
      let bc = now;
      for (const o of [off - 1, off + 1]) {
        if (o < -3 || o > 3) continue;
        const c = cost(o, sh, f.x, f.r);
        if (c + 30 < bc) {
          bc = c;
          best = o;
        }
      }
      if (best !== off) {
        this.plan = 'inf';
        this.advance = false;
        this.pulse = INF | (best < off ? UP : DOWN);
        return true;
      }
    }
    return false;
  }

  /** 기병이 적 보병 없는 줄에 가장 많이 서는 옮김 (같으면 지금에 가까운 것) */
  private flankOff(b: Battle, mine: Soldier[], foes: Soldier[]): number {
    const blocked = [0, 1, 2, 3].map((l) => foes.some((f) => f.type === INF && f.lane === l));
    const cav = mine.filter((s) => s.type === CAV);
    const cur = b.off[this.team][ICAV];
    let best = cur;
    let bn = -1;
    for (let o = -3; o <= 3; o++) {
      const n = cav.filter((s) => !blocked[laneWith(s.slot, ICAV, o, FORM.normal)]).length;
      if (n > bn || (n === bn && Math.abs(o - cur) < Math.abs(best - cur))) {
        bn = n;
        best = o;
      }
    }
    // 빈 줄이 없으면 그대로
    return bn > 0 ? best : cur;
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
