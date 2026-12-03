import { describe, expect, it } from 'vitest';
import {
  ART, AUTO_BIT, BTL, BattleAi, CAV, GO, INF, LogWriter, MapAi, RETREAT, Solo, createBattle, mixSeed, playBattleLog, stepBattle, verifySolo, WAR_RULES,
  type SoloAct, type SoloSetup,
} from '../src/rules.ts';
import { AUTO_AIM_ERR, AutoAi, Pilot, RemoteSeat, playerAi } from '../src/ui/pilot.ts';
import { autoplay } from './helpers.ts';
import { UP as UP_, VOLLEY as VOLLEY_ } from '../src/rules.ts';

const BASE = { inf: 6, cav: 3, art: 1 };

describe('전투 안 🤖 자동 (Pilot)', () => {
  it('자동이 켜진 동안은 자동 AI 입력이 그대로 기록되고, 끄면 내 입력 · 다시 켜면 AI — 기록으로 다시 돌리면 같은 결과', () => {
    for (const seed of [1, 7, 23]) {
      const cfg = { seed, terrain: 'field' as const, forces: [BASE, BASE] as [typeof BASE, typeof BASE], defender: 1 as const };
      const b = createBattle(cfg);
      const enemy = new BattleAi(1, 'hard', mixSeed(seed, 1));
      const pilot = new Pilot(0, seed);
      const twin = playerAi(0, seed);
      expect(pilot.auto).toBe(true);
      const w = new LogWriter();
      const used: number[] = [];
      while (!b.result) {
        if (b.t === 300) pilot.auto = false; // 자동 끄기
        if (b.t === 900) pilot.auto = true; // 다시 켜기
        const manual = b.t < 600 ? INF | GO : CAV | GO;
        const mine = pilot.bits(b, manual);
        // 처음 300틱은 같은 씨앗 자동 AI 와 똑같다
        if (b.t < 300) expect(mine).toBe(twin.next(b) | AUTO_BIT);
        else if (b.t < 900) expect(mine).toBe(manual);
        used.push(mine);
        w.push(mine);
        stepBattle(b, mine, enemy.next(b));
      }
      expect(used.slice(300, 900).every((x) => x === INF + GO || x === CAV + GO)).toBe(true);
      // war-finish 와 같은 다시 돌리기 (자동을 몰라도 기록만으로)
      const r = playBattleLog(cfg, new BattleAi(1, 'hard', mixSeed(seed, 1)), w.toString());
      expect(r).toEqual(b.result);
    }
  });

  it('자동은 스스로 후퇴하지 않는다 (후퇴는 사람이 누를 때만, 자동 중에도 된다)', () => {
    const cfg = { seed: 5, terrain: 'field' as const, forces: [{ inf: 2, cav: 0, art: 0 }, { inf: 12, cav: 6, art: 3 }] as [typeof BASE, typeof BASE], defender: 1 as const };
    const b = createBattle(cfg);
    const enemy = new BattleAi(1, 'hard', 9);
    const pilot = new Pilot(0, 5);
    while (!b.result) {
      const mine = pilot.bits(b, 0);
      expect(mine & RETREAT).toBe(0);
      stepBattle(b, mine, enemy.next(b));
    }
    expect(b.result.why).not.toBe('retreat');
    const b2 = createBattle(cfg);
    const p2 = new Pilot(0, 5);
    for (let i = 0; i < 120; i++) stepBattle(b2, p2.bits(b2, 0), 0);
    stepBattle(b2, p2.bits(b2, 0, true), 0);
    expect(b2.result).toMatchObject({ winner: 1, why: 'retreat' });
  });

  it("혼자 하기: 전투를 늘 ['b', 1, 기록] 으로 (자동 켜짐 · 중간에 끔) 한 판은 war-finish 검사(verifySolo)로 같은 결과", () => {
    for (const seed of [3, 12]) {
      const setup: SoloSetup = { seed, difficulty: 'normal', side: seed % 2 === 0 ? 0 : 1 };
      const g = new Solo(setup);
      const me = new MapAi(setup.side, 'hard', mixSeed(seed, 9));
      let n = 0;
      while (!g.over) {
        const p = g.waiting!;
        let a: SoloAct;
        if (p.k === 'orders') {
          const o = me.nextOrder(g.s);
          a = o.t === 'move' ? ['m', o.army, o.to] : o.t === 'merge' ? ['g', o.a, o.b] : o.t === 'split' ? ['s', o.army, o.f.inf, o.f.cav, o.f.art] : ['e'];
        } else if (p.k === 'battle') {
          const cfg = g.battleConfig();
          const b = createBattle(cfg);
          const enemy = g.battleAi();
          const pilot = new Pilot(0, cfg.seed);
          const off = n++ % 2 === 1; // 둘에 하나는 중간에 자동을 끈다
          const w = new LogWriter();
          while (!b.result) {
            if (off && b.t === 240) pilot.auto = false;
            const bits = pilot.bits(b, INF | GO);
            w.push(bits);
            stepBattle(b, bits, enemy.next(b));
          }
          a = ['b', 1, w.toString()];
        } else if (p.k === 'raid') a = ['r', 0];
        else a = [p.k === 'fort' ? 'f' : 't', ''];
        g.act(a);
      }
      expect(g.acts.some((a) => a[0] === 'b')).toBe(true);
      expect(g.acts.every((a) => a[0] !== 'b' || a[1] === 1)).toBe(true);
      expect(verifySolo(setup, { rules: WAR_RULES, log: g.acts })).toEqual(g.result());
    }
  });

  it("옛 기록의 ['b', 0] (계산 자동 전투) 은 그대로 다시 돌려진다 (저장된 판 · 옛 기록)", () => {
    const setup: SoloSetup = { seed: 4, difficulty: 'easy', side: 0 };
    const { game: g } = autoplay(setup, { battles: 'auto', actions: false });
    expect(g.acts.some((a) => a[0] === 'b' && a[1] === 0)).toBe(true);
    expect(verifySolo(setup, { rules: WAR_RULES, log: g.acts })).toEqual(g.result());
    // 저장된 판 이어하기 = 앞부분을 새 Solo 에 다시 넣기 (옛 ['b',0] 이 섞여도)
    const half = g.acts.slice(0, Math.floor(g.acts.length / 2));
    const again = new Solo(setup);
    for (const a of half) again.act(a);
    expect(again.acts).toEqual(half);
  });
});

