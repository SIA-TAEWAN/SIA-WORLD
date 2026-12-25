import { describe, expect, it } from 'vitest';
import { AR, AR_SHOP, arDelta, arOpen, arTickets, botLevel, botName, botTeam, cleanAr, cleanSpec, defDelta, isWeak, pickOpps, refPower, softReset, teamPower, tierOf, weekReward, type ArCtx } from '../../../supabase/functions/_shared/hsummon/arena.ts';
import { autoPlay } from '../../../supabase/functions/_shared/hsummon/battle.ts';
import { CHAR, CHARS, DAY_MS, K, dayOf, weekOf } from '../../../supabase/functions/_shared/hsummon/data.ts';
import { Rng } from '../../../supabase/functions/_shared/hsummon/rng.ts';
import { ACH, RuleError, cleanState, dots, fightOf, newState, runAction, type ActionId, type HsState } from '../../../supabase/functions/_shared/hsummon/rules.ts';

const T0 = Date.UTC(2026, 11, 24, 3, 0, 0); // 목요일 정오(한국)
const UID = (n: number): string => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');

/** 서버 흉내: ar 를 주면 ctx.ar 로 넘긴다 (rating 은 한 판 뒤 규칙이 돌려준 만큼 더해 준다 — SQL 이 하는 일) */
function world(opt: { server?: boolean; seed?: number; lv?: number } = {}) {
  const rng = new Rng(opt.seed ?? 1);
  let s: HsState = newState(T0);
  let now = T0;
  const srv: ArCtx | undefined = opt.server ? { on: true, rating: null, log: [] } : undefined;
  const act = (a: ActionId, ...args: unknown[]) => {
    const copy = JSON.parse(JSON.stringify(s)) as HsState;
    const r = runAction(copy, a, args, { now, rnd: () => rng.next(), sia: 0, inbox: [], ev: null, ar: srv ? { ...srv } : undefined });
    s = r.state;
    if (srv && r.ar) srv.rating = Math.max(0, (srv.rating ?? AR.start) + r.ar.f.d);
    if (srv) { srv.pool = undefined; srv.rank = undefined; }
    return r;
  };
  act('starter', 'k_fire');
  // 2-10 까지 깬 것으로, 팀은 넉넉히 키운 넷
  s.stars = s.stars.map((x, i) => (i < AR.open ? 3 : x));
  const lv = opt.lv ?? 40;
  s.chars = ['k_fire', 'k_water', 'k_wind', 'k_earth', 'k_light'].map((c, i) => ({ u: 100 + i, c, st: lv > 60 ? 4 : 3, lv, tr: 0, lk: 0, g: [0, 0, 0] }));
  s.nid = 200;
  s.team = [100, 101, 102, 103];
  return {
    act, srv, get s() { return s; }, set s(v: HsState) { s = v; }, get now() { return now; }, set now(v: number) { now = v; },
    skip: (ms: number) => { now += ms; },
    /** 지금 run 을 자동 전투로 끝낸다 */
    fight: () => { const run = s.run!; const f = fightOf(run); return act('finish', autoPlay(run.my, f.waves, run.seed, {}).inputs); },
  };
}
const err = (f: () => unknown): string => { try { f(); } catch (e) { if (e instanceof RuleError) return e.message; throw e; } return ''; };
const weakTeam = [{ c: 'm_slime', st: 1, lv: 1 }];
const strongTeam = ['k_fire', 'k_water', 'k_wind', 'k_earth'].map((c) => ({ c, st: 4, lv: 80, tr: 5, gear: [['w_l1', 5], ['a_l2', 5], ['x_l1', 5]] }));

