/**
 * 시아대전 AI (모두 결정적: 같은 상태 · 같은 씨앗이면 같은 판단).
 *   MapAi     지도 명령 하나씩 (nextOrder) · 습격할지 (raid). 쉬움 = 겁 없이 · 엉성하게, 어려움 = 힘을 재고 · 합치고 · 수도를 지킨다.
 *             모병: 부대 수가 남으면 새 부대(돈을 모은다), 꽉 차면 병종 — 보통은 기본 구성(6·3·1)에 맞추고, 어려움은 적 구성에 맞선다
 *             (적 포병이 많으면 기병, 적 기병이 많으면 보병) · 수도가 위험하면 바로 수도에. 배: 어려움은 약하게 지킨 적 바닷가를, 보통은 가끔.
 *   aiMapGame 두 MapAi 가 한 판 (자동 전투 · 확률 액션, 밸런스 확인 · 검사용)
 *   BattleAi  전투 입력 (틱마다 next). 난이도에 따라 판단 간격(반응 속도) · 포 조준 오차 · 기병 돌진 때 · 후퇴가 다르다.
 *   actionBot 요새 공격 · 열차 습격 자동 플레이 (검사 · 밸런스 확인용).
 *   defenseBot 요새 지키기 · 열차 지키기 자동 플레이 (검사 · 밸런스 확인용).
 * AI 는 자기 Rng 를 따로 가진다 (전투 · 지도 난수를 건드리지 않는다).
 *
 * AI 판본 (gen, WAR_RULES 7 부터 2 — config.ts aiGenOf): 1 = 예전 그대로 (규칙 6 으로 시작한 판을 다시 돌릴 때), 2 = 사람처럼:
 *   - 성향 (Persona, 판마다 씨앗으로): attack 공격형 (덜 재고 앞으로) · defend 수비형 (수도 · 힘을 아끼고 기다린다) ·
 *     sneak 기습형 (배 · 습격 · 지키지 않는 땅, 전투에서는 기병으로 돌아 들어가기). 지도와 그 판의 전투가 같은 성향을 쓴다.
 *   - 형세: 내 힘이 적의 80 % 밑이면 모으기 (뭉치고 수도 쪽으로, 공격 기준을 올림), 130 % 위면 몰아치기.
 *     전투에서는 70 % 밑이면 보병을 포 쪽으로 물려 버티고, 140 % 위면 바짝 다가가 기병까지 몰아친다.
 *   - 지도에서 사람의 약한 곳 (적 부대가 지키지 않는 땅, 옆에도 적이 약한 곳) 을 노린다.
 *   - 반응 지연 · 판단 실수 (쉬움일수록 많이): 지도는 차례마다 수도 위협을 늦게 알아채기 · 부대마다 무리한 공격이나 머뭇거림,
 *     전투는 판단 간격이 들쭉날쭉 · 가끔 너무 이른 돌진 · 머뭇거림 · 빗나간 조준.
 *   어려움은 실수가 거의 없고 성향 차이도 절반, 모으기는 뭉치기만 (공격 기준 · 빈 땅 · 배는 그대로) — 예전보다 약해지지 않게
 *   (games/war/scripts/sweep.ts ⑩: 판본 1 ↔ 2 비교).
 */
import { BUY, BUY_ARMY, MAP, type BuyKind, type Difficulty, type Force, type Side, FP } from './config.ts';
import {
  ADJ, CAPITAL, DIST, REGIONS, ambushRegions, armiesAt, armiesOf, armyCount, battleForces, buySpots, canBuy, createMap, decideRaid, fits, isFort, mapChance,
  mirrorKey, order, reachable, resolveBattle, resolveFort, resolveTrain, shipTargets, trainRoute, type Army, type MapState, type Order,
} from './map.ts';
import { AUTO, autoBattle, forcePower } from './autobattle.ts';
import { ART, CAV, INF } from './config.ts';
import {
  BACK, BTL, DOWN, FORM, GO, RETREAT, ST, UP, VOLLEY, aliveCount, densestLane, formBits, laneWith, shellFall, shellLanding, tlaneBits,
  type Battle, type Shell, type Soldier,
} from './battle.ts';
import { ACT, A_DUCK, A_JUMP, A_LEFT, A_PUNCH, A_RIGHT, DEF, stepAction, type ActionSim, type Obstacle } from './action.ts';
import { Rng, mixSeed } from './rng.ts';

