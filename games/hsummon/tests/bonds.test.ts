import { describe, expect, it } from 'vitest';
import { BOND, BOND_N, bondDot, bondLv, bondNews, bondRead, bondSt, bondTotal, cleanBond } from '../../../supabase/functions/_shared/hsummon/bonds.ts';
import { BOND_LIMIT, BOND_TEXT } from '../../../supabase/functions/_shared/hsummon/bonds-text.ts';
import { CHAR, CHARS, K, maxStage } from '../../../supabase/functions/_shared/hsummon/data.ts';
import { Rng } from '../../../supabase/functions/_shared/hsummon/rng.ts';
import { RuleError, cleanState, dots, isAction, newState, runAction, type ActionId, type Char, type HsState } from '../../../supabase/functions/_shared/hsummon/rules.ts';

const T0 = Date.UTC(2026, 11, 24, 3, 0, 0);
/** 기사를 고른 계정 하나. own 으로 가진 캐릭터를 통째로 바꾼다 (번호 u 는 100 부터) */
function world() {
  const rng = new Rng(1);
  let s: HsState = newState(T0);
  const act = (a: ActionId, ...args: unknown[]) => {
    const copy = JSON.parse(JSON.stringify(s)) as HsState;
    const r = runAction(copy, a, args, { now: T0, rnd: () => rng.next(), sia: 0 });
    s = r.state;
    return r;
  };
  act('starter', 'k_fire');
  return {
    act, get s() { return s; }, set s(v: HsState) { s = v; },
    own: (...list: [c: string, lv: number][]) => {
      s.chars = list.map(([c, lv], i): Char => ({ u: 100 + i, c, st: Math.min(maxStage(CHAR[c]), Math.max(1, Math.ceil(lv / 20))), lv, tr: 0, lk: 0, g: [0, 0, 0] }));
      s.nid = 100 + list.length;
      s.team = [100, 0, 0, 0];
    },
  };
}
const err = (f: () => unknown): string => { try { f(); } catch (e) { if (e instanceof RuleError) return e.message; throw e; } return ''; };
const len = (t: string): number => [...t].length;
const TEXTS = Object.entries(BOND_TEXT);

