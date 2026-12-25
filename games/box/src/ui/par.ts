// 깬 판의 두 번째 목표 (화면에만): 내 밀기 · 걸음을 그 판의 기록된 최소값(levels.ts minPushes · minSteps)과 견준다.
// 서버 기록 · 해피코인 · 미션과는 상관없다 (미션은 _shared/box/missions.ts runStats 가 같은 값으로 따로 센다).

export interface ParLine {
  /** 최소보다 몇 번 더 썼나 (0 = 최소) */
  over: number;
  best: boolean;
  /** 결과 창에 쓰는 글 */
  text: string;
}
export interface ParView {
  push: ParLine;
  step: ParLine;
  /** 밀기 · 걸음 모두 최소 (두 최소는 서로 다른 해답일 수 있어, 판에 따라 함께 이룰 수 없기도 하다) */
  perfect: boolean;
}

const fmt = (n: number) => n.toLocaleString('ko-KR');
function line(name: string, mine: number, min: number): ParLine {
  // 풀이기 값은 정확한 최소이지만, 혹시 더 적게 깨도 '달성'으로 본다
  const over = Math.max(0, mine - min);
  return { over, best: over === 0, text: over === 0 ? `🏅 ${name} 달성!` : `${name} +${fmt(over)}` };
}
/** 깬 판의 밀기 · 걸음을 최소값과 견준다 */
export function parOf(level: { minPushes: number; minSteps: number }, r: { pushes: number; steps: number }): ParView {
  const push = line('최소 밀기', r.pushes, level.minPushes), step = line('최소 걸음', r.steps, level.minSteps);
  return { push, step, perfect: push.best && step.best };
}
/** 결과 창 한 줄 (숫자 칸 바로 아래) */
export function parHtml(v: ParView): string {
  const chip = (l: ParLine) => `<span class="${l.best ? 'best' : ''}">${l.text}</span>`;
  return `<div class="par${v.perfect ? ' perfect' : ''}">${chip(v.push)}${chip(v.step)}${v.perfect ? '<em>👑 완벽한 풀이예요!</em>' : ''}</div>`;
}
