/**
 * 한 층 기록 → 서버(tower-finish)가 다시 돌린 결과가 기기와 똑같은지, 고친 기록은 거절하는지 (supabase/functions/_shared/tower/replay.ts).
 * 봇이 Recorder 로 층을 끝까지 하고 (메뉴·상점 일도 명령으로), 판 처음 진행(JSON 으로 오간 것) + 씨앗으로 verifyRun.
 */
import { describe, expect, it } from 'vitest';
import { Bot } from './bot';
import { startData } from './start';
import { clearFloor, clone, die, newData, type TowerData } from '../src/game/progress';
import { MAX_TICKS, Recorder, ReplayError, TOWER_RULES, decodeInput, encodeInput, startRun, verifyRun, type RunEnd, type TowerLog } from '../src/game/replay';
import { atan2, cos, dpow, hypot, ipow, sin } from '../src/game/dmath';
import { GROWTH, MAX_LEVEL, ZONE_RATE, expNeed } from '../src/data';

/** 봇이 한 층을 기록하며 (기기에서 하는 것과 같다) */
function botRecord(data: TowerData, seed: number, maxTicks = 900 * 60) {
  const s = startRun(data, seed);
  const rec = new Recorder(s);
  const bot = new Bot({});
  bot.act = (_s, k, id) => rec.cmd(k, id);
  while (!s.over && s.tick < maxTicks) {
    rec.step(bot.decide(s));
    s.events.length = 0;
  }
  return { s, log: rec.log() };
}
/** 기기가 층 끝에 만드는 진행 (app.ts onClear / onDead 와 같다) */
function deviceResult(s: ReturnType<typeof botRecord>['s']): { data: TowerData; end: RunEnd } {
  const d = clone(s.data);
  if (s.over === 'clear') clearFloor(d, s.map.floor);
  else if (s.over === 'dead') die(d, s.map.floor);
  return { data: d, end: s.over ?? 'save' };
}
const wire = <T>(v: T): T => JSON.parse(JSON.stringify(v));

describe('결정적 수학 (엔진마다 같은 값)', () => {
  it('sin · cos · atan2 · hypot 는 Math 와 1e-14 안, 경험치 곡선 · 구역 배율은 Math.pow 와 똑같다', () => {
    for (let i = -2000; i <= 2000; i++) {
      const x = i * 0.0173;
      expect(Math.abs(sin(x) - Math.sin(x))).toBeLessThan(1e-14);
      expect(Math.abs(cos(x) - Math.cos(x))).toBeLessThan(1e-14);
      const y = Math.sin(i) * 300;
      expect(Math.abs(atan2(y, x) - Math.atan2(y, x))).toBeLessThan(1e-14);
      expect(Math.abs(hypot(x, y) - Math.hypot(x, y))).toBeLessThan(1e-12);
    }
    for (const [y, x] of [[0, 1], [1, 0], [0, -1], [-1, 0], [0, 0], [3, -4]]) expect(Math.abs(atan2(y, x) - Math.atan2(y, x))).toBeLessThan(1e-14);
    for (let l = 1; l <= MAX_LEVEL; l++) expect(expNeed(l)).toBe(Math.round(GROWTH.expCurve.a * Math.pow(l, GROWTH.expCurve.p)));
    for (let n = 0; n < 12; n++) expect(ipow(ZONE_RATE, n)).toBe(Math.pow(ZONE_RATE, n));
    expect(Math.abs(dpow(7.5, 1.3) / Math.pow(7.5, 1.3) - 1)).toBeLessThan(1e-14);
  });
});

describe('입력 기록', () => {
  it('입력 줄이기: 버튼은 그대로, 조이스틱은 1/20 단위', () => {
    const i = { mx: 0.731, my: -1.4, attack: true, skill: false, awaken: true, interact: false, potion: true, mana: true };
    expect(decodeInput(encodeInput(i))).toEqual({ ...i, mx: 0.75, my: -1 });
  });
});

