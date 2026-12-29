/**
 * 연습 판의 가림막 (그리기만): 화면을 어둡게 가리고 누를 곳만 밝게 뚫은 뒤, 코드로 그린 손가락으로 짚고 말풍선으로 한 줄 알려 준다.
 * 판이 어떻게 되어 있는지는 모른다: 부르는 쪽(ui/app.ts '연습 판' 구역)이 '지금 보여 줄 것' 을 내놓는 함수를 주면, 화면이 바뀔 때마다 다시 물어 그린다.
 * 뚫린 곳 밖의 판 화면(#app)은 눌리지 않는다 (창 · 알림 · 소리 설정은 그대로 눌린다).
 */
export interface Box { x: number; y: number; w: number; h: number }
export interface Pt { x: number; y: number }
export interface Spot {
  /** 밝게 뚫을 곳들 (화면 좌표). 없으면 가리지 않고 말풍선만 띄운다 */
  holes: Box[];
  text: string;
  /** '연습 2/8' 같은 차례 글 */
  step: string;
  /** 손가락: from 을 톡톡 누르거나, to 가 있으면 from 에서 to 로 끈다 */
  finger?: { from: Pt; to?: Pt };
  /** 말풍선의 단추 (읽고 넘어가는 차례) */
  next?: { label: string; go(): void };
  /** 읽어 주는 말소리의 이름 (public/voice). 없으면 조용하다 */
  voice?: string;
  /** 뚫린 곳이 없을 때 말풍선을 둘 높이 (화면 좌표의 위쪽) */
  top?: number;
}
/** 말소리: say = 새 마디 (앞 마디는 그친다) · stop = 그치기 · on / flip = 말풍선의 🔊 단추 */
export interface Speaker { say(key: string): void; stop(): void; on(): boolean; flip(): void }
export interface Coach { show(spot: () => Spot | null): void; refresh(): void; hide(): void }

/**
 * 안내 캐릭터 (원소 정령 · public/art/guide): point = 말풍선 옆에서 짚어 주는 모습, cheer = 연습이 끝났을 때 기뻐하는 모습.
 * 주소만 묶인다 — 그림은 연습 판에서 말풍선이 처음 뜰 때 받는다. 못 받으면 그 자리가 빠지고 글만 나온다
 */
