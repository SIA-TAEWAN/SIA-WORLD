/** 장비 종류 그림 (SVG). 이름은 _shared/edungeon/gear.ts 의 pic. 세트 조각은 같은 모양을 세트 색으로 칠한다 */
type Pal = [main: string, light: string, dark: string, accent: string];
const STEEL: Pal = ['#aebccb', '#eef5fb', '#34303f', '#e0503a'], GOLD: Pal = ['#f3b63a', '#fff0b4', '#5e3410', '#e0452e'], LEATHER: Pal = ['#a8673a', '#dfa26a', '#40210f', '#ffc84a'], CLOTH: Pal = ['#7a5cc8', '#c3adf5', '#2b1c50', '#ffc84a'];
/** 세트마다의 색 (SETS 차례) */
const SETP: Pal[] = [['#e0592e', '#ffc07a', '#4a1610', '#ffe07a'], ['#3f8fe0', '#bfe6ff', '#14305e', '#e8fbff'], ['#6fd3b4', '#e4fff4', '#1c4a44', '#fff6b0'], ['#b98a4e', '#f0d39a', '#42290f', '#8fd06a'], ['#5c4a86', '#b9a4ee', '#1e1436', '#ff5a7a'], ['#4e62c4', '#d6deff', '#1a2150', '#ffe98a'], ['#6a2ca8', '#f0c8ff', '#1c0a34', '#ffe07a']];
const ln = (d: string, c: string, w: number) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const sh = (d: string, f: string, s: string, w = 2.6) => `<path d="${d}" fill="${f}" stroke="${s}" stroke-width="${w}" stroke-linejoin="round"/>`;
const ci = (x: number, y: number, r: number, f: string, s: string, w = 2.4) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}" stroke="${s}" stroke-width="${w}"/>`;
const ART: Record<string, [Pal, (m: string, l: string, d: string, a: string) => string]> = {
  // 무기
  sword: [STEEL, (m, l, d, a) => sh('M43 4 41 14 20 35l-6-6L35 7z', m, d) + ln('M39 9 19 29', l, 3) + sh('M9 25l14 14-3 3L6 28z', a, d) + ln('M12 36l-5 5', d, 8) + ln('M12 36l-5 5', '#a8673a', 3.5)],
  dagger: [STEEL, (m, l, d, a) => ['translate(0 3)', 'translate(48 3) scale(-1 1)'].map((t) => `<g transform="${t}">${sh('M39 5c0 11-5 17-13 22l-6-6C24 13 30 7 39 5z', m, d) + ln('M35 10c-2 6-6 9-11 13', l, 2.2) + sh('M16 19l11 11-3 3-11-11z', a, d, 2.2) + ln('M16 29l-6 7', d, 7.5) + ln('M16 29l-6 7', '#6fae5a', 3.2)}</g>`).join('')],
  axe: [STEEL, (m, l, d, a) => ln('M36 6 12 43', d, 8) + ln('M36 6 12 43', '#a8673a', 3.6) + sh('M25 8C15 6 7 11 5 22c6-3 10-3 15 2z', m, d) + sh('M35 14c8 5 10 14 5 23-2-6-5-9-12-9z', m, d) + ln('M8 18c3-5 7-7 12-7M39 33c2-5 1-9-2-13', l, 2.4) + ci(28, 18, 3.6, a, d)],
  hammer: [STEEL, (m, l, d, a) => ln('M28 20 10 43', d, 8.5) + ln('M28 20 10 43', '#a8673a', 4) + sh('M18 10 27 3l17 20-9 8z', m, d) + ln('M22 11l5-4', l, 3) + sh('M24 17l9-7 5 6-9 7z', a, d, 2.2)],
  staff: [CLOTH, (m, l, d, a) => ln('M30 19 11 43', d, 7.5) + ln('M30 19 11 43', '#a8673a', 3.4) + ln('M25 21c-5-6-3-15 5-17M36 24c7-2 10-10 5-16', d, 7) + ln('M25 21c-5-6-3-15 5-17M36 24c7-2 10-10 5-16', a, 3) + ci(33, 14, 6.5, m, d) + ci(31, 12, 2, l, l, 0)],
  great: [['#d8c4b4', '#fff4e4', '#34202a', '#ff6a2a'], (m, l, d, a) => sh('M45 2 43 17 22 38l-12-12L31 5z', m, d) + ln('M39 9 17 31', a, 5) + ln('M35 6 14 27', l, 2) + sh('M5 24l19 19-4 4L1 28z', a, d) + ln('M11 37l-6 6', d, 9) + ln('M11 37l-6 6', '#a8673a', 4)],
  spear: [STEEL, (m, l, d, a) => ln('M31 17 6 42', d, 7) + ln('M31 17 6 42', '#8fb4d8', 3) + sh('M45 3 41 19 34 22 26 14 29 7z', m, d) + ln('M41 7 32 16', l, 2.6) + sh('M23 15l10 10-4 3-9-9z', a, d, 2.2)],
  glaive: [STEEL, (m, l, d, a) => ln('M28 22 6 44', d, 7.5) + ln('M28 22 6 44', '#4a6aa8', 3.4) + sh('M26 25c2-9 7-18 19-22 1 14-4 24-15 28l-5-3z', m, d) + ln('M42 7c-1 9-5 15-11 19', l, 2.6) + sh('M21 21l9 9-3 4-10-10z', a, d, 2.2) + sh('M21 20c-3-1-5-3-6-7 4 0 7 1 9 4z', m, d, 2)],
  twin: [STEEL, (m, l, d, a) => ['', 'translate(48 0) scale(-1 1)'].map((t) => `<g transform="${t}">${sh('M43 4 41 13 19 34l-5-5L34 7z', m, d) + ln('M39 8 19 28', l, 2.2) + sh('M10 25l12 12-3 3L7 28z', a, d, 2.2) + ln('M11 36l-5 5', d, 7) + ln('M11 36l-5 5', '#6fae5a', 3)}</g>`).join('')],
  bow: [GOLD, (m, l, d, a) => ln('M39 5 9 41', '#fff8c8', 1.8) + ln('M39 5C44 26 34 40 9 41', d, 9) + ln('M39 5C44 26 34 40 9 41', '#7a52c8', 4.6) + ln('M37 25c-2 5-6 9-10 11', a, 5) + ln('M8 9 33 32', d, 5) + ln('M8 9 33 32', m, 2.2) + sh('M41 40 30 36l7-7z', l, d, 2) + sh('M4 5l8 2-1 6-6-1z', m, d, 2)],
  xbow: [GOLD, (m, l, d, a) => ln('M10 42 34 18', d, 11) + ln('M10 42 34 18', '#7a52c8', 6) + ln('M14 15 24 28 38 33', '#fff8c8', 1.8) + ln('M13 14C22 6 34 6 38 11 43 16 43 27 37 34', d, 8.5) + ln('M13 14C22 6 34 6 38 11 43 16 43 27 37 34', m, 4.2) + ln('M20 32 40 10', d, 4.6) + ln('M20 32 40 10', l, 2) + sh('M46 3l-3 12-9-9z', l, d, 2) + sh('M14 33l6 6-4 8-5-4z', a, d, 2)],
  tome: [CLOTH, (m, l, d, a) => sh('M3 13c8-4 15-4 21 1 6-5 13-5 21-1v28c-8-3-15-3-21 2-6-5-13-5-21-2z', m, d) + sh('M7 10c7-3 12-2 17 3v25c-5-4-10-5-17-3z', '#fff3dc', d, 2) + sh('M41 10c-7-3-12-2-17 3v25c5-4 10-5 17-3z', '#fff3dc', d, 2) + sh('M24 3l6 9-6 9-6-9z', a, d, 2) + ln('M11 19c3-1 5 0 8 1M11 25c3-1 5 0 8 1M37 19c-3-1-5 0-8 1M37 25c-3-1-5 0-8 1', l, 2)],
  // 보조 무기
  shield: [STEEL, (m, l, d, a) => sh('M24 4 41 9v14c0 11-8 17-17 21C15 40 7 34 7 23V9z', m, d) + sh('M24 9 36 13v10c0 8-5 12-12 16z', l, l, 0) + ln('M24 10v28M12 21h24', a, 4.5)],
  book: [CLOTH, (m, _l, d, a) => sh('M8 9c0-3 2-5 5-5h26v34H13c-3 0-5 2-5 4z', m, d) + sh('M8 40c0-3 2-5 5-5h26v8H13c-3 0-5-1-5-3z', '#fff3dc', d) + ln('M14 5v29', d, 2) + sh('M27 11l3 6 6 1-4 5 1 6-6-3-6 3 1-6-4-5 6-1z', a, d, 1.8)],
  orb: [CLOTH, (m, l, d, a) => sh('M11 36h26l4 8H7z', a, d) + ci(24, 21, 16, m, d, 2.8) + ci(18, 14, 4.5, l, l, 0) + ln('M14 28c5 6 15 6 20-1', l, 2.2)],
  spike: [STEEL, (m, l, d, a) => sh('M42 5 25 30l-6-5z', m, d) + ln('M37 11 23 27', l, 2.2) + sh('M12 22c6-1 13 5 13 12l-5 1c0-5-4-8-9-8z', a, d) + ln('M16 31l-8 9', d, 8) + ln('M16 31l-8 9', '#6a4a86', 3.5)],
  // 투구
  helm: [STEEL, (m, l, d, a) => sh('M24 8c-12 0-17 8-17 19v13l9 4V28l8-3 8 3v16l9-4V27C41 16 36 8 24 8z', m, d) + ln('M12 25c1-7 4-11 9-12', l, 3) + sh('M24 3c8 0 13 4 14 10-5-4-9-4-14-4s-9 0-14 4C11 7 16 3 24 3z', a, d)],
  hood: [CLOTH, (m, l, d, a) => sh('M24 4C12 8 6 20 7 42c6 2 11 2 17 2s11 0 17-2C42 20 36 8 24 4z', m, d) + sh('M24 14c-7 3-10 9-10 17 0 6 4 9 10 9s10-3 10-9c0-8-3-14-10-17z', '#1b1220', d, 2) + ln('M12 28c1-7 4-13 9-17', l, 2.4) + ci(19.5, 29, 2, a, a, 0) + ci(28.5, 29, 2, a, a, 0)],
  crown: [GOLD, (m, l, d, a) => sh('M5 14l10 9 9-16 9 16 10-9-4 25H9z', m, d) + ln('M11 34h26', d, 2) + ln('M12 22l3 8', l, 2.4) + sh('M24 20l5 6-5 6-5-6z', a, d, 2) + ci(5.5, 13, 2.6, a, d, 1.8) + ci(42.5, 13, 2.6, a, d, 1.8) + ci(24, 6, 2.6, a, d, 1.8)],
  // 갑옷
  plate: [STEEL, (m, l, d, a) => sh('M14 6l10 5 10-5 10 6-3 11-6-1v21H13V22l-6 1-3-11z', m, d) + sh('M16 15c5 4 11 4 16 0v9c-5 4-11 4-16 0z', l, d, 1.8) + ln('M15 32h18M24 26v16', d, 2) + ci(24, 21, 3, a, d, 1.8)],
  mail: [STEEL, (m, l, d, a) => sh('M15 6c5 4 13 4 18 0l11 7-4 10-6-2v22H14V21l-6 2-4-10z', m, d) + ln('M17 16h14M16 22h16M16 28h16M16 34h16M20 13v28M28 13v28', d, 1.3) + ln('M14 40h20', a, 4) + ln('M10 13l4-3', l, 2.4)],
  robe: [CLOTH, (m, l, d, a) => sh('M17 5h14l12 14-6 6-3-3 5 21H9l5-21-3 3-6-6z', m, d) + sh('M20 5l4 9 4-9z', l, d, 1.8) + ln('M24 15v27', a, 3) + ln('M15 27h18', a, 3.4) + ln('M16 36l-2 5', l, 2.2)],
  leather: [LEATHER, (m, l, d, a) => sh('M14 6c3 5 17 5 20 0l8 8-5 9-3-2 1 22H13l1-22-3 2-5-9z', m, d) + ln('M24 12v30', d, 2) + ln('M19 18l10 4M29 18l-10 4M19 27l10 4M29 27l-10 4', a, 2.2) + ln('M12 13l3-3', l, 2.6)],
  // 장갑
  gauntlet: [STEEL, (m, l, d, a) => sh('M13 44V29L8 20c-1-4 4-6 6-2l3 5V8c0-4 6-4 6 0V6c0-4 6-4 6 0v3c0-4 6-3 6 0v5c1-3 5-2 5 1v14l-4 8v7z', m, d) + ln('M13 35h23', a, 4) + ln('M20 11v9M26 9v11M32 12v8', l, 2)],
  glove: [LEATHER, (m, l, d, a) => sh('M13 44V29L8 20c-1-4 4-6 6-2l3 5V9c0-4 6-4 6 0V7c0-4 6-4 6 0v2c0-4 6-3 6 1v5c1-3 5-2 5 1v13l-4 8v7z', m, d) + sh('M11 36h27v8H11z', l, d, 2.2) + ln('M23 10v11M29 10v11M35 13v9', d, 1.6) + ci(25, 40, 1.8, a, d, 1.2)],
  mitt: [CLOTH, (m, l, d, a) => sh('M12 34V26L7 19c-1-4 4-6 6-2l4 4V11c0-8 21-8 21 2v13l-3 8z', m, d) + sh('M9 34h30l2 10H7z', l, d, 2.2) + sh('M27 12l3 5 5 1-4 4 1 5-5-2-5 2 1-5-4-4 5-1z', a, d, 1.6)],
  // 허리띠
  belt: [LEATHER, (m, l, d, a) => sh('M3 19c9-5 33-5 42 0v11c-9 5-33 5-42 0z', m, d) + ln('M6 21c9-3 27-3 36 0', l, 1.8) + sh('M16 13h16c2 0 3 1 3 3v15c0 2-1 3-3 3H16c-2 0-3-1-3-3V16c0-2 1-3 3-3z', a, d) + sh('M20 19h8v9h-8z', d, d, 1)],
  chain: [STEEL, (m, l, d, a) => [6, 14, 34, 42].map((x) => ci(x, 24, 5, 'none', d, 6) + ci(x, 24, 5, 'none', m, 2.8)).join('') + sh('M24 9l13 15-13 15-13-15z', m, d) + sh('M24 15l8 9-8 9-8-9z', a, d, 2) + ln('M19 21l5-5', l, 2.2)],
  sash: [CLOTH, (m, l, d, a) => sh('M3 16c10-4 32-4 42 0v11c-10 4-32 4-42 0z', m, d) + ln('M7 21c10-3 24-3 34 0', l, 2) + sh('M27 25l9 19-8-2-5-14z', m, d) + sh('M22 26l1 18-8-3 2-15z', m, d) + ci(24, 23, 6.5, a, d)],
  // 신발
  boots: [LEATHER, (m, l, d, a) => sh('M14 4h16v21l11 7c3 2 3 5 3 8H12c1-10 2-20 2-36z', m, d) + sh('M12 38h32v6H12z', d, d, 1) + sh('M12 4h20v7H12z', l, d, 2.2) + ln('M23 19h7M22 25h8', a, 2.6)],
  greaves: [STEEL, (m, l, d, a) => sh('M14 4h16v21l12 7c3 2 2 5 2 11H12c1-10 2-23 2-39z', m, d) + sh('M12 12c3-5 17-5 20 0-3 6-17 6-20 0z', a, d, 2.2) + ln('M14 24h15M30 30l-6 13M36 33l-4 10', d, 2) + ln('M17 21v-3', l, 2.6)],
  feather: [CLOTH, (m, l, d, a) => sh('M18 9h14v16l10 7c3 2 2 5 2 8H15c1-8 3-18 3-31z', m, d) + sh('M20 11C12 4 6 5 3 9c4 0 5 2 5 3-2 0-3 1-4 3 4 0 6 1 7 3 3 3 6 3 9 2z', '#fff', d, 2.2) + sh('M14 38h30v6H14z', a, d, 2) + ln('M25 20h7', l, 2.4)],
  // 목걸이
  neck: [['#5ab4ff', '#d9f1ff', '#3a2412', '#ffc84a'], (m, l, d, a) => ln('M9 5c0 17 6 24 15 24S39 22 39 5', d, 6) + ln('M9 5c0 17 6 24 15 24S39 22 39 5', a, 3) + sh('M24 24l8 9-8 11-8-11z', m, d) + sh('M24 28l4 5-4 3-4-3z', l, l, 0)],
  charm: [LEATHER, (m, l, d, a) => ln('M12 4c1 9 5 13 12 14 7-1 11-5 12-14', d, 5) + ln('M12 4c1 9 5 13 12 14 7-1 11-5 12-14', l, 2.2) + sh('M14 17h20l3 22-13 6-13-6z', m, d) + ln('M24 22v15M18 27h12M19 34h10', a, 3)],
  pendant: [GOLD, (m, l, d, a) => ln('M10 4c1 10 6 16 14 17 8-1 13-7 14-17', d, 5) + ln('M10 4c1 10 6 16 14 17 8-1 13-7 14-17', m, 2.4) + ci(24, 32, 11.5, m, d, 2.8) + ci(24, 32, 6.5, a, d, 2) + ci(21.8, 29.8, 1.7, l, l, 0)],
  // 반지
  band: [GOLD, (m, l, d) => ci(24, 26, 14, 'none', d, 11) + ci(24, 26, 14, 'none', m, 6) + ln('M13 20c2-4 5-6 9-7', l, 2.6)],
  gemring: [['#e8edf5', '#fff', '#34303f', '#ff4a6a'], (m, l, d, a) => ci(24, 30, 12.5, 'none', d, 9.5) + ci(24, 30, 12.5, 'none', m, 4.8) + sh('M16 4h16l6 7-14 13L10 11z', a, d) + ln('M17 9h9', l, 2.6)],
  signet: [GOLD, (m, l, d, a) => ci(24, 30, 12.5, 'none', d, 9.5) + ci(24, 30, 12.5, 'none', m, 4.8) + sh('M11 6h26v13c-7 6-19 6-26 0z', m, d) + sh('M24 8l3 4-3 5-3-5z', a, d, 1.6) + ln('M15 10v6', l, 2.4)],
};
/** set: 세트 번호 (−1 없음) */
export const gearArt = (pic: string, set = -1): string => { const [p, f] = ART[pic] ?? ART.sword; return `<svg viewBox="0 0 48 48" aria-hidden="true">${f(...(SETP[set] ?? p))}</svg>`; };
export const hasArt = (pic: string): boolean => pic in ART;
