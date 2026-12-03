/**
 * 서버(tank-finish)와 같이 쓰는 규칙(supabase/functions/_shared/tank)에는 엔진마다 마지막 자리가 다를 수 있는
 * Math.sin · cos · atan2 · exp · pow · hypot … 와 `**` 를 쓰지 않는다 (dmath.ts 의 dsin · dcos · datan2 · dexp · dpow · dhypot · sq 로).
 * 주석 · 문자열은 빼고 찾는다.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../../../supabase/functions/_shared/tank', import.meta.url));
const BANNED = /\bMath\.(sin|cos|tan|asin|acos|atan|atan2|sinh|cosh|tanh|asinh|acosh|atanh|exp|expm1|log|log2|log10|log1p|pow|hypot|cbrt)\b|\*\*/;

function files(d: string): string[] {
  return readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });
}

/** 주석 · 문자열 · 템플릿을 지운다 (정규식 리터럴은 규칙 코드에 없다) */
function codeOnly(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '')
    .replace(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g, "''");
}

describe('공유 규칙의 결정적 수학', () => {
  it('_shared/tank 에 Math.sin · cos · atan2 · exp · pow · hypot · ** 가 없다', () => {
    const list = files(dir);
    expect(list.length).toBeGreaterThan(10);
    const bad: string[] = [];
    for (const f of list) {
      codeOnly(readFileSync(f, 'utf8'))
        .split('\n')
        .forEach((line, i) => {
          if (BANNED.test(line)) bad.push(`${f.slice(dir.length + 1)}:${i + 1}: ${line.trim()}`);
        });
    }
    expect(bad).toEqual([]);
  });

  it('찾는 식이 잡아야 할 것을 잡는다', () => {
    expect(BANNED.test(codeOnly('const d = Math.hypot(a, b);'))).toBe(true);
    expect(BANNED.test(codeOnly('const d = a ** 2;'))).toBe(true);
    expect(BANNED.test(codeOnly('/** x ** 2 */ const d = sq(a); // Math.sin'))).toBe(false);
    expect(BANNED.test(codeOnly('const d = Math.sqrt(a) + Math.floor(b);'))).toBe(false);
  });
});