describe('자동 AI (AutoAi) 가 가만히 서 있지 않고 싸운다', () => {
  const ALONE = (inf: number, cav: number, art: number) => ({ inf, cav, art });
  it('기병만 · 포만 남아도 돌진 · 사격을 한다', () => {
    for (const [mine, sel] of [[ALONE(0, 3, 0), CAV], [ALONE(0, 0, 1), 2]] as const) {
      const b = createBattle({ seed: 3, terrain: 'field', forces: [mine, BASE], defender: 1 });
      const ai = playerAi(0, 3);
      const enemy = new BattleAi(1, 'normal', 9);
      let acted = false;
      while (!b.result && b.t < 20 * 60) {
        const v = ai.next(b);
        if ((v & 3) === sel && v & GO) acted = true;
        stepBattle(b, v, enemy.next(b));
      }
      expect(acted).toBe(true);
    }
  });
  it('무너진 다리 앞에서 걷기만 하지 않고 서서 쏜다 · 보병이 없으면 기병은 적이 쏘지 않아도 돌진한다', () => {
    const b = createBattle({ seed: 4, terrain: 'river', forces: [ALONE(4, 0, 0), ALONE(0, 0, 1)], defender: 1 });
    b.bridge = 0;
    const ai = playerAi(0, 4);
    let held = 0;
    for (let i = 0; i < 20 * 60 && !b.result; i++) {
      const v = ai.next(b);
      if (b.t > 10 * 60 && !(v & GO)) held++;
      stepBattle(b, v, 0);
    }
    expect(held).toBeGreaterThan(9 * 60);
    // 적 보병이 멀리 서서 쏘지 않는다 (사거리 밖) — 그래도 내 기병만 남았으면 돌진
    const c = createBattle({ seed: 2, terrain: 'field', forces: [ALONE(0, 3, 0), ALONE(6, 0, 0)], defender: 1 });
    const ca = playerAi(0, 2);
    let charged = false;
    for (let i = 0; i < 60 && !charged; i++) {
      const v = ca.next(c);
      if ((v & 3) === CAV && v & GO) charged = true;
      stepBattle(c, v, 0);
    }
    expect(charged).toBe(true);
  });
  it('서툶 없는 AutoAi(잘하는 사람 흉내)는 어려움을 대체로 이기고, 부관(자동, 벌칙 포함)은 보통을 절반 넘게 · 어려움에는 대체로 진다', () => {
    const play = (seed: number, mk: () => (b: ReturnType<typeof createBattle>) => number, d: 'normal' | 'hard') => {
      const b = createBattle({ seed, terrain: 'field', forces: [BASE, BASE], defender: (seed % 2) as 0 | 1 });
      const me = mk();
      const enemy = new BattleAi(1, d, mixSeed(seed, 1));
      while (!b.result) stepBattle(b, me(b), enemy.next(b));
      return b.result.winner === 0;
    };
    let sharp = 0;
    let autoN = 0;
    let autoH = 0;
    for (let seed = 1; seed <= 12; seed++) {
      if (play(seed, () => { const a = new AutoAi(0, seed, true); return (b) => a.next(b); }, 'hard')) sharp++;
      if (play(seed, () => { const p = new Pilot(0, seed); return (b) => p.bits(b, 0); }, 'normal')) autoN++;
      if (play(seed, () => { const p = new Pilot(0, seed); return (b) => p.bits(b, 0); }, 'hard')) autoH++;
    }
    expect(sharp).toBeGreaterThanOrEqual(7);
    expect(autoN).toBeGreaterThanOrEqual(6);
    expect(autoH).toBeLessThan(6);
  });
  it('부관 조준 오차는 씨앗으로 정해지고 ±AUTO_AIM_ERR 안, 포탄 줄은 늘 함께 보낸다', () => {
    const run = (seed: number) => {
      const b = createBattle({ seed, terrain: 'field', forces: [BASE, BASE], defender: 1 });
      const a = new AutoAi(0, seed);
      const enemy = new BattleAi(1, 'normal', 3);
      const out: number[] = [];
      while (!b.result && b.t < 1500) {
        const v = a.next(b);
        expect(v >> 11).toBeGreaterThanOrEqual(1);
        out.push(v);
        stepBattle(b, v, enemy.next(b));
      }
      return out;
    };
    expect(run(4)).toEqual(run(4));
    expect(AUTO_AIM_ERR).toBe(4);
    expect(ART).toBe(2);
    expect(BTL.art.angMin).toBeLessThan(BTL.art.angMax);
  });
});