// ---------- 지도 ----------

export const MAP_AI = {
  /** 적 부대를 칠 때 필요한 힘 비율 (%) */
  attackNeed: { easy: 70, normal: 100, hard: 110 } as Record<Difficulty, number>,
  /** 판단 흔들림 (점수에 더하는 0~n) */
  noise: { easy: 30, normal: 8, hard: 2 } as Record<Difficulty, number>,
  raidPct: { easy: 40, normal: 70, hard: 100 } as Record<Difficulty, number>,
  /** 배를 탈 생각을 하는 확률 (%) — 한 차례 한 부대마다 */
  shipPct: { easy: 0, normal: 20, hard: 100 } as Record<Difficulty, number>,
};



/** AI 성향 (판본 2): 공격형 · 수비형 · 기습형 */
export type Persona = 'attack' | 'defend' | 'sneak';
export const PERSONAS: readonly Persona[] = ['attack', 'defend', 'sneak'];
/** 씨앗으로 정하는 성향 (AI 의 Rng 를 건드리지 않는다) */
export const personaOf = (seed: number): Persona => PERSONAS[mixSeed(seed, 0x5e7a) % 3];
export const PERSONA_NAME: Record<Persona, string> = { attack: '공격형', defend: '수비형', sneak: '기습형' };

/** 지도 AI 판본 2 숫자 */
export const MAP_AI2 = {
  /** 이번 차례 수도 위협을 늦게 알아챌 확률 (%) — 반응 지연 */
  lateNotice: { easy: 45, normal: 15, hard: 0 } as Record<Difficulty, number>,
  /** 부대마다 판단 실수 (%): 반은 무리한 공격 (기준 −30), 반은 머뭇거림 (이번 차례 그대로) */
  slip: { easy: 22, normal: 7, hard: 1 } as Record<Difficulty, number>,
  /** 지키는 적 부대가 없는 적 땅 (사람의 약한 곳) 덤 */
  weak: { easy: 4, normal: 10, hard: 14 } as Record<Difficulty, number>,
  /** 형세: 내 힘 × 100 / 적 힘 이 밑이면 모으기, 위면 몰아치기 */
  regroupPct: 80,
  pushPct: 130,
  /** 성향: 공격 기준 덤 (%) · 앞으로 가는 점수 (%) · 배 · 습격 확률 덤 (%) — 어려움은 절반만 */
  persona: {
    attack: { need: -10, progress: 130, ship: 0, raid: 0 },
    defend: { need: 12, progress: 75, ship: -10, raid: -15 },
    sneak: { need: 0, progress: 100, ship: 35, raid: 20 },
  } as Record<Persona, { need: number; progress: number; ship: number; raid: number }>,
};

export interface AiOptions {
  /** AI 판본 (기본 2 = 사람처럼, 1 = 예전 — 규칙 6 판 다시 돌리기) */
  gen?: 1 | 2;
  /** 성향 (기본 = 씨앗으로) */
  persona?: Persona;
}

export class MapAi {
  rng: Rng;
  private key = '';
  private done = new Set<number>();
  side: Side;
  diff: Difficulty;
  readonly gen: 1 | 2;
  readonly persona: Persona;
  /** 이번 차례 형세 (판본 2): regroup 모으기 · even · push 몰아치기 */
  mood: 'regroup' | 'even' | 'push' = 'even';
  /** 이번 차례 수도 위협을 못 알아챘다 (판본 2, 반응 지연) */
  private late = false;
  constructor(side: Side, diff: Difficulty, seed: number, opts: AiOptions = {}) {
    this.side = side;
    this.diff = diff;
    this.rng = new Rng(seed);
    this.gen = opts.gen ?? 2;
    this.persona = opts.persona ?? personaOf(seed);
  }

