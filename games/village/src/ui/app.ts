import { loadSound, type SoundModule } from '../net/world';
import { audioCtx, isVillSound, playVill, type VillSound } from './vsound';

export const app = document.getElementById('app')!;
export const stage = document.getElementById('stage')!;

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (t: unknown) => String(t ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
export const num = (n: number) => Math.floor(n).toLocaleString('ko-KR');

/** 걸리는 시간: 10초 · 2분 · 1시간 30분 */
export function duration(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  if (s < 60) return `${s}초`;
  if (s < 3600) return s % 60 ? `${Math.floor(s / 60)}분 ${s % 60}초` : `${s / 60}분`;
  const m = Math.floor((s % 3600) / 60);
  return m ? `${Math.floor(s / 3600)}시간 ${m}분` : `${Math.floor(s / 3600)}시간`;
}

export function screen(html: string, cls = ''): HTMLElement {
  app.innerHTML = `<div class="screen ${cls}">${html}</div>`;
  return app.firstElementChild as HTMLElement;
}

export function toast(msg: string, ms = 2200) {
  stage.querySelector('.toast')?.remove();
  const t = document.createElement('div');
  t.className = 'toast';
  t.dataset.nobrand = ''; // 남의 닉네임·마을 이름이 들어간다
  t.textContent = msg;
  stage.append(t);
  // 긴 문구는 다 읽을 만큼 더 오래 (한 글자에 0.07초, 적어도 ms)
  setTimeout(() => t.remove(), Math.max(ms, 1200 + msg.length * 70));
}

// ---------- 효과음: HAPPY WORLD 공용(shared/sound.js) + 마을 전용(vsound.ts, 코드로 만든 소리) ----------
let shared: SoundModule | null = null;
const waiting: (() => void)[] = [];
void loadSound().then(
  (m) => {
    shared = m;
    waiting.splice(0).forEach((f) => f());
  },
  () => undefined,
);
export type SfxName = 'click' | 'toggle' | 'coin' | 'chip' | 'win' | 'fold' | VillSound;
export const sfx = (name: SfxName, opts?: { volume?: number; rate?: number }) => {
  if (!isVillSound(name)) return shared?.play(name, opts);
  // 마을 소리: 공용 설정을 따르고, 첫 입력 전에는 내지 않는다
  if (!shared || shared.isMuted() || !unlocked) return;
  const mod = shared;
  playVill(name, (n) => mod.bgmFileUrl(n), opts?.volume);
};
let unlocked = false;
const unlock = () => {
  unlocked = true;
  audioCtx();
};
window.addEventListener('pointerdown', unlock, { passive: true, capture: true });
window.addEventListener('keydown', unlock, { capture: true });
export const sound = {
  /** ⚙️ 공용 소리 설정 창 (배경음·효과음 따로, 시아레이스와 같다) */
  openSettings() {
    shared?.openSoundSettings();
  },
  whenReady(fn: () => void) {
    if (shared) fn();
    else waiting.push(fn);
  },
  /**
   * 배경음: HAPPY WORLD 공용 배경음 파일(shared/audio/bgm/village/main.mp3)을 공용 모듈(shared/sound.js 의 playBgm)로 튼다.
   * 배경음 끄기('sia:bgm') · 첫 터치 기다리기 · 가려진 탭 멈춤은 공용 모듈이 맡는다. 공용 모듈이 없으면 조용하다.
   */
  playBgm() {
    sound.whenReady(() => shared!.playBgm('village'));
  },
};
