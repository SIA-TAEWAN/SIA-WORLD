/** 이 기기에만 남는 설정 (PRD '편의 기능'): 필살기 컷인 · 뽑기 연출 늘 건너뛰기 · 움직임 줄이기 · 전투 진동 */
export interface Settings { cutin: boolean; skipGacha: boolean; calm: boolean; /** 전투의 타격 · 처치 때 휴대폰이 떨린다 (haptic.ts) */ vib: boolean }
const KEY = 'sia:hsummon:set';
const DEF: Settings = { cutin: true, skipGacha: false, calm: false, vib: true };

function load(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    return { cutin: raw.cutin !== false, skipGacha: raw.skipGacha === true, calm: raw.calm === true, vib: raw.vib !== false };
  } catch {
    return { ...DEF };
  }
}
export const SETTINGS: Settings = load();
export function setSetting(k: keyof Settings, v: boolean): void {
  SETTINGS[k] = v;
  try { localStorage.setItem(KEY, JSON.stringify(SETTINGS)); } catch { /* 저장 못 해도 이번에는 쓴다 */ }
  document.documentElement.classList.toggle('calm', calm());
}
const SYS = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
/** 움직임을 줄일지: 기기 설정이거나 게임 설정을 켰을 때. 흔들림 · 번쩍임 · 색종이를 빼고 숫자만 바로 바꾼다 */
export const calm = (): boolean => SYS || SETTINGS.calm;
if (typeof document !== 'undefined') document.documentElement.classList.toggle('calm', calm());