export const GUIDE: Record<string, string> = Object.fromEntries(Object.entries(import.meta.glob('../../public/art/guide/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>)
  .map(([k, v]) => [k.slice(k.lastIndexOf('/') + 1, -5), v]));

/** 손가락 (집게손가락을 편 손). 손끝이 그림의 (13, 2) 쯤에 온다 */
const HAND = '<svg viewBox="0 0 42 56" width="42" height="56" aria-hidden="true"><path d="M8 7a5 5 0 0 1 10 0v14h14a7 7 0 0 1 7 7v12a12 12 0 0 1-12 12h-9a12 12 0 0 1-10-5.4l-7-10.5a4 4 0 0 1 6.6-4.5l.4.6z" fill="#fff8e6" stroke="#4a2e10" stroke-width="2.6" stroke-linejoin="round"/><path d="M18 22v8M25 22v8M32 23v7" stroke="#4a2e10" stroke-width="2" stroke-linecap="round" opacity=".5"/></svg>';
const TIP = { x: 13, y: 2 };
/** 가로로 눕힌 휴대폰: 왼쪽에 전장, 오른쪽에 단추 (style.css 의 같은 조건) */
const SIDE = '(orientation: landscape) and (max-height: 520px) and (min-width: 560px)';

export function createCoach(onSkip: () => void, speaker?: Speaker): Coach {
  const calm = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const el = document.createElement('div');
  el.className = 'tutor hidden';
  el.innerHTML = '<svg class="tdim" aria-hidden="true"><path class="tshade" fill-rule="evenodd"></path><path class="tline"></path></svg><div class="trings"></div>'
    + `<div class="tfinger"><i>${HAND}</i></div>`
    + '<div class="tbubble" role="status"><div class="trow"><small class="tstep"></small><button type="button" class="mini tvoice" id="tutorVoice"></button><button type="button" class="mini tskip" id="tutorSkip">건너뛰기</button></div><div class="tmain"><img class="tguide" alt="" /><p class="ttext"></p></div><button type="button" class="btn gold tnext" id="tutorNext"></button></div>';
  document.body.appendChild(el);
  const q = <T extends Element = HTMLElement>(s: string) => el.querySelector(s) as unknown as T;
  const shade = q<SVGPathElement>('.tshade'); const line = q<SVGPathElement>('.tline');
  const rings = q('.trings'); const finger = q('.tfinger'); const bubble = q('.tbubble');
  const guide = q<HTMLImageElement>('.tguide');
  // 그림이 뜨거나 빠지면 말풍선 높이가 달라진다: 자리를 다시 잡는다
  guide.addEventListener('error', () => { guide.remove(); shown = ''; if (ask) draw(); });
  guide.addEventListener('load', () => { shown = ''; if (ask) draw(); });
  let ask: (() => Spot | null) | null = null;
  let now: Spot | null = null;
  let shown = '';
  /** 마지막으로 읽은 마디: 가림막이 잠깐 비켰다 돌아와도 같은 말을 되풀이하지 않는다 */
  let said = '';
  let speaking = false;
  let timer = 0;
  let move: Animation | null = null;

  q('#tutorSkip').addEventListener('click', () => onSkip());
  const voiceBtn = q<HTMLButtonElement>('#tutorVoice');
  const drawVoice = (): void => { const on = !!speaker?.on(); voiceBtn.textContent = on ? '목소리 끄기' : '목소리 켜기'; voiceBtn.setAttribute('aria-pressed', String(on)); };
  if (speaker) drawVoice(); else voiceBtn.remove();
  voiceBtn.addEventListener('click', () => { speaker?.flip(); drawVoice(); if (speaker?.on() && now?.voice) speaker.say(now.voice); else speaker?.stop(); });
  q('#tutorNext').addEventListener('click', () => now?.next?.go());
  /** 가리는 동안: 뚫린 곳 밖의 판 화면은 눌리지 않는다 (전장의 끌기도). 떼는 것은 막지 않는다 — 끌다가 밖에서 놓아도 풀리게 */
  const guard = (ev: Event): void => {
    if (!now || !now.holes.length) return;
    const t = ev.target as Element | null;
    if (!t || !t.closest?.('#app')) return;
    const p = 'touches' in ev ? (ev as TouchEvent).touches[0] ?? (ev as TouchEvent).changedTouches[0] : (ev as MouseEvent);
    if (p && now.holes.some((h) => p.clientX >= h.x && p.clientX <= h.x + h.w && p.clientY >= h.y && p.clientY <= h.y + h.h)) return;
    ev.stopPropagation();
    if (ev.cancelable) ev.preventDefault();
  };
  for (const type of ['pointerdown', 'mousedown', 'touchstart', 'click']) document.addEventListener(type, guard, { capture: true, passive: false });

  const round = (b: Box, pad = 5): Box => ({ x: Math.round(b.x - pad), y: Math.round(b.y - pad), w: Math.round(b.w + pad * 2), h: Math.round(b.h + pad * 2) });
  function draw(): void {
    const s = ask?.() ?? null;
    now = s;
    el.classList.toggle('hidden', !s);
    if (!s) { shown = ''; move?.cancel(); move = null; if (speaking) { speaking = false; speaker?.stop(); } return; }
    if (s.voice && s.voice !== said) { said = s.voice; speaking = true; speaker?.say(s.voice); }
    if (GUIDE.point && guide.isConnected && !guide.getAttribute('src')) guide.src = GUIDE.point; // 처음 뜰 때 받는다
    const W = window.innerWidth; const H = window.innerHeight;
    const holes = s.holes.map((h) => round(h));
    const key = JSON.stringify([W, H, holes, s.text, s.step, s.finger, s.next?.label, s.top]);
    if (key === shown) return;
    shown = key;
    // 어두운 막: 화면 전체에서 뚫을 곳을 뺀 모양
    const r = 12;
    shade.setAttribute('d', holes.length ? `M0 0H${W}V${H}H0Z` + holes.map((h) => `M${h.x + r} ${h.y}h${h.w - r * 2}a${r} ${r} 0 0 1 ${r} ${r}v${h.h - r * 2}a${r} ${r} 0 0 1 ${-r} ${r}h${-(h.w - r * 2)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h.h - r * 2)}a${r} ${r} 0 0 1 ${r} ${-r}Z`).join('') : '');
    rings.innerHTML = holes.map((h) => `<i style="left:${h.x}px;top:${h.y}px;width:${h.w}px;height:${h.h}px"></i>`).join('');
    // 손가락
    const f = s.finger;
    move?.cancel(); move = null;
    finger.classList.toggle('hidden', !f);
    finger.classList.toggle('tap', !!f && !f.to);
    line.setAttribute('d', f?.to ? `M${f.from.x} ${f.from.y}L${f.to.x} ${f.to.y}` : '');
    if (f) {
      const at = (p: Pt): string => `translate(${Math.round(p.x - TIP.x)}px, ${Math.round(p.y - TIP.y)}px)`;
      finger.style.transform = at(f.to && calm ? f.to : f.from);
      if (f.to && !calm) move = finger.animate([{ transform: at(f.from), opacity: 0 }, { transform: at(f.from), opacity: 1, offset: 0.12 }, { transform: at(f.from), opacity: 1, offset: 0.25 }, { transform: at(f.to), opacity: 1, offset: 0.75 }, { transform: at(f.to), opacity: 1, offset: 0.9 }, { transform: at(f.to), opacity: 0 }], { duration: 1900, iterations: Infinity, easing: 'ease-in-out' });
    }
    // 말풍선: 뚫린 곳 아래에 자리가 있으면 아래, 없으면 위, 그것도 없으면 뚫린 곳 안의 위쪽
    q('.tstep').textContent = s.step;
    q('.ttext').textContent = s.text;
    const nb = q<HTMLButtonElement>('#tutorNext');
    nb.classList.toggle('hidden', !s.next);
    nb.textContent = s.next?.label ?? '';
    el.classList.toggle('bare', !holes.length);
    const side = !!window.matchMedia?.(SIDE).matches;
    el.classList.toggle('lie', side);
    el.classList.toggle('far', side && !holes.some((h) => h.x + h.w / 2 < W / 2));
    const bh = bubble.offsetHeight; const gap = 10;
    let top: number;
    if (side) top = 6; // 뚫린 곳과 다른 칸에 있으므로 덮지 않는다
    else if (!holes.length) top = s.top ?? gap;
    else {
      const rows = holes.slice().sort((a, b) => a.y - b.y);
      const y0 = rows[0].y; const y1 = Math.max(...rows.map((h) => h.y + h.h));
      // 뚫린 곳이 둘이면 그 사이 (아래쪽 것 바로 위) 도 자리다: 말풍선이 뚫린 곳을 덮지 않게
      const between = rows.slice(1).map((h, i) => ({ from: rows[i].y + rows[i].h, to: h.y })).filter((g) => g.to - g.from >= bh + gap * 2).pop();
      top = H - y1 >= bh + gap * 2 ? y1 + gap : y0 >= bh + gap * 2 ? y0 - bh - gap : between ? between.to - bh - gap : y0 + gap;
    }
    bubble.style.top = `${Math.round(Math.max(6, Math.min(top, H - bh - 6)))}px`;
  }
  const start = (): void => { window.clearInterval(timer); timer = window.setInterval(draw, 200); };
  window.addEventListener('resize', () => { if (ask) draw(); });
  return {
    show(spot) { ask = spot; shown = ''; said = ''; draw(); start(); },
    refresh() { if (ask) draw(); },
    hide() { ask = null; window.clearInterval(timer); draw(); },
  };
}
