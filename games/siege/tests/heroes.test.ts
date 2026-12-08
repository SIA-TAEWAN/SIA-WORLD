import { describe, expect, it } from 'vitest';
import { CASTLE_FRONT_PX, HERO, SUB, toPx, type SimEvent } from '../src/rules.ts';
import { place, pvp, run, until } from './helpers.ts';

type Hit = Extract<SimEvent, { t: 'hit' }>;
const hitsOf = (ev: SimEvent[], pred: (h: Hit) => boolean) => ev.filter((e): e is Hit => e.t === 'hit' && pred(e));

describe('영웅 특수 능력', () => {
  it('쥐: 한 번에 3마리 (소환 테스트에 더해, 처치 현상금은 마리마다)', () => {
    expect(HERO.rat.count).toBe(3);
  });

  it('토끼: 떨어진 곳 주변 땅 유닛에 60 %, 하늘은 안 맞음', () => {
    const sim = pvp();
    const rb = place(sim, 0, 'rabbit', 1000);
    const t1 = place(sim, 1, 'tiger', 1200);
    const t2 = place(sim, 1, 'tiger', 1240);
    const air = place(sim, 1, 'rooster', 1210);
    const ev = run(sim, 12);
    const mine = hitsOf(ev, (h) => h.from === rb.id);
    expect(mine.find((h) => h.id === t1.id)?.dmg).toBe(HERO.rabbit.atk);
    expect(mine.find((h) => h.id === t2.id)?.dmg).toBe(Math.floor((HERO.rabbit.atk * 60) / 100));
    expect(mine.find((h) => h.id === air.id)).toBeUndefined();
  });

  it('용: 사거리 안 일직선 모두 (하늘 포함, 소 근접 방어 무시)', () => {
    const sim = pvp();
    const d = place(sim, 0, 'dragon', 1000);
    const ox = place(sim, 1, 'ox', 1100);
    const tg = place(sim, 1, 'tiger', 1200);
    const rs = place(sim, 1, 'rooster', 1230);
    const ev = run(sim, 15);
    const mine = hitsOf(ev, (h) => h.from === d.id);
    expect(mine.map((h) => h.id).sort()).toEqual([ox.id, tg.id, rs.id].sort());
    expect(mine.every((h) => h.dmg === HERO.dragon.atk && h.kind === 'beam')).toBe(true);
  });

  it('뱀: 독이 시간에 걸쳐 들어가고 2겹까지 쌓인다, 단단한 적일수록 세다', () => {
    const sim = pvp();
    const sn = place(sim, 0, 'snake', 1000);
    const ox = place(sim, 1, 'ox', 1150);
    ox.speed = 0;
    const ev = run(sim, 60);
    const poison = hitsOf(ev, (h) => h.id === ox.id && h.kind === 'poison');
    expect(poison.length).toBeGreaterThan(2);
    const one = 1 + Math.floor((ox.maxHp * 12) / 1000);
    expect(poison[0].dmg).toBe(one);
    expect(Math.max(...poison.map((p) => p.dmg))).toBe(one * 2);
    expect(sim.stats[0].snake.dmgUnits).toBeGreaterThan(poison.length * one);
    void sn;
  });

  it('말: 앞의 소를 지나쳐 뒤의 토끼에게 첫 공격 3배', () => {
    const sim = pvp();
    const h = place(sim, 0, 'horse', 1000);
    const ox = place(sim, 1, 'ox', 1100);
    const rb = place(sim, 1, 'rabbit', 1260);
    rb.speed = 0;
    const first = until(sim, 120, (e) => e.t === 'hit' && e.from === h.id) as Hit | null;
    expect(first).toMatchObject({ id: rb.id, dmg: Math.min(HERO.horse.atk * 3, HERO.rabbit.hp) });
    expect(ox.hp).toBe(ox.maxHp);
    expect(h.dash).toBe(false);
  });

  it('말: 쥐 · 개에 부딪히면 넘어진다 (기절, 돌격 끝)', () => {
    const sim = pvp();
    const h = place(sim, 0, 'horse', 1000);
    place(sim, 1, 'rat', 1060);
    const e = until(sim, 40, (x) => x.t === 'ability' && x.kind === 'trip');
    expect(e).toBeTruthy();
    expect(h.dash).toBe(false);
    expect(h.stun).toBeGreaterThan(30);
  });

  it('양: 주변 아군 치유 · 맞힌 적 감속', () => {
    const sim = pvp();
    const sh = place(sim, 0, 'sheep', 1000);
    const ally = place(sim, 0, 'tiger', 1040);
    ally.hp = 100;
    ally.speed = 0;
    const foe = place(sim, 1, 'tiger', 1130);
    foe.speed = 0;
    const ev = run(sim, 41);
    expect(ev).toContainEqual({ t: 'heal', id: ally.id, amount: HERO.sheep.heal!, x: ally.x });
    expect(hitsOf(ev, (h) => h.from === sh.id && h.id === foe.id).length).toBeGreaterThan(0);
    expect(foe.slow).toBeGreaterThan(0);
  });

  it('원숭이: 앞줄과 맞닿으면 뒤쪽 원거리에게 뛰어들고, 내려앉은 첫 공격이 4배(도약 2 × 원거리 2)', () => {
    const sim = pvp();
    const m = place(sim, 0, 'monkey', 1000);
    place(sim, 1, 'ox', 1040);
    const rb = place(sim, 1, 'rabbit', 1300);
    rb.speed = 0;
    const leap = until(sim, 20, (e) => e.t === 'leap');
    expect(leap).toMatchObject({ t: 'leap', id: m.id, x1: (1300 - 30) * SUB });
    const hit = until(sim, 60, (e) => e.t === 'hit' && e.from === m.id) as Hit | null;
    expect(hit).toMatchObject({ id: rb.id, dmg: Math.min(HERO.monkey.atk * 4, HERO.rabbit.hp) });
  });

  it('원숭이: 머리 위를 지나는 하늘 유닛을 두 배로 친다', () => {
    const sim = pvp();
    const m = place(sim, 0, 'monkey', 1000);
    const r = place(sim, 1, 'rooster', 1100);
    const hit = until(sim, 40, (e) => e.t === 'hit' && e.from === m.id) as Hit | null;
    expect(hit).toMatchObject({ id: r.id, dmg: HERO.monkey.atk * 2 });
  });

  it('닭: 땅 유닛은 지나쳐 성을 직접 쪼아요 (성 피해 50)', () => {
    const sim = pvp();
    place(sim, 0, 'rooster', CASTLE_FRONT_PX[1] - 120);
    const tg = place(sim, 1, 'tiger', CASTLE_FRONT_PX[1] - 60);
    const e = until(sim, 60, (x) => x.t === 'castle');
    expect(e).toMatchObject({ t: 'castle', side: 1, dmg: HERO.rooster.castleAtk });
    expect(tg.hp).toBe(tg.maxHp);
  });

  it('개: 맞힌 적을 밀어내고, 내 성 가까이에서 공격 1.5배', () => {
    const far = pvp();
    const d1 = place(far, 0, 'dog', 1000);
    const t1 = place(far, 1, 'ox', 1030);
    t1.speed = 0;
    const x0 = t1.x;
    const h1 = until(far, 30, (e) => e.t === 'hit' && e.from === d1.id) as Hit | null;
    expect(h1?.dmg).toBe(Math.floor((HERO.dog.atk * 50) / 100)); // 소 근접 방어 50 %
    expect(t1.x - x0).toBe(Math.floor((HERO.dog.knock! * SUB * HERO.ox.weight!) / 100));
    const home = pvp();
    const d2 = place(home, 0, 'dog', 400);
    place(home, 1, 'tiger', 430);
    const h2 = until(home, 30, (e) => e.t === 'hit' && e.from === d2.id) as Hit | null;
    expect(h2?.dmg).toBe(Math.floor((HERO.dog.atk * 3) / 2));
  });

  it('돼지: 영웅과 싸우지 않고 지나쳐 성에 150', () => {
    const sim = pvp();
    const p = place(sim, 0, 'pig', CASTLE_FRONT_PX[1] - 200);
    const ox = place(sim, 1, 'ox', CASTLE_FRONT_PX[1] - 150);
    const e = until(sim, 200, (x) => x.t === 'castle');
    expect(e).toMatchObject({ side: 1, dmg: HERO.pig.castleAtk });
    expect(ox.hp).toBe(ox.maxHp);
    expect(sim.stats[0].pig.dmgCastle).toBe(HERO.pig.castleAtk);
    expect(toPx(p.x)).toBeGreaterThan(toPx(ox.x));
  });

  it('고양이: 가까운 적 가운데 체력이 가장 적은 적(하늘 포함)에게 달려든다', () => {
    const sim = pvp();
    const c = place(sim, 0, 'cat', 1000);
    const ox = place(sim, 1, 'ox', 1030);
    const r = place(sim, 1, 'rooster', 1150);
    r.hp = 20;
    const hit = until(sim, 60, (e) => e.t === 'hit' && e.from === c.id) as Hit | null;
    expect(hit?.id).toBe(r.id);
    expect(ox.hp).toBe(ox.maxHp);
  });

  it('호랑이: 바로 옆 적까지 절반 피해', () => {
    const sim = pvp();
    const t = place(sim, 0, 'tiger', 1000);
    const a = place(sim, 1, 'rat', 1030);
    const b = place(sim, 1, 'rat', 1050);
    a.speed = 0;
    b.speed = 0;
    const ev = run(sim, 10);
    const mine = hitsOf(ev, (h) => h.from === t.id);
    expect(mine.find((h) => h.id === a.id)?.dmg).toBe(HERO.tiger.atk);
    expect(mine.find((h) => h.id === b.id)?.dmg).toBe(Math.floor(HERO.tiger.atk / 2));
  });
});