describe('인연의 글', () => {
  // 한 방향만 본다: CHAR 에 아직 없는 id 의 글이 먼저 들어와 있는 것은 괜찮다 (새 캐릭터의 글을 미리 써 둔 것)
  it('CHAR 의 모든 캐릭터에 글이 있다 — 캐릭터를 새로 만들면 bonds-text.ts 에 그 id 의 글을 더한다', () => {
    expect(CHARS.map((c) => c.id).filter((id) => !Object.hasOwn(BOND_TEXT, id))).toEqual([]);
  });
  it('글마다: 소개 · 인사 1 ~ 2개 · 승리 · 필살기 대사 · 이야기 정확히 세 편 (편마다 4 ~ 6줄)', () => {
    expect(BOND_N).toBe(3);
    for (const [id, t] of TEXTS) {
      expect(t.intro, id).toBeTruthy();
      expect(t.win, id).toBeTruthy();
      expect(t.ult, id).toBeTruthy();
      expect(t.hi.length, id).toBeGreaterThanOrEqual(1);
      expect(t.hi.length, id).toBeLessThanOrEqual(2);
      expect(t.ch.length, id).toBe(BOND_N);
      for (const [i, ch] of t.ch.entries()) {
        expect(ch.t, `${id} ${i}`).toBeTruthy();
        expect(ch.l.length, `${id} ${i}`).toBeGreaterThanOrEqual(BOND_LIMIT.minLines);
        expect(ch.l.length, `${id} ${i}`).toBeLessThanOrEqual(BOND_LIMIT.maxLines);
      }
    }
  });
  it('길이: 대화 40자 · 필살기 14자 · 인사와 승리 24자 · 소개 40자 · 제목 12자', () => {
    expect(BOND_LIMIT).toMatchObject({ line: 40, ult: 14, say: 24, intro: 40, title: 12 });
    const over: string[] = [];
    const chk = (id: string, what: string, text: string, max: number): void => { if (len(text) > max) over.push(`${id} ${what} ${len(text)}/${max}: ${text}`); };
    for (const [id, t] of TEXTS) {
      chk(id, 'intro', t.intro, BOND_LIMIT.intro);
      chk(id, 'ult', t.ult, BOND_LIMIT.ult);
      chk(id, 'win', t.win, BOND_LIMIT.say);
      for (const h of t.hi) chk(id, 'hi', h, BOND_LIMIT.say);
      for (const [i, ch] of t.ch.entries()) {
        chk(id, `title ${i}`, ch.t, BOND_LIMIT.title);
        for (const [, text] of ch.l) chk(id, `line ${i}`, text, BOND_LIMIT.line);
      }
    }
    expect(over).toEqual([]);
  });
  it('말하는 이: 소환사(me)와 그 캐릭터(it)가 편마다 나오고, 그 밖은 아는 캐릭터의 id 뿐', () => {
    const bad: string[] = [];
    for (const [id, t] of TEXTS) for (const [i, ch] of t.ch.entries()) {
      const who = ch.l.map(([w]) => w);
      if (!who.includes('me') || !who.includes('it')) bad.push(`${id} ${i}: me · it 가 모두 나와야 한다`);
      for (const w of who) {
        if (w === 'me' || w === 'it') continue;
        // 지금 읽을 수 있는 캐릭터의 이야기에는 지금 있는 캐릭터만 나온다 (화면이 이름과 얼굴을 그린다)
        if (w === id || !(Object.hasOwn(CHAR, w) || (!Object.hasOwn(CHAR, id) && Object.hasOwn(BOND_TEXT, w)))) bad.push(`${id} ${i}: ${w}`);
      }
    }
    expect(bad).toEqual([]);
  });
  it('글자: 한글 · 숫자 · 띄어쓰기와 글꼴에 있는 문장 부호 (! ? , . ( ) ~ … —) 뿐, 앞뒤 · 겹친 빈칸 없음', () => {
    const ok = /^[가-힣0-9 !?,.()~…—]+$/;
    const bad: string[] = [];
    for (const [id, t] of TEXTS) {
      for (const text of [t.intro, t.win, t.ult, ...t.hi, ...t.ch.flatMap((ch) => [ch.t, ...ch.l.map(([, x]) => x)])]) {
        if (!ok.test(text) || text !== text.trim() || text.includes('  ')) bad.push(`${id}: ${text}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

describe('인연 숫자', () => {
  it('이야기는 레벨 10 · 30 · 50 에 열리고 다이아 5 · 10 · 15 를 준다 (캐릭터마다 30 까지)', () => {
    expect([...BOND.lv]).toEqual([10, 30, 50]);
    expect([...BOND.dia]).toEqual([5, 10, 15]);
    // 한 번뿐인 수입: 캐릭터 하나에 30 (뽑기 한 번 값) 을 넘지 않는다 — 모두 읽으면 캐릭터 수 × 30
    expect(BOND.dia.reduce((a, x) => a + x, 0)).toBeLessThanOrEqual(30);
    for (const d of BOND.dia) expect(Number.isSafeInteger(d) && d > 0).toBe(true);
  });
  it('문턱: 1 · 2 · 3단계의 레벨 구간에 하나씩 — 몬스터(3단계까지)도 끝 이야기까지 연다', () => {
    for (let i = 0; i < BOND_N; i++) {
      expect(BOND.lv[i]).toBeGreaterThan(i ? K.lvCap[i - 1] : 0);
      expect(BOND.lv[i]).toBeLessThanOrEqual(K.lvCap[i]);
    }
    for (const c of CHARS) expect(BOND.lv[BOND_N - 1], c.id).toBeLessThanOrEqual(K.lvCap[maxStage(c) - 1]);
    // 첫 이야기는 진급(같은 캐릭터 한 명 더) 없이 열린다
    expect(BOND.lv[0]).toBeLessThanOrEqual(K.lvCap[0]);
  });
  it('몬스터 · 기사 · 보스를 실제 동작으로 끝까지: 레벨업 → 진급 두 번 → 이야기 세 편, 다이아는 모두 30', () => {
    for (const c of ['m_slime', 'k_fire', 'b_slime']) {
      const w = world();
      w.own([c, 1], [c, 1], [c, 1], ['k_water', 1]);
      w.s.team = [103, 0, 0, 0];
      w.s.gold = 400_000; w.s.exp = 6000;
      const dia0 = w.s.dia;
      expect(bondSt(w.s, c, 0), c).toBe('lock');
      w.act('level', 100, 8);
      expect(err(() => w.act('bond', c, 0)), c).toBe('locked');
      w.act('level', 100, 1);
      expect(bondSt(w.s, c, 0), c).toBe('ready');
      expect(w.act('bond', c, 0).out.reward, c).toEqual({ dia: 5 });
      // 2단계 (같은 캐릭터 한 명) → 레벨 30
      w.act('level', 100, 10); w.act('fuse', 100, 101); w.act('level', 100, 9);
      expect(err(() => w.act('bond', c, 1)), c).toBe('locked');
      w.act('level', 100, 1);
      expect(w.act('bond', c, 1).out.reward, c).toEqual({ dia: 10 });
      // 3단계 (한 명 더) → 레벨 50: 몬스터는 여기가 마지막 단계다
      w.act('level', 100, 10); w.act('fuse', 100, 102); w.act('level', 100, 10);
      expect(w.s.chars.find((x) => x.u === 100), c).toMatchObject({ st: 3, lv: 50 });
      expect(w.act('bond', c, 2).out.reward, c).toEqual({ dia: 15 });
      expect(w.s.dia - dia0, c).toBe(30);
      expect(w.s.bond, c).toEqual({ [c]: 3 });
      expect(bondTotal(w.s), c).toBe(3);
      expect([0, 1, 2].map((i) => bondSt(w.s, c, i)), c).toEqual(['read', 'read', 'read']);
    }
  });
});

describe('bond 동작', () => {
  it("동작 목록에 'bond' 가 있다", () => {
    expect(isAction('bond')).toBe(true);
  });
  it('처음 읽으면 읽었다고 적고 다이아를 준다', () => {
    const w = world();
    w.own(['k_fire', 10]);
    const dia = w.s.dia;
    const r = w.act('bond', 'k_fire', 0);
    expect(r.out.reward).toEqual({ dia: 5 });
    expect(r.out.bond).toEqual({ c: 'k_fire', i: 0 });
    expect(r.spend).toBe(0);
    expect(w.s.dia).toBe(dia + 5);
    expect(w.s.bond).toEqual({ k_fire: 1 });
    expect(bondRead(w.s, 'k_fire')).toBe(1);
  });
  it('가지지 않은 캐릭터는 못 읽는다 (기사를 고르기 전에도)', () => {
    const w = world();
    w.own(['k_fire', 60]);
    expect(err(() => w.act('bond', 'k_water', 0))).toBe('no char');
    expect(err(() => w.act('bond', 'm_slime', 0))).toBe('no char');
    const fresh = newState(T0);
    expect(err(() => runAction(fresh, 'bond', ['k_fire', 0], { now: T0, rnd: () => 1, sia: 0 }))).toBe('no char');
    expect(w.s.bond).toEqual({});
  });
  it('레벨이 모자라면 잠겨 있다', () => {
    const w = world();
    w.own(['k_fire', 9]);
    expect(err(() => w.act('bond', 'k_fire', 0))).toBe('locked');
    w.own(['k_fire', 29]);
    w.act('bond', 'k_fire', 0);
    expect(err(() => w.act('bond', 'k_fire', 1))).toBe('locked');
    w.own(['k_fire', 49]);
    w.act('bond', 'k_fire', 1);
    expect(err(() => w.act('bond', 'k_fire', 2))).toBe('locked');
    expect(w.s.bond).toEqual({ k_fire: 2 });
  });
  it('차례대로만 읽는다', () => {
    const w = world();
    w.own(['b_slime', 60]);
    expect(err(() => w.act('bond', 'b_slime', 2))).toBe('not ready');
    expect(err(() => w.act('bond', 'b_slime', 1))).toBe('not ready');
    w.act('bond', 'b_slime', 0);
    expect(err(() => w.act('bond', 'b_slime', 2))).toBe('not ready');
    w.act('bond', 'b_slime', 1);
    w.act('bond', 'b_slime', 2);
    expect(w.s.bond).toEqual({ b_slime: 3 });
  });
  it('이미 읽은 이야기는 다시 적지 않는다 — 보상은 캐릭터마다 · 이야기마다 한 번뿐', () => {
    const w = world();
    w.own(['k_fire', 60], ['m_slime', 60]);
    w.act('bond', 'k_fire', 0);
    const dia = w.s.dia;
    expect(err(() => w.act('bond', 'k_fire', 0))).toBe('already');
    expect(w.s.dia).toBe(dia);
    // 다른 캐릭터의 같은 번호는 따로 센다
    expect(w.act('bond', 'm_slime', 0).out.reward).toEqual({ dia: 5 });
    w.act('bond', 'k_fire', 1); w.act('bond', 'k_fire', 2);
    for (const i of [0, 1, 2]) expect(err(() => w.act('bond', 'k_fire', i))).toBe('already');
    expect(w.s.dia).toBe(dia + 5 + 10 + 15);
    // 내보냈다가 다시 얻어도 읽은 기록은 남는다 (보상을 두 번 받지 못한다)
    w.own(['k_water', 1]);
    expect(err(() => w.act('bond', 'k_fire', 0))).toBe('no char');
    w.own(['k_fire', 60]);
    expect(err(() => w.act('bond', 'k_fire', 2))).toBe('already');
    expect(w.s.dia).toBe(dia + 5 + 10 + 15);
  });
  it('같은 캐릭터가 여럿이면 가장 높은 레벨로 본다', () => {
    const w = world();
    w.own(['k_fire', 5], ['k_fire', 30], ['k_fire', 1]);
    expect(bondLv(w.s, 'k_fire')).toBe(30);
    expect(bondLv(w.s, 'k_water')).toBe(0);
    expect([0, 1, 2].map((i) => bondSt(w.s, 'k_fire', i))).toEqual(['ready', 'wait', 'lock']);
    w.act('bond', 'k_fire', 0);
    expect([0, 1, 2].map((i) => bondSt(w.s, 'k_fire', i))).toEqual(['read', 'ready', 'lock']);
    w.act('bond', 'k_fire', 1);
    expect(err(() => w.act('bond', 'k_fire', 2))).toBe('locked');
  });
  it('인자가 이상하면 거절한다', () => {
    const w = world();
    w.own(['k_fire', 60]);
    const bad: unknown[][] = [
      [], ['k_fire'], [0, 'k_fire'], [null, 0], [['k_fire'], 0], [{ c: 'k_fire' }, 0],
      ['nope', 0], ['', 0], ['__proto__', 0], ['constructor', 0], ['toString', 0], ['K_FIRE', 0],
      ['k_fire', -1], ['k_fire', 3], ['k_fire', 1.5], ['k_fire', '0'], ['k_fire', null], ['k_fire', NaN], ['k_fire', Infinity], ['k_fire', [0]], ['k_fire', true],
    ];
    for (const args of bad) expect(err(() => w.act('bond', ...args)), JSON.stringify(args)).toBe('bad args');
    expect(w.s.bond).toEqual({});
  });
});

describe('인연: 저장과 빨간 점', () => {
  it('옛 저장 (bond 칸이 없다) 을 읽으면 빈 기록이고, 그대로 동작한다', () => {
    const w = world();
    w.own(['k_fire', 10]);
    const old = JSON.parse(JSON.stringify(w.s)) as Record<string, unknown>;
    delete old.bond;
    const s = cleanState(old, T0);
    expect(s.bond).toEqual({});
    expect(dots(s, T0).bond).toBe(true);
    const r = runAction(s, 'bond', ['k_fire', 0], { now: T0, rnd: () => 1, sia: 0 });
    expect(r.state.bond).toEqual({ k_fire: 1 });
    expect(cleanState(JSON.parse(JSON.stringify(r.state)), T0).bond).toEqual({ k_fire: 1 });
    expect(newState(T0).bond).toEqual({});
  });
  it('저장된 값이 이상하면 아는 캐릭터의 1 … 3 만 남긴다', () => {
    expect(cleanBond(undefined)).toEqual({});
    expect(cleanBond(null)).toEqual({});
    expect(cleanBond('x')).toEqual({});
    expect(cleanBond(7)).toEqual({});
    expect(cleanBond([1, 2, 3])).toEqual({});
    expect(cleanBond(JSON.parse('{"k_fire":9,"k_water":1.7,"k_wind":0,"k_earth":-2,"m_slime":"2","b_slime":null,"nope":2,"__proto__":3,"constructor":1,"k_dark":2}'))).toEqual({ k_fire: 3, k_water: 1, k_dark: 2 });
    const s = cleanState({ ...newState(T0), bond: { k_fire: 2, ghost: 3 } }, T0);
    expect(s.bond).toEqual({ k_fire: 2 });
    expect(bondTotal(s)).toBe(2);
  });
  it('빨간 점: 읽을 수 있는 새 이야기가 있을 때만 — 종류마다 가장 레벨이 높은 한 명에게', () => {
    const w = world();
    expect(dots(w.s, T0).bond).toBe(false);
    expect(bondDot(newState(T0))).toBe(false);
    w.own(['k_fire', 9], ['m_slime', 1]);
    expect(dots(w.s, T0).bond).toBe(false);
    w.own(['k_fire', 10], ['k_fire', 30], ['k_fire', 12], ['m_slime', 9], ['b_slime', 50]);
    expect(dots(w.s, T0).bond).toBe(true);
    // k_fire 는 레벨 30 인 101 번, b_slime 은 104 번 — m_slime 은 아직 잠겨 있다
    expect(bondNews(w.s).sort()).toEqual([101, 104]);
    w.act('bond', 'k_fire', 0); w.act('bond', 'k_fire', 1);
    expect(bondNews(w.s)).toEqual([104]);
    w.act('bond', 'b_slime', 0); w.act('bond', 'b_slime', 1); w.act('bond', 'b_slime', 2);
    expect(bondNews(w.s)).toEqual([]);
    expect(dots(w.s, T0).bond).toBe(false);
    // 레벨이 오르면 다시 켜진다
    w.s.chars[1].lv = 50; w.s.chars[1].st = 3;
    expect(dots(w.s, T0).bond).toBe(true);
    w.act('bond', 'k_fire', 2);
    expect(dots(w.s, T0).bond).toBe(false);
    expect(bondTotal(w.s)).toBe(6);
  });
});
