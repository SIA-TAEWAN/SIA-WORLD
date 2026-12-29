import './style.css';
import { LOCAL_MODE } from './net/local';
import { ApiError, getApi, type Profile } from './net/api';
import { enterLobby, loadAuth, loadSound, openWorldRanking, worldHome, type SoundModule, type WorldUser } from './net/world';
import { showToast, startUi } from './ui/app';
import { createVoice, voiceUrls } from './voice';

const boot = document.querySelector<HTMLElement>('#boot')!;
function failed(msg: string): void {
  boot.classList.remove('hidden');
  document.querySelector('#app')!.classList.add('hidden');
  boot.innerHTML = `<div>${msg}<br/><button class="btn gold" id="retry" type="button">다시 시도</button><a class="btn" href="${worldHome()}">로비로</a></div>`;
  boot.querySelector('#retry')!.addEventListener('click', () => location.reload());
}

/**
 * 효과음: 원작 소리 (games/idle/public/sfx 를 빌드 때 가져온다) + 이 게임의 소리 (public/sfx — 맞대결 · 승패 징글 · 새 유닛 · 새 원소 기술 · 유닛 20종의 기술 소리 sk_<유닛>).
 * 주소만 묶이고 파일은 처음 낼 때 받는다. 🔊 효과음을 끄면 조용하다.
 * 이름을 'a|b' 로 주면 a 가 없거나 못 받았을 때 b 를 낸다 (새 소리가 빠져도 예전 소리가 난다)
 */
