import type { ResId } from '../data/balance';

/**
 * 자원 아이콘. 코드로 그린 SVG (DESIGN.md: 굵은 갈색 외곽선 + 밝은 단색, 색은 shared/theme.css 의 변수).
 * 쌀 · 나무 · 돌 · 떡 · 엽전 · 특산품은 SpriteCook 그림 파일을 쓰고 (과일 · 물고기는 그림 파일이 생길 때까지 SVG — 생기면 FILES 에 더한다), SVG 는 시아코인 · 경험치 · 시간에 쓴다 (자원 SVG 는 남겨 둔다).
 */
const O = 'stroke="var(--outline)" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"';

const ART: Record<ResId | 'sia' | 'exp' | 'time', string> = {
  rice: `<ellipse cx="15" cy="30" rx="7" ry="11" transform="rotate(-25 15 30)" fill="var(--white)" ${O}/><ellipse cx="33" cy="30" rx="7" ry="11" transform="rotate(25 33 30)" fill="var(--white)" ${O}/><ellipse cx="24" cy="18" rx="7" ry="11" fill="var(--white)" ${O}/>`,
  wood: `<rect x="5" y="14" width="38" height="20" rx="10" fill="var(--ink-soft)" ${O}/><circle cx="34" cy="24" r="7" fill="var(--panel)" ${O}/><circle cx="34" cy="24" r="1.5" fill="var(--outline)"/>`,
  stone: `<path d="M8 36 l4 -18 l12 -8 l14 8 l4 16 l-10 6 h-16z" fill="var(--roulette-winter)" ${O}/><path d="M24 10 l-2 14 l-10 -6 M22 24 l12 6" fill="none" ${O}/>`,
  cake: `<rect x="8" y="12" width="32" height="26" rx="11" fill="var(--white)" ${O}/><circle cx="24" cy="25" r="5" fill="var(--pink)" ${O}/>`,
  fruit: `<circle cx="24" cy="27" r="14" fill="var(--pink)" ${O}/><path d="M24 15 q2 8 0 18" fill="none" ${O}/><ellipse cx="31" cy="11" rx="7" ry="4" fill="var(--win)" ${O}/>`,
  fish: `<path d="M6 24 q16 -16 32 0 q-16 16 -32 0z" fill="var(--team-a)" ${O}/><path d="M38 24 l7 -8 v16z" fill="var(--team-a)" ${O}/><circle cx="15" cy="22" r="2" fill="var(--outline)"/>`,
  coin: `<circle cx="24" cy="24" r="17" fill="var(--primary)" ${O}/><rect x="18" y="18" width="12" height="12" fill="var(--primary-deep)" ${O}/>`,
  special: `<rect x="11" y="16" width="26" height="26" rx="11" fill="var(--ink-soft)" ${O}/><rect x="15" y="8" width="18" height="9" rx="3" fill="var(--empty-line)" ${O}/>`,
  sia: `<circle cx="24" cy="24" r="18" fill="var(--team-a)" ${O}/><circle cx="24" cy="24" r="11" fill="var(--sky-mid)" ${O}/><path d="M28 19 q-8 -4 -8 2 q0 3 4 3 q4 0 4 3 q0 6 -8 2" fill="none" ${O}/>`,
  exp: `<polygon points="24,5 29.5,17.5 43,19 33,28 36,41.5 24,34.5 12,41.5 15,28 5,19 18.5,17.5" fill="var(--primary)" ${O}/>`,
  time: `<circle cx="24" cy="24" r="17" fill="var(--white)" ${O}/><path d="M24 13 v11 l8 5" fill="none" ${O}/>`,
};

export type IconId = keyof typeof ART;
/** 그림 파일(SpriteCook, public/art/icon-<자원>.png)이 있는 자원. 시아코인 · 경험치 · 시간은 SVG 그대로 */
const FILES: readonly IconId[] = ['rice', 'wood', 'stone', 'cake', 'coin', 'special'];
const BASE = `${import.meta.env.BASE_URL}art/`;
/** 아래 메뉴 아이콘 (SpriteCook, public/art/menu-<이름>.png). 그림을 못 불러오면 그림 글자로 바꾼다 */
export const menuIcon = (id: 'build' | 'residents' | 'requests' | 'monuments' | 'ranking', fallback: string) =>
  `<img class="mico" src="${BASE}menu-${id}.png" alt="" aria-hidden="true" draggable="false" onerror="this.replaceWith('${fallback}')">`;
export const icon = (id: IconId) =>
  FILES.includes(id)
    ? `<img class="ico" src="${BASE}icon-${id}.png" alt="" aria-hidden="true" draggable="false">`
    : `<svg class="ico" viewBox="0 0 48 48" aria-hidden="true">${ART[id]}</svg>`;