describe('아레나 숫자', () => {
  it('티어: 브론즈 0 · 실버 1100 · 골드 1300 · 플래티넘 1500 · 다이아 1700 · 마스터 1900', () => {
    expect(AR.tiers.map((t) => t.min)).toEqual([0, 1100, 1300, 1500, 1700, 1900]);
    expect([0, 999, 1099, 1100, 1299, 1300, 1500, 1700, 1899, 1900, 9999].map(tierOf)).toEqual([0, 0, 0, 1, 1, 2, 3, 4, 4, 5, 5]);
    expect(AR.tierDia.length).toBe(AR.tiers.length);
    expect(AR.weekR.length).toBe(AR.tiers.length);
  });
  it('점수: 높은 상대를 이기면 더 오르고 지면 덜 내린다 · 낮은 상대는 반대', () => {
    expect(arDelta(1000, 1200)).toEqual({ win: 28, lose: -8 });
    expect(arDelta(1000, 1150)).toEqual({ win: 28, lose: -8 });
    expect(arDelta(1000, 1149)).toEqual({ win: 24, lose: -10 });
    expect(arDelta(1000, 1050)).toEqual({ win: 24, lose: -10 });
    expect(arDelta(1000, 1049)).toEqual({ win: 20, lose: -12 });
    expect(arDelta(1000, 1000)).toEqual({ win: 20, lose: -12 });
    expect(arDelta(1000, 951)).toEqual({ win: 20, lose: -12 });
    expect(arDelta(1000, 950)).toEqual({ win: 16, lose: -14 });
    expect(arDelta(1000, 851)).toEqual({ win: 16, lose: -14 });
    expect(arDelta(1000, 850)).toEqual({ win: 12, lose: -16 });
    expect(arDelta(1000, 0)).toEqual({ win: 12, lose: -16 });
    // 한 판에 바뀌는 점수는 SQL 이 받아 주는 범위(±40) 안이고, 0 아래로 내려가지 않는다
    for (const r of AR.delta) { expect(r[1]).toBeLessThanOrEqual(40); expect(r[2]).toBeLessThanOrEqual(40); }
    expect(arDelta(5, 5).lose).toBe(-5);
    expect(arDelta(0, 0).lose).toBe(-0);
  });
  it('약한 방어를 이기면 +5 뿐 · 방어자는 공격자가 얻은 점수의 1/4 만큼만 잃는다 (최대 −7)', () => {
    expect(arDelta(1000, 1200, true).win).toBe(AR.weakGain);
    expect(arDelta(1000, 1200, true).lose).toBe(-8);
    expect(defDelta(28)).toBe(-7);
    expect(defDelta(20)).toBe(-5);
    expect(defDelta(5)).toBe(-1);
    expect(Math.abs(defDelta(28))).toBeLessThanOrEqual(10);
    expect(AR.defDayCap).toBe(15);
  });
  it('정산 뒤 점수: 1300 을 넘는 만큼은 절반', () => {
    expect([0, 900, 1300, 1301, 1500, 1901, 2500].map(softReset)).toEqual([0, 900, 1300, 1300, 1400, 1600, 1900]);
  });
  it('주간 보상: 티어 + 순위 — 한 주에 받는 양이 정해진 선을 넘지 않는다', () => {
    expect(weekReward(0, 0)).toEqual({ dia: 20 });
    expect(weekReward(2, 0)).toEqual({ dia: 60, tc: 1 });
    expect(weekReward(5, 1)).toEqual({ dia: 350, tc: 5 });
    expect(weekReward(5, 3)).toEqual({ dia: 250, tc: 5 });
    expect(weekReward(3, 10)).toEqual({ dia: 130, tc: 2 });
    expect(weekReward(3, 11)).toEqual({ dia: 80, tc: 2 });
    expect(weekReward(99, 0)).toEqual(weekReward(5, 0));
  });
  it('수입: 골드 티어 무과금이 한 달에 아레나로 얻는 것은 다이아로 쳐서 기존 무료 수입(약 4,800)의 3분의 1 을 넘지 않는다', () => {
    const val = (r: { dia?: number; tc?: number; tg?: number }): number => (r.dia ?? 0) + (r.tc ?? 0) * K.pullC + (r.tg ?? 0) * K.pullG;
    const weekSteps = AR.week.reduce((a, x) => a + val(x.r), 0);
    const settle = val(weekReward(2, 0));
    // 코인: 하루 5판 가운데 3승 2패 + 첫 승리, 주간 미션 코인 → 주마다 뽑기권으로 바꾼다 (상점의 뽑기권 재고가 상한)
    const coins = 7 * (3 * (AR.winAc + 2 * AR.tierAc) + 2 * AR.loseAc + AR.firstAc) + AR.week.reduce((a, x) => a + x.ac, 0);
    const tix = AR_SHOP.filter((x) => x.per === 'w' && (x.r.tc || x.r.tg));
    let left = coins, shop = 0;
    for (const it of tix) for (let i = 0; i < it.max && left >= it.cost; i++) { left -= it.cost; shop += val(it.r); }
    const month = 4 * (weekSteps + settle + shop);
    console.log('아레나 월 수입(골드 티어, 다이아 환산):', month, '= 4 × (주간 미션', weekSteps, '+ 정산', settle, '+ 상점', shop, ') · 주 코인', coins);
    expect(month).toBeGreaterThan(600);
    expect(month).toBeLessThanOrEqual(1600);
  });
  it('상점: 물건마다 값 · 한도가 있고 주마다 · 시즌마다 다시 찬다', () => {
    expect(new Set(AR_SHOP.map((x) => x.id)).size).toBe(AR_SHOP.length);
    for (const it of AR_SHOP) { expect(it.cost).toBeGreaterThan(0); expect(it.max).toBeGreaterThan(0); expect(['w', 's']).toContain(it.per); }
    expect(AR_SHOP.filter((x) => x.per === 's').map((x) => x.id)).toEqual(['hsel', 'pick']);
  });
});

