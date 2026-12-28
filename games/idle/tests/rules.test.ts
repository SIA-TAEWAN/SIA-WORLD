import { describe, expect, it } from 'vitest';
import { ACH, ATTEND, B, RELICS, RL, bossHp, kstDay, masterCost, mobHp, powi, relicCost, stageName, stageElem } from '../../../supabase/functions/_shared/idle/balance.ts';
import {
  RuleError, achReady, advance, bossOutcome, bossSec, buffOn, canAttend, canRebirth, cleanState, dexTotal, dungeonFloor, idleCap, killGold, killRate, knightDps, knightSlots, newState, runAction,
  teamDps, ultReady, type IdleState,
} from '../../../supabase/functions/_shared/idle/rules.ts';

const T0 = 1_800_000_000_000;
const copy = (s: IdleState): IdleState => JSON.parse(JSON.stringify(s));
/** 30초마다 접속 확인을 하며 sec 초 동안 켜 둔다 */
function online(s: IdleState, sec: number): number {
  let coins = 0;
  for (let t = 0; t < sec; t += 30) coins += runAction(s, 'ping', [], s.at + 30_000).coins;
  return coins;
}

describe('숫자표', () => {
  it('거듭제곱은 곱하기로', () => {
    expect(powi(2, 10)).toBe(1024);
    expect(mobHp(1)).toBe(80);
    expect(bossHp(10) / mobHp(10)).toBeCloseTo(B.bossHp);
    expect(bossHp(20) / mobHp(20)).toBeCloseTo(B.regionBossHp);
  });
  it('스테이지 이름과 원소', () => {
    expect(stageName(17)).toBe('초원 1-17');
    expect(stageName(120 + 23)).toBe('어려움 숲 2-3');
    expect(stageName(241)).toBe('악몽 초원 1-1');
    expect(stageElem(1)).toBe('wind');
    expect(stageElem(95)).toBe('water');
    expect(stageElem(115)).toBe('earth');
  });
});

