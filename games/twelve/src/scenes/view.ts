// 메뉴 화면(app.ts)도 쓰는 크기 · 글자 — Phaser 없이 읽히게 GameScene 밖에 둔다 (전투 화면은 처음 판을 열 때 불러온다)
import { itemDef } from '../data/items';
import type { Drop } from '../game/drops';

/** 기준 화면 크기 (세로 9:16). 더 긴 화면(아이폰 19.5:9 등)은 위아래로 더 보여 준다 — 띠를 남기지 않게 */
export const W = 720;
export const H = 1280;
export const H_MAX = 1600;
/** 화면 비율에 맞는 그림판 높이 (9:16 보다 넓은 화면은 기준 높이 그대로 두고 가운데에 맞춘다) */
export const viewHeight = (w: number, h: number) => (w > 0 && h > 0 ? Math.round(Math.min(H_MAX, Math.max(H, (W * h) / w))) : H);
/** 떨어진 것의 그림 글자 · 이름 */
export const dropIcon = (d: Drop) => (d.t === 'potion' ? (d.slot ? '💧' : '❤️') : d.t === 'stone' ? '💎' : d.t === 'key' ? '🗝️' : (itemDef(d.base)?.icon ?? '🎁'));
export const dropName = (d: Drop) =>
  d.t === 'potion' ? `${d.slot ? '마력' : '체력'} 물약(${'소중대'[d.size]})` : d.t === 'stone' ? `강화석 ${d.n}개` : d.t === 'key' ? '지형 열쇠' : (itemDef(d.base)?.name ?? '장비');
