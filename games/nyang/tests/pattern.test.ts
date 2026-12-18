import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COLOR_IDS, CONST, PATTERN, PATTERN_IDS as RULE_PATTERN_IDS, kstDay, shelterKittens, shelterPatterns } from '../src/data/balance';
import { POSE_ART } from '../src/data/poses.gen';
import { RuleError, adopt, newState } from '../src/game/rules';
import { runAction } from '../../../supabase/functions/_shared/nyang/action';
import { cleanState } from '../../../supabase/functions/_shared/nyang/state-json';
import { PATTERNS, PATTERN_IDS, coatDot, coatName, isPattern, patternName, type ArtName } from '../src/ui/catart';

/** WebP 그림 크기 (VP8X 머리: 알파가 있는 손실 압축 WebP) */
function webpSize(file: URL): [number, number] {
  const b = readFileSync(file);
  expect(b.toString('latin1', 0, 4) + b.toString('latin1', 8, 16)).toBe('RIFFWEBPVP8X');
  return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
}
const file = (pattern: string, art: string) => new URL(`../public/art/cat/${pattern}/${art}.webp`, import.meta.url);
const T0 = 1_800_000_000;
const DAY0 = kstDay(T0);
/** day 부터 처음으로 조건이 맞는 날 */
const dayWhere = (ok: (day: number) => boolean) => {
  for (let d = DAY0; d < DAY0 + 400; d++) if (ok(d)) return d;
  throw new Error('no such day');
};
/** 그날 낮 12시 (KST) */
const noon = (day: number) => T0 + (day - DAY0) * 86400 - ((T0 + 9 * 3600) % 86400) + 12 * 3600;
const err = (f: () => unknown, msg: string) => {
  expect(f).toThrow(RuleError);
  expect(f).toThrow(msg);
};

describe('고양이 무늬 그림 (턱시도 · 삼색)', () => {
  it('무늬 id · 이름', () => {
    expect(PATTERN_IDS).toEqual(['tuxedo', 'calico']);
    expect(patternName('tuxedo')).toBe('턱시도');
    expect(patternName('calico')).toBe('삼색');
    expect(patternName(null)).toBe('');
    expect(isPattern('stripe')).toBe(false);
    expect(isPattern('toString')).toBe(false);
    // 화면의 표는 규칙의 무늬와 같은 id · 이름
    expect(Object.keys(PATTERNS)).toEqual([...RULE_PATTERN_IDS]);
    for (const p of PATTERN_IDS) expect(PATTERNS[p].name).toBe(PATTERN[p].name);
  });

  it('겉모습 이름 · 색 점: 무늬가 있으면 무늬, 없으면 털 색', () => {
    expect(coatName('black', 'tuxedo')).toBe('턱시도');
    expect(coatName('black', null)).toBe('검정');
    expect(coatName('cheese', 'stripe')).toBe('치즈');
    expect(coatDot('cheese', null)).toBe('rgb(255,186,102)');
    expect(coatDot('black', 'tuxedo')).toContain('gradient');
    expect(coatDot('white', 'calico')).toContain('rgb(255,186,102)');
  });

  it('무늬 그림은 흰 고양이와 같은 이름으로 모두 있고, 크기가 같다 (자세 · 무늬를 바꿔도 튀지 않게 — 걷기 8칸 · 핥기 8칸 포함)', () => {
    const arts = Object.keys(POSE_ART) as ArtName[];
    expect(arts.filter((a) => a.startsWith('walk-a'))).toHaveLength(8);
    expect(arts.filter((a) => a.startsWith('lick-'))).toHaveLength(8);
    for (const p of PATTERN_IDS) {
      for (const art of arts) {
        expect(existsSync(file(p, art)), `${p}/${art}`).toBe(true);
        expect(webpSize(file(p, art)), `${p}/${art}`).toEqual([POSE_ART[art].w, POSE_ART[art].h]);
      }
      // 쓰지 않는 그림은 올리지 않는다 (예전 걷기 4칸의 walk-3 · walk-4)
      expect(readdirSync(new URL(`../public/art/cat/${p}/`, import.meta.url)).sort()).toEqual(arts.map((a) => `${a}.webp`).sort());
    }
  });
});

