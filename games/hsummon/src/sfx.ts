/**
 * 효과음. 이 게임의 소리 (public/sfx — scripts/make-sfx.py 로 합성한 것) 를 먼저 쓰고, 없는 이름은 원작 소리 (games/idle/public/sfx) 를 쓴다.
 * 🔊 효과음을 끄면 조용하고, 처음 화면을 누르기 전에는 아무 소리도 내지 않는다.
 * 겹침 막기: 같은 소리는 60ms 안에 다시 나지 않고 (전투 배속이면 그만큼 간격을 늘린다), 100ms 안에 새로 시작하는 소리는 셋까지.
 * 긴 전투가 시끄럽지 않게: 자주 되풀이되는 전투 소리 (REPEAT) 는 0.4초 안에 또 나면 그때마다 조금씩 작아진다 (쉬면 제 크기로 돌아온다).
 */
import type { SoundModule } from './net/world';
import { calm } from './settings';

const byName = (g: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(g).map(([k, v]) => [k.slice(k.lastIndexOf('/') + 1, -4), v]));
const IDLE = byName(import.meta.glob('../../idle/public/sfx/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>);
const OWN = byName(import.meta.glob('../public/sfx/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>);
/** 이름 → 주소. 같은 이름이면 이 게임의 것이 이긴다 */
export const SFX: Record<string, string> = { ...IDLE, ...OWN };

/** 소리 크기 (0–1). 적지 않은 것은 0.5. 화면 소리는 작게, 자주 나는 전투 소리도 작게 */
const VOL: Record<string, number> = {
  button: 0.3, ui_open: 0.4, ui_close: 0.4, ui_tab: 0.45, ui_toggle: 0.45, ui_deny: 0.55, equip: 0.5,
  hit: 0.22, swing: 0.22, monster_die: 0.22, dot: 0.2, buff: 0.38, debuff: 0.27, heal: 0.45, shield: 0.45,
  gacha_flip: 0.5, gacha_legend: 0.7, victory: 0.6, defeat: 0.55, awaken: 0.65, region_open: 0.65, record: 0.6,
};
/** 누르는 소리: 바로 뒤에 더 뜻있는 소리가 나면 물러난다 */
const TAP = new Set(['button', 'ui_open', 'ui_close']);
/** 묻히면 안 되는 소리: 100ms 상한에 걸리지 않는다 */
const KEEP = new Set(['victory', 'defeat', 'gacha_legend', 'gacha_hero', 'gacha_rare', 'gacha_common', 'awaken', 'promote', 'region_open', 'record', 'ui_deny']);
/** 전투에서 연달아 나는 소리: 0.4초 안에 같은 소리가 또 나면 0.78배씩 작아진다 (바닥 0.4배). 뽑기 카드 · 별처럼 음이 올라가는 소리는 넣지 않는다 */
const REPEAT = new Set(['hit', 'hit_heavy', 'swing', 'crit', 'hurt', 'monster_die', 'dot', 'buff', 'debuff', 'heal', 'shield']);
const REPEAT_MS = 400, REPEAT_STEP = 0.78, REPEAT_FLOOR = 0.4;
const streak = new Map<string, number>();
const GAP = 60, WINDOW = 100, PER_WINDOW = 3, VOICES = 4;

let sound: SoundModule | null = null;
let unlocked = false;
let pace = 1;
let asked = 0;
const pool = new Map<string, HTMLAudioElement[]>();
const last = new Map<string, number>();
const starts: number[] = [];
let tap: { a: HTMLAudioElement; at: number } | null = null;

/** 전투 배속 (×1–3). 빠를수록 같은 소리 사이를 넓힌다. 전투가 끝나면 1 로 돌린다 */
export function sfxPace(n: number): void { pace = Math.min(3, Math.max(1, n)); }

/** 소리 하나. rate = 재생 속도 (1.12 면 온음 위 — 카드 · 별이 하나씩 올라갈 때) */
export function sfx(name: string, rate = 1): void {
  asked = performance.now();
  const url = SFX[name];
  if (!url || !unlocked || document.hidden || sound?.isMuted()) return;
  const now = asked;
  if (now - (last.get(name) ?? -1e9) < GAP * pace) return;
  while (starts.length && now - starts[0] >= WINDOW) starts.shift();
  if (starts.length >= PER_WINDOW && !KEEP.has(name)) return;
  let list = pool.get(name);
  if (!list) pool.set(name, (list = []));
  let a = list.find((x) => x.paused || x.ended);
  if (!a) {
    if (list.length >= VOICES) return;
    a = new Audio(url);
    // 속도를 바꾸면 음높이도 같이 바뀌게 (기본은 음높이를 지킨다)
    (a as HTMLAudioElement & { preservesPitch?: boolean; webkitPreservesPitch?: boolean }).preservesPitch = false;
    (a as HTMLAudioElement & { webkitPreservesPitch?: boolean }).webkitPreservesPitch = false;
    list.push(a);
  }
  let vol = VOL[name] ?? 0.5;
  if (REPEAT.has(name)) {
    const n = now - (last.get(name) ?? -1e9) < REPEAT_MS ? (streak.get(name) ?? 0) + 1 : 0;
    streak.set(name, n);
    vol *= Math.max(REPEAT_FLOOR, REPEAT_STEP ** n);
  }
  a.volume = vol;
  last.set(name, now);
  starts.push(now);
  if (TAP.has(name)) tap = { a, at: now };
  else if (tap && now - tap.at < 160) { tap.a.pause(); tap = null; }
  a.currentTime = 0;
  a.playbackRate = rate;
  void a.play().catch(() => undefined);
}

/** 온음씩 올라가는 속도 (0 → 1, 1 → 1.06 …): 반음 하나가 2^(1/12) */
const up = (semi: number): number => 2 ** (semi / 12);

/**
 * 뽑기 결과 창의 소리: 창이 뜨는 소리 → 카드가 뒤집힐 때마다 한 번 (열 장이면 음이 조금씩 올라간다) → 가장 높은 등급의 소리.
 * fast (연출 건너뛰기 · 움직임 줄이기) 면 카드 소리 없이 바로. alive 가 false 가 되면 (창을 닫았으면) 멈춘다.
 */
export function gachaSfx(cards: number, stinger: string, fast: boolean, alive: () => boolean): void {
  sfx('gacha_result');
  const step = 90;
  if (!fast) for (let i = 0; i < cards; i++) window.setTimeout(() => { if (alive()) sfx('gacha_flip', up(i * 0.7)); }, 70 + i * step);
  window.setTimeout(() => { if (alive()) sfx(stinger); }, fast ? 140 : 70 + cards * step + 160);
}
/** 결과 창의 별: 하나씩 찍히며 음이 올라간다 (style.css 의 .bigstars 와 같은 박자). 움직임 줄이기면 한 번만 */
export function starSfx(n: number, alive: () => boolean): void {
  if (calm()) { if (n > 0) window.setTimeout(() => { if (alive()) sfx('star', up(2 * (n - 1))); }, 450); return; }
  for (let i = 1; i <= n; i++) window.setTimeout(() => { if (alive()) sfx('star', up(2 * (i - 1))); }, i * 180 + 90);
}

// 첫 누름을 기다린다 (그 전에는 브라우저도 소리를 막는다)
if (typeof window !== 'undefined') {
  const unlock = (): void => {
    if (unlocked) return;
    unlocked = true;
    // 첫 소리가 늦지 않게 이 게임의 소리를 미리 받아 둔다 (재생은 하지 않는다). 한 번에 하나씩, 화면 소리부터 — 그림 · 전투 화면이 쓸 연결을 막지 않게.
    // 데이터 절약 모드면 받지 않는다 (그때는 처음 날 때 받는다)
    if ((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return;
    const names = Object.keys(OWN).sort((a, b) => Number(b.startsWith('ui_')) - Number(a.startsWith('ui_')));
    const next = (): void => { const k = names.shift(); if (k) void fetch(OWN[k]).catch(() => undefined).then(next); };
    window.setTimeout(next, 1200);
  };
  window.addEventListener('pointerdown', unlock, { capture: true });
  window.addEventListener('keydown', unlock, { capture: true });
}

/** 한 번만: 소리 설정을 잇고, 아무 소리도 내지 않은 버튼에 누르는 소리를 붙인다 */
export function initSfx(mod: SoundModule | null): void {
  sound = mod;
  // 누를 수 없는 버튼 (잠김 · 부족 · 이미 받음) 을 누르면 '안 돼요' 소리. 브라우저가 그 누름을 알려 줄 때만
  window.addEventListener('pointerdown', (e) => {
    if (e.target instanceof Element && e.target.closest('#app button:disabled, #overlay button:disabled')) sfx('ui_deny');
  }, { capture: true });
  // 버튼을 눌렀는데 그 일이 아무 소리도 내지 않았으면 기본 누르는 소리
  document.addEventListener('click', (e) => {
    if (!(e.target instanceof Element) || !e.target.closest('button, a.btn, [data-close]')) return;
    const at = performance.now();
    window.setTimeout(() => { if (asked < at) sfx('button'); }, 0);
  }, { capture: true });
}
