/**
 * 이 게임만의 타격 · 스킬 소리 (ASSETS.md). sfx.ts 의 같은 이름을 갈아 끼운다: 파일 이름 = sfx() 에 넘기는 이름.
 * sfx.ts 를 빌려 쓰는 게임(멈춘 종)의 빌드에 실리지 않게 따로 둔다.
 */
export const OWN = Object.fromEntries(Object.entries(import.meta.glob('./snd/own/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>).map(([k, v]) => [k.slice(k.lastIndexOf('/') + 1, -4), v]));
/** 크기: 갈아 끼우기 전 소리와 같은 세기로 들리게 맞춘 값 */
export const OWN_VOL: Record<string, number> = { hit: 0.11, hit_heavy: 0.2, crit: 0.34, monster_die: 0.15, hurt: 0.4, w_bow: 0.27, w_magic: 0.25, skill_fire: 0.52, skill_water: 0.33, skill_wind: 0.45, skill_earth: 0.27, ult_cutin: 0.3, boss_charge: 0.38, roll: 0.12, shield: 0.38, warp: 0.19, trap: 0.17, chest: 0.26, strike: 0.46 };
