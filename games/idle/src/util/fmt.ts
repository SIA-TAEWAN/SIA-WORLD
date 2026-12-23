/** 큰 숫자를 줄여서: 1,234 · 12.4만 · 3.2억 · 5.1조 */
const UNITS: [number, string][] = [[1e68, '무량대수'], [1e64, '불가사의'], [1e60, '나유타'], [1e56, '아승기'], [1e52, '항하사'], [1e48, '극'], [1e44, '재'], [1e40, '정'], [1e36, '간'], [1e32, '구'], [1e28, '양'], [1e24, '자'], [1e20, '해'], [1e16, '경'], [1e12, '조'], [1e8, '억'], [1e4, '만']];
export function fmt(n: number): string {
  if (!(n >= 0)) return '0';
  if (n < 10000) return Math.floor(n).toLocaleString('ko-KR');
  for (const [v, name] of UNITS) {
    if (n >= v) {
      const x = n / v;
      return `${x >= 100 ? Math.floor(x) : (Math.floor(x * 10) / 10).toFixed(1).replace(/\.0$/, '')}${name}`;
    }
  }
  return String(Math.floor(n));
}
/** 0.224 → '22.4%' */
export const pct = (v: number, digits = 1): string => `${(v * 100).toFixed(v * 100 >= 1000 ? 0 : digits).replace(/\.0+$/, '')}%`;
/** 초 → '8시간 20분' · '12분' */
export function dur(sec: number): string {
  const m = Math.floor(sec / 60);
  const h = Math.floor(m / 60);
  return h > 0 ? `${h}시간 ${m % 60}분` : m > 0 ? `${m}분` : `${Math.floor(sec)}초`;
}
/** 그림 주소 (public/ 아래). CSS 변수 · style 에 넣을 때도 온전한 주소를 쓴다 (빌드 base './' 함정) */
export const art = (path: string): string => new URL(`art/${path}`, document.baseURI).href;
export const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
