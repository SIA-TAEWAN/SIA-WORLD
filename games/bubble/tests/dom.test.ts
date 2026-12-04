import { describe, expect, it } from 'vitest';
import { esc, known, num } from '../src/ui/dom.ts';

// 둘이 하기: 상대 기기가 정한 값(presence 키 · 캐릭터 id · 결과 숫자)이 innerHTML 로 들어가기 전에 거르는 조각
describe('상대가 보낸 값 거르기', () => {
  it('esc: 속성 · 태그를 끊는 글자를 모두 바꾼다', () => {
    const bad = `x" onmouseover="alert(1)"><img src=x onerror='a()'>&`;
    const out = esc(bad);
    expect(out).not.toMatch(/[<>"']/);
    expect(out).toBe('x&#34; onmouseover=&#34;alert(1)&#34;&#62;&#60;img src=x onerror=&#39;a()&#39;&#62;&#38;');
    expect(esc('user-1234')).toBe('user-1234');
  });

  it('known: 아는 캐릭터 id 만, 나머지는 fallback', () => {
    const ids = ['rat', 'ox', 'cat'] as const;
    expect(known('ox', ids, 'rat')).toBe('ox');
    expect(known('cat', ids, 'rat')).toBe('cat');
    expect(known('"><img src=x onerror=a()>', ids, 'rat')).toBe('rat');
    expect(known('../../evil', ids, 'rat')).toBe('rat');
    expect(known('__proto__', ids, 'rat')).toBe('rat');
    expect(known(undefined, ids, 'rat')).toBe('rat');
    expect(known(3, ids, 'rat')).toBe('rat');
  });

  it('num: 숫자만 (문자열 · NaN · 무한은 null)', () => {
    expect(num(1200)).toBe(1200);
    expect(num(0)).toBe(0);
    expect(num('<b>1</b>')).toBeNull();
    expect(num(NaN)).toBeNull();
    expect(num(Infinity)).toBeNull();
    expect(num(null)).toBeNull();
  });
});