describe('1:1 방장의 상대 자리 (RemoteSeat)', () => {
  it('손으로 조종하던 손님이 사라지면 받은 입력을 버리고 자동 — 돌아와서 새 in 이 올 때까지 자동, 늦게 온 옛 in 은 버린다', () => {
    const cfg = { seed: 5, terrain: 'field' as const, forces: [BASE, BASE] as [typeof BASE, typeof BASE], defender: 1 as const };
    const b = createBattle(cfg);
    const seat = new RemoteSeat(1, cfg.seed);
    const twin = playerAi(1, cfg.seed);
    const stale = CAV | GO;
    seat.present(true);
    seat.receive(stale, false); // 손님이 자동을 끄고 기병 돌진
    expect(seat.bits(b)).toBe(stale);
    // 새로고침: 방에서 사라진다 → 자동 AI (예전 버튼 입력을 쓰지 않는다)
    seat.present(false);
    expect(seat.auto).toBe(true);
    expect(seat.input).toBe(0);
    seat.receive(stale, false); // 사라진 동안 늦게 온 옛 입력
    expect(seat.bits(b)).toBe((twin.next(b) & ~RETREAT) | AUTO_BIT);
    // 돌아왔다: 새 in 이 오기 전까지 자동
    seat.present(true);
    expect(seat.bits(b)).toBe((twin.next(b) & ~RETREAT) | AUTO_BIT);
    // 새 in (돌아온 화면은 처음 자동 켜짐 → 끄고 보병 전진)
    seat.receive(INF | GO, false);
    expect(seat.bits(b)).toBe(INF | GO);
    // 자동이어도 후퇴는 손님이 누른 그대로
    seat.receive(RETREAT, true);
    expect(seat.bits(b) & RETREAT).toBe(RETREAT);
  });
  it('손님이 빨리 눌렀다 뗀 줄 옮기기 · 일제 사격은 방장 틱 사이에 와도 한 틱은 들어간다', () => {
    const b = createBattle({ seed: 2, terrain: 'field', forces: [BASE, BASE], defender: 1 });
    const seat = new RemoteSeat(1, 2);
    seat.present(true);
    seat.receive(INF | UP_ | VOLLEY_, false);
    seat.receive(INF, false); // 같은 방장 틱 안에 뗌
    expect(seat.bits(b)).toBe(INF | UP_ | VOLLEY_);
    expect(seat.bits(b)).toBe(INF);
  });
});
