// 무충돌 (화면 · 이 기기에만): 하트를 하나도 잃지 않고 깬 판의 배지 · 누적 수 · 이어진 수.
// 서버는 판마다 부딪힌 수(traffic_runs.bumps)만 적고 이 셈은 돌려주지 않는다 → 로그인 id 별로 localStorage 에 둔다
// (다른 기기에서 깬 판은 모른다). 서버 기록 · 해피코인 · 미션과 상관없다 (미션 'perfect' 는 _shared/traffic/missions.ts runStats 가 따로 센다).
//
// 기억하는 것은 판마다 한 글자뿐이다: marks[판 번호 − 1] = '1' 무충돌로 깸 · '0' 부딪히고 깸 · '-' 이 기기는 모름.
// 셈은 그때그때 서버 진행(깬 판 수)까지만 읽어서 낸다 → 서버가 기록을 받지 않아 판이 되돌아가거나 진행이 지워져도
// 두 번 세지 않고, 다시 깨면 그 판 글자만 새로 쓴다.

export interface CleanStat {
  /** 무충돌로 깬 판 수 (이 기기가 아는 것) */
  total: number;
  /** 가장 최근에 깬 판까지 이어진 무충돌 판 수 (부딪히고 깬 판 · 모르는 판에서 끊긴다) */
  streak: number;
}

const CLEAN = '1', BUMPED = '0', UNKNOWN = '-';
/** 글자 수 상한 (판 수보다 넉넉히) */
const MAX_MARKS = 2000;

/** 무충돌 = 깬 판에서 한 번도 안 부딪힘 (미션 'perfect' 와 같은 판정) */
export const isClean = (bumps: number) => bumps === 0;

/** 깬 판 하나를 적는다 (같은 판을 다시 깨면 덮어쓴다) */
export function markClear(marks: string, stage: number, bumps: number): string {
  if (!Number.isInteger(stage) || stage < 1 || stage > MAX_MARKS) return marks;
  const m = marks.padEnd(stage, UNKNOWN);
  return m.slice(0, stage - 1) + (isClean(bumps) ? CLEAN : BUMPED) + m.slice(stage);
}
/** cleared = 지금까지 깬 판 수 (1판부터 차례로 깨므로 = 마지막으로 깬 판 번호). 그 뒤의 글자는 읽지 않는다 */
export function cleanStats(marks: string, cleared: number): CleanStat {
  const n = Math.max(0, Math.min(marks.length, Math.floor(cleared) || 0));
  let total = 0, streak = 0;
  for (let i = 0; i < n; i++) if (marks[i] === CLEAN) total++;
  // 마지막으로 깬 판을 이 기기가 모르면(다른 기기에서 깸) 이어진 수는 0
  if (n === Math.floor(cleared)) for (let i = n - 1; i >= 0 && marks[i] === CLEAN; i--) streak++;
  return { total, streak };
}

const fmt = (n: number) => n.toLocaleString('ko-KR');
/** 결과 창 한 줄: 무충돌 배지 (+ 2판 이상 이어지면 연속). 부딪혔으면 빈 글자. stat = null 이면 배지만 (시험 판) */
export function cleanBadgeHtml(bumps: number, stat: CleanStat | null): string {
  if (!isClean(bumps)) return '';
  const run = stat && stat.streak >= 2 ? `<span>🔥 ${fmt(stat.streak)}판 연속</span>` : '';
  return `<div class="clean"><span class="best">🛡️ 무충돌!</span>${run}</div>`;
}
/** 메인 화면 '무충돌' 줄 */
export function cleanHomeText(stat: CleanStat): string {
  if (!stat.total) return '아직 없어요';
  return `${fmt(stat.total)}판${stat.streak >= 2 ? ` · 🔥 ${fmt(stat.streak)}판 연속` : ''}`;
}

// ---------- 기기 저장 ----------
export const cleanKey = (who: string) => `sia:traffic:clean:${who}`;
interface Store { get(k: string): string | null; set(k: string, v: string): void }
/** 저장된 글자 (없거나 깨졌으면 빈 글자) */
export function loadMarks(store: Store, who: string): string {
  const v = store.get(cleanKey(who));
  return typeof v === 'string' && v.length <= MAX_MARKS && /^[01-]*$/.test(v) ? v : '';
}
export function saveMarks(store: Store, who: string, marks: string) { store.set(cleanKey(who), marks); }
