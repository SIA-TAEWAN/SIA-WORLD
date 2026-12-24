/**
 * 캐릭터의 모습과 그림 주소. 기사 · 보스는 해피듀얼(games/hduel)의 그림 · 뼈대를, 몬스터 · 배경 · 이펙트 · 아이콘은 키우기(games/idle)의 것을
 * 빌드 때 가져다 쓴다 (복사하지 않는다). 몬스터의 2 · 3단계 그림과 천공의 성 3종은 이 게임의 그림이다 (public/art/units/<id>_<단계>.webp, ASSETS.md).
 * 그 자리에 파일이 있으면 그 단계는 그것을 쓴다.
 */
import { ELEM_COLOR, ELEM_CSS, FX_ELEM, ICON, RIG_URL, awakenArt, faceOf as duelFace, lookOf as duelLook, type Look } from '../../../hduel/src/board/looks';
import { CHAR, type Elem } from '../../../../supabase/functions/_shared/hsummon/data.ts';

const url = (g: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(g).map(([k, v]) => [k.slice(k.lastIndexOf('/') + 1).replace(/\.(webp|png)$/, ''), v]));
const MOB = url(import.meta.glob('../../../idle/public/art/mobs/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>);
const OWN = url(import.meta.glob('../../public/art/units/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>);
/** 이 게임의 아이콘 (public/art/ui): 다이아 · 뽑기권 · 탭 · 상점 물건 (ASSETS.md). 키 그림은 아래 KEY_PIC 의 정해진 주소로만 쓴다 (두 번 싣지 않는다) */
export const UI = url(import.meta.glob(['../../public/art/ui/*.webp', '!**/key.webp'], { eager: true, query: '?url', import: 'default' }) as Record<string, string>);
/** 키 그림은 public 의 주소를 그대로 쓴다 — 불러오는 화면 (index.html 의 인라인 CSS) 이 먼저 받아 둔 것을 뽑기 배너가 다시 받지 않게 */
export const KEY_PIC = import.meta.env.BASE_URL + 'art/ui/key.webp';
export const FXA = url(import.meta.glob('../../../idle/public/art/fx/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>);
export const ITEM = url(import.meta.glob('../../../idle/public/art/items/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>);
export const SKILL_ICON = url(import.meta.glob('../../../idle/public/art/skills/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>);
const FIELDS = url(import.meta.glob('../../../idle/public/art/fields/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>);
/** 탑 · 천공의 성 전투 배경: 이 게임의 낮 그림 (public/art/ui/towerbg.webp), 없으면 해피듀얼의 탑 그림 */
const TOWER = UI.towerbg ?? (Object.values(import.meta.glob('../../../hduel/public/art/fields/tower.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>)[0]) ?? '';
export { ELEM_COLOR, ELEM_CSS, FX_ELEM, ICON, RIG_URL, awakenArt };
export type { Look };

/** 제 그림이 없는 몬스터는 닮은 몬스터에 색을 입힌다 (지금은 모두 제 그림이 있어 비어 있다) */
const STAND_IN: Record<string, { img: string; tint: number }> = {};
const mobKey = (c: string): string => STAND_IN[c]?.img ?? c.slice(2);
export function lookOf(c: string, st: number): Look {
  const own = OWN[c + '_' + st];
  const d = CHAR[c];
  if (d.kind !== 'mob') return own ? { img: own, scale: 1 } : duelLook(c, st);
  if (own) return { img: own, scale: [0.8, 0.95, 1.1][st - 1] ?? 1 };
  return { img: MOB[mobKey(c)], tint: STAND_IN[c]?.tint, scale: [0.78, 0.92, 1.06][st - 1] ?? 1 };
}
/** 맞을 때 · 칠 때의 그림 (몬스터만, 있으면). 제 그림을 쓰는 단계에는 없다 — 1단계 모습으로 바뀌어 보이지 않게 */
export const poseOf = (c: string, pose: 'hit' | 'hurt', st = 1): string | undefined => (CHAR[c].kind === 'mob' && !OWN[c + '_' + st] ? MOB[mobKey(c) + '_' + pose] : undefined);
/** 카드 · 목록에 쓰는 그림 */
export function faceOf(c: string, st = 1): string {
  const d = CHAR[c];
  if (d.kind === 'mob') return OWN[c + '_' + st] ?? OWN[c + '_1'] ?? MOB[mobKey(c)];
  if (st >= 4) return awakenArt(c);
  return OWN[c + '_' + st] ?? duelFace(c);
}
/** 색을 입혀 쓰는 그림이면 그 색 (카드에도 입힌다) */
export const tintOf = (c: string): string => { const t = STAND_IN[c]?.tint; return t === undefined || OWN[c + '_1'] ? '' : '#' + t.toString(16).padStart(6, '0'); };
export const elemIcon = (e: Elem): string => ICON['el_' + e] ?? '';
/** 전투 배경: 지역 1 … 6 은 키우기의 들판(먼 그림 + 땅), 천공의 성 · 탑은 탑 그림, 일일 던전은 던전 그림 */
export interface Bg { far: string; ground?: string; /** 밝은 낮 그림: 전투 화면이 바닥 쪽을 살짝 눌러 글자 · 캐릭터가 묻히지 않게 한다 */ bright?: boolean }
export function bgOf(kind: 'stage' | 'tower' | 'dg', id: number): Bg {
  if (kind === 'dg') return { far: FIELDS['dg_' + (id % 3)] };
  const region = kind === 'tower' ? 7 : Math.floor(id / 10) + 1;
  if (region >= 7) return { far: TOWER, bright: !!UI.towerbg };
  return { far: FIELDS[region + '_far'], ground: FIELDS[region + '_ground'] };
}
/** 전투 하나에 쓰는 그림: 뼈대 기사는 뼈대 이름 (RIG_URL 의 키), 나머지는 그림 주소. aura = 발밑 마법진 (각성 · 초월 · 보스) 이 있는지 */
export interface FightPics { rigs: string[]; imgs: string[]; aura: boolean }
export function fightPics(units: readonly ({ c: string; st: number; tr?: number; boss?: boolean } | null)[], bg: Bg): FightPics {
  const rigs = new Set<string>(), imgs = new Set<string>();
  let aura = false;
  for (const u of units) {
    if (!u || !CHAR[u.c]) continue;
    const l = lookOf(u.c, Math.min(u.st, CHAR[u.c].kind === 'mob' ? 3 : 4));
    if (l.rig && (RIG_URL as Record<string, string>)[l.rig]) rigs.add(l.rig);
    else if (l.img) imgs.add(l.img);
    for (const p of ['hit', 'hurt'] as const) { const x = poseOf(u.c, p, Math.min(u.st, 3)); if (x) imgs.add(x); }
    aura ||= u.st >= 4 || (u.tr ?? 0) > 0 || !!u.boss;
  }
  if (bg.far) imgs.add(bg.far);
  if (bg.ground) imgs.add(bg.ground);
  return { rigs: [...rigs], imgs: [...imgs], aura };
}
/** 그 그림들의 주소 (전투 화면이 오기 전에 브라우저가 미리 받아 두게 할 때) */
export const picUrls = (p: FightPics): string[] => [...p.rigs.map((k) => (RIG_URL as Record<string, string>)[k]), ...p.imgs, ...(p.aura && FXA.rune_circle ? [FXA.rune_circle] : [])];
