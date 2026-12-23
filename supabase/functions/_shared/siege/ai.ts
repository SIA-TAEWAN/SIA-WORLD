/**
 * 시아공성전 AI — 사람과 같은 입력(소환 · 단지 · 북)만 만든다.
 * AI 연습(대전 화면), 밸런스 스크립트, 혼자하기 테스트 봇이 같이 쓴다.
 *
 * 쓰는 법: 매 틱 stepSim 바로 전에 `ai.think(sim)` → 돌려준 입력(틱 = sim.tick)을 그 틱 입력에 더한다.
 * 같은 씨앗 · 같은 판 상태면 같은 입력을 낸다 (AI 난수는 시뮬 난수와 따로). 입력은 기록해서 replay 로 다시 돌릴 수 있다.
 * 요괴 쪽(혼자하기 1편)은 이 AI 가 아니라 sim.ts 의 요괴 지휘가 움직인다.
 */
import { BELL, CASTLE_FRONT_PX, DRUM, FOE, HERO, HEROES, HORN, JAR, MILLI, SUB, type HeroDef } from './data.ts';
import { Rng, mixSeed } from './rng.ts';
import { dirOf, drumReady, energyMax, summonBlock, type Input, type Side, type Sim, type Unit } from './sim.ts';

export type AiLevel = 'easy' | 'normal' | 'hard';
export const AI_LEVELS: readonly AiLevel[] = ['easy', 'normal', 'hard'];

/** 상성 점수 [내 영웅][상대 유닛 종류] (+ 강함, − 약함) — PRD 영웅 표 + 요괴 '잘 듣는 영웅' */
export const MATCHUP: Readonly<Record<string, Readonly<Record<string, number>>>> = (() => {
  const m: Record<string, Record<string, number>> = {};
  for (const a of HEROES) {
    const row: Record<string, number> = {};
    for (const b of HEROES) {
      let v = 0;
      if (a.strong.includes(b.id)) v += 2;
      if (a.weak.includes(b.id)) v -= 2;
      if (b.weak.includes(a.id)) v += 1;
      if (b.strong.includes(a.id)) v -= 1;
      if (b.air && !canHitAir(a)) v -= 2;
      row[b.id] = v;
    }
    for (const f of Object.values(FOE)) {
      let v = f.good.includes(a.id) ? 2 : 0;
      if (f.air && !canHitAir(a)) v -= 2;
      row[f.id] = v;
    }
    m[a.id] = row;
  }
  return m;
})();

function canHitAir(h: HeroDef): boolean {
  return h.hitsAir ?? (h.range >= 100 && !h.splash);
}

interface Tune {
  every: number;
  noise: number;
}
const TUNE: Record<AiLevel, Tune> = {
  easy: { every: 30, noise: 0 },
  normal: { every: 12, noise: 8 },
  hard: { every: 4, noise: 1 },
};

export class SiegeAi {
  readonly side: Side;
  readonly level: AiLevel;
  private rng: Rng;
  private wave = false;

  /** 이 영웅을 더 자주 낸다 (밸런스 스크립트의 '한 영웅 위주 덱') */
  readonly favor: string | null;

  constructor(side: Side, level: AiLevel, seed: number, opts: { favor?: string } = {}) {
    this.side = side;
    this.level = level;
    this.favor = opts.favor ?? null;
    this.rng = new Rng(mixSeed(seed, 100 + side * 7 + AI_LEVELS.indexOf(level)));
  }

  /** 이번 틱에 낼 입력 (없으면 []) */
  think(sim: Sim): Input[] {
    if (sim.over) return [];
    const t = TUNE[this.level];
    if ((sim.tick + this.side * 2) % t.every !== 0) return [];
    switch (this.level) {
      case 'easy':
        return this.easy(sim);
      case 'normal':
        return this.smart(sim, false);
      case 'hard':
        return this.smart(sim, true);
    }
  }

  private input(sim: Sim, kind: Input[2], arg?: number): Input {
    return arg === undefined ? [sim.tick, this.side, kind] : [sim.tick, this.side, kind, arg];
  }

  private ready(sim: Sim): number[] {
    const out: number[] = [];
    for (let i = 0; i < 6; i++) if (!summonBlock(sim, this.side, i)) out.push(i);
    return out;
  }

  private easy(sim: Sim): Input[] {
    const out: Input[] = [];
    const me = this.side;
    if (drumReady(sim, me) && this.wantSkill(sim, false, this.near(sim, 900).n)) out.push(this.input(sim, 'drum'));
    if (sim.jar[me] === 0 && sim.tick > 900 && sim.energy[me] >= 70 * MILLI && this.rng.chance(15)) {
      out.push(this.input(sim, 'jar'));
      return out;
    }
    const ok = this.ready(sim);
    if (ok.length && this.rng.chance(55)) out.push(this.input(sim, 'summon', this.rng.pick(ok)));
    return out;
  }

  /**
   * 성 필살기를 지금 쓸까 (게이지가 찼을 때만 부른다). 천둥 북은 판본 1 과 같은 판단.
   * 얼음 종은 닿는 거리(BELL.range)만 넓혀 같은 기준, 보급 나팔은 기운이 넘치지 않을 때 (어려움은 싸움이 붙었을 때).
   */
  private wantSkill(sim: Sim, hard: boolean, threatN: number): boolean {
    const me = this.side;
    const kind = sim.skill[me];
    if (kind === 'horn') {
      if (sim.energy[me] + HORN.energy * MILLI > energyMax(sim, me)) return false;
      return this.level === 'easy' ? this.rng.chance(30) : !hard || threatN > 0 || sim.tick > 1200;
    }
    const close = this.near(sim, kind === 'bell' ? BELL.range : DRUM.range);
    if (this.level === 'easy') return close.n >= 5;
    if (!hard) return close.n >= 2;
    const castlePct = Math.floor((sim.castle[me] * 100) / sim.castleMax[me]);
    return close.n >= 4 || close.hp >= 700 || (castlePct < 50 && close.n >= 2);
  }

