/**
 * 아레나의 작은 그림: 티어 방패 여섯 개와 아레나 코인. 파일 없이 SVG 를 그 자리에서 만들어 <img> 로 쓴다 (다른 아이콘과 같은 크기 규칙을 그대로 받게).
 * 색은 그림의 물감이라 여기에 적는다 (화면의 색은 style.css 의 변수).
 */
const uri = (svg: string): string => 'data:image/svg+xml,' + encodeURIComponent(svg);
/** 밝은 색 · 어두운 색 · 테두리 */
const TIER_INK: [string, string, string][] = [
  ['#e0a070', '#a9673a', '#6b3d1c'], // 브론즈
  ['#eef3f7', '#9fb0bf', '#55677a'], // 실버
  ['#ffe58a', '#e9a81f', '#8a5a00'], // 골드
  ['#b9f2e6', '#3fb5a3', '#1d6a60'], // 플래티넘
  ['#cfe9ff', '#4f9fea', '#1f5a9e'], // 다이아
  ['#f0c8ff', '#a654d4', '#5c2585'], // 마스터
];
const swords = (ink: string): string =>
  `<g stroke="${ink}" stroke-width="4.5" stroke-linecap="round"><path d="M21 19 L43 41"/><path d="M43 19 L21 41"/></g>
   <g stroke="#fff" stroke-width="2" stroke-linecap="round"><path d="M21 19 L43 41"/><path d="M43 19 L21 41"/></g>
   <g stroke="${ink}" stroke-width="3" stroke-linecap="round"><path d="M35 41 L41 35"/><path d="M29 41 L23 35"/></g>`;
function tierSvg(t: number): string {
  const [a, b, c] = TIER_INK[t];
  // 아래의 점: 티어마다 하나씩 늘어난다. 마스터는 왕관
  const pips = t < 5
    ? Array.from({ length: t + 1 }, (_, i) => `<circle cx="${32 + (i - t / 2) * 6}" cy="50" r="2.3" fill="#fff" stroke="${c}" stroke-width="1"/>`).join('')
    : `<path d="M22 53 L20 44 L27 48 L32 41 L37 48 L44 44 L42 53 Z" fill="#ffe58a" stroke="${c}" stroke-width="1.5" stroke-linejoin="round"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>
    <path d="M32 3 L56 11 V31 C56 46 45 56 32 61 C19 56 8 46 8 31 V11 Z" fill="url(#g)" stroke="${c}" stroke-width="3" stroke-linejoin="round"/>
    <path d="M32 9 L50 15 V31 C50 42 42 50 32 54.5 C22 50 14 42 14 31 V15 Z" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="1.8" stroke-linejoin="round"/>
    ${swords(c)}${pips}</svg>`;
}
const TIERS = TIER_INK.map((_, t) => uri(tierSvg(t)));
/** 티어 방패 그림 (0 브론즈 … 5 마스터) */
export const tierArt = (t: number): string => TIERS[Math.min(Math.max(t, 0), TIERS.length - 1)];
/** 아레나 코인 */
export const COIN_ART = uri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff9a8a"/><stop offset="1" stop-color="#c8323f"/></linearGradient></defs>
  <circle cx="32" cy="32" r="27" fill="url(#g)" stroke="#7a1420" stroke-width="3.5"/><circle cx="32" cy="32" r="20.5" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="2"/>
  <g transform="translate(0 2)">${swords('#7a1420')}</g></svg>`);