describe('연습 상대', () => {
  it('같은 씨앗 · 점수면 늘 같은 팀 · 같은 이름', () => {
    for (const r of [800, 1000, 1400, 2000]) expect(botTeam(123, r)).toEqual(botTeam(123, r));
    expect(botName(99)).toBe(botName(99));
    expect(botTeam(1, 1000)).not.toEqual(botTeam(2, 1000));
  });
  it('팀은 서로 다른 캐릭터 넷, 모두 도감에 있는 캐릭터 (수를 박아 두지 않는다)', () => {
    for (let seed = 1; seed <= 200; seed++) for (const r of [700, 1000, 1200, 1400, 1600, 1800, 2000, 2400]) {
      const t = botTeam(seed, r);
      expect(t.length).toBe(K.team);
      expect(new Set(t.map((x) => x.c)).size).toBe(K.team);
      for (const x of t) {
        expect(CHAR[x.c]).toBeTruthy();
        expect(x.lv).toBeGreaterThanOrEqual(1); expect(x.lv).toBeLessThanOrEqual(K.lvCap[3]);
        expect(x.lv).toBeLessThanOrEqual(K.lvCap[x.st! - 1]);
        expect(cleanSpec(x)).toEqual(x);
      }
    }
    expect(CHARS.length).toBeGreaterThan(K.team);
  });
  it('점수가 높을수록 세다', () => {
    expect(botLevel(1000)).toBe(18);
    expect(botLevel(1900)).toBe(80);
    expect(botLevel(100)).toBe(5);
    const pw = [800, 1000, 1200, 1400, 1600, 1800, 2000, 2200].map(refPower);
    for (let i = 1; i < pw.length; i++) expect(pw[i]).toBeGreaterThan(pw[i - 1]);
  });
  it('이름은 꾸밈말 + 직업 — 사람 이름 흉내가 아니다', () => {
    for (let i = 0; i < 50; i++) expect(botName(i * 7919)).toMatch(/^.+ .+$/);
  });
});

describe('상대 고르기', () => {
  const rnd = () => { const g = new Rng(5); return () => g.next(); };
  const P = (id: number, r: number, team: unknown = strongTeam) => ({ id: UID(id), n: '사람' + id, r, pw: 1, team });
  it('후보가 없으면 연습 상대 셋: 조금 낮은 · 비슷한 · 조금 높은', () => {
    const o = pickOpps(1200, [], [], rnd());
    expect(o.length).toBe(3);
    expect(o.every((x) => x.bot === 1 && x.id.startsWith('bot:'))).toBe(true);
    expect(o[0].r).toBeLessThan(1200 - AR.near);
    expect(Math.abs(o[1].r - 1200)).toBeLessThanOrEqual(AR.near);
    expect(o[2].r).toBeGreaterThan(1200 + AR.near);
    for (const x of o) expect(Math.abs(x.r - 1200)).toBeLessThanOrEqual(AR.far);
    expect(new Set(o.map((x) => x.id)).size).toBe(3);
  });
  it('그 점수대의 사람이 있으면 사람을 쓴다 · 범위 밖의 사람은 쓰지 않는다', () => {
    const o = pickOpps(1200, [P(1, 1100), P(2, 1210), P(3, 1300), P(4, 1500), P(5, 900)], [], rnd());
    expect(o.map((x) => x.id)).toEqual([UID(1), UID(2), UID(3)]);
    expect(o.every((x) => x.bot === 0 && x.done === 0)).toBe(true);
    // 전투력은 서버가 준 값이 아니라 팀에서 다시 센다
    expect(o[0].pw).toBe(teamPower(o[0].team));
    const far = pickOpps(1200, [P(4, 1500), P(5, 900)], [], rnd());
    expect(far.every((x) => x.bot === 1)).toBe(true);
  });
  it('오늘 이미 싸운 사람은 나오지 않는다 · 같은 사람이 두 자리에 나오지 않는다', () => {
    const o = pickOpps(1200, [P(1, 1100), P(2, 1210)], [UID(1)], rnd());
    expect(o[0].bot).toBe(1);
    expect(o[1].id).toBe(UID(2));
    const dup = pickOpps(1200, [P(2, 1210), P(2, 1210)], [], rnd());
    expect(dup.filter((x) => x.id === UID(2)).length).toBe(1);
  });
  it('이상한 후보는 버린다: 모르는 캐릭터 · 빈 팀 · 연습 상대인 척 · 범위 밖의 수', () => {
    const bad = [P(1, 1200, [{ c: 'nope', st: 1, lv: 1 }]), P(2, 1200, []), { id: 'bot:1', n: 'x', r: 1200, team: strongTeam }, null, 5];
    expect(pickOpps(1200, bad, [], rnd()).every((x) => x.bot === 1)).toBe(true);
    const o = pickOpps(1200, [P(3, 1200, [{ c: 'k_fire', st: 9, lv: 9999, tr: 99, hpM: 9999, atkM: 9999, ex: [{ k: 'rage' }], gear: [['w_l1', 99], ['nope', 1]] }])], [], rnd());
    expect(o[1].team).toEqual([{ c: 'k_fire', st: 4, lv: K.lvCap[3], tr: K.maxTr, gear: [['w_l1', K.maxPlus]], dex: 0 }]);
  });
  it('후보가 아닌 것이 와도 멈추지 않는다', () => {
    for (const pool of [undefined, null, 'x', 7, {}, [[]]]) expect(pickOpps(1000, pool, [], rnd()).length).toBe(3);
  });
});

