import { describe, expect, it } from 'vitest';
import { B, bossHp, kstDay, mobHp, powi, stageName, stageElem } from '../../../supabase/functions/_shared/idle/balance.ts';
import { RuleError, advance, bossOutcome, canRebirth, cleanState, killRate, knightSlots, newState, runAction, teamDps, type IdleState } from '../../../supabase/functions/_shared/idle/rules.ts';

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
    expect(bossHp(10) / mobHp(10)).toBeCloseTo(20);
    expect(bossHp(20) / mobHp(20)).toBeCloseTo(40);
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
