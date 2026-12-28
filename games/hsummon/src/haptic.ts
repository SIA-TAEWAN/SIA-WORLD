/**
 * 휴대폰 진동 (전투의 타격 · 처치). 설정의 '전투 진동' 을 끄거나 움직임 줄이기면 울리지 않는다. 진동을 못 하는 기기 (아이폰 · PC) 에서는 아무 일도 없다.
 * 앞의 진동이 아직 울리는 동안에는 더 긴 (센) 것만 덮어쓴다 — 연타 · 배속에서 끊임없이 떨리지 않게.
 */
import { SETTINGS, calm } from './settings';

let until = 0, len = 0;
export function buzz(p: number | number[]): void {
  if (!SETTINGS.vib || calm() || typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function' || document.hidden) return;
  const ms = typeof p === 'number' ? p : p.reduce((a, b) => a + b, 0);
  if (ms <= 0) return;
  const now = performance.now();
  if (now < until && ms <= len) return;
  until = now + ms + 40; len = ms;
  try { navigator.vibrate(p); } catch { /* 막혀 있으면 조용히 */ }
}
