/**
 * 유닛의 모습: 그림이 있는 13종은 원작 그림, 아직 없는 새 유닛 7종과 없는 단계는 가장 가까운 그림에 색 · 크기만 바꿔 쓴다 (PRD '그림 제작').
 * 그림은 games/idle/public 것을 빌드 때 가져온다 (복사하지 않는다). 새 그림이 생기면 public/art/units/<유닛>_<별>.webp 로 넣으면 그 단계는 그것을 쓴다.
 */
import { registerRigs } from '../../../idle/src/battle/rig-data';
import OWN_RIGS from '../data/rigs.gen.json';
import { UNIT, type Elem } from '../../../../supabase/functions/_shared/hduel/data.ts';

const url = (g: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(g).map(([k, v]) => [k.slice(k.lastIndexOf('/') + 1).replace(/\.(webp|png)$/, ''), v]));
/**
 * 뼈대 그림: 원작 네 기사(키우기 것) + 새 기사 여섯(public/art/rigs, scripts/make-rigs.py).
 * 키우기 것은 아래 KNIGHT 가 쓰는 여덟 장만 가져온다 (fire · water_f · wind · earth 와 그 _3). 엘리멘탈 소환사도 이 목록을 쓴다 — KNIGHT 를 바꾸면 여기도
 */
