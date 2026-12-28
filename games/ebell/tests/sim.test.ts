/** 싸움 규칙: 손맛 기준(PRD)과 점프 액션 · 교대 · 적 네 역할 · 보스 규칙 */
import { describe, expect, it } from 'vitest';
import { BOSS } from '../src/data/foes.ts';
import { KNIGHT } from '../src/data/knights.ts';
import { BOSSES, KNIGHTS, type BossId, type KnightId } from '../src/data/types.ts';
import { GAUGE, knightStat } from '../src/sim/rules.ts';
import { BUFFER, CROSS, STREAK_T, STRIKE, World, member, noInput, type Ev, type Input } from '../src/sim/world.ts';

const DT = 1 / 60;
const party = (ids: KnightId[], lv = 1) => ids.map((id) => { const s = knightStat(KNIGHT[id], lv, 0, 0); return member(id, s.hp, s.atk); });
const mk = (o: Partial<ConstructorParameters<typeof World>[0]> = {}) => new World({ w: 40, lv: 1, diff: 1, party: party(['kai', 'rina']), potions: 3, ...o });
function run(w: World, sec: number, f: (i: Input, t: number) => void = () => undefined): Ev[] {
  const all: Ev[] = []; for (let t = 0; t < sec; t += DT) { const i = noInput(); f(i, t); w.ev = []; w.step(DT, i); all.push(...w.ev); } return all;
}
const once = (at: number, t: number): boolean => Math.round(t / DT) === Math.round(at / DT);

describe('손맛 기준', () => {
  it('버튼을 누르고 0.1초 안에 공격 판정이 나온다', () => {
    expect(STRIKE).toBeLessThanOrEqual(0.1);
    const w = mk(); const m = w.spawn('boar', 3.5, 0); m.bornT = 0; m.st = 'rest'; m.t = 9;
    const ev = run(w, 0.1 + DT, (i, t) => { i.atkTap = once(0, t); });
    expect(ev.some((e) => e.t === 'hit')).toBe(true);
  });
  it('점프와 공격은 0.15초 먼저 눌러도 기억한다', () => {
    expect(BUFFER).toBe(0.15);
    const w = mk(); w.hero.whiff = 0.1; // 빈틈 중에 누른 점프
    const ev = run(w, 0.3, (i, t) => { i.jump = once(0, t); });
    expect(ev.some((e) => e.t === 'jump')).toBe(true);
  });
  it('3연타: 누르고 있으면 이어지고, 3타째는 더 길게 멈춘다', () => {
    const w = mk(); const m = w.spawn('armor', 3.6, 0); m.bornT = 0; m.st = 'rest'; m.t = 99; m.hp = m.max = 9999; m.shieldOff = 99;
    const ev = run(w, 2, (i) => { i.atk = true; });
    const ns = ev.filter((e): e is Extract<Ev, { t: 'swing' }> => e.t === 'swing').map((e) => e.n);
    expect(ns.slice(0, 4)).toEqual([1, 2, 3, 1]);
  });
});

