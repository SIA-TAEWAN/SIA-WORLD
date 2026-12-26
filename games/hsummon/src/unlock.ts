/**
 * 전투의 배속 · 자동이 열리는 때. 처음 몇 판은 손으로 스킬 · 필살기 · 상성을 익히고, 그 뒤에 편의 기능이 열린다.
 * 화면 쪽 규칙이다 — 서버는 입력이 손인지 자동인지 가리지 않는다 (전투는 입력 기록으로 다시 돌려 확인한다). 그래서 HS_RULES 와 상관없다.
 * 숫자는 보통 난이도 1지역의 스테이지 번호 (1-n): 그 스테이지를 깨면 열린다. 장비(1-5) · 던전(1-10) 처럼 한 번 열리면 닫히지 않는다.
 */
export const OPEN_AT = { speed: 3, auto: 5 } as const;
export type Tool = keyof typeof OPEN_AT;
/** 화면에 쓰는 이름 */
export const TOOL_NAME: Record<Tool, string> = { speed: '배속', auto: '자동 전투' };
interface Stars { stars: readonly number[] }
/** 그 기능이 열렸나: 보통 난이도의 1-n 에 별이 있다 */
export const toolOpen = (s: Stars, k: Tool): boolean => (s.stars[OPEN_AT[k] - 1] ?? 0) > 0;
export const speedOpen = (s: Stars): boolean => toolOpen(s, 'speed');
export const autoOpen = (s: Stars): boolean => toolOpen(s, 'auto');
/** 전과 지금의 진행을 견줘, 그사이에 새로 열린 기능들 (결과 창에 알릴 때 쓴다) */
export const newlyOpen = (before: Stars, after: Stars): Tool[] => (Object.keys(OPEN_AT) as Tool[]).filter((k) => !toolOpen(before, k) && toolOpen(after, k));
