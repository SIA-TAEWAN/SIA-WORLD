/**
 * 안내의 말소리 (연습 판의 원소 정령 · 엘리멘탈 소환사 튜토리얼의 기사 넷이 같이 쓴다). 말풍선의 글이 본디 것이고 목소리는 덤이다 — 없거나 못 받아도 그대로 돌아간다.
 * 한 번에 한 마디만: 새 마디를 내면 앞 마디는 그친다. 🔊 효과음을 끄거나 화면을 떠나면 그치고, off() 가 참이면 (목소리만 끔) 내지 않는다.
 * 주소만 갖고 있다가 처음 낼 때 받는다. warm() 은 곧 쓸 것을 미리 받아 둔다 (데이터 절약 모드면 받지 않는다).
 */
export interface VoiceSound { isMuted(): boolean; onMuteChange(cb: (m: boolean) => void): () => void }
export interface Voice { say(key: string, delay?: number): void; stop(): void; warm(keys: string[]): void }
const VOLUME = 0.85;

export function createVoice(urls: Record<string, string>, sound: () => VoiceSound | null, off: () => boolean): Voice {
  let now: HTMLAudioElement | null = null;
  let timer = 0;
  let hooked = false;
  const dead = new Set<string>();
  const warmed = new Set<string>();
  const quiet = (): boolean => off() || document.hidden || (sound()?.isMuted() ?? false);
  function stop(): void {
    window.clearTimeout(timer);
    timer = 0;
    now?.pause();
    now = null;
  }
  function hook(): void {
    if (hooked) return;
    hooked = true;
    document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
    sound()?.onMuteChange((m) => { if (m) stop(); });
  }
  return {
    say(key, delay = 0) {
      stop();
      if (!urls[key] || dead.has(key) || quiet()) return;
      hook();
      timer = window.setTimeout(() => {
        timer = 0;
        if (quiet()) return;
        const a = new Audio(urls[key]);
        a.volume = VOLUME;
        a.addEventListener('error', () => dead.add(key), { once: true });
        now = a;
        void a.play().catch(() => undefined); // 아직 한 번도 누르지 않은 화면에서는 브라우저가 막는다: 조용히 넘어간다
      }, delay);
    },
    stop,
    warm(keys) {
      if (quiet() || (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return;
      const todo = keys.filter((k) => urls[k] && !warmed.has(k));
      const next = (): void => { const k = todo.shift(); if (k) { warmed.add(k); void fetch(urls[k]).catch(() => undefined).then(next); } };
      next();
    },
  };
}
/** import.meta.glob 의 { 길: 주소 } → { 이름: 주소 } */
export const voiceUrls = (g: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(g).map(([k, v]) => [k.slice(k.lastIndexOf('/') + 1, -4), v]));