describe('무늬 고양이 입양 (보호소에 온 날만 — 겉모습뿐)', () => {
  it('보호소: 무늬는 그 바탕색 자리에, 날마다 pattern_pct % 쯤', () => {
    for (const p of RULE_PATTERN_IDS) expect(COLOR_IDS).toContain(PATTERN[p].color);
    // 두 무늬의 바탕색은 서로 다르다 (한 자리에 둘이 올 수 없다)
    expect(new Set(RULE_PATTERN_IDS.map((p) => PATTERN[p].color)).size).toBe(RULE_PATTERN_IDS.length);
    const n = 1000;
    for (const p of RULE_PATTERN_IDS) {
      let days = 0;
      for (let d = DAY0; d < DAY0 + n; d++) if (shelterPatterns(d).includes(p)) days++;
      expect(Math.abs(days / n - CONST.pattern_pct / 100)).toBeLessThan(0.05);
    }
    for (let d = DAY0; d < DAY0 + 60; d++) {
      const kits = shelterKittens(d);
      expect(kits.map((k) => k.color)).toEqual([...COLOR_IDS]);
      const pats = shelterPatterns(d);
      for (const k of kits) expect(k.pattern).toBe(pats.find((p) => PATTERN[p].color === k.color) ?? null);
      // 같은 날은 언제 물어도 같다
      expect(shelterKittens(d)).toEqual(kits);
    }
  });

  it('무늬를 고르지 않으면 예전과 똑같이 무늬 없는 고양이', () => {
    const day = dayWhere((d) => shelterPatterns(d).includes('tuxedo'));
    const a = adopt(newState(), 'black', 'calm', '까망', noon(day));
    expect(a.state.cats[0]).toMatchObject({ color: 'black', pattern: null });
    expect(adopt(newState(), 'black', 'calm', '까망', noon(day), '').state).toEqual(a.state);
  });

  it('무늬 고양이: 온 날(과 자정을 넘긴 다음 날)에만, 그 바탕색으로만', () => {
    for (const p of RULE_PATTERN_IDS) {
      const color = PATTERN[p].color;
      // 그날은 오고 다음 날 · 그다음 날은 안 오는 날
      const day = dayWhere((d) => shelterPatterns(d).includes(p) && !shelterPatterns(d + 1).includes(p) && !shelterPatterns(d + 2).includes(p));
      const plain = adopt(newState(), color, 'calm', '나비', noon(day));
      const pat = adopt(newState(), color, 'calm', '나비', noon(day), p);
      expect(pat.state.cats[0].pattern).toBe(p);
      // 겉모습뿐: 무늬 말고는 상태가 하나도 다르지 않다
      expect({ ...pat.state, cats: pat.state.cats.map((c) => ({ ...c, pattern: null })) }).toEqual(plain.state);
      expect(adopt(newState(), color, 'calm', '나비', noon(day + 1), p).state.cats[0].pattern).toBe(p);
      err(() => adopt(newState(), color, 'calm', '나비', noon(day + 2), p), 'bad pattern');
      const other = COLOR_IDS.find((c) => c !== color)!;
      err(() => adopt(newState(), other, 'calm', '나비', noon(day), p), 'bad pattern');
    }
    const none = dayWhere((d) => !shelterPatterns(d).length && !shelterPatterns(d - 1).length);
    err(() => adopt(newState(), 'black', 'calm', '나비', noon(none), 'tuxedo'), 'bad pattern');
    err(() => adopt(newState(), 'black', 'calm', '나비', noon(none), 'stripe'), 'bad pattern');
    err(() => adopt(newState(), 'black', 'calm', '나비', noon(none), 'toString'), 'bad pattern');
  });

  it('서버 길(runAction): 네 번째 인자가 무늬 — 옛 화면처럼 세 개만 보내면 무늬 없음, 저장한 상태를 다시 읽어도 무늬가 남는다', () => {
    const day = dayWhere((d) => shelterPatterns(d).includes('calico'));
    const t = noon(day);
    const old = runAction(newState(), 'adopt', ['white', 'calm', '나비'], t);
    expect(old.state.cats[0].pattern).toBeNull();
    const r = runAction(newState(), 'adopt', ['white', 'calm', '나비', 'calico'], t);
    expect(r.state.cats[0]).toMatchObject({ color: 'white', pattern: 'calico' });
    expect(() => runAction(newState(), 'adopt', ['white', 'calm', '나비', 7], t)).toThrow('bad input');
    expect(() => runAction(newState(), 'adopt', ['cheese', 'calm', '나비', 'calico'], t)).toThrow('bad pattern');
    // 서버 JSON → 상태 (state-json): pattern 글자는 그대로, 없으면 null
    const back = cleanState(JSON.parse(JSON.stringify(r.state)));
    expect(back.cats[0].pattern).toBe('calico');
    // 이미 사는 고양이는 그대로: 다른 행동을 해도 무늬가 바뀌거나 생기지 않는다
    const fed = runAction(old.state, 'state', [true], t + 3600);
    expect(fed.state.cats[0].pattern).toBeNull();
    expect(runAction(r.state, 'state', [true], t + 3600).state.cats[0].pattern).toBe('calico');
  });
});
