/**
 * 연습 판 (손잡고 따라 하는 첫 판) 의 화면 없는 부분: 어떤 판인지 · 지금 무엇을 가르칠 차례인지 · 누구에게 권하는지.
 * 연습 판은 이 기기에서만 도는 판이다: 서버에 판을 만들지도 끝을 보내지도 않는다 (ui/app.ts '연습 판' 구역 · tests/lesson.test.ts 가 지킨다).
 * 규칙은 건드리지 않는다. 정해진 씨앗 · 정해진 덱 · 쉬운 AI 로 보통 판과 똑같은 규칙 코드를 돌릴 뿐이라, 늘 같은 유닛이 같은 차례로 나온다.
 * 규칙 파일 둘만 가져온다 (vitest 가 화면 없이 돌린다).
 */
import { K, ROLE, STARTERS, UNIT, type OppKind } from '../../../supabase/functions/_shared/hduel/data.ts';
import { aiDeck, canMerge, canSummon, type Match } from '../../../supabase/functions/_shared/hduel/match.ts';

type Cells = ({ u: string; s: number } | null)[];

/**
 * 연습 판: 씨앗 578 + 처음 덱 + AI 쉬움.
 * 이 씨앗에서는 첫 소환과 둘째 소환이 같은 유닛 (땅의 기사) 이라 곧바로 합치기를 배우고,
 * 그 뒤 무엇을 어떻게 두어도 첫 라운드를 이긴다 (tests/lesson.test.ts 가 여러 가지로 두어 본다).
 * 유닛 · 규칙이 바뀌어 그 시험이 깨지면 씨앗을 다시 고른다.
 */
export const LESSON = { seed: 578, kind: 'easy' as OppKind, oppName: '연습 상대' } as const;
export const lessonDeck = (): string[] => STARTERS.slice();
/** 연습 판의 '시작된 판': 서버가 주는 것과 같은 모양이지만 이 기기에서 만든다 (run 은 어디에도 보내지 않는다) */
export const lessonRun = (): { run: string; seed: number; kind: OppKind; oppDeck: string[]; oppName: string; level: number } =>
  ({ run: 'lesson', seed: LESSON.seed, kind: LESSON.kind, oppDeck: aiDeck(LESSON.seed, LESSON.kind), oppName: LESSON.oppName, level: 0 });

/** 판을 해 본 흔적이 하나도 없는 계정인가 (이긴 적 · 랭킹 대결 · 탑 · 얻은 유닛 · 숙련 모두 없음) */
export interface Newcomer { wins: number; rated: number; rating: number; tower: number; units: string[]; mastery: Record<string, number> }
export const looksNew = (p: Newcomer): boolean =>
  p.wins === 0 && p.rated === 0 && p.rating === 1000 && p.tower === 0 && p.units.length <= STARTERS.length && Object.keys(p.mastery).length === 0;
/**
 * '대결 시작' 을 처음 누를 때 연습 판을 권할까.
 * auto = 저절로 권하는 환경인가 (진짜 서버에 붙은 화면, 또는 주소의 tutor=1). mem = 이 기기의 화면 기억 (sia:hduel:ui).
 * 끝냈거나 건너뛴 기기 (mem.tutor) · 응원을 써 본 기기 (mem.cheer = 판을 해 봤다) · 해 본 흔적이 있는 계정에는 권하지 않는다.
 */
export const offerLesson = (p: Newcomer, mem: { tutor?: boolean; cheer?: boolean }, auto: boolean): boolean => auto && !mem.tutor && !mem.cheer && looksNew(p);

/** 합칠 수 있는 두 칸 (없으면 null): [끌 칸, 놓을 칸] */
export function pairOf(b: Cells): [number, number] | null {
  for (let i = 0; i < K.cells; i++) for (let j = i + 1; j < K.cells; j++) if (canMerge(b, i, j)) return [i, j];
  return null;
}
/** 합치기가 아닌 옮기기인가 (자리 잡기를 해 봤는지 셀 때) */
export const plainMove = (b: Cells, from: number, to: number): boolean => !!b[from] && from !== to && !canMerge(b, from, to);
const ranged = (u: string): boolean => !!ROLE[UNIT[u].role].ranged;
/**
 * 자리 잡기에서 짚어 줄 한 수: [끌 칸, 놓을 칸]. 칸 = 줄 × 3 + 열, 열 2 가 앞줄.
 * 앞에 설 유닛을 앞줄 빈칸으로 → 쏘는 유닛을 맨 뒷줄 빈칸으로 → 앞줄의 쏘는 유닛과 뒤의 튼튼한 유닛 맞바꾸기 → 아무 유닛이나 빈칸으로.
 */
export function placeHint(b: Cells): [number, number] | null {
  const free = (col: number, row: number): number => [row, 0, 1, 2].map((r) => r * 3 + col).find((c) => !b[c]) ?? -1;
  const units = b.map((c, i) => (c ? i : -1)).filter((i) => i >= 0);
  for (const i of units) if (!ranged(b[i]!.u) && i % 3 !== 2) { const to = free(2, Math.floor(i / 3)); if (to >= 0) return [i, to]; }
  for (const i of units) if (ranged(b[i]!.u) && i % 3 !== 0) { const to = free(0, Math.floor(i / 3)); if (to >= 0) return [i, to]; }
  for (const i of units) if (ranged(b[i]!.u) && i % 3 === 2) { const j = units.find((x) => !ranged(b[x]!.u) && x % 3 !== 2); if (j !== undefined) return [j, i]; }
  const empty = b.findIndex((c) => !c);
  return units.length && empty >= 0 ? [units[0], empty] : units.length > 1 ? [units[0], units[1]] : null;
}

/** 준비 화면에서 가르치는 차례 */
export type LessonStep = 'summon' | 'again' | 'merge' | 'more' | 'place' | 'edge' | 'ready';
export const LESSON_STEPS: LessonStep[] = ['summon', 'again', 'merge', 'more', 'place', 'edge', 'ready'];
/** placed = 자리를 한 번 옮겨 봤다 · edge = 상성 한 줄을 읽었다 (둘은 판에 남지 않아 화면이 들고 있는다) */
export interface LessonSeen { placed: boolean; edge: boolean }
/**
 * 지금 판을 보고 정한다 (순서를 외워 두지 않는다: 무엇을 눌렀든 판이 있는 그대로 다음 할 일을 짚는다).
 * 소환 → 한 번 더 → 합치기 → 남은 마나로 더 소환 → 자리 잡기 → 상성 한 줄 → 준비 완료
 */
export function prepStep(m: Match, seen: LessonSeen): LessonStep {
  const b = m.sides[0].board;
  const merged = b.some((c) => c && c.s >= 2);
  if (!merged) {
    if (pairOf(b)) return 'merge';
    if (canSummon(m)) return b.some((c) => c) ? 'again' : 'summon';
  } else if (canSummon(m)) return 'more';
  if (!seen.placed && placeHint(b)) return 'place';
  return seen.edge ? 'ready' : 'edge';
}