  /** 성향 숫자 (어려움은 절반만) */
  private pv(k: 'need' | 'ship' | 'raid'): number {
    const v = MAP_AI2.persona[this.persona][k];
    return this.diff === 'hard' ? Math.trunc(v / 2) : v;
  }

  /** 지금 명령 하나 (s.pending 이 이 진영의 orders 일 때) */
  nextOrder(s: MapState): Order {
    const key = `${s.turn}:${s.side}`;
    if (key !== this.key) {
      this.key = key;
      this.done.clear();
      if (this.gen >= 2) {
        const mine = this.power(s, this.side);
        const theirs = Math.max(1, this.power(s, (1 - this.side) as Side));
        const r = Math.trunc((mine * 100) / theirs);
        this.mood = r < MAP_AI2.regroupPct ? 'regroup' : r > MAP_AI2.pushPct ? 'push' : 'even';
        this.late = this.rng.chance(MAP_AI2.lateNotice[this.diff]);
      }
    }
    const buy = this.buyOrder(s);
    if (buy) return buy;
    const mine = armiesOf(s, this.side);
    if (this.diff !== 'easy') {
      // 같은 지역에서 아직 안 움직인 부대는 합친다 (다 들어갈 때만)
      for (const a of mine) {
        const b = mine.find((x) => x !== a && x.region === a.region && x.id > a.id && !x.moved && !a.moved && fits(a, x));
        if (b) return { t: 'merge', a: a.id, b: b.id };
      }
    }
    for (const a of mine) {
      if (a.moved || this.done.has(a.id)) continue;
      const m = this.bestMove(s, a);
      if (m) return m.ship ? { t: 'ship', army: a.id, to: m.to } : { t: 'move', army: a.id, to: m.to };
      this.done.add(a.id);
    }
    return { t: 'end' };
  }

  /**
   * 내 수도를 노리는 적 힘: 다음 차례에 닿는 부대 + (쉬움 말고) 세 걸음 안의 부대 · 배를 탈 수 있는 바닷가 부대 · 수도 옆에 내릴 배
   * (진영 차례가 턴마다 엇갈려 적이 두 번 잇달아 움직일 수 있다)
   */
  private capThreat(s: MapState): number {
    // 판본 2: 반응 지연 — 이번 차례는 위협을 못 알아챘다
    if (this.gen >= 2 && this.late) return 0;
    const capM = CAPITAL[this.side];
    const enemy = (1 - this.side) as Side;
    // 판본 2 수비형: 한 걸음 더 멀리까지 살핀다
    const far = (this.diff === 'easy' ? 0 : 3) + (this.gen >= 2 && this.persona === 'defend' ? 1 : 0);
    // 바닷가의 적 부대는 배로 수도 옆 바닷가에 내릴 수 있다
    const coastNear = REGIONS.some((r) => r.coast && DIST[capM][r.id] === 1);
    const land = armiesOf(s, enemy).filter((e) => DIST[capM][e.region] <= far || reachable(s, e).some(([t]) => t === capM)
      || (this.diff !== 'easy' && coastNear && !e.moved && !!REGIONS[e.region].coast));
    const sea = this.diff === 'easy' ? [] : s.sea.filter((e) => e.side === enemy && DIST[capM][e.to] <= 1);
    return [...land, ...sea].reduce((n, e) => n + forcePower(e), 0);
  }