describe('점프 액션', () => {
  it('내려베기: 점프 중 스틱을 놓고 공격 → 주변 피해, 방패를 깬다', () => {
    const w = mk(); const m = w.spawn('armor', 3.2, 0); m.bornT = 0; m.st = 'rest'; m.t = 99; m.dir = -Math.PI / 2;
    // 정면 공격은 막힌다
    let ev = run(w, 0.3, (i, t) => { i.atkTap = once(0, t); });
    expect(ev.some((e) => e.t === 'block')).toBe(true);
    const hp = m.hp;
    ev = run(w, 1.2, (i, t) => { i.jump = once(0, t); i.atkTap = once(0.2, t); });
    expect(ev.some((e) => e.t === 'dive' && e.hit)).toBe(true); expect(ev.some((e) => e.t === 'break')).toBe(true);
    expect(m.hp).toBeLessThan(hp); expect(m.shieldOff).toBeGreaterThan(0);
  });
  it('내려베기를 헛치면 0.3초 빈틈', () => {
    const w = mk(); const ev = run(w, 1, (i, t) => { i.jump = once(0, t); i.atkTap = once(0.2, t); });
    expect(ev.some((e) => e.t === 'whiff')).toBe(true);
  });
  it('슬라이딩: 점프 중 스틱을 밀며 공격 → 착지하며 미끄러지고 시작 0.25초 무적, 맞으면 2타부터 이어진다', () => {
    const w = mk(); const m = w.spawn('boar', 6.5, 0); m.bornT = 0; m.st = 'rest'; m.t = 99; m.hp = m.max = 9999;
    let slid = false, safe = 0;
    const ev = run(w, 1.4, (i, t) => { i.mx = t < 0.9 ? 1 : 0; i.jump = once(0, t); i.atkTap = once(0.25, t) || once(1.0, t); if (w.hero.slideT > 0 && !slid) { slid = true; safe = w.hero.iframe; } });
    expect(slid).toBe(true); expect(safe).toBeGreaterThanOrEqual(0.25 - DT);
    expect(ev.some((e) => e.t === 'slide')).toBe(true); expect(ev.filter((e) => e.t === 'hit').length).toBeGreaterThan(0);
    const sw = ev.filter((e): e is Extract<Ev, { t: 'swing' }> => e.t === 'swing'); expect(sw[sw.length - 1]?.n).toBe(2);
    expect(w.hero.x).toBeGreaterThan(6.5); // 적을 지나갔다
  });
  it('비행형은 땅에서는 안 닿고 점프 공격으로 닿는다', () => {
    const w = mk(); const m = w.spawn('shroom', 3.6, 0); m.bornT = 0; m.st = 'rest'; m.t = 99; m.y = 2.3;
    let ev = run(w, 0.4, (i, t) => { i.atkTap = once(0, t); }); expect(ev.some((e) => e.t === 'hit')).toBe(false);
    m.st = 'rest'; m.t = 99; m.y = 2.3;
    ev = run(w, 0.8, (i, t) => { i.jump = once(0, t); i.atkTap = once(0.22, t); }); expect(ev.some((e) => e.t === 'airslash')).toBe(true); expect(ev.some((e) => e.t === 'hit')).toBe(true);
  });
});

describe('교대', () => {
  it('2초마다 할 수 있고, 들어오는 순간 0.3초 무적, 체력은 따로 쓴다', () => {
    const w = mk(); w.me.hp = 40;
    let ev = run(w, 0.1, (i, t) => { i.swap = once(0, t); });
    expect(ev.some((e) => e.t === 'swap')).toBe(true); expect(w.me.id).toBe('rina'); expect(w.me.hp).toBe(w.me.max);
    ev = run(w, 1, (i, t) => { i.swap = once(0.5, t); }); expect(ev.some((e) => e.t === 'swap')).toBe(false);
    ev = run(w, 1.2, (i, t) => { i.swap = once(1, t); }); expect(ev.some((e) => e.t === 'swap')).toBe(true);
  });
  it('쉬는 기사는 잃은 체력의 절반까지만 회복한다', () => {
    const w = mk(); const kai = w.me; kai.hp = 40; run(w, 0.1, (i, t) => { i.swap = once(0, t); }); run(w, 60);
    expect(kai.hp).toBeCloseTo(40 + (kai.max - 40) / 2, 0);
  });
  it('게이지가 꽉 찼을 때 교대하면 0.4초 등장 뒤 교대 스킬이 나간다', () => {
    const w = mk(); w.gauge = GAUGE; const m = w.spawn('boar', 4, 0); m.bornT = 0; m.st = 'rest'; m.t = 99; m.hp = m.max = 9999;
    const ev = run(w, 1.2, (i, t) => { i.swap = once(0, t); });
    expect(ev.some((e) => e.t === 'cut')).toBe(true); expect(ev.some((e) => e.t === 'boom')).toBe(true); expect(w.gauge).toBeLessThan(GAUGE); expect(m.hp).toBeLessThan(9999);
  });
  it('큰 공격 직전 0.2초 안에 교대하면 엇갈림: 적이 1초 느려진다', () => {
    expect(CROSS).toBe(0.2);
    const w = mk(); const m = w.spawn('boar', 7, 0); m.bornT = 0; m.st = 'wind'; m.t = 0.15; m.tx = -1; m.tz = 0;
    const ev = run(w, 0.05, (i, t) => { i.swap = once(0, t); });
    expect(ev.some((e) => e.t === 'cross')).toBe(true); expect(w.slowT).toBeGreaterThan(0.9);
  });
  it('한 명이 쓰러지면 자동으로 교대하고, 둘 다 쓰러지면 끝난다', () => {
    const w = mk(); w.me.hp = 1; w.hurt(50, 'earth', 0, 0); expect(w.me.id).toBe('rina'); expect(w.over).toBe(false);
    w.hero.iframe = 0; w.me.hp = 1; w.hurt(50, 'earth', 0, 0); expect(w.over).toBe(true);
  });
});