describe('아레나 진행 (테스트 모드: 서버 자료 없음)', () => {
  it('2-10 을 깨기 전에는 잠겨 있다', () => {
    const w = world();
    w.s = { ...w.s, stars: w.s.stars.map(() => 0) };
    expect(arOpen(w.s)).toBe(false);
    expect(err(() => w.act('arFind'))).toBe('locked');
    expect(err(() => w.act('start', 'arena', 0))).toBe('locked');
  });
  it('처음 들어가면 방어 팀(지금 팀)이 올라가고 상대 셋이 생긴다', () => {
    const w = world();
    expect(w.s.ar.on).toBe(0);
    expect(w.s.ar.snap).toEqual([]);
    w.act('arFind');
    expect(w.s.ar.on).toBe(1);
    expect(w.s.ar.opp.length).toBe(3);
    expect(w.s.ar.snap.map((x) => x.c)).toEqual(['k_fire', 'k_water', 'k_wind', 'k_earth']);
    expect(w.s.ar.pw).toBe(teamPower(w.s.ar.snap));
    expect(w.s.ar.r).toBe(AR.start);
  });
  it('다시 들어가도 목록은 그대로 · 새로 고침은 하루 5번', () => {
    const w = world();
    w.act('arFind');
    const ids = w.s.ar.opp.map((x) => x.id);
    w.act('arFind');
    expect(w.s.ar.opp.map((x) => x.id)).toEqual(ids);
    for (let i = 0; i < AR.refresh; i++) w.act('arFind', 1);
    expect(w.s.ar.rf).toBe(AR.refresh);
    expect(w.s.ar.opp.map((x) => x.id)).not.toEqual(ids);
    expect(err(() => w.act('arFind', 1))).toBe('no entry');
    w.skip(DAY_MS);
    w.act('arFind');
    expect(w.s.ar.rf).toBe(0);
  });
  it('이기면 점수 · 코인 · 골드가 오르고, 같은 상대와는 그날 다시 못 싸운다', () => {
    const w = world({ lv: 80 });
    w.act('arFind');
    const gold = w.s.gold;
    w.act('start', 'arena', 0);
    expect(w.s.run!.k).toBe('arena');
    expect(arTickets(w.s)).toBe(AR.free - 1);
    expect(w.s.run!.my.every((x) => x!.atkM === AR.atk)).toBe(true);
    expect(w.s.run!.foe!.every((x) => x.atkM === AR.atk && x.pas === true)).toBe(true);
    const r = w.fight();
    const a = r.out.arena as { win: boolean; d: number; r0: number; r1: number; ac: number; first: boolean };
    expect(a.win).toBe(true);
    expect(a.d).toBeGreaterThan(0);
    expect(w.s.ar.r).toBe(AR.start + a.d);
    expect(a.first).toBe(true);
    expect(w.s.ar.ac).toBe(AR.winAc + AR.firstAc);
    expect(w.s.gold).toBe(gold + AR.winGold);
    expect(w.s.ar.w).toBe(1); expect(w.s.ar.ww).toBe(1); expect(w.s.ar.wf).toBe(1);
    expect(w.s.ar.opp[0].done).toBe(1);
    expect(w.s.run).toBeNull();
    expect(err(() => w.act('start', 'arena', 0))).toBe('already');
    // 테스트 모드에는 SQL 이 할 일이 없어도 결과는 같은 꼴로 나온다 (연습 상대 = def null)
    expect(r.ar).toEqual({ f: { def: null, win: true, d: a.d, dd: defDelta(a.d) } });
  });
  it('지면 점수가 내리고 코인 3 · 골드 1000', () => {
    const w = world({ lv: 1 });
    w.s = { ...w.s, ar: { ...w.s.ar, on: 1, od: dayOf(T0), opp: [{ id: 'bot:1', bot: 1, n: '강한 상대', r: 1000, pw: 1, team: strongTeam as never, done: 0 }] } };
    w.act('start', 'arena', 0);
    const r = w.fight();
    const a = r.out.arena as { win: boolean; d: number };
    expect(a.win).toBe(false);
    expect(a.d).toBe(-12);
    expect(w.s.ar.r).toBe(988);
    expect(w.s.ar.ac).toBe(AR.loseAc);
    expect(w.s.ar.l).toBe(1);
    expect(w.s.ar.opp[0].done).toBe(2);
    expect(r.ar).toEqual({ f: { def: null, win: false, d: -12, dd: 0 } });
  });
  it('입력 기록이 틀리면 진 것으로 친다 (틀린 기록으로 패배를 피하지 못한다)', () => {
    const w = world({ lv: 80 });
    w.act('arFind');
    w.act('start', 'arena', 1);
    const r = w.act('finish', [[9, 9]]);
    expect(r.out.bad).toBe(true);
    expect((r.out.arena as { win: boolean }).win).toBe(false);
    expect(w.s.ar.r).toBeLessThan(AR.start);
    expect(w.s.ar.l).toBe(1);
    expect(w.s.run).toBeNull();
  });
  it('끝낸 판을 다시 끝낼 수 없다 (같은 결과를 두 번 보내도 한 번)', () => {
    const w = world({ lv: 80 });
    w.act('arFind');
    w.act('start', 'arena', 0);
    const run = w.s.run!;
    const inputs = autoPlay(run.my, fightOf(run).waves, run.seed, {}).inputs;
    w.act('finish', inputs);
    const r1 = w.s.ar.r;
    expect(err(() => w.act('finish', inputs))).toBe('no run');
    expect(w.s.ar.r).toBe(r1);
    expect(w.s.ar.w).toBe(1);
  });
  it('싸우다 나가면 (quit) · 끝내지 않고 다른 전투를 시작하면 진다', () => {
    const w = world({ lv: 80 });
    w.act('arFind');
    w.act('start', 'arena', 0);
    const q = w.act('quit');
    expect((q.out.forfeit as { win: boolean; d: number }).win).toBe(false);
    expect(q.ar!.f.win).toBe(false);
    expect(w.s.ar.l).toBe(1);
    expect(w.s.ar.r).toBeLessThan(AR.start);
    w.act('start', 'arena', 1);
    const r0 = w.s.ar.r;
    const st = w.act('start', 'stage', 0, 0);
    expect(st.ar!.f.win).toBe(false);
    expect(w.s.run!.k).toBe('stage');
    expect(w.s.ar.l).toBe(2);
    expect(w.s.ar.r).toBeLessThan(r0);
    // 아레나가 아닌 전투를 나가는 것은 아무 일도 없다
    const q2 = w.act('quit');
    expect(q2.ar).toBeUndefined();
    expect(w.s.ar.l).toBe(2);
  });
  it('입장: 하루 5번 무료 · 다이아 20 으로 5번까지 더 · 새벽 5시에 다시 찬다', () => {
    const w = world({ lv: 80 });
    w.s = { ...w.s, dia: 1000 };
    for (let i = 0; i < AR.free; i++) {
      w.act('arFind', i > 0 && w.s.ar.opp.some((o) => !o.done) ? 0 : 0);
      const k = w.s.ar.opp.findIndex((o) => !o.done);
      w.act('start', 'arena', k);
      w.fight();
      if (w.s.ar.opp.every((o) => o.done)) w.act('arFind');
    }
    expect(arTickets(w.s)).toBe(0);
    w.act('arFind');
    const k = w.s.ar.opp.findIndex((o) => !o.done);
    expect(err(() => w.act('start', 'arena', k))).toBe('no entry');
    for (let i = 0; i < AR.buyMax; i++) w.act('arBuy');
    expect(w.s.dia).toBe(1000 - AR.buyMax * AR.buyDia + (w.s.ar.top > 0 ? AR.tierDia.slice(1, w.s.ar.top + 1).reduce<number>((a, b) => a + b, 0) : 0));
    expect(arTickets(w.s)).toBe(AR.buyMax);
    expect(err(() => w.act('arBuy'))).toBe('no entry');
    w.skip(DAY_MS);
    w.act('arFind');
    expect(w.s.ar.used).toBe(0); expect(w.s.ar.bought).toBe(0); expect(w.s.ar.hit).toEqual([]); expect(w.s.ar.fw).toBe(0);
    expect(arTickets(w.s)).toBe(AR.free);
    w.s = { ...w.s, dia: AR.buyDia - 1 };
    expect(err(() => w.act('arBuy'))).toBe('no dia');
  });
  it('하루가 05:00(한국)에 바뀐다', () => {
    const w = world();
    w.now = Date.UTC(2026, 11, 24, 19, 59); // 금요일 04:59
    w.act('arFind');
    w.s = { ...w.s, ar: { ...w.s.ar, used: 3 } };
    w.act('arFind');
    expect(w.s.ar.used).toBe(3);
    w.now = Date.UTC(2026, 11, 24, 20, 0); // 금요일 05:00
    w.act('arFind');
    expect(w.s.ar.used).toBe(0);
  });
  it('어제 받은 상대 목록으로는 싸울 수 없다 · 없는 번호도', () => {
    const w = world();
    w.act('arFind');
    expect(err(() => w.act('start', 'arena', 3))).toBe('no opponent');
    expect(err(() => w.act('start', 'arena', -1))).toBe('no opponent');
    expect(err(() => w.act('start', 'arena', 'x'))).toBe('no opponent');
    w.skip(DAY_MS);
    expect(err(() => w.act('start', 'arena', 0))).toBe('no opponent');
  });
  it('방어 팀: 내 캐릭터 · 서로 다른 캐릭터만. 스냅숏은 키우면 따라 세진다 · 캐릭터가 사라지면 지금 팀', () => {
    const w = world();
    w.act('arFind');
    expect(err(() => w.act('arDef', [100, 100, 0, 0]))).toBe('same char');
    expect(err(() => w.act('arDef', [999, 0, 0, 0]))).toBe('no char');
    expect(err(() => w.act('arDef', [0, 0, 0, 0]))).toBe('empty team');
    expect(err(() => w.act('arDef', [100]))).toBe('bad args');
    w.act('arDef', [104, 0, 0, 100]);
    expect(w.s.ar.snap.map((x) => x.c)).toEqual(['k_light', 'k_fire']);
    const pw = w.s.ar.pw;
    w.s = { ...w.s, chars: w.s.chars.map((c) => (c.u === 104 ? { ...c, lv: 60 } : c)) };
    w.act('arSeen');
    expect(w.s.ar.pw).toBeGreaterThan(pw);
    w.s = { ...w.s, chars: w.s.chars.filter((c) => c.u !== 104 && c.u !== 100), team: [101, 102, 103, 0] };
    w.act('arSeen');
    expect(w.s.ar.snap.map((x) => x.c)).toEqual(['k_water', 'k_wind', 'k_earth']);
  });
  it('티어에 처음 오르면 다이아 — 한 번만', () => {
    const w = world({ lv: 80 });
    w.s = { ...w.s, ar: { ...w.s.ar, r: 1095 } };
    w.act('arFind');
    const dia = w.s.dia;
    w.act('start', 'arena', 0);
    const a = w.fight().out.arena as { up: boolean; t1: number; tierDia: number };
    expect(a.up).toBe(true); expect(a.t1).toBe(1); expect(a.tierDia).toBe(AR.tierDia[1]);
    expect(w.s.dia).toBe(dia + AR.tierDia[1]);
    expect(w.s.ar.top).toBe(1);
    // 내려갔다 다시 올라와도 또 주지 않는다
    w.s = { ...w.s, ar: { ...w.s.ar, r: 1095 } };
    w.act('arFind', 1);
    const k = w.s.ar.opp.findIndex((o) => !o.done);
    w.act('start', 'arena', k);
    const b = w.fight().out.arena as { up: boolean; tierDia: number };
    expect(b.up).toBe(true); expect(b.tierDia).toBe(0);
    expect(w.s.dia).toBe(dia + AR.tierDia[1]);
  });
  it('져서는 티어 보상을 받지 못한다 (점수가 이미 그 티어여도)', () => {
    const w = world({ lv: 1 });
    w.s = { ...w.s, ar: { ...w.s.ar, on: 1, r: 1500, top: 0, od: dayOf(T0), opp: [{ id: 'bot:1', bot: 1, n: '강한 상대', r: 1500, pw: 1, team: strongTeam as never, done: 0 }] } };
    const dia = w.s.dia;
    w.act('start', 'arena', 0);
    const a = w.fight().out.arena as { win: boolean; tierDia: number };
    expect(a.win).toBe(false); expect(a.tierDia).toBe(0);
    expect(w.s.dia).toBe(dia); expect(w.s.ar.top).toBe(0);
  });
  it('주간 승리 미션: 5 · 10 · 20승, 한 번씩', () => {
    const w = world();
    w.act('arFind');
    expect(err(() => w.act('arWeek', 0))).toBe('not ready');
    w.s = { ...w.s, ar: { ...w.s.ar, ww: 10 } };
    expect(dots(w.s, w.now).arena).toBe(true);
    const tc = w.s.tc;
    expect(w.act('arWeek', 0).out.ac).toBe(30);
    expect(w.s.ar.ac).toBe(30);
    expect(w.act('arWeek', 1).out.reward).toEqual({ dia: 30 });
    expect(err(() => w.act('arWeek', 1))).toBe('already');
    expect(err(() => w.act('arWeek', 2))).toBe('not ready');
    expect(err(() => w.act('arWeek', 3))).toBe('bad args');
    expect(dots(w.s, w.now).arena).toBe(false);
    w.s = { ...w.s, ar: { ...w.s.ar, ww: 20 } };
    w.act('arWeek', 2);
    expect(w.s.tc).toBe(tc + 1);
  });
  it('상점: 코인이 모자라면 못 사고, 한도까지 사면 품절 — 주가 바뀌면 다시 찬다 (시즌 물건은 그대로)', () => {
    const w = world();
    w.act('arFind');
    expect(err(() => w.act('arShop', 'tc'))).toBe('no arena coin');
    expect(err(() => w.act('arShop', 'nope'))).toBe('bad args');
    w.s = { ...w.s, ar: { ...w.s.ar, ac: 5000 } };
    const tc = w.s.tc, hsel = w.s.hsel;
    for (let i = 0; i < 3; i++) w.act('arShop', 'tc');
    expect(w.s.tc).toBe(tc + 3);
    expect(w.s.ar.ac).toBe(5000 - 150);
    expect(err(() => w.act('arShop', 'tc'))).toBe('sold out');
    w.act('arShop', 'hsel');
    expect(w.s.hsel).toBe(hsel + 1);
    expect(err(() => w.act('arShop', 'hsel'))).toBe('sold out');
    w.skip(7 * DAY_MS);
    w.act('arShop', 'tc');
    expect(w.s.tc).toBe(tc + 4);
    expect(err(() => w.act('arShop', 'hsel'))).toBe('sold out');
    w.skip(28 * DAY_MS);
    w.act('arShop', 'hsel');
    expect(w.s.hsel).toBe(hsel + 2);
  });
  it('주가 바뀌면 (테스트 모드) 5판 이상 싸운 사람에게 티어 보상 우편 + 점수 되돌림 · 주간 기록 비움', () => {
    const w = world();
    w.act('arFind');
    w.s = { ...w.s, ar: { ...w.s.ar, r: 1500, wf: 5, ww: 4, wg: [0] } };
    const arMail = () => w.s.mail.filter((m) => m.t.includes('아레나'));
    const mails = arMail().length;
    w.skip(7 * DAY_MS);
    w.act('arSeen');
    expect(w.s.ar.r).toBe(1400);
    expect(w.s.ar.wf).toBe(0); expect(w.s.ar.ww).toBe(0); expect(w.s.ar.wg).toEqual([]);
    expect(arMail().length).toBe(mails + 1);
    expect(arMail()[arMail().length - 1].r).toEqual(weekReward(3, 0));
    expect(w.s.ar.week).toBe(weekOf(dayOf(w.now)));
    // 4판만 싸웠으면 우편이 없다
    w.s = { ...w.s, ar: { ...w.s.ar, wf: 4 } };
    w.skip(7 * DAY_MS);
    w.act('arSeen');
    expect(arMail().length).toBe(mails + 1);
  });
  it('업적 "아레나 승리"가 있고 승리 수를 센다', () => {
    const a = ACH.find((x) => x.id === 'arwin')!;
    const w = world();
    w.s = { ...w.s, ar: { ...w.s.ar, w: 50 } };
    expect(a.val(w.s)).toBe(50);
    expect(a.tiers).toEqual([10, 50, 200, 500]);
  });
  it('순위 (테스트 모드): 싸운 적이 있으면 나 혼자', () => {
    const w = world({ lv: 80 });
    w.act('arFind');
    expect((w.act('arRank').out.rank as { rows: unknown[] }).rows).toEqual([]);
    w.act('start', 'arena', 0); w.fight();
    const rk = w.act('arRank').out.rank as { rows: { me: boolean; r: number }[]; me: { place: number } };
    expect(rk.rows.length).toBe(1); expect(rk.rows[0].me).toBe(true); expect(rk.me.place).toBe(1);
  });
  it('옛 저장(아레나 칸 없음)을 읽어도 새 것으로 채운다 · 이상한 값은 범위 안으로', () => {
    const old = JSON.parse(JSON.stringify(newState(T0))) as Record<string, unknown>;
    delete old.ar;
    expect(cleanState(old, T0).ar.r).toBe(AR.start);
    const a = cleanAr({ on: 5, r: 99999, ac: -5, top: 99, used: -3, bought: 99, opp: [{ id: 'x', team: [] }, { id: 'y', team: weakTeam, done: 7, r: -5 }], bw: { tc: 99, nope: 5 }, def: [1, 2], log: [{ i: 3, n: 'a'.repeat(99), r: 1, win: 1, d: -500, at: 1 }] }, T0);
    expect(a.on).toBe(1); expect(a.r).toBe(AR.max); expect(a.ac).toBe(0); expect(a.top).toBe(5); expect(a.used).toBe(0); expect(a.bought).toBe(AR.buyMax);
    expect(a.opp).toEqual([{ id: 'y', bot: 0, n: '이름 없음', r: 0, pw: teamPower(weakTeam), team: [{ c: 'm_slime', st: 1, lv: 1, tr: 0, gear: [], dex: 0 }], done: 2 }]);
    expect(a.bw).toEqual({ tc: 3 }); expect(a.def).toEqual([0, 0, 0, 0]);
    expect(a.log[0].n.length).toBe(20); expect(a.log[0].d).toBe(-99); expect(a.log[0].win).toBe(true);
    // 꼴이 깨진 아레나 run 은 버린다
    const broken = JSON.parse(JSON.stringify(newState(T0))) as Record<string, unknown>;
    broken.run = { k: 'arena', id: 0, tier: 0, seed: 1, my: [], at: T0, v: (newState(T0) as unknown as { v: number }).v };
    expect(cleanState(broken, T0).run).toBeNull();
  });
});