  /** 모병 하나 (없으면 null = 돈을 모은다) */
  private buyOrder(s: MapState): Order | null {
    const side = this.side;
    const enemy = (1 - side) as Side;
    const spots = buySpots(s, side);
    if (!spots.length || s.money[side] < 3) return null;
    const dE = DIST[CAPITAL[enemy]];
    const capM = CAPITAL[side];
    const count = armyCount(s, side);
    // 새 부대: 쉬움은 수도, 그 밖에는 적에게 가장 가까운 모병 자리
    const front = [...spots].sort((a, b) => (this.diff === 'easy' ? (b === capM ? 1 : 0) - (a === capM ? 1 : 0) : 0) || dE[a] - dE[b] || mirrorKey(side, a) - mirrorKey(side, b));
    if (count < MAP.maxArmies) {
      if (s.money[side] >= BUY[BUY_ARMY].cost) return { t: 'buy', region: front[0], kind: BUY_ARMY };
      // 어려움: 수도가 위험한데 새 부대 돈이 없으면 수도 부대에 병사를
      if (this.diff === 'hard' && spots.includes(capM) && armiesAt(s, capM, side).length && this.capThreat(s) > 0) {
        const k = this.pickKind(s, capM);
        if (k !== null) return { t: 'buy', region: capM, kind: k };
      }
      return null;
    }
    // 부대 수가 꽉 찼다: 모병 자리에 있는 부대에 병종을 더한다 (앞쪽 · 안 움직인 부대 먼저)
    const hosts = front.filter((r) => armiesAt(s, r, side).length);
    for (const r of hosts) {
      const k = this.pickKind(s, r);
      if (k !== null) return { t: 'buy', region: r, kind: k };
    }
    return null;
  }

  /** region 에 살 병종 (돈 · 자리 · 최대 병력이 되는 것 중). 없으면 null */
  private pickKind(s: MapState, region: number): BuyKind | null {
    const side = this.side;
    const sum = (list: Force[]) => list.reduce((f, a) => ({ inf: f.inf + a.inf, cav: f.cav + a.cav, art: f.art + a.art }), { inf: 0, cav: 0, art: 0 });
    const E = sum([...armiesOf(s, (1 - side) as Side), ...s.sea.filter((a) => a.side !== side)]);
    const M = sum([...armiesOf(s, side), ...s.sea.filter((a) => a.side === side)]);
    const et = Math.max(1, E.inf + E.cav + E.art);
    const mt = Math.max(1, M.inf + M.cav + M.art);
    let prefer: BuyKind[];
    if (this.diff === 'easy') prefer = [0, 1, 2];
    else if (this.diff === 'hard' && E.art * 100 >= et * 15) prefer = [1, 0, 2]; // 포병이 많은 적: 기병으로 덮친다
    else if (this.diff === 'hard' && E.cav * 100 >= et * 38) prefer = [0, 2, 1]; // 기병이 많은 적: 보병 일제 사격
    else {
      // 기본 구성 6 : 3 : 1 에서 가장 모자란 병종
      const need = [60 * mt - M.inf * 100, 30 * mt - M.cav * 100, 10 * mt - M.art * 100];
      prefer = ([0, 1, 2] as BuyKind[]).sort((a, b) => need[b] - need[a] || a - b);
    }
    for (const k of prefer) if (canBuy(s, side, region, k) && armiesAt(s, region, side).some((a) => fits(a, BUY[k].force))) return k;
    return null;
  }

  /** 한 진영의 모든 힘 (바다 위 포함) */
  private power(s: MapState, side: Side): number {
    return [...armiesOf(s, side), ...s.sea.filter((a) => a.side === side)].reduce((n, a) => n + forcePower(a), 0);
  }

  raid(_s: MapState): boolean {
    if (this.gen >= 2) return this.rng.chance(Math.max(0, Math.min(100, MAP_AI.raidPct[this.diff] + this.pv('raid'))));
    return this.rng.chance(MAP_AI.raidPct[this.diff]);
  }