describe('사냥', () => {
  it('켜 두면 스테이지가 넘어가고 골드 · 경험치가 쌓인다', () => {
    const s = newState(T0, 7);
    online(s, 120);
    expect(s.stage).toBeGreaterThan(1);
    expect(s.gold).toBeGreaterThan(0);
    expect(s.level).toBeGreaterThan(1);
  });
  it('시간을 나눠 계산해도 한 번에 계산한 것과 같다', () => {
    const a = newState(T0, 11);
    const b = copy(a);
    advance(a, T0 + 50_000);
    for (let t = 1; t <= 50; t++) advance(b, T0 + t * 1000);
    expect(b.stage).toBe(a.stage);
    expect(b.total).toBe(a.total);
    expect(b.gold).toBe(a.gold);
    expect(b.seed).toBe(a.seed);
  });
  it('초당 0.8마리를 넘지 않는다', () => {
    const s = newState(T0, 1);
    s.train.atk = 400;
    expect(killRate(s)).toBeLessThanOrEqual(B.maxRate);
    expect(killRate(s)).toBeCloseTo(B.maxRate, 5);
    advance(s, T0 + 10_000);
    expect(s.total).toBeLessThanOrEqual(8);
    expect(s.total).toBeGreaterThanOrEqual(7);
  });
  it('같은 상태 · 같은 시각이면 결과가 같다', () => {
    const a = newState(T0, 99);
    a.stage = 30; a.best = 30; a.train.atk = 80; a.picks.gear = 50;
    const b = copy(a);
    online(a, 600);
    online(b, 600);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});

describe('방치 보상', () => {
  it('1분 뒤부터 절반 속도로 쌓이고 스테이지는 그대로', () => {
    const s = newState(T0, 3);
    s.stage = 5; s.best = 5; s.kills = 14; s.train.atk = 300;
    const stage = s.stage;
    advance(s, T0 + 60_000 + 3600_000);
    expect(s.pending.sec).toBe(3600);
    expect(s.pending.kills).toBeGreaterThanOrEqual(Math.floor(3600 * B.maxRate * B.idleRate) - 1);
    expect(s.pending.kills).toBeLessThanOrEqual(Math.floor(3600 * B.maxRate * B.idleRate) + 1);
    // 앞 60초만 켜 놓은 사냥이다 (그동안은 넘어간다). 그 뒤 한 시간은 스테이지가 그대로
    const only = newState(T0, 3);
    only.stage = 5; only.best = 5; only.kills = 14; only.train.atk = 300;
    advance(only, T0 + 60_000);
    expect(only.stage).toBeGreaterThan(stage);
    expect(s.stage).toBe(only.stage);
    expect(s.total).toBe(only.total);
  });
  it('12시간을 넘겨도 12시간치만', () => {
    const s = newState(T0, 3);
    advance(s, T0 + 40 * 3600_000);
    expect(s.pending.sec).toBe(B.idleCapSec);
    const gold = s.pending.gold;
    advance(s, s.at + 40 * 3600_000);
    expect(s.pending.sec).toBe(B.idleCapSec);
    expect(s.pending.gold).toBe(gold);
  });
  it('받으면 한 번만 들어온다', () => {
    const s = newState(T0, 3);
    advance(s, T0 + 5 * 3600_000);
    const want = s.gold + s.pending.gold;
    runAction(s, 'claim', [], s.at);
    expect(s.gold).toBe(want);
    expect(s.pending.sec).toBe(0);
    expect(() => runAction(copy(s), 'claim', [], s.at)).toThrow(RuleError);
  });
  it('시각이 뒤로 가도 보상이 생기지 않는다', () => {
    const s = newState(T0, 3);
    advance(s, T0 + 10_000);
    const before = JSON.stringify(s);
    advance(s, T0 - 99_999_999);
    expect(JSON.stringify(s)).toBe(before);
  });
});

describe('보스', () => {
  it('10스테이지에서 15마리를 잡으면 보스와 싸운다. 약하면 지고 되풀이 사냥', () => {
    const s = newState(T0, 5);
    s.stage = 10; s.best = 10;
    expect(bossOutcome(s).win).toBe(false);
    online(s, 600);
    expect(s.stage).toBe(10);
    expect(s.boss).toBe(2);
    expect(s.last?.win).toBe(false);
    expect(() => runAction(copy(s), 'boss', [], s.at)).not.toThrow();
  });
  it('강하면 이기고 다음 스테이지로, 먹이를 얻는다', () => {
    const s = newState(T0, 5);
    s.stage = 10; s.best = 10; s.train.atk = 120; s.train.hp = 120;
    expect(bossOutcome(s).win).toBe(true);
    online(s, 120);
    expect(s.stage).toBeGreaterThan(10);
    expect(s.food).toBeGreaterThanOrEqual(1);
  });
  it('지역 보스를 처음 잡으면 펫을 만난다', () => {
    const s = newState(T0, 5);
    s.stage = 20; s.best = 20; s.kills = 14; s.train.atk = 200; s.train.hp = 200;
    online(s, 120);
    expect(s.pets[0]).toBe(1);
  });
  it('체력 훈련을 안 하면 쓰러져서 진다', () => {
    const s = newState(T0, 5);
    s.stage = 30; s.best = 30; s.train.atk = 150;
    const o = bossOutcome(s);
    expect(o.why).toBe('dead');
  });
  it('싸우는 동안에는 몬스터를 잡지 않는다', () => {
    const s = newState(T0, 5);
    s.stage = 10; s.best = 10; s.boss = 2; s.train.hp = 200;
    runAction(s, 'boss', [], T0);
    expect(s.fight?.why).toBe('time');
    const total = s.total;
    advance(s, T0 + 10_000);
    expect(s.total).toBe(total);
    expect(s.fight).not.toBeNull();
    advance(s, T0 + 31_000);
    expect(s.fight).toBeNull();
  });
});

describe('성장', () => {
  it('훈련: 골드가 줄고 전투력이 오른다. 모자라면 거절', () => {
    const s = newState(T0, 1);
    expect(s.gold).toBe(B.startGold); // 켜자마자 첫 훈련 한 번
    s.gold = 0;
    expect(() => runAction(copy(s), 'train', ['atk', 1], T0)).toThrow('no gold');
    s.gold = 1000;
    const before = teamDps(s);
    runAction(s, 'train', ['atk', 1], T0);
    expect(s.gold).toBe(920);
    expect(teamDps(s) / before).toBeCloseTo(1.04);
    runAction(s, 'train', ['hp', 0], T0);
    expect(s.train.hp).toBeGreaterThan(3);
  });
  it('기사는 1 · 5 · 10 · 15스테이지를 깨면 한 명씩', () => {
    const s = newState(T0, 1);
    expect(knightSlots(s)).toBe(0);
    expect(() => runAction(copy(s), 'pick', ['fire'], T0)).toThrow('knight locked');
    s.best = 2;
    runAction(s, 'pick', ['fire'], T0);
    expect(() => runAction(copy(s), 'pick', ['wind'], T0)).toThrow('knight locked');
    s.best = 16;
    runAction(s, 'pick', ['wind'], T0);
    runAction(s, 'pick', ['water'], T0);
    runAction(s, 'pick', ['earth'], T0);
    expect(s.knights).toEqual(['fire', 'wind', 'water', 'earth']);
    expect(() => runAction(copy(s), 'pick', ['fire'], T0)).toThrow('bad knight');
  });
  it('선봉이 유리하면 모두 +30%', () => {
    const s = newState(T0, 1);
    s.best = 16; s.knights = ['wind', 'fire'];
    const a = teamDps(s); // 초원은 바람: 바람 선봉은 유리하지 않다
    runAction(s, 'lead', [1], T0);
    expect(teamDps(s) / a).toBeCloseTo(1.3);
  });
  it('합성: 같은 칸 · 같은 등급 3개 → 한 등급 위, 단계는 가장 높은 것', () => {
    const s = newState(T0, 1);
    s.bag = [[0, 0, 1], [0, 0, 3], [0, 0, 2], [1, 0, 1]];
    runAction(s, 'merge', [0, 0], T0);
    expect(s.bag).toEqual([[1, 0, 1], [0, 1, 3]]);
    expect(() => runAction(copy(s), 'merge', [0, 0], T0)).toThrow('cannot merge');
  });
  it('모두 좋은 것으로 · 강화는 칸에 남는다', () => {
    const s = newState(T0, 1);
    s.bag = [[0, 0, 1], [0, 2, 1], [5, 1, 2]];
    s.gold = 5000;
    runAction(s, 'equipBest', [], T0);
    expect(s.equip[0]).toEqual([0, 2, 1]);
    expect(s.equip[5]).toEqual([5, 1, 2]);
    runAction(s, 'enhance', [0], T0);
    expect(s.enh[0]).toBe(1);
    expect(s.gold).toBe(4000);
    s.bag.push([0, 3, 4]);
    runAction(s, 'equipBest', [], T0);
    expect(s.enh[0]).toBe(1);
    expect(s.bag).toContainEqual([0, 2, 1]);
  });
  it('가방이 200개를 넘으면 낮은 것부터 골드로', () => {
    const s = newState(T0, 1);
    for (let i = 0; i < 200; i++) s.bag.push([i % 6, 1, 5]);
    s.pending = { sec: 100, gold: 0, exp: 0, gear: [[0, 0, 1], [0, 2, 9]], kills: 0 };
    runAction(s, 'claim', [], T0);
    expect(s.bag.length).toBe(200);
    expect(s.bag).toContainEqual([0, 2, 9]);
    expect(s.bag).not.toContainEqual([0, 0, 1]);
    expect(s.sold).toBe(2);
    expect(s.gold).toBeGreaterThan(0);
  });
  it('펫: 먹이 20개에 2단계, 60개 더 주면 3단계', () => {
    const s = newState(T0, 1);
    s.pets[1] = 1; s.food = 100;
    runAction(s, 'feed', [1], T0);
    expect(s.pets[1]).toBe(2);
    expect(s.food).toBe(80);
    runAction(s, 'feed', [1], T0);
    expect(s.pets[1]).toBe(3);
    expect(s.food).toBe(20);
    expect(() => runAction(copy(s), 'feed', [1], T0)).toThrow('pet max');
    expect(() => runAction(copy(s), 'feed', [0], T0)).toThrow('no pet');
  });
  it('환생: 60스테이지를 깨야 하고, 다음은 10스테이지 더', () => {
    const s = newState(T0, 1);
    s.stage = 60; s.best = 60; s.gold = 999; s.train.atk = 30;
    expect(canRebirth(s)).toBe(false);
    s.stage = 61; s.best = 61;
    const dps = teamDps(s, 31);
    runAction(s, 'rebirth', ['gold'], T0);
    expect(s.stones).toBe(1);
    expect(s.stage).toBe(31);
    expect(s.gold).toBe(0);
    expect(s.train.atk).toBe(0);
    expect(s.best).toBe(61);
    // 훈련 30단계(약 3.24배)를 잃고 두 배를 얻는다
    expect(teamDps(s) / dps).toBeCloseTo(2 / powi(1.04, 30));
    s.stage = 70;
    expect(canRebirth(s)).toBe(false);
    s.stage = 71;
    expect(canRebirth(s)).toBe(true);
    s.stage = 85;
    runAction(s, 'rebirth', ['exp'], T0);
    expect(s.stage).toBe(41);
  });
});

describe('해피코인', () => {
  it('임무 하나에 1개, 하루 5개까지, 다음 날 다시', () => {
    const s = newState(T0, 1);
    s.gold = 1e9;
    expect(runAction(s, 'train', ['atk', 10], T0).coins).toBe(1);
    expect(runAction(s, 'train', ['atk', 10], T0).coins).toBe(0);
    expect(runAction(s, 'enhance', [0], T0).coins).toBe(1);
    s.mis.kills = 299;
    s.train.atk = 300;
    let coins = online(s, 60);
    expect(coins).toBeGreaterThanOrEqual(1);
    // 방치 시간으로는 몬스터 임무가 오르지 않는다
    const kills = s.mis.kills;
    advance(s, s.at + 3 * 3600_000);
    expect(s.mis.kills).toBeLessThanOrEqual(kills + 60);
    coins += runAction(s, 'claim', [], s.at).coins;
    expect(s.paid.length).toBeLessThanOrEqual(B.coinDay);
    const day = kstDay(s.at);
    advance(s, s.at + 24 * 3600_000);
    expect(s.day).toBe(day + 1);
    expect(s.paid).toEqual([]);
  });
  it('저장된 JSON 을 다시 읽어도 같다 · 이상한 값은 기본값', () => {
    const s = newState(T0, 1);
    s.gold = 1e9;
    runAction(s, 'train', ['atk', 0], T0);
    online(s, 300);
    expect(cleanState(JSON.parse(JSON.stringify(s)), s.at)).toEqual(s);
    const bad = cleanState({ at: 5, stage: -3, level: 1e9, bag: [[9, 9, 9], 'x'], knights: ['fire', 'fire', 'ice'], pending: { sec: 1e12 } }, T0);
    expect(bad.stage).toBe(1);
    expect(bad.level).toBe(B.maxLevel);
    expect(bad.bag).toEqual([[5, 5, 9]]);
    expect(bad.knights).toEqual(['fire']);
    expect(bad.pending.sec).toBe(B.idleCapSec);
    expect(cleanState(null, T0).stage).toBe(1);
  });
});

/** 기사 넷 · Lv50(2차 전직 앞) 의 기사단 */
function squad(seed = 3): IdleState {
  const s = newState(T0, seed);
  s.knights = ['fire', 'wind', 'water', 'earth'];
  s.best = 30; s.stage = 21; s.level = 50;
  return s;
}

describe('궁극기', () => {
  it('1차 전직부터 · 쓰면 60초 뒤에 다시 · 사냥에서는 피해만큼 잡는다 (한 번에 5마리까지)', () => {
    const s = squad();
    s.level = 9;
    expect(() => runAction(copy(s), 'ult', [0], T0)).toThrow('skill locked');
    s.level = 50;
    expect(ultReady(s, 0, T0)).toBe(true);
    s.train.atk = 200;
    const before = s.total;
    runAction(s, 'ult', [0], T0);
    expect(s.total - before).toBe(B.ultMaxKills);
    expect(s.ultN).toBe(1);
    expect(() => runAction(copy(s), 'ult', [0], T0 + 59_000)).toThrow('skill wait');
    expect(ultReady(s, 1, T0)).toBe(true);
    runAction(s, 'ult', [0], T0 + 60_000);
    s.knights = ['fire'];
    expect(() => runAction(copy(s), 'ult', [2], T0)).toThrow('bad knight');
  });
  it('약하면 한 마리도 못 잡고 진행만 조금 오른다', () => {
    const s = squad();
    s.stage = 200; s.best = 200;
    runAction(s, 'ult', [0], T0);
    expect(s.total).toBe(0);
    expect(s.acc).toBeGreaterThan(0);
    expect(s.acc).toBeLessThan(1);
  });
  it('보스 싸움: 질 싸움을 궁극기로 뒤집는다 (불 = 피해 · 물 = 회복 · 땅 = 막기)', () => {
    const base = squad();
    base.stage = 30; base.boss = 2;
    // 시간 초과로 지는 세기를 찾는다
    for (let n = 0; n < 400; n++) { base.train.atk = n; base.train.hp = 400; const o = bossOutcome(base); if (o.why === 'time' && o.hp / o.dps < 36) break; }
    expect(bossOutcome(base).why).toBe('time');
    const lose = copy(base);
    runAction(lose, 'boss', [], T0);
    advance(lose, T0 + 40_000);
    expect(lose.last?.win).toBe(false);
    const win = copy(base);
    runAction(win, 'boss', [], T0);
    runAction(win, 'ult', [0], T0 + 5_000);
    expect(win.fight?.win).toBe(true);
    expect(win.fight!.end).toBeLessThanOrEqual(T0 + 30_000);
    advance(win, T0 + 40_000);
    expect(win.last?.win).toBe(true);
    expect(win.stage).toBe(31);
    // 쓰러져서 지는 싸움: 물 · 땅으로 버틴다
    const weak = squad();
    weak.boss = 2;
    // 20초 안에 쓰러지는 보스를 찾고, 그보다 조금 늦게 잡는 공격력으로 맞춘다
    for (let st = 30; st < 400; st += 10) { weak.stage = st; weak.best = st; const o = bossOutcome(weak); if (o.my / o.inc < 20) break; }
    for (let n = 0; n < 900; n++) { weak.train.atk = n; const o = bossOutcome(weak); if (o.hp / o.dps < (o.my / o.inc) * 1.15) break; }
    expect(bossOutcome(weak).why).toBe('dead');
    const far = copy(weak);
    runAction(weak, 'boss', [], T0);
    runAction(weak, 'ult', [2], T0 + 1_000);
    runAction(weak, 'ult', [3], T0 + 1_500);
    expect(weak.fight!.win).toBe(true);
    // 공격이 한참 모자라면 물 · 땅은 버티는 시간만 늘린다
    far.train.atk -= 30;
    runAction(far, 'boss', [], T0);
    const dieAt = far.fight!.end;
    runAction(far, 'ult', [2], T0 + 3_000);
    const healed = far.fight!.end;
    expect(healed).toBeGreaterThan(dieAt);
    runAction(far, 'ult', [3], T0 + 3_500);
    expect(far.fight!.end).toBeGreaterThan(healed);
    expect(far.fight!.win).toBe(false);
  });
  it('뿔피리 유물은 대기를 줄인다 · 왕관이 있어야 알아서 쓴다', () => {
    const s = squad();
    expect(() => runAction(copy(s), 'autoUlt', [true], T0)).toThrow('relic locked');
    s.shards = 100;
    runAction(s, 'relic', [RL.horn], T0);
    runAction(s, 'ult', [1], T0);
    expect(s.ult[2]).toBe(T0 + 57_000); // 바람 = ELEMS 의 세 번째
    runAction(s, 'relic', [RL.crown], T0);
    expect(s.autoUlt).toBe(true);
    runAction(s, 'autoUlt', [false], T0);
    expect(s.autoUlt).toBe(false);
    expect(() => runAction(copy(s), 'relic', [RL.crown], T0)).toThrow('relic max');
  });
});

describe('정령 버프', () => {
  it('1분 뒤에 나타나고, 누르면 30초 버프 · 다음은 150초 넘게 뒤', () => {
    const s = squad();
    expect(() => runAction(copy(s), 'wisp', [], T0 + 59_000)).toThrow('no wisp');
    runAction(s, 'wisp', [], T0 + 60_000);
    expect(s.buff!.until).toBe(T0 + 90_000);
    expect(s.wisp).toBeGreaterThanOrEqual(T0 + 60_000 + 150_000);
    expect(buffOn(s, s.buff!.k, T0 + 89_999)).toBe(true);
    expect(buffOn(s, s.buff!.k, T0 + 90_000)).toBe(false);
  });
  it('골드 2배 · 공격 1.5배는 그동안에만, 시간을 나눠 계산해도 같다', () => {
    const s = squad();
    s.at = T0;
    s.buff = { k: 0, until: T0 + 20_000 };
    expect(killGold(s, T0) / killGold(s, T0 + 20_000)).toBeCloseTo(2, 1);
    s.buff = { k: 1, until: T0 + 20_000 };
    expect(teamDps(s, s.stage, T0) / teamDps(s, s.stage, T0 + 20_000)).toBeCloseTo(1.5);
    s.stage = 60; s.best = 60; // 속도가 느린 곳 (버프가 속도를 바꾼다)
    const a = copy(s);
    const b = copy(s);
    advance(a, T0 + 50_000);
    for (let t = 7_000; t <= 49_000; t += 7_000) advance(b, T0 + t);
    advance(b, T0 + 50_000);
    expect(b.total).toBe(a.total);
    expect(b.gold).toBeCloseTo(a.gold, 5);
    expect(b.acc).toBeCloseTo(a.acc, 6);
  });
  it('꺼 둔 시간에는 걸리지 않는다', () => {
    const a = squad();
    const b = squad();
    b.buff = { k: 0, until: T0 + 30 * 3600_000 };
    advance(a, T0 + 5 * 3600_000);
    advance(b, T0 + 5 * 3600_000);
    // 앞 60초(켜 놓은 사냥)만 다르다
    expect(b.pending.gold).toBe(a.pending.gold);
  });
});

describe('출석 · 던전', () => {
  it('출석: 하루 한 번, 7일마다 되풀이', () => {
    const s = squad();
    expect(canAttend(s, T0)).toBe(true);
    runAction(s, 'attend', [], T0);
    expect(s.food).toBe(ATTEND[0].food);
    expect(() => runAction(copy(s), 'attend', [], T0 + 1000)).toThrow('attended');
    for (let d = 1; d < 8; d++) runAction(s, 'attend', [], T0 + d * 86_400_000);
    expect(s.att.n).toBe(8);
    expect(s.shards).toBe(5);
    expect(s.books).toBe(7);
    expect(s.bag.filter((x) => x[1] === 2).length).toBe(3);
    expect(s.food).toBe(3 + 5 + 10 + 3);
  });
  it('던전: 10스테이지를 깨면 열리고 하루 2번씩, 다음 날 다시', () => {
    const s = squad();
    s.best = 10;
    expect(() => runAction(copy(s), 'dungeon', [0], T0)).toThrow('dungeon locked');
    s.best = 30;
    const lv = dungeonFloor(s);
    expect(lv).toBeGreaterThan(1);
    const gold = s.gold;
    runAction(s, 'dungeon', [0], T0);
    expect(s.gold).toBeGreaterThan(gold);
    expect(s.dg.lv).toBe(lv);
    runAction(s, 'dungeon', [0], T0);
    expect(() => runAction(copy(s), 'dungeon', [0], T0)).toThrow('dungeon done');
    runAction(s, 'dungeon', [1], T0);
    expect(s.food).toBe(B.dgFood);
    // 남는 먹이 바꾸기
    expect(() => runAction(copy(s), 'trade', [1], T0)).toThrow('no food');
    s.food = 25;
    runAction(s, 'trade', [2], T0);
    expect(s.food).toBe(5);
    expect(s.books).toBe(2);
    s.books = 0;
    runAction(s, 'dungeon', [2], T0);
    expect(s.bag.length).toBe(B.dgGear);
    expect(s.bag.every((x) => x[1] >= 1 && x[1] <= 3)).toBe(true);
    expect(s.books).toBe(B.dgBooks);
    expect(s.dg.n).toBe(4);
    runAction(s, 'ping', [], T0 + 86_400_000);
    expect(s.dg.used).toEqual([0, 0, 0]);
    // 약해져도 (환생 직후) 층은 내려가지 않는다
    s.level = 1;
    expect(dungeonFloor(s)).toBe(lv);
  });
});

describe('유물 · 수련 · 업적 · 도감', () => {
  it('유물: 정령 조각으로, 단계마다 비싸진다', () => {
    const s = squad();
    expect(() => runAction(copy(s), 'relic', [RL.time], T0)).toThrow('no shards');
    s.shards = relicCost(RL.time, 0) + relicCost(RL.time, 1);
    runAction(s, 'relic', [RL.time], T0);
    runAction(s, 'relic', [RL.time], T0);
    expect(s.shards).toBe(0);
    expect(bossSec(s)).toBe(B.bossSec + 6);
    s.shards = 999;
    runAction(s, 'relic', [RL.lamp], T0);
    expect(idleCap(s)).toBe(13 * 3600);
    advance(s, T0 + 20 * 3600_000);
    expect(s.pending.sec).toBe(13 * 3600);
    expect(cleanState(JSON.parse(JSON.stringify(s)), s.at).pending.sec).toBe(13 * 3600);
    const g = killGold(s);
    runAction(s, 'relic', [RL.purse], s.at);
    expect(killGold(s) / g).toBeCloseTo(1.05, 1);
    expect(RELICS.length).toBe(s.relic.length);
  });
  it('환생하면 정령 조각을 얻는다', () => {
    const s = squad();
    s.stage = 81; s.best = 81;
    runAction(s, 'rebirth', ['gold'], T0);
    expect(s.shards).toBe(B.rebirthShards + 4);
  });
  it('수련: 기술서로 그 기사만 세진다 · 보스를 잡으면 기술서', () => {
    const s = squad();
    expect(() => runAction(copy(s), 'master', [0], T0)).toThrow('no books');
    s.books = masterCost(0);
    const before = knightDps(s);
    runAction(s, 'master', [0], T0);
    const after = knightDps(s);
    expect(after[0] / before[0]).toBeCloseTo(1 + B.klRate);
    expect(after[1]).toBe(before[1]);
    expect(s.books).toBe(0);
    s.knights = ['fire'];
    expect(() => runAction(copy(s), 'master', [1], T0)).toThrow('bad knight');
    const w = squad();
    w.stage = 10; w.best = 10; w.kills = 14; w.train.atk = 200; w.train.hp = 200;
    online(w, 60);
    expect(w.books).toBeGreaterThanOrEqual(1);
    expect(w.cnt.boss).toBeGreaterThanOrEqual(1);
  });
  it('업적: 채운 단계를 하나씩 받는다', () => {
    const s = squad();
    expect(achReady(s, 'stage')).toBe(true); // 29스테이지를 깼다 → 10 · 20
    runAction(s, 'ach', ['stage'], T0);
    runAction(s, 'ach', ['stage'], T0);
    expect(s.ach.stage).toBe(2);
    expect(s.shards).toBe(2);
    expect(s.food).toBe(2 + 3);
    expect(() => runAction(copy(s), 'ach', ['stage'], T0)).toThrow('ach not yet');
    expect(() => runAction(copy(s), 'ach', ['nope'], T0)).toThrow('bad ach');
    expect(ACH.every((a) => a.need.every((n, i) => i === 0 || n > a.need[i - 1]))).toBe(true);
  });
  it('도감: 잡은 몬스터가 쌓이고 별 하나에 골드 +1%', () => {
    const s = squad();
    s.train.atk = 100;
    const d0 = teamDps(s);
    const g0 = killGold(s);
    online(s, 30);
    expect(s.dex.slice(3, 6).reduce((a, b) => a + b, 0) + s.dex.slice(0, 3).reduce((a, b) => a + b, 0)).toBe(s.total);
    expect(dexTotal(s)).toBeGreaterThanOrEqual(1);
    const one = squad();
    one.train.atk = 100;
    one.dex[0] = 1;
    one.dex[0] = 1000; one.dex[18] = 5; one.dex[1] = 1000; one.dex[2] = 1000; one.dex[19] = 20;
    expect(dexTotal(one)).toBe(14);
    expect(teamDps(one)).toBe(d0);
    expect(killGold(one) / g0).toBeCloseTo(1 + 14 * B.dexRate, 1);
    // 방치한 동안 잡은 것도 쌓인다
    const idle = squad();
    advance(idle, T0 + 3600_000);
    expect(idle.dex[3] + idle.dex[4] + idle.dex[5]).toBeGreaterThan(idle.total);
  });
  it('옛 저장본(새 값이 없는 상태)도 읽힌다', () => {
    const s = squad();
    s.boss = 2; s.stage = 30;
    runAction(s, 'boss', [], T0);
    const old = JSON.parse(JSON.stringify(s));
    for (const k of ['ult', 'ultN', 'autoUlt', 'wisp', 'buff', 'att', 'dg', 'shards', 'books', 'relic', 'kl', 'ach', 'dex', 'cnt']) delete old[k];
    for (const k of ['left', 'my', 'inc', 'from', 'lim']) delete old.fight[k];
    const c = cleanState(old, T0);
    expect(c.relic.length).toBe(RELICS.length);
    expect(c.dex.length).toBe(24);
    expect(c.fight!.inc).toBe(0);
    // 옛 싸움은 궁극기가 결과를 바꾸지 않는다 (대기 시간만 돈다)
    const end = c.fight!.end;
    runAction(c, 'ult', [0], T0 + 1000);
    expect(c.fight!.end).toBe(end);
    advance(c, T0 + 60_000);
    expect(c.fight).toBe(null);
  });
});

describe('꾹 눌러 모아 보내기 (몇 번 인자)', () => {
  it('강화: 한 번에 여러 번, 골드가 떨어지면 된 데까지 · 인자가 없으면 한 번 (옛 화면)', () => {
    const s = squad();
    s.equip[0] = [0, 0, 1];
    s.gold = B.enhCost[0] + B.enhCost[1] + B.enhCost[2] - 1;
    const one = copy(s);
    runAction(one, 'enhance', [0], T0);
    expect(one.enh[0]).toBe(1);
    const each = copy(s);
    runAction(each, 'enhance', [0], T0);
    runAction(each, 'enhance', [0], T0);
    runAction(s, 'enhance', [0, 5], T0);
    // 다섯 번을 청해도 골드가 되는 두 번만: 하나씩 두 번 누른 것과 똑같다
    expect(s).toEqual(each);
    expect(s.enh[0]).toBe(2);
    expect(s.gold).toBe(B.enhCost[2] - 1);
    expect(s.cnt.craft).toBe(2);
    expect(() => runAction(copy(s), 'enhance', [0, 3], T0)).toThrow('no gold');
    s.gold = 1e12;
    runAction(s, 'enhance', [0, 9999], T0);
    expect(s.enh[0]).toBe(B.enhMax);
    expect(() => runAction(copy(s), 'enhance', [0, 2], T0)).toThrow('enhance max');
    // 이상한 값은 한 번으로
    const odd = squad();
    odd.gold = 1e12;
    for (const bad of [-3, 0, 'x', null, 1.9, NaN]) runAction(odd, 'enhance', [1, bad], T0);
    expect(odd.enh[1]).toBe(6);
  });
  it('수련 · 유물: 기술서 · 정령 조각이 되는 데까지, 한도를 넘지 않는다', () => {
    const s = squad();
    s.books = masterCost(0) + masterCost(1) + masterCost(2);
    const each = copy(s);
    for (let i = 0; i < 3; i++) runAction(each, 'master', [0], T0);
    runAction(s, 'master', [0, 10], T0);
    expect(s).toEqual(each);
    expect(s.kl[0]).toBe(3);
    expect(s.books).toBe(0);
    expect(() => runAction(copy(s), 'master', [0, 10], T0)).toThrow('no books');
    s.books = 1e9;
    runAction(s, 'master', [0, 9999], T0);
    expect(s.kl[0]).toBe(B.klMax);
    expect(() => runAction(copy(s), 'master', [0, 2], T0)).toThrow('master max');

    s.shards = relicCost(RL.purse, 0) + relicCost(RL.purse, 1);
    runAction(s, 'relic', [RL.purse, 5], T0);
    expect(s.relic[RL.purse]).toBe(2);
    expect(s.shards).toBe(0);
    expect(() => runAction(copy(s), 'relic', [RL.purse, 5], T0)).toThrow('no shards');
    s.shards = 1e9;
    runAction(s, 'relic', [RL.purse, 9999], T0);
    expect(s.relic[RL.purse]).toBe(RELICS[RL.purse].max);
    expect(() => runAction(copy(s), 'relic', [RL.purse], T0)).toThrow('relic max');
    // 지휘관의 잔은 한 단계뿐
    runAction(s, 'relic', [RL.crown, 3], T0);
    expect(s.relic[RL.crown]).toBe(1);
    expect(s.autoUlt).toBe(true);
  });
  it('훈련: 모은 횟수 한 번 = 하나씩 그만큼 누른 것', () => {
    const s = newState(T0, 1);
    s.gold = 5000;
    const each = copy(s);
    for (let i = 0; i < 7; i++) runAction(each, 'train', ['atk', 1], T0);
    runAction(s, 'train', ['atk', 7], T0);
    expect(s).toEqual(each);
  });
});

describe('언제든 보스 도전', () => {
  it('보스 스테이지에서는 15마리를 기다리지 않고 바로', () => {
    const s = newState(T0, 1);
    s.stage = 10; s.best = 10; s.kills = 3; s.boss = 0;
    runAction(s, 'boss', [], T0);
    expect(s.fight?.stage).toBe(10);
    expect(s.fight?.back).toBe(0);
  });
  it('보스 스테이지가 아니면 이 구간의 보스에게: 지면 제자리', () => {
    const s = newState(T0, 1);
    s.stage = 13; s.best = 13; s.kills = 7;
    runAction(s, 'boss', [], T0);
    expect(s.stage).toBe(20);
    expect(s.fight?.win).toBe(false);
    expect(() => runAction(copy(s), 'boss', [], T0)).toThrow(RuleError);
    online(s, 60);
    expect(s.fight).toBe(null);
    expect(s.best).toBe(13);
    expect(s.boss).toBe(0);
    expect(s.stage).toBeGreaterThanOrEqual(13);
    expect(s.stage).toBeLessThan(20);
    expect(s.last?.win).toBe(false);
  });
  it('이기면 그 사이 스테이지를 건너뛴다', () => {
    const s = newState(T0, 1);
    s.stage = 3; s.best = 3; s.train.atk = 400; s.train.hp = 400;
    expect(bossOutcome({ ...copy(s), stage: 10 }).win).toBe(true);
    runAction(s, 'boss', [], T0);
    const end = s.fight!.end;
    runAction(s, 'ping', [], end + 1);
    expect(s.stage).toBeGreaterThanOrEqual(11);
    expect(s.best).toBeGreaterThanOrEqual(11);
    expect(s.last?.win).toBe(true);
  });
  it('저장된 옛 싸움에는 back 이 없다 → 0', () => {
    const s = newState(T0, 1);
    s.stage = 10; s.best = 10; s.boss = 2;
    runAction(s, 'boss', [], T0);
    const raw = copy(s) as unknown as { fight: Record<string, unknown> };
    delete raw.fight.back; delete raw.fight.backKills;
    expect(cleanState(raw, T0).fight?.back).toBe(0);
  });
});