export const RIG_URL = {
  ...url(import.meta.glob('../../../idle/public/art/rigs/{fire,water_f,wind,earth}{,_3}.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>),
  ...url(import.meta.glob('../../public/art/rigs/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>),
};
registerRigs(OWN_RIGS);
const MOB = url(import.meta.glob('../../../idle/public/art/mobs/{king_slime,old_treant,lake_serpent,sphinx,frost_dragon,fallen_knight}.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>);
const FACE = url(import.meta.glob('../../../idle/public/art/knights/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>);
export const ICON = {
  ...url(import.meta.glob('../../../idle/public/art/icons/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>),
  ...url(import.meta.glob('../../public/art/icons/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>), // 새 원소 여섯의 아이콘
};
export const SKILL_ICON = url(import.meta.glob('../../../idle/public/art/skills/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>);
export const FX = url(import.meta.glob('../../../idle/public/art/fx/{fire,water,wind,earth}_{burst,slash}.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>);
export const FX2 = url(import.meta.glob('../../../idle/public/art/fx/{spark,ring,rune_circle,star,smoke,water_heal,earth_shield}.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>);
export const FIELD = url(import.meta.glob('../../../idle/public/art/fields/2_{far,ground}.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>);
/** 도전의 탑 배경 (한 장) */
export const TOWER_BG = (Object.values(import.meta.glob('../../public/art/fields/tower.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>)[0]) ?? '';
/**
 * 한 장짜리 전장 배경 (public/art/fields): meadow (AI 쉬움) · dusk (어려움) · arena (도전장 · 친선전) · tower · tower_2 · tower_3 (도전의 탑).
 * 탑의 bg_8 · bg_9 · bg_10 (심해 신전 · 정령의 정원 · 결정의 심장) 은 엘리멘탈 소환사의 전투 배경을 빌려 쓴다 (복사하지 않는다).
 * 그 판의 것 한 장만 받는다. 못 받으면 숲(FIELD — AI 보통의 전장)이 그대로 보인다
 */
export const FIELD_BG: Record<string, string> = {
  ...url(import.meta.glob('../../../hsummon/public/art/ui/bg_{8,9,10}.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>),
  ...url(import.meta.glob('../../public/art/fields/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>),
};
/** 아주 밝은 배경: 칸 · 유닛이 묻히지 않게 조금 어둡게 그린다 (scene.ts) */
export const BRIGHT_BG: ReadonlySet<string> = new Set(['bg_8', 'bg_9', 'bg_10']);
/** 도전의 탑: 세 단계마다 다른 전장 (1~3 · 4~6 · 7~9 · 10~12 · 13~15 · 16단계부터) */
const TOWER_BGS = ['tower', 'tower_2', 'bg_8', 'bg_9', 'tower_3', 'bg_10'];
/** 이 판의 배경 이름 ('' = 숲). 보이는 것만 바뀐다 — 규칙과 무관 */
export const fieldOf = (kind: string, level = 0): string => {
  const f = kind === 'tower' ? TOWER_BGS[Math.min(TOWER_BGS.length - 1, Math.floor((Math.max(1, level) - 1) / 3))] : kind === 'easy' ? 'meadow' : kind === 'hard' ? 'dusk' : kind === 'saved' || kind === 'friend' ? 'arena' : '';
  return f && FIELD_BG[f] ? f : kind === 'tower' && FIELD_BG.tower ? 'tower' : '';
};
/** 이 게임에만 있는 그림 (public/art/units, scripts/copy-art.py · 새로 그린 것) */
const OWN = url(import.meta.glob('../../public/art/units/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>);

export const ELEM_COLOR: Record<Elem, number> = { fire: 0xff7a3d, water: 0x4fb5f0, wind: 0x7de08a, earth: 0xd9a55b, lightning: 0xffe14d, nature: 0x8fd14f, poison: 0xb76cff, gravity: 0x6f7dff, light: 0xfff3b0, dark: 0x9a5cff };
export const ELEM_CSS: Record<Elem, string> = Object.fromEntries(Object.entries(ELEM_COLOR).map(([k, v]) => [k, `#${v.toString(16).padStart(6, '0')}`])) as Record<Elem, string>;
/** 기술 · 맞는 효과에 쓸 원작 4원소 그림 */
export const FX_ELEM: Record<Elem, string> = { fire: 'fire', water: 'water', wind: 'wind', earth: 'earth', lightning: 'wind', nature: 'earth', poison: 'water', gravity: 'earth', light: 'water', dark: 'fire' };

interface KnightLook { rig: string; tint?: number }
const KNIGHT: Record<string, KnightLook> = {
  k_fire: { rig: 'fire' }, k_water: { rig: 'water_f' }, k_wind: { rig: 'wind' }, k_earth: { rig: 'earth' },
  k_lightning: { rig: 'k_lightning' }, k_nature: { rig: 'k_nature' }, k_poison: { rig: 'k_poison' },
  k_gravity: { rig: 'k_gravity' }, k_light: { rig: 'k_light' }, k_dark: { rig: 'k_dark' },
};
const BOSS: Record<string, { img: string; tint?: number }> = {
  b_slime: { img: 'king_slime' }, b_treant: { img: 'old_treant' }, b_serpent: { img: 'lake_serpent' }, b_sphinx: { img: 'sphinx' }, b_dragon: { img: 'frost_dragon' },
  b_fallen: { img: 'fallen_knight' }, b_tower: { img: 'b_tower_3' }, b_giant: { img: 'b_giant_3' }, b_guardian: { img: 'b_guardian_3' }, b_sky: { img: 'frost_dragon', tint: 0xb9a2ff },
};
export interface Look {
  /** 뼈대 기사: 리그 이름 · 전직 모습(1 · 2 · 3) */
  rig?: string; look?: number;
  /** 그림 한 장 */
  img?: string;
  tint?: number;
  /** 그 유닛의 ★3 크기에 대한 비율 */
  scale: number;
}
export function lookOf(unit: string, star: number): Look {
  const own = OWN[`${unit}_${star}`];
  // 새로 그린 그림은 단계마다 따로 있다. 각성(★4)은 날개 · 기운까지 그림에 들어 있어 더 크게 놓는다
  if (own) return { img: own, scale: (UNIT[unit].kind === 'knight' ? [0.9, 0.95, 1.05, 1.3] : [0.7, 0.85, 1, 1.25])[star - 1] };
  if (UNIT[unit].kind === 'knight') {
    const k = KNIGHT[unit];
    return { rig: star >= 3 ? `${k.rig}_3` : k.rig, look: Math.min(star, 3), tint: k.tint, scale: [0.9, 0.95, 1, 1.08][star - 1] };
  }
  const b = BOSS[unit];
  return { img: OWN[b.img] ?? MOB[b.img], tint: b.tint, scale: [0.66, 0.82, 1, 1.12][star - 1] };
}
/** 카드 · 목록에 쓰는 그림 주소 */
export function faceOf(unit: string): string {
  const own = OWN[`${unit}_face`] ?? OWN[`${unit}_3`];
  if (own) return own;
  if (UNIT[unit].kind === 'knight') return FACE[KNIGHT[unit].rig];
  const b = BOSS[unit];
  return OWN[b.img] ?? MOB[b.img];
}
/** 아직 제 그림이 없는 유닛 (다른 유닛 그림에 색만 입힌 것) → 카드에 색을 입힌다 */
export const tintCss = (unit: string): string => {
  if (OWN[`${unit}_face`] || OWN[`${unit}_3`]) return '';
  const t = UNIT[unit].kind === 'knight' ? KNIGHT[unit].tint : BOSS[unit].tint;
  return t === undefined ? '' : `#${t.toString(16).padStart(6, '0')}`;
};
export const elemIcon = (e: Elem): string => ICON[`el_${e}`] ?? '';

/** ★4 각성 그림 (없으면 대표 그림) */
export const awakenArt = (unit: string): string => OWN[`${unit}_4`] ?? faceOf(unit);