  private bestMove(s: MapState, a: Army): { to: number; ship: boolean } | null {
    const side = this.side;
    const enemy = (1 - side) as Side;
    const capE = CAPITAL[enemy];
    const capM = CAPITAL[side];
    const dE = DIST[capE];
    const myP = forcePower(a);
    const gen2 = this.gen >= 2;
    // 공격에 필요한 힘 비율: 판본 2 는 성향 · 형세 · 판단 실수로 달라진다
    let need = MAP_AI.attackNeed[this.diff];
    if (gen2) {
      need += this.pv('need') + (this.mood === 'regroup' ? (this.diff === 'hard' ? 0 : 20) : this.mood === 'push' ? -10 : 0);
      if (this.rng.chance(MAP_AI2.slip[this.diff])) {
        // 판단 실수: 반은 무리한 공격, 반은 머뭇거림 (이 부대는 이번 차례 그대로)
        if (this.rng.chance(50)) need -= 30;
        else return null;
      }
    }
    // 앞으로 가는 점수 (%): 성향 × 형세
    const progressPct = gen2
      ? Math.trunc((MAP_AI2.persona[this.persona].progress * (this.mood === 'regroup' ? (this.diff === 'hard' ? 100 : 60) : this.mood === 'push' ? 140 : 100)) / 100)
      : 100;
    // 다음 차례에 내 수도에 닿을 수 있는 적 부대의 힘
    const threat = this.capThreat(s);
    const guard = this.diff !== 'easy' && a.region === capM && threat > 0 && armiesAt(s, capM, side).length === 1;
    const capEmpty = !armiesAt(s, capM, side).length;
    // 어려움: 적 열차 길 위 · 옆이면 조금 더 (습격 · 매복)
    const ambush = this.diff === 'hard' ? new Set([...trainRoute(s, enemy), ...ambushRegions(s, enemy)]) : null;
    /** 적 부대가 있는 곳을 칠 때 내 힘 비율 (%). 지키는 쪽 지형 · 요새 보너스 포함 */
    const ratioAt = (to: number): number => {
      const def = armiesAt(s, to, enemy);
      let dp = Math.trunc((def.reduce((n, e) => n + forcePower(e), 0) * AUTO.defBonus[REGIONS[to].terrain]) / 100);
      if (isFort(to)) dp = Math.trunc((dp * AUTO.fortBonus) / 100);
      return dp > 0 ? Math.trunc((myP * 100) / dp) : 999;
    };
    // 어려움: 이길 수 없는 적 부대가 막은 곳을 빼고 잰 적 수도까지 걸음 — 가운데가 막히면 북쪽 산길(규칙 6)로 돌아간다
    let dGo: readonly number[] = dE;
    if (this.diff === 'hard') {
      const blocked = new Set(REGIONS.filter((r) => r.id !== capE && armiesAt(s, r.id, enemy).length && ratioAt(r.id) < (gen2 ? need : MAP_AI.attackNeed[this.diff])).map((r) => r.id));
      if (blocked.size) {
        const d = REGIONS.map(() => 99);
        d[capE] = 0;
        const q = [capE];
        while (q.length) {
          const x = q.shift()!;
          for (const n of ADJ[x]) if (!blocked.has(n) && d[n] > d[x] + 1) {
            d[n] = d[x] + 1;
            q.push(n);
          }
        }
        if (d[a.region] < 99) dGo = d;
      }
    }
    let best: { to: number; ship: boolean } | null = null;
    let bestScore = 10;
    // 같은 점수면 적 수도에 가까운 곳 → 거울 대칭 번호가 작은 곳 먼저: 두 진영이 똑같이 판단하게 (규칙 6 의 북쪽 줄 12~16 은 번호가 커서 맨 나중)
    const order = reachable(s, a).map(([t]) => t).sort((x, y) => dE[x] - dE[y] || mirrorKey(side, x) - mirrorKey(side, y));
    for (const to of order) {
      // 철도역 20 · 광산(규칙 6, 보급 때 💰2) 14
      const st = REGIONS[to].station ? 20 : REGIONS[to].mine ? 14 : 0;
      const def = armiesAt(s, to, enemy);
      let score: number;
      if (def.length) {
        const ratio = ratioAt(to);
        if (ratio < need) continue;
        score = 60 + Math.trunc(Math.min(ratio, 300) / 5) + st + (to === capE ? 500 : 0);
        if (gen2 && this.mood === 'push') score += 10;
      } else if (to === capE) score = 1000;
      else if (s.owner[to] === enemy && isFort(to)) score = 25 + Math.trunc(MAP.aiFortPct[this.diff] / 3) + st;
      else if (s.owner[to] !== side) {
        score = 45 + st + (st ? 5 : 0) + (s.owner[to] === enemy ? 10 : 0);
        if (gen2) {
          // 사람의 약한 곳: 지키는 적 부대가 없고 옆의 적도 약한 적 땅
          if (s.owner[to] === enemy) {
            const near = ADJ[to].reduce((n, r) => n + armiesAt(s, r, enemy).reduce((m, e) => m + forcePower(e), 0), 0);
            const w = MAP_AI2.weak[this.diff] * (this.persona === 'sneak' ? 3 : 2);
            if (near === 0) score += Math.trunc(w / 2);
            else if (near * 100 < myP * 50) score += Math.trunc(w / 4);
          }
          if (this.mood === 'regroup' && this.diff !== 'hard') score -= 15; // 어려움은 모으면서도 빈 땅은 먹는다
        }
      } else {
        const progress = dGo[a.region] - dGo[to];
        score = to === capM && capEmpty && threat > 0 && this.diff !== 'easy' ? 200 : progress > 0 ? Math.trunc(((8 * progress + 4) * progressPct) / 100) : -1;
        if (gen2 && this.mood === 'regroup' && score < 200) {
          // 모으기: 내 다른 부대가 있는 곳 · 수도 쪽으로
          if (armiesAt(s, to, side).some((x) => x.id !== a.id)) score = Math.max(score, 0) + 12;
          else if (DIST[capM][to] < DIST[capM][a.region]) score = Math.max(score, 0) + 8;
        }
        if (score < 0) continue;
      }
      if (guard && to !== capE) continue;
      if (this.diff === 'hard' && to !== capE) {
        // 더 센 적 부대 옆으로는 덜 간다
        const near = ADJ[to].reduce((n, r) => n + armiesAt(s, r, enemy).reduce((m, e) => m + forcePower(e), 0), 0);
        if (near * 100 > myP * 120) score -= 30;
        if (ambush!.has(to)) score += 6;
      }
      score += this.rng.int(0, MAP_AI.noise[this.diff]);
      if (score > bestScore) {
        bestScore = score;
        best = { to, ship: false };
      }
    }
    // 배: 적이 약하게 지키는 바닷가 (다음 차례에 내린다)
    const ships = guard || (gen2 && this.mood === 'regroup' && this.diff !== 'hard') ? [] : shipTargets(s, a);
    const shipPct = gen2 ? Math.max(0, Math.min(100, MAP_AI.shipPct[this.diff] + this.pv('ship'))) : MAP_AI.shipPct[this.diff];
    if (ships.length && shipPct > 0 && this.rng.chance(shipPct)) {
      for (const to of ships.sort((x, y) => dE[x] - dE[y] || mirrorKey(side, x) - mirrorKey(side, y))) {
        // 적 수도 옆 바닷가로만 (규칙 6 의 북쪽 끝 설원은 배로 가 봐야 산길 끝이라 헛걸음 — 예전 12지역과 같은 판단)
        if (s.owner[to] === side || dE[to] > 1) continue;
        if (armiesAt(s, to, enemy).length && ratioAt(to) < need + 30) continue;
        const near = ADJ[to].reduce((n, r) => n + armiesAt(s, r, enemy).reduce((m, e) => m + forcePower(e), 0), 0);
        if (near * 100 > myP * 80) continue;
        // 위에서 적 수도 옆(dE 1)만 남겼으니 +25 는 늘 붙는다
        const score = 65 + (s.owner[to] === enemy ? 10 : 0) + this.rng.int(0, MAP_AI.noise[this.diff]);
        if (score > bestScore) {
          bestScore = score;
          best = { to, ship: true };
        }
      }
    }
    return best;
  }
}