  /** 내 성 앞 reach px 안의 적 수와 체력 합 */
  private near(sim: Sim, reachPx: number): { n: number; hp: number } {
    const me = this.side;
    const front = CASTLE_FRONT_PX[me] * SUB;
    const d = dirOf(me);
    let n = 0;
    let hp = 0;
    for (const u of sim.units) {
      if (u.side === me) continue;
      if ((u.x - front) * d <= reachPx * SUB) {
        n++;
        hp += u.hp;
      }
    }
    return { n, hp };
  }

  private score(sim: Sim, slot: number, mine: readonly Unit[], foes: readonly Unit[]): number {
    const id = sim.decks[this.side][slot];
    const h = HERO[id];
    const row = MATCHUP[id];
    const me = this.side;
    const front = CASTLE_FRONT_PX[me] * SUB;
    const d = dirOf(me);
    let s = 0;
    for (const e of foes) {
      const dist = Math.floor(((e.x - front) * d) / SUB);
      const w = dist < 800 ? 3 : dist < 1600 ? 2 : 1;
      s += (row[e.type] ?? 0) * w;
    }
    let myFront = 0;
    let myBack = 0;
    let antiAir = 0;
    for (const u of mine) {
      const hd = HERO[u.type];
      if (!hd) continue;
      if (hd.role === 'front') myFront += u.type === 'rat' ? 1 : 3;
      else if (hd.role === 'back') myBack += 3;
      else myBack += 1;
      if (canHitAir(hd)) antiAir++;
    }
    const air = foes.filter((e) => e.air).length;
    if (h.role === 'front') s += myFront < 4 ? 8 : myFront <= myBack ? 4 : 0;
    if (h.role === 'back') s += myFront >= 3 && myBack < myFront ? 6 : 1;
    if (h.role === 'flank') s += 3;
    if (air > antiAir && canHitAir(h)) s += 4 * (air - antiAir);
    // 비싼 카드는 조금 덜
    s -= Math.floor(h.cost / 20);
    if (id === this.favor) s += 12;
    return s;
  }

  private smart(sim: Sim, hard: boolean): Input[] {
    const me = this.side;
    const out: Input[] = [];
    const mine: Unit[] = [];
    const foes: Unit[] = [];
    for (const u of sim.units) (u.side === me ? mine : foes).push(u);
    const threat = this.near(sim, 900);

    // 성 필살기 (북 · 종 · 나팔)
    if (drumReady(sim, me) && this.wantSkill(sim, hard, threat.n)) out.push(this.input(sim, 'drum'));

    // 단지
    const lv = sim.jar[me];
    if (lv < JAR.length - 1) {
      const cost = JAR[lv].cost * MILLI;
      const goal = hard
        ? sim.tick < 300 ? 1 : sim.tick < 1200 ? 2 : sim.tick < 2400 ? 3 : 4
        : sim.tick < 900 ? 0 : 1;
      const safe = threat.n <= (hard ? 1 : 0) && sim.tick < 3400;
      if (lv < goal && safe && sim.energy[me] >= cost + (hard ? 0 : 15 * MILLI)) {
        out.push(this.input(sim, 'jar'));
        return out;
      }
    }

    // 소환
    const ok = this.ready(sim);
    if (!ok.length) return out;
    const deck = sim.decks[me];
    const noise = TUNE[this.level].noise;
    let best = -1;
    let bs = -1e9;
    for (let i = 0; i < 6; i++) {
      if (sim.cd[me][i] > 0 || sim.bans[me] === i) continue;
      const v = this.score(sim, i, mine, foes) + (noise ? this.rng.int(0, noise) : 0);
      if (v > bs) {
        bs = v;
        best = i;
      }
    }
    if (best < 0) return out;
    const cost = HERO[deck[best]].cost * MILLI;
    const max = energyMax(sim, me);
    const full = sim.energy[me] >= max - 10 * MILLI;
    // 물결: 위협이 없으면 모았다가(build) 한꺼번에 낸다(release) — 줄줄이 내면 성 앞에서 하나씩 잡힌다
    if (threat.n > 0) this.wave = false;
    else if (!this.wave && sim.energy[me] >= Math.min(Math.floor((max * (hard ? 80 : 60)) / 100), (hard ? 120 : 90) * MILLI + 20 * MILLI * sim.jar[me])) this.wave = true;
    if (this.wave && sim.energy[me] < 30 * MILLI) this.wave = false;
    if (sim.energy[me] >= cost) {
      const building = threat.n === 0 && !this.wave && !full && !sim.overtime && mine.length >= 2;
      if (building) return out;
      out.push(this.input(sim, 'summon', best));
    } else if (full) {
      out.push(this.input(sim, 'summon', ok[0]));
    }
    return out;
  }
}

/** 두 AI(또는 하나 + 사람 입력)를 붙여 판 하나를 끝까지 돌린다 — 밸런스 · 테스트용. 기록된 입력도 돌려준다 */
export function playAi(
  sim: Sim,
  ais: readonly (SiegeAi | null)[],
  step: (sim: Sim, inputs: Input[]) => void,
  extra?: (sim: Sim) => Input[],
): Input[] {
  const log: Input[] = [];
  while (!sim.over) {
    const ins: Input[] = [];
    for (const ai of ais) if (ai) ins.push(...ai.think(sim));
    if (extra) ins.push(...extra(sim));
    for (const i of ins) log.push(i);
    step(sim, ins);
  }
  return log;
}
