/** 아이콘 그림. 파일은 art/ic-<이름>.webp (144px). 장비 이름은 _shared/edungeon/gear.ts 의 pic. 세트 조각은 같은 그림을 세트 색으로 물들인다 */
const FILES = Object.fromEntries(Object.entries(import.meta.glob<string>('../art/ic-*.webp', { eager: true, query: '?url', import: 'default' })).map(([k, v]) => [k.slice(k.lastIndexOf('/ic-') + 4, -5), v]));
/** 세트마다의 물들이기 (SETS 차례). CSS 의 .ico 가 --t 를 쓴다 */
const TINT = [
  'sepia(1) hue-rotate(336deg) saturate(2.8) brightness(0.99)',
  'sepia(1) hue-rotate(172deg) saturate(2.8) brightness(1.00)',
  'sepia(1) hue-rotate(123deg) saturate(2.4) brightness(1.03)',
  'sepia(1) hue-rotate(356deg) saturate(2.2) brightness(0.98)',
  'sepia(1) hue-rotate(220deg) saturate(1.8) brightness(0.93)',
  'sepia(1) hue-rotate(192deg) saturate(2.3) brightness(0.99)',
  'sepia(1) hue-rotate(232deg) saturate(2.5) brightness(0.94)',
];
export const hasArt = (n: string): boolean => n in FILES;
export const ico = (n: string, tint = ''): string => `<img class="ico" alt="" src="${FILES[n]}"${tint && ` style="--t:${tint}"`} />`;
/** set: 세트 번호 (−1 없음) */
export const gearArt = (pic: string, set = -1): string => ico(hasArt(pic) ? pic : 'sword', TINT[set] ?? '');