/**
 * AI 끼리 한 판 (밸런스 확인 · 검사용): 지도는 MapAi 둘, 전투는 자동 전투(autoBattle), 요새 · 열차 습격은 그 쪽 난이도 확률.
 * 결과 = 끝난 상태.
 */
export function aiMapGame(seed: number, diffs: [Difficulty, Difficulty], opts: { events?: boolean; gens?: [1 | 2, 1 | 2] } = {}): MapState {
  const s = createMap(seed, opts);
  const ai = [new MapAi(0, diffs[0], mixSeed(seed, 21), { gen: opts.gens?.[0] }), new MapAi(1, diffs[1], mixSeed(seed, 22), { gen: opts.gens?.[1] })];
  for (let guard = 0; guard < 100000 && s.winner === null; guard++) {
    const p = s.pending;
    if (p.k === 'orders') order(s, p.side, ai[p.side].nextOrder(s));
    else if (p.k === 'raid') decideRaid(s, ai[p.side].raid(s));
    else if (p.k === 'battle') {
      const [att, def] = battleForces(s);
      const r = autoBattle(p.seed, p.terrain, [att, def], 1, isFort(p.region));
      resolveBattle(s, { attackerWon: r.winner === 0, att: r.survivors[0], def: r.survivors[1] });
    } else if (p.k === 'fort') resolveFort(s, mapChance(s, Math.trunc(MAP.aiFortPct[diffs[p.side]] / (REGIONS[p.region].capital !== undefined ? 2 : 1))));
    else if (p.k === 'train') resolveTrain(s, mapChance(s, MAP.aiRaidPct[diffs[p.side]]));
  }
  if (s.winner === null) throw new Error('ai game loop');
  return s;
}