describe('한 층 다시 돌리기 = 기기와 똑같은 결과', () => {
  const cases: [string, () => TowerData, number][] = [
    ['1층 (처음)', () => newData(1000), 777],
    ['5층 휴식층 (상점에서 산다)', () => ({ ...newData(1001), floor: 5, best: 4, coins: 900 }), 4242],
    ['10층 골렘', () => ({ ...startData(1002, 1, 11), floor: 10, best: 9 }), 99],
    ['51층 (6구역, 구슬 여럿 바꿔 끼움)', () => startData(1000, 51), 0x7fffffff],
  ];
  for (const [name, make, seed] of cases) {
    it(name, () => {
      const start = make();
      const { s, log } = botRecord(start, seed);
      expect(s.over).not.toBeNull();
      const dev = deviceResult(s);
      const v = verifyRun(wire(start), seed, wire(log), dev.end);
      expect(v.data).toEqual(dev.data);
      expect(v.ticks).toBe(s.tick);
      expect(v.cleared).toBe(dev.end === 'clear' ? start.floor : null);
    }, 60_000);
  }

  it('층 안 저장 (save): 메뉴에서 바꾼 것까지 그대로, 층은 그대로', () => {
    const start = { ...newData(1003), floor: 5, best: 4, coins: 900 };
    const { s, log } = botRecord(start, 5, 60 * 25);
    if (s.over) return; // 봇이 25초 안에 깼으면 볼 것 없음
    const v = verifyRun(wire(start), 5, log, 'save');
    expect(v.data).toEqual({ ...clone(s.data), floor: 5 });
  }, 60_000);
});

describe('고친 기록 · 거짓 결과는 거절', () => {
  const start = newData(1000);
  const seed = 777;
  const { s, log } = botRecord(start, seed);
  const end = deviceResult(s).end;
  const bad = (l: Partial<TowerLog>, e: RunEnd = end, sd = seed) => () => verifyRun(start, sd, { ...log, ...l }, e);

  it('봇 기록은 통과', () => {
    expect(end).toBe('clear');
    expect(() => verifyRun(start, seed, log, end)).not.toThrow();
  });
  it('끝을 바꾸면 (깼다 ↔ 쓰러졌다 ↔ 층 안)', () => {
    expect(bad({}, 'dead')).toThrow(ReplayError);
    expect(bad({}, 'save')).toThrow(ReplayError);
  });
  it('간격 수 · 입력을 고치면', () => {
    expect(bad({ ticks: log.ticks - 1 })).toThrow(ReplayError);
    expect(bad({ ticks: log.ticks + 1 })).toThrow(ReplayError);
    // 앞 절반만 (층을 깨지 못한 채 '깼다')
    const parts = log.inputs.split(',');
    expect(bad({ inputs: parts.slice(0, parts.length >> 1).join(',') })).toThrow(ReplayError);
    // 끝에 입력을 더 붙이면 (층이 끝난 뒤에도 돌린 것)
    expect(bad({ inputs: `${log.inputs},0:5`, ticks: log.ticks + 5 })).toThrow(ReplayError);
    expect(bad({ inputs: 'zz!:1' })).toThrow(ReplayError);
    expect(bad({ ticks: MAX_TICKS + 1 })).toThrow(ReplayError);
  });
  it('다른 씨앗 · 옛 규칙 판본', () => {
    // 다른 씨앗: 적이 많은 3층에서 (12-10 뒤 1층은 짧고 쉬워 씨앗이 달라도 봇의 판이 똑같이 끝날 수 있다)
    const s3 = { ...newData(1000), floor: 3, best: 2 };
    const r3 = botRecord(s3, seed);
    expect(r3.s.over).toBe('clear');
    expect(() => verifyRun(s3, seed + 1, r3.log, 'clear')).toThrow(ReplayError);
    expect(bad({ rules: TOWER_RULES - 1 })).toThrow(ReplayError);
  });
  it('하지 못하는 명령 (휴식층 밖에서 사기 · 없는 구슬 · 엉뚱한 종류 · 차례가 거꾸로)', () => {
    expect(bad({ cmds: '0.buy.potionL' })).toThrow(ReplayError);
    expect(bad({ cmds: '0.equip.dragon' })).toThrow(ReplayError);
    expect(bad({ cmds: '0.gift.coins' })).toThrow(ReplayError);
    expect(bad({ cmds: '5.use.potionS;2.use.potionS' })).toThrow(ReplayError);
    expect(bad({ cmds: `${(log.ticks + 3).toString(36)}.equip.-` })).toThrow(ReplayError);
  });
  it('기기가 보낸 진행 숫자는 쓰지 않는다: 판 처음 진행만 믿는다', () => {
    const v = verifyRun(start, seed, log, end);
    expect(v.data.level).toBe(s.data.level);
    expect(v.data.coins).toBe(s.data.coins);
  });
});