const SFX = Object.fromEntries(Object.entries({
  ...import.meta.glob('../../idle/public/sfx/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>,
  ...import.meta.glob('../public/sfx/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>,
}).map(([k, v]) => [k.slice(k.lastIndexOf('/') + 1, -4), v]));
/**
 * 타격의 덧소리 (이름이 x_ 로 시작): 파일 소리 위에 코드로 만든 짧은 소리를 겹친다 — 낮은 '쿵' + 날카로운 '챙'.
 * [shared/sound.js 의 소리 이름, 크기, 높낮이] 의 묶음. 낼 때마다 높낮이가 조금씩 달라 같은 소리가 줄지어 들리지 않는다.
 * 한꺼번에 여러 유닛이 맞아도 시끄럽지 않게: 묶음마다 최소 간격(ms)이 있고, 0.25초 안에 낼 수 있는 덧소리 수에 상한이 있다 (큰 순간은 상한을 넘어도 낸다)
 */
const LAYER: Record<string, { gap: number; must?: boolean; parts: [string, number, number][] }> = {
  x_hit: { gap: 70, parts: [['yokaiHit', 0.3, 1]] },
  x_heavy: { gap: 110, parts: [['trafficThud', 0.6, 1], ['twelveSlash', 0.3, 0.9]] },
  x_edge: { gap: 110, parts: [['nyangPunch', 0.42, 1.25], ['twelveSlash', 0.26, 1.15]] },
  x_skill: { gap: 120, must: true, parts: [['logHit', 0.5, 0.9]] },
  x_kill: { gap: 100, must: true, parts: [['logHit', 0.6, 0.75], ['yokaiKill', 0.34, 0.85]] },
  x_final: { gap: 400, must: true, parts: [['tankBigBoom', 0.6, 0.9], ['twelveSlash', 0.45, 0.6], ['yokaiKill', 0.4, 0.6]] },
  x_heart: { gap: 400, must: true, parts: [['tankBoom', 0.5, 0.8], ['twelveHurt', 0.4, 0.8]] },
};
/** 이 판의 유닛들의 기술 소리를 미리 받아 둔다 (한 번에 하나씩 · 두 덱의 것만). 첫 기술의 소리가 늦지 않게. 데이터 절약 모드면 처음 날 때 받는다 */
const warmed = new Set<string>();
function warmSkills(units: string[]): void {
  if ((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return;
  const todo = [...new Set(units)].map((u) => SFX[`sk_${u}`]).filter((u) => u && !warmed.has(u));
  const next = (): void => { const u = todo.shift(); if (u) { warmed.add(u); void fetch(u).catch(() => undefined).then(next); } };
  next();
}
/** 연습 판의 안내 캐릭터가 말풍선을 읽어 주는 소리 (public/voice — ASSETS.md) */
const VOICE = voiceUrls(import.meta.glob('../public/voice/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>);
const LAYER_MAX = 4; const LAYER_WINDOW = 250;
function makeSfx(sound: SoundModule | null): (name: string) => void {
  const pool = new Map<string, HTMLAudioElement[]>();
  const last = new Map<string, number>();
  const recent: number[] = []; // 방금 낸 덧소리의 시각
  const layer = (name: string): void => {
    const l = LAYER[name];
    if (!l || !sound?.play || document.hidden) return;
    const now = performance.now();
    if (now - (last.get(name) ?? 0) < l.gap) return;
    while (recent.length && now - recent[0] > LAYER_WINDOW) recent.shift();
    if (!l.must && recent.length >= LAYER_MAX) return;
    last.set(name, now); recent.push(now);
    const bend = 0.92 + Math.random() * 0.2;
    try { for (const [n, volume, rate] of l.parts) sound.play(n, { volume, rate: rate * bend }); } catch { /* 소리는 실패해도 판은 계속 */ }
  };
  let unlocked = false;
  window.addEventListener('pointerdown', () => { unlocked = true; }, { once: true, capture: true });
  const dead = new Set<string>(); // 받지 못한 소리
  return (names) => {
    if (names.startsWith('x_')) return layer(names);
    const name = names.split('|').find((n) => SFX[n] && !dead.has(n)) ?? '';
    const url = SFX[name];
    if (!url || !unlocked || document.hidden || sound?.isMuted()) return;
    const now = performance.now();
    if (now - (last.get(name) ?? 0) < 90) return;
    last.set(name, now);
    let list = pool.get(name);
    if (!list) pool.set(name, (list = []));
    let a = list.find((x) => x.paused || x.ended);
    if (!a) {
      if (list.length >= 3) return;
      a = new Audio(url);
      a.addEventListener('error', () => dead.add(name), { once: true });
      a.volume = name === 'hit' || name === 'swing' || name === 'monster_die' ? 0.22 : 0.5;
      list.push(a);
    }
    a.currentTime = 0;
    // 줄지어 나는 타격음: 높낮이를 조금씩 달리한다
    if (name === 'hit' || name === 'swing' || name === 'hit_heavy') { try { (a as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = false; a.playbackRate = 0.9 + Math.random() * 0.22; } catch { /* 못 바꾸는 기기는 그대로 */ } }
    void a.play().catch(() => undefined);
  };
}

async function start(): Promise<void> {
  let user: WorldUser = { userId: 'local', loginId: 'local', nickname: '시아' };
  let needLogin = (): void => undefined;
  // 로그인 확인을 기다리는 동안 소리 · API 모듈 · 글꼴을 함께 받는다 (하나씩 차례로 기다리지 않는다)
  const soundP = loadSound().catch(() => null);
  const apiP = getApi().catch(() => null);
  const fontP = Promise.race([Promise.all([document.fonts.load("16px 'Jua'"), document.fonts.load("400 16px 'Pretendard'", '★')]), new Promise((r) => setTimeout(r, 2500))]).catch(() => undefined);
  try {
    if (!LOCAL_MODE) {
      const auth = await loadAuth();
      user = await auth.requireLogin();
      auth.onSignedOut(() => location.replace(auth.loginUrl()));
      needLogin = () => location.replace(auth.loginUrl());
    }
  } catch {
    return failed('HAPPY WORLD에 연결하지 못했어요.');
  }
  let profile: Profile;
  let missions: unknown = null;
  const api = await apiP;
  if (!api) return failed('HAPPY WORLD에 연결하지 못했어요.');
  try {
    [profile, missions] = await Promise.all([api.state(), api.missions().catch(() => null), fontP]);
  } catch (e) {
    return failed(e instanceof ApiError && e.message === 'game closed' ? '지금은 닫혀 있는 게임이에요.' : '엘리멘탈 듀얼을 불러오지 못했어요.<br/>잠시 뒤에 다시 시도해 주세요.');
  }
  const sound = await soundP;
  if (!LOCAL_MODE) void enterLobby(user);
  boot.classList.add('hidden');
  document.querySelector('#app')!.classList.remove('hidden');
  document.querySelector('#worldLink')!.setAttribute('href', worldHome());
  startUi({
    api, profile, missions,
    sfx: makeSfx(sound),
    warmSkills: (units) => { if (!sound?.isMuted()) warmSkills(units); },
    voice: (off) => createVoice(VOICE, () => sound, off),
    openSound: () => { sound?.openSoundSettings(); },
    openRanking: () => { if (LOCAL_MODE) showToast('테스트 모드에는 랭킹이 없어요'); else void openWorldRanking(user.userId).then((ok) => { if (!ok) showToast('랭킹을 불러오지 못했어요'); }); },
    bgm: (scene) => { sound?.playBgm('hduel', scene); },
    needLogin,
  });
  sound?.playBgm('hduel', 'main');
}

void start();
