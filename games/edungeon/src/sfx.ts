/** 효과음 · 배경음. 소리 파일은 엘리멘탈 나이츠 키우기(games/idle) · 소환사(games/hsummon) 것을 같이 쓴다 */
import type { SoundModule } from './net/world';
const URLS = Object.fromEntries(Object.entries({
  ...import.meta.glob('../../idle/public/sfx/{boss_appear,coin,crit,enter,hit,hit_heavy,hurt,levelup,monster_die,skill_*,swing}.mp3', { eager: true, query: '?url', import: 'default' }),
  ...import.meta.glob('../../hsummon/public/sfx/{boss_charge,buy,claim,defeat,enhance,equip,gacha_hero,gacha_legend,gacha_rare,get_ticket,heal,promote,record,region_open,sell,shield,skill_dark,skill_lightning,tap,ui_close,ui_deny,ui_open,ult_cutin,victory}.mp3', { eager: true, query: '?url', import: 'default' }),
} as Record<string, string>).map(([k, v]) => [k.slice(k.lastIndexOf('/') + 1, -4), v]));
const VOL: Record<string, number> = { hit: 0.24, hit_heavy: 0.34, crit: 0.28, swing: 0.2, monster_die: 0.2, hurt: 0.4, coin: 0.22, tap: 0.6, heal: 0.4, skill_fire: 0.36, skill_water: 0.36, skill_wind: 0.36, skill_earth: 0.36, skill_lightning: 0.34, skill_dark: 0.36, step: 0.1 };
/** 한꺼번에 많이 나는 싸움 소리는 사이를 더 띄운다 */
const GAP: Record<string, number> = { hit: 70, crit: 110, monster_die: 90, coin: 80 };
let sound: SoundModule | null = null, on = false, scene = 'main';
const pool = new Map<string, HTMLAudioElement[]>(), last = new Map<string, number>();
export function initSfx(s: SoundModule | null): void {
  sound = s;
  addEventListener('pointerdown', () => { on = true; }, { once: true, capture: true });
  addEventListener('keydown', () => { on = true; }, { once: true, capture: true });
}
export function bgm(s: 'main' | 'boss'): void { scene = s; sound?.playBgm(__OWN_BGM__ ? 'edungeon' : 'dungeon', scene); }
export function sfx(name: string, rate = 1): void {
  const url = URLS[name], now = performance.now();
  if (!url || !on || document.hidden || sound?.isMuted() || now - (last.get(name) ?? -1e9) < (GAP[name] ?? 50)) return;
  last.set(name, now);
  let l = pool.get(name); if (!l) pool.set(name, (l = []));
  let a = l.find((x) => x.paused || x.ended);
  if (!a) { if (l.length >= 3) return; a = new Audio(url); (a as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = false; l.push(a); }
  a.volume = VOL[name] ?? 0.5; a.currentTime = 0; a.playbackRate = rate * (0.96 + Math.random() * 0.08);
  void a.play().catch(() => undefined);
}
