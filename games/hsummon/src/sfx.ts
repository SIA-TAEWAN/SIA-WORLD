/**
 * 효과음. 이 게임의 소리 (public/sfx — scripts/make-sfx.py 로 합성한 것) 를 먼저 쓰고, 없는 이름은 원작 소리 (games/idle/public/sfx) 를 쓴다.
 * 캐릭터마다의 스킬 소리는 sk_<캐릭터> (듀얼에 나오는 20종은 games/hduel/public/sfx 의 것을 같이 쓴다). 그 전투에 나오는 것만 받는다 (warmSkills).
 * 이름을 'a|b' 로 부르면 a 가 없거나 못 받았을 때 b 를 낸다.
 * 🔊 효과음을 끄면 조용하고, 처음 화면을 누르기 전에는 아무 소리도 내지 않는다.
 * 겹침 막기: 같은 소리는 60ms 안에 다시 나지 않고 (전투 배속이면 그만큼 간격을 늘린다), 100ms 안에 새로 시작하는 소리는 셋까지.
 * 긴 전투가 시끄럽지 않게: 자주 되풀이되는 전투 소리 (REPEAT) 는 0.4초 안에 또 나면 그때마다 조금씩 작아진다 (쉬면 제 크기로 돌아온다).
 * 누르는 소리: 한 번 누르면 하나만. 무엇을 눌렀는지 (roleOf) 에 따라 tap · tap_main · tap_back · tap_card · tap_num 가운데 하나가 나고,
 * 그 누름이 뜻있는 소리 (받기 · 구매 · 뽑기 …) 를 냈으면 그 소리만 난다. 연달아 눌러도 지겹지 않게 누를 때마다 음높이 · 크기가 조금씩 다르다 (VARY).
 * 타격음은 겹쳐 낸다 (battle/feel.ts): 원작의 타격음 (hit · hit_heavy — 낮은 '쿵') 위에 날카로운 '탁' (hit_snap) 을 얹고, 치명타 (crit — 높은 소리) 에는 낮은 hit_heavy 를 받치고, 약점은 hit_weak, 막힘 · 저항은 hit_block, 처치는 ko.
 * 배경음: 긴 팡파르 (HUSH) 가 울리는 동안은 배경음을 잠깐 내렸다가 돌아온다 — 공용 모듈에 '줄이기' 가 없어 멈춤 · 이어 틀기로 한다.
 */
import type { SoundModule } from './net/world';
import { createVoice, voiceUrls } from '../../hduel/src/voice';
import { SETTINGS, calm } from './settings';

