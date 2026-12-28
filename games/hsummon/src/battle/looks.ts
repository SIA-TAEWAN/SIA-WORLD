/**
 * 캐릭터의 모습과 그림 주소. 기사 · 보스는 해피듀얼(games/hduel)의 그림 · 뼈대를, 몬스터 · 배경 · 이펙트 · 아이콘은 키우기(games/idle)의 것을
 * 빌드 때 가져다 쓴다 (복사하지 않는다). 몬스터의 2 · 3단계 그림과 천공의 성 3종은 이 게임의 그림이다 (public/art/units/<id>_<단계>.webp, ASSETS.md).
 * 그 자리에 파일이 있으면 그 단계는 그것을 쓴다.
 */
import { ELEM_COLOR, ELEM_CSS, FX_ELEM, ICON, RIG_URL, awakenArt, faceOf as duelFace, lookOf as duelLook, type Look } from '../../../hduel/src/board/looks';
import { CHAR, type Elem } from '../../../../supabase/functions/_shared/hsummon/data.ts';

const url = (g: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(g).map(([k, v]) => [k.slice(k.lastIndexOf('/') + 1).replace(/\.(webp|png)$/, ''), v]));
const MOB = url(import.meta.glob(['../../../idle/public/art/mobs/*.webp', '!**/*_wind.webp'], { eager: true, query: '?url', import: 'default' }) as Record<string, string>);
const OWN = url(import.meta.glob('../../public/art/units/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>);
/** 이 게임의 아이콘 (public/art/ui): 다이아 · 뽑기권 · 탭 · 상점 물건 (ASSETS.md). 키 그림은 아래 KEY_PIC 의 정해진 주소로만 쓴다 (두 번 싣지 않는다) */
export const UI = url(import.meta.glob(['../../public/art/ui/*.webp', '!**/key.webp'], { eager: true, query: '?url', import: 'default' }) as Record<string, string>);
/** 키 그림은 public 의 주소를 그대로 쓴다 — 불러오는 화면 (index.html 의 인라인 CSS) 이 먼저 받아 둔 것을 뽑기 배너가 다시 받지 않게 */
export const KEY_PIC = import.meta.env.BASE_URL + 'art/ui/key.webp';
export const FXA = url(import.meta.glob('../../../idle/public/art/fx/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>);
export const ITEM = url(import.meta.glob('../../../idle/public/art/items/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>);
export const SKILL_ICON = url(import.meta.glob('../../../idle/public/art/skills/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>);
const FIELDS = url(import.meta.glob(['../../../idle/public/art/fields/*.webp', '!**/*_near.webp'], { eager: true, query: '?url', import: 'default' }) as Record<string, string>);
/** 탑 · 천공의 성 전투 배경: 이 게임의 낮 그림 (public/art/ui/towerbg.webp), 없으면 해피듀얼의 탑 그림 */
const TOWER = UI.towerbg ?? (Object.values(import.meta.glob('../../../hduel/public/art/fields/tower.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>)[0]) ?? '';
export { ELEM_COLOR, ELEM_CSS, FX_ELEM, ICON, RIG_URL, awakenArt };
export type { Look };

/** 제 그림이 없는 몬스터는 닮은 몬스터에 색을 입힌다 (지금은 모두 제 그림이 있어 비어 있다) */
const STAND_IN: Record<string, { img: string; tint: number }> = {};
const mobKey = (c: string): string => STAND_IN[c]?.img ?? c.slice(2);
export function lookOf(c: string, st: number): Look {
  // 새 지역의 보스: 단계마다 제 그림 (1 … 4). 어느 단계의 파일이 없으면 바로 아래 단계 그림을 쓴다
  const own = OWN[c + '_' + st] ?? (c[0] === 'b' && OWN[c + '_1'] ? OWN[c + '_' + (st - 1)] ?? OWN[c + '_1'] : undefined);
  const d = CHAR[c];
  if (d.kind !== 'mob') {
    const big = [1, 1.08, 1.16, 1.24][st - 1] ?? 1;
    if (own) return { img: own, scale: d.kind === 'boss' ? big : 1 };
    const l = duelLook(c, st);
    // 듀얼은 ★1 보스를 작게(0.7) 그리지만, 여기서 보스는 전설 캐릭터다 — 기사보다 작아 보이지 않게 단계마다 크게 둔다
    if (d.kind !== 'boss') return l;
    // 키우기의 몬스터 그림을 빌려 쓰는 단계는 여백을 잘라 낸 대표 그림으로 (한쪽 여백 때문에 작고 치우쳐 보였다)
    const face = l.tint === undefined && l.img && Object.values(MOB).includes(l.img) ? duelFace(c) : l.img;
    return { ...l, img: face, scale: big };
  }
  if (own) return { img: own, scale: [0.8, 0.95, 1.1][st - 1] ?? 1 };
  // 키우기의 1단계 그림은 한쪽에 빈 여백이 있는 것이 있다 → 여백을 잘라 낸 대표 그림 (<id>_face, scripts/make-trim.py) 이 있으면 그것으로: 그림자 · 체력 막대와 몸이 어긋나지 않게
  return { img: OWN[c + '_face'] ?? MOB[mobKey(c)], tint: STAND_IN[c]?.tint, scale: [0.78, 0.92, 1.06][st - 1] ?? 1 };
}
/** 맞을 때 · 칠 때의 그림 (몬스터만, 있으면). 제 그림을 쓰는 단계에는 없다 — 1단계 모습으로 바뀌어 보이지 않게 */
export const poseOf = (c: string, pose: 'hit' | 'hurt', st = 1): string | undefined => (CHAR[c].kind === 'mob' && !OWN[c + '_' + st] ? MOB[mobKey(c) + '_' + pose] : undefined);
/** 카드 · 목록에 쓰는 그림. 빈 여백이 없는 그림이어야 한다 — 칸 가운데에 그림 파일의 가운데가 온다 (여백 있는 빌린 그림은 scripts/make-trim.py 가 잘라 둔 <id>_face) */
export function faceOf(c: string, st = 1): string {
  const d = CHAR[c];
  if (d.kind === 'mob') return OWN[c + '_' + st] ?? OWN[c + '_1'] ?? OWN[c + '_face'] ?? MOB[mobKey(c)];
  // 새 지역의 보스는 제 그림이 있다 (1 … 4단계 — 없는 단계는 바로 아래 단계 그림)
  if (OWN[c + '_1']) return OWN[c + '_' + st] ?? OWN[c + '_' + (st - 1)] ?? OWN[c + '_1'];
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
  // 지역 8 … 10 은 제 그림 (bg_8 … bg_10)
  if (region >= 8 && UI['bg_' + region]) return { far: UI['bg_' + region], bright: true };
  if (region >= 7) return { far: TOWER, bright: !!UI.towerbg };
  return { far: FIELDS[region + '_far'], ground: FIELDS[region + '_ground'] };
}

