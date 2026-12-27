/** 내용 데이터 모음: 장 파일(ch1.ts …)은 있는 대로 읽는다 */
import type { Chapter, Ending, Note, Scene, Side, Zone } from './types.ts';

const mods = import.meta.glob<Record<string, unknown>>('./{ch[0-9],side,endings}.ts', { eager: true });
const pick = <T>(file: string, key: string): T | undefined => mods[`./${file}.ts`]?.[key] as T | undefined;

export const CHAPTERS: Chapter[] = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => pick<Chapter>(`ch${n}`, `ch${n}`)).filter((c): c is Chapter => !!c);
export const SIDES: Side[] = pick<Side[]>('side', 'SIDES') ?? [];
/** 서브 이야기의 장면 · 쪽지 · 숨은 보스방 */
export const SIDE_SCENES: Record<string, Scene> = pick<Record<string, Scene>>('side', 'SIDE_SCENES') ?? {};
export const SIDE_NOTES: Note[] = pick<Note[]>('side', 'SIDE_NOTES') ?? [];
export const HIDDEN: Zone | undefined = pick<Zone>('side', 'HIDDEN');
export const ENDINGS: Ending[] = pick<Ending[]>('endings', 'ENDINGS') ?? [];
/** 모든 엔딩 뒤에 붙는 장면: 12개를 다 끝낸 진엔딩 뒤의 짧은 장면 */
export const AFTER_ALL: Scene | undefined = pick<Scene>('endings', 'AFTER_ALL');

export const ZONES: Zone[] = [...CHAPTERS.flatMap((c) => c.zones), ...(HIDDEN ? [HIDDEN] : [])];
export const zoneOf = (id: string): Zone | undefined => ZONES.find((z) => z.id === id);
export const chapterOf = (zone: string): Chapter | undefined => CHAPTERS.find((c) => c.zones.some((z) => z.id === zone));
export const NOTES: Note[] = [...CHAPTERS.flatMap((c) => c.notes ?? []), ...SIDE_NOTES];
/** 장면 찾기: 장의 장면이 먼저, 없으면 서브 이야기의 장면 */
export function sceneOf(id: string, zone?: string): Scene | undefined {
  const own = zone ? chapterOf(zone)?.scenes[id] : undefined; if (own) return own;
  if (SIDE_SCENES[id]) return SIDE_SCENES[id];
  for (const c of CHAPTERS) if (c.scenes[id]) return c.scenes[id];
  return undefined;
}
