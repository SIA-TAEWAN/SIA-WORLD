import { art } from './fmt';

/** 창과 탭에 나오는 그림. 처음 열 때 빈칸이 보이지 않게 첫 화면에서 미리 받는다 (tests/warm.test.ts 가 폴더와 맞는지 본다) */
export const WARM: string[] = [
  ...'attendance check close dungeon el_earth el_fire el_water el_wind exp ghost goal guild happycoin lock new orb party quest rank settings skill smithy stat_luk stat_str stat_vit trophy'.split(' ').map((n) => `icons/${n}.webp`),
  ...'armor box_epic box_legendary coin exp_charm gloves helmet potion_small ring scroll shoes weapon'.split(' ').map((n) => `items/${n}.webp`),
  ...'earth earth_f fire fire_f water water_f wind wind_f'.split(' ').map((n) => `knights/${n}.webp`),
  ...'basic flame_slash flame_storm gaia_wrath gale_combo great_deluge guardian_wall healing_stream phoenix_descent quake sky_tempest storm_blades whirlpool'.split(' ').map((n) => `skills/${n}.webp`),
  ...'angel_1 azure_1 devil_1 tiger_1 tortoise_1 vermilion_1'.split(' ').map((n) => `pets/${n}.webp`),
];

const kept: HTMLImageElement[] = [];
/** 전투 화면을 받는 데 방해되지 않게 낮은 순서로 */
export function warmArt(): void {
  if (kept.length) return;
  for (const p of WARM) {
    const i = new Image();
    i.setAttribute('fetchpriority', 'low');
    i.src = art(p);
    kept.push(i);
  }
}