const byName = (g: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(g).map(([k, v]) => [k.slice(k.lastIndexOf('/') + 1, -4), v]));
const IDLE = byName(import.meta.glob('../../idle/public/sfx/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>);
const OWN = byName(import.meta.glob('../public/sfx/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>);
const DUEL = byName(import.meta.glob('../../hduel/public/sfx/sk_*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>);
/** 이름 → 주소. 같은 이름이면 이 게임의 것이 이긴다 */
export const SFX: Record<string, string> = { ...IDLE, ...DUEL, ...OWN };
/** 받지 못한 소리: 다음부터는 'a|b' 의 b 로 넘어간다 */
const dead = new Set<string>();
/** 튜토리얼의 기사가 말풍선을 읽어 주는 소리 (public/voice — ASSETS.md). 설정의 '안내 목소리' 로 이것만 끌 수 있다 */
export const guideVoice = createVoice(voiceUrls(import.meta.glob('../public/voice/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>), () => sound, () => !SETTINGS.voice);

/**
 * 소리 크기 (0–1). 적지 않은 것은 0.5. 화면 소리는 작게, 자주 나는 전투 소리도 작게.
 * 맞춘 눈금 (scripts/make-sfx.py 검사표의 play = 가장 큰 0.1초의 들리는 크기 + 이 값): 배경음은 -18.5 LUFS × 공용 BGM_VOLUME 0.4 ≈ -26.5.
 * 누르기 -29…-27 (배경음과 비슷 — 묻히지 않고 튀지 않게), 창 · 스위치 -27…-25, 전투의 잦은 소리 -30…-26, 스킬 · 보상 -23…-20, 팡파르 -18…-16.
 * 원작 소리는 파일이 이 게임 것보다 4–5 dB 크다: 동전 · 불 물 바람 땅 스킬 · 레벨업 · 보스 등장을 그만큼 낮춘다.
 * 아이폰은 audio.volume 을 바꿀 수 없어 이 값이 듣지 않는다 — 그래서 파일 자체의 크기 (make-sfx.py 의 PEAK) 도 종류마다 다르게 굽는다.
 */
const VOL: Record<string, number> = {
  tap: 0.7, tap_main: 0.6, tap_back: 0.65, tap_card: 0.7, tap_num: 0.75, ui_open: 0.5, ui_close: 0.5, ui_tab: 0.65, ui_toggle: 0.6, ui_deny: 0.65, equip: 0.5,
  hit: 0.3, swing: 0.22, monster_die: 0.22, hit_snap: 0.6, hit_weak: 0.3, hit_block: 0.36, ko: 0.34, dot: 0.2, buff: 0.38, debuff: 0.27, heal: 0.45, shield: 0.45,
  coin: 0.3, levelup: 0.4, job_up: 0.45, boss_appear: 0.4, skill_fire: 0.3, skill_water: 0.3, skill_wind: 0.3, skill_earth: 0.3,
  // Scenario 로 만든 소리 (scripts/import-sfx.py): 소환 문 셋 · 튜토리얼 둘
  gate_common: 0.5, gate_hero: 0.6, gate_legend: 0.7, tut_step: 0.42, tut_done: 0.5,
  gacha_flip: 0.5, gacha_legend: 0.7, victory: 0.6, defeat: 0.55, awaken: 0.65, region_open: 0.65, record: 0.6,
};
/** 다른 이름으로 부르는 소리: 예전의 'button' 은 이 게임의 'tap' */
const ALIAS: Record<string, string> = { button: 'tap' };
/** 누른 것마다의 소리 (roleOf 가 고른다) */
const PRESS = new Set(['tap', 'tap_main', 'tap_back', 'tap_card', 'tap_num']);
/** 누르는 소리: 바로 뒤에 더 뜻있는 소리가 나면 물러난다 */
const TAP = new Set([...PRESS, 'ui_open', 'ui_close']);
/** 날 때마다 조금씩 다르게: 재생 속도 (= 음높이) ±3.5%, 크기 ±8% */
const VARY = new Set([...PRESS, 'ui_tab', 'ui_toggle']);
const VARY_RATE = 0.035, VARY_VOL = 0.08;
/** 창 소리: 무엇을 눌렀는지가 뚜렷한 누름 (금빛 버튼 · 카드 · 숫자 · 뒤로) 뒤 0.25초 안에는 나지 않는다 — 한 번 누름에 소리 하나 */
const WINDOW_SOUND = new Set(['ui_open', 'ui_close']);
const PRESS_MS = 250;
/** 보상 알림의 소리 (gotToast): 그 보상을 준 일의 소리 (구매 · 받기 · 미션 · 내보내기) 가 방금 났으면 겹쳐 내지 않는다 */
const TOAST = new Set(['get_dia', 'get_ticket', 'coin']);
const DEED = ['buy', 'claim', 'quest', 'sell'];
/** 긴 팡파르 → 배경음을 내려 두는 시간 (ms). 팡파르의 화음과 배경음이 부딪치지 않게 */
const HUSH: Record<string, number> = { victory: 1100, defeat: 950, record: 800, gacha_legend: 1600, region_open: 1300, awaken: 1250 };
/** 묻히면 안 되는 소리: 100ms 상한에 걸리지 않는다 */
const KEEP = new Set(['gate_common', 'gate_hero', 'gate_legend', 'tut_done', 'victory', 'defeat', 'gacha_legend', 'gacha_hero', 'gacha_rare', 'gacha_common', 'awaken', 'promote', 'region_open', 'record', 'ui_deny']);
/** 전투에서 연달아 나는 소리: 0.4초 안에 같은 소리가 또 나면 0.78배씩 작아진다 (바닥 0.4배). 뽑기 카드 · 별처럼 음이 올라가는 소리는 넣지 않는다 */
const REPEAT = new Set(['hit', 'hit_heavy', 'hit_snap', 'hit_weak', 'hit_block', 'ko', 'swing', 'crit', 'hurt', 'monster_die', 'dot', 'buff', 'debuff', 'heal', 'shield', 'sk_']);
/** 캐릭터마다의 스킬 소리는 한 갈래로 센다: 서로 다른 캐릭터가 줄지어 스킬을 써도 (자동 · 빠른 배속) 조금씩 작아진다 */
const family = (name: string): string => (name.startsWith('sk_') ? 'sk_' : name);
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
/** 방금 누른 것: 그 누름의 소리 (없으면 여느 버튼) 와 누른 때 */
let press: { role: string | null; at: number } | null = null;

// ----- 배경음 -----
const GAME = 'hsummon';
let scene: 'main' | 'boss' = 'main';
let hushTimer = 0, hushUntil = 0;
/** 배경음 장면을 고른다. 팡파르가 울리는 동안이면 끝난 뒤에 그 장면으로 돌아온다 */
export function bgm(s: 'main' | 'boss'): void {
  scene = s;
  if (!hushTimer) sound?.playBgm(GAME, s);
}
function hush(ms: number): void {
  if (!sound) return;
  const until = Math.max(hushUntil, performance.now() + ms);
  hushUntil = until;
  sound.stopBgm();
  window.clearTimeout(hushTimer);
  hushTimer = window.setTimeout(() => { hushTimer = 0; hushUntil = 0; sound?.playBgm(GAME, scene); }, until - performance.now());
}

/** 전투 배속 (×1–3). 빠를수록 같은 소리 사이를 넓힌다. 전투가 끝나면 1 로 돌린다 */
export function sfxPace(n: number): void { pace = Math.min(3, Math.max(1, n)); }

/** 소리 하나. rate = 재생 속도 (1.12 면 온음 위 — 카드 · 별이 하나씩 올라갈 때), gain = 크기 배율 (타격음에 얹는 날카로운 '탁' 을 가볍게 낼 때) */
export function sfx(name: string, rate = 1, gain = 1): void {
  name = name.includes('|') ? name.split('|').find((n) => SFX[n] && !dead.has(n)) ?? '' : ALIAS[name] ?? name;
  const now = performance.now();
  if (WINDOW_SOUND.has(name) && press?.role && now - press.at < PRESS_MS) return;
  asked = now;
  if (TOAST.has(name) && DEED.some((d) => now - (last.get(d) ?? -1e9) < PRESS_MS)) return;
  const url = SFX[name];
  if (!url || !unlocked || document.hidden || sound?.isMuted()) return;
  if (now - (last.get(name) ?? -1e9) < GAP * pace) return;
  while (starts.length && now - starts[0] >= WINDOW) starts.shift();
  if (starts.length >= PER_WINDOW && !KEEP.has(name)) return;
  let list = pool.get(name);
  if (!list) pool.set(name, (list = []));
  let a = list.find((x) => x.paused || x.ended);
  if (!a) {
    if (list.length >= VOICES) return;
    a = new Audio(url);
    a.addEventListener('error', () => dead.add(name), { once: true });
    // 속도를 바꾸면 음높이도 같이 바뀌게 (기본은 음높이를 지킨다)
    (a as HTMLAudioElement & { preservesPitch?: boolean; webkitPreservesPitch?: boolean }).preservesPitch = false;
    (a as HTMLAudioElement & { webkitPreservesPitch?: boolean }).webkitPreservesPitch = false;
    list.push(a);
  }
  let vol = (VOL[name] ?? 0.5) * gain;
  const fam = family(name);
  if (REPEAT.has(fam)) {
    const n = now - (last.get(fam) ?? -1e9) < REPEAT_MS ? (streak.get(fam) ?? 0) + 1 : 0;
    streak.set(fam, n);
    vol *= Math.max(REPEAT_FLOOR, REPEAT_STEP ** n);
  }
  if (VARY.has(name)) {
    rate *= 1 + (Math.random() * 2 - 1) * VARY_RATE;
    vol *= 1 + (Math.random() * 2 - 1) * VARY_VOL;
  }
  a.volume = Math.min(1, vol);
  last.set(name, now);
  last.set(fam, now);
  starts.push(now);
  if (TAP.has(name)) tap = { a, at: now };
  else if (tap && now - tap.at < 160) { tap.a.pause(); tap = null; }
  a.currentTime = 0;
  a.playbackRate = rate;
  void a.play().catch(() => undefined);
  if (HUSH[name]) hush(HUSH[name]);
}

/**
 * 누른 것 → 누르는 소리. null 이면 여느 버튼 ('tap', 그 누름이 창을 열거나 닫으면 창 소리).
 * 금빛 큰 버튼 · 값 버튼 → tap_main, 전투 행동 · 카드 · 칸 · 스테이지 · 목록 줄 → tap_card, 단계 · 횟수 → tap_num, 돌아가기 · 나가기 · 로비로 · 공용 창 닫기 → tap_back,
 * 고르는 알약 (지역 · 속성 · 정렬) → ui_tab. 창의 닫기 · 취소 (data-close) 는 창 닫는 소리가 맡는다.
 */
function roleOf(el: Element): string | null {
  if (el.matches('.btn.act')) return 'tap_card';
  if (el.matches('.tiers .btn, [data-sw]')) return 'tap_num';
  if (el.matches('.btn.gold, .price')) return 'tap_main';
  if (el.matches('#back, #quitBtn, .hwback, .sia-snd-close, .sia-rank .rh button')) return 'tap_back';
  if (el.matches('[data-close]')) return null;
  if (el.matches('.cc, .stage, .dgc, .tile, .opt, .row, .dayb')) return 'tap_card';
  if (el.matches('.chip:not(.menub)')) return 'ui_tab';
  return null;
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

/** 이 전투에 나오는 캐릭터의 스킬 소리만 미리 받아 둔다 (한 번에 하나씩, 이미 받은 것은 건너뛴다). 소리를 껐거나 데이터 절약 모드면 처음 날 때 받는다 */
const warmed = new Set<string>();
export function warmSkills(chars: string[]): void {
  if (sound?.isMuted() || (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return;
  const todo = [...new Set(chars)].map((c) => SFX['sk_' + c]).filter((u) => u && !warmed.has(u));
  const next = (): void => { const u = todo.shift(); if (u) { warmed.add(u); void fetch(u).catch(() => undefined).then(next); } };
  next();
}

// 첫 누름을 기다린다 (그 전에는 브라우저도 소리를 막는다)
if (typeof window !== 'undefined') {
  const unlock = (): void => {
    if (unlocked) return;
    unlocked = true;
    // 첫 소리가 늦지 않게 이 게임의 소리를 미리 받아 둔다 (재생은 하지 않는다). 한 번에 하나씩, 화면 소리부터 — 그림 · 전투 화면이 쓸 연결을 막지 않게.
    // 데이터 절약 모드면 받지 않는다 (그때는 처음 날 때 받는다)
    if ((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return;
    const first = (k: string): number => Number(k.startsWith('tap') || k.startsWith('ui_'));
    const names = Object.keys(OWN).filter((k) => !k.startsWith('sk_')).sort((a, b) => first(b) - first(a));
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
  // 버튼을 눌렀는데 그 일이 아무 소리도 내지 않았으면 그 버튼의 누르는 소리 (roleOf)
  document.addEventListener('click', (e) => {
    const el = e.target instanceof Element ? e.target.closest('button, a.btn, a.hwback, [data-close]') : null;
    if (!el) { press = null; return; }
    const at = performance.now();
    const role = roleOf(el);
    press = { role, at };
    window.setTimeout(() => { if (asked < at) sfx(role ?? 'tap'); }, 0);
  }, { capture: true });
}