describe('아레나 진행 (서버: 점수의 주인은 표)', () => {
  it('점수는 서버가 준 값을 쓴다 — 상태에 적힌 점수를 바꿔 보내도 소용없다', () => {
    const w = world({ server: true, lv: 80 });
    w.s = { ...w.s, ar: { ...w.s.ar, r: 2500, best: 2500 } };
    w.act('arFind');
    expect(w.s.ar.r).toBe(AR.start);
    w.srv!.rating = 1234;
    w.act('arSeen');
    expect(w.s.ar.r).toBe(1234);
  });
  it('사람을 이기면 SQL 에 넘길 결과: 방어자 계정 · 내 점수 변화 · 방어자 점수 변화(1/4)', () => {
    const w = world({ server: true, lv: 80 });
    w.srv!.pool = [{ id: UID(7), n: '약한 사람', r: 1010, pw: 5, team: [{ c: 'k_fire', st: 3, lv: 30 }, { c: 'k_water', st: 3, lv: 30 }, { c: 'k_wind', st: 3, lv: 30 }, { c: 'k_earth', st: 3, lv: 30 }] }];
    w.act('arFind');
    const k = w.s.ar.opp.findIndex((o) => o.id === UID(7));
    expect(k).toBe(1);
    expect(isWeak(w.s.ar.opp[k])).toBe(false);
    w.act('start', 'arena', k);
    expect(w.s.run!.opp).toEqual({ id: UID(7), bot: 0, n: '약한 사람', r: 1010, pw: w.s.ar.opp[k].pw });
    const r = w.fight();
    expect(r.ar).toEqual({ f: { def: UID(7), win: true, d: 20, dd: -5 } });
    expect(w.s.ar.hit).toContain(UID(7));
    // 같은 사람이 다시 후보로 와도 오늘은 나오지 않는다
    w.srv!.pool = [{ id: UID(7), n: '약한 사람', r: 1010, pw: 5, team: weakTeam }];
    w.act('arFind', 1);
    expect(w.s.ar.opp.some((o) => o.id === UID(7))).toBe(false);
  });
  it('일부러 약하게 둔 방어 팀을 이기면 +5 뿐 (방어자는 −1)', () => {
    const w = world({ server: true, lv: 80 });
    w.srv!.pool = [{ id: UID(8), n: '빈집', r: 1140, pw: 999999, team: weakTeam }];
    w.act('arFind');
    const k = w.s.ar.opp.findIndex((o) => o.id === UID(8));
    expect(k).toBe(2);
    expect(isWeak(w.s.ar.opp[k])).toBe(true);
    w.act('start', 'arena', k);
    const r = w.fight();
    expect(r.ar).toEqual({ f: { def: UID(8), win: true, d: AR.weakGain, dd: -1 } });
    expect((r.out.arena as { weak: boolean }).weak).toBe(true);
  });
  it('사람에게 지면 방어자의 점수는 그대로 (dd 0)', () => {
    const w = world({ server: true, lv: 1 });
    w.srv!.pool = [{ id: UID(9), n: '강한 사람', r: 1000, pw: 1, team: strongTeam }];
    w.act('arFind');
    w.act('start', 'arena', 1);
    expect(w.fight().ar).toEqual({ f: { def: UID(9), win: false, d: -12, dd: 0 } });
  });
  it('운영자가 끄면 아레나 동작만 거절된다', () => {
    const w = world({ server: true });
    w.srv!.on = false;
    expect(err(() => w.act('arFind'))).toBe('arena off');
    expect(err(() => w.act('start', 'arena', 0))).toBe('arena off');
    expect(err(() => w.act('arShop', 'tc'))).toBe('arena off');
    expect(err(() => w.act('attend'))).toBe('');
  });
  it('방어 기록은 서버가 준 것을 그대로 보여 주고, 새 기록이 있으면 빨간 점 — 보면 꺼진다', () => {
    const w = world({ server: true });
    w.act('arFind');
    expect(dots(w.s, w.now).arena).toBe(false);
    w.srv!.log = [{ i: 12, n: '공격자', r: 1020, win: true, d: -5, at: T0 }, { i: 11, n: '다른 사람', r: 990, win: false, d: 0, at: T0 - 1000 }];
    w.act('arFind');
    expect(w.s.ar.log.length).toBe(2);
    expect(dots(w.s, w.now).arena).toBe(true);
    w.act('arSeen');
    expect(w.s.ar.seen).toBe(12);
    expect(dots(w.s, w.now).arena).toBe(false);
  });
  it('순위는 서버가 준 것을 그대로 넘긴다', () => {
    const w = world({ server: true });
    w.srv!.rank = { rows: [{ place: 1, n: 'a', r: 1500, w: 3, team: ['k_fire:4'], me: false }], me: null, total: 1 };
    expect(w.act('arRank').out.rank).toEqual({ rows: [{ place: 1, n: 'a', r: 1500, w: 3, team: ['k_fire:4'], me: false }], me: null, total: 1 });
  });
  it('주가 바뀌어도 서버에서는 규칙이 우편 · 점수 되돌림을 하지 않는다 (SQL 의 정산이 한다)', () => {
    const w = world({ server: true });
    w.act('arFind');
    w.srv!.rating = 1500;
    w.s = { ...w.s, ar: { ...w.s.ar, wf: 9 } };
    w.skip(7 * DAY_MS);
    w.act('arSeen');
    expect(w.s.ar.r).toBe(1500);
    expect(w.s.mail.filter((m) => m.t.includes('아레나')).length).toBe(0);
    expect(w.s.ar.wf).toBe(0);
  });
});