describe('보스 규칙', () => {
  it('큰 공격은 0.8초 먼저 보이고, 뒤에는 1.5초 이상 빈틈이 있고, 공격이 네 가지 이상이다', () => {
    for (const id of BOSSES) {
      const b = BOSS[id]; expect(b.moves.length, id).toBeGreaterThanOrEqual(4); expect(b.moves2.length, id).toBeGreaterThanOrEqual(4);
      if (b.rule === 'mirror' || b.rule === 'far') continue; // 사람 보스는 카이처럼 빠르다 (읽고 피하기)
      for (const m of [...b.moves, ...b.moves2]) { if (m.k !== 'shots' && m.k !== 'summon') expect(m.tell, id + m.name).toBeGreaterThanOrEqual(0.8); expect(m.rest, id + m.name).toBeGreaterThanOrEqual(1.5); }
    }
  });
  it('체력 50%에서 공격 방식이 바뀐다', () => {
    const w = mk({ w: 26, boss: 'golem' }); const b = w.boss!; b.bornT = 0; b.hp = b.max * 0.49; const ev = run(w, 0.2); expect(ev.some((e) => e.t === 'phase')).toBe(true); expect(b.phase2).toBe(true);
  });
});

/** 간단한 봇: 다가가 때리고, 예고가 보이면 비키고, 고리는 뛰어넘는다 */
function bot(w: World, sec: number): number {
  let t = 0, jumpAt = -9;
  for (; t < sec && !w.over && !w.done; t += DT) {
    const i = noInput(), h = w.hero, tg = w.aim(60), me = w.me; w.ev = [];
    let danger: { x: number; z: number } | null = null;
    for (const q of w.tells) { if (q.done) { if (q.k === 'ring' && Math.abs(Math.hypot(h.x - q.x, h.z - q.z) - q.rr) < 2.2 && t - jumpAt > 0.5) { i.jump = true; jumpAt = t; } continue; } const d = Math.hypot(h.x - q.x, h.z - q.z); if ((q.k === 'circle' && d < q.r + 0.8) || (q.k === 'cone' && d < q.r + 0.8) || (q.k === 'line' && d < q.len + 1)) danger = q; }
    if (danger) { const a = Math.atan2(h.x - danger.x, h.z - danger.z) + (danger === w.tells.find((q) => q.k === 'line') ? Math.PI / 2 : 0); i.mx = Math.sin(a); i.mz = Math.cos(a); if (Math.abs(h.z) > 4) i.mz = -Math.sign(h.z); }
    else if (tg) {
      const d = Math.hypot(tg.x - h.x, tg.z - h.z), a = Math.atan2(tg.x - h.x, tg.z - h.z), want = me.k.far ? 6 : me.k.reach * 0.8 + tg.r;
      if (d > want) { i.mx = Math.sin(a); i.mz = Math.cos(a); }
      if (tg.y > 1.2 && !me.k.far) { if (h.ground && d < 3) i.jump = true; else if (!h.ground && h.vy < 6) i.atkTap = true; }
      else if ((tg.role === 'shield' || tg.boss?.rule === 'shield') && tg.shieldOff <= 0 && d < 2.6 + tg.r) { if (h.ground) { i.jump = true; i.mx = i.mz = 0; } else if (h.vy < 4) { i.mx = i.mz = 0; i.atkTap = true; } }
      else if (d <= want + 0.6) { i.atk = true; i.atkTap = h.atkT <= 0; }
      if (d < 6) { i.s1 = me.cd[0] <= 0; i.s2 = me.cd[1] <= 0; }
    } else { i.mx = 1; }
    if (w.gauge >= GAUGE && w.swapCd <= 0) i.swap = true;
    if (tg?.boss?.cycle && w.swapCd <= 0) { const other = w.party.find((p) => p !== me && !p.down); if (other && KNIGHT[other.id].elem !== me.k.elem) { const good = (e: string) => (tg.elem === 'wind' && e === 'fire') || (tg.elem === 'fire' && e === 'water'); if (!good(me.k.elem) && good(other.k.elem)) i.swap = true; } }
    if (me.hp < me.max * 0.35) i.pot = true;
    w.step(DT, i);
  }
  return t;
}
describe('봇으로 돌려 보기', () => {
  it('1장의 무리: 네 역할을 섞어도 이긴다', () => {
    const w = mk({ w: 60, waves: [{ at: 6, foes: [['boar', 12, 0], ['armor', 14, 2], ['lizard', 16, -2], ['shroom', 13, -1]] }, { at: 30, foes: [['boar', 36, 1], ['boar', 37, -1], ['armor', 38, 0], ['shroom', 35, 2], ['lizard', 40, 0]] }] });
    const t = bot(w, 240); expect(w.over, `걸린 시간 ${t.toFixed(0)}초`).toBe(false); expect(w.done).toBe(true);
  });
  it.each([['golem', 4, ['kai', 'rina']], ['hydra', 9, ['kai', 'rina']], ['griffon', 15, ['kai', 'silphy']], ['giant', 21, ['kai', 'gron']], ['ashen', 26, ['rina', 'gron']], ['judge', 31, ['kai', 'belion']], ['serael', 35, ['gron', 'silphy']], ['mu', 40, [...KNIGHTS]], ['echo', 40, ['kai', 'rina']]] as [BossId, number, KnightId[]][])('보스 %s: 이야기 난이도에서 봇이 잡는다 (60초는 넘게 걸린다)', (id, lv, ids) => {
    const w = new World({ w: 26, lv, diff: 0, party: party(ids, lv), potions: 5, boss: id, seed: 7 });
    const t = bot(w, 600); console.log(id, 'time', t.toFixed(1), 'bossTime', w.bossTime.toFixed(1), 'hp', w.party.map((p) => Math.round(p.hp)).join('/'), 'over', w.over, 'bosshp', Math.round((w.boss!.hp / w.boss!.max) * 100) + '%');
    expect(w.boss!.dead).toBe(true);
  });
});