describe('요괴 특수', () => {
  it('해골 병사는 한 번 되살아나고, 수문장은 방패로 피해를 줄인다 (광선은 그대로)', () => {
    const sim = pvp();
    const sk = place(sim, 1, 'skeleton', 1000);
    sk.hp = 1;
    place(sim, 0, 'tiger', 980);
    const rev = until(sim, 30, (e) => e.t === 'revive');
    expect(rev).toMatchObject({ id: sk.id });
    expect(sk.hp).toBe(Math.floor(sk.maxHp / 2));

    const s2 = pvp();
    const g = place(s2, 1, 'guard', 1100);
    g.speed = 0;
    const tg = place(s2, 0, 'tiger', 1070);
    const dr = place(s2, 0, 'dragon', 900);
    const ev = run(s2, 20);
    expect(hitsOf(ev, (h) => h.from === tg.id && h.id === g.id)[0]?.dmg).toBe(Math.floor((HERO.tiger.atk * 60) / 100));
    expect(hitsOf(ev, (h) => h.from === dr.id && h.id === g.id)[0]?.dmg).toBe(HERO.dragon.atk);
  });

  it('원혼은 무적 주기에 맞지 않는다, 여우불은 하늘', () => {
    const sim = pvp();
    const sp = place(sim, 1, 'spirit', 1500);
    let hidden = 0;
    for (let i = 0; i < 100; i++) {
      run(sim, 1);
      if (sp.hidden) hidden++;
    }
    expect(hidden).toBeGreaterThan(30);
    expect(place(sim, 1, 'fox', 1500).air).toBe(true);
  });
});
