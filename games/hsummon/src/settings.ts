/** 이 기기에만 남는 설정 (PRD '편의 기능'): 필살기 컷인 · 뽑기 연출 늘 건너뛰기 · 움직임 줄이기 · 전투 진동 · 안내 목소리 */
export interface Settings { cutin: boolean; skipGacha: boolean; calm: boolean; /** 전투의 타격 · 처치 때 휴대폰이 떨린다 (haptic.ts) */ vib: boolean; /** 튜토리얼의 기사가 말풍선을 읽어 준다 (효과음을 끄면 이것도 조용하다) */ voice: boolean }
const KEY = 'sia:hsummon:set';
const DEF: Settings = { cutin: true, skipGacha: false, calm: false, vib: true, voice: true };

function load(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    return { cutin: raw.cutin !== false, skipGacha: raw.skipGacha === true, calm: raw.calm === true, vib: raw.vib !== false, voice: raw.voice !== false };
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