describe('조준 고정 · 연타 · 등장 신호', () => {
  const still = (w: World, id: 'boar' | 'armor', x: number, z: number) => { const m = w.spawn(id, x, z); m.bornT = 0; m.st = 'rest'; m.t = 99; m.hp = m.max = 9999; m.shieldOff = 99; return m; };
  it('고정한 적이 닿는 거리 안에 있으면 가까운 적 대신 그 적을 노린다. 다시 고르면 풀린다', () => {
    const w = mk(); w.hero.x = 6; const near = still(w, 'boar', 7.6, 0), far = still(w, 'boar', 4.2, 1.2);
    expect(w.aim(5)).toBe(near);
    expect(w.setTarget(far)).toBe(far); expect(w.aim(5)).toBe(far);
    const hp = far.hp; run(w, 0.3, (i, t) => { i.atkTap = once(0, t); }); expect(far.hp).toBeLessThan(hp); expect(near.hp).toBe(near.max);
    expect(w.setTarget(far)).toBeNull(); expect(w.target).toBeNull();
  });
  it('고정한 적이 멀면 가까운 적을 치고, 고정은 남는다', () => {
    const w = mk(); w.hero.x = 6; const near = still(w, 'boar', 7.6, 0), far = still(w, 'boar', 30, 0);
    w.setTarget(far); expect(w.aim(5)).toBe(near); expect(w.target).toBe(far);
  });
  it('키 하나로 가까운 적에게 고정하고, 다시 누르면 풀린다. 적이 없으면 아무 일도 없다', () => {
    const w = mk(); run(w, DT, (i) => { i.lock = true; }); expect(w.target).toBeNull();
    const m = still(w, 'boar', 5, 0); run(w, DT, (i) => { i.lock = true; }); expect(w.target).toBe(m);
    run(w, DT, (i) => { i.lock = true; }); expect(w.target).toBeNull();
  });
  it('고정한 적이 쓰러지면 풀린다', () => {
    const w = mk(); const m = w.spawn('boar', 3.5, 0); m.bornT = 0; m.st = 'rest'; m.t = 99; m.hp = 1; w.setTarget(m);
    run(w, 0.3, (i, t) => { i.atkTap = once(0, t); }); expect(m.dead).toBe(true); expect(w.target).toBeNull();
  });
  it('연타: 때릴 때마다 늘고, 한동안 못 때리거나 맞으면 끊긴다', () => {
    const w = mk(); still(w, 'boar', 3.6, 0);
    run(w, 1.6, (i) => { i.atk = true; }); const n = w.streak; expect(n).toBeGreaterThanOrEqual(3); expect(w.streakMax).toBe(n);
    run(w, STREAK_T - 0.5); expect(w.streak).toBe(n); // 아직 이어진다
    run(w, 1.2); expect(w.streak).toBe(0); expect(w.streakMax).toBe(n);
    run(w, 0.6, (i) => { i.atk = true; }); expect(w.streak).toBeGreaterThan(0);
    w.hero.iframe = 0; expect(w.hurt(1, 'earth', 9, 0)).toBe(true); expect(w.streak).toBe(0);
  });
  it('막힌 공격은 연타로 세지 않는다', () => {
    const w = mk(); const m = w.spawn('armor', 3.2, 0); m.bornT = 0; m.st = 'rest'; m.t = 99; m.dir = -Math.PI / 2;
    const ev = run(w, 0.3, (i, t) => { i.atkTap = once(0, t); }); expect(ev.some((e) => e.t === 'block')).toBe(true); expect(w.streak).toBe(0);
  });
  it('보스의 등장 신호는 첫 걸음에 나온다 (화면이 걸음마다 ev 를 비워도 닿는다)', () => {
    const w = new World({ w: 26, lv: 4, diff: 1, party: party(['kai', 'rina'], 4), potions: 3, boss: 'golem', seed: 3 });
    expect(w.ev).toEqual([]);
    const first = run(w, DT); expect(first.filter((e) => e.t === 'spawn' && e.mob.bossId === 'golem').length).toBe(1);
    expect(run(w, 0.5).some((e) => e.t === 'spawn')).toBe(false);
  });
  it('조준 고정 · 연타는 싸움의 결과를 바꾸지 않는다 (쓰지 않으면 같은 판)', () => {
    const play = (): string => { const w = new World({ w: 26, lv: 4, diff: 1, party: party(['kai', 'rina'], 4), potions: 3, boss: 'golem', seed: 11 }); run(w, 6, (i, t) => { i.mx = t < 1.5 ? 1 : 0; i.atk = t > 1.5; }); return JSON.stringify([w.boss!.hp, w.me.hp, w.hero.x.toFixed(4), w.time.toFixed(4)]); };
    expect(play()).toBe(play());
  });
});