// ---------- 전투 ----------

export const BATTLE_AI = {
  think: { easy: 30, normal: 14, hard: 6 } as Record<Difficulty, number>,
  aimErr: { easy: 7, normal: 3, hard: 1 } as Record<Difficulty, number>,
  /** 내 힘이 적의 이 % 아래면 후퇴 (쉬움은 안 함) */
  retreatPct: { easy: 0, normal: 20, hard: 25 } as Record<Difficulty, number>,
};

/** 전투 AI 판본 2 숫자 */
export const BATTLE_AI2 = {
  /** 판단 간격 (틱) = think + 0~jitter (반응이 들쭉날쭉) */
  think: { easy: 28, normal: 12, hard: 5 } as Record<Difficulty, number>,
  jitter: { easy: 30, normal: 8, hard: 2 } as Record<Difficulty, number>,
  /** 판단마다 실수 (%): 너무 이른 돌진 · 머뭇거림 · 빗나간 조준 (오차 ×3) */
  err: { easy: 25, normal: 4, hard: 0 } as Record<Difficulty, number>,
  /** 형세: 내 힘 × 100 / 적 힘 이 밑이면 물러나 버티기, 위면 몰아치기 */
  fallPct: 70,
  pushPct: 140,
  /** 성향: 보병이 다가가는 사거리 % · 기병을 빈 줄로 돌리기 (보통도) · 기병을 더 쉽게 보내기 */
  persona: {
    attack: { range: 75, flank: false, loose: true },
    defend: { range: 95, flank: false, loose: false },
    sneak: { range: 85, flank: true, loose: false },
  } as Record<Persona, { range: number; flank: boolean; loose: boolean }>,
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
  /** 보병이 뒤로 걷는다 (판본 2, 불리할 때 포 쪽으로 물러나 모으기) */
  private back = false;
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
  readonly gen: 1 | 2;
  readonly persona: Persona;
  /** 이번 판단의 형세 (판본 2) */
  mood: 'fall' | 'even' | 'push' = 'even';
  constructor(team: 0 | 1, diff: Difficulty, seed: number, opts: { retreat?: boolean } & AiOptions = {}) {
    this.team = team;
    this.diff = diff;
    this.rng = new Rng(seed);
    this.canRetreat = opts.retreat ?? true;
    this.gen = opts.gen ?? 2;
    this.persona = opts.persona ?? personaOf(seed);
  }

  /** 이번 틱 입력 (stepBattle 전에 부른다) */
  next(b: Battle): number {
    if (b.t >= this.nextT) {
      this.decide(b);
      this.nextT = this.gen >= 2
        ? b.t + BATTLE_AI2.think[this.diff] + this.rng.int(0, BATTLE_AI2.jitter[this.diff])
        : b.t + BATTLE_AI.think[this.diff];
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
        return INF | (this.advance ? GO : this.back ? BACK : 0) | keep;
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
    const gen2 = this.gen >= 2;
    this.back = false;
    /** 이번 판단의 조준 오차 배수 (판본 2 실수: 빗나간 조준) */
    let aimMul = 1;
    let cavRash = false;
    const P = BATTLE_AI2.persona[this.persona];
    if (gen2) {
      const r = Math.trunc((forcePower(my) * 100) / Math.max(1, forcePower(their)));
      this.mood = r < BATTLE_AI2.fallPct ? 'fall' : r > BATTLE_AI2.pushPct ? 'push' : 'even';
      if (BATTLE_AI2.err[this.diff] > 0 && b.t > 120 && this.rng.chance(BATTLE_AI2.err[this.diff])) {
        const k = this.rng.int(0, 2);
        if (k === 0) cavRash = true; // 너무 이른 돌진
        else if (k === 1) {
          // 머뭇거림: 이번 판단은 멈춰 선다
          this.plan = 'inf';
          this.advance = false;
          return;
        } else aimMul = 3;
      }
    }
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
    // 기병: 어려움은 적 보병이 없는 줄로 옮겨 돌아 들어간다 (판본 2 기습형은 보통도)
    const cavIdle = my.cav > 0 && b.lm[me][ICAV] === 0 && mine.every((s) => s.type !== CAV || s.st === ST.hold);
    let flankOk = false;
    if (!easy && cavIdle && their.inf > 0) {
      if (hard || (gen2 && P.flank)) {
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
      let go =
        hard ? their.inf <= my.cav * 2 || !!closeToArt || (their.art > 0 && their.inf <= 3) || (flankOk && (their.art > 0 || b.t > 600))
        : this.diff === 'normal' ? their.inf <= my.cav || !!closeToArt || (flankOk && b.t > 600)
        : b.t > 240 && this.rng.chance(15);
      if (gen2 && !go) {
        // 공격형 · 몰아치기는 기병을 더 쉽게 보낸다, 판단 실수면 너무 일찍
        go = cavRash
          || (!easy && (P.loose || this.mood === 'push') && b.t > 300 && their.inf <= my.cav * (this.mood === 'push' ? 3 : 2));
      }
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
        // 판본 2 쉬움은 조준이 더 서툴다 (×1.5)
        const err = Math.trunc((BATTLE_AI.aimErr[this.diff] * aimMul * (gen2 && easy ? 3 : 2)) / 2);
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
    // 다가갈 거리 (사거리 %): 판본 2 는 성향 · 형세에 따라 (어려움은 성향 차이 절반)
    let range = 85;
    if (gen2) {
      range = hard ? 85 + Math.trunc((P.range - 85) / 2) : P.range;
      if (this.mood === 'push') range = Math.min(range, 65);
      // 버티기는 1분까지 (둘 다 버티면 전투가 시간 끝으로만 끝나니, 그 뒤에는 다시 다가간다)
      if (this.mood === 'fall' && b.t < 3600) {
        // 불리: 다가가지 않고, 보병이 내 포보다 많이 앞서 있으면 포 쪽으로 물러나 모인다 (쉬움은 그냥 버틴다)
        this.advance = false;
        const gun = mine.find((s) => s.type === ART);
        if (!easy && gun && (front - gun.x) * dir > 100 * FP && nearest > Math.trunc((BTL.inf.range * FP * 70) / 100)) this.back = true;
        return;
      }
    }
    this.advance = nearest > Math.trunc((BTL.inf.range * FP * range) / 100);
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
